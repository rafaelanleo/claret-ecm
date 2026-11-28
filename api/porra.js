// API de la porra: GET estado; POST unirse / entrar / pronosticar.
const porra = require("../lib/porra");

async function cuerpo(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  let t = typeof req.body === "string" ? req.body : "";
  if (!t) { const tr = []; for await (const c of req) tr.push(c); t = Buffer.concat(tr).toString("utf8"); }
  try { return JSON.parse(t || "{}"); } catch { return {}; }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "GET") {
      const q = req.query || {};
      const auth = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
      const [uid, token] = auth.split(":");
      return res.status(200).json(await porra.estado({ g: q.g, uid, token }));
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido" });
    const b = await cuerpo(req);
    if (b.accion === "registrar") return res.status(200).json(await porra.registrar(b));
    if (b.accion === "renombrar") return res.status(200).json(await porra.renombrar(b));
    if (b.accion === "unirse") return res.status(200).json(await porra.unirse(b));
    if (b.accion === "entrar") return res.status(200).json(await porra.entrar(b));
    if (b.accion === "borrar") return res.status(200).json(await porra.borrarUsuario(b));
    if (b.accion === "pronosticar") return res.status(200).json(await porra.pronosticar(b));
    return res.status(400).json({ error: "Acción desconocida" });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
};
