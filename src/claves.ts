// Esquema v1 de los vales (docs/DISEÑO.md, sección 6).
//
// El vale ES un secreto. La base guarda solo su compromiso (huella) y, al
// canjear, una marca aparte (nullifier) derivada del mismo secreto. Con el
// esquema zk1 las dos huellas cambian a la función del circuito y el canje
// recibe una prueba en lugar del secreto; el resto del sistema no cambia.

import { base32Aleatorio, hex } from "./comun";

const FORMATO_CODIGO = /^[0-9A-HJKMNP-TV-Z]{26}$/;
export const FORMATO_HUELLA = /^[0-9a-f]{64}$/;

export function nuevoSecreto(): string {
  return base32Aleatorio(16); // 128 bits
}

export function normalizarCodigo(codigo: unknown): string | null {
  if (typeof codigo !== "string") return null;
  const limpio = codigo.toUpperCase().replace(/[\s-]/g, "");
  return FORMATO_CODIGO.test(limpio) ? limpio : null;
}

async function sha256(texto: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto)));
}

export const compromisoDe = (secreto: string) => sha256(`micopay-vales:v1:vale:${secreto}`);
export const nullifierDe = (secreto: string) => sha256(`micopay-vales:v1:usado:${secreto}`);

// Llave de canje de un negocio: 160 bits. Se entrega una sola vez y la base
// guarda solo su huella.
export const nuevaLlave = () => `llave_${base32Aleatorio(20)}`;
export const huellaLlave = (llave: string) => sha256(`micopay-vales:v1:llave:${llave}`);
