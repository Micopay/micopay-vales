// Cliente de la API CoDi de Pey (https://docs.pey.mx). En modo "fake" no se
// llama a Pey: se devuelve un QR de mentira para desarrollo y pruebas.

import { base32Aleatorio, type Env } from "./comun";

export interface QrCreado {
  id: string; // IDC de Banxico; llega como `codiQrId` en el webhook
  qrString: string;
  qrImage: string | null; // PNG en base64
}

export interface DatosQr {
  montoCentavos: number;
  concepto: string; // máximo 40 caracteres
  numRef: string; // 1 a 7 dígitos
  expiracionS: number; // 0 o al menos 360
  metadata: Record<string, string>;
}

export async function crearQr(env: Env, datos: DatosQr): Promise<QrCreado> {
  if (env.PEY_MODE !== "live") {
    return { id: `FAKE${base32Aleatorio(10)}`, qrString: `micopay-vales-fake:${datos.numRef}`, qrImage: null };
  }
  if (!env.PEY_API_KEY) throw new Error("PEY_API_KEY no está configurada");

  const respuesta = await fetch(`${env.PEY_API_URL}/codi/qr`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.PEY_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      amount: datos.montoCentavos / 100,
      concept: datos.concepto.slice(0, 40),
      expiration: datos.expiracionS,
      numRef: datos.numRef,
      generateImage: true,
      metadata: datos.metadata,
      ...(env.PEY_BANK_ACCOUNT_ID ? { bankAccountId: env.PEY_BANK_ACCOUNT_ID } : {}),
    }),
  });
  if (!respuesta.ok) {
    const detalle = (await respuesta.text()).slice(0, 300);
    throw new Error(`Pey respondió ${respuesta.status}: ${detalle}`);
  }
  const cuerpo = (await respuesta.json()) as Partial<QrCreado>;
  if (typeof cuerpo.id !== "string" || typeof cuerpo.qrString !== "string") {
    throw new Error("Respuesta de Pey sin id o qrString");
  }
  return { id: cuerpo.id, qrString: cuerpo.qrString, qrImage: cuerpo.qrImage ?? null };
}
