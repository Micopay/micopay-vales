import { env, SELF } from "cloudflare:test";
import { expect, it } from "vitest";
import { firmar } from "../src/firma";

// Forma exacta del ejemplo de https://docs.pey.mx/docs/webhooks/codi/qr/
it("procesa el aviso de pago con la forma documentada por Pey", async () => {
  const res = await SELF.fetch("https://vales.test/api/pedidos", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ plantilla_id: "consulta-refacciones" }),
  });
  const pedido = ((await res.json()) as any).pedido;
  const { codi_qr_id, num_ref } = (await env.DB.prepare("SELECT codi_qr_id, num_ref FROM pedidos WHERE id = ?").bind(pedido.id).first<any>())!;
  const cuerpo = JSON.stringify({
    amount: 0.01,
    apiKeyId: "01M3QMMR6X9CBVDY1SF3G8QWNW",
    bankAccountId: "01JCUENTAPRUEBAS0000000000",
    codiQrId: codi_qr_id,
    concept: "Consulta al catálogo de refacciones",
    datePaid: Math.floor(Date.now() / 1000),
    metadata: { clabe: "012180015826225713", bankCode: "40012", accountType: "40", description: "", trackingKey: "MBAN01002512150001", externalMetadata: { pedido_id: pedido.id } },
    numRef: num_ref,
    transactionId: "01M3QR8H0RH0XBCKYYD242YXNV",
    type: "codi.qr.payment_received",
  });
  const headers = await firmar(env.PEY_WEBHOOK_SECRET, "msg_doc_1", Math.floor(Date.now() / 1000), cuerpo);
  const r = await SELF.fetch("https://vales.test/webhooks/pey", { method: "POST", headers, body: cuerpo });
  expect(await r.json()).toMatchObject({ resultado: "aplicado", pedido_id: pedido.id, vales_activados: 2 });
});
