// Archivos JSON privados en Vercel Blob con escritura segura (ETag): si dos escrituras chocan, se reintenta.
const { put, get, BlobPreconditionFailedError } = require("@vercel/blob");

async function leerJson(ruta, vacio) {
  const r = await get(ruta, { access: "private", useCache: false }).catch((e) => {
    if (e && e.name === "BlobNotFoundError") return null;
    throw e;
  });
  if (!r || r.statusCode !== 200) return { valor: vacio(), etag: null };
  return { valor: JSON.parse(await new Response(r.stream).text()), etag: String(r.blob.etag || "").replace(/^W\//, "") || null };
}

async function modificarJson(ruta, vacio, cambio) {
  for (let intento = 0; intento < 6; intento++) {
    const { valor, etag } = await leerJson(ruta, vacio);
    const resultado = await cambio(valor);
    const opciones = { access: "private", addRandomSuffix: false, contentType: "application/json" };
    if (etag) { opciones.ifMatch = etag; opciones.allowOverwrite = true; }
    try {
      await put(ruta, JSON.stringify(valor), opciones);
      return resultado;
    } catch (e) {
      const conflicto = e instanceof BlobPreconditionFailedError || (e && /precondition|etag/i.test(e.message || "")) || (!etag && e && /already exists/i.test(e.message || ""));
      if (!conflicto) console.error("Error guardando en Blob:", e && e.message);
      if (!conflicto) throw e;
      await new Promise((r) => setTimeout(r, 80 + Math.random() * 200));
    }
  }
  throw new Error("Demasiadas escrituras a la vez. Vuelve a intentarlo.");
}

module.exports = { leerJson, modificarJson };
