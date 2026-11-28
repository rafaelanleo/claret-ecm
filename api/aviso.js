// Aviso semanal (lo lanza la tarea programada de Vercel los lunes). Con ?clave= se puede forzar a mano.
const push = require("../lib/push");
const { claveValida } = require("../lib/datos");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const forzar = req.query && req.query.clave && claveValida(req.query.clave);
    if (req.query && req.query.ver && forzar) return res.status(200).json({ pre: await push.mensaje("pre"), ben: await push.mensaje("ben") });
    res.status(200).json(await push.envioSemanal({ forzar }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
