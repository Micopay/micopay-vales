import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { firmar } from "../src/firma";

const CUENTA = "01JCUENTAPRUEBAS0000000000";

async function post(ruta: string, cuerpo: unknown, headers: Record<string, string> = {}) {
  const res = await SELF.fetch(`https://vales.test${ruta}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(cuerpo),
  });
  return { status: res.status, cuerpo: (await res.json()) as any };
}
const deSofia = { authorization: "Bearer sofia-pruebas" };
const op = () => `op_${crypto.randomUUID()}`;

beforeAll(async () => {
  const r = await post(
    "/api/plantillas",
    { id: "prueba-sofia", nombre: "Prueba de SofIA", incluye: "Una conversación por vale", precio_centavos: 1, vales_por_pedido: 2, vigencia_dias: 30, servicio: "sofia" },
    { authorization: "Bearer admin-pruebas" },
  );
  expect([201, 409]).toContain(r.status);
});

async function valesDeSofia() {
  const p = await post("/api/pedidos", { plantilla_id: "prueba-sofia" });
  const { codi_qr_id } = (await env.DB.prepare("SELECT codi_qr_id FROM pedidos WHERE id = ?").bind(p.cuerpo.pedido.id).first<{ codi_qr_id: string }>())!;
  const cuerpo = JSON.stringify({
    type: "codi.qr.payment_received",
    amount: 0.01,
    codiQrId: codi_qr_id,
    transactionId: `TX${crypto.randomUUID()}`,
    bankAccountId: CUENTA,
  });
  const headers = await firmar(env.PEY_WEBHOOK_SECRET, `msg_${crypto.randomUUID()}`, Math.floor(Date.now() / 1000), cuerpo);
  await SELF.fetch("https://vales.test/webhooks/pey", { method: "POST", headers, body: cuerpo });
  return p.cuerpo.secretos as string[];
}

async function canjear(codigo: string, operacion = op()) {
  return { operacion, ...(await post("/api/canjes", { modo: "codigo", codigo, operacion_id: operacion })) };
}

describe("sesiones de SofIA", () => {
  it("el canje entrega un pase en el cuerpo y la base guarda solo su huella", async () => {
    const [codigo] = await valesDeSofia();
    const r = await canjear(codigo);
    expect(r.status).toBe(200);
    expect(r.cuerpo.servicio).toMatchObject({ tipo: "sofia", estado: "emitida", url: "https://sofia.test/demo/entrar" });
    const pase = r.cuerpo.servicio.pase as string;
    expect(pase.length).toBeGreaterThan(20);
    const volcado = JSON.stringify((await env.DB.prepare("SELECT * FROM sesiones").all()).results) + JSON.stringify((await env.DB.prepare("SELECT * FROM usados").all()).results);
    expect(volcado).not.toContain(pase);
  });

  it("un pase abre una sola sesión y la sesión se valida en cada acceso", async () => {
    const [codigo] = await valesDeSofia();
    const { cuerpo } = await canjear(codigo);
    const inicio = await post("/api/sesiones/iniciar", { pase: cuerpo.servicio.pase }, deSofia);
    expect(inicio.status).toBe(200);
    const token = inicio.cuerpo.sesion_token;

    const otra = await post("/api/sesiones/iniciar", { pase: cuerpo.servicio.pase }, deSofia);
    expect(otra).toMatchObject({ status: 409, cuerpo: { error: "pase_no_valido" } });

    expect((await post("/api/sesiones/validar", { sesion_token: token }, deSofia)).cuerpo.valida).toBe(true);
    expect((await post("/api/sesiones/validar", { sesion_token: "INVENTADO" }, deSofia)).status).toBe(401);
  });

  it("iniciar o validar sin el secreto de SofIA no funciona", async () => {
    const [codigo] = await valesDeSofia();
    const { cuerpo } = await canjear(codigo);
    expect((await post("/api/sesiones/iniciar", { pase: cuerpo.servicio.pase })).status).toBe(401);
    expect((await post("/api/sesiones/iniciar", { pase: cuerpo.servicio.pase }, { authorization: "Bearer otro" })).status).toBe(401);
    expect((await post("/api/sesiones/validar", { sesion_token: "x" })).status).toBe(401);
    // El pase sigue sirviendo para el backend correcto.
    expect((await post("/api/sesiones/iniciar", { pase: cuerpo.servicio.pase }, deSofia)).status).toBe(200);
  });

  it("un pase inventado o vencido no abre nada", async () => {
    const inventado = await post("/api/sesiones/iniciar", { pase: "pase-inventado-que-no-existe-0000" }, deSofia);
    expect(inventado.status).toBe(409);

    const [codigo] = await valesDeSofia();
    const { cuerpo, operacion } = await canjear(codigo);
    await env.DB.prepare("UPDATE sesiones SET vence_en = ? WHERE operacion_id = ?").bind(Date.now() - 1000, operacion).run();
    expect((await post("/api/sesiones/iniciar", { pase: cuerpo.servicio.pase }, deSofia)).status).toBe(409);
  });

  it("reanudar la operación devuelve el mismo pase, no gasta otro vale ni abre una segunda sesión", async () => {
    const [codigo, otro] = await valesDeSofia();
    const primera = await canjear(codigo);
    // El pod falla antes de abrir la sesión: el usuario reanuda la misma operación.
    const reanudada = await post("/api/canjes", { modo: "codigo", codigo, operacion_id: primera.operacion });
    expect(reanudada.cuerpo.reanudado).toBe(true);
    expect(reanudada.cuerpo.servicio.pase).toBe(primera.cuerpo.servicio.pase);
    expect((await post("/api/vales/consultar", { codigo: otro })).cuerpo.estado).toBe("disponible");

    expect((await post("/api/sesiones/iniciar", { pase: primera.cuerpo.servicio.pase }, deSofia)).status).toBe(200);
    const despues = await post("/api/canjes", { modo: "codigo", codigo, operacion_id: primera.operacion });
    expect(despues.cuerpo.servicio).toMatchObject({ tipo: "sofia", estado: "iniciada" });
    expect(despues.cuerpo.servicio.pase).toBeUndefined();
    expect((await post("/api/vales/consultar", { codigo: otro })).cuerpo.estado).toBe("disponible");
  });

  it("reanudar después de que venció el plazo sin abrir sesión renueva el mismo pase", async () => {
    const [codigo] = await valesDeSofia();
    const primera = await canjear(codigo);
    await env.DB.prepare("UPDATE sesiones SET vence_en = ? WHERE operacion_id = ?").bind(Date.now() - 1000, primera.operacion).run();
    const reanudada = await post("/api/canjes", { modo: "codigo", codigo, operacion_id: primera.operacion });
    expect(reanudada.cuerpo.servicio.pase).toBe(primera.cuerpo.servicio.pase);
    expect((await post("/api/sesiones/iniciar", { pase: primera.cuerpo.servicio.pase }, deSofia)).status).toBe(200);
  });

  it("el mismo vale con otra operación sigue rechazado", async () => {
    const [codigo] = await valesDeSofia();
    await canjear(codigo);
    expect((await canjear(codigo)).cuerpo.error).toBe("ya_usado");
  });
});
