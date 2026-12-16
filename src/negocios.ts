// Negocios y sus llaves de canje.
//
// Una plantilla con canje = "negocio" solo se canjea con una llave vigente de
// ese negocio. Cada llave se entrega una sola vez; la base guarda su huella.

import { huellaLlave, nuevaLlave } from "./claves";
import { bearer, error, esAdmin, esJurado, esUniqueDe, json, leerJson, type Env } from "./comun";

export const FORMATO_ID = /^[a-z0-9][a-z0-9-]{2,40}$/;

function nombreValido(valor: unknown, max: number): string | null {
  return typeof valor === "string" && valor.trim().length > 0 && valor.length <= max ? valor.trim() : null;
}

async function insertarLlave(env: Env, negocioId: string, nombre: string) {
  const llave = nuevaLlave();
  const sentencia = env.DB.prepare("INSERT INTO llaves (huella, negocio_id, nombre, creada_en) VALUES (?, ?, ?, ?)").bind(
    await huellaLlave(llave),
    negocioId,
    nombre,
    Date.now(),
  );
  return { llave, sentencia };
}

export async function crearNegocio(req: Request, env: Env): Promise<Response> {
  if (!esAdmin(req, env) && !esJurado(req, env)) return error(401, "no_autorizado", "Se requiere el token de administración.");
  const c = await leerJson(req);
  const id = typeof c.id === "string" && FORMATO_ID.test(c.id) ? c.id : null;
  const nombre = nombreValido(c.nombre, 80);
  if (!id || !nombre) return error(400, "negocio_invalido", "Faltan id o nombre del negocio.");
  const nombreLlave = nombreValido(c.llave_nombre, 40) ?? "principal";

  const { llave, sentencia } = await insertarLlave(env, id, nombreLlave);
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO negocios (id, nombre, creado_en) VALUES (?, ?, ?)").bind(id, nombre, Date.now()),
      sentencia,
    ]);
  } catch (e) {
    if (esUniqueDe(e, "negocios.id")) return error(409, "negocio_existente", "Ya existe un negocio con ese id.");
    throw e;
  }
  return json({ negocio: { id, nombre }, llave, llave_nombre: nombreLlave, aviso: "Guarda la llave: no se vuelve a mostrar." }, 201);
}

export async function crearLlave(negocioId: string, req: Request, env: Env): Promise<Response> {
  if (!esAdmin(req, env)) return error(401, "no_autorizado", "Se requiere el token de administración.");
  const c = await leerJson(req);
  const nombre = nombreValido(c.nombre, 40);
  if (!nombre) return error(400, "llave_invalida", "Falta el nombre de la llave (por ejemplo, la sucursal).");
  const existe = await env.DB.prepare("SELECT 1 FROM negocios WHERE id = ?").bind(negocioId).first();
  if (!existe) return error(404, "negocio_no_encontrado", "El negocio no existe.");
  const { llave, sentencia } = await insertarLlave(env, negocioId, nombre);
  await sentencia.run();
  return json({ negocio_id: negocioId, llave, llave_nombre: nombre, aviso: "Guarda la llave: no se vuelve a mostrar." }, 201);
}

// Devuelve la huella de la llave si es vigente y de ese negocio; si no, la
// respuesta de error. No gasta nada: se revisa antes de tocar el vale.
export async function llaveDelNegocio(req: Request, env: Env, negocioId: string): Promise<{ huella: string } | Response> {
  const llave = bearer(req);
  if (!llave) return error(401, "llave_requerida", "Este vale lo canjea el negocio: se requiere su llave de canje.");
  const huella = await huellaLlave(llave);
  const fila = await env.DB.prepare("SELECT negocio_id, revocada_en FROM llaves WHERE huella = ?")
    .bind(huella)
    .first<{ negocio_id: string; revocada_en: number | null }>();
  if (!fila || fila.revocada_en !== null) return error(401, "llave_invalida", "La llave de canje no es válida.");
  if (fila.negocio_id !== negocioId) return error(403, "llave_de_otro_negocio", "Esta llave es de otro negocio.");
  return { huella };
}
