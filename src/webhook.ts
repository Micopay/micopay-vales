// Webhook de Pey (PLAN.md §6.2, pasos 2 a 4). Es lo ÚNICO que confirma un pago.
//
// Todo pasa en un solo batch de D1 (una transacción): se registra el evento y el
// pago, y solo si el pago se aplica se marcan el pedido como pagado y sus vales
// como activos. Las restricciones únicas hacen que un evento repetido o
// concurrente no emita nada más:
//   - webhook_eventos.webhook_id    → mismo evento reenviado
//   - pagos.transaction_id          → mismo pago con otro webhook-id
//   - pagos_un_aplicado_por_pedido  → segundo pago al mismo QR

import { DIA_MS, error, esUniqueDe, json, type Env } from "./comun";
import { verificarFirma } from "./firma";

const TIPO_PAGO = "codi.qr.payment_received";

interface PagoQr {
  transactionId: string;
  codiQrId: string;
  importeCentavos: number;
  bankAccountId: string | null;
  pagadoEnMs: number | null;
}

// La documentación muestra los campos al nivel raíz; si Pey los envuelve en
// `data` (como sugiere Standard Webhooks), también se aceptan. Confirmar con el
// primer evento real en portal.pey.mx → Webhook Logs.
function leerPago(evento: Record<string, unknown>): PagoQr | null {
  const d = (typeof evento.data === "object" && evento.data !== null ? evento.data : evento) as Record<string, unknown>;
  if (typeof d.transactionId !== "string" || typeof d.codiQrId !== "string") return null;
  if (typeof d.amount !== "number" || !Number.isFinite(d.amount) || d.amount <= 0) return null;
  return {
    transactionId: d.transactionId,
    codiQrId: d.codiQrId,
    importeCentavos: Math.round(d.amount * 100), // Pey manda pesos
    bankAccountId: typeof d.bankAccountId === "string" ? d.bankAccountId : null,
    pagadoEnMs: typeof d.datePaid === "number" ? d.datePaid * 1000 : null,
  };
}

export async function recibirWebhook(req: Request, env: Env): Promise<Response> {
  const cuerpo = await req.text(); // sin procesar: la firma se calcula sobre esto
  const ahora = Date.now();
  const firma = await verificarFirma(env.PEY_WEBHOOK_SECRET, req.headers, cuerpo, ahora);
  if (!firma.ok) return error(401, firma.motivo, "Firma de webhook inválida.");

  let evento: Record<string, unknown>;
  try {
    evento = JSON.parse(cuerpo);
  } catch {
    return error(400, "json_invalido", "El cuerpo no es JSON.");
  }
  const tipo = typeof evento.type === "string" ? evento.type : "desconocido";
  const pago = tipo === TIPO_PAGO ? leerPago(evento) : null;

  if (!pago) {
    // Otro tipo de evento o un pago mal formado: se registra y no se reintenta.
    const resultado = tipo === TIPO_PAGO ? "pago_mal_formado" : "ignorado";
    await env.DB.prepare(
      "INSERT INTO webhook_eventos (webhook_id, tipo, recibido_en, resultado) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
    )
      .bind(firma.webhookId, tipo, ahora, resultado)
      .run();
    return json({ resultado });
  }

  const cuentaOk = !env.PEY_BANK_ACCOUNT_ID || pago.bankAccountId === env.PEY_BANK_ACCOUNT_ID ? 1 : 0;
  const yaAplicado = "EXISTS (SELECT 1 FROM pagos x WHERE x.pedido_id = p.id AND x.aplicado = 1)";
  const pedidoDelPago = "(SELECT pedido_id FROM pagos WHERE transaction_id = ?1 AND aplicado = 1)";

  try {
    const resultados = await env.DB.batch([
      env.DB.prepare("INSERT INTO webhook_eventos (webhook_id, tipo, recibido_en, resultado) VALUES (?, ?, ?, 'procesado')").bind(
        firma.webhookId,
        tipo,
        ahora,
      ),
      env.DB.prepare(
        `INSERT INTO pagos (transaction_id, codi_qr_id, pedido_id, importe_centavos, bank_account_id,
                            aplicado, motivo, pagado_en, recibido_en, crudo)
         SELECT ?1, ?2, p.id, ?3, ?4,
                CASE WHEN p.id IS NULL OR p.estado <> 'pendiente' OR ${yaAplicado}
                          OR p.importe_centavos <> ?3 OR ?5 = 0
                     THEN 0 ELSE 1 END,
                CASE WHEN p.id IS NULL THEN 'pedido_desconocido'
                     WHEN p.estado = 'pagado' OR ${yaAplicado} THEN 'pago_extra'
                     WHEN p.estado <> 'pendiente' THEN 'pedido_no_pendiente'
                     WHEN p.importe_centavos <> ?3 THEN 'importe_incorrecto'
                     WHEN ?5 = 0 THEN 'cuenta_destino_incorrecta'
                     ELSE 'aplicado' END,
                ?6, ?7, ?8
           FROM (SELECT 1) AS uno LEFT JOIN pedidos p ON p.codi_qr_id = ?2`,
      ).bind(pago.transactionId, pago.codiQrId, pago.importeCentavos, pago.bankAccountId, cuentaOk, pago.pagadoEnMs, ahora, cuerpo),
      env.DB.prepare(`UPDATE pedidos SET estado = 'pagado', pagado_en = ?2 WHERE estado = 'pendiente' AND id = ${pedidoDelPago}`).bind(
        pago.transactionId,
        ahora,
      ),
      env.DB.prepare(
        `UPDATE vales SET estado = 'activo', activado_en = ?2,
                vence_en = ?2 + ?3 * (SELECT pl.vigencia_dias FROM pedidos pe JOIN plantillas pl ON pl.id = pe.plantilla_id
                                       WHERE pe.id = vales.pedido_id)
          WHERE estado = 'pendiente' AND pedido_id = ${pedidoDelPago}`,
      ).bind(pago.transactionId, ahora, DIA_MS),
      env.DB.prepare("SELECT aplicado, motivo, pedido_id FROM pagos WHERE transaction_id = ?").bind(pago.transactionId),
    ]);
    const registro = resultados[4].results[0] as { aplicado: number; motivo: string; pedido_id: string | null };
    const valesActivados = resultados[3].meta.changes;
    if (!registro.aplicado) console.warn("pago no aplicado", pago.transactionId, registro.motivo);
    return json({ resultado: registro.motivo, pedido_id: registro.pedido_id, vales_activados: valesActivados });
  } catch (e) {
    if (esUniqueDe(e, "webhook_eventos.webhook_id") || esUniqueDe(e, "pagos.transaction_id")) {
      return json({ resultado: "duplicado" });
    }
    throw e; // 500: que Pey reintente
  }
}
