// Plantillas: cada negocio define aquí qué vende (E4, E8).

import { error, esUniqueDe, json, leerJson, type Env } from "./comun";

const FORMATO_ID = /^[a-z0-9][a-z0-9-]{2,40}$/;

export async function listarPlantillas(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT id, nombre, incluye, precio_centavos, vales_por_pedido, vigencia_dias, servicio
       FROM plantillas WHERE activa = 1 ORDER BY creada_en`,
  ).all();
  return json({ plantillas: results });
}

function entero(valor: unknown, min: number, max: number): number | null {
  return Number.isInteger(valor) && (valor as number) >= min && (valor as number) <= max ? (valor as number) : null;
}

function texto(valor: unknown, max: number): string | null {
  return typeof valor === "string" && valor.trim().length > 0 && valor.length <= max ? valor.trim() : null;
}

export async function crearPlantilla(req: Request, env: Env): Promise<Response> {
  const token = req.headers.get("authorization");
  if (!env.ADMIN_TOKEN || token !== `Bearer ${env.ADMIN_TOKEN}`) {
    return error(401, "no_autorizado", "Se requiere el token de administración.");
  }
  const c = await leerJson(req);
  const plantilla = {
    id: typeof c.id === "string" && FORMATO_ID.test(c.id) ? c.id : null,
    nombre: texto(c.nombre, 80),
    incluye: texto(c.incluye, 300),
    precio_centavos: entero(c.precio_centavos, 1, 10_000_000),
    vales_por_pedido: entero(c.vales_por_pedido, 1, 20),
    vigencia_dias: entero(c.vigencia_dias, 1, 365),
    servicio: c.servicio === "catalogo" || c.servicio === "sofia" ? c.servicio : null,
  };
  const faltantes = Object.entries(plantilla)
    .filter(([, v]) => v === null)
    .map(([k]) => k);
  if (faltantes.length) return error(400, "plantilla_invalida", "Campos inválidos o faltantes.", { campos: faltantes });

  try {
    await env.DB.prepare(
      `INSERT INTO plantillas (id, nombre, incluye, precio_centavos, vales_por_pedido, vigencia_dias, servicio, esquema, activa, creada_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'v1', 1, ?)`,
    )
      .bind(
        plantilla.id,
        plantilla.nombre,
        plantilla.incluye,
        plantilla.precio_centavos,
        plantilla.vales_por_pedido,
        plantilla.vigencia_dias,
        plantilla.servicio,
        Date.now(),
      )
      .run();
  } catch (e) {
    if (esUniqueDe(e, "plantillas.id")) return error(409, "plantilla_existente", "Ya existe una plantilla con ese id.");
    throw e;
  }
  return json({ plantilla }, 201);
}
