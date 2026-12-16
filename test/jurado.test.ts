import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { simulacionPermitida } from "../src/comun";

const admin = { authorization: "Bearer admin-pruebas" };
const jurado = { authorization: "Bearer jurado-pruebas" };

async function post(ruta: string, cuerpo: unknown, headers: Record<string, string> = {}) {
  const res = await SELF.fetch(`https://vales.test${ruta}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(cuerpo),
  });
  return { status: res.status, cuerpo: (await res.json()) as any };
}

const plantilla = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  nombre: "Balatas",
  incluye: "Un juego de balatas",
  precio_centavos: 42000,
  vales_por_pedido: 1,
  vigencia_dias: 30,
  servicio: "entrega",
  ...extra,
});

describe("token de jurado", () => {
  it("da de alta un negocio y recibe su llave", async () => {
    const r = await post("/api/negocios", { id: "neg-jurado-uno", nombre: "Taller del jurado" }, jurado);
    expect(r.status).toBe(201);
    expect(r.cuerpo.llave).toBeTruthy();
  });

  it("sus vales quedan en $0.01 y con pago simulado, aunque pida otra cosa", async () => {
    const r = await post("/api/plantillas", plantilla("balatas-jurado", { permite_simular: false, canje: "negocio", negocio_id: "neg-jurado-uno" }), jurado);
    expect(r.status).toBe(201);
    const fila = await env.DB.prepare("SELECT precio_centavos, permite_simular FROM plantillas WHERE id = ?").bind("balatas-jurado").first();
    expect(fila).toEqual({ precio_centavos: 1, permite_simular: 1 });
  });

  it("el administrador sigue fijando el precio", async () => {
    expect((await post("/api/plantillas", plantilla("balatas-admin"), admin)).status).toBe(201);
    const fila = await env.DB.prepare("SELECT precio_centavos, permite_simular FROM plantillas WHERE id = ?").bind("balatas-admin").first();
    expect(fila).toEqual({ precio_centavos: 42000, permite_simular: 0 });
  });

  it("no puede crear llaves de otros negocios", async () => {
    await post("/api/negocios", { id: "neg-ajeno", nombre: "Negocio ajeno" }, admin);
    expect((await post("/api/negocios/neg-ajeno/llaves", { nombre: "intruso" }, jurado)).status).toBe(401);
  });

  it("en modo real no simula pagos de plantillas que no lo permiten", () => {
    const vivo = { PEY_MODE: "live" as const, ADMIN_TOKEN: "admin-x", JURADO_TOKEN: "jurado-x" };
    const peticion = new Request("https://vales.test/api/dev/simular-pago", { headers: { authorization: "Bearer jurado-x" } });
    expect(simulacionPermitida(vivo, peticion, 0)).toBe(false);
    expect(simulacionPermitida(vivo, peticion, 1)).toBe(true);
  });
});
