# Diseño de MicoPay Vales

## 1. La idea: el vale une el pago con la entrega

Un link de pago solo cobra. Lo que pasa después (revisar el comprobante, dar el acceso, recordar si ya se usó) queda en manos de alguien que lo hace a mano. MicoPay Vales cubre esa segunda mitad:

- **El pago lo confirma el banco.** El vale se activa solo cuando llega el webhook de Pey con firma válida, el importe correcto y la cuenta destino correcta. Ninguna captura de pantalla cuenta.
- **El vale es el derecho a un servicio concreto, una sola vez.** Quien lo presenta tiene derecho a ese servicio; el negocio lo comprueba en un segundo, y un segundo canje se rechaza.
- **Un vale no es dinero.** No se recarga, no se retira y no se cambia por efectivo. El dinero llega directo a la cuenta CoDi del negocio; MicoPay no lo toca.

## 2. Casos de uso

Sirve para cualquier servicio con precio fijo que se entrega una vez:

| Quién | Vale | Quién canjea |
|---|---|---|
| Refaccionaria | Una cotización en mostrador | El negocio, con su llave |
| Clínica | Una consulta | La clínica, con su llave |
| Transporte | Un viaje | El chofer o el torniquete |
| Escuela | Un examen o un taller | La escuela |
| Tienda o refaccionaria con catálogo | Cada artículo, importado de su Excel | El mostrador, al entregar la pieza |
| Servicio en línea o de IA | Una consulta, una descarga, una conversación con un agente | Autoservicio: el sistema entrega al canjear |

**Gobierno y programas de bienestar.** Un programa puede emitir vales para un servicio concreto (una consulta médica, una despensa, un traslado) en vez de transferir dinero:

- Solo las clínicas o tiendas afiliadas tienen llave de canje, así que el vale no se puede usar fuera del programa.
- Cada canje registra con qué llave se hizo: se sabe dónde se usó cada apoyo.
- Si un establecimiento abusa, se le revoca la llave.
- Con el canje con prueba de conocimiento cero (sección 6), el programa podría auditar cuántos vales se usaron y dónde, sin saber qué persona usó cuál.

## 3. Dos formas de canje

Cada plantilla elige una:

- **Autoservicio.** El servicio lo entrega un sistema en el mismo instante del canje (el catálogo de la demo, una conversación con SofIA). Quien tiene el vale lo canjea; si el canje no pasa, no hay servicio.
- **Lo canjea el negocio.** El servicio lo entrega una persona. Solo una **llave de canje** vigente de ese negocio puede marcar el vale como usado. Sin llave, o con la de otro negocio, el canje se rechaza y el vale sigue disponible.

Las llaves:

- Se crean con el negocio (`POST /api/negocios`) o después, una por sucursal o cajero (`POST /api/negocios/:id/llaves`).
- Se entregan una sola vez. La base guarda solo su huella SHA-256.
- Se pueden revocar (`revocada_en`).
- Cada canje guarda la huella de la llave que lo hizo.

## 4. Modelo de seguridad actual

**Lo que garantiza:**

| Riesgo | Defensa |
|---|---|
| Adivinar un código | 128 bits aleatorios, generados en el navegador del comprador |
| Robo de la base | El servidor guarda solo `SHA-256("micopay-vales:v1:vale:" + código)`; nunca el código |
| Webhook falso o alterado | Firma Standard Webhooks sobre el cuerpo sin procesar, con tolerancia de 5 minutos |
| Webhook reenviado, mismo pago con otro id, segundo pago al mismo QR | Restricciones únicas en la base; se registran pero no emiten vales |
| Pago por otro importe o a otra cuenta | Conciliación contra el pedido; no emite vales |
| Doble canje simultáneo | Canje atómico: la inserción del nullifier es única (probado con 10 canjes simultáneos) |
| Corte de red a media operación | `operacion_id`: reintentar reanuda la misma operación sin gastar otro vale |
| Canje por alguien ajeno al negocio | Llave de canje por negocio (en plantillas que la piden) |

**Límites que hoy no cubre:**

1. **El vale es al portador.** Quien vea el código o el QR puede usarlo primero. No está ligado a una persona.
2. **Perder el teléfono es perder los vales.** Se guardan en el navegador del comprador y no hay recuperación.
3. **Hay que confiar en el operador.** La base de MicoPay es la única fuente de verdad; nadie externo puede auditar cuántos vales se emitieron o se usaron.
4. **No hay límite de intentos** en las rutas públicas. Adivinar es inviable, pero alguien podría saturar el servicio.
5. **Las llaves no tienen pantalla para revocarlas** todavía; se revocan en la base.

## 5. Por qué no NFTs

- **Exponen todo.** En una cadena pública se ve quién tiene qué vale y a quién se lo pasó. En un apoyo social eso expone al beneficiario.
- **Están hechos para revenderse.** Un apoyo convertido en token transferible se vuelve algo que se vende en un mercado secundario, y puede contar como activo virtual ante la regulación.
- **Agregan fricción.** Billetera, comisiones de red y cuentas que hay que activar antes de usarlas.

Lo que sí vale la pena de una cadena es la **auditoría sin confiar en el operador** (límite 3). Para eso no hace falta que el vale sea un token: basta publicar las huellas y las marcas de "usado", y probar el canje con conocimiento cero.

## 6. Camino a conocimiento cero (sin reescribir)

El esquema actual (`v1`) ya separa dos huellas derivadas del mismo secreto:

- **Compromiso**: `SHA-256("micopay-vales:v1:vale:" + secreto)`. Se guarda al emitir.
- **Nullifier**: `SHA-256("micopay-vales:v1:usado:" + secreto)`. Se inserta al canjear; su unicidad es la marca de "usado".

Lo que ya está preparado en el código:

- Cada plantilla y cada vale llevan `esquema` (hoy `v1`).
- Cada vale lleva `lote`, el grupo de compromisos sobre el que se calcularía una raíz compartida.
- El canje recibe `modo`; hoy solo existe `"codigo"`.

Con un esquema `zk1`:

1. Los compromisos de un lote se agrupan en un árbol de Merkle y se publica su raíz.
2. El canje usa `modo: "prueba"`: el usuario entrega una prueba de que conoce el secreto de **algún** compromiso del lote, junto con su nullifier, sin revelar cuál.
3. El servidor verifica la prueba e inserta el nullifier igual que hoy. La tabla `usados`, la idempotencia y la respuesta del canje no cambian.

Resultado: el negocio sabe que el vale es válido y no se ha usado, pero **no puede ligar el canje con la compra** que lo originó. Es lo que pide un apoyo de salud o social.

Publicar las raíces y los nullifiers en un registro público (por ejemplo, un contrato en Soroban) resolvería además el límite 3: cualquiera podría contar emisiones y canjes sin confiar en MicoPay. La idea viene de nuestro repositorio `Micopay/micopaybridge` (circuito Noir y verificador en Soroban); **esta versión no usa ese código ni ninguna cadena de bloques**.

## 7. Siguientes pasos

1. Pantalla para revocar llaves y ver los canjes por llave.
2. Límite de intentos en las rutas públicas.
3. Vales ligados a una persona (opcional por plantilla) y recuperación.
4. Esquema `zk1` y registro público de raíces y nullifiers.
5. Límite de existencias por vale de entrega, para no vender más piezas de las que hay.
6. Conexión directa con el sistema del negocio (punto de venta, CRM o tienda en línea) para mantener el catálogo y los precios sincronizados, en lugar de subir un Excel.
