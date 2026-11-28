// Avisos al móvil (Web Push). Las claves VAPID se generan la primera vez y se guardan en el almacén privado,
// así no hay ningún secreto en el código (el repositorio es público).
const crypto = require("crypto");
const webpush = require("web-push");
const { leerJson, modificarJson } = require("./blobjson");
const { leer, GRUPOS } = require("./datos");
const porra = require("./porra");

const R_VAPID = "push/vapid.json";
const R_SUBS = "push/subs.json";
const CLARET = { 162: 189, 170: 193 };
const ESPERA_MS = 285000; // ~5 minutos entre el aviso de Prebenjamín y el de Benjamín
const EQ = { pre: { g: 162, nombre: "Prebenjamín" }, ben: { g: 170, nombre: "Benjamín" } };

async function vapid() {
  const { valor } = await leerJson(R_VAPID, () => ({}));
  if (valor.publicKey) return valor;
  await modificarJson(R_VAPID, () => ({}), (v) => { if (!v.publicKey) Object.assign(v, webpush.generateVAPIDKeys()); });
  return (await leerJson(R_VAPID, () => ({}))).valor;
}

const idSub = (endpoint) => crypto.createHash("sha256").update(String(endpoint)).digest("hex").slice(0, 24);

function validarSub(sub) {
  if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint)) throw new Error("Suscripción no válida.");
  if (!sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw new Error("Suscripción incompleta.");
  return { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } };
}

async function suscribir({ sub, equipos }) {
  const s = validarSub(sub);
  const eq = (Array.isArray(equipos) ? equipos : []).filter((e) => EQ[e]);
  if (!eq.length) throw new Error("Elige al menos un equipo.");
  return modificarJson(R_SUBS, () => ({}), (subs) => {
    subs[idSub(s.endpoint)] = { sub: s, equipos: eq, creado: (subs[idSub(s.endpoint)] || {}).creado || new Date().toISOString() };
    return { ok: true, equipos: eq };
  });
}

async function baja({ endpoint }) {
  return modificarJson(R_SUBS, () => ({}), (subs) => { delete subs[idSub(endpoint)]; return { ok: true }; });
}

/* ---------- tiempo (Open-Meteo) ---------- */
function chiste(w) {
  if (w.code >= 95) return "Tormenta a la vista. ¿Se juega? Ni el árbitro lo tiene claro.";
  if (w.prob >= 70 && w.mm >= 1) return "Va a caer la del pulpo. Llevad aletas por si acaso.";
  if (w.prob >= 50) return "Huele a suspensión… o a partido épico en el barro.";
  if (w.code >= 71 && w.code <= 86) return "¿Nieve? Guerra de bolas en el descanso.";
  if (w.prob >= 25) return "Algún chaparrón suelto: el chubasquero no sobra.";
  if (w.temp <= 4) return "Frío de narices: guantes y termo de chocolate.";
  if (w.viento >= 35) return "Viento fuerte: el balón va a tener vida propia.";
  if (w.temp >= 28) return "Calorcito: agua a litros.";
  if (w.code <= 1) return "Cielo de Champions. Se juega sí o sí.";
  return "Nublado pero tranquilo. Se juega.";
}
async function tiempo(p) {
  if (!p.lat || !p.lon || !p.fecha) return null;
  const dia = p.fecha.slice(0, 10);
  const dias = Math.round((Date.parse(dia) - Date.parse(new Date().toISOString().slice(0, 10))) / 864e5);
  if (dias > 15) return { lejos: true };
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&hourly=precipitation_probability,precipitation,temperature_2m,weather_code,wind_speed_10m&timezone=Europe%2FMadrid&start_date=${dia}&end_date=${dia}`;
  const r = await fetch(url);
  if (!r.ok) return null;
  const H = (await r.json()).hourly;
  const h0 = p.fecha.slice(11, 13) === "00" ? 10 : Number(p.fecha.slice(11, 13));
  const idx = [h0, Math.min(h0 + 1, 23)];
  const max = (a) => Math.max(...idx.map((i) => a[i] ?? 0));
  return { prob: max(H.precipitation_probability), mm: idx.reduce((s, i) => s + (H.precipitation[i] || 0), 0), temp: Math.round(H.temperature_2m[h0]), code: Math.max(...idx.map((i) => H.weather_code[i] || 0)), viento: Math.round(max(H.wind_speed_10m)) };
}

/* ---------- contenido del aviso ---------- */
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const limpio = (s) => String(s || "").replace(/"/g, "").replace(/\s+/g, " ").trim();

function hoyMadrid() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// Aviso mínimo: día, hora, lugar y rival. Con soloHoy, solo si el partido es hoy.
async function mensaje(clave, { soloHoy = false } = {}) {
  const { g, nombre } = EQ[clave];
  const id = CLARET[g];
  const { estado } = await leer(g);
  const partidos = Object.values(estado.jornadas || {}).flatMap((j) => j.partidos).filter((p) => p.idLocal === id || p.idVisitante === id);
  const hoy = hoyMadrid();
  const pend = partidos.filter((p) => !p.jugado && p.fecha && p.fecha.slice(0, 10) >= hoy).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const p = soloHoy ? pend.find((x) => x.fecha.slice(0, 10) === hoy) : pend[0];
  if (!p) return null;
  const [y, m, d] = p.fecha.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dia = p.fecha.slice(0, 10) === hoy ? "Hoy" : `${DIAS[dt.getUTCDay()][0].toUpperCase()}${DIAS[dt.getUTCDay()].slice(1)} ${d} ${MESES[m - 1]}`;
  const hora = p.fecha.slice(11, 16) === "00:00" ? "hora por confirmar" : p.fecha.slice(11, 16) + " h";
  const rival = limpio(p.idLocal === id ? p.visitante : p.local);
  const lugar = [p.campo, p.direccion].filter(Boolean).join(", ");
  return { title: `Claret A · ${nombre}`, body: `${dia}, ${hora}\n${lugar}\nRival: ${rival}`, tag: `partido-${p.id}`, url: "/" };
}

async function enviar(sub, payload) {
  const v = await vapid();
  webpush.setVapidDetails("mailto:avisos@claret-ecm.vercel.app", v.publicKey, v.privateKey);
  return webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 6 * 3600, urgency: "normal" });
}

async function envioDiario({ forzar } = {}) {
  const hoy = hoyMadrid();
  if (!forzar) {
    const ya = await modificarJson("push/estado.json", () => ({}), (e) => { if (e.ultimoDia === hoy) return true; e.ultimoDia = hoy; e.enviado = new Date().toISOString(); return false; });
    if (ya) return { omitido: true, hoy };
  }
  // Si juegan los dos equipos hoy: primero Prebenjamín y, unos 5 minutos después, Benjamín.
  let ok = 0, fallos = 0, primero = true; const caducadas = new Set(); const enviados = [];
  for (const k of ["pre", "ben"]) {
    const msg = await mensaje(k, { soloHoy: true }).catch(() => null);
    if (!msg) continue;
    if (!primero) await new Promise((r) => setTimeout(r, ESPERA_MS));
    primero = false; enviados.push(k);
    const { valor: subs } = await leerJson(R_SUBS, () => ({}));
    for (const [sid, s] of Object.entries(subs)) {
      if (!s.equipos.includes(k) || caducadas.has(sid)) continue;
      try { await enviar(s.sub, msg); ok++; }
      catch (e) { fallos++; if (e.statusCode === 404 || e.statusCode === 410) caducadas.add(sid); }
    }
  }
  if (caducadas.size) await modificarJson(R_SUBS, () => ({}), (x) => { caducadas.forEach((c) => delete x[c]); });
  return { hoy, equipos: enviados, enviados: ok, fallos, caducadas: caducadas.size };
}

async function prueba({ endpoint }) {
  const { valor: subs } = await leerJson(R_SUBS, () => ({}));
  const s = subs[idSub(endpoint)];
  if (!s) throw new Error("Este móvil no tiene los avisos activados.");
  let n = 0;
  for (const k of s.equipos) { const m = await mensaje(k); if (!m) continue; if (n) await new Promise((r) => setTimeout(r, 4000)); await enviar(s.sub, { ...m, title: m.title + " (prueba)" }); n++; }
  if (!n) throw new Error("No hay partidos pendientes para probar.");
  return { ok: true, enviados: n };
}

module.exports = { vapid, suscribir, baja, prueba, envioDiario, mensaje };
