// Devuelve los datos guardados de un grupo, listos para la app.
const { GRUPOS, leer } = require("../lib/datos");

module.exports = async (req, res) => {
  const g = Number(req.query && req.query.g);
  if (!GRUPOS[g]) return res.status(400).json({ error: "Grupo no permitido" });
  try {
    const { estado } = await leer(g);
    if (!estado.actualizado) return res.status(404).json({ error: "Todavía no hay datos. Ejecuta el atajo «Actualizar Claret» en el iPhone." });
    const porNumero = estado.jornadas || {};
    const meta = estado.meta && estado.meta.length ? estado.meta : Object.values(porNumero).map((j) => ({ numero: j.numero, fecha: j.fecha }));
    const jornadas = meta
      .map((m) => ({ numero: m.numero, fecha: m.fecha, partidos: (porNumero[m.numero] && porNumero[m.numero].partidos) || [] }))
      .sort((a, b) => a.numero - b.numero);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ actualizado: estado.actualizado, jornadas, clasificacion: estado.clasificacion || [] });
  } catch (e) {
    res.status(500).json({ error: "Error leyendo los datos guardados: " + e.message });
  }
};
