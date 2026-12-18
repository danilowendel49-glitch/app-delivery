/*
 * Deixa cada parte da plataforma abrir como um aplicativo de verdade (PWA):
 * ícone próprio na tela do celular ou na barra do computador, janela sem a barra do navegador.
 *   /app       → [MARCA] Cliente        /loja    → [MARCA] Loja
 *   /parceiro  → [MARCA] Entregador     /cidade  → [MARCA] Cidade
 *                                       /rede    → [MARCA] Rede
 * Mostra o botão "Instalar" quando o navegador permite e, no iPhone, explica como adicionar.
 */
(function () {
  if (window.__instalarApp) return;
  window.__instalarApp = true;
  if (window.self !== window.top) return; // dentro da tela "Ver tudo junto" não mostra nada

  var APPS = {
    app: { id: "cliente", nome: "Cliente", celular: true },
    parceiro: { id: "entregador", nome: "Entregador", celular: true },
    loja: { id: "loja", nome: "Loja" },
    cidade: { id: "cidade", nome: "Cidade" },
    rede: { id: "rede", nome: "Rede" },
  };

  function appAtual() {
    var first = location.pathname.split("/")[1];
    if (APPS[first]) return APPS[first];
    if (first === "entrar") {
      var area = new URLSearchParams(location.search).get("area");
      if (APPS[area]) return APPS[area];
    }
    return null;
  }

  var standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  // Aberto como app no computador: os apps de celular abrem numa janela do tamanho de um celular.
  if (standalone) {
    var a = appAtual();
    if (a && a.celular && window.innerWidth > 600) {
      try { window.resizeTo(420, Math.min(900, screen.availHeight)); } catch { /* o navegador não deixou */ }
    }
    return;
  }

  function trocarManifesto() {
    var a = appAtual();
    var link = document.querySelector('link[rel="manifest"]');
    if (!a) { if (link && link.dataset.instalar) link.remove(); return; }
    var href = "/manifestos/" + a.id + ".webmanifest";
    if (!link) {
      link = document.createElement("link");
      link.rel = "manifest";
      link.dataset.instalar = "1";
      document.head.appendChild(link);
    }
    if (link.getAttribute("href") !== href) link.setAttribute("href", href);
    var touch = document.querySelector('link[rel="apple-touch-icon"]');
    if (!touch) {
      touch = document.createElement("link");
      touch.rel = "apple-touch-icon";
      document.head.appendChild(touch);
    }
    touch.setAttribute("href", "/icones/" + a.id + "-192.png");
    var meta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "apple-mobile-web-app-title";
      document.head.appendChild(meta);
    }
    meta.content = a.nome;
    if (!document.querySelector('meta[name="apple-mobile-web-app-capable"]')) {
      var cap = document.createElement("meta");
      cap.name = "apple-mobile-web-app-capable";
      cap.content = "yes";
      document.head.appendChild(cap);
    }
  }

  var pedido = null; // aviso do navegador guardado para quando a pessoa tocar em "Instalar"
  var botao = null;

  function fechado(a) { try { return localStorage.getItem("instalar-fechado-" + a.id) === "1"; } catch { return false; } }

  function esconder() { if (botao) { botao.remove(); botao = null; } }

  function mostrar() {
    var a = appAtual();
    if (!a || fechado(a)) return esconder();
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (!pedido && !ios) return esconder();
    if (botao && botao.dataset.app === a.id) return;
    esconder();
    botao = document.createElement("div");
    botao.dataset.app = a.id;
    botao.setAttribute("role", "region");
    botao.setAttribute("aria-label", "Instalar app");
    botao.style.cssText = [
      "position:fixed", "right:12px", "bottom:" + (a.celular ? "84px" : "16px"), "z-index:2147483000",
      "display:flex", "align-items:center", "gap:10px", "max-width:calc(100vw - 24px)",
      "background:#1B1B1F", "color:#fff", "border-radius:14px", "padding:10px 10px 10px 12px",
      "box-shadow:0 6px 24px rgba(0,0,0,.25)", "font:600 14px 'Plus Jakarta Sans',system-ui,sans-serif",
    ].join(";");
    var img = document.createElement("img");
    img.src = "/icones/" + a.id + "-192.png";
    img.alt = "";
    img.style.cssText = "width:34px;height:34px;border-radius:8px;flex:none";
    var texto = document.createElement("span");
    texto.style.cssText = "line-height:1.3";
    if (pedido) {
      texto.textContent = "Usar o " + a.nome + " como app";
    } else {
      texto.innerHTML = "Para virar app: toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>";
    }
    botao.appendChild(img);
    botao.appendChild(texto);
    if (pedido) {
      var instalar = document.createElement("button");
      instalar.type = "button";
      instalar.textContent = "Instalar";
      instalar.style.cssText = "flex:none;border:0;border-radius:10px;background:#E8461A;color:#fff;font-family:inherit;font-weight:700;font-size:14px;padding:9px 14px;cursor:pointer";
      instalar.onclick = function () {
        var p = pedido;
        pedido = null;
        esconder();
        p.prompt();
      };
      botao.appendChild(instalar);
    }
    var x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", "Fechar");
    x.textContent = "×";
    x.style.cssText = "flex:none;border:0;background:transparent;color:#bbb;font-size:22px;line-height:1;padding:0 4px;cursor:pointer";
    x.onclick = function () {
      try { localStorage.setItem("instalar-fechado-" + a.id, "1"); } catch { /* sem espaço */ }
      esconder();
    };
    botao.appendChild(x);
    document.body.appendChild(botao);
  }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    pedido = e;
    mostrar();
  });
  window.addEventListener("appinstalled", function () { pedido = null; esconder(); });

  // Os painéis trocam de página sem recarregar: confere o endereço de tempos em tempos.
  var ultimo = "";
  function conferir() {
    var agora = location.pathname + location.search;
    if (agora === ultimo) return;
    ultimo = agora;
    trocarManifesto();
    mostrar();
  }
  conferir();
  setInterval(conferir, 1000);
})();
