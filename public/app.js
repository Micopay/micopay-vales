// MicoPay Vales: pantallas de compra, vale, canje y panel del negocio.
// Sin dependencias de compilación; las rutas van en el hash (#/...).

const app = document.getElementById("app");
let detener = []; // limpiezas de la vista actual (intervalos, cámara)

// ── utilidades ──────────────────────────────────────────────────────────────

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const pesos = (centavos) =>
  (centavos / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN", minimumFractionDigits: 2 });

const fecha = (ms) =>
  new Date(ms).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const hora = (ms) => new Date(ms).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

const agrupar = (codigo) => codigo.match(/.{1,4}/g).join("-");

async function api(ruta, cuerpo, headers = {}) {
  const res = await fetch(ruta, {
    method: cuerpo === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...headers },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  let datos = {};
  try {
    datos = await res.json();
  } catch {
    // respuesta vacía o no JSON
  }
  return { ok: res.ok, status: res.status, datos };
}

// Almacenamiento local tolerante a fallos (modo privado, vista previa, etc.).
const memoria = new Map();
const guardar = (clave, valor) => {
  memoria.set(clave, valor);
  try {
    localStorage.setItem(clave, JSON.stringify(valor));
  } catch {
    // queda solo en memoria
  }
};
// La llave de canje del negocio se recuerda en este dispositivo.
const CLAVE_LLAVE = "llave-negocio";
const conLlave = () => {
  const llave = leer(CLAVE_LLAVE);
  return llave ? { authorization: `Bearer ${llave}` } : {};
};
const leer = (clave) => {
  if (memoria.has(clave)) return memoria.get(clave);
  try {
    const v = localStorage.getItem(clave);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
};

function qrSvg(texto) {
  const q = window.qrcode(0, "M");
  q.addData(texto);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

// ── claves (mismo esquema v1 que src/claves.ts) ─────────────────────────────

const ALFABETO = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function nuevoSecreto() {
  const datos = crypto.getRandomValues(new Uint8Array(16));
  let bits = 0, acumulado = 0, salida = "";
  for (const b of datos) {
    acumulado = (acumulado << 8) | b;
    bits += 8;
    while (bits >= 5) {
      salida += ALFABETO[(acumulado >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) salida += ALFABETO[(acumulado << (5 - bits)) & 31];
  return salida;
}

async function sha256(texto) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const compromisoDe = (s) => sha256(`micopay-vales:v1:vale:${s}`);
const normalizar = (c) => String(c || "").toUpperCase().replace(/[\s-]/g, "");

// ── vistas ──────────────────────────────────────────────────────────────────

let salud = { modo_pey: "fake" };

async function vistaInicio() {
  // Portada pensada para caber en una pantalla (demo sin desplazarse):
  // en escritorio, texto y pasos a la izquierda y los vales a la derecha.
  app.innerHTML = `
    <div class="portada">
      <section>
        <span class="etiqueta naranja">Paga con CoDi</span>
        <h1 style="margin-top:12px">Un pago, un vale,<br/>un servicio.</h1>
        <p class="sub">Compra un vale con CoDi desde la app de tu banco. En cuanto el banco confirma, el vale queda listo para canjearse una sola vez.</p>
        <ol class="pasos-cortos">
          <li><b>1</b><span class="largo">El negocio crea su vale: qué incluye, precio y vigencia.</span><span class="corto">El negocio crea el vale</span></li>
          <li><b>2</b><span class="largo">Pagas con CoDi. Pey confirma el pago y MicoPay emite tus vales.</span><span class="corto">Pagas con CoDi</span></li>
          <li><b>3</b><span class="largo">El negocio escanea el vale y entrega el servicio. No se usa dos veces.</span><span class="corto">Se canjea una vez</span></li>
        </ol>
      </section>
      <div class="vales-portada" id="plantillas"><div class="caja">Cargando servicios…</div></div>
    </div>`;
  const { ok, datos } = await api("/api/plantillas");
  const cont = document.getElementById("plantillas");
  if (!ok) {
    cont.innerHTML = `<div class="caja error-txt">No se pudieron cargar los servicios.</div>`;
    return;
  }
  // En la portada caben dos tarjetas; el resto vive en #/catalogo.
  const total = datos.plantillas.length;
  cont.innerHTML = tarjetasPlantillas(datos.plantillas.slice(0, 2)) +
    (total > 2 ? `<a class="ver-mas" href="#/catalogo">Ver todo el catálogo (${total}) →</a>` : "");
}

async function vistaCatalogo() {
  app.innerHTML = `
    <span class="etiqueta naranja">Catálogo</span>
    <h1 style="margin-top:12px">Todo lo que se vende con vale</h1>
    <div class="rejilla" id="plantillas"><div class="caja">Cargando…</div></div>`;
  const { ok, datos } = await api("/api/plantillas");
  document.getElementById("plantillas").innerHTML = ok
    ? tarjetasPlantillas(datos.plantillas)
    : `<div class="caja error-txt">No se pudo cargar el catálogo.</div>`;
}

function tarjetasPlantillas(plantillas) {
  return plantillas
    .map(
      (p) => `
      <article class="caja">
        <span class="etiqueta ${p.servicio === "sofia" ? "naranja" : "verde"}">${p.servicio === "sofia" ? "Agente de IA" : "Servicio"}</span>
        <h2 style="margin-top:10px">${esc(p.nombre)}</h2>
        <p>${esc(p.incluye)}</p>
        <div class="cifras">
          <div><span>Precio</span><b>${pesos(p.precio_centavos)}</b></div>
          <div><span>Vales</span><b>${p.vales_por_pedido}</b></div>
          <div><span>Vigencia</span><b>${p.vigencia_dias} días</b></div>
        </div>
        <a class="boton ancho" style="margin-top:14px" href="#/comprar/${encodeURIComponent(p.id)}">Comprar con CoDi</a>
      </article>`,
    )
    .join("");
}

async function vistaComprar(plantillaId) {
  const { datos } = await api("/api/plantillas");
  const p = (datos.plantillas || []).find((x) => x.id === plantillaId);
  if (!p) {
    app.innerHTML = `<div class="caja"><h2>Servicio no encontrado</h2><a class="boton" href="#/">Ver servicios</a></div>`;
    return;
  }
  app.innerHTML = `
    <div class="caja" style="max-width:560px;margin:0 auto">
      <span class="etiqueta verde">Resumen</span>
      <h2 style="margin-top:10px">${esc(p.nombre)}</h2>
      <p>${esc(p.incluye)}</p>
      <div class="precio">${pesos(p.precio_centavos)}</div>
      <div class="dato"><span>Recibes</span><span>${p.vales_por_pedido} vale${p.vales_por_pedido > 1 ? "s" : ""} de un solo uso</span></div>
      <div class="dato"><span>Vigencia</span><span>${p.vigencia_dias} días desde el pago</span></div>
      <p class="aviso">Tus vales se generan en este dispositivo. MicoPay solo guarda su huella, nunca el código.</p>
      <button class="boton ancho" id="pagar">Pagar con CoDi</button>
      <p class="error-txt" id="err"></p>
    </div>`;
  document.getElementById("pagar").onclick = async (e) => {
    e.target.disabled = true;
    e.target.textContent = "Generando cobro CoDi…";
    const secretos = Array.from({ length: p.vales_por_pedido }, nuevoSecreto);
    const compromisos = await Promise.all(secretos.map(compromisoDe));
    const r = await api("/api/pedidos", { plantilla_id: p.id, compromisos });
    if (!r.ok) {
      document.getElementById("err").textContent = r.datos.mensaje || "No se pudo crear el cobro.";
      e.target.disabled = false;
      e.target.textContent = "Pagar con CoDi";
      return;
    }
    guardar(`pedido:${r.datos.pedido.id}`, { secretos, qr: r.datos.qr, pedido: r.datos.pedido, plantilla: p });
    location.hash = `#/pedido/${r.datos.pedido.id}`;
  };
}

function htmlVales(guardado) {
  const total = guardado.secretos.length;
  return guardado.secretos
    .map(
      (s, i) => `
      <div class="vale">
        <div class="qr">${qrSvg(s)}</div>
        <div class="vale-datos">
          <span class="etiqueta verde">Vale ${i + 1} de ${total}</span>
          <h3 style="margin-top:8px">${esc(guardado.plantilla.nombre)}</h3>
          <div class="codigo">${agrupar(s)}</div>
        </div>
        <div class="acciones vale-acciones">
            <a class="boton claro" target="_blank" rel="noopener"
               href="https://wa.me/?text=${encodeURIComponent(`Te mando un vale de MicoPay para "${guardado.plantilla.nombre}". Código: ${agrupar(s)}. Se canjea una sola vez.`)}">WhatsApp</a>
            <button class="boton claro" data-copiar="${s}">Copiar</button>
            <button class="boton claro" data-canjear="${s}">Canjear</button>
        </div>
      </div>`,
    )
    .join("");
}

async function vistaPedido(id) {
  const guardado = leer(`pedido:${id}`);
  app.innerHTML = `
    <div class="dos pago">
      <section id="principal"></section>
      <aside class="bitacora">
        <h3>Registro de eventos</h3>
        <ol id="eventos"><li class="espera">Esperando…</li></ol>
      </aside>
    </div>`;
  const principal = document.getElementById("principal");

  if (!guardado) {
    principal.innerHTML = `<div class="caja"><h2>Este pedido no se creó en este dispositivo</h2>
      <p>Los vales solo se pueden ver en el dispositivo donde se compraron.</p><a class="boton" href="#/">Ver servicios</a></div>`;
  }

  let estadoMostrado = null;
  const pintarPendiente = () => {
    const imagen = guardado.qr.imagen_png_base64
      ? `<img alt="QR CoDi" src="data:image/png;base64,${guardado.qr.imagen_png_base64}" />`
      : qrSvg(guardado.qr.codigo);
    principal.innerHTML = `
      <div class="caja cobro">
        <div class="cobro-cab">
          <div class="cobro-fila"><span class="etiqueta naranja">Cobro CoDi</span><span class="precio">${pesos(guardado.pedido.importe_centavos)}</span></div>
          <h2>${esc(guardado.plantilla.nombre)}</h2>
        </div>
        <div class="qr">${imagen}</div>
        <div class="cobro-pie">
          <p>Abre la app de tu banco, elige <b>CoDi</b> y escanea este código. Vence en <span class="cuenta-atras" id="cuenta"></span>.</p>
          ${puedeSimular(guardado.plantilla) ? `<button class="boton claro ancho" id="simular">Simular pago (sin dinero)</button>` : ""}
          <p class="nota">La pantalla cambia sola cuando el banco confirma, sin mandar captura.${puedeSimular(guardado.plantilla) ? " El simulado queda marcado en el registro." : ""}</p>
        </div>
      </div>`;
    const sim = document.getElementById("simular");
    if (sim) {
      sim.onclick = async () => {
        sim.disabled = true;
        await api("/api/dev/simular-pago", { pedido_id: id }, tokenAdmin() ? { authorization: `Bearer ${tokenAdmin()}` } : {});
        refrescar();
      };
    }
  };
  const pintarPagado = () => {
    principal.innerHTML = `
      <div class="caja listo">
        <span class="etiqueta verde">Pagado</span>
        <h2>¡Listo! Tus vales están activos</h2>
        <p>Cada vale se canjea una sola vez. Mándalo a quien lo va a usar o guárdalo.</p>
      </div>
      ${htmlVales(guardado)}`;
    principal.querySelectorAll("[data-copiar]").forEach((b) => {
      b.onclick = async () => {
        try {
          await navigator.clipboard.writeText(agrupar(b.dataset.copiar));
          b.textContent = "Copiado";
        } catch {
          b.textContent = "No se pudo copiar";
        }
      };
    });
    principal.querySelectorAll("[data-canjear]").forEach((b) => {
      b.onclick = () => {
        memoria.set("canje:prellenado", b.dataset.canjear); // nunca en la URL
        location.hash = "#/canjear";
      };
    });
  };

  const lista = document.getElementById("eventos");
  async function refrescar() {
    const { ok, datos } = await api(`/api/pedidos/${id}/eventos`);
    if (!ok) {
      lista.innerHTML = `<li class="no">No se encontró el pedido.</li>`;
      return;
    }
    lista.innerHTML =
      datos.eventos
        .map((e) => `<li class="${e.tipo === "pago_no_aplicado" ? "no" : "ok"}"><time>${hora(e.en)}</time><span>${esc(e.texto)}</span></li>`)
        .join("") + (datos.estado === "pendiente" ? `<li class="espera"><time>··:··:··</time><span>Esperando el pago…</span></li>` : "");
    if (guardado && datos.estado !== estadoMostrado) {
      estadoMostrado = datos.estado;
      if (datos.estado === "pagado") pintarPagado();
      else if (datos.estado === "pendiente") pintarPendiente();
      else principal.innerHTML = `<div class="caja"><h2>No se pudo generar el cobro</h2><a class="boton" href="#/">Intentar de nuevo</a></div>`;
    }
    if (guardado && datos.estado === "pendiente") {
      const c = document.getElementById("cuenta");
      if (c && datos.qr_vence_en) {
        const s = Math.max(0, Math.round((datos.qr_vence_en - Date.now()) / 1000));
        c.textContent = s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "vencido: vuelve a comprar";
      }
    }
  }
  await refrescar();
  const intervalo = setInterval(refrescar, 2000);
  detener.push(() => clearInterval(intervalo));
}

async function vistaCanjear() {
  app.innerHTML = `
    <div class="dos">
      <section>
        <span class="etiqueta verde">Para el negocio</span>
        <h1 style="margin-top:12px">Canjear vale</h1>
        <p class="sub">Escanea el código del cliente o escríbelo. El vale se valida al instante.</p>
        <div class="caja">
          <div class="camara oculto" id="camara"><video id="video" playsinline muted></video><div class="mira"></div></div>
          <button class="boton ancho" id="escanear">Escanear con la cámara</button>
          <label for="codigo">O escribe el código</label>
          <input id="codigo" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX" />
          <button class="boton claro ancho" style="margin-top:12px" id="validar">Validar</button>
        </div>
      </section>
      <section id="resultado"></section>
    </div>`;
  const input = document.getElementById("codigo");
  const prellenado = memoria.get("canje:prellenado");
  memoria.delete("canje:prellenado");
  document.getElementById("validar").onclick = () => validar(input.value);
  input.onkeydown = (e) => e.key === "Enter" && validar(input.value);
  document.getElementById("escanear").onclick = iniciarCamara;
  if (prellenado) {
    input.value = agrupar(prellenado);
    validar(prellenado);
  }
}

async function iniciarCamara() {
  const caja = document.getElementById("camara");
  const video = document.getElementById("video");
  let flujo;
  try {
    flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
  } catch {
    document.getElementById("resultado").innerHTML = `<div class="estado error"><div class="grande">Sin cámara</div><p>Escribe el código a mano.</p></div>`;
    return;
  }
  caja.classList.remove("oculto");
  video.srcObject = flujo;
  await video.play();
  const apagar = () => {
    flujo.getTracks().forEach((t) => t.stop());
    caja.classList.add("oculto");
  };
  detener.push(apagar);

  const detector = "BarcodeDetector" in window ? new window.BarcodeDetector({ formats: ["qr_code"] }) : null;
  const lienzo = document.createElement("canvas");
  const ctx = lienzo.getContext("2d", { willReadFrequently: true });
  let activo = true;
  detener.push(() => (activo = false));
  const ciclo = async () => {
    if (!activo) return;
    let texto = null;
    if (video.readyState >= 2) {
      if (detector) {
        const r = await detector.detect(video).catch(() => []);
        texto = r[0]?.rawValue ?? null;
      } else if (window.jsQR) {
        lienzo.width = video.videoWidth;
        lienzo.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);
        const img = ctx.getImageData(0, 0, lienzo.width, lienzo.height);
        texto = window.jsQR(img.data, img.width, img.height)?.data ?? null;
      }
    }
    if (texto && /^[0-9A-Za-z-\s]{26,40}$/.test(texto)) {
      activo = false;
      apagar();
      document.getElementById("codigo").value = agrupar(normalizar(texto));
      validar(texto);
      return;
    }
    requestAnimationFrame(ciclo);
  };
  ciclo();
}

function claveOperacion(huella) {
  return `operacion:${huella.slice(0, 24)}`;
}

async function validar(texto) {
  const codigo = normalizar(texto);
  const res = document.getElementById("resultado");
  if (codigo.length !== 26) {
    res.innerHTML = `<div class="estado error"><div class="grande">Código incompleto</div><p>Revisa que tenga 26 caracteres.</p></div>`;
    return;
  }
  res.innerHTML = `<div class="estado"><p>Validando…</p></div>`;
  const { status, datos } = await api("/api/vales/consultar", { codigo });
  if (status === 404 || datos.estado === "invalido") {
    res.innerHTML = `<div class="estado error"><span class="etiqueta">Inválido</span><div class="grande">No existe</div><p>Este código no corresponde a ningún vale.</p></div>`;
    return;
  }
  if (datos.estado === "usado") {
    const propia = leer(claveOperacion(await compromisoDe(codigo)));
    res.innerHTML = `<div class="estado usado"><span class="etiqueta naranja">Rechazado</span><div class="grande">Ya usado</div>
      <p>Este vale se canjeó el <b>${fecha(datos.usado_en)}</b> y no se puede usar dos veces.</p></div>
      ${propia ? `<div class="caja" style="margin-top:24px"><p>Este dispositivo hizo ese canje. Si el servicio no se entregó, puedes reanudarlo sin gastar otro vale.</p>
        <button class="boton claro ancho" id="reanudar">Reanudar mi canje</button></div>` : ""}`;
    if (propia) {
      document.getElementById("reanudar").onclick = async () => {
        const r = await api("/api/canjes", { modo: "codigo", codigo, operacion_id: propia }, conLlave());
        if (r.ok) mostrarCanjeado(r.datos);
      };
    }
    return;
  }
  if (datos.estado === "pendiente") {
    res.innerHTML = `<div class="estado error"><div class="grande">Sin pagar</div><p>El pago de este vale todavía no se confirma.</p></div>`;
    return;
  }
  if (datos.estado === "vencido") {
    res.innerHTML = `<div class="estado error"><div class="grande">Vencido</div><p>Este vale venció el ${fecha(datos.vence_en)}.</p></div>`;
    return;
  }

  const huella = await compromisoDe(codigo);
  const pidePregunta = datos.servicio === "catalogo";
  const pideLlave = datos.canje === "negocio";
  res.innerHTML = `
    <div class="estado valido">
      <span class="etiqueta verde">Válido</span>
      <div class="grande">Disponible</div>
      <p><b>${esc(datos.plantilla)}</b> · vence el ${fecha(datos.vence_en)}</p>
    </div>
    <div class="caja" style="margin-top:24px">
      ${pidePregunta ? `<label for="consulta">¿Qué refacción buscas?</label><input id="consulta" placeholder="Ej. balatas para Tsuru 2015" />` : ""}
      ${pideLlave ? `<label for="llave">Llave de canje del negocio</label><input id="llave" type="password" autocomplete="off" placeholder="llave_…" />
        <p class="aviso">Este vale lo canjea el negocio que da el servicio. La llave se recuerda en este dispositivo.</p>` : ""}
      <button class="boton ancho" style="margin-top:14px" id="canjear">Canjear vale</button>
      <p class="error-txt" id="err-canje"></p>
    </div>
    <div id="servicio"></div>`;
  if (pideLlave) document.getElementById("llave").value = leer(CLAVE_LLAVE) || "";
  document.getElementById("canjear").onclick = (e) => canjear(e.target, codigo, huella, pidePregunta);
}

async function canjear(boton, codigo, huella, pidePregunta) {
  const consulta = pidePregunta ? document.getElementById("consulta").value.trim() : undefined;
  const err = document.getElementById("err-canje");
  if (pidePregunta && consulta.length < 2) {
    err.textContent = "Escribe qué refacción buscas.";
    return;
  }
  const campoLlave = document.getElementById("llave");
  if (campoLlave) {
    if (!campoLlave.value.trim()) {
      err.textContent = "Escribe la llave de canje del negocio.";
      return;
    }
    guardar(CLAVE_LLAVE, campoLlave.value.trim());
  }
  // La operación se guarda antes de enviar: si la red falla, reintentar
  // reanuda la MISMA operación y no gasta otro vale.
  const clave = claveOperacion(huella);
  let operacion = leer(clave);
  if (!operacion) {
    operacion = `op_${crypto.randomUUID()}`;
    guardar(clave, operacion);
  }
  boton.disabled = true;
  boton.textContent = "Canjeando…";
  let r;
  try {
    r = await api("/api/canjes", { modo: "codigo", codigo, operacion_id: operacion, consulta }, conLlave());
  } catch {
    boton.disabled = false;
    boton.textContent = "Reintentar (no gasta otro vale)";
    err.textContent = "Se perdió la conexión.";
    return;
  }
  if (r.status === 409 && r.datos.error === "ya_usado") {
    document.getElementById("resultado").innerHTML = `<div class="estado usado"><span class="etiqueta naranja">Rechazado</span><div class="grande">Ya usado</div>
      <p>Este vale se canjeó el <b>${fecha(r.datos.usado_en)}</b> y no se puede usar dos veces.</p></div>`;
    return;
  }
  if (!r.ok) {
    boton.disabled = false;
    boton.textContent = "Reintentar";
    err.textContent = r.datos.mensaje || "No se pudo canjear.";
    return;
  }
  mostrarCanjeado(r.datos);
}

function mostrarCanjeado(datos) {
  document.getElementById("resultado").innerHTML = `<div class="estado valido"><span class="etiqueta verde">Canjeado</span>
    <div class="grande">${datos.servicio.tipo === "sofia" ? "Vale canjeado" : "Servicio entregado"}</div><p>${fecha(datos.usado_en)} · este vale ya no se puede volver a usar.</p></div><div id="servicio"></div>`;
  const s = datos.servicio;
  document.getElementById("servicio").innerHTML =
    s.tipo === "entrega"
      ? `<div class="caja" style="margin-top:24px">
          <span class="etiqueta verde">Entregar</span>
          <h2 style="margin-top:10px">${esc(s.nombre)}</h2>
          <p>${esc(s.incluye)}</p>
        </div>`
      : s.tipo === "catalogo"
      ? `<div class="caja" style="margin-top:24px">
          <h3>Resultado para “${esc(s.consulta)}”</h3>
          ${s.resultados.length === 0 ? "<p>No encontramos esa refacción en el catálogo.</p>" : ""}
          ${s.resultados
            .map(
              (x) => `
            <div style="margin-top:14px">
              <b>${esc(x.pieza)}</b> · <span class="etiqueta">${esc(x.numeroParte)}</span>
              <div style="color:var(--tinta-suave);font-size:14px">${esc(x.vehiculos.join(", "))}</div>
              <table><tr><th>Proveedor</th><th>Precio</th></tr>
              ${x.proveedores.map((p) => `<tr><td>${esc(p.nombre)}</td><td>${pesos(p.precio * 100)}</td></tr>`).join("")}</table>
            </div>`,
            )
            .join("")}
          <p class="aviso" style="margin-top:14px">${esc(s.aviso)}</p>
        </div>`
      : htmlSofia(s);
  const formulario = document.getElementById("form-sofia");
  if (formulario) formulario.elements.pase.value = s.pase; // el pase va en el cuerpo del POST, nunca en la URL
  const otro = document.createElement("div");
  otro.className = "acciones";
  otro.innerHTML = `<a class="boton claro" href="#/canjear" id="otro">Canjear otro vale</a>`;
  document.getElementById("servicio").append(otro);
  document.getElementById("otro").onclick = (e) => {
    e.preventDefault();
    render(true);
  };
}

function htmlSofia(s) {
  if (s.estado === "iniciada") {
    return `<div class="caja" style="margin-top:24px"><h3>La conversación con SofIA ya se abrió</h3>
      <p>Este vale ya abrió su sesión. Si se cortó, vuelve a la pestaña de SofIA: la sesión dura hasta las ${hora(s.sesion_vence_en)}.</p></div>`;
  }
  if (!s.url) {
    return `<div class="caja" style="margin-top:24px"><h3>SofIA no está conectada</h3><p>El vale quedó canjeado. Reintenta en unos minutos con el mismo código: no se gasta otro vale.</p></div>`;
  }
  return `<div class="caja" style="margin-top:24px">
      <span class="etiqueta naranja">Agente de IA</span>
      <h3 style="margin-top:8px">Tu conversación con SofIA está lista</h3>
      <p>Tienes hasta las <b>${hora(s.pase_vence_en)}</b> para abrirla. Si algo falla, vuelve a canjear este mismo vale desde este dispositivo: se reanuda sin gastar otro.</p>
      <form id="form-sofia" method="post" action="${esc(s.url)}" target="_blank">
        <input type="hidden" name="pase" />
        <button class="boton naranja ancho">Hablar con SofIA</button>
      </form>
    </div>`;
}

// El pago simulado convive con el real: en modo demo siempre; en modo real solo
// en plantillas de demostración o con el token de administración de este navegador.
function tokenAdmin() {
  try {
    return sessionStorage.getItem("admin") || "";
  } catch {
    return "";
  }
}
function puedeSimular(plantilla) {
  return salud.modo_pey !== "live" || plantilla?.permite_simular === 1 || Boolean(tokenAdmin());
}

// Panel del negocio en sub-pestañas (#/panel/<pestaña>), cada una cabe en una
// pantalla. El token de administración se escribe una vez, arriba, y lo usan
// "Importar catálogo" y "Crear un vale".
const PESTANAS = [
  ["vales", "Tus vales"],
  ["importar", "Importar catálogo"],
  ["crear", "Crear un vale"],
  ["integrar", "Integrar"],
];

async function vistaPanel(pestana) {
  const actual = PESTANAS.some(([k]) => k === pestana) ? pestana : "vales";
  app.innerHTML = `
    <div class="panel">
      <div class="panel-cab">
        <div>
          <span class="etiqueta verde">Panel del negocio</span>
          <h1>Tus vales</h1>
        </div>
        <div class="panel-estado">
          <span class="chip">${salud.modo_pey === "live" ? "Pey conectada · producción" : "Pey conectada · modo demo"}</span>
          <span class="chip">El dinero llega directo a tu cuenta CoDi · MicoPay nunca lo toca</span>
          <label class="panel-token">Token de administración<input id="p-token" type="password" autocomplete="off" placeholder="para crear vales" /></label>
        </div>
      </div>
      <nav class="subtabs">${PESTANAS.map(([k, t]) => `<a href="#/panel/${k}" class="${k === actual ? "activo" : ""}">${t}</a>`).join("")}</nav>
      <div id="p-contenido"></div>
    </div>`;
  const token = document.getElementById("p-token");
  token.value = tokenAdmin();
  token.oninput = () => {
    try {
      sessionStorage.setItem("admin", token.value.trim());
    } catch {
      // sin sessionStorage
    }
  };
  const contenido = document.getElementById("p-contenido");
  if (actual === "vales") return panelVales(contenido);
  if (actual === "importar") return panelImportar(contenido);
  if (actual === "crear") return panelCrear(contenido);
  return panelIntegrar(contenido);
}

const TIPO_DE_VALE = { entrega: "Entrega", catalogo: "Consulta", sofia: "Agente de IA" };

async function panelVales(contenido) {
  const base = location.origin;
  contenido.innerHTML = `<div class="caja panel-caja">Cargando…</div>`;
  const { ok, datos } = await api("/api/plantillas");
  const lista = ok ? datos.plantillas : [];
  contenido.innerHTML = `
    <div class="caja panel-caja">
      <div class="panel-fila">
        <h2>${lista.length} vale${lista.length === 1 ? "" : "s"} a la venta</h2>
        <div class="acciones" style="margin:0"><a class="boton claro" href="#/panel/importar">Importar catálogo</a><a class="boton" href="#/panel/crear">Crear un vale</a></div>
      </div>
      ${lista.length
        ? `<div class="tabla-panel"><table>
            <tr><th>Vale</th><th>Precio</th><th>Tipo</th><th>Canje</th><th>Enlace de compra</th></tr>
            ${lista
              .map(
                (p) => `<tr>
                  <td><b>${esc(p.nombre)}</b><div class="nota">${p.vales_por_pedido} vale${p.vales_por_pedido > 1 ? "s" : ""} por compra · ${p.vigencia_dias} días</div></td>
                  <td>${pesos(p.precio_centavos)}</td>
                  <td>${TIPO_DE_VALE[p.servicio] || esc(p.servicio)}</td>
                  <td>${p.canje === "negocio" ? "Con llave" : "Autoservicio"}</td>
                  <td class="enlace-celda"><a class="boton claro chico" href="#/comprar/${esc(p.id)}">Abrir</a><button class="boton claro chico" data-enlace="${esc(base)}/#/comprar/${esc(p.id)}">Copiar</button></td>
                </tr>`,
              )
              .join("")}
          </table></div>`
        : `<p>Todavía no hay vales. Importa tu catálogo o crea el primero.</p>`}
    </div>`;
  contenido.querySelectorAll("[data-enlace]").forEach((b) => {
    b.onclick = async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.enlace);
        b.textContent = "Copiado";
      } catch {
        b.textContent = "No se pudo";
      }
    };
  });
}

function panelImportar(contenido) {
  contenido.innerHTML = `
    <div class="caja panel-caja importar">
      <div class="importar-izq">
        <p class="nota" style="margin-top:0">Sube un Excel o CSV con tus productos o servicios. Cada fila se convierte en un vale que se cobra con CoDi. El archivo se lee en tu navegador.</p>
        <label class="soltar" id="i-soltar">
          <input type="file" id="i-archivo" accept=".xlsx,.xls,.csv,.txt" />
          <b>Arrastra tu archivo aquí</b><span>o haz clic para elegirlo · .xlsx o .csv · <a href="/ejemplo-catalogo.csv" download>ejemplo</a></span>
        </label>
        <div id="i-vista"></div>
      </div>
      <div class="importar-der" id="i-previa">
        <div class="previa-vacia">Aquí verás cada fila convertida en vale, con sus errores marcados, antes de crear nada.</div>
      </div>
    </div>`;
  prepararImportacion(() => {});
}

function panelCrear(contenido) {
  const base = location.origin;
  contenido.innerHTML = `
    <form class="caja panel-caja" id="nueva">
      <h2>Crear un vale</h2>
      <div class="form-dos">
        <div>
          <label for="f-nombre">Nombre del vale</label><input id="f-nombre" required maxlength="80" placeholder="Ej. 10 viajes" />
          <label for="f-incluye">Qué incluye</label><input id="f-incluye" required maxlength="300" placeholder="Ej. Un viaje por vale" />
          <div class="fila">
            <div><label for="f-precio">Precio (MXN)</label><input id="f-precio" required type="number" min="0.01" step="0.01" value="0.01" /></div>
            <div><label for="f-vales">Vales por compra</label><input id="f-vales" required type="number" min="1" max="20" value="1" /></div>
          </div>
        </div>
        <div>
          <div class="fila">
            <div><label for="f-vigencia">Vigencia (días)</label><input id="f-vigencia" required type="number" min="1" max="365" value="30" /></div>
            <div><label for="f-servicio">Qué entrega el canje</label>
              <select id="f-servicio"><option value="entrega">Producto o servicio</option><option value="catalogo">Consulta al catálogo (demo)</option><option value="sofia">Conversación con SofIA</option></select></div>
          </div>
          <label for="f-canje">Quién canjea</label>
          <select id="f-canje">
            <option value="autoservicio">Autoservicio: el sistema entrega al canjear</option>
            <option value="negocio">El negocio, con su llave de canje</option>
          </select>
          <div id="f-negocio-caja" hidden><label for="f-negocio">Nombre del negocio</label><input id="f-negocio" maxlength="80" placeholder="Ej. Refaccionaria El Tornillo" /></div>
          <label class="casilla"><input type="checkbox" id="f-simular" /> Permitir pago simulado (vale de demostración)</label>
        </div>
      </div>
      <button class="boton ancho" style="margin-top:16px">Crear vale</button>
      <p id="f-msg"></p>
    </form>`;
  const selCanje = document.getElementById("f-canje");
  selCanje.onchange = () => (document.getElementById("f-negocio-caja").hidden = selCanje.value !== "negocio");
  document.getElementById("nueva").onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById("f-msg");
    const token = tokenAdmin();
    if (!token) {
      msg.innerHTML = `<span class="error-txt">Escribe el token de administración arriba.</span>`;
      return;
    }
    const nombre = document.getElementById("f-nombre").value.trim();
    const cuerpo = {
      id: idDePlantilla(nombre),
      nombre,
      incluye: document.getElementById("f-incluye").value.trim(),
      precio_centavos: Math.round(Number(document.getElementById("f-precio").value) * 100),
      vales_por_pedido: Number(document.getElementById("f-vales").value),
      vigencia_dias: Number(document.getElementById("f-vigencia").value),
      servicio: document.getElementById("f-servicio").value,
      permite_simular: document.getElementById("f-simular").checked,
    };
    const deAdmin = { authorization: `Bearer ${token}` };
    let llaveNueva = "";
    if (selCanje.value === "negocio") {
      const nombreNegocio = document.getElementById("f-negocio").value.trim();
      if (!nombreNegocio) {
        msg.innerHTML = `<span class="error-txt">Escribe el nombre del negocio.</span>`;
        return;
      }
      const n = await api("/api/negocios", { id: `neg-${cuerpo.id}`.slice(0, 41), nombre: nombreNegocio }, deAdmin);
      if (!n.ok) {
        msg.innerHTML = `<span class="error-txt">${esc(n.datos.mensaje || "No se pudo crear el negocio.")}</span>`;
        return;
      }
      cuerpo.canje = "negocio";
      cuerpo.negocio_id = n.datos.negocio.id;
      llaveNueva = n.datos.llave;
    }
    const r = await api("/api/plantillas", cuerpo, deAdmin);
    if (r.ok) {
      msg.innerHTML =
        `<b>Listo.</b> Enlace de compra: <a href="#/comprar/${esc(cuerpo.id)}">${esc(base)}/#/comprar/${esc(cuerpo.id)}</a>` +
        (llaveNueva ? `<br/><b>Llave de canje</b> (guárdala: no se vuelve a mostrar):<div class="codigo">${esc(llaveNueva)}</div>` : "");
      e.target.reset();
      document.getElementById("f-negocio-caja").hidden = true;
    } else {
      msg.innerHTML = `<span class="error-txt">${esc(r.datos.mensaje || "No se pudo crear.")}</span>`;
    }
  };
}

function panelIntegrar(contenido) {
  const base = location.origin;
  contenido.innerHTML = `
    <div class="integrar">
      <div class="caja panel-caja">
        <span class="etiqueta naranja">1</span>
        <h3 style="margin-top:8px">Sin programar</h3>
        <p>Comparte el enlace de compra o imprime su QR. Canjeas desde tu celular en <b>Canjear</b>.</p>
      </div>
      <div class="caja panel-caja">
        <span class="etiqueta naranja">2</span>
        <h3 style="margin-top:8px">Botón en tu sitio</h3>
        <pre>&lt;a href="${esc(base)}/#/comprar/TU-VALE"&gt;
  Comprar con CoDi
&lt;/a&gt;</pre>
      </div>
      <div class="caja panel-caja">
        <span class="etiqueta naranja">3</span>
        <h3 style="margin-top:8px">API y webhooks</h3>
        <pre>POST /api/pedidos
{ "plantilla_id": "TU-VALE",
  "compromisos": [...] }

POST /api/canjes
Authorization: Bearer &lt;llave&gt;
{ "modo": "codigo", "codigo": "…",
  "operacion_id": "…" }</pre>
      </div>
    </div>`;
}

// ── importar catálogo ───────────────────────────────────────────────────────
// Lee un Excel o CSV en el navegador y crea una plantilla por fila con la misma
// API que el formulario (POST /api/plantillas). El archivo no se sube a ningún lado.

const sinAcentos = (t) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

function idDePlantilla(nombre) {
  const base = sinAcentos(nombre).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36) || "vale";
  return `${base}-${Math.random().toString(36).slice(2, 6)}`;
}

const MAX_FILAS = 200;
const CAMPOS = [
  { clave: "nombre", etiqueta: "Nombre del vale", pistas: ["nombre", "producto", "pieza", "articulo", "servicio", "concepto"] },
  { clave: "incluye", etiqueta: "Qué incluye", pistas: ["incluye", "descripcion", "detalle"] },
  { clave: "precio", etiqueta: "Precio (MXN)", pistas: ["precio", "importe", "costo", "monto", "price"] },
  { clave: "vales", etiqueta: "Vales por compra", pistas: ["vales", "cantidad"] },
  { clave: "vigencia", etiqueta: "Vigencia (días)", pistas: ["vigencia", "dias"] },
];

function leerCsv(texto) {
  texto = texto.replace(/^\uFEFF/, "");
  const primera = texto.split(/\r?\n/, 1)[0];
  const cuenta = (c) => primera.split(c).length - 1;
  const sep = cuenta(";") > cuenta(",") ? ";" : cuenta("\t") > cuenta(",") ? "\t" : ",";
  const filas = [];
  let fila = [];
  let celda = "";
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') {
        celda += '"';
        i++;
      } else if (c === '"') comillas = false;
      else celda += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) {
      fila.push(celda);
      celda = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      fila.push(celda);
      filas.push(fila);
      fila = [];
      celda = "";
    } else celda += c;
  }
  if (celda || fila.length) {
    fila.push(celda);
    filas.push(fila);
  }
  return filas;
}

function cargarScript(src) {
  return new Promise((ok, falla) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = ok;
    s.onerror = () => falla(new Error("No se pudo cargar el lector de Excel."));
    document.head.append(s);
  });
}

async function leerArchivo(archivo) {
  let filas;
  if (/\.(xlsx|xls)$/i.test(archivo.name)) {
    if (!window.XLSX) await cargarScript("/vendor/xlsx.full.min.js");
    const libro = window.XLSX.read(await archivo.arrayBuffer());
    filas = window.XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]], { header: 1, raw: true, defval: "" });
  } else {
    filas = leerCsv(await archivo.text());
  }
  filas = filas.filter((f) => f.some((c) => String(c).trim() !== ""));
  if (filas.length < 2) throw new Error("El archivo necesita una fila de encabezados y al menos un producto.");
  return { encabezados: filas[0].map((e) => String(e).trim()), filas: filas.slice(1) };
}

// "$1,250.50", "1.250,50", "420", 420 → centavos; null si no es un precio.
function aCentavos(valor) {
  if (typeof valor === "number") return valor > 0 ? Math.round(valor * 100) : null;
  let t = String(valor ?? "").replace(/[$\s]|mxn/gi, "");
  if (/,\d{1,2}$/.test(t) && !/\.\d{1,2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(/,/g, "");
  const n = Number(t);
  return t && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

function emparejar(encabezados) {
  const usados = new Set();
  const mapa = {};
  for (const campo of CAMPOS) {
    const i = encabezados.findIndex((e, k) => !usados.has(k) && campo.pistas.some((p) => sinAcentos(e).includes(p)));
    mapa[campo.clave] = i;
    if (i >= 0) usados.add(i);
  }
  return mapa;
}

function filaAPlantilla(fila, encabezados, mapa) {
  const celda = (clave) => (mapa[clave] >= 0 ? String(fila[mapa[clave]] ?? "").trim() : "");
  const nombre = celda("nombre").slice(0, 80);
  // Si no hay columna de descripción, "qué incluye" se arma con las demás columnas.
  const usadas = new Set(Object.values(mapa).filter((i) => i >= 0));
  const resto = encabezados
    .map((e, i) => (!usadas.has(i) && String(fila[i] ?? "").trim() ? `${e}: ${String(fila[i]).trim()}` : ""))
    .filter(Boolean)
    .join(" · ");
  const incluye = (celda("incluye") || resto || (nombre ? `1 × ${nombre}` : "")).slice(0, 300);
  const precio = aCentavos(mapa.precio >= 0 ? fila[mapa.precio] : "");
  const vales = mapa.vales >= 0 ? Number(celda("vales")) : 1;
  const vigencia = mapa.vigencia >= 0 ? Number(celda("vigencia")) : 30;
  const errores = [];
  if (!nombre) errores.push("sin nombre");
  if (!precio) errores.push("precio inválido");
  if (!Number.isInteger(vales) || vales < 1 || vales > 20) errores.push("vales de 1 a 20");
  if (!Number.isInteger(vigencia) || vigencia < 1 || vigencia > 365) errores.push("vigencia de 1 a 365");
  return { nombre, incluye, precio_centavos: precio, vales_por_pedido: vales, vigencia_dias: vigencia, errores };
}

function prepararImportacion(alTerminar) {
  const entrada = document.getElementById("i-archivo");
  const soltar = document.getElementById("i-soltar");
  const vista = document.getElementById("i-vista");
  let datos = null;
  let mapa = {};
  let columnasAbiertas = false;

  const pintar = () => {
    const filas = datos.filas.slice(0, MAX_FILAS).map((f) => filaAPlantilla(f, datos.encabezados, mapa));
    const buenas = filas.filter((f) => !f.errores.length);
    const opciones = (sel) =>
      `<option value="-1">— ninguna —</option>` +
      datos.encabezados.map((e, i) => `<option value="${i}" ${i === sel ? "selected" : ""}>${esc(e || `Columna ${i + 1}`)}</option>`).join("");
    document.getElementById("i-previa").innerHTML = `
      <h3>${buenas.length} de ${filas.length} filas listas${datos.filas.length > MAX_FILAS ? ` (solo las primeras ${MAX_FILAS})` : ""}</h3>
      <div class="tabla-previa"><table>
        <tr><th>Vale</th><th>Incluye</th><th>Precio</th><th></th></tr>
        ${filas
          .map(
            (f) => `<tr class="${f.errores.length ? "fila-mala" : ""}"><td>${esc(f.nombre || "—")}</td><td>${esc(f.incluye)}</td>
              <td>${f.precio_centavos ? pesos(f.precio_centavos) : "—"}</td>
              <td>${f.errores.length ? `<span class="error-txt">${esc(f.errores.join(", "))}</span>` : "✓"}</td></tr>`,
          )
          .join("")}
      </table></div>`;
    // Resumen del emparejamiento en una línea; se despliega para cambiarlo.
    const resumen = CAMPOS.filter((c) => mapa[c.clave] >= 0)
      .map((c) => `${c.etiqueta.replace(/ \(.*\)/, "")} ← ${esc(datos.encabezados[mapa[c.clave]])}`)
      .join(" · ");
    vista.innerHTML = `
      <details class="columnas-det" ${columnasAbiertas ? "open" : ""}>
        <summary><b>Columnas:</b> ${resumen || "ninguna emparejada"} <span class="cambiar">cambiar</span></summary>
        <div class="columnas">${CAMPOS.map((c) => `<label>${c.etiqueta}<select data-campo="${c.clave}">${opciones(mapa[c.clave])}</select></label>`).join("")}</div>
        <p class="nota" style="margin:6px 0 0">Sin columna de vales: 1 por compra. Sin vigencia: 30 días. Sin descripción: se arma con las demás columnas.</p>
      </details>
      <label for="i-canje">Quién canjea</label>
      <select id="i-canje">
        <option value="negocio" selected>El negocio, con su llave (para productos que se entregan en persona)</option>
        <option value="autoservicio">Autoservicio: el sistema entrega al canjear</option>
      </select>
      <div id="i-negocio-caja"><label for="i-negocio">Nombre del negocio</label><input id="i-negocio" maxlength="80" placeholder="Ej. Refaccionaria El Tornillo" /></div>
      <label class="casilla"><input type="checkbox" id="i-simular" /> Permitir pago simulado (vales de demostración)</label>
      <button class="boton ancho" style="margin-top:12px" id="i-crear" ${buenas.length ? "" : "disabled"}>Crear ${buenas.length} vale${buenas.length === 1 ? "" : "s"}</button>
      <p id="i-msg"></p>`;
    vista.querySelector("details").ontoggle = (e) => (columnasAbiertas = e.target.open);
    vista.querySelectorAll("[data-campo]").forEach((s) => {
      s.onchange = () => {
        mapa[s.dataset.campo] = Number(s.value);
        pintar();
      };
    });
    const selCanje = document.getElementById("i-canje");
    selCanje.onchange = () => (document.getElementById("i-negocio-caja").hidden = selCanje.value !== "negocio");
    document.getElementById("i-crear").onclick = () => crear(buenas, tokenAdmin(), selCanje.value, document.getElementById("i-simular").checked);
  };

  const crear = async (filas, token, canje, simular) => {
    const msg = document.getElementById("i-msg");
    const boton = document.getElementById("i-crear");
    if (!token) {
      msg.innerHTML = `<span class="error-txt">Escribe el token de administración arriba.</span>`;
      return;
    }
    const deAdmin = { authorization: `Bearer ${token}` };
    boton.disabled = true;
    let negocioId = null;
    let llave = "";
    if (canje === "negocio") {
      const nombreNegocio = document.getElementById("i-negocio").value.trim();
      if (!nombreNegocio) {
        msg.innerHTML = `<span class="error-txt">Escribe el nombre del negocio.</span>`;
        boton.disabled = false;
        return;
      }
      const n = await api("/api/negocios", { id: `neg-${idDePlantilla(nombreNegocio)}`.slice(0, 41), nombre: nombreNegocio }, deAdmin);
      if (!n.ok) {
        msg.innerHTML = `<span class="error-txt">${esc(n.datos.mensaje || "No se pudo crear el negocio.")}</span>`;
        boton.disabled = false;
        return;
      }
      negocioId = n.datos.negocio.id;
      llave = n.datos.llave;
    }
    let creadas = 0;
    let tokenRechazado = false;
    const fallidas = [];
    for (const [i, f] of filas.entries()) {
      boton.textContent = `Creando ${i + 1} de ${filas.length}…`;
      const cuerpo = {
        id: idDePlantilla(f.nombre),
        nombre: f.nombre,
        incluye: f.incluye,
        precio_centavos: f.precio_centavos,
        vales_por_pedido: f.vales_por_pedido,
        vigencia_dias: f.vigencia_dias,
        servicio: "entrega",
        permite_simular: simular,
        ...(negocioId ? { canje: "negocio", negocio_id: negocioId } : {}),
      };
      const r = await api("/api/plantillas", cuerpo, deAdmin);
      if (r.ok) creadas++;
      else if (r.status === 401) {
        tokenRechazado = true;
        break;
      } else fallidas.push(`${f.nombre}: ${r.datos.mensaje || "error"}`);
    }
    // Sin nada creado (por ejemplo, token equivocado) se puede corregir y reintentar.
    if (creadas === 0) {
      boton.disabled = false;
      boton.textContent = `Crear ${filas.length} vale${filas.length === 1 ? "" : "s"}`;
      msg.innerHTML = `<span class="error-txt">${
        tokenRechazado ? "El token de administración no es válido. Revísalo arriba y vuelve a intentar." : `No se creó ningún vale: ${esc(fallidas.join(" · "))}`
      }</span>`;
      return;
    }
    if (tokenRechazado) fallidas.push("el resto: el token de administración dejó de ser válido");
    // Listo: las opciones ya no hacen falta y dejan lugar al resultado.
    boton.remove();
    vista.querySelectorAll('label[for="i-canje"], #i-canje, #i-negocio-caja, .casilla').forEach((e) => e.remove());
    msg.innerHTML =
      `<b>${creadas} vale${creadas === 1 ? "" : "s"} creado${creadas === 1 ? "" : "s"}.</b> Ya están en <a href="#/panel/vales">Tus vales</a> y en el <a href="#/catalogo">catálogo</a>, cada uno con su enlace de compra.` +
      (fallidas.length ? `<br/><span class="error-txt">No se crearon: ${esc(fallidas.join(" · "))}</span>` : "") +
      (llave ? `<br/><b>Llave del negocio</b> (guárdala: no se vuelve a mostrar). Ya quedó guardada en este dispositivo para canjear:<div class="codigo">${esc(llave)}</div>` : "");
    // El dispositivo que importa suele ser el del mostrador: la pantalla de canje ya la tiene.
    if (llave) guardar(CLAVE_LLAVE, llave);
    alTerminar();
  };

  const abrir = async (archivo) => {
    if (!archivo) return;
    vista.innerHTML = `<p>Leyendo ${esc(archivo.name)}…</p>`;
    try {
      datos = await leerArchivo(archivo);
      mapa = emparejar(datos.encabezados);
      soltar.querySelector("b").textContent = archivo.name;
      pintar();
    } catch (e) {
      vista.innerHTML = `<p class="error-txt">${esc(e.message || "No se pudo leer el archivo.")}</p>`;
    }
  };
  entrada.onchange = () => abrir(entrada.files[0]);
  soltar.ondragover = (e) => {
    e.preventDefault();
    soltar.classList.add("encima");
  };
  soltar.ondragleave = () => soltar.classList.remove("encima");
  soltar.ondrop = (e) => {
    e.preventDefault();
    soltar.classList.remove("encima");
    abrir(e.dataTransfer.files[0]);
  };
}

// ── enrutador ───────────────────────────────────────────────────────────────

async function render(forzar) {
  detener.forEach((f) => f());
  detener = [];
  const ruta = location.hash.replace(/^#/, "") || "/";
  document.querySelectorAll(".barra nav a").forEach((a) => {
    const destino = a.getAttribute("href").slice(1);
    a.classList.toggle("activo", destino === "/" ? ruta === "/" || ruta === "/catalogo" || ruta.startsWith("/comprar") || ruta.startsWith("/pedido") : ruta.startsWith(destino));
  });
  window.scrollTo(0, 0);
  let m;
  if ((m = ruta.match(/^\/comprar\/([\w-]+)$/))) return vistaComprar(decodeURIComponent(m[1]));
  if ((m = ruta.match(/^\/pedido\/(ped_[0-9A-Z]{16})$/))) return vistaPedido(m[1]);
  if (ruta === "/canjear" || forzar === true) return vistaCanjear();
  if ((m = ruta.match(/^\/panel(?:\/(\w+))?$/))) return vistaPanel(m[1]);
  if (ruta === "/catalogo") return vistaCatalogo();
  return vistaInicio();
}

(async () => {
  const r = await api("/api/salud").catch(() => null);
  if (r?.ok) salud = r.datos;
  document.getElementById("modo-pey").textContent = salud.modo_pey === "live" ? "Pey: producción" : "Pey: modo demo (sin cobros reales)";
  window.addEventListener("hashchange", render);
  render();
})();
