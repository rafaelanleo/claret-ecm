// Aviso del día de partido (lo lanza cada mañana la tarea programada de Vercel). Con ?clave= se puede forzar a mano.
const push = require("../lib/push");
const { claveValida } = require("../lib/datos");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const forzar = req.query && req.query.clave && claveValida(req.query.clave);
    if (req.query && req.query.ver && forzar) return res.status(200).json({ hoy_pre: await push.mensaje("pre", { soloHoy: true }), hoy_ben: await push.mensaje("ben", { soloHoy: true }), prox_pre: await push.mensaje("pre"), prox_ben: await push.mensaje("ben") });
    res.status(200).json(await push.envioDiario({ forzar }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
