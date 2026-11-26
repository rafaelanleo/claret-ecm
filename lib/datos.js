// Lógica compartida: grupos, transformación de los datos de ECM y almacenamiento en Vercel Blob.
// La web de ECM no admite conexiones desde servidores, así que los datos los descarga
// el iPhone (Atajo de iOS) y los envía a /api/ingest. Aquí solo se transforman y guardan.

const crypto = require("crypto");
const { put, list, del } = require("@vercel/blob");

const ECM = "https://juegosdeportivos.ecmadrid.org";
// SHA-256 de la clave que usa el Atajo. La clave no está en el código.
const KEY_HASH = "a6bbe559828ddd9d1fefdb2b1be4c6856f1342dd8fa6917f4ea4031be18b75a3";

// Jornadas conocidas al montar la app; se actualizan solas con lo que llega de ECM.
const GRUPOS = {
  162: { jornadas: [2471, 2472, 2473, 2474, 2475, 2476, 2477] }, // LADIS · Prebenjamín Mixto G4
  170: { jornadas: [2533, 2534, 2535, 2536, 2537, 2538, 2539, 2540, 2541] }, // LILLO · Benjamín Mixto G4
};

function claveValida(k) {
  if (!k) return false;
  const h = crypto.createHash("sha256").update(String(k)).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(h), Buffer.from(KEY_HASH));
}

function urlJornada(g, idJornada) {
  return `${ECM}/Calendarios/ObtenerDatosJornadaGrupo?IdDeporte=2&IdCompeticion=0&IdCategoria=0&IdGrupo=${g}&IdJornada=${idJornada}&IdEquipo=0`;
}
function urlClasificacion(g) {
  return `${ECM}/Clasificaciones/ObtenerClasificacionJornadaGrupo?IdGrupo=${g}&IdJornada=0&IdDeporte=2&IdEquipo=0`;
}

function parseEcm(texto) {
  let p = typeof texto === "string" ? JSON.parse(texto) : texto;
  if (typeof p === "string") p = JSON.parse(p); // ECM devuelve JSON dentro de un string
  return p;
}

function partido(e) {
  const jugado = /^Disputado/i.test(e.EstadoPartido || "") && e.ResultadoEquipoLocal != null;
  const cj = e.CampoJuego;
  return {
    id: e.Id,
    jornada: e.NumeroJornada,
    fecha: e.FechaHora,
    local: e.EquipoLocal,
    visitante: e.EquipoVisitante,
    idLocal: e.IdEquipoLocal,
    idVisitante: e.IdEquipoVisitante,
    escudoLocal: e.URLEscudoEquipoLocal ? ECM + e.URLEscudoEquipoLocal : null,
    escudoVisitante: e.URLEscudoEquipoVisitante ? ECM + e.URLEscudoEquipoVisitante : null,
    golesLocal: jugado ? e.ResultadoEquipoLocal : null,
    golesVisitante: jugado ? e.ResultadoEquipoVisitante : null,
    estado: e.EstadoPartido,
    jugado,
    campo: cj ? cj.Nombre : e.Campo,
    direccion: cj ? cj.Direccion + (cj.Municipio ? ", " + cj.Municipio : "") : e.Campo,
    lat: e.Latitud || null,
    lon: e.Longitud || null,
  };
}

function jornadaDe(j) {
  return { id: j.Id, numero: j.NumeroJornada, fecha: j.Fecha, partidos: (j.Enfrentamientos || []).map(partido) };
}

// Aplica una respuesta de ECM al estado guardado del grupo.
function aplicar(estado, src, cuerpo) {
  const u = new URL(src);
  if (u.origin !== ECM) throw new Error("Origen no permitido");
  const g = Number(u.searchParams.get("IdGrupo"));
  if (!GRUPOS[g]) throw new Error("Grupo no permitido");
  const p = parseEcm(cuerpo);
  estado.jornadas = estado.jornadas || {};
  for (const k of ["previous", "jornada", "next"]) {
    if (p[k] && p[k].Id && Number(p[k].IdGrupo) === g) estado.jornadas[p[k].NumeroJornada] = jornadaDe(p[k]);
  }
  if (Array.isArray(p.jornadas) && p.jornadas.length) {
    estado.meta = p.jornadas.map((j) => ({ id: j.Id, numero: j.NumeroJornada, fecha: j.Fecha }));
  }
  if (u.pathname.startsWith("/Clasificaciones/")) {
    if (!Array.isArray(p.clasificacionJornada)) throw new Error("Respuesta de clasificación inesperada");
    estado.clasificacion = p.clasificacionJornada.map((c) => ({
      pos: c.Posicion,
      equipo: c.Equipo,
      idEquipo: c.IdEquipo,
      escudo: c.URLEscudo ? ECM + c.URLEscudo : null,
      pj: c.Disputados,
      g: c.Ganados,
      e: c.Empatados,
      p: c.Perdidos,
      gf: c.Favor,
      gc: c.Contra,
      dif: c.Diferencia,
      pts: c.Puntos,
    }));
  } else if (!u.pathname.startsWith("/Calendarios/")) {
    throw new Error("Ruta no permitida");
  }
  estado.actualizado = new Date().toISOString();
  return g;
}

async function leer(g) {
  const { blobs } = await list({ prefix: `grupo-${g}/` });
  if (!blobs.length) return { estado: {}, viejos: [] };
  blobs.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
  const r = await fetch(blobs[0].url, { cache: "no-store" });
  const estado = r.ok ? await r.json() : {};
  return { estado, viejos: blobs.map((b) => b.url) };
}

async function guardar(g, estado, viejos) {
  // Nombre único en cada escritura: así nunca se sirve una versión vieja desde la caché.
  await put(`grupo-${g}/estado.json`, JSON.stringify(estado), {
    access: "public",
    addRandomSuffix: true,
    contentType: "application/json",
  });
  if (viejos.length) await del(viejos).catch(() => {});
}

function planGrupo(g, estado) {
  const ids = estado.meta && estado.meta.length ? estado.meta.map((j) => j.id) : GRUPOS[g].jornadas;
  return [urlJornada(g, 0), ...ids.map((id) => urlJornada(g, id)), urlClasificacion(g)];
}

module.exports = { GRUPOS, claveValida, aplicar, leer, guardar, planGrupo };
