// Sesiones para servicios externos (WP7, E9: SofIA es el servicio que se canjea).
//
// Al canjear un vale de SofIA se emite un PASE. El pase viaja solo en cuerpos
// de peticiones POST (nunca en una URL) y la base guarda solo su huella. La web
// de SofIA lo cambia UNA vez por una sesión con `POST /api/sesiones/iniciar`, y
// el backend de SofIA revisa esa sesión en cada acceso a la conversación con
// `POST /api/sesiones/validar`.
//
// El pase se deriva de la operación de canje (HMAC), así que reanudar la misma
// operación devuelve el mismo pase sin guardarlo y sin gastar otro vale. Una vez
// iniciada la sesión, reanudar ya no entrega pase: no hay segunda sesión.

import { base32Aleatorio, error, hex, json, leerJson, type Env } from "./comun";

export const PASE_VIGENCIA_MS = 10 * 60_000;
export const SESION_DURACION_MS = 10 * 60_000;

async function sha256(texto: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto)));
}

export const huellaPase = (pase: string) => sha256(`micopay-vales:pase:${pase}`);
const huellaSesion = (token: string) => sha256(`micopay-vales:sesion:${token}`);

export async function paseDe(env: Env, operacionId: string): Promise<string> {
  const llave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(env.SESIONES_SECRET)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const firma = await crypto.subtle.sign("HMAC", llave, new TextEncoder().encode(`pase:${operacionId}`));
  return btoa(String.fromCharCode(...new Uint8Array(firma)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export const sesionesConfiguradas = (env: Env) => Boolean(env.SESIONES_SECRET && env.SOFIA_SECRET);

// Lo que ve quien canjeó: el pase (mientras no se haya iniciado) y a dónde llevarlo.
export async function servicioSofia(env: Env, operacionId: string, ahora: number): Promise<Record<string, unknown>> {
  const sesion = await env.DB.prepare("SELECT estado, vence_en, sesion_vence_en FROM sesiones WHERE operacion_id = ?")
    .bind(operacionId)
    .first<{ estado: string; vence_en: number; sesion_vence_en: number | null }>();
  if (!sesion) return { tipo: "sofia", estado: "sin_sesion" };
  if (sesion.estado === "iniciada") {
    return { tipo: "sofia", estado: "iniciada", sesion_vence_en: sesion.sesion_vence_en };
  }
  let venceEn = sesion.vence_en;
  if (venceEn <= ahora) {
    // El vale ya se gastó pero la sesión nunca se abrió (pod caído, túnel roto):
    // reanudar renueva el plazo del MISMO pase.
    venceEn = ahora + PASE_VIGENCIA_MS;
    await env.DB.prepare("UPDATE sesiones SET vence_en = ? WHERE operacion_id = ? AND estado = 'emitida'").bind(venceEn, operacionId).run();
  }
  return { tipo: "sofia", estado: "emitida", pase: await paseDe(env, operacionId), pase_vence_en: venceEn, url: env.SOFIA_DEMO_URL ?? null };
}

function autorizado(req: Request, env: Env): boolean {
  return Boolean(env.SOFIA_SECRET) && req.headers.get("authorization") === `Bearer ${env.SOFIA_SECRET}`;
}

export async function iniciarSesion(req: Request, env: Env): Promise<Response> {
  if (!autorizado(req, env)) return error(401, "no_autorizado", "Solo el backend del servicio puede iniciar sesiones.");
  const { pase } = await leerJson(req);
  if (typeof pase !== "string" || pase.length < 20 || pase.length > 100) return error(400, "pase_invalido", "Pase inválido.");
  const ahora = Date.now();
  const token = base32Aleatorio(20);
  const fila = await env.DB.prepare(
    `UPDATE sesiones SET estado = 'iniciada', iniciada_en = ?1, sesion_huella = ?2, sesion_vence_en = ?3
      WHERE huella = ?4 AND estado = 'emitida' AND vence_en > ?1
      RETURNING servicio, sesion_vence_en`,
  )
    .bind(ahora, await huellaSesion(token), ahora + SESION_DURACION_MS, await huellaPase(pase))
    .first<{ servicio: string; sesion_vence_en: number }>();
  // No se distingue entre inventado, vencido o ya usado.
  if (!fila) return error(409, "pase_no_valido", "El pase no existe, venció o ya se usó.");
  return json({ sesion_token: token, servicio: fila.servicio, vence_en: fila.sesion_vence_en });
}

export async function validarSesion(req: Request, env: Env): Promise<Response> {
  if (!autorizado(req, env)) return error(401, "no_autorizado", "Solo el backend del servicio puede validar sesiones.");
  const { sesion_token: token } = await leerJson(req);
  if (typeof token !== "string" || token.length > 64) return json({ valida: false }, 401);
  const fila = await env.DB.prepare("SELECT servicio, sesion_vence_en FROM sesiones WHERE sesion_huella = ? AND sesion_vence_en > ?")
    .bind(await huellaSesion(token), Date.now())
    .first<{ servicio: string; sesion_vence_en: number }>();
  if (!fila) return json({ valida: false }, 401);
  return json({ valida: true, servicio: fila.servicio, vence_en: fila.sesion_vence_en });
}
