// Avisos al móvil: clave pública, alta, baja y aviso de prueba.
const push = require("../lib/push");

async function cuerpo(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  let t = typeof req.body === "string" ? req.body : "";
  if (!t) { const tr = []; for await (const c of req) tr.push(c); t = Buffer.concat(tr).toString("utf8"); }
  try { return JSON.parse(t || "{}"); } catch { return {}; }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "GET") return res.status(200).json({ publicKey: (await push.vapid()).publicKey });
    const b = await cuerpo(req);
    if (b.accion === "suscribir") return res.status(200).json(await push.suscribir(b));
    if (b.accion === "baja") return res.status(200).json(await push.baja(b));
    if (b.accion === "prueba") return res.status(200).json(await push.prueba(b));
    res.status(400).json({ error: "Acción desconocida" });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
};
