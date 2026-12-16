// Canje de vales (docs/DISEÑO.md).
//
// Un solo punto de canje con un `modo`. Hoy existe "codigo" (el comprador
// entrega el secreto). Con el esquema zk1 se agrega "prueba" y la respuesta no
// cambia. El "ya usado" es la inserción del nullifier en `usados`; repetir la
// misma `operacion_id` devuelve el mismo resultado sin gastar otro vale.

import { buscarEnCatalogo } from "./catalogo";
import { compromisoDe, normalizarCodigo, nullifierDe } from "./claves";
import { error, esUniqueDe, json, leerJson, type Env } from "./comun";
import { llaveDelNegocio } from "./negocios";
import { huellaPase, PASE_VIGENCIA_MS, paseDe, servicioSofia, sesionesConfiguradas } from "./sesiones";

const FORMATO_OPERACION = /^[A-Za-z0-9_-]{8,64}$/;

interface Vale {
  id: string;
  estado: "pendiente" | "activo";
  vence_en: number | null;
  servicio: "catalogo" | "sofia" | "entrega";
  plantilla: string;
  incluye: string;
  canje: "autoservicio" | "negocio";
  negocio_id: string | null;
}

async function buscarVale(env: Env, compromiso: string): Promise<Vale | null> {
  return env.DB.prepare(
    `SELECT v.id, v.estado, v.vence_en, CASE WHEN pl.entrega = 1 THEN 'entrega' ELSE pl.servicio END AS servicio, pl.nombre AS plantilla, pl.incluye, pl.canje, pl.negocio_id
       FROM vales v JOIN pedidos pe ON pe.id = v.pedido_id JOIN plantillas pl ON pl.id = pe.plantilla_id
      WHERE v.compromiso = ?`,
  )
    .bind(compromiso)
    .first<Vale>();
}

async function usoDelVale(env: Env, valeId: string) {
  return env.DB.prepare("SELECT usado_en FROM usados WHERE vale_id = ?").bind(valeId).first<{ usado_en: number }>();
}

async function operacionPrevia(env: Env, operacionId: string, compromiso: string): Promise<Response | null> {
  const previa = await env.DB.prepare(
    `SELECT u.resultado, u.usado_en, v.compromiso FROM usados u JOIN vales v ON v.id = u.vale_id WHERE u.operacion_id = ?`,
  )
    .bind(operacionId)
    .first<{ resultado: string; usado_en: number; compromiso: string }>();
  if (!previa) return null;
  if (previa.compromiso !== compromiso) {
    return error(409, "operacion_en_uso", "Esa operacion_id ya se usó con otro vale.");
  }
  let servicio = JSON.parse(previa.resultado);
  if (servicio.tipo === "sofia") servicio = await servicioSofia(env, operacionId, Date.now());
  return json({ canjeado: true, reanudado: true, usado_en: previa.usado_en, servicio });
}

export async function canjear(req: Request, env: Env): Promise<Response> {
  const cuerpo = await leerJson(req);
  if (cuerpo.modo !== "codigo") return error(400, "modo_no_soportado", 'Por ahora el único modo es "codigo".');
  const codigo = normalizarCodigo(cuerpo.codigo);
  if (!codigo) return error(400, "codigo_invalido", "El código del vale no tiene el formato correcto.");
  if (typeof cuerpo.operacion_id !== "string" || !FORMATO_OPERACION.test(cuerpo.operacion_id)) {
    return error(400, "operacion_invalida", "operacion_id debe tener de 8 a 64 caracteres [A-Za-z0-9_-].");
  }
  const operacionId = cuerpo.operacion_id;
  const compromiso = await compromisoDe(codigo);

  const vale = await buscarVale(env, compromiso);
  // Si lo canjea el negocio, la llave se exige también para reanudar.
  let llaveHuella: string | null = null;
  if (vale?.canje === "negocio") {
    const llave = await llaveDelNegocio(req, env, vale.negocio_id ?? "");
    if (llave instanceof Response) return llave;
    llaveHuella = llave.huella;
  }

  const previa = await operacionPrevia(env, operacionId, compromiso);
  if (previa) return previa;

  const ahora = Date.now();
  if (!vale) return error(404, "vale_invalido", "El vale no existe.");
  if (vale.estado !== "activo") return error(409, "vale_no_pagado", "El pago de este vale todavía no se confirma.");
  if (vale.vence_en !== null && vale.vence_en <= ahora) return error(410, "vale_vencido", "El vale ya venció.", { vence_en: vale.vence_en });
  const uso = await usoDelVale(env, vale.id);
  if (uso) return error(409, "ya_usado", "Este vale ya se usó.", { usado_en: uso.usado_en });

  // El servicio se prepara ANTES de gastar el vale, para no gastarlo si la
  // petición está incompleta.
  let servicio: unknown;
  if (vale.servicio === "catalogo") {
    const consulta = typeof cuerpo.consulta === "string" ? cuerpo.consulta.trim() : "";
    if (consulta.length < 2 || consulta.length > 120) {
      return error(400, "consulta_requerida", "Escribe qué refacción buscas (2 a 120 caracteres).");
    }
    servicio = { tipo: "catalogo", ...buscarEnCatalogo(consulta) };
  } else if (vale.servicio === "entrega") {
    // Lo entrega el negocio en persona: el canje dice qué entregar.
    servicio = { tipo: "entrega", nombre: vale.plantilla, incluye: vale.incluye };
  } else if (vale.servicio === "sofia" && sesionesConfiguradas(env)) {
    servicio = { tipo: "sofia" };
  } else {
    return error(501, "servicio_no_disponible", "Este servicio todavía no está disponible.");
  }

  try {
    // El vale y, si aplica, la sesión del servicio se registran en la misma transacción.
    const sentencias = [
      env.DB.prepare(
        `INSERT INTO usados (nullifier, vale_id, operacion_id, resultado, usado_en, llave_huella)
         SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM vales WHERE id = ? AND estado = 'activo' AND vence_en > ?)`,
      ).bind(await nullifierDe(codigo), vale.id, operacionId, JSON.stringify(servicio), ahora, llaveHuella, vale.id, ahora),
    ];
    if (vale.servicio === "sofia") {
      sentencias.push(
        env.DB.prepare(
          `INSERT INTO sesiones (huella, operacion_id, servicio, estado, creada_en, vence_en)
           SELECT ?, ?, 'sofia', 'emitida', ?, ? WHERE EXISTS (SELECT 1 FROM usados WHERE operacion_id = ?)`,
        ).bind(await huellaPase(await paseDe(env, operacionId)), operacionId, ahora, ahora + PASE_VIGENCIA_MS, operacionId),
      );
    }
    const [insercion] = await env.DB.batch(sentencias);
    if (insercion.meta.changes !== 1) return error(410, "vale_vencido", "El vale ya no es válido.");
    if (vale.servicio === "sofia") servicio = await servicioSofia(env, operacionId, ahora);
  } catch (e) {
    if (esUniqueDe(e, "usados.operacion_id")) {
      const repetida = await operacionPrevia(env, operacionId, compromiso);
      if (repetida) return repetida;
    }
    if (esUniqueDe(e, "usados.nullifier") || esUniqueDe(e, "usados.vale_id")) {
      const ganador = await usoDelVale(env, vale.id);
      return error(409, "ya_usado", "Este vale ya se usó.", { usado_en: ganador?.usado_en ?? null });
    }
    throw e;
  }
  return json({ canjeado: true, reanudado: false, usado_en: ahora, servicio });
}

export async function consultarVale(req: Request, env: Env): Promise<Response> {
  const cuerpo = await leerJson(req);
  const codigo = normalizarCodigo(cuerpo.codigo);
  if (!codigo) return error(400, "codigo_invalido", "El código del vale no tiene el formato correcto.");
  const vale = await buscarVale(env, await compromisoDe(codigo));
  if (!vale) return json({ estado: "invalido" }, 404);
  const base = { plantilla: vale.plantilla, servicio: vale.servicio, canje: vale.canje, vence_en: vale.vence_en };
  if (vale.estado !== "activo") return json({ estado: "pendiente", ...base });
  const uso = await usoDelVale(env, vale.id);
  if (uso) return json({ estado: "usado", usado_en: uso.usado_en, ...base });
  if (vale.vence_en !== null && vale.vence_en <= Date.now()) return json({ estado: "vencido", ...base });
  return json({ estado: "disponible", ...base });
}
