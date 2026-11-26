// Lista de direcciones de ECM que el Atajo debe descargar (una por línea).
const { GRUPOS, leer, planGrupo } = require("../lib/datos");

module.exports = async (req, res) => {
  try {
    const urls = [];
    for (const g of Object.keys(GRUPOS)) {
      const { estado } = await leer(g).catch(() => ({ estado: {} }));
      urls.push(...planGrupo(g, estado));
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.status(200).send(urls.join("\n"));
  } catch (e) {
    res.status(500).send("Error: " + e.message);
  }
};
