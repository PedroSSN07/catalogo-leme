document.addEventListener("DOMContentLoaded", async () => {
  if (!DB.configurado) return;
  const { moeda, esc } = DB;
  const $ = (s) => document.querySelector(s);
  let parar = null;
  let consulta = 0;
  let pedidoAtual = null;
  const limparCodigo = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const feedback = text => { $('#acomp-feedback').textContent = text; };
  const atualizarURL = codigo => {
    const url = new URL(location.href);
    if (codigo) url.searchParams.set('c', codigo); else url.searchParams.delete('c');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  };

  const carregarConfig = new Promise(resolve => window.LEME_CONTACT.observeSettings(resolve, () => resolve(null))).then((c) => {
    if (!c) return null;
    DB.aplicarTema(c);
    $("#logo-nome").textContent = c.nomeLoja;
    document.title = "Acompanhar pedido — " + c.nomeLoja;
    if (c.logoUrl) { const img = new Image(); img.className = "logo-img"; img.alt = ""; img.src = c.logoUrl; const ico = document.querySelector(".logo > i, .logo > span:first-child"); if (ico) ico.replaceWith(img); }
    return c;
  }).catch(() => null);
  carregarConfig.then(async (c) => { if (c) await Splash.abrir(c); Splash.fechar(); });

  const etapas = (tipo) => [
    ["novo", "Pedido recebido", "Aguardando confirmação da loja"],
    ["confirmado", "Pedido confirmado", "Estamos preparando seu pedido"],
    ["enviado", tipo === "entrega" ? "Saiu para entrega" : "Pronto para retirada", tipo === "entrega" ? "Seu pedido está a caminho" : "Pode vir buscar na loja"],
    ["entregue", tipo === "entrega" ? "Entregue" : "Retirado", "Pedido finalizado. Obrigado!"],
  ];
  const dataBR = (iso) => (iso ? new Date(iso).toLocaleString(window.StoreUI?.language === "en" ? "en-GB" : "pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");

  const render = (p) => {
    pedidoAtual = p;
    if (!p) {
      $("#msg").textContent = "Pedido não encontrado. Confira o código.";
      $("#resultado").innerHTML = "";
      return;
    }
    $("#msg").textContent = "";
    const lista = etapas(p.tipo);
    const idx = lista.findIndex(([k]) => k === p.status);
    $("#resultado").innerHTML = `
      <div class="caixa">
        <h3><span>Pedido #</span><span class="codigo-publico" id="codigo-publico" translate="no" tabindex="0">${esc(p.codigo)}</span></h3>
        <div class="pedido-acoes"><button class="btn-sec no-print" id="copiar-codigo" type="button">Copiar código</button></div>
        ${p.status === "cancelado"
          ? `<p class="cancelado-box"><i class="fa-solid fa-circle-xmark"></i> Pedido cancelado. Entre em contato com a loja em caso de dúvidas.</p>`
          : `<ol class="linha-tempo">${lista.map(([, titulo, desc], i) => `
              <li class="${i <= idx ? "feito" : ""} ${i === idx ? "atual" : ""}">
                <span class="bolinha">${i <= idx ? '<i class="fa-solid fa-check"></i>' : ""}</span>
                <strong>${titulo}</strong>${i === idx ? `<small><span>${desc}</span>${p.atualizadoEm ? " · " + esc(dataBR(p.atualizadoEm)) : ""}</small>` : ""}
              </li>`).join("")}</ol>`}
      </div>
      <div class="caixa">
        <h3>Itens</h3>
        <ul>${(p.itens || []).map((i) => `<li><span translate="no">${i.qtd}x ${esc(i.nome)}</span></li>`).join("")}
          <li><strong>Total</strong><strong>${moeda(p.total)}</strong></li></ul>
        <p style="margin-top:10px;font-size:.85rem;color:var(--suave)">Feito em ${dataBR(p.criadoEm)}</p>
      </div>
      <button class="btn-sec no-print" onclick="window.print()" style="justify-self:start"><i class="fa-solid fa-print"></i> Imprimir / salvar PDF</button>`;
  };

  $('#resultado').addEventListener('click', async e => {
    if (!e.target.closest('#copiar-codigo') || !pedidoAtual) return;
    const codigo = pedidoAtual.codigo;
    const atual = consulta;
    try {
      await navigator.clipboard.writeText(codigo);
      if (atual === consulta) feedback('Código copiado.');
    } catch {
      if (atual !== consulta) return;
      const element = $('#codigo-publico');
      if (element) {
        element.focus();
        const range = document.createRange(); range.selectNodeContents(element);
        const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      }
      feedback('Não foi possível copiar. Selecione o código e copie manualmente.');
    }
  });
  window.addEventListener('store:language', () => { if (pedidoAtual) render(pedidoAtual); });
  $('#esquecer-pedido').addEventListener('click', () => {
    consulta++;
    if (parar) parar();
    parar = null; pedidoAtual = null;
    let removido = true;
    try { localStorage.removeItem('lo_ultimo_pedido'); } catch { removido = false; }
    atualizarURL('');
    $('#codigo').value = ''; $('#resultado').innerHTML = ''; $('#msg').textContent = '';
    feedback(removido ? 'Acesso esquecido neste dispositivo. O pedido continua na loja.' : 'A tela foi limpa, mas não foi possível apagar o acesso salvo. Limpe os dados deste site no navegador.');
  });

  const consultar = (codigo) => {
    const atual = ++consulta;
    pedidoAtual = null;
    if (parar) parar();
    feedback("");
    $("#resultado").innerHTML = "";
    $("#msg").textContent = "";
    // atualiza em tempo real quando a loja muda o status
    parar = DB.acompanhar(codigo, p => {
      if (atual !== consulta) return;
      render(p);
      if (p) {
        try { localStorage.setItem('lo_ultimo_pedido', codigo); }
        catch { feedback('Não foi possível salvar o acesso neste dispositivo. Guarde o código.'); }
      }
    }, () => { if (atual === consulta) $('#msg').textContent = 'Não foi possível consultar agora. Tente novamente.'; });
    atualizarURL(codigo);
  };

  $("#busca-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const c = limparCodigo($("#codigo").value);
    if (c.length < 6) return ($("#msg").textContent = "Informe o código completo do pedido.");
    consultar(c);
  });

  let inicial = (new URLSearchParams(location.search).get("c") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!inicial) { try { inicial = localStorage.getItem("lo_ultimo_pedido") || ""; } catch { /* ignorado */ } }
  inicial = limparCodigo(inicial);
  if (inicial.length >= 6) { $("#codigo").value = inicial; consultar(inicial); }
});
