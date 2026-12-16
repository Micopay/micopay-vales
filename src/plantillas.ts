// Plantillas: cada negocio define aquí qué vende (E4, E8).

import { error, esAdmin, esJurado, esUniqueDe, json, leerJson, type Env } from "./comun";
import { FORMATO_ID } from "./negocios";

export async function listarPlantillas(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT id, nombre, incluye, precio_centavos, vales_por_pedido, vigencia_dias,
            CASE WHEN entrega = 1 THEN 'entrega' ELSE servicio END AS servicio, canje, permite_simular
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
  const jurado = !esAdmin(req, env) && esJurado(req, env);
  if (!esAdmin(req, env) && !jurado) return error(401, "no_autorizado", "Se requiere el token de administración.");
  const c = await leerJson(req);
  // Con el token de jurado el precio queda en $0.01 y se puede simular el pago.
  if (jurado) {
    c.precio_centavos = 1;
    c.permite_simular = true;
  }
  const plantilla = {
    id: typeof c.id === "string" && FORMATO_ID.test(c.id) ? c.id : null,
    nombre: texto(c.nombre, 80),
    incluye: texto(c.incluye, 300),
    precio_centavos: entero(c.precio_centavos, 1, 10_000_000),
    vales_por_pedido: entero(c.vales_por_pedido, 1, 20),
    vigencia_dias: entero(c.vigencia_dias, 1, 365),
    servicio: c.servicio === "catalogo" || c.servicio === "sofia" || c.servicio === "entrega" ? c.servicio : null,
  };
  const faltantes = Object.entries(plantilla)
    .filter(([, v]) => v === null)
    .map(([k]) => k);
  if (faltantes.length) return error(400, "plantilla_invalida", "Campos inválidos o faltantes.", { campos: faltantes });

  // Autoservicio: el servicio lo entrega un sistema en el instante del canje.
  // Negocio: lo entrega una persona y solo una llave de ese negocio canjea.
  const canje = c.canje === undefined || c.canje === "autoservicio" ? "autoservicio" : c.canje === "negocio" ? "negocio" : null;
  if (!canje) return error(400, "plantilla_invalida", 'canje debe ser "autoservicio" o "negocio".', { campos: ["canje"] });
  let negocioId: string | null = null;
  if (canje === "negocio") {
    negocioId = typeof c.negocio_id === "string" ? c.negocio_id : null;
    const existe = negocioId && (await env.DB.prepare("SELECT 1 FROM negocios WHERE id = ?").bind(negocioId).first());
    if (!existe) return error(400, "negocio_requerido", "Un vale que canjea el negocio necesita un negocio_id existente.");
  }

  try {
    await env.DB.prepare(
      `INSERT INTO plantillas (id, nombre, incluye, precio_centavos, vales_por_pedido, vigencia_dias, servicio, canje, negocio_id, permite_simular, entrega, esquema, activa, creada_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'v1', 1, ?)`,
    )
      .bind(
        plantilla.id,
        plantilla.nombre,
        plantilla.incluye,
        plantilla.precio_centavos,
        plantilla.vales_por_pedido,
        plantilla.vigencia_dias,
        // "entrega" se guarda como catálogo + entrega = 1 (migración 0006).
        plantilla.servicio === "entrega" ? "catalogo" : plantilla.servicio,
        canje,
        negocioId,
        c.permite_simular === true ? 1 : 0,
        plantilla.servicio === "entrega" ? 1 : 0,
        Date.now(),
      )
      .run();
  } catch (e) {
    if (esUniqueDe(e, "plantillas.id")) return error(409, "plantilla_existente", "Ya existe una plantilla con ese id.");
    throw e;
  }
  return json({ plantilla: { ...plantilla, canje, negocio_id: negocioId, permite_simular: c.permite_simular === true } }, 201);
}
