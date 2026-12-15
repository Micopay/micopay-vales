// Verificación de webhooks con Standard Webhooks (https://www.standardwebhooks.com),
// el esquema que usa Pey. Se firma `${webhook-id}.${webhook-timestamp}.${cuerpo}`
// con HMAC-SHA256; el cuerpo debe ser el texto sin procesar.

const TOLERANCIA_S = 5 * 60;

function base64ABytes(b64: string): Uint8Array {
  const binario = atob(b64);
  return Uint8Array.from(binario, (c) => c.charCodeAt(0));
}

function bytesABase64(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

async function hmac(secreto: string, contenido: string): Promise<string> {
  const llave = await crypto.subtle.importKey(
    "raw",
    base64ABytes(secreto.startsWith("whsec_") ? secreto.slice(6) : secreto),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return bytesABase64(await crypto.subtle.sign("HMAC", llave, new TextEncoder().encode(contenido)));
}

function igualesEnTiempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferencia = 0;
  for (let i = 0; i < a.length; i++) diferencia |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferencia === 0;
}

export type ResultadoFirma = { ok: true; webhookId: string } | { ok: false; motivo: string };

export async function verificarFirma(
  secreto: string,
  headers: Headers,
  cuerpo: string,
  ahoraMs: number,
): Promise<ResultadoFirma> {
  const id = headers.get("webhook-id");
  const marca = headers.get("webhook-timestamp");
  const firmas = headers.get("webhook-signature");
  if (!id || !marca || !firmas) return { ok: false, motivo: "faltan_encabezados" };
  if (!/^\d+$/.test(marca)) return { ok: false, motivo: "marca_invalida" };
  if (Math.abs(ahoraMs / 1000 - Number(marca)) > TOLERANCIA_S) return { ok: false, motivo: "marca_fuera_de_tiempo" };

  const esperada = await hmac(secreto, `${id}.${marca}.${cuerpo}`);
  for (const parte of firmas.split(" ")) {
    const [version, valor] = parte.split(",", 2);
    if (version === "v1" && valor && igualesEnTiempoConstante(valor, esperada)) return { ok: true, webhookId: id };
  }
  return { ok: false, motivo: "firma_invalida" };
}

// Solo para el pago simulado en modo "fake" y las pruebas.
export async function firmar(secreto: string, id: string, marcaS: number, cuerpo: string): Promise<Headers> {
  return new Headers({
    "content-type": "application/json",
    "webhook-id": id,
    "webhook-timestamp": String(marcaS),
    "webhook-signature": `v1,${await hmac(secreto, `${id}.${marcaS}.${cuerpo}`)}`,
  });
}
