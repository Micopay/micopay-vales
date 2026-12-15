import { canjear, consultarVale } from "./canjes";
import { error, ErrorDePeticion, json, leerJson, type Env } from "./comun";
import { firmar } from "./firma";
import { crearLlave, crearNegocio } from "./negocios";
import { crearPedido, eventosDelPedido, verPedido } from "./pedidos";
import { crearPlantilla, listarPlantillas } from "./plantillas";
import { iniciarSesion, validarSesion } from "./sesiones";
import { recibirWebhook } from "./webhook";

// Solo en modo "fake": arma un webhook firmado como lo haría Pey y lo procesa
// por el mismo camino que uno real. Nunca existe en modo "live".
async function simularPago(req: Request, env: Env): Promise<Response> {
  const c = await leerJson(req);
  const pedido = await env.DB.prepare("SELECT codi_qr_id, importe_centavos, num_ref FROM pedidos WHERE id = ?")
    .bind(c.pedido_id)
    .first<{ codi_qr_id: string | null; importe_centavos: number; num_ref: string }>();
  if (!pedido?.codi_qr_id) return error(404, "pedido_no_encontrado", "El pedido no existe o no tiene QR.");
  const centavos = typeof c.importe_centavos === "number" ? c.importe_centavos : pedido.importe_centavos;
  const cuerpo = JSON.stringify({
    type: "codi.qr.payment_received",
    amount: centavos / 100,
    codiQrId: pedido.codi_qr_id,
    numRef: pedido.num_ref,
    transactionId: typeof c.transaction_id === "string" ? c.transaction_id : `SIM${crypto.randomUUID()}`,
    datePaid: Math.floor(Date.now() / 1000),
    ...(env.PEY_BANK_ACCOUNT_ID ? { bankAccountId: env.PEY_BANK_ACCOUNT_ID } : {}),
  });
  const webhookId = typeof c.webhook_id === "string" ? c.webhook_id : `msg_${crypto.randomUUID()}`;
  const headers = await firmar(env.PEY_WEBHOOK_SECRET, webhookId, Math.floor(Date.now() / 1000), cuerpo);
  return recibirWebhook(new Request("https://local/webhooks/pey", { method: "POST", headers, body: cuerpo }), env);
}

async function enrutar(req: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(req.url);
  const metodo = req.method;

  if (metodo === "GET" && pathname === "/api/salud") return json({ ok: true, modo_pey: env.PEY_MODE });
  if (metodo === "GET" && pathname === "/api/plantillas") return listarPlantillas(env);
  if (metodo === "POST" && pathname === "/api/plantillas") return crearPlantilla(req, env);
  if (metodo === "POST" && pathname === "/api/negocios") return crearNegocio(req, env);
  const llaves = pathname.match(/^\/api\/negocios\/([a-z0-9][a-z0-9-]{2,40})\/llaves$/);
  if (metodo === "POST" && llaves) return crearLlave(llaves[1], req, env);
  if (metodo === "POST" && pathname === "/api/pedidos") return crearPedido(req, env);
  const pedido = pathname.match(/^\/api\/pedidos\/(ped_[0-9A-Z]{16})(\/eventos)?$/);
  if (metodo === "GET" && pedido) return pedido[2] ? eventosDelPedido(pedido[1], env) : verPedido(pedido[1], env);
  if (metodo === "POST" && pathname === "/api/vales/consultar") return consultarVale(req, env);
  if (metodo === "POST" && pathname === "/api/canjes") return canjear(req, env);
  if (metodo === "POST" && pathname === "/webhooks/pey") return recibirWebhook(req, env);
  if (metodo === "POST" && pathname === "/api/sesiones/iniciar") return iniciarSesion(req, env);
  if (metodo === "POST" && pathname === "/api/sesiones/validar") return validarSesion(req, env);
  if (metodo === "POST" && pathname === "/api/dev/simular-pago" && env.PEY_MODE === "fake") return simularPago(req, env);

  if (pathname.startsWith("/api/") || pathname.startsWith("/webhooks/")) return error(404, "no_encontrado", "Ruta no encontrada.");
  return env.ASSETS.fetch(req);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await enrutar(req, env);
    } catch (e) {
      if (e instanceof ErrorDePeticion) return e.respuesta;
      console.error(e);
      return error(500, "error_interno", "Ocurrió un error inesperado.");
    }
  },
} satisfies ExportedHandler<Env>;
