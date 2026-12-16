# MicoPay Vales

**Un pago, un vale, un servicio.** Proyecto para el Hackatón México 2026 (Pey · CoDi).

Un negocio define un vale para su servicio: qué incluye, cuánto cuesta, cuántos vales da cada compra y cuántos días valen. El cliente paga con CoDi desde la app de su banco y recibe sus vales cuando el webhook de Pey confirma el pago. El negocio escanea el vale y entrega el servicio. Un segundo canje del mismo vale se rechaza.

- **Demo:** https://vales.micopay.com.mx
- **Diseño, seguridad y camino a ZK:** [docs/DISEÑO.md](docs/DISEÑO.md)
- **Guion del video:** [GUION.md](GUION.md) · **Texto de la entrega:** [ENTREGA.md](ENTREGA.md)

## Por qué importa

Un link de pago solo cobra. Un vale une el pago con la entrega: quien lo presenta tiene derecho a un servicio concreto, una sola vez, y el negocio lo comprueba en un segundo. Sirve para una refaccionaria, una clínica, un transporte, una escuela o un servicio en línea, y también para programas de gobierno que entregan servicios (una consulta, una despensa) en lugar de dinero: solo los establecimientos afiliados pueden canjear, y cada canje queda registrado.

Y si lo piensas, todo lo que vendes puede ser un vale: una pieza, una consulta, una cita. Un negocio sube su catálogo en Excel y cada artículo ya se cobra con CoDi y se entrega una sola vez.

## Cómo funciona

1. `POST /api/pedidos` crea el pedido y el cobro CoDi con `POST /codi/qr` de Pey.
2. `POST /webhooks/pey` verifica la firma Standard Webhooks sobre el cuerpo sin procesar y concilia el QR, el importe y la cuenta destino. En una sola transacción registra el pago y activa los vales.
3. Restricciones únicas en la base impiden emitir de más: un webhook reenviado, el mismo pago con otro identificador o un segundo pago al mismo QR no emiten vales nuevos.
4. `POST /api/canjes` canjea de forma atómica. Un `operacion_id` permite reanudar sin gastar otro vale.
5. Cada plantilla elige quién canjea: **autoservicio** (el sistema entrega el servicio en el instante del canje) o **el negocio**, que debe presentar su **llave de canje** (`Authorization: Bearer <llave>`). Las llaves se crean con `POST /api/negocios` y `POST /api/negocios/:id/llaves`; se guardan solo como huella y cada canje registra con cuál se hizo.

Los códigos de los vales se generan en el navegador del comprador. El servidor guarda solo `SHA-256("micopay-vales:v1:vale:" + código)` y, al canjear, un nullifier separado (`…:usado:`). Así la huella del vale queda separada de la marca de "usado". Con un canje con prueba de conocimiento cero, el negocio sabría que el vale es válido y no se ha usado sin poder ligarlo con la compra; el esquema (`esquema`, `lote`, `modo`) ya está preparado para agregarlo sin reescribir. Detalles en [docs/DISEÑO.md](docs/DISEÑO.md#6-camino-a-conocimiento-cero-sin-reescribir).

## Importar un catálogo (Excel o CSV)

En **Negocio → Importar catálogo** se sube un `.xlsx` o `.csv` con productos o servicios. Cada fila se convierte en un vale.

1. El archivo se lee en el navegador (SheetJS para Excel) y no se sube a ningún lado.
2. Las columnas se emparejan solas por su encabezado ("Pieza" o "Producto" → nombre, "Precio" → precio, "Descripción" → qué incluye) y se pueden cambiar a mano. Sin columna de descripción, "qué incluye" se arma con las demás columnas (por ejemplo, número de parte y compatibilidad).
3. La vista previa marca las filas con error (sin nombre, precio inválido) antes de crear nada. Acepta precios como `$1,250.50` o `1.250,50`. Máximo 200 filas por archivo.
4. **Crear** llama a `POST /api/plantillas` por cada fila, con el token de administración. Opcionalmente, todos los vales los canjea un negocio con su llave.

Los vales importados son de tipo `"servicio": "entrega"`: al canjear, la pantalla dice qué entregar (la pieza y su detalle) y no pide nada más. La portada muestra dos vales y el resto queda en `#/catalogo`.

Ejemplo: [`public/ejemplo-catalogo.csv`](public/ejemplo-catalogo.csv), que también se descarga desde el panel.

## Conectar un servicio en línea (ejemplo: SofIA)

Un vale de `servicio: "sofia"` abre una sesión en un servicio externo, como la demo del agente de voz SofIA de Mote Labs. Se conecta y se desconecta sin cambiar código:

1. Al canjear, MicoPay Vales genera un **pase** de un solo uso y guarda solo su huella. La pantalla lo manda por **POST de formulario** a `SOFIA_DEMO_URL`; nunca va en la URL.
2. El servicio externo llama a `POST /api/sesiones/iniciar` con el pase (`Authorization: Bearer <SOFIA_SECRET>`) y recibe un `sesion_token` que dura 10 minutos. Un pase abre una sola sesión.
3. En cada acceso, incluido el WebSocket de voz, el servicio valida el token con `POST /api/sesiones/validar`.
4. Reanudar el canje en el mismo dispositivo devuelve el mismo pase mientras no se haya usado. Nunca abre una segunda sesión ni gasta otro vale.

**Conectar:** define `SOFIA_DEMO_URL` y el secreto `SOFIA_SECRET`, y crea una plantilla con `"servicio": "sofia"`. **Desconectar:** quita `SOFIA_DEMO_URL` (el canje muestra "SofIA no está conectada") y desactiva la plantilla.

## Estructura

| Ruta | Qué hay |
|---|---|
| `src/` | Worker de Cloudflare: pedidos y QR (`pedidos.ts`), webhook de Pey (`webhook.ts`), canje (`canjes.ts`), negocios y llaves de canje (`negocios.ts`), sesiones para servicios en línea (`sesiones.ts`), firma Standard Webhooks (`firma.ts`), huellas del vale (`claves.ts`). |
| `migrations/` | Esquema de D1 (SQLite). |
| `public/` | Pantallas sin compilación: `index.html`, `app.js`, `estilos.css`; lectores de QR y Excel en `vendor/`; catálogo de ejemplo `ejemplo-catalogo.csv`. |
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

Para desarrollar, cambia `PEY_MODE` a `"fake"` en `wrangler.jsonc` (la demo publicada usa `"live"`). En modo `"fake"` no se llama a Pey: la pantalla del pedido muestra "Simular pago", que manda un webhook firmado por el mismo camino que el real.

## Publicar con Pey real

1. Crea tu propia base: `npx wrangler d1 create micopay-vales`. Pon su id en `wrangler.jsonc` y aplica las migraciones con `--remote`.
2. Carga los secretos con `npx wrangler secret put`: `PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `PEY_BANK_ACCOUNT_ID`, `ADMIN_TOKEN` y `SESIONES_SECRET`.
3. Cambia `PEY_MODE` a `"live"` y ejecuta `npx wrangler deploy`.
4. En el portal de Pey, apunta el webhook a `https://<tu-worker>/webhooks/pey`.

## Licencias de terceros

`public/vendor/qrcode.js` es qrcode-generator 1.4.4 (MIT, Kazuhiko Arase). `public/vendor/jsQR.js` es jsQR 1.4.0 (Apache 2.0, cozmo). `public/vendor/xlsx.full.min.js` es SheetJS Community Edition 0.20.3 (Apache 2.0, SheetJS LLC); se carga solo al importar un Excel.
