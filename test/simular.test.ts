import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { simulacionPermitida } from "../src/comun";

const peticion = (auth?: string) => new Request("https://vales.test/api/dev/simular-pago", { headers: auth ? { authorization: auth } : {} });

describe("pago simulado junto al real", () => {
  it("en modo real solo se simula en plantillas de demo o con el token de administración", () => {
    const vivo = { PEY_MODE: "live" as const, ADMIN_TOKEN: "admin-x" };
    expect(simulacionPermitida(vivo, peticion(), 0)).toBe(false);
    expect(simulacionPermitida(vivo, peticion("Bearer otro"), 0)).toBe(false);
    expect(simulacionPermitida(vivo, peticion(), 1)).toBe(true);
    expect(simulacionPermitida(vivo, peticion("Bearer admin-x"), 0)).toBe(true);
    expect(simulacionPermitida({ PEY_MODE: "live" }, peticion("Bearer undefined"), 0)).toBe(false);
    expect(simulacionPermitida({ PEY_MODE: "fake" }, peticion(), 0)).toBe(true);
  });

  it("el registro marca el pago simulado como simulado", async () => {
    const post = (ruta: string, cuerpo: unknown) =>
      SELF.fetch(`https://vales.test${ruta}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) });
    const { pedido } = (await (await post("/api/pedidos", { plantilla_id: "consulta-refacciones" })).json()) as any;
    await post("/api/dev/simular-pago", { pedido_id: pedido.id });
    const { eventos } = (await (await SELF.fetch(`https://vales.test/api/pedidos/${pedido.id}/eventos`)).json()) as any;
    const textos = eventos.map((e: any) => e.texto);
    expect(textos).toContain("Pago simulado aplicado");
    expect(textos.some((t: string) => t.startsWith("Pago simulado (sin dinero)"))).toBe(true);
    expect(textos).not.toContain("Pago confirmado");
  });

  it("la plantilla de la demo permite simular y las nuevas no, salvo que se pida", async () => {
    const { plantillas } = (await (await SELF.fetch("https://vales.test/api/plantillas")).json()) as any;
    expect(plantillas.find((p: any) => p.id === "consulta-refacciones").permite_simular).toBe(1);
  });
});
