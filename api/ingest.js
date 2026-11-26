// Recibe una respuesta de ECM descargada por el iPhone y actualiza los datos guardados.
const { claveValida, aplicar, leer, guardar } = require("../lib/datos");

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Src, X-Clave");
}

async function cuerpoCrudo(req) {
  if (req.body !== undefined && req.body !== null && !(typeof req.body === "object" && !Buffer.isBuffer(req.body) && Object.keys(req.body).length === 0)) {
    return Buffer.isBuffer(req.body) ? req.body.toString("utf8") : req.body;
  }
  const trozos = [];
  for await (const t of req) trozos.push(t);
  return Buffer.concat(trozos).toString("utf8");
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Usa POST" });
  const clave = req.headers["x-clave"] || (req.query && req.query.clave);
  if (!claveValida(clave)) return res.status(401).json({ error: "Clave incorrecta" });
  const src = req.headers["x-src"] || (req.query && req.query.src);
  if (!src) return res.status(400).json({ error: "Falta X-Src" });
  try {
    const cuerpo = await cuerpoCrudo(req);
    const g = Number(new URL(src).searchParams.get("IdGrupo"));
    const { estado, viejos } = await leer(g);
    aplicar(estado, src, cuerpo);
    await guardar(g, estado, viejos);
    res.status(200).json({ ok: true, grupo: g });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
};
