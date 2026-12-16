# Guion del video — MicoPay Vales

> Hackatón México 2026 (Pey + AI Builders México). Máximo 3:00.
> Versión 2 — 2026-12-15. Caso: catálogo de servicios; la extensión es SofIA como servicio canjeado.
> Regla de Pey para el video: mostrar cómo el proyecto **genera un cobro CoDi** y **qué hace cuando recibe el resultado del pago**.

Hay **dos versiones**, y las escenas 2 y 4 cambian juntas:

- **Versión A, sin SofIA (se graba primero y se entrega):** el vale da una consulta al catálogo ficticio de refacciones.
- **Versión B, con SofIA (solo si funciona de punta a punta antes de las 18:00 CDMX):** el vale da una conversación con SofIA.

Las escenas 1, 3, 5 y 6 son iguales en las dos.

---

## Escena 1 — El problema (0:00–0:20)

**Pantalla:** un chat de WhatsApp: "Ya te transferí, ¿me das acceso?" → "Mándame la captura" → "Listo, aquí está tu enlace".

**Voz:** "Vender un servicio en línea en México todavía es así: te transfiero, me mandas captura, lo reviso a mano y te doy acceso. Y una captura no te dice si ese acceso ya se usó."

## Escena 2 — El negocio crea su vale (0:20–0:45)

**Pantalla:** panel de MicoPay Vales. El negocio llena la plantilla y conecta su API key de Pey.

- **Versión A:** "Consulta al catálogo de refacciones": $0.01 (demo), 2 vales, 1 uso cada uno, vigencia 30 días.
- **Versión B:** "Prueba de SofIA: 2 conversaciones con un agente de cobranza": $0.01 (demo), 2 vales, 1 uso cada uno, vigencia 30 días.

**Voz:** "Con MicoPay Vales, el negocio crea un vale para su servicio en segundos: qué incluye, cuánto cuesta, cuántos vales da y hasta cuándo valen. Conecta su cuenta de Pey y el dinero le llega directo. MicoPay nunca lo toca."

## Escena 3 — La compra con CoDi (0:45–1:25)

**Pantalla:** en el celular, la página del vale → botón "Pagar con CoDi" → QR generado por la API de Pey. Se paga desde la app del banco. En la otra mitad de la pantalla, el registro de eventos: `webhook recibido · firma verificada · pago confirmado · 2 vales emitidos`. El celular cambia a "Pagado" y muestra los dos vales.

**Voz:** "Quien compra paga con CoDi desde su banco, sin tarjeta y sin comisión. Nadie revisa capturas: en cuanto Pey confirma el pago, MicoPay emite los vales, y solo una vez por pago."

## Escena 4 — El canje (1:25–2:15)

### Versión A — Consulta al catálogo

**Pantalla:** la pantalla de canje. Se escanea el primer vale → "Válido" → Canjear → se escribe "balatas para Tsuru 2015" → aparecen la refacción, el número de parte y tres proveedores. Se vuelve a escanear el mismo vale → "Ya usado el 15-dic a las 10:42".

**Voz:** "Al canjear el vale, el servicio se entrega en ese momento. Si alguien intenta usar el mismo vale otra vez, el sistema lo rechaza. Cada vale se canjea una sola vez."

### Versión B — Conversación con SofIA

**Pantalla:** la pantalla de canje. Se escanea el primer vale → "Válido" → "Canjear y hablar con SofIA" → se abre la llamada en el navegador.

**Diálogo (unos 20 segundos, datos ficticios):**

- *SofIA:* "Buenas tardes, le habla SofIA. ¿Hablo con el señor Ramírez?"
- *Cliente:* "Sí, soy yo."
- *SofIA:* "Le llamo por un saldo pendiente de cuatrocientos ochenta pesos. ¿Podemos acordar una fecha de pago?"
- *Cliente:* "El viernes."
- *SofIA:* "Perfecto, queda registrado para el viernes."

**Pantalla:** se cierra la llamada. Se vuelve a escanear el mismo vale → "Ya usado el 15-dic a las 10:42". Se muestra que queda un vale disponible.

**Voz:** "El servicio puede ser una consulta, una cita o, como aquí, una conversación con un agente de IA. El vale abre la sesión una sola vez. Si alguien intenta usarlo de nuevo, el sistema lo rechaza."

## Escena 5 — Todo lo que vendes puede ser un vale (2:15–2:45)

**Pantalla:** en **Negocio → Importar catálogo** se arrastra `catalogo-refacciones-demo.xlsx` (12 piezas: nombre, número de parte, compatible con, precio). Aparece la vista previa: "12 de 12 filas listas", con las columnas ya emparejadas. Se pulsa **Crear 12 vales**. Luego **Ver todo el catálogo**: cada pieza con su botón "Comprar con CoDi". Si da tiempo, se canjea una: la pantalla dice "Entregar: Balatas delanteras cerámicas" con su número de parte.

**Voz:** "Y si lo piensas, todo lo que vendes puede ser un vale: una pieza, una consulta, una cita. Sube tu catálogo en Excel y cada artículo ya se cobra con CoDi y se entrega una sola vez."

## Escena 6 — Cierre (2:45–2:57)

**Pantalla:** logo y lema.

**Voz:** "MicoPay Vales. Un pago, un vale, un servicio."

---

## Notas de grabación

- Escenas 2 y 4 siempre de la misma versión (A con A, B con B).
- Palabras a evitar en pantalla y voz: "cripto", "blockchain", "token", "ZK". La versión de hoy no afirma privacidad.
- "CoDi" siempre como forma de pago ("paga con CoDi"), nunca como marca propia.
- Si el pago se graba con **Simular pago**, el video lo dice: en pantalla o en voz, "pago simulado". El registro de eventos ya lo marca así.
- Grabar con el registro de eventos visible: el jurado califica con 30% el uso de CoDi y la API de Pey.
- Versión B: datos de cobranza ficticios, conversación en el navegador, sin llamadas telefónicas reales.
