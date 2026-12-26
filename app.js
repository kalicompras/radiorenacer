/* ============================================================
   Radio Renacer Online · versión web para iPhone
   Mismos enlaces, textos y estilo que la app de Android.
   ============================================================ */
(function () {
  "use strict";

  /* ===== Enlaces de respaldo (los que mandan son los de config.json) ===== */
  var CONFIG_URL =
    "https://raw.githubusercontent.com/kalicompras/radiorenacer/refs/heads/main/config.json";

  var enlaces = {
    streaming: "https://sonic.streamingchilenos.com:7014",
    whatsapp: "https://wa.me/56972728442",
    web: "https://www.renacerenelamordedios.cl",
    facebook: "https://www.facebook.com/suradio.renacer/home",
    youtube: "https://www.youtube.com/channel/UCFgDdydk6axXg72Q6vx8Jvg",
    envivo: "https://kalicompras.github.io/radiorenacer/horarios.html",
    privacidad: "https://kalicompras.github.io/radiorenacer/privacidad.html",
    compartir: "https://kalicompras.github.io/radiorenacer/descargar.html",
    palabrasVivo: ["bienvenidos a radio renacer", "bienvenido a radio renacer"]
  };

  function $(id) {
    return document.getElementById(id);
  }

  function texto(valor, respaldo) {
    return typeof valor === "string" && valor.trim() !== "" ? valor.trim() : respaldo;
  }

  /* ===== Elementos de la pantalla ===== */
  var radio = $("radio");
  var estado = $("estado");
  var tituloEl = $("tituloCancion");
  var btnPlay = $("btnPlay");
  var iconoPlay = $("iconoPlay");
  var iconoPausa = $("iconoPausa");

  var menu = $("menu");
  var fondoMenu = $("fondoMenu");

  var visor = $("visor");
  var visorIframe = $("visorIframe");
  var visorTitulo = $("visorTitulo");
  var visorIrA = $("visorIrA");
  var visorAtrasTexto = $("visorAtrasTexto");
  var visorProgreso = $("visorProgreso");

  var modalAvisos = $("modalAvisos");

  /* ===== Estado de la reproducción ===== */
  var debeReproducir = false; // lo que quiere el usuario
  var conectado = false;      // ya está sonando
  var reconectando = false;   // está reintentando después de un corte
  var intento = 0;            // número de reintento (2, 4, 8, 15, 30 s)
  var temporizador = null;    // espera antes de reintentar
  var vigia = null;           // si no conecta a tiempo, reintenta
  var conexionId = 0;         // para ignorar intentos viejos que quedan atrás
  var tituloActual = "";
  var msClave = "";           // último título puesto en la pantalla bloqueada
  var visorAbierto = false;
  var urlVisor = "";

  /* ===== Enlaces que vienen de config.json ===== */
  function cargarConfig() {
    if (!window.fetch) return;
    fetch(CONFIG_URL, { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("config");
        return r.json();
      })
      .then(function (j) {
        if (!j || typeof j !== "object") return;
        enlaces.streaming = texto(j.streaming, enlaces.streaming);
        enlaces.whatsapp = texto(j.whatsapp, enlaces.whatsapp).replace("wa.me/+", "wa.me/");
        enlaces.web = texto(j.web, enlaces.web);
        enlaces.facebook = texto(j.facebook, enlaces.facebook);
        enlaces.youtube = texto(j.youtube, enlaces.youtube);
        enlaces.envivo = texto(j.envivo, enlaces.envivo);
        enlaces.compartir = texto(j.compartir, enlaces.compartir);
        enlaces.privacidad = texto(j.privacidad, enlaces.privacidad);
        var palabras = texto(j.palabra_envivo, enlaces.palabrasVivo.join(","))
          .split(",")
          .map(function (p) { return p.trim(); })
          .filter(function (p) { return p !== ""; });
        if (palabras.length) enlaces.palabrasVivo = palabras;
      })
      .catch(function () {
        /* Sin internet o error: quedan los enlaces de respaldo */
      });
  }

  function baseStreaming() {
    var base = String(enlaces.streaming || "").trim().replace(/\/+$/, "");
    return base.replace(/\/stream$/i, "");
  }

  function urlStream() {
    return baseStreaming() + "/stream";
  }

  function urlTitulo() {
    return baseStreaming() + "/currentsong?sid=1";
  }

  /* ===== Pantalla principal ===== */
  function hayRed() {
    return navigator.onLine !== false;
  }

  function esEnVivo(titulo) {
    var t = (titulo || "").toLowerCase();
    return enlaces.palabrasVivo.some(function (p) {
      return t.indexOf(p.toLowerCase()) !== -1;
    });
  }

  function actualizarPantalla() {
    var textoEstado;
    var enVivo = false;

    if (!debeReproducir) {
      textoEstado = "Radio Renacer";
    } else if (!hayRed() && !conectado) {
      textoEstado = "Sin conexión";
    } else if (reconectando) {
      textoEstado = "Reconectando…";
    } else if (!conectado) {
      textoEstado = "Conectando...";
    } else {
      enVivo = esEnVivo(tituloActual);
      textoEstado = enVivo ? "En Vivo" : "Programación Musical";
    }

    estado.textContent = textoEstado;
    estado.classList.toggle("en-vivo", enVivo);

    var mostrarTitulo =
      debeReproducir &&
      conectado &&
      tituloActual !== "" &&
      tituloActual.toLowerCase() !== "radio renacer online";
    tituloEl.textContent = mostrarTitulo ? tituloActual : "";

    iconoPlay.classList.toggle("oculto", debeReproducir);
    iconoPausa.classList.toggle("oculto", !debeReproducir);
    btnPlay.setAttribute("aria-label", debeReproducir ? "Pausar" : "Reproducir");

    actualizarMediaSession();
  }

  /* ===== Pantalla bloqueada y Centro de Control (iPhone) ===== */
  function configurarMediaSession() {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler("play", function () {
        if (!debeReproducir) reproducir();
      });
    } catch (e) { }
    try {
      navigator.mediaSession.setActionHandler("pause", function () {
        if (debeReproducir) pausar();
      });
    } catch (e) { }
    try {
      navigator.mediaSession.setActionHandler("stop", function () {
        if (debeReproducir) pausar();
      });
    } catch (e) { }
  }

  function urlAbsoluta(archivo) {
    return new URL(archivo, location.href).href;
  }

  function actualizarMediaSession() {
    if (!("mediaSession" in navigator)) return;

    try {
      navigator.mediaSession.playbackState = debeReproducir ? "playing" : "paused";
    } catch (e) { }

    var titulo =
      debeReproducir && conectado && tituloActual
        ? tituloActual
        : "Radio Renacer Online";
    if (titulo === msClave) return;
    msClave = titulo;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: titulo,
        artist: "Radio Renacer Online",
        album: "Radio Renacer Online",
        artwork: [
          { src: urlAbsoluta("icon-512.png"), sizes: "512x512", type: "image/png" },
          { src: urlAbsoluta("icon-192.png"), sizes: "192x192", type: "image/png" },
          { src: urlAbsoluta("icon-180.png"), sizes: "180x180", type: "image/png" }
        ]
      });
    } catch (e) { }
  }

  /* ===== Título de lo que suena ===== */
  function consultarTitulo() {
    if (!debeReproducir || !window.fetch) return;
    var url = urlTitulo();
    if (!/^https?:\/\//i.test(url)) return;
    url += (url.indexOf("?") === -1 ? "?" : "&") + "_=" + Date.now();

    fetch(url, { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("titulo");
        return r.text();
      })
      .then(function (txt) {
        var t = String(txt || "").replace(/\s+/g, " ").trim();
        if (t.length > 200 || t.indexOf("<") !== -1) return; // respuesta rara: se ignora
        if (t !== tituloActual) {
          tituloActual = t;
          actualizarPantalla();
        }
      })
      .catch(function () { });
  }

  /* ===== Reproducir, pausar y reconectar ===== */
  function cancelarTemporizador() {
    if (temporizador) {
      clearTimeout(temporizador);
      temporizador = null;
    }
  }

  function limpiarVigia() {
    if (vigia) {
      clearTimeout(vigia);
      vigia = null;
    }
  }

  function programarVigia(ms) {
    limpiarVigia();
    vigia = setTimeout(function () {
      vigia = null;
      if (debeReproducir && !conectado) fallo();
    }, ms);
  }

  // Se llama cuando algo falla: espera 2, 4, 8, 15 y luego 30 s entre intentos
  function fallo() {
    if (!debeReproducir || temporizador) return;
    limpiarVigia();
    conectado = false;
    reconectando = true;
    actualizarPantalla();

    var esperas = [2000, 4000, 8000, 15000, 30000];
    var espera = esperas[Math.min(intento, esperas.length - 1)];
    intento++;

    temporizador = setTimeout(function () {
      temporizador = null;
      if (debeReproducir) iniciarConexion(true);
    }, espera);
  }

  function iniciarConexion(esReintento) {
    if (!debeReproducir) return;

    var miId = ++conexionId;
    cancelarTemporizador();
    limpiarVigia();
    reconectando = !!esReintento;
    conectado = false;
    actualizarPantalla();

    try {
      radio.src = urlStream();
      radio.load();
    } catch (e) { }

    programarVigia(15000);

    var p;
    try {
      p = radio.play();
    } catch (e) {
      p = null;
    }

    if (p && typeof p.then === "function") {
      p.then(function () {
        // Cuando empieza a sonar, el evento "playing" actualiza todo
      }).catch(function (err) {
        // Si ya se inició otro intento más nuevo, este error viejo no cuenta
        if (miId !== conexionId) return;
        if (!debeReproducir) return;
        if (err && err.name === "NotAllowedError" && document.hidden) {
          // En segundo plano el sistema no dejó sonar. Se sigue intentando
          // y, al volver a la pantalla, se retoma de inmediato.
          fallo();
        } else if (err && err.name === "NotAllowedError") {
          // El iPhone no dejó sonar sin tocar la pantalla: hay que tocar Play
          debeReproducir = false;
          reconectando = false;
          conectado = false;
          cancelarTemporizador();
          limpiarVigia();
          actualizarPantalla();
        } else {
          fallo();
        }
      });
    }
  }

  function reproducir() {
    debeReproducir = true;
    intento = 0;
    iniciarConexion(false);
  }

  function pausar() {
    debeReproducir = false;
    reconectando = false;
    conectado = false;
    intento = 0;
    tituloActual = "";
    cancelarTemporizador();
    limpiarVigia();
    try {
      radio.pause();
      radio.removeAttribute("src");
      radio.load();
    } catch (e) { }
    actualizarPantalla();
  }

  radio.addEventListener("playing", function () {
    if (!debeReproducir) return;
    cancelarTemporizador();
    limpiarVigia();
    conectado = true;
    reconectando = false;
    intento = 0;
    actualizarPantalla();
    consultarTitulo();
  });

  // Se quedó sin datos un momento (buffering)
  radio.addEventListener("waiting", function () {
    if (!debeReproducir) return;
    conectado = false;
    actualizarPantalla();
    programarVigia(20000);
  });

  radio.addEventListener("error", function () {
    if (!debeReproducir) return;
    fallo();
  });

  radio.addEventListener("ended", function () {
    if (!debeReproducir) return;
    fallo();
  });

  window.addEventListener("offline", function () {
    actualizarPantalla();
  });

  window.addEventListener("online", function () {
    if (!debeReproducir || conectado) return;
    cancelarTemporizador();
    limpiarVigia();
    intento = 0;
    iniciarConexion(true);
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) return;
    consultarTitulo();
    // Al volver a la pantalla: si debía estar sonando y se cortó (o el
    // sistema lo pausó en una llamada, bloqueo, etc.), se retoma de inmediato.
    if (debeReproducir && !conectado) {
      cancelarTemporizador();
      limpiarVigia();
      intento = 0;
      iniciarConexion(true);
    } else if (debeReproducir && conectado && radio.paused) {
      intento = 0;
      iniciarConexion(true);
    }
  });

  btnPlay.addEventListener("click", function () {
    if (debeReproducir) pausar();
    else reproducir();
  });

  /* ===== Abrir enlaces afuera (nueva pestaña / navegador del iPhone) ===== */
  function abrirFuera(url) {
    if (!url) return;
    var a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  /* ===== Menú lateral ===== */
  function abrirMenu() {
    menu.classList.add("abierto");
    menu.setAttribute("aria-hidden", "false");
    fondoMenu.classList.remove("oculto");
    document.body.classList.add("sin-scroll");
  }

  function cerrarMenu() {
    menu.classList.remove("abierto");
    menu.setAttribute("aria-hidden", "true");
    fondoMenu.classList.add("oculto");
    if (!visorAbierto) document.body.classList.remove("sin-scroll");
  }

  $("btnMenu").addEventListener("click", abrirMenu);
  fondoMenu.addEventListener("click", cerrarMenu);

  menu.addEventListener("click", function (ev) {
    var boton = ev.target && ev.target.closest ? ev.target.closest("[data-accion]") : null;
    if (!boton) return;
    var accion = boton.getAttribute("data-accion");
    cerrarMenu();

    switch (accion) {
      case "oracion":
        abrirFuera(enlaces.whatsapp);
        break;
      case "web":
        abrirVisor("Página web", enlaces.web, true);
        break;
      case "facebook":
        abrirFuera(enlaces.facebook);
        break;
      case "youtube":
        abrirFuera(enlaces.youtube);
        break;
      case "envivo":
        abrirVisor("Transmisiones en vivo", enlaces.envivo || enlaces.youtube, false);
        break;
      case "privacidad":
        abrirVisor("Política de privacidad", enlaces.privacidad, false);
        break;
      case "descargar":
        abrirVisor("Descargar app", enlaces.compartir || enlaces.web, true);
        break;
    }
  });

  /* ===== Visor de páginas (horarios, privacidad, descarga, página web) ===== */
  function abrirVisor(titulo, url, mostrarIr) {
    if (!url) return;
    urlVisor = url;
    visorTitulo.textContent = titulo;
    visorIframe.title = titulo;
    visorIrA.classList.toggle("oculto", !mostrarIr);
    visorAtrasTexto.classList.toggle("oculto", !mostrarIr);
    visorProgreso.classList.remove("oculto");
    visorIframe.src = url;
    visor.classList.remove("oculto");
    visor.setAttribute("aria-hidden", "false");
    document.body.classList.add("sin-scroll");
    visorAbierto = true;
  }

  function cerrarVisor() {
    visorAbierto = false;
    visor.classList.add("oculto");
    visor.setAttribute("aria-hidden", "true");
    visorIframe.src = "about:blank";
    document.body.classList.remove("sin-scroll");
  }

  $("visorAtras").addEventListener("click", cerrarVisor);
  $("visorAbrir").addEventListener("click", function () {
    if (urlVisor) abrirFuera(urlVisor);
  });

  visorIframe.addEventListener("load", function () {
    if (!visorAbierto) return;
    if (visorIframe.src === "about:blank") return;
    visorProgreso.classList.add("oculto");

    // Si la página es de las nuestras (mismo sitio), los enlaces que salen
    // del sitio (descargar APK, correo, etc.) se abren afuera.
    try {
      var doc = visorIframe.contentDocument;
      if (!doc) return;
      doc.addEventListener("click", function (ev) {
        var a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
        if (!a) return;
        var href = a.href || "";
        if (!/^https?:/i.test(href)) {
          ev.preventDefault();
          window.location.href = href; // correo, teléfono, etc.
          return;
        }
        var nuestro = false;
        try {
          nuestro = new URL(href, location.href).origin === location.origin;
        } catch (e) { }
        // Los que salen del sitio o piden abrirse afuera (por ejemplo, la
        // descarga del APK o "Abrir versión para iPhone") se abren afuera.
        var pideAfuera = a.target && a.target !== "_self";
        if (!nuestro || pideAfuera) {
          ev.preventDefault();
          abrirFuera(href);
        }
      });
    } catch (e) {
      /* Página de otro sitio: no se puede leer ni interceptar; no pasa nada */
    }
  });

  /* ===== Botones de la barra superior ===== */
  $("btnWhatsapp").addEventListener("click", function () {
    abrirFuera(enlaces.whatsapp);
  });

  $("btnCompartir").addEventListener("click", function () {
    var enlace = enlaces.compartir || enlaces.web || "";
    var mensaje = "Escucha Radio Renacer Online: " + enlace;
    if (navigator.share) {
      navigator.share({ title: "Radio Renacer Online", text: mensaje }).catch(function (err) {
        if (err && err.name === "AbortError") return;
        window.open("https://wa.me/?text=" + encodeURIComponent(mensaje), "_blank");
      });
    } else {
      abrirFuera("https://wa.me/?text=" + encodeURIComponent(mensaje));
    }
  });

  /* ===== Aviso de "En Vivo" (en iPhone web no hay avisos automáticos) ===== */
  $("btnAvisos").addEventListener("click", function () {
    modalAvisos.classList.remove("oculto");
  });

  $("btnModalCerrar").addEventListener("click", function () {
    modalAvisos.classList.add("oculto");
  });

  $("btnModalHorarios").addEventListener("click", function () {
    modalAvisos.classList.add("oculto");
    abrirVisor("Transmisiones en vivo", enlaces.envivo || enlaces.youtube, false);
  });

  modalAvisos.addEventListener("click", function (ev) {
    if (ev.target === modalAvisos) modalAvisos.classList.add("oculto");
  });

  /* ===== Inicio ===== */
  cargarConfig();
  configurarMediaSession();
  actualizarPantalla();
  setInterval(consultarTitulo, 5000);
})();
