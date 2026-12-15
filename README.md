# MicoPay Vales

**Paga con CoDi y canjea un servicio una sola vez.** Proyecto para el Hackatón México 2026 (Pey · CoDi).

Un negocio define un vale para su servicio: qué incluye, cuánto cuesta, cuántos vales da cada compra y cuántos días valen. El cliente paga con CoDi desde la app de su banco y recibe sus vales cuando el webhook de Pey confirma el pago. El negocio escanea el vale y entrega el servicio. Un segundo canje del mismo vale se rechaza.

- **Demo:** https://micopay-vales.motelabs.workers.dev
- **Guion del video:** [GUION.md](GUION.md) · **Texto de la entrega:** [ENTREGA.md](ENTREGA.md)

## Cómo funciona

1. `POST /api/pedidos` crea el pedido y el cobro CoDi con `POST /codi/qr` de Pey.
2. `POST /webhooks/pey` verifica la firma Standard Webhooks sobre el cuerpo sin procesar y concilia el QR, el importe y la cuenta destino. En una sola transacción registra el pago y activa los vales.
3. Restricciones únicas en la base impiden emitir de más: un webhook reenviado, el mismo pago con otro identificador o un segundo pago al mismo QR no emiten vales nuevos.
4. `POST /api/canjes` canjea de forma atómica. Un `operacion_id` permite reanudar sin gastar otro vale.

Los códigos de los vales se generan en el navegador del comprador. El servidor guarda solo `SHA-256("micopay-vales:v1:vale:" + código)` y, al canjear, un nullifier separado (`…:usado:`). Así la huella del vale queda separada de la marca de "usado", como lo pide un canje futuro con prueba de conocimiento cero.

## Estructura

| Ruta | Qué hay |
|---|---|
| `src/` | Worker de Cloudflare: pedidos y QR (`pedidos.ts`), webhook de Pey (`webhook.ts`), canje (`canjes.ts`), sesiones para servicios en línea (`sesiones.ts`), firma Standard Webhooks (`firma.ts`), huellas del vale (`claves.ts`). |
| `migrations/` | Esquema de D1 (SQLite). |
| `public/` | Pantallas sin compilación: `index.html`, `app.js`, `estilos.css`. |
| `test/` | Pruebas con Vitest dentro del runtime de Workers. |

## Desarrollo

```sh
npm install --legacy-peer-deps
npm test                                              # pruebas
npx wrangler d1 migrations apply micopay-vales --local
npx wrangler dev                                      # http://localhost:8787
```

Para correrlo en local, crea `.dev.vars` con valores de prueba:

```
PEY_WEBHOOK_SECRET=whsec_cHJ1ZWJhcy1sb2NhbGVz
ADMIN_TOKEN=admin-local
SESIONES_SECRET=cualquier-cadena-larga
```

Con `PEY_MODE = "fake"` (el valor de `wrangler.jsonc`) no se llama a Pey: la pantalla del pedido muestra "Simular pago", que manda un webhook firmado por el mismo camino que el real.

## Publicar con Pey real

1. Crea tu propia base: `npx wrangler d1 create micopay-vales`. Pon su id en `wrangler.jsonc` y aplica las migraciones con `--remote`.
2. Carga los secretos con `npx wrangler secret put`: `PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `PEY_BANK_ACCOUNT_ID`, `ADMIN_TOKEN` y `SESIONES_SECRET`.
3. Cambia `PEY_MODE` a `"live"` y ejecuta `npx wrangler deploy`.
4. En el portal de Pey, apunta el webhook a `https://<tu-worker>/webhooks/pey`.

## Licencias de terceros

`public/vendor/qrcode.js` es qrcode-generator 1.4.4 (MIT, Kazuhiko Arase). `public/vendor/jsQR.js` es jsQR 1.4.0 (Apache 2.0, cozmo).
