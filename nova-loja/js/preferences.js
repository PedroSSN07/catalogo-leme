/* Customer presentation preferences. Never changes form values or persisted shop data. */
(() => {
  'use strict';
  const root = document.documentElement;
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private browsing */ } };
  const system = matchMedia('(prefers-color-scheme: dark)');
  let explicitTheme = ['light', 'dark'].includes(read('lo_theme'));
  let theme = explicitTheme ? read('lo_theme') : system.matches ? 'dark' : 'light';
  let language = read('lo_language') === 'en' ? 'en' : 'pt';
  const en = {
    'Tentar novamente':'Try again',
    'Cancelar tentativa e revisar':'Cancel attempt and review',
    'Verifique ou cancele a tentativa pendente antes de alterar o carrinho.':'Check or cancel the pending attempt before changing your cart.',
    'Verificando a tentativa antes de liberar a edição...':'Checking the attempt before allowing changes...',
    'Tentativa cancelada. Revise o carrinho antes de enviar novamente.':'Attempt canceled. Review your cart before submitting again.',
    'Cancele a tentativa para revisar os dados antes de enviar novamente.':'Cancel the attempt to review your information before submitting again.',
    'Preço ou estoque mudou. Cancele a tentativa e revise o carrinho.':'Price or stock has changed. Cancel the attempt and review your cart.',
    'Preço, frete ou estoque mudou. Cancele a tentativa e revise o carrinho.':'Price, delivery fee or stock has changed. Cancel the attempt and review your cart.',
    'O pedido depende da confirmação de disponibilidade pela loja. Registrar o pedido não confirma o pagamento nem reserva estoque.':'Your order is subject to availability confirmation by the store. Placing an order does not confirm payment or reserve stock.',
    'Pedido recebido. Aguardando confirmação da loja.':'Order received. Waiting for confirmation from the store.',
    'Quem possui este código pode consultar status, itens e total do pedido.':'Anyone with this code can view the order status, items and total.',
    'Frete a calcular':'Delivery fee pending',
    'Recuperação de pedido':'Order recovery',
    'Verificar pedido':'Check order',
    'Estamos verificando se seu pedido foi recebido.':'We are checking whether your order was received.',
    'Pedido ainda não registrado. Revise o carrinho e finalize para tentar novamente.':'Your order has not been recorded yet. Review your cart and place the order to try again.',
    'Não foi possível confirmar o envio. Consulte novamente antes de fazer outro pedido.':'We could not confirm the order. Check again before placing another order.',
    'Não foi possível verificar a loja. Seus dados foram preservados. Tente novamente.':'We could not check the store. Your information has been kept. Please try again.',
    'Verificando preços e disponibilidade...':'Checking prices and availability...',
    'Enviando pedido...':'Sending order...',
    'Revise as alterações antes de continuar.':'Review the changes before continuing.',
    'Aceitar alterações do carrinho':'Accept cart changes',
    'A recuperação após recarregar não está disponível neste navegador.':'Recovery after reloading is unavailable in this browser.',
    'Produto indisponível':'Unavailable product',
    'Início':'Home','Produtos':'Products','Localização':'Location','Contato':'Contact',
    'Navegação principal':'Main navigation','Acompanhar pedido':'Track order','Abrir carrinho':'Open cart',
    'Ver produtos':'Explore products','Categorias':'Categories','Categorias:':'Categories:',
    'Produtos em destaque':'Featured products','Anteriores':'Previous','Próximas':'Next','Próximos':'Next',
    'Ver todos os produtos':'View all products','Ver no mapa':'View on map','Mapa da loja':'Store map',
    'Consulte nosso endereço pelo WhatsApp.':'Contact us on WhatsApp for our address.',
    'Voltar':'Back','Catálogo completo':'Full collection','Buscar produtos...':'Search products...',
    'Buscar produtos':'Search products','Todas':'All','Ordenar':'Sort by','Destaques':'Featured',
    'Menor preço':'Price: low to high','Maior preço':'Price: high to low','Nome (A-Z)':'Name (A–Z)',
    'Nenhum produto encontrado.':'No products found.','Instalar app':'Install app','Área administrativa':'Admin area',
    'Meu carrinho':'My cart','Fechar carrinho':'Close cart','Carrinho de compras':'Shopping cart',
    'Entrega':'Delivery','Pagamento':'Payment','Produtos do carrinho':'Cart items',
    'Entrega ou retirada':'Delivery or pickup','Como você prefere receber?':'How would you like to receive your order?',
    'Retirada na loja':'Store pickup','Seu nome':'Your name','WhatsApp (DDD + número)':'WhatsApp (area code + number)',
    'WhatsApp':'WhatsApp','E-mail':'Email','CPF ou CNPJ':'CPF or CNPJ (Brazilian tax ID)',
    'CEP':'Postal code','Buscar':'Search','Rua, número, bairro, cidade':'Street, number, district, city',
    'Endereço':'Address','Complemento':'Address details','Complemento (opcional)':'Address details (optional)',
    'Região de entrega':'Delivery area','Data da retirada':'Pickup date','Horário da retirada':'Pickup time',
    'Hora':'Time','Como deseja pagar?':'How would you like to pay?','Forma de pagamento':'Payment method',
    'Cartão de crédito':'Credit card','Cartão de débito':'Debit card','Dinheiro':'Cash',
    'Troco para quanto? (opcional)':'Change for what amount? (optional)','Troco para':'Change for',
    'Observações':'Notes','Observações (opcional)':'Notes (optional)','Cupom de desconto':'Discount code',
    'Aplicar':'Apply','Desconto':'Discount','Continuar':'Continue','Finalizar pedido':'Place order',
    'Pedido registrado!':'Order placed!','Guarde o código para acompanhar:':'Save this code to track your order:',
    'Enviar pedido pelo WhatsApp':'Send order via WhatsApp','Continuar comprando':'Continue shopping',
    'Falar no WhatsApp':'Chat on WhatsApp','Destaque':'Featured','Esgotado':'Sold out','Indisponível':'Unavailable',
    'Escolher opção':'Choose option','Adicionar':'Add','Opções':'Options','Em estoque':'In stock',
    'Adicionar ao carrinho':'Add to cart','Estoque máximo atingido':'Maximum stock reached',
    'Seu carrinho está vazio.':'Your cart is empty.','Seu carrinho está vazio':'Your cart is empty',
    'Remover':'Remove','Na próxima etapa você informa como quer receber seu pedido.':'Choose delivery or pickup in the next step.',
    '+ Adicionar mais produtos':'+ Add more products','Retirada':'Pickup','Escolha a região':'Select an area',
    'Grátis':'Free','Chave PIX copiada':'PIX key copied','Escolha uma opção':'Choose an option',
    'Chave PIX:':'PIX key:','Copiar chave':'Copy key','Alterar':'Change',
    'Informe seu nome':'Enter your name','Informe o telefone com DDD':'Enter your phone number with area code',
    'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido':'Enter a valid CPF (11 digits) or CNPJ (14 digits)',
    'Escolha um horário depois do horário atual.':'Choose a time later than the current time.',
    'CEP inválido':'Invalid postal code','CEP não encontrado':'Postal code not found',
    'Não foi possível buscar o CEP':'Could not look up the postal code','Cupom inválido.':'Invalid discount code.',
    'Carrinho vazio':'Empty cart','Alguns itens mudaram de estoque. Revise o carrinho.':'Stock has changed for some items. Please review your cart.',
    'Escolha a região de entrega':'Select a delivery area',
    'Não foi possível enviar o pedido. Tente novamente.':'Could not send your order. Please try again.',
    'Carregando...':'Loading...','Não foi possível carregar a loja. Verifique a configuração do Firebase e as regras do Firestore.':'Could not load the store. Please try again later.',
    'Voltar à loja':'Back to store','Código do pedido':'Order code','Consultar':'Look up',
    'Pedido recebido':'Order received','Aguardando confirmação da loja':'Waiting for confirmation',
    'Pedido confirmado':'Order confirmed','Estamos preparando seu pedido':'We are preparing your order',
    'Saiu para entrega':'Out for delivery','Pronto para retirada':'Ready for pickup',
    'Seu pedido está a caminho':'Your order is on its way','Pode vir buscar na loja':'Your order is ready to collect',
    'Entregue':'Delivered','Retirado':'Collected','Pedido finalizado. Obrigado!':'Order completed. Thank you!',
    'Pedido não encontrado. Confira o código.':'Order not found. Please check your code.',
    'Pedido cancelado. Entre em contato com a loja em caso de dúvidas.':'Order canceled. Contact the store if you have any questions.',
    'Pedido #':'Order #',
    'Copiar código':'Copy code',
    'Código copiado.':'Code copied.',
    'Não foi possível copiar. Selecione o código e copie manualmente.':'Could not copy. Select the code and copy it manually.',
    'Esquecer pedido neste dispositivo':'Forget order on this device',
    'Quem possui o código ou link pode consultar os itens, o total e o status do pedido.':'Anyone with the code or link can view the items, total and order status.',
    'Acesso esquecido neste dispositivo. O pedido continua na loja.':'Access forgotten on this device. Your order remains with the store.',
    'A tela foi limpa, mas não foi possível apagar o acesso salvo. Limpe os dados deste site no navegador.':'The screen was cleared, but saved access could not be removed. Clear this site’s data in your browser.',
    'Não foi possível salvar o acesso neste dispositivo. Guarde o código.':'Could not save access on this device. Keep the code.',
    'Itens':'Items','Imprimir / salvar PDF':'Print / save PDF',
    'Não foi possível consultar agora. Tente novamente.':'Could not look up your order. Please try again.',
    'Informe o código completo do pedido.':'Enter the full order code.',
    'Tudo o que você precisa, em um só lugar':'Everything you need, all in one place',
    'Fale com a gente pelo WhatsApp.':'Talk to us on WhatsApp.',
    'Recebemos seu pedido! Guarde o código para acompanhar.':'We received your order! Save the code to track it.',
    'Uma nova perspectiva.':'A new perspective.','Explore. Descubra. Escolha.':'Explore. Discover. Choose.',
    'Sua próxima descoberta começa aqui.':'Your next discovery starts here.',
    'Explore a coleção':'Explore the collection','Feito para o seu ritmo.':'Made for your rhythm.',
    'Escolha o seu tema':'Choose your theme','Idioma':'Language','Claro':'Light','Escuro':'Dark',
    'Fechar':'Close','Crédito':'Credit','Débito':'Debit','Como você quer pagar?':'How would you like to pay?',
    'Resumo da entrega':'Delivery summary','Pagamento do pedido':'Order payment',
    'Pague':'Pay','via PIX para a chave:':'via PIX using this key:',
  };
  const patterns = [
    [/^Preço alterado: (.+) → (.+)\.\s*(.*)$/, (_,a,b,tail)=>`Price changed: ${a} → ${b}. ${t(tail)}`],
    [/^Estoque disponível: (\d+)\.$/, (_,n)=>`Available stock: ${n}.`],
    [/^(\d+) produto(s?)$/, (_,n,s) => `${n} product${s}`],
    [/^Restam apenas (\d+)$/, (_,n) => `Only ${n} left`],
    [/^(.+) adicionado$/, (_,name) => `${name} added`],
    [/^Pedido mínimo de (.+)\. Faltam (.+)\.$/, (_,a,b) => `Minimum order ${a}. Add ${b} more.`],
    [/^Pedido mínimo de (.+) para este cupom\.$/, (_,a) => `Minimum order ${a} for this discount code.`],
    [/^Cupom (.+) aplicado!$/, (_,code) => `Code ${code} applied!`],
    [/^Copie manualmente: (.+)$/, (_,v) => `Copy manually: ${v}`],
    [/^Escolha uma data a partir de (.+)$/, (_,v) => `Choose a date on or after ${v}`],
    [/^Data muito distante\. Escolha até (.+)$/, (_,v) => `Date too far ahead. Choose on or before ${v}`],
    [/^O valor para troco deve ser de pelo menos (.+)$/, (_,v) => `The cash amount must be at least ${v}`],
    [/^Pedido #(.+)$/, (_,v) => `Order #${v}`],
    [/^Feito em (.+)$/, (_,v) => `Placed on ${v}`],
    [/^(.+) — (.+)\. Todos os direitos reservados\.$/, (_,year,name) => `${year} — ${name}. All rights reserved.`],
    [/^(.+) \(opcional\)$/, (_,label) => `${en[label] || label} (optional)`],
    [/^(.+) \(obrigatório\)$/, (_,label) => `${en[label] || label} (required)`],
    [/^Perguntar sobre (.+) no WhatsApp$/, (_,name) => `Ask about ${name} on WhatsApp`],
    [/^Subcategorias de (.+)$/, (_,name) => `Subcategories of ${name}`],
    [/^Acompanhar pedido — (.+)$/, (_,name) => `Track order — ${name}`],
    [/^Retirada indisponível neste dia\. Dias de retirada: (.+)\.$/, (_,days) => `Pickup is unavailable on this day. Pickup days: ${englishDays(days)}.`],
    [/^((?:Dom|Seg|Ter|Qua|Qui|Sex|Sáb)[\s\S]+) · (\d\d:\d\d) às (\d\d:\d\d)$/, (_,days,start,end) => `${englishDays(days)} · ${start}–${end}`],
  ];
  function englishDays(value) {
    return value.replace(/domingo|segunda|terça|quarta|quinta|sexta|sábado|Dom|Seg|Ter|Qua|Qui|Sex|Sáb/gi, day => ({domingo:'Sunday',segunda:'Monday',terça:'Tuesday',quarta:'Wednesday',quinta:'Thursday',sexta:'Friday',sábado:'Saturday',dom:'Sun',seg:'Mon',ter:'Tue',qua:'Wed',qui:'Thu',sex:'Fri','sáb':'Sat'})[day.toLowerCase()] || day).replace(/ a /g,'–');
  }
  function t(value) {
    if (language !== 'en' || typeof value !== 'string') return value;
    const key = value.trim();
    let result = en[key];
    if (result === undefined) for (const [pattern, replace] of patterns) {
      if (pattern.test(key)) { result = key.replace(pattern, replace); break; }
    }
    return result === undefined ? value : value.replace(key, result);
  }
  function applyRoot() {
    root.dataset.theme = theme;
    root.lang = language === 'en' ? 'en' : 'pt-BR';
    root.style.colorScheme = theme;
  }
  applyRoot();
  let refresh = () => {};
  function setTheme(value) {
    if (!['dark','light'].includes(value)) return;
    theme = value; explicitTheme = true; save('lo_theme',theme); applyRoot(); refresh();
  }
  function setLanguage(value) {
    if (!['en','pt'].includes(value)) return;
    language = value; save('lo_language',language); applyRoot(); refresh();
    window.dispatchEvent(new CustomEvent('store:language'));
  }
  window.StoreUI = { t, setTheme, setLanguage, get language() { return language; } };
  system.addEventListener('change', e => { if (!explicitTheme) { theme = e.matches ? 'dark' : 'light'; applyRoot(); refresh(); } });
  window.addEventListener('storage', e => {
    if (e.key === 'lo_theme') { explicitTheme = ['dark','light'].includes(e.newValue); theme = explicitTheme ? e.newValue : system.matches ? 'dark' : 'light'; }
    if (e.key === 'lo_language') language = e.newValue === 'en' ? 'en' : 'pt';
    applyRoot(); refresh();
  });
  document.addEventListener('DOMContentLoaded', () => {
    const header = document.querySelector('.topbar');
    if (!header) return;
    const controls = document.createElement('div');
    controls.className = 'appearance-controls'; controls.setAttribute('translate','no');
    controls.innerHTML = '<button class="theme-switch" type="button"><span class="theme-symbol" aria-hidden="true"></span><span class="theme-label"></span></button><label class="language-control"><span aria-hidden="true">◎</span><select aria-label="Idioma"><option value="pt">PT</option><option value="en">EN</option></select></label>';
    header.append(controls);
    const themeButton = controls.querySelector('button'), languageSelect = controls.querySelector('select');
    themeButton.addEventListener('click', () => setTheme(theme === 'dark' ? 'light' : 'dark'));
    languageSelect.addEventListener('change', e => setLanguage(e.target.value));
    // Remember source strings per node, so repeated PT/EN changes remain reversible.
    // Skip all user data and editable values; observers only translate known UI copy.
    const originals = new WeakMap();
    const skip = 'script,style,[translate="no"],.pix-chave,#sucesso-codigo,#logo-nome,.sp-nome';
    const attrs = ['placeholder','aria-label','title'];
    function translateSlot(node, slot, value, write) {
      const record = originals.get(node) || {};
      let previous = record[slot];
      if (!previous || value !== previous.output) previous = {source:value};
      const output = t(previous.source);
      record[slot] = { source:previous.source, output }; originals.set(node, record);
      if (value !== output) write(output);
    }
    function visit(element) {
      if (element.matches(skip)) return;
      for (const name of attrs) if (element.hasAttribute(name)) translateSlot(element,name,element.getAttribute(name),v=>element.setAttribute(name,v));
      if (element.tagName === 'TEXTAREA') return; // Translate its label, never its value/default text.
      for (const child of element.childNodes) {
        if (child.nodeType === 3 && child.nodeValue.trim()) translateSlot(child,'text',child.nodeValue,v=>{child.nodeValue=v;});
        else if (child.nodeType === 1) visit(child);
      }
    }
    const options = { childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:attrs };
    const observer = new MutationObserver(() => refresh());
    refresh = () => {
      observer.disconnect();
      visit(document.body);
      if (document.querySelector('.acomp')) translateSlot(document,'title',document.title,v=>{document.title=v;});
      themeButton.setAttribute('aria-label', language === 'en' ? `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme` : `Ativar tema ${theme === 'dark' ? 'claro' : 'escuro'}`);
      themeButton.setAttribute('aria-pressed',String(theme === 'dark'));
      controls.querySelector('.theme-symbol').textContent = theme === 'dark' ? '☾' : '☀';
      controls.querySelector('.theme-label').textContent = t(theme === 'dark' ? 'Escuro' : 'Claro');
      languageSelect.value = language; languageSelect.setAttribute('aria-label',t('Idioma'));
      observer.observe(document.body, options);
    };
    refresh();
  });
})();
