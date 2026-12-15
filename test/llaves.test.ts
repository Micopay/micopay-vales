import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { firmar } from "../src/firma";

const CUENTA = "01JCUENTAPRUEBAS0000000000";
const admin = { authorization: "Bearer admin-pruebas" };

async function post(ruta: string, cuerpo: unknown, headers: Record<string, string> = {}) {
  const res = await SELF.fetch(`https://vales.test${ruta}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(cuerpo),
  });
  return { status: res.status, cuerpo: (await res.json()) as any };
}
const conLlave = (llave: string) => ({ authorization: `Bearer ${llave}` });
const op = () => `op_${crypto.randomUUID()}`;

let llaveTaller: string;
let llaveOtro: string;

beforeAll(async () => {
  const taller = await post("/api/negocios", { id: "taller-pruebas", nombre: "Taller de pruebas" }, admin);
  expect(taller.status).toBe(201);
  llaveTaller = taller.cuerpo.llave;
  llaveOtro = (await post("/api/negocios", { id: "otro-negocio", nombre: "Otro negocio" }, admin)).cuerpo.llave;
  const plantilla = await post(
    "/api/plantillas",
    { id: "cotizacion-mostrador", nombre: "Cotización en mostrador", incluye: "Una cotización", precio_centavos: 1, vales_por_pedido: 2, vigencia_dias: 30, servicio: "catalogo", canje: "negocio", negocio_id: "taller-pruebas" },
    admin,
  );
  expect(plantilla.status).toBe(201);
});

async function vales(plantilla = "cotizacion-mostrador") {
  const p = await post("/api/pedidos", { plantilla_id: plantilla });
  const { codi_qr_id } = (await env.DB.prepare("SELECT codi_qr_id FROM pedidos WHERE id = ?").bind(p.cuerpo.pedido.id).first<{ codi_qr_id: string }>())!;
  const cuerpo = JSON.stringify({ type: "codi.qr.payment_received", amount: 0.01, codiQrId: codi_qr_id, transactionId: `TX${crypto.randomUUID()}`, bankAccountId: CUENTA });
  const headers = await firmar(env.PEY_WEBHOOK_SECRET, `msg_${crypto.randomUUID()}`, Math.floor(Date.now() / 1000), cuerpo);
  await SELF.fetch("https://vales.test/webhooks/pey", { method: "POST", headers, body: cuerpo });
  return p.cuerpo.secretos as string[];
}

const canjear = (codigo: string, headers: Record<string, string> = {}, operacion = op()) =>
  post("/api/canjes", { modo: "codigo", codigo, operacion_id: operacion, consulta: "balatas" }, headers);

describe("llave de canje por negocio", () => {
  it("la llave se entrega una vez y la base guarda solo su huella", async () => {
    const volcado = JSON.stringify((await env.DB.prepare("SELECT * FROM llaves").all()).results);
    expect(volcado).not.toContain(llaveTaller);
    expect(volcado).toContain("taller-pruebas");
  });

  it("sin llave se rechaza y el vale sigue disponible", async () => {
    const [codigo] = await vales();
    const r = await canjear(codigo);
    expect(r).toMatchObject({ status: 401, cuerpo: { error: "llave_requerida" } });
    expect((await post("/api/vales/consultar", { codigo })).cuerpo).toMatchObject({ estado: "disponible", canje: "negocio" });
  });

  it("una llave inventada o la de otro negocio no canjean", async () => {
    const [codigo] = await vales();
    expect((await canjear(codigo, conLlave("llave_INVENTADA"))).cuerpo.error).toBe("llave_invalida");
    expect(await canjear(codigo, conLlave(llaveOtro))).toMatchObject({ status: 403, cuerpo: { error: "llave_de_otro_negocio" } });
    expect((await post("/api/vales/consultar", { codigo })).cuerpo.estado).toBe("disponible");
  });

  it("con la llave del negocio canjea, registra la llave y no deja repetir", async () => {
    const [codigo] = await vales();
    const operacion = op();
    const r = await canjear(codigo, conLlave(llaveTaller), operacion);
    expect(r.status).toBe(200);
    const uso = await env.DB.prepare("SELECT l.nombre, l.negocio_id FROM usados u JOIN llaves l ON l.huella = u.llave_huella WHERE u.operacion_id = ?")
      .bind(operacion)
      .first();
    expect(uso).toEqual({ nombre: "principal", negocio_id: "taller-pruebas" });
    expect((await canjear(codigo, conLlave(llaveTaller))).cuerpo.error).toBe("ya_usado");
  });

  it("reanudar también exige la llave", async () => {
    const [codigo] = await vales();
    const operacion = op();
    expect((await canjear(codigo, conLlave(llaveTaller), operacion)).status).toBe(200);
    expect((await canjear(codigo, {}, operacion)).status).toBe(401);
    expect((await canjear(codigo, conLlave(llaveTaller), operacion)).cuerpo.reanudado).toBe(true);
  });

  it("una segunda llave del mismo negocio sirve y una revocada no", async () => {
    const sucursal = await post("/api/negocios/taller-pruebas/llaves", { nombre: "sucursal centro" }, admin);
    expect(sucursal.status).toBe(201);
    const [uno, dos] = await vales();
    expect((await canjear(uno, conLlave(sucursal.cuerpo.llave))).status).toBe(200);
    await env.DB.prepare("UPDATE llaves SET revocada_en = ? WHERE nombre = 'sucursal centro'").bind(Date.now()).run();
    expect((await canjear(dos, conLlave(sucursal.cuerpo.llave))).cuerpo.error).toBe("llave_invalida");
  });

  it("los vales de autoservicio se siguen canjeando sin llave", async () => {
    const [codigo] = await vales("consulta-refacciones");
    expect((await canjear(codigo)).status).toBe(200);
  });

  it("crear negocios y plantillas de negocio exige admin y un negocio existente", async () => {
    expect((await post("/api/negocios", { id: "sin-token", nombre: "X" })).status).toBe(401);
    expect((await post("/api/negocios/taller-pruebas/llaves", { nombre: "x" })).status).toBe(401);
    expect((await post("/api/negocios/no-existe/llaves", { nombre: "x" }, admin)).status).toBe(404);
    const sinNegocio = await post(
      "/api/plantillas",
      { id: "sin-negocio", nombre: "X", incluye: "X", precio_centavos: 1, vales_por_pedido: 1, vigencia_dias: 1, servicio: "catalogo", canje: "negocio" },
      admin,
    );
    expect(sinNegocio.cuerpo.error).toBe("negocio_requerido");
  });
});
