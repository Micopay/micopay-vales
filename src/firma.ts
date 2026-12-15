// Verificación de webhooks con Standard Webhooks (https://www.standardwebhooks.com),
// el esquema que usa Pey. Se firma `${webhook-id}.${webhook-timestamp}.${cuerpo}`
// con HMAC-SHA256; el cuerpo debe ser el texto sin procesar.

const TOLERANCIA_S = 5 * 60;

function base64ABytes(b64: string): Uint8Array | null {
  try {
    const normal = b64.replace(/-/g, "+").replace(/_/g, "/");
    const binario = atob(normal + "=".repeat((4 - (normal.length % 4)) % 4));
    return Uint8Array.from(binario, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function bytesABase64(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

// Pey no documenta el formato de su secreto. Standard Webhooks dice "whsec_" +
// base64; si no lo es, se prueban sus bytes tal cual. Solo cambia QUÉ llave se
// usa: la firma tiene que cuadrar igual con alguna de ellas.
function llavesPosibles(secreto: string): Uint8Array[] {
  const sinPrefijo = secreto.startsWith("whsec_") ? secreto.slice(6) : secreto;
  const texto = new TextEncoder();
  const llaves = [base64ABytes(sinPrefijo), texto.encode(sinPrefijo), texto.encode(secreto)];
  return llaves.filter((l): l is Uint8Array => l !== null && l.length > 0);
}

async function hmac(llaveBytes: Uint8Array, contenido: string): Promise<string> {
  const llave = await crypto.subtle.importKey("raw", llaveBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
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
  // Los encabezados de Standard Webhooks; algunas librerías usan el prefijo svix-.
  const leer = (nombre: string) => headers.get(`webhook-${nombre}`) ?? headers.get(`svix-${nombre}`);
  const id = leer("id");
  const marca = leer("timestamp");
  const firmas = leer("signature");
  if (!id || !marca || !firmas) return { ok: false, motivo: "faltan_encabezados" };
  if (!/^\d+$/.test(marca)) return { ok: false, motivo: "marca_invalida" };
  const marcaS = Number(marca) > 1e11 ? Number(marca) / 1000 : Number(marca); // por si llega en milisegundos
  if (Math.abs(ahoraMs / 1000 - marcaS) > TOLERANCIA_S) return { ok: false, motivo: "marca_fuera_de_tiempo" };

  const contenido = `${id}.${marca}.${cuerpo}`;
  const recibidas = firmas
    .split(" ")
    .map((parte) => parte.split(",", 2))
    .filter(([version, valor]) => version === "v1" && valor)
    .map(([, valor]) => valor);
  for (const llave of llavesPosibles(secreto)) {
    const esperada = await hmac(llave, contenido);
    if (recibidas.some((valor) => igualesEnTiempoConstante(valor, esperada))) return { ok: true, webhookId: id };
  }
  return { ok: false, motivo: "firma_invalida" };
}

// Solo para el pago simulado en modo "fake" y las pruebas.
export async function firmar(secreto: string, id: string, marcaS: number, cuerpo: string): Promise<Headers> {
  return new Headers({
    "content-type": "application/json",
    "webhook-id": id,
    "webhook-timestamp": String(marcaS),
    "webhook-signature": `v1,${await hmac(llavesPosibles(secreto)[0], `${id}.${marcaS}.${cuerpo}`)}`,
  });
}
