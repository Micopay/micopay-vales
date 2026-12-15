# Entrega — Hackatón México 2026

> Borrador para copiar al portal. Campos marcados con **[PENDIENTE]** los llena Eric.

## Nombre del proyecto

**MicoPay Vales: paga con CoDi, canjea un servicio una sola vez**

## Descripción (máximo 500 palabras)

Vender un servicio en línea en México todavía funciona así: el cliente transfiere, manda una captura, el negocio la revisa a mano y le da acceso. Una captura no dice si ese acceso ya se usó, y nada conecta el pago con lo que se entrega.

MicoPay Vales lo resuelve con CoDi. Un negocio crea un vale para su servicio: qué incluye, cuánto cuesta, cuántos vales da cada compra y cuántos días valen. El cliente paga con CoDi desde la app de su banco y recibe sus vales en cuanto el pago se confirma. El negocio escanea el vale, entrega el servicio y el sistema lo marca como usado: si alguien intenta canjearlo otra vez, se rechaza.

Un vale no es dinero. No se recarga, no se retira y no se cambia por efectivo: es el derecho a recibir un servicio concreto de un proveedor concreto. El dinero llega directo a la cuenta CoDi del negocio; MicoPay nunca lo toca.

**Cómo usamos la API de Pey**

1. Al comprar, el servidor crea un cobro con `POST /codi/qr` (importe, concepto, referencia numérica de 7 dígitos, vencimiento de 6 minutos y la cuenta destino). La pantalla muestra el QR CoDi.
2. Pey avisa el pago con el webhook `codi.qr.payment_received`. Verificamos la firma Standard Webhooks sobre el cuerpo sin procesar y conciliamos el QR, el importe y la cuenta destino contra el pedido.
3. Solo ese webhook confirma el pago: ninguna captura ni redirección cuenta. En una sola transacción registramos el pago y activamos los vales del pedido.
4. Las restricciones de la base impiden emitir de más: un webhook reenviado, el mismo pago con otro identificador o un segundo pago al mismo QR se registran, pero no emiten vales nuevos.
5. La pantalla del cliente cambia sola de "esperando pago" a "vales activos" y muestra un registro de eventos en vivo.

**Por qué es seguro de usar**

- Los vales se generan en el dispositivo del comprador. El servidor guarda solo una huella (SHA-256) de cada código, nunca el código.
- El canje es atómico: si dos personas canjean el mismo vale al mismo tiempo, solo una lo logra.
- Si la conexión falla a media operación, reintentar reanuda la misma operación y no gasta otro vale.

**Para quién**

La demo usa un catálogo ficticio de refacciones: cada vale da una consulta (pieza, número de parte y proveedores). La misma herramienta sirve para una clínica, un transporte, una escuela o una empresa que vende servicios de IA. Se integra en tres niveles: un enlace o QR sin programar, un botón en el sitio del negocio, o la API con webhooks.

**Lo que sigue**

El diseño ya separa la huella del vale de la marca de "usado", como lo requiere un canje con prueba de conocimiento cero. El siguiente paso es que el canje no revele qué compra lo originó, para casos sensibles como salud o apoyos sociales.

## Demo pública

- URL: **https://micopay-vales.motelabs.workers.dev** *(hoy en modo demo)*
- No requiere cuenta ni invitación.
- Código: **https://github.com/Micopay/micopay-vales**

## Video

- **[PENDIENTE: enlace al video de máximo 3 minutos]** (guion en GUION.md, versión A).

## Instrucciones de prueba (máximo 1000 palabras)

**Comprar (cliente)**

1. Abre la demo y elige **Consulta al catálogo de refacciones** → **Comprar con CoDi**.
2. Toca **Pagar con CoDi**. Se crea el cobro y aparece el QR CoDi con su tiempo de vencimiento (6 minutos).
3. Abre la app de tu banco, entra a **CoDi** y escanea el QR. El cobro es de **$0.01 MXN** y llega a la cuenta del proyecto.
4. Sin hacer nada más, la pantalla cambia a **Pagado** y muestra tus **2 vales**, cada uno con su QR y su código. A la derecha, el **Registro de eventos** muestra el cobro, el webhook de Pey con su firma verificada, la confirmación del pago y la emisión de los vales.

Los vales se guardan en el navegador donde compraste. Usa el mismo navegador para verlos.

**Canjear (negocio)**

5. En el vale, toca **Canjear** (o abre **Canjear** en otro teléfono y escanea el QR del vale, o escribe el código).
6. El vale aparece como **Disponible**. Escribe qué refacción buscas, por ejemplo `balatas para Tsuru 2015`, y toca **Canjear vale**.
7. Aparece **Servicio entregado** con el resultado del catálogo ficticio.
8. Vuelve a validar el **mismo** código: aparece **Ya usado** con la fecha y hora del canje.
9. El segundo vale sigue disponible para otra consulta.

Consultas de ejemplo: `balatas para Tsuru 2015`, `bomba de agua jetta`, `filtro de aceite aveo`, `amortiguadores versa`, `bateria`.

**Panel del negocio**

10. En **Negocio** se ven el estado de la cuenta de Pey, las plantillas activas con su enlace de compra y los tres niveles de integración. Crear plantillas requiere un token de administración que no se comparte; cómo funciona se ve en el código.

**Qué comprueban nuestras pruebas automáticas**

Pago correcto → 2 vales; webhook reenviado, mismo pago con otro identificador y segundo pago al mismo QR → sin vales extra; firma inválida, cuerpo alterado o marca de tiempo vieja → rechazado; importe o cuenta destino incorrectos → sin vales; 10 canjes simultáneos del mismo vale → solo uno gana; reanudar una operación → mismo resultado sin gastar otro vale.

## Declaración de componentes previos y de terceros

**Hecho durante el hackatón (14 y 15 de diciembre de 2026):** todo el código de MicoPay Vales (Worker, base de datos, pantallas y pruebas).

**Previos de MicoPay (nuestros):**

- Marca y logotipo de MicoPay.
- La idea de credenciales de un solo uso con compromiso y nullifier viene de nuestro repositorio público `Micopay/micopaybridge` (circuito Noir `access_credential_v1` y verificador en Soroban). **Esta versión no usa ese código ni ninguna cadena de bloques**; solo reutiliza la idea de separar la huella del vale de la marca de "usado".

**De terceros:**

- API CoDi de Pey (cobros y webhooks).
- Cloudflare Workers, Static Assets y D1 (alojamiento y base de datos).
- `qrcode-generator` 1.4.4 (Kazuhiko Arase, licencia MIT): dibuja los QR.
- `jsQR` 1.4.0 (cozmo, licencia Apache 2.0): lee QR con la cámara cuando el navegador no tiene `BarcodeDetector`.
- Tipografías Archivo y JetBrains Mono (Google Fonts, licencia OFL).
- Herramientas de desarrollo: TypeScript, Wrangler, Vitest y `standardwebhooks` (solo en pruebas).
- Se usó IA (Claude) para escribir código y textos.

**Si entra la versión B del video:** SofIA (agente de voz de cobranza de Mote Labs, repositorio privado CallCenter2), con datos ficticios.

## Integrantes

**[PENDIENTE: lista final]**
