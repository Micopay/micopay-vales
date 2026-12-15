// Pedido = intento de compra de los vales de una plantilla.
// Los vales nacen "pendiente" junto con el pedido y solo el webhook los activa.

import { compromisoDe, FORMATO_HUELLA, nuevoSecreto } from "./claves";
import { base32Aleatorio, error, esUniqueDe, json, leerJson, type Env } from "./comun";
import { crearQr } from "./pey";

const EXPIRACION_QR_S = 360; // mínimo que acepta Pey

interface Plantilla {
  id: string;
  nombre: string;
  precio_centavos: number;
  vales_por_pedido: number;
  esquema: string;
}

function numRefAleatorio(): string {
  const [n] = crypto.getRandomValues(new Uint32Array(1));
  return String(1_000_000 + (n % 9_000_000)); // 7 dígitos
}

export async function crearPedido(req: Request, env: Env): Promise<Response> {
  const cuerpo = await leerJson(req);
  if (typeof cuerpo.plantilla_id !== "string") {
    return error(400, "plantilla_requerida", "Falta plantilla_id.");
  }
  const plantilla = await env.DB.prepare(
    "SELECT id, nombre, precio_centavos, vales_por_pedido, esquema FROM plantillas WHERE id = ? AND activa = 1",
  )
    .bind(cuerpo.plantilla_id)
    .first<Plantilla>();
  if (!plantilla) return error(404, "plantilla_no_encontrada", "La plantilla no existe o no está activa.");

  // El comprador puede mandar sus propios compromisos (su dispositivo guarda los
  // secretos y MicoPay nunca los ve). Si no los manda, se generan aquí y se
  // devuelven una sola vez; la base solo guarda sus huellas.
  let secretos: string[] | undefined;
  let compromisos: string[];
  if (cuerpo.compromisos !== undefined) {
    const lista = cuerpo.compromisos;
    if (
      !Array.isArray(lista) ||
      lista.length !== plantilla.vales_por_pedido ||
      !lista.every((c) => typeof c === "string" && FORMATO_HUELLA.test(c)) ||
      new Set(lista).size !== lista.length
    ) {
      return error(400, "compromisos_invalidos", `Se esperan ${plantilla.vales_por_pedido} huellas SHA-256 distintas en hexadecimal.`);
    }
    compromisos = lista as string[];
  } else {
    secretos = Array.from({ length: plantilla.vales_por_pedido }, nuevoSecreto);
    compromisos = await Promise.all(secretos.map(compromisoDe));
  }

  const ahora = Date.now();
  const pedidoId = `ped_${base32Aleatorio(10)}`;
  const lote = `${plantilla.id}:${new Date(ahora).toISOString().slice(0, 10)}`;
  let numRef = "";
  for (let intento = 0; ; intento++) {
    numRef = numRefAleatorio();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO pedidos (id, plantilla_id, importe_centavos, num_ref, estado, creado_en) VALUES (?, ?, ?, ?, 'creando', ?)",
        ).bind(pedidoId, plantilla.id, plantilla.precio_centavos, numRef, ahora),
        ...compromisos.map((c, i) =>
          env.DB.prepare(
            "INSERT INTO vales (id, pedido_id, unidad, compromiso, esquema, lote, estado) VALUES (?, ?, ?, ?, ?, ?, 'pendiente')",
          ).bind(`val_${base32Aleatorio(10)}`, pedidoId, i + 1, c, plantilla.esquema, lote),
        ),
      ]);
      break;
    } catch (e) {
      if (esUniqueDe(e, "pedidos.num_ref") && intento < 5) continue;
      if (esUniqueDe(e, "vales.compromiso")) {
        return error(409, "compromiso_repetido", "Uno de los compromisos ya pertenece a otro vale.");
      }
      throw e;
    }
  }

  let qr;
  try {
    qr = await crearQr(env, {
      montoCentavos: plantilla.precio_centavos,
      concepto: plantilla.nombre,
      numRef,
      expiracionS: EXPIRACION_QR_S,
      metadata: { pedido_id: pedidoId },
    });
  } catch (e) {
    console.error("crearQr falló", pedidoId, e);
    await env.DB.prepare("UPDATE pedidos SET estado = 'fallido' WHERE id = ?").bind(pedidoId).run();
    return error(502, "pey_no_disponible", "No se pudo generar el cobro CoDi. Intenta de nuevo.");
  }

  const venceEn = ahora + EXPIRACION_QR_S * 1000;
  await env.DB.prepare("UPDATE pedidos SET codi_qr_id = ?, estado = 'pendiente', qr_vence_en = ? WHERE id = ? AND estado = 'creando'")
    .bind(qr.id, venceEn, pedidoId)
    .run();

  return json(
    {
      pedido: {
        id: pedidoId,
        estado: "pendiente",
        plantilla_id: plantilla.id,
        importe_centavos: plantilla.precio_centavos,
        vales: compromisos.length,
        qr_vence_en: venceEn,
      },
      qr: { codigo: qr.qrString, imagen_png_base64: qr.qrImage },
      // Solo si los generó el servidor. Se muestran una vez y no se guardan.
      ...(secretos ? { secretos } : {}),
    },
    201,
  );
}

// Bitácora del pedido para la pantalla de compra (y el video): qué pasó y cuándo.
export async function eventosDelPedido(id: string, env: Env): Promise<Response> {
  const pedido = await env.DB.prepare("SELECT creado_en, codi_qr_id, qr_vence_en, estado, pagado_en, importe_centavos FROM pedidos WHERE id = ?")
    .bind(id)
    .first<{ creado_en: number; codi_qr_id: string | null; qr_vence_en: number | null; estado: string; pagado_en: number | null; importe_centavos: number }>();
  if (!pedido) return error(404, "pedido_no_encontrado", "El pedido no existe.");
  const { results: pagos } = await env.DB.prepare(
    "SELECT transaction_id, importe_centavos, aplicado, motivo, recibido_en FROM pagos WHERE pedido_id = ? ORDER BY recibido_en",
  )
    .bind(id)
    .all<{ transaction_id: string; importe_centavos: number; aplicado: number; motivo: string; recibido_en: number }>();
  const activos = await env.DB.prepare("SELECT COUNT(*) AS n FROM vales WHERE pedido_id = ? AND estado = 'activo'")
    .bind(id)
    .first<{ n: number }>();

  const pesos = (c: number) => `$${(c / 100).toFixed(2)} MXN`;
  const eventos: { en: number; tipo: string; texto: string }[] = [
    { en: pedido.creado_en, tipo: "pedido", texto: `Pedido creado por ${pesos(pedido.importe_centavos)}` },
  ];
  if (pedido.codi_qr_id) eventos.push({ en: pedido.creado_en, tipo: "qr", texto: "Cobro CoDi generado con la API de Pey" });
  for (const p of pagos) {
    const simulado = p.transaction_id.startsWith("SIM");
    eventos.push({
      en: p.recibido_en,
      tipo: "webhook",
      texto: simulado
        ? `Pago simulado (sin dinero) · firma verificada · ${pesos(p.importe_centavos)}`
        : `Webhook de Pey recibido · firma verificada · ${pesos(p.importe_centavos)}`,
    });
    eventos.push(
      p.aplicado
        ? { en: p.recibido_en, tipo: "pago", texto: simulado ? "Pago simulado aplicado" : "Pago confirmado" }
        : { en: p.recibido_en, tipo: "pago_no_aplicado", texto: `Pago registrado sin emitir vales (${p.motivo.replaceAll("_", " ")})` },
    );
  }
  if (pedido.pagado_en && activos?.n) {
    eventos.push({ en: pedido.pagado_en, tipo: "vales", texto: `${activos.n} vales emitidos` });
  }
  return json({ estado: pedido.estado, qr_vence_en: pedido.qr_vence_en, eventos });
}

export async function verPedido(id: string, env: Env): Promise<Response> {
  const pedido = await env.DB.prepare(
    `SELECT p.id, p.estado, p.plantilla_id, p.importe_centavos, p.qr_vence_en, p.pagado_en,
            (SELECT COUNT(*) FROM vales v WHERE v.pedido_id = p.id) AS vales
       FROM pedidos p WHERE p.id = ?`,
  )
    .bind(id)
    .first();
  if (!pedido) return error(404, "pedido_no_encontrado", "El pedido no existe.");
  return json({ pedido });
}
