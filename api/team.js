// Proxy de solo lectura hacia juegosdeportivos.ecmadrid.org.
// La web de ECM no permite llamadas desde otros dominios (sin CORS),
// así que esta función pide los datos en el servidor y los devuelve limpios.

const BASE = "https://juegosdeportivos.ecmadrid.org";
const GRUPOS_PERMITIDOS = new Set(["162", "170"]); // Prebenjamín G4, Benjamín G4

async function getJson(path) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(BASE + path, {
      signal: ctrl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (ECM Claret app)", Accept: "application/json" },
    });
    if (!r.ok) throw new Error("ECM respondió " + r.status);
    let p = JSON.parse(await r.text());
    if (typeof p === "string") p = JSON.parse(p); // ECM devuelve JSON dentro de un string
    return p;
  } finally {
    clearTimeout(t);
  }
}

function partido(e) {
  const jugado = /^Disputado/i.test(e.EstadoPartido || "") && e.ResultadoEquipoLocal != null;
  return {
    id: e.Id,
    jornada: e.NumeroJornada,
    fecha: e.FechaHora,
    local: e.EquipoLocal,
    visitante: e.EquipoVisitante,
    idLocal: e.IdEquipoLocal,
    idVisitante: e.IdEquipoVisitante,
    escudoLocal: e.URLEscudoEquipoLocal ? BASE + e.URLEscudoEquipoLocal : null,
    escudoVisitante: e.URLEscudoEquipoVisitante ? BASE + e.URLEscudoEquipoVisitante : null,
    golesLocal: jugado ? e.ResultadoEquipoLocal : null,
    golesVisitante: jugado ? e.ResultadoEquipoVisitante : null,
    estado: e.EstadoPartido,
    jugado,
    campo: e.CampoJuego ? e.CampoJuego.Nombre : e.Campo,
    direccion: e.CampoJuego ? e.CampoJuego.Direccion + (e.CampoJuego.Municipio ? ", " + e.CampoJuego.Municipio : "") : e.Campo,
    lat: e.Latitud || null,
    lon: e.Longitud || null,
  };
}

module.exports = async (req, res) => {
  const g = String((req.query && req.query.g) || "");
  if (!GRUPOS_PERMITIDOS.has(g)) {
    res.status(400).json({ error: "Grupo no permitido" });
    return;
  }
  try {
    const base = await getJson(
      `/Calendarios/ObtenerDatosJornadaGrupo?IdDeporte=2&IdCompeticion=0&IdCategoria=0&IdGrupo=${g}&IdJornada=0&IdEquipo=0`
    );
    const jornadasMeta = base.jornadas || [];
    const ya = {};
    for (const k of ["previous", "jornada", "next"]) if (base[k] && base[k].Id) ya[base[k].Id] = base[k];

    const jornadas = await Promise.all(
      jornadasMeta.map(async (j) => {
        const datos =
          ya[j.Id] ||
          (await getJson(
            `/Calendarios/ObtenerDatosJornadaGrupo?IdDeporte=2&IdCompeticion=0&IdCategoria=0&IdGrupo=${g}&IdJornada=${j.Id}&IdEquipo=0`
          ).then((p) => p.jornada));
        return {
          numero: j.NumeroJornada,
          fecha: j.Fecha,
          partidos: ((datos && datos.Enfrentamientos) || []).map(partido),
        };
      })
    );

    const clas = await getJson(`/Clasificaciones/ObtenerClasificacionJornadaGrupo?IdGrupo=${g}&IdJornada=0&IdDeporte=2&IdEquipo=0`);
    const clasificacion = (clas.clasificacionJornada || []).map((c) => ({
      pos: c.Posicion,
      equipo: c.Equipo,
      idEquipo: c.IdEquipo,
      escudo: c.URLEscudo ? BASE + c.URLEscudo : null,
      pj: c.Disputados,
      g: c.Ganados,
      e: c.Empatados,
      p: c.Perdidos,
      gf: c.Favor,
      gc: c.Contra,
      dif: c.Diferencia,
      pts: c.Puntos,
    }));

    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=3600");
    res.status(200).json({
      actualizado: new Date().toISOString(),
      jornadaClasificacion: clas.jornada ? clas.jornada.NumeroJornada : null,
      jornadas: jornadas.sort((a, b) => a.numero - b.numero),
      clasificacion,
    });
  } catch (err) {
    const causa = err.cause ? ` (${err.cause.code || ""} ${err.cause.message || ""})` : "";
    console.error("ECM fetch error", err, err.cause);
    res.status(502).json({ error: "No se pudo leer la web de ECM: " + err.message + causa });
  }
};
