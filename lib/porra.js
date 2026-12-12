// Porra de resultados: participantes, pronósticos y puntuación.
// Un único archivo privado en Vercel Blob, escrito con control de concurrencia (ETag):
// si dos padres guardan a la vez, el segundo reintenta sobre la versión nueva.

const crypto = require("crypto");
const { put, get, head, BlobPreconditionFailedError } = require("@vercel/blob");
const { leer, GRUPOS } = require("./datos");

const RUTA = "porra/porra.json";
// SHA-256 del código de equipo que se comparte en el grupo de WhatsApp.
const CODIGO_HASH = "9295bd4eac8473f6dc60199e6ab7db32f9cb35a78e677641615095189d7090b8";
const CLARET = { 162: 189, 170: 193 };
const PUNTOS = { exacto: 3, signo: 1 };

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const igual = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function cargar() {
  const r = await get(RUTA, { access: "private", useCache: false }).catch((e) => {
    if (e && e.name === "BlobNotFoundError") return null;
    throw e;
  });
  if (!r || r.statusCode !== 200) return { porra: { usuarios: {}, picks: {} }, etag: null };
  const porra = JSON.parse(await new Response(r.stream).text());
  porra.usuarios = porra.usuarios || {};
  porra.picks = porra.picks || {};
  return { porra, etag: r.blob.etag };
}

// Lee, aplica el cambio y guarda; reintenta si otro escribió entre medias.
async function modificar(cambio) {
  let ultimo = "";
  for (let intento = 0; intento < 6; intento++) {
    const { porra, etag } = await cargar();
    const resultado = cambio(porra);
    const opciones = { access: "private", addRandomSuffix: false, contentType: "application/json" };
    if (etag) { opciones.ifMatch = etag; opciones.allowOverwrite = true; }
    try {
      await put(RUTA, JSON.stringify(porra), opciones);
      return resultado;
    } catch (e) {
      const conflicto = e instanceof BlobPreconditionFailedError || (e && /precondition|etag/i.test(e.message || "")) || (!etag && e && /already exists/i.test(e.message || ""));
      if (!conflicto) console.error("Error guardando en Blob:", e && e.message);
      ultimo = (e && (e.name + ": " + e.message)) || "";
      try { const hd = await head(RUTA); ultimo += " | get=" + etag + " head=" + hd.etag; } catch (x) { ultimo += " | head err " + x.message; }
      if (!conflicto) throw e;
      await new Promise((r) => setTimeout(r, 80 + Math.random() * 200));
    }
  }
  throw new Error("Mucha gente guardando a la vez. Vuelve a intentarlo. [" + ultimo + "]");
}

// Hora de Madrid ("2026-11-28T11:40:00", sin zona) -> instante UTC.
function madridAUtc(naive) {
  const [f, t = "00:00:00"] = naive.split("T");
  const [y, m, d] = f.split("-").map(Number);
  const [hh, mm] = t.split(":").map(Number);
  let utc = Date.UTC(y, m - 1, d, hh, mm);
  for (let i = 0; i < 2; i++) {
    const partes = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
        .formatToParts(new Date(utc)).map((p) => [p.type, p.value])
    );
    const visto = Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour, +partes.minute);
    utc += Date.UTC(y, m - 1, d, hh, mm) - visto;
  }
  return utc;
}

// Cierre del pronóstico: la hora de inicio; si ECM no ha puesto hora, las 9:00 de ese día.
function cierre(p) {
  if (!p.fecha) return null;
  const sinHora = p.fecha.slice(11, 16) === "00:00";
  return madridAUtc(sinHora ? p.fecha.slice(0, 10) + "T09:00:00" : p.fecha);
}

function puntos(pick, p) {
  if (!pick || !p.jugado) return null;
  if (pick.l === p.golesLocal && pick.v === p.golesVisitante) return PUNTOS.exacto;
  const s = (a, b) => Math.sign(a - b);
  return s(pick.l, pick.v) === s(p.golesLocal, p.golesVisitante) ? PUNTOS.signo : 0;
}

async function partidosClaret(g) {
  const { estado } = await leer(g);
  const id = CLARET[g];
  return Object.values(estado.jornadas || {})
    .flatMap((j) => j.partidos)
    .filter((p) => p.idLocal === id || p.idVisitante === id)
    .sort((a, b) => (a.fecha || "").localeCompare(b.fecha || ""));
}

function autenticar(porra, uid, token) {
  const u = uid && porra.usuarios[uid];
  if (!u || !token || !igual(u.tokenHash, sha(token))) return null;
  return u;
}

function nuevoToken(u) {
  const token = crypto.randomBytes(24).toString("hex");
  u.tokenHash = sha(token);
  return token;
}

function validarNombre(n) {
  const nombre = String(n || "").trim().replace(/\s+/g, " ");
  if (nombre.length < 2 || nombre.length > 20) throw new Error("El nombre debe tener entre 2 y 20 caracteres.");
  if (!/^[\p{L}\p{N} ._'-]+$/u.test(nombre)) throw new Error("Usa solo letras, números y espacios en el nombre.");
  return nombre;
}

function validarPin(pin) {
  if (!/^\d{4}$/.test(String(pin || ""))) throw new Error("El PIN son 4 números.");
  return String(pin);
}

async function unirse({ codigo, nombre, pin }) {
  if (!igual(sha(String(codigo || "").trim().toUpperCase()), CODIGO_HASH)) throw new Error("Código de equipo incorrecto.");
  nombre = validarNombre(nombre);
  pin = validarPin(pin);
  return modificar((porra) => {
    const existe = Object.values(porra.usuarios).some((u) => u.nombre.toLowerCase() === nombre.toLowerCase());
    if (existe) throw new Error("Ese nombre ya está cogido. Si eres tú, entra con tu PIN.");
    const uid = crypto.randomBytes(8).toString("hex");
    const sal = crypto.randomBytes(8).toString("hex");
    const u = { nombre, sal, pinHash: sha(sal + pin), creado: new Date().toISOString() };
    const token = nuevoToken(u);
    porra.usuarios[uid] = u;
    return { uid, token, nombre };
  });
}

async function entrar({ nombre, pin }) {
  nombre = validarNombre(nombre);
  pin = validarPin(pin);
  return modificar((porra) => {
    const par = Object.entries(porra.usuarios).find(([, u]) => u.nombre.toLowerCase() === nombre.toLowerCase());
    if (!par || !igual(par[1].pinHash, sha(par[1].sal + pin))) throw new Error("Nombre o PIN incorrectos.");
    const token = nuevoToken(par[1]); // al entrar en otro móvil se cierra la sesión en el anterior
    return { uid: par[0], token, nombre: par[1].nombre };
  });
}

async function pronosticar({ uid, token, g, partidoId, l, v }) {
  g = Number(g);
  if (!GRUPOS[g]) throw new Error("Grupo no permitido.");
  l = Number(l); v = Number(v);
  if (![l, v].every((n) => Number.isInteger(n) && n >= 0 && n <= 30)) throw new Error("Marcador no válido.");
  const partidos = await partidosClaret(g);
  const p = partidos.find((x) => x.id === Number(partidoId));
  if (!p) throw new Error("Ese partido no es del Claret.");
  const c = cierre(p);
  if (p.jugado || !c || Date.now() >= c) throw new Error("La porra de este partido ya está cerrada.");
  return modificar((porra) => {
    if (!autenticar(porra, uid, token)) throw new Error("Sesión caducada. Vuelve a entrar con tu nombre y PIN.");
    porra.picks[p.id] = porra.picks[p.id] || {};
    porra.picks[p.id][uid] = { l, v, t: new Date().toISOString() };
    return { ok: true, partidoId: p.id, l, v };
  });
}

async function estado({ g, uid, token }) {
  g = Number(g);
  if (!GRUPOS[g]) throw new Error("Grupo no permitido.");
  const [{ porra }, partidos] = await Promise.all([cargar(), partidosClaret(g)]);
  const yo = autenticar(porra, uid, token);
  const ahora = Date.now();
  const tabla = {};
  const lista = partidos.map((p) => {
    const c = cierre(p);
    const abierto = !p.jugado && c && ahora < c;
    const picks = porra.picks[p.id] || {};
    const ids = Object.keys(picks).filter((id) => porra.usuarios[id]);
    for (const id of ids) {
      const pt = puntos(picks[id], p);
      const fila = (tabla[id] = tabla[id] || { uid: id, nombre: porra.usuarios[id].nombre, pts: 0, exactos: 0, signos: 0, jugados: 0, pronosticos: 0 });
      fila.pronosticos++;
      if (pt !== null) {
        fila.jugados++;
        fila.pts += pt;
        if (pt === PUNTOS.exacto) fila.exactos++;
        else if (pt === PUNTOS.signo) fila.signos++;
      }
    }
    return {
      id: p.id, jornada: p.jornada, fecha: p.fecha, cierre: c, abierto,
      local: p.local, visitante: p.visitante, idLocal: p.idLocal, idVisitante: p.idVisitante,
      escudoLocal: p.escudoLocal, escudoVisitante: p.escudoVisitante,
      jugado: p.jugado, golesLocal: p.golesLocal, golesVisitante: p.golesVisitante, estado: p.estado,
      votos: ids.length,
      miPick: yo && picks[uid] ? { l: picks[uid].l, v: picks[uid].v, pts: puntos(picks[uid], p) } : null,
      // Los pronósticos de los demás solo se ven cuando la porra del partido está cerrada.
      picks: abierto ? null : ids.map((id) => ({ nombre: porra.usuarios[id].nombre, yo: id === uid, l: picks[id].l, v: picks[id].v, pts: puntos(picks[id], p) }))
        .sort((a, b) => (b.pts ?? -1) - (a.pts ?? -1) || a.nombre.localeCompare(b.nombre, "es")),
    };
  });
  const ranking = Object.values(tabla)
    .sort((a, b) => b.pts - a.pts || b.exactos - a.exactos || b.signos - a.signos || a.nombre.localeCompare(b.nombre, "es"))
    .map((f, i, arr) => ({ ...f, pos: i > 0 && f.pts === arr[i - 1].pts && f.exactos === arr[i - 1].exactos ? null : i + 1, yo: f.uid === uid, uid: undefined }));
  let ultimo = 0;
  for (const f of ranking) f.pos = f.pos ?? ultimo, (ultimo = f.pos);
  return { yo: yo ? { nombre: yo.nombre } : null, puntos: PUNTOS, partidos: lista, ranking, participantes: Object.keys(porra.usuarios).length };
}

async function borrarUsuario({ clave, nombre }) {
  const { claveValida } = require("./datos");
  if (!claveValida(clave)) throw new Error("Clave incorrecta.");
  return modificar((porra) => {
    const par = Object.entries(porra.usuarios).find(([, u]) => u.nombre.toLowerCase() === String(nombre || "").trim().toLowerCase());
    if (!par) throw new Error("No existe ese jugador.");
    delete porra.usuarios[par[0]];
    for (const pid of Object.keys(porra.picks)) delete porra.picks[pid][par[0]];
    return { ok: true, borrado: par[1].nombre };
  });
}

// Alta sin código ni PIN: el móvil guarda su identidad y ya está.
async function registrar({ nombre }) {
  nombre = validarNombre(nombre);
  return modificar((porra) => {
    const existe = Object.values(porra.usuarios).some((u) => u.nombre.toLowerCase() === nombre.toLowerCase());
    if (existe) throw new Error("Ya hay alguien con ese nombre. Añade algo para distinguirte (por ejemplo, una inicial).");
    const uid = crypto.randomBytes(8).toString("hex");
    const u = { nombre, creado: new Date().toISOString() };
    const token = nuevoToken(u);
    porra.usuarios[uid] = u;
    return { uid, token, nombre };
  });
}

async function renombrar({ uid, token, nombre }) {
  nombre = validarNombre(nombre);
  return modificar((porra) => {
    const u = autenticar(porra, uid, token);
    if (!u) throw new Error("No te reconozco en este móvil.");
    const existe = Object.entries(porra.usuarios).some(([id, x]) => id !== uid && x.nombre.toLowerCase() === nombre.toLowerCase());
    if (existe) throw new Error("Ya hay alguien con ese nombre.");
    u.nombre = nombre;
    return { ok: true, nombre };
  });
}

module.exports = { registrar, renombrar, borrarUsuario, unirse, entrar, pronosticar, estado, madridAUtc, cierre, puntos, _sha: sha };
