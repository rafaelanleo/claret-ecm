// Calendario (.ics) de los partidos del Claret: suscripción completa o un solo partido (?id=).
const { GRUPOS, leer } = require("../lib/datos");
const { madridAUtc } = require("../lib/porra");

const CLARET = { 162: 189, 170: 193 };
const CAT = { 162: "Prebenjamín", 170: "Benjamín" };
const limpia = (s) => String(s || "").replace(/"/g, "").replace(/\s+/g, " ").trim();
const escIcs = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
const utc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
function plegar(linea) {
  const out = []; let s = linea;
  while (Buffer.byteLength(s) > 74) { let n = 74; while (Buffer.byteLength(s.slice(0, n)) > 74) n--; out.push(s.slice(0, n)); s = " " + s.slice(n); }
  out.push(s); return out.join("\r\n");
}

module.exports = async (req, res) => {
  const g = Number(req.query && req.query.g);
  const soloId = req.query && req.query.id ? Number(req.query.id) : null;
  if (!GRUPOS[g]) return res.status(400).send("Grupo no permitido");
  try {
    const { estado } = await leer(g);
    const id = CLARET[g];
    let partidos = Object.values(estado.jornadas || {}).flatMap((j) => j.partidos).filter((p) => p.idLocal === id || p.idVisitante === id);
    if (soloId) partidos = partidos.filter((p) => p.id === soloId);
    const ahora = utc(Date.now());
    const lineas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Claret A//Juegos ECM//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
      `X-WR-CALNAME:Claret A · ${CAT[g]}`, "X-WR-TIMEZONE:Europe/Madrid", "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H"];
    for (const p of partidos) {
      if (!p.fecha) continue;
      const local = p.idLocal === id;
      const rival = limpia(local ? p.visitante : p.local);
      const sinHora = p.fecha.slice(11, 16) === "00:00";
      const titulo = `${p.jugado ? `${limpia(p.local)} ${p.golesLocal}-${p.golesVisitante} ${limpia(p.visitante)}` : `${limpia(p.local)} - ${limpia(p.visitante)}`} (${CAT[g]})`;
      lineas.push("BEGIN:VEVENT", `UID:claret-ecm-${p.id}@claret-ecm.vercel.app`, `DTSTAMP:${ahora}`);
      if (sinHora) {
        const d = p.fecha.slice(0, 10).replace(/-/g, "");
        const sig = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8) + 1)).toISOString().slice(0, 10).replace(/-/g, "");
        lineas.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${sig}`);
      } else {
        const ini = madridAUtc(p.fecha);
        lineas.push(`DTSTART:${utc(ini)}`, `DTEND:${utc(ini + 70 * 60000)}`);
      }
      lineas.push(`SUMMARY:${escIcs(titulo)}`);
      lineas.push(`LOCATION:${escIcs([p.campo, p.direccion].filter(Boolean).join(" · "))}`);
      if (p.lat && p.lon) lineas.push(`GEO:${p.lat};${p.lon}`);
      lineas.push(`DESCRIPTION:${escIcs(`Jornada ${p.jornada} · Claret A ${local ? "en casa" : "fuera"} contra ${rival}.${sinHora ? "\nHora por confirmar." : ""}\nhttps://claret-ecm.vercel.app`)}`);
      lineas.push(`URL:https://claret-ecm.vercel.app`);
      if (!sinHora && !p.jugado) lineas.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escIcs("Partido del Claret en 1 hora")}`, "TRIGGER:-PT60M", "END:VALARM");
      lineas.push("END:VEVENT");
    }
    lineas.push("END:VCALENDAR");
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", `${soloId ? "attachment" : "inline"}; filename="claret-${soloId || CAT[g].toLowerCase()}.ics"`);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(lineas.map(plegar).join("\r\n") + "\r\n");
  } catch (e) {
    res.status(500).send("Error: " + e.message);
  }
};
