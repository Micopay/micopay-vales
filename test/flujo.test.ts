import { env, SELF } from "cloudflare:test";
import { Webhook } from "standardwebhooks";
import { describe, expect, it } from "vitest";
import { compromisoDe, nuevoSecreto } from "../src/claves";
import { firmar } from "../src/firma";

const CUENTA = "01JCUENTAPRUEBAS0000000000";

async function api(ruta: string, cuerpo?: unknown) {
  const res = await SELF.fetch(`https://vales.test${ruta}`, {
    method: cuerpo === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { status: res.status, cuerpo: (await res.json()) as any };
}

async function nuevoPedido(extra: Record<string, unknown> = {}) {
  const r = await api("/api/pedidos", { plantilla_id: "consulta-refacciones", ...extra });
  expect(r.status).toBe(201);
  const fila = await env.DB.prepare("SELECT codi_qr_id FROM pedidos WHERE id = ?").bind(r.cuerpo.pedido.id).first<{ codi_qr_id: string }>();
  return { id: r.cuerpo.pedido.id as string, qrId: fila!.codi_qr_id, secretos: r.cuerpo.secretos as string[] | undefined };
}

function eventoPago(qrId: string, o: { tx?: string; pesos?: number; cuenta?: string | null } = {}) {
  return JSON.stringify({
    type: "codi.qr.payment_received",
    amount: o.pesos ?? 0.01,
    codiQrId: qrId,
    numRef: "1234567",
    transactionId: o.tx ?? `TX${crypto.randomUUID()}`,
    datePaid: Math.floor(Date.now() / 1000),
    ...(o.cuenta === null ? {} : { bankAccountId: o.cuenta ?? CUENTA }),
  });
}

async function webhook(cuerpo: string, o: { id?: string; marcaS?: number; secreto?: string } = {}) {
  const headers = await firmar(
    o.secreto ?? env.PEY_WEBHOOK_SECRET,
    o.id ?? `msg_${crypto.randomUUID()}`,
    o.marcaS ?? Math.floor(Date.now() / 1000),
    cuerpo,
  );
  const res = await SELF.fetch("https://vales.test/webhooks/pey", { method: "POST", headers, body: cuerpo });
  return { status: res.status, cuerpo: (await res.json()) as any };
}

async function conteos(pedidoId: string) {
  return env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM vales WHERE pedido_id = ?1 AND estado = 'activo') AS activos,
            (SELECT COUNT(*) FROM vales WHERE pedido_id = ?1) AS vales,
            (SELECT COUNT(*) FROM pagos WHERE pedido_id = ?1 AND aplicado = 1) AS aplicados,
            (SELECT estado FROM pedidos WHERE id = ?1) AS estado`,
  )
    .bind(pedidoId)
    .first<{ activos: number; vales: number; aplicados: number; estado: string }>();
}

async function pedidoPagado() {
  const p = await nuevoPedido();
  const r = await webhook(eventoPago(p.qrId));
  expect(r.cuerpo.resultado).toBe("aplicado");
  return p;
}

const op = () => `op_${crypto.randomUUID()}`;

describe("pedido y confirmación de pago", () => {
  it("un pago correcto emite exactamente dos vales", async () => {
    const p = await nuevoPedido();
    expect(p.secretos).toHaveLength(2);
    expect(await conteos(p.id)).toEqual({ activos: 0, vales: 2, aplicados: 0, estado: "pendiente" });

    const r = await webhook(eventoPago(p.qrId));
    expect(r).toEqual({ status: 200, cuerpo: { resultado: "aplicado", pedido_id: p.id, vales_activados: 2 } });
    expect(await conteos(p.id)).toEqual({ activos: 2, vales: 2, aplicados: 1, estado: "pagado" });
    expect((await api("/api/vales/consultar", { codigo: p.secretos![0] })).cuerpo.estado).toBe("disponible");
  });

  it("la base nunca guarda el secreto del vale", async () => {
    const p = await pedidoPagado();
    const { results } = await env.DB.prepare("SELECT * FROM vales WHERE pedido_id = ?").bind(p.id).all();
    const volcado = JSON.stringify(results);
    for (const s of p.secretos!) expect(volcado).not.toContain(s);
  });

  it("acepta una firma hecha con la librería oficial de Standard Webhooks", async () => {
    const p = await nuevoPedido();
    const cuerpo = eventoPago(p.qrId);
    const id = `msg_${crypto.randomUUID()}`;
    const fecha = new Date();
    const firma = new Webhook(env.PEY_WEBHOOK_SECRET).sign(id, fecha, cuerpo);
    const res = await SELF.fetch("https://vales.test/webhooks/pey", {
      method: "POST",
      headers: { "webhook-id": id, "webhook-timestamp": String(Math.floor(fecha.getTime() / 1000)), "webhook-signature": firma },
      body: cuerpo,
    });
    expect(res.status).toBe(200);
    expect(await conteos(p.id)).toMatchObject({ activos: 2 });
  });

  it("el mismo webhook reenviado no emite más vales", async () => {
    const p = await nuevoPedido();
    const cuerpo = eventoPago(p.qrId);
    await webhook(cuerpo, { id: "msg_repetido_1" });
    const otra = await webhook(cuerpo, { id: "msg_repetido_1" });
    expect(otra.cuerpo.resultado).toBe("duplicado");
    expect(await conteos(p.id)).toEqual({ activos: 2, vales: 2, aplicados: 1, estado: "pagado" });
  });

  it("el mismo pago con otro webhook-id no emite más vales", async () => {
    const p = await nuevoPedido();
    const cuerpo = eventoPago(p.qrId, { tx: "TX-MISMO-PAGO" });
    await webhook(cuerpo);
    expect((await webhook(cuerpo)).cuerpo.resultado).toBe("duplicado");
    expect(await conteos(p.id)).toMatchObject({ activos: 2, aplicados: 1 });
  });

  it("un segundo pago al mismo QR se registra pero no emite vales", async () => {
    const p = await pedidoPagado();
    const r = await webhook(eventoPago(p.qrId));
    expect(r.cuerpo).toMatchObject({ resultado: "pago_extra", vales_activados: 0 });
    const pagos = await env.DB.prepare("SELECT aplicado FROM pagos WHERE pedido_id = ? ORDER BY recibido_en").bind(p.id).all();
    expect(pagos.results.map((x: any) => x.aplicado)).toEqual([1, 0]);
    expect(await conteos(p.id)).toMatchObject({ activos: 2, vales: 2 });
  });

  it("webhooks simultáneos del mismo pedido emiten solo dos vales", async () => {
    const p = await nuevoPedido();
    const mismo = eventoPago(p.qrId, { tx: `TX-CONC-${p.id}` });
    const respuestas = await Promise.all([
      ...Array.from({ length: 4 }, () => webhook(mismo)),
      ...Array.from({ length: 4 }, () => webhook(eventoPago(p.qrId))),
    ]);
    expect(respuestas.every((r) => r.status === 200)).toBe(true);
    expect(await conteos(p.id)).toEqual({ activos: 2, vales: 2, aplicados: 1, estado: "pagado" });
  });

  it("rechaza una firma inválida sin registrar nada", async () => {
    const p = await nuevoPedido();
    const cuerpo = eventoPago(p.qrId, { tx: "TX-FIRMA-MALA" });
    const r = await webhook(cuerpo, { secreto: "whsec_b3Ryby1zZWNyZXRvLWRpc3RpbnRvLTEyMzQ1Ng==" });
    expect(r.status).toBe(401);
    expect(await env.DB.prepare("SELECT 1 FROM pagos WHERE transaction_id = 'TX-FIRMA-MALA'").first()).toBeNull();
    expect(await conteos(p.id)).toMatchObject({ activos: 0, estado: "pendiente" });
  });

  it("rechaza un cuerpo alterado después de firmar", async () => {
    const p = await nuevoPedido();
    const original = eventoPago(p.qrId, { pesos: 0.01 });
    const headers = await firmar(env.PEY_WEBHOOK_SECRET, "msg_alterado", Math.floor(Date.now() / 1000), original);
    const alterado = original.replace('"amount":0.01', '"amount":100');
    const res = await SELF.fetch("https://vales.test/webhooks/pey", { method: "POST", headers, body: alterado });
    expect(res.status).toBe(401);
  });

  it("rechaza una firma con marca de tiempo vieja", async () => {
    const p = await nuevoPedido();
    const r = await webhook(eventoPago(p.qrId), { marcaS: Math.floor(Date.now() / 1000) - 3600 });
    expect(r).toMatchObject({ status: 401, cuerpo: { error: "marca_fuera_de_tiempo" } });
  });

  it("un importe incorrecto no emite vales", async () => {
    const p = await nuevoPedido();
    const r = await webhook(eventoPago(p.qrId, { pesos: 0.02 }));
    expect(r.cuerpo.resultado).toBe("importe_incorrecto");
    expect(await conteos(p.id)).toMatchObject({ activos: 0, estado: "pendiente" });
    const canje = await api("/api/canjes", { modo: "codigo", codigo: p.secretos![0], operacion_id: op(), consulta: "balatas" });
    expect(canje).toMatchObject({ status: 409, cuerpo: { error: "vale_no_pagado" } });
  });

  it("un pago a otra cuenta destino no emite vales", async () => {
    const p = await nuevoPedido();
    const r = await webhook(eventoPago(p.qrId, { cuenta: "01JOTRACUENTA0000000000000" }));
    expect(r.cuerpo.resultado).toBe("cuenta_destino_incorrecta");
    expect(await conteos(p.id)).toMatchObject({ activos: 0 });
  });

  it("un pago a un QR desconocido se registra sin efectos", async () => {
    const r = await webhook(eventoPago("QR-QUE-NO-EXISTE"));
    expect(r.cuerpo.resultado).toBe("pedido_desconocido");
  });

  it("un evento de pago mal formado se registra y no truena", async () => {
    const cuerpo = JSON.stringify({ type: "codi.qr.payment_received", amount: "diez" });
    expect((await webhook(cuerpo)).cuerpo.resultado).toBe("pago_mal_formado");
  });

  it("acepta los campos dentro de `data`", async () => {
    const p = await nuevoPedido();
    const plano = JSON.parse(eventoPago(p.qrId));
    const r = await webhook(JSON.stringify({ type: plano.type, data: plano }));
    expect(r.cuerpo.resultado).toBe("aplicado");
  });

  it("con compromisos del comprador, el servidor no devuelve ni conoce los secretos", async () => {
    const secretos = [nuevoSecreto(), nuevoSecreto()];
    const compromisos = await Promise.all(secretos.map(compromisoDe));
    const p = await nuevoPedido({ compromisos });
    expect(p.secretos).toBeUndefined();
    await webhook(eventoPago(p.qrId));
    const canje = await api("/api/canjes", { modo: "codigo", codigo: secretos[1], operacion_id: op(), consulta: "bomba de agua jetta" });
    expect(canje.status).toBe(200);
  });

  it("rechaza compromisos repetidos o mal formados", async () => {
    const c = await compromisoDe(nuevoSecreto());
    expect((await api("/api/pedidos", { plantilla_id: "consulta-refacciones", compromisos: [c, c] })).status).toBe(400);
    expect((await api("/api/pedidos", { plantilla_id: "consulta-refacciones", compromisos: ["xyz", c] })).status).toBe(400);
    const otro = await compromisoDe(nuevoSecreto());
    await nuevoPedido({ compromisos: [c, otro] });
    const repetido = await api("/api/pedidos", { plantilla_id: "consulta-refacciones", compromisos: [c, await compromisoDe(nuevoSecreto())] });
    expect(repetido).toMatchObject({ status: 409, cuerpo: { error: "compromiso_repetido" } });
  });

  it("el pago simulado (modo fake) usa el mismo camino que Pey", async () => {
    const p = await nuevoPedido();
    const r = await api("/api/dev/simular-pago", { pedido_id: p.id });
    expect(r.cuerpo.resultado).toBe("aplicado");
    const otra = await api("/api/dev/simular-pago", { pedido_id: p.id });
    expect(otra.cuerpo.resultado).toBe("pago_extra");
    expect(await conteos(p.id)).toMatchObject({ activos: 2, aplicados: 1 });
  });
});

describe("bitácora del pedido", () => {
  it("muestra cobro, webhook, pago y vales en orden, y el pago extra como no aplicado", async () => {
    const p = await pedidoPagado();
    await webhook(eventoPago(p.qrId));
    const r = await api(`/api/pedidos/${p.id}/eventos`);
    expect(r.cuerpo.estado).toBe("pagado");
    expect(r.cuerpo.eventos.map((e: any) => e.tipo)).toEqual(["pedido", "qr", "webhook", "pago", "webhook", "pago_no_aplicado", "vales"]);
    expect(r.cuerpo.eventos.at(-1).texto).toBe("2 vales emitidos");
  });

  it("una ruta de API que no existe no cae en las pantallas", async () => {
    expect((await api("/api/no-existe")).status).toBe(404);
  });
});

describe("canje", () => {
  it("canjea, entrega el servicio y rechaza el mismo vale otra vez", async () => {
    const p = await pedidoPagado();
    const r = await api("/api/canjes", { modo: "codigo", codigo: p.secretos![0], operacion_id: op(), consulta: "balatas para Tsuru 2015" });
    expect(r.status).toBe(200);
    expect(r.cuerpo.servicio.resultados[0]).toMatchObject({ pieza: "Balatas delanteras", numeroParte: "MV-BD-0417" });

    const otra = await api("/api/canjes", { modo: "codigo", codigo: p.secretos![0], operacion_id: op(), consulta: "balatas" });
    expect(otra).toMatchObject({ status: 409, cuerpo: { error: "ya_usado" } });
    expect((await api("/api/vales/consultar", { codigo: p.secretos![0] })).cuerpo.estado).toBe("usado");
    expect((await api("/api/vales/consultar", { codigo: p.secretos![1] })).cuerpo.estado).toBe("disponible");
  });

  it("reanudar la misma operación devuelve el mismo resultado sin gastar otro vale", async () => {
    const p = await pedidoPagado();
    const operacion = op();
    const primera = await api("/api/canjes", { modo: "codigo", codigo: p.secretos![0], operacion_id: operacion, consulta: "filtro aveo" });
    const segunda = await api("/api/canjes", { modo: "codigo", codigo: p.secretos![0], operacion_id: operacion, consulta: "otra cosa" });
    expect(segunda.status).toBe(200);
    expect(segunda.cuerpo.reanudado).toBe(true);
    expect(segunda.cuerpo.servicio).toEqual(primera.cuerpo.servicio);
    expect((await api("/api/vales/consultar", { codigo: p.secretos![1] })).cuerpo.estado).toBe("disponible");
  });

  it("una operacion_id no se puede usar con otro vale", async () => {
    const p = await pedidoPagado();
    const operacion = op();
    await api("/api/canjes", { modo: "codigo", codigo: p.secretos![0], operacion_id: operacion, consulta: "radiador" });
    const r = await api("/api/canjes", { modo: "codigo", codigo: p.secretos![1], operacion_id: operacion, consulta: "radiador" });
    expect(r).toMatchObject({ status: 409, cuerpo: { error: "operacion_en_uso" } });
    expect((await api("/api/vales/consultar", { codigo: p.secretos![1] })).cuerpo.estado).toBe("disponible");
  });

  it("canjes simultáneos del mismo vale: solo uno gana", async () => {
    const p = await pedidoPagado();
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, () => api("/api/canjes", { modo: "codigo", codigo: p.secretos![0], operacion_id: op(), consulta: "bateria" })),
    );
    expect(respuestas.filter((r) => r.status === 200)).toHaveLength(1);
    expect(respuestas.filter((r) => r.status === 409 && r.cuerpo.error === "ya_usado")).toHaveLength(9);
  });

  it("sin consulta no se gasta el vale", async () => {
    const p = await pedidoPagado();
    const r = await api("/api/canjes", { modo: "codigo", codigo: p.secretos![0], operacion_id: op() });
    expect(r).toMatchObject({ status: 400, cuerpo: { error: "consulta_requerida" } });
    expect((await api("/api/vales/consultar", { codigo: p.secretos![0] })).cuerpo.estado).toBe("disponible");
  });

  it("un vale vencido se rechaza", async () => {
    const p = await pedidoPagado();
    await env.DB.prepare("UPDATE vales SET vence_en = ? WHERE pedido_id = ?").bind(Date.now() - 1000, p.id).run();
    const r = await api("/api/canjes", { modo: "codigo", codigo: p.secretos![0], operacion_id: op(), consulta: "balatas" });
    expect(r).toMatchObject({ status: 410, cuerpo: { error: "vale_vencido" } });
    expect((await api("/api/vales/consultar", { codigo: p.secretos![0] })).cuerpo.estado).toBe("vencido");
  });

  it("un código inventado no existe", async () => {
    const r = await api("/api/canjes", { modo: "codigo", codigo: nuevoSecreto(), operacion_id: op(), consulta: "balatas" });
    expect(r).toMatchObject({ status: 404, cuerpo: { error: "vale_invalido" } });
  });

  it("el código se acepta con guiones, espacios y minúsculas", async () => {
    const p = await pedidoPagado();
    const s = p.secretos![0];
    const escrito = `${s.slice(0, 6)}-${s.slice(6, 13)} ${s.slice(13)}`.toLowerCase();
    expect((await api("/api/vales/consultar", { codigo: escrito })).cuerpo.estado).toBe("disponible");
  });

  it("un modo distinto de 'codigo' todavía no existe", async () => {
    const r = await api("/api/canjes", { modo: "prueba", prueba: "x", operacion_id: op() });
    expect(r).toMatchObject({ status: 400, cuerpo: { error: "modo_no_soportado" } });
  });
});

describe("plantillas", () => {
  it("lista la plantilla de la demo", async () => {
    const r = await api("/api/plantillas");
    expect(r.cuerpo.plantillas.map((p: any) => p.id)).toContain("consulta-refacciones");
  });

  it("crear una plantilla exige el token de administración", async () => {
    const plantilla = {
      id: "diez-viajes",
      nombre: "10 viajes",
      incluye: "Un viaje por vale",
      precio_centavos: 18000,
      vales_por_pedido: 10,
      vigencia_dias: 60,
      servicio: "catalogo",
    };
    expect((await api("/api/plantillas", plantilla)).status).toBe(401);
    const res = await SELF.fetch("https://vales.test/api/plantillas", {
      method: "POST",
      headers: { authorization: "Bearer admin-pruebas", "content-type": "application/json" },
      body: JSON.stringify(plantilla),
    });
    expect(res.status).toBe(201);
  });
});
