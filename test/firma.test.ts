import { describe, expect, it } from "vitest";
import { verificarFirma } from "../src/firma";

const CUERPO = '{"type":"codi.qr.payment_received","amount":0.01}';

async function firmaCon(llave: Uint8Array, contenido: string) {
  const k = await crypto.subtle.importKey("raw", llave, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(contenido)))));
}

function encabezados(prefijo: string, id: string, marca: string, firma: string) {
  return new Headers({ [`${prefijo}-id`]: id, [`${prefijo}-timestamp`]: marca, [`${prefijo}-signature`]: `v1,${firma}` });
}

describe("variantes de la firma de Pey", () => {
  const ahora = Date.now();
  const marca = String(Math.floor(ahora / 1000));

  it("acepta un secreto que no es base64 (se usan sus bytes tal cual)", async () => {
    const secreto = "whsec_6f1c2a9e-3b7d-4c8e-9a10-2b3c4d5e6f70";
    const firma = await firmaCon(new TextEncoder().encode(secreto.slice(6)), `msg_1.${marca}.${CUERPO}`);
    expect(await verificarFirma(secreto, encabezados("webhook", "msg_1", marca, firma), CUERPO, ahora)).toEqual({ ok: true, webhookId: "msg_1" });
  });

  it("acepta encabezados con prefijo svix-", async () => {
    const secreto = "whsec_cHJ1ZWJhcy1zb2xhbWVudGUtbm8tZXMtcmVhbA==";
    const llave = Uint8Array.from(atob(secreto.slice(6)), (c) => c.charCodeAt(0));
    const firma = await firmaCon(llave, `msg_2.${marca}.${CUERPO}`);
    expect((await verificarFirma(secreto, encabezados("svix", "msg_2", marca, firma), CUERPO, ahora)).ok).toBe(true);
  });

  it("acepta la marca de tiempo en milisegundos", async () => {
    const secreto = "whsec_cHJ1ZWJhcy1zb2xhbWVudGUtbm8tZXMtcmVhbA==";
    const llave = Uint8Array.from(atob(secreto.slice(6)), (c) => c.charCodeAt(0));
    const marcaMs = String(ahora);
    const firma = await firmaCon(llave, `msg_3.${marcaMs}.${CUERPO}`);
    expect((await verificarFirma(secreto, encabezados("webhook", "msg_3", marcaMs, firma), CUERPO, ahora)).ok).toBe(true);
  });

  it("con otro secreto la firma sigue siendo inválida en todas las variantes", async () => {
    const firma = await firmaCon(new TextEncoder().encode("secreto-de-un-atacante"), `msg_4.${marca}.${CUERPO}`);
    const r = await verificarFirma("whsec_6f1c2a9e-3b7d-4c8e-9a10-2b3c4d5e6f70", encabezados("webhook", "msg_4", marca, firma), CUERPO, ahora);
    expect(r).toEqual({ ok: false, motivo: "firma_invalida" });
  });
});
