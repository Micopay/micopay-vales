export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  PEY_MODE: "fake" | "live";
  PEY_API_URL: string;
  PEY_API_KEY?: string;
  PEY_WEBHOOK_SECRET: string;
  PEY_BANK_ACCOUNT_ID?: string;
  ADMIN_TOKEN?: string;
  JURADO_TOKEN?: string; // acceso de prueba limitado; borrar el secreto lo apaga
  SESIONES_SECRET?: string; // deriva los pases de sesión
  SOFIA_SECRET?: string; // compartido con el backend de SofIA
  SOFIA_DEMO_URL?: string; // destino del POST con el pase
}

export const DIA_MS = 86_400_000;

export function json(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export function error(estado: number, codigo: string, mensaje: string, extra: Record<string, unknown> = {}): Response {
  return json({ error: codigo, mensaje, ...extra }, estado);
}

export class ErrorDePeticion extends Error {
  constructor(readonly respuesta: Response) {
    super("petición inválida");
  }
}

const MAX_CUERPO = 16_384;

export async function leerJson(req: Request): Promise<Record<string, unknown>> {
  const texto = await req.text();
  if (texto.length > MAX_CUERPO) throw new ErrorDePeticion(error(413, "cuerpo_muy_grande", "El cuerpo excede 16 KB."));
  try {
    const valor = JSON.parse(texto);
    if (valor && typeof valor === "object" && !Array.isArray(valor)) return valor as Record<string, unknown>;
  } catch {
    // cae al error de abajo
  }
  throw new ErrorDePeticion(error(400, "json_invalido", "El cuerpo debe ser un objeto JSON."));
}

// Base32 de Crockford: sin I, L, O ni U, para que un código se pueda dictar o teclear.
const ALFABETO = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function base32Aleatorio(bytes: number): string {
  const datos = crypto.getRandomValues(new Uint8Array(bytes));
  let bits = 0;
  let acumulado = 0;
  let salida = "";
  for (const b of datos) {
    acumulado = (acumulado << 8) | b;
    bits += 8;
    while (bits >= 5) {
      salida += ALFABETO[(acumulado >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) salida += ALFABETO[(acumulado << (5 - bits)) & 31];
  return salida;
}

export function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function esUniqueDe(e: unknown, tablaColumna: string): boolean {
  const mensaje = e instanceof Error ? `${e.message} ${(e.cause as Error | undefined)?.message ?? ""}` : String(e);
  return mensaje.includes("UNIQUE constraint failed") && mensaje.includes(tablaColumna);
}

export function esAdmin(req: Request, env: Env): boolean {
  return Boolean(env.ADMIN_TOKEN) && req.headers.get("authorization") === `Bearer ${env.ADMIN_TOKEN}`;
}

// El jurado (o cualquier prueba externa) puede dar de alta negocios y vales,
// pero sus vales cuestan $0.01 y aceptan pago simulado: con su token no se
// cobra de verdad a nadie ni se toca nada del administrador.
export function esJurado(req: Request, env: Env): boolean {
  return Boolean(env.JURADO_TOKEN) && req.headers.get("authorization") === `Bearer ${env.JURADO_TOKEN}`;
}

export function bearer(req: Request): string | null {
  return req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? null;
}

// Quién puede simular un pago. En modo "fake" todo es de prueba. En modo "live"
// conviven el cobro real y el simulado, pero el simulado solo se permite en
// plantillas de demostración o al administrador: si no, regalaría vales.
export function simulacionPermitida(env: Pick<Env, "PEY_MODE" | "ADMIN_TOKEN">, req: Request, permiteSimular: number): boolean {
  if (env.PEY_MODE !== "live") return true;
  return permiteSimular === 1 || (Boolean(env.ADMIN_TOKEN) && req.headers.get("authorization") === `Bearer ${env.ADMIN_TOKEN}`);
}
