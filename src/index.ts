import { canjear, consultarVale } from "./canjes";
import { error, ErrorDePeticion, json, leerJson, simulacionPermitida, type Env } from "./comun";
import { firmar } from "./firma";
import { crearLlave, crearNegocio } from "./negocios";
import { crearPedido, eventosDelPedido, verPedido } from "./pedidos";
import { crearPlantilla, listarPlantillas } from "./plantillas";
import { iniciarSesion, validarSesion } from "./sesiones";
import { recibirWebhook } from "./webhook";

// Arma un webhook firmado como lo haría Pey y lo procesa por el mismo camino que
// uno real. El transaction_id empieza con "SIM": el registro lo marca como simulado.
async function simularPago(req: Request, env: Env): Promise<Response> {
  const c = await leerJson(req);
  const pedido = await env.DB.prepare(
    `SELECT pe.codi_qr_id, pe.importe_centavos, pe.num_ref, pl.permite_simular
       FROM pedidos pe JOIN plantillas pl ON pl.id = pe.plantilla_id WHERE pe.id = ?`,
  )
    .bind(c.pedido_id)
    .first<{ codi_qr_id: string | null; importe_centavos: number; num_ref: string; permite_simular: number }>();
  if (!pedido?.codi_qr_id) return error(404, "pedido_no_encontrado", "El pedido no existe o no tiene QR.");
  if (!simulacionPermitida(env, req, pedido.permite_simular)) {
    return error(403, "simulacion_no_permitida", "Este vale solo se activa con un pago real.");
  }
  // En modo real no se aceptan importes ni ids a la medida: solo un pago simulado limpio.
  const aMedida = env.PEY_MODE !== "live";
  const centavos = aMedida && typeof c.importe_centavos === "number" ? c.importe_centavos : pedido.importe_centavos;
  const cuerpo = JSON.stringify({
    type: "codi.qr.payment_received",
    amount: centavos / 100,
    codiQrId: pedido.codi_qr_id,
    numRef: pedido.num_ref,
    transactionId: aMedida && typeof c.transaction_id === "string" ? c.transaction_id : `SIM${crypto.randomUUID()}`,
    datePaid: Math.floor(Date.now() / 1000),
    ...(env.PEY_BANK_ACCOUNT_ID ? { bankAccountId: env.PEY_BANK_ACCOUNT_ID } : {}),
  });
  const webhookId = aMedida && typeof c.webhook_id === "string" ? c.webhook_id : `msg_${crypto.randomUUID()}`;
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
  if (metodo === "POST" && pathname === "/api/dev/simular-pago") return simularPago(req, env);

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
