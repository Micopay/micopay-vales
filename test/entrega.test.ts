import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const admin = { authorization: "Bearer admin-pruebas" };
async function post(ruta: string, cuerpo: unknown, headers: Record<string, string> = {}) {
  const res = await SELF.fetch(`https://vales.test${ruta}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(cuerpo),
  });
  return { status: res.status, cuerpo: (await res.json()) as any };
}

describe("vales de entrega (catálogo importado)", () => {
  it("el canje dice qué entregar, sin pedir consulta, y no se repite", async () => {
    const creada = await post(
      "/api/plantillas",
      { id: "balatas-prueba", nombre: "Balatas delanteras", incluye: "Número de parte: BAL-2041", precio_centavos: 42000, vales_por_pedido: 1, vigencia_dias: 30, servicio: "entrega" },
      admin,
    );
    expect(creada.status).toBe(201);
    const { pedido, secretos } = (await post("/api/pedidos", { plantilla_id: "balatas-prueba" })).cuerpo;
    await post("/api/dev/simular-pago", { pedido_id: pedido.id });
    const operacion = `op_${crypto.randomUUID()}`;
    const canje = await post("/api/canjes", { modo: "codigo", codigo: secretos[0], operacion_id: operacion });
    expect(canje.status).toBe(200);
    expect(canje.cuerpo.servicio).toEqual({ tipo: "entrega", nombre: "Balatas delanteras", incluye: "Número de parte: BAL-2041" });
    expect((await post("/api/canjes", { modo: "codigo", codigo: secretos[0], operacion_id: `op_${crypto.randomUUID()}` })).cuerpo.error).toBe("ya_usado");
    expect((await post("/api/canjes", { modo: "codigo", codigo: secretos[0], operacion_id: operacion })).cuerpo.reanudado).toBe(true);
  });
});
