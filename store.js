const el = id => document.getElementById(id);
const money = value => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 2 });
const validPrice = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const searchKey = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR').trim();
const cartKey = 'leme.firebase.cart.v1';
const pendingOrderKey = 'leme.catalog.pending-order';
const maxOrderLines = window.DB.pedidos.limiteItens;
const categorySelect = el('catalogCategory');
const categoryChips = el('catalogChips');
const cartLink = el('checkoutLink');
const cartPanel = el('carrinho');
const cartDialog = el('cartDialog');
const cartShortcut = el('cartShortcut');
const mobileCart = window.matchMedia('(max-width: 1000px)');
const paymentSelect = el('checkoutPayment');
const deliverySelect = el('checkoutDelivery');
const regionSelect = el('checkoutRegion');
const cepInput = el('checkoutCep');
const cepButton = el('lookupCheckoutCep');
const addressFields = {
    logradouro: el('checkoutAddress'),
    numero: el('checkoutAddressNumber'),
    complemento: el('checkoutAddressExtra'),
    bairro: el('checkoutNeighborhood'),
    localidade: el('checkoutCity'),
    uf: el('checkoutState')
};
const cepAddressKeys = ['logradouro', 'bairro', 'localidade', 'uf'];
const pickupDate = el('checkoutPickupDate');
const pickupTime = el('checkoutPickupTime');
const receiving = window.DB.recebimento;
const orders = window.DB.pedidos;
const couponInput = el('checkoutCoupon');
const changeInput = el('checkoutChange');
const checkoutSteps = [
    { panel: el('checkoutCartStep'), title: 'Sacola' },
    { panel: el('checkoutReceivingStep'), title: 'Recebimento' },
    { panel: el('checkoutPaymentStep'), title: 'Pagamento e revisão' }
];
const deliveryLabels = { entrega: 'Entrega', retirada: 'Retirada na loja' };
const paymentLabels = {
    pix: 'Pix',
    credito: 'Cartão de crédito',
    debito: 'Cartão de débito',
    dinheiro: 'Dinheiro'
};
const customLink = el('customLink');
const contact = window.LEME_CONTACT;
let cart = readCart();
let cartQuantities = [];
let cards = [];
let catalog = new Map();
let productWhatsApp = '';
let categoriesById = new Map();
let catalogReady = false;
let stopCatalog = () => {};
let paymentMethods;
let pixDiscount = 0;
let couponCode = '';
let appliedCoupon;
let couponNotice = '';
let stopCoupon = () => {};
let deliveryMethods;
let deliverySettings;
let deliveryRegions;
let orderBusy = false;
let pendingOrder = readPendingOrder();
let receiptMessage = '';
let checkoutStep = 0;
let cartOpener;
let cepRequest;
let filledCep = '';
const autofilledAddress = new Map();
let suggestedRegion = '';

function readCart() {
    try {
        const saved = JSON.parse(localStorage.getItem(cartKey));
        return Array.isArray(saved) ? saved.filter(item => item &&
            typeof item.id === 'string' && typeof item.name === 'string' &&
            typeof item.variantId === 'string' && typeof item.variantName === 'string' &&
            Number.isFinite(item.price) && item.price >= 0 &&
            Number.isInteger(item.qty) && item.qty >= 1 && item.qty <= 99) : [];
    } catch {
        return [];
    }
}

function saveCart() {
    try {
        localStorage.setItem(cartKey, JSON.stringify(cart));
        return true;
    } catch {
        return false;
    }
}

function readPendingOrder() {
    try {
        const attempt = JSON.parse(sessionStorage.getItem(pendingOrderKey));
        if (/^[A-Z0-9]{12}$/.test(attempt?.codigo) && /^[a-f0-9]{32}$/.test(attempt?.tentativa) &&
            Array.isArray(attempt.items)) return attempt;
    } catch {
        // The current tab can still retry using the in-memory attempt.
    }
    return null;
}

function setPendingOrder(attempt) {
    pendingOrder = attempt;
    try {
        if (attempt) sessionStorage.setItem(pendingOrderKey, JSON.stringify(attempt));
        else sessionStorage.removeItem(pendingOrderKey);
    } catch {
        // The current tab can still retry using the in-memory attempt.
    }
}

function cartTotal() {
    return cart.reduce((sum, item) => sum + Math.round(item.price * 100) * item.qty, 0) / 100;
}

function cartPricing() {
    const subtotal = receiving.centavos(cartTotal());
    const couponDiscount = orders.descontoCupom(appliedCoupon, subtotal);
    const discountedSubtotal = subtotal - couponDiscount;
    const pixSubtotal = orders.totalNoPix(discountedSubtotal, pixDiscount);
    const shipping = shippingQuote(subtotal);
    return { subtotal, couponDiscount, discountedSubtotal, pixSubtotal, shipping };
}

function cashAmount() {
    const value = changeInput.value.trim();
    if (paymentSelect.value !== 'dinheiro' || !value) return null;
    if (!/^\d+(?:[,.]\d{1,2})?$/.test(value)) return NaN;
    const amount = Math.round(Number(value.replace(',', '.')) * 100);
    return Number.isSafeInteger(amount) && amount > 0 ? amount : NaN;
}

function renderCashChange(finalStep, total) {
    const show = finalStep && paymentSelect.value === 'dinheiro';
    el('checkoutChangeField').hidden = !show;
    changeInput.disabled = !show;
    const amount = show ? cashAmount() : null;
    let message = '';
    let invalid = false;
    if (amount !== null) {
        invalid = Number.isNaN(amount) || amount < total;
        if (Number.isNaN(amount)) message = 'Informe um valor em reais, com até duas casas decimais.';
        else if (invalid) message = 'Informe pelo menos ' + money(total / 100) + ' para o troco.';
        else message = amount === total ? 'Pagamento sem troco.' : 'Troco previsto: ' + money((amount - total) / 100);
    }
    const status = el('checkoutChangeStatus');
    if (status.textContent !== message) status.textContent = message;
    return invalid;
}

function applyCoupon() {
    if (couponCode || orderBusy || pendingOrder) return;
    const code = couponInput.value.trim().toUpperCase();
    if (!code) {
        el('couponStatus').textContent = 'Digite o código do cupom.';
        return;
    }
    couponCode = code;
    couponNotice = 'Consultando cupom…';
    invalidateCheckout();
    updateCartTotals();
    stopCoupon = window.DB.cupons.observar(coupons => {
        appliedCoupon = coupons.find(coupon => coupon.ativo !== false &&
            typeof coupon.codigo === 'string' && coupon.codigo.toUpperCase() === code);
        couponNotice = appliedCoupon ? '' : 'Cupom indisponível. Confira o código ou remova o cupom.';
        invalidateCheckout();
        updateCartTotals();
    }, () => {
        appliedCoupon = undefined;
        couponNotice = 'Não foi possível consultar o cupom. Remova-o e tente novamente.';
        updateCartTotals();
    });
}

function clearCoupon() {
    stopCoupon();
    stopCoupon = () => {};
    couponCode = '';
    appliedCoupon = undefined;
    couponNotice = '';
    couponInput.value = '';
}

function variantText(item) {
    return item.variantName ? ['Variação: ' + item.variantName] : [];
}

function availableStock(product, variantId) {
    if (!product) return 0;
    const stock = product.variants.length
        ? product.variants.find(variant => variant.id === variantId)?.stock ?? 0
        : variantId ? 0 : product.stock;
    return Math.min(stock, 99);
}

function cartValidation() {
    if (!cart.length) return '';
    const minimum = receiving.centavos(deliverySettings?.pedidoMinimo);
    if (minimum > receiving.centavos(cartTotal())) {
        return 'Pedido mínimo de ' + money(minimum / 100) + ' em produtos.';
    }
    if (cart.length > maxOrderLines) return 'A sacola pode ter até ' + maxOrderLines + ' itens diferentes por pedido.';
    if (!catalogReady) return 'Consulte o catálogo antes de preparar o pedido.';
    for (const item of cart) {
        const product = catalog.get(item.id);
        const stock = availableStock(product, item.variantId);
        if (!stock) return item.name + ' está indisponível. Remova o item da sacola para continuar.';
        if (product.price !== item.price) return 'O preço de ' + item.name + ' mudou. Remova o item e adicione-o novamente.';
        if (item.qty > stock) return 'Ajuste a quantidade de ' + item.name + ' ao estoque disponível (' + stock + ').';
    }
    return '';
}

function openCart(trigger) {
    if (mobileCart.matches && typeof cartDialog.showModal === 'function') {
        if (cartDialog.open) return;
        cartOpener = trigger;
        cartDialog.append(cartPanel);
        cartDialog.showModal();
        cartDialog.scrollTop = 0;
    } else {
        cartPanel.scrollTop = 0;
        cartPanel.scrollIntoView({ block: 'nearest' });
    }
    el('cartTitle').focus({ preventScroll: true });
}

function openCartFromLink(event) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openCart(event.currentTarget);
}

function renderCart() {
    invalidateCheckout();
    const list = el('cart');
    list.replaceChildren();
    cartQuantities = [];
    for (const [index, item] of cart.entries()) {
        const line = document.createElement('div');
        line.className = 'cart-line';

        const info = document.createElement('div');
        const name = document.createElement('strong');
        name.textContent = item.name;
        const total = document.createElement('small');
        total.textContent = [...variantText(item), money(item.price * item.qty)].join(' · ');
        const label = document.createElement('label');
        label.textContent = 'Quantidade';
        const limit = catalogReady ? availableStock(catalog.get(item.id), item.variantId) : 99;
        const quantity = createQuantity(item.qty, limit);
        cartQuantities.push(quantity);
        quantity.disabled = !limit;
        quantity.setAttribute('aria-label', ['Quantidade de ' + item.name, ...variantText(item)].join(', '));
        label.append(quantity);
        info.append(name, total, label);

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remover';
        remove.setAttribute('aria-label', 'Remover ' + item.name);
        quantity.addEventListener('input', () => {
            invalidateCheckout();
            if (quantity.validity.valid) {
                item.qty = quantity.valueAsNumber;
                const saved = saveCart();
                total.textContent = [...variantText(item), money(item.price * item.qty)].join(' · ');
                el('cartStatus').textContent = saved ? '' : 'Quantidade atualizada nesta página.';
            }
            updateCartTotals();
        });
        quantity.addEventListener('change', () => quantity.reportValidity());
        remove.addEventListener('click', () => {
            cart.splice(index, 1);
            saveCart();
            renderCart();
            const buttons = list.querySelectorAll('button');
            (buttons[Math.min(index, buttons.length - 1)] ?? el('carrinho')).focus();
            el('cartStatus').textContent = item.name + ' removido da sacola.';
        });
        line.append(info, remove);
        list.append(line);
    }
    updateCartTotals();
}

function updateCartAvailability() {
    for (const [index, item] of cart.entries()) {
        const limit = availableStock(catalog.get(item.id), item.variantId);
        const quantity = cartQuantities[index];
        quantity.disabled = !limit;
        quantity.max = String(Math.max(1, limit));
    }
    if (cartValidation()) invalidateCheckout();
    updateCartTotals();
}

function updateCartTotals() {
    const count = cart.reduce((sum, item) => sum + item.qty, 0);
    if (!count) checkoutStep = 0;
    el('cartCount').textContent = count;
    el('cartBadge').textContent = count + (count === 1 ? ' item' : ' itens');
    const { subtotal, couponDiscount, discountedSubtotal, pixSubtotal, shipping } = cartPricing();
    const freight = (shipping?.valor ?? 0) / 100;
    const couponMinimum = receiving.centavos(appliedCoupon?.minimo);
    const couponStatus = couponDiscount
        ? 'Cupom ' + appliedCoupon.codigo + ' aplicado: − ' + money(couponDiscount / 100)
        : appliedCoupon && subtotal < couponMinimum
            ? 'Este cupom exige ' + money(couponMinimum / 100) + ' em produtos.'
            : couponNotice || (appliedCoupon ? 'Este cupom não gera desconto nesta sacola.' : '');
    if (el('couponStatus').textContent !== couponStatus) el('couponStatus').textContent = couponStatus;
    couponInput.disabled = Boolean(couponCode);
    el('applyCoupon').hidden = Boolean(couponCode);
    el('removeCoupon').hidden = !couponCode;
    el('cartCouponDiscount').hidden = !couponDiscount;
    el('cartCouponDiscount').textContent = couponDiscount ? 'Desconto do cupom: − ' + money(couponDiscount / 100) : '';
    const finalStep = checkoutStep === checkoutSteps.length - 1;
    const payingPix = finalStep && paymentSelect.value === 'pix';
    const pixSavings = payingPix ? discountedSubtotal - pixSubtotal : 0;
    el('cartPixDiscount').hidden = !pixSavings;
    el('cartPixDiscount').textContent = pixSavings ? 'Desconto no Pix: − ' + money(pixSavings / 100) : '';
    const totalLabel = shipping ? 'Total estimado: ' : 'Subtotal: ';
    const total = totalLabel + money((payingPix ? pixSubtotal : discountedSubtotal) / 100 + freight);
    if (el('total').textContent !== total) el('total').textContent = total;
    const invalidChange = renderCashChange(finalStep, discountedSubtotal + (shipping?.valor ?? 0));
    const showFreight = count > 0 && deliverySelect.value === 'entrega';
    const minimumForFreeShipping = receiving.centavos(deliverySettings?.freteGratisAcima);
    const remaining = Math.max(0, minimumForFreeShipping - subtotal);
    const freightStatus = el('cartShipping');
    freightStatus.hidden = !showFreight;
    const freightLabel = shipping
        ? (freight ? 'Frete: ' + money(freight) : 'Frete grátis') + (shipping.prazo ? ' · ' + shipping.prazo : '')
        : deliveryRegions ? 'Selecione a região para calcular o frete.' : 'Frete temporariamente indisponível.';
    freightStatus.textContent = showFreight ? freightLabel +
        (remaining && (!shipping || freight) ? ' Faltam ' + money(remaining / 100) + ' em produtos para frete grátis.' : '') : '';
    const showPixTotal = count > 0 && pixDiscount > 0 && !payingPix;
    el('pixTotal').hidden = !showPixTotal;
    const pixLabel = shipping ? 'No Pix' : 'Subtotal no Pix';
    el('pixTotal').textContent = showPixTotal
        ? pixLabel + ' (' + percent.format(pixDiscount / 100) + ' OFF nos produtos): ' +
            money(pixSubtotal / 100 + freight) : '';
    const couponBlocked = Boolean(couponCode) && !couponDiscount;
    const validation = cartValidation() || (checkoutStep > 0 && couponBlocked
        ? 'O cupom ficou indisponível. Volte à sacola para revisá-lo.' : '');
    const status = el('cartValidation');
    if (status.textContent !== validation) status.textContent = validation;
    el('checkoutForm').hidden = !count;
    el('cartEmpty').hidden = Boolean(count);
    const locked = orderBusy || Boolean(pendingOrder);
    el('checkoutFields').disabled = locked;
    el('checkoutRetry').hidden = !pendingOrder;
    el('checkoutRetry').disabled = orderBusy;
    checkoutSteps.forEach(({ panel }, index) => { panel.hidden = index !== checkoutStep; });
    const title = 'Etapa ' + (checkoutStep + 1) + ' de ' + checkoutSteps.length + ' · ' + checkoutSteps[checkoutStep].title;
    if (el('checkoutStepTitle').textContent !== title) el('checkoutStepTitle').textContent = title;
    el('checkoutBack').hidden = checkoutStep === 0;
    el('checkoutBack').disabled = locked;
    el('checkout').textContent = finalStep ? 'Registrar pedido' : 'Avançar';
    el('checkout').disabled = locked || !count || !!validation || couponBlocked || invalidChange ||
        (finalStep && !paymentMethods?.includes(paymentSelect.value)) ||
        el('cart').querySelector('input:invalid') !== null;
    if (finalStep) renderCheckoutReview(shipping);
}

function invalidateCheckout() {
    if (!orderBusy && !pendingOrder) el('checkoutStatus').textContent = '';
}

function shippingQuote(subtotal) {
    const method = deliverySelect.value;
    if (!deliveryMethods?.includes(method) || (method === 'entrega' && !deliveryRegions)) return null;
    return receiving.cotar(deliverySettings, deliveryRegions || {}, method, regionSelect.value, subtotal);
}

function readCep() {
    const value = cepInput.value.trim();
    return /^\d{5}-?\d{3}$/.test(value) ? value.replace('-', '') : '';
}

function formatAddress() {
    const value = key => addressFields[key].value.trim();
    const cep = readCep();
    return [
        [value('logradouro'), value('numero')].filter(Boolean).join(', '),
        value('complemento'),
        value('bairro'),
        [value('localidade'), value('uf').toUpperCase()].filter(Boolean).join('/'),
        cep && 'CEP ' + cep.slice(0, 5) + '-' + cep.slice(5)
    ].filter(Boolean).join(' · ');
}

function suggestDeliveryRegion() {
    const status = el('checkoutRegionStatus');
    if (deliverySelect.value !== 'entrega' || (regionSelect.value && regionSelect.value !== suggestedRegion)) {
        status.textContent = '';
        return;
    }
    const neighborhood = searchKey(addressFields.bairro.value);
    const matches = Object.entries(deliveryRegions ?? {}).filter(([, region]) =>
        neighborhood && searchKey(region.nome) === neighborhood);
    suggestedRegion = matches.length === 1 ? matches[0][0] : '';
    regionSelect.value = suggestedRegion;
    status.textContent = suggestedRegion ? 'Região sugerida pelo bairro. Confira antes de avançar.' : '';
}

function cancelCepLookup() {
    cepRequest?.controller.abort();
    cepRequest = undefined;
    cepButton.disabled = false;
}

function updateCepInput() {
    const cep = readCep();
    if (cepRequest?.cep === cep || (filledCep && cep === filledCep && !cepRequest)) return;
    cancelCepLookup();
    el('checkoutCepStatus').textContent = '';
    if (filledCep && filledCep !== cep) {
        for (const [key, value] of autofilledAddress) {
            if (addressFields[key].value === value) addressFields[key].value = '';
        }
        autofilledAddress.clear();
        filledCep = '';
    }
    suggestDeliveryRegion();
    updateCartTotals();
}

async function lookupCheckoutCep() {
    if (deliverySelect.value !== 'entrega' || orderBusy || pendingOrder || cepRequest) return;
    const status = el('checkoutCepStatus');
    const cep = readCep();
    if (!cep) {
        status.textContent = 'Informe um CEP de 8 dígitos.';
        return;
    }
    cepInput.value = cep.slice(0, 5) + '-' + cep.slice(5);
    const request = { cep, controller: new AbortController() };
    cepRequest = request;
    cepButton.disabled = true;
    status.textContent = 'Buscando endereço…';
    const timeout = setTimeout(() => request.controller.abort(), 6000);
    try {
        const response = await fetch('https://viacep.com.br/ws/' + cep + '/json/', {
            signal: request.controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer'
        });
        if (!response.ok) throw new Error('CEP indisponível');
        const data = await response.json();
        if (cepRequest !== request || readCep() !== cep) return;
        if (data.erro) {
            status.textContent = 'CEP não encontrado. Confira o número ou preencha o endereço manualmente.';
            return;
        }
        filledCep = cep;
        for (const key of cepAddressKeys) {
            const value = typeof data[key] === 'string' ? data[key].trim() : '';
            const field = addressFields[key];
            if (value && !field.value.trim()) {
                field.value = value;
                autofilledAddress.set(key, value);
            }
        }
        status.textContent = 'Confira o endereço e complete os campos.';
        invalidateCheckout();
        suggestDeliveryRegion();
        updateCartTotals();
    } catch {
        if (cepRequest === request) status.textContent = 'Busca de CEP indisponível. Preencha o endereço manualmente.';
    } finally {
        clearTimeout(timeout);
        if (cepRequest === request) {
            cepRequest = undefined;
            cepButton.disabled = false;
        }
    }
}

function pickupLabel(slot) {
    const [date, time] = slot.split(' ');
    return date.split('-').reverse().join('/') + ' às ' + time + ' (horário de Fortaleza)';
}

function renderCheckoutReview(shipping) {
    el('checkoutReviewItems').replaceChildren(...cart.map(item => {
        const line = document.createElement('li');
        line.textContent = [item.qty + '× ' + item.name, ...variantText(item), money(item.price * item.qty)].join(' · ');
        return line;
    }));
    const delivery = deliverySelect.value;
    const details = delivery === 'entrega'
        ? [formatAddress(), shipping?.regiao && 'Região: ' + shipping.regiao]
        : delivery === 'retirada' && pickupDate.value && pickupTime.value
            ? [pickupLabel(pickupDate.value + ' ' + pickupTime.value)] : [];
    el('checkoutReviewDelivery').textContent = [deliveryLabels[delivery], ...details].filter(Boolean).join(' · ');
    el('editCheckoutAddress').hidden = delivery !== 'entrega';
}

function updatePickupTimes() {
    const old = pickupTime.value;
    const times = deliverySettings && deliverySelect.value === 'retirada'
        ? receiving.horariosRetirada(deliverySettings, pickupDate.value) : [];
    const prompt = times.length ? 'Selecione o horário' : pickupDate.value ? 'Nenhum horário para esta data' : 'Escolha a data primeiro';
    pickupTime.replaceChildren(new Option(prompt, ''),
        ...times.map(time => new Option(time, time)));
    pickupTime.value = times.includes(old) ? old : '';
    pickupTime.disabled = !times.length;
}

function updateReceivingFields() {
    const showAddress = deliverySelect.value === 'entrega';
    const address = el('checkoutAddressField');
    address.hidden = !showAddress;
    address.disabled = !showAddress;
    if (!showAddress && cepRequest) {
        cancelCepLookup();
        el('checkoutCepStatus').textContent = '';
    }
    const showRegion = showAddress && Object.keys(deliveryRegions ?? {}).length > 0;
    el('checkoutRegionField').hidden = !showRegion;
    regionSelect.disabled = !showRegion;
    regionSelect.required = showRegion;
    suggestDeliveryRegion();
    const deliveryNotice = el('checkoutDeliveryNotice');
    deliveryNotice.textContent = deliverySettings?.entregaAviso || '';
    deliveryNotice.hidden = !showAddress || !deliveryNotice.textContent;

    const pickup = deliverySelect.value === 'retirada' && Boolean(deliverySettings);
    el('checkoutPickupFields').hidden = !pickup;
    pickupDate.disabled = !pickup;
    pickupDate.required = pickup;
    pickupTime.required = pickup;
    if (pickup) Object.assign(pickupDate, receiving.limitesRetirada(deliverySettings));
    const notice = el('checkoutPickupNotice');
    notice.textContent = [deliverySettings?.retiradaEndereco || deliverySettings?.endereco, deliverySettings?.retiradaInstrucoes]
        .filter(Boolean).join('\n');
    notice.hidden = !pickup || !notice.textContent;
    updatePickupTimes();
}

function renderDeliveryMethods(settings) {
    deliverySettings = settings;
    const enabled = Object.keys(deliveryLabels).filter(key => settings?.[key + 'Ativa'] === true);
    if (deliveryMethods?.join(',') !== enabled.join(',')) {
        const selected = deliverySelect.value;
        deliverySelect.replaceChildren(new Option(enabled.length ? 'Selecione uma opção' : 'Nenhuma opção disponível', ''),
            ...enabled.map(key => new Option(deliveryLabels[key], key)));
        deliverySelect.value = enabled.includes(selected) ? selected : enabled.length === 1 ? enabled[0] : '';
    }
    deliveryMethods = enabled;
    deliverySelect.disabled = !enabled.length;
    updateReceivingFields();
}

function renderDeliveryRegions(regions) {
    deliveryRegions = regions;
    const active = Object.entries(regions || {}).sort(([, a], [, b]) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const old = regionSelect.value;
    regionSelect.replaceChildren(new Option('Selecione sua região', ''), ...active.map(([id, zone]) => new Option(zone.nome, id)));
    regionSelect.value = Object.hasOwn(regions || {}, old) ? old : '';
    updateReceivingFields();
    updateCartTotals();
}

function renderTopNotices(settings, discountLabel) {
    const main = el('topNoticeText');
    if (settings) main.textContent = String(settings.avisoTopo ?? '').trim();
    main.hidden = !main.textContent;

    const pixText = String(settings?.avisoPixTopo ?? '').trim().replaceAll('{desconto}', discountLabel);
    const showPix = pixDiscount > 0 && Boolean(pixText);
    el('pixPromoLabel').textContent = pixText;
    el('pixPromo').hidden = !showPix;
    el('topNoticeSeparator').hidden = main.hidden || !showPix;
    el('topNotices').hidden = main.hidden && !showPix;
}

function renderPaymentMethods(settings) {
    const enabled = Object.keys(paymentLabels).filter(key => settings?.pagamentos?.[key] === true);
    const selected = paymentSelect.value;
    if (paymentMethods?.join(',') !== enabled.join(',')) {
        const prompt = enabled.length ? 'Selecione uma opção' : 'Nenhuma forma de pagamento disponível';
        paymentSelect.replaceChildren(new Option(prompt, ''),
            ...enabled.map(key => new Option(paymentLabels[key], key)));
        paymentSelect.value = enabled.includes(selected) ? selected : enabled.length === 1 ? enabled[0] : '';
    }
    paymentMethods = enabled;
    paymentSelect.disabled = !enabled.length;
    const previousDiscount = pixDiscount;
    pixDiscount = enabled.includes('pix') ? settings.pixDesconto : 0;
    if (selected !== paymentSelect.value || (selected === 'pix' && previousDiscount !== pixDiscount)) invalidateCheckout();
    el('faqPix').hidden = !pixDiscount;
    const discountLabel = percent.format(pixDiscount / 100);
    el('faqPix').textContent = 'Há ' + discountLabel + ' de desconto para pagamento via Pix, conforme confirmação no atendimento.';
    renderTopNotices(settings, discountLabel);
    const notice = String(settings?.pagamentoAviso ?? '').trim();
    el('paymentNotice').textContent = notice;
    el('paymentNotice').hidden = !notice || !enabled.length;
    updateCartTotals();
}

function createQuantity(value = 1, max = 99) {
    const input = document.createElement('input');
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = '1';
    input.max = String(Math.max(1, max));
    input.step = '1';
    input.required = true;
    input.value = value;
    return input;
}

function catalogImageUrl(value) {
    if (!value) return '';
    try {
        const url = new URL(value, new URL('nova-loja/', document.baseURI));
        if (['http:', 'https:', 'file:'].includes(url.protocol) || url.href.startsWith('data:image/')) return url.href;
    } catch {
        return '';
    }
    return '';
}

function labeledField(parent, label, field) {
    const wrapper = document.createElement('label');
    wrapper.append(label, field);
    parent.append(wrapper);
}

function variantField(parent, variants) {
    if (!variants.length) return null;
    const select = document.createElement('select');
    select.required = true;
    select.add(new Option('Selecione', ''));
    for (const variant of variants) {
        const option = new Option(variant.name + (variant.stock ? '' : ' (esgotada)'), variant.id);
        option.disabled = !variant.stock;
        select.add(option);
    }
    labeledField(parent, 'Variação (obrigatória)', select);
    return select;
}

function productCard(product) {
    const { name, price, oldPrice } = product;
    const card = document.createElement('article');
    card.className = 'product';

    const placeholder = document.createElement('div');
    placeholder.className = 'placeholder';
    placeholder.textContent = 'Foto indisponível';
    if (product.imageUrl) {
        const img = document.createElement('img');
        img.className = 'catalog-image';
        img.alt = name;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.addEventListener('error', () => img.replaceWith(placeholder), { once: true });
        img.src = product.imageUrl;
        card.append(img);
    } else {
        card.append(placeholder);
    }

    const title = document.createElement('h3');
    title.textContent = name;
    card.append(title);
    if (product.description) {
        const description = document.createElement('p');
        description.className = 'muted';
        description.textContent = product.description;
        card.append(description);
    }

    if (price === null) {
        const link = document.createElement('a');
        link.href = '#personalizar';
        link.textContent = 'Solicitar orçamento';
        link.addEventListener('click', () => selectRequest(product.category, name));
        card.append(link);
        return card;
    }

    const priceLabel = document.createElement('p');
    priceLabel.className = 'price';
    if (oldPrice !== null && oldPrice > price) {
        const previous = document.createElement('s');
        previous.className = 'price-previous';
        previous.textContent = 'De ' + money(oldPrice);
        priceLabel.append(previous, ' por ' + money(price));
    } else {
        priceLabel.textContent = money(price);
    }
    const hasStock = product.variants.length ? product.variants.some(variant => variant.stock > 0) : product.stock > 0;
    if (!hasStock) {
        const soldOut = document.createElement('p');
        soldOut.className = 'muted';
        soldOut.textContent = 'Esgotado';
        card.append(priceLabel, soldOut);
        return card;
    }

    const form = document.createElement('form');
    const fields = document.createElement('div');
    fields.className = 'variant-fields';
    const variant = variantField(fields, product.variants);
    const quantity = createQuantity(1, availableStock(product, ''));
    quantity.disabled = !!variant;
    variant?.addEventListener('change', () => {
        const stock = availableStock(product, variant.value);
        quantity.disabled = !stock;
        quantity.max = String(Math.max(1, stock));
        if (quantity.valueAsNumber > stock && stock) quantity.value = stock;
    });
    labeledField(fields, 'Quantidade', quantity);
    const button = document.createElement('button');
    button.textContent = 'Adicionar à sacola';
    const feedback = document.createElement('div');
    feedback.className = 'product-feedback';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    const link = document.createElement('a');
    link.href = '#carrinho';
    link.textContent = 'Ver sacola';
    link.hidden = true;
    link.addEventListener('click', openCartFromLink);
    feedback.append(status, link);
    form.append(fields, priceLabel, button, feedback);
    form.addEventListener('submit', event => {
        event.preventDefault();
        const variantId = variant?.value ?? '';
        const variantName = product.variants.find(option => option.id === variantId)?.name ?? '';
        const item = { id: product.id, name, price, variantId, variantName, qty: quantity.valueAsNumber };
        const existing = cart.find(entry => entry.id === item.id && entry.variantId === variantId);
        if (existing && existing.price !== price) {
            status.textContent = 'Remova o item com o preço anterior da sacola e adicione-o novamente.';
            return;
        }
        if (!existing && cart.length >= maxOrderLines) {
            status.textContent = 'A sacola pode ter até ' + maxOrderLines + ' itens diferentes por pedido.';
            return;
        }
        const stock = availableStock(product, variantId);
        if (!Number.isInteger(item.qty) || item.qty < 1 || (existing?.qty ?? 0) + item.qty > stock) {
            status.textContent = 'Quantidade acima do estoque disponível (' + stock + ').';
            return;
        }
        if (existing) existing.qty += item.qty;
        else cart.push(item);
        status.textContent = saveCart() ? 'Adicionado à sacola.' : 'Adicionado à sacola nesta página.';
        link.hidden = false;
        renderCart();
        openCart(button);
    });
    card.append(form);
    return card;
}

function renderCategories(records) {
    const selected = categorySelect.value;
    const categories = records.map(record => ({
        id: record.id,
        name: String(record.nome ?? '').trim(),
        parentId: record.pai ?? ''
    })).filter(category => category.id && category.name)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const lookup = new Map(categories.map(category => [category.id, category]));
    const roots = [];
    const children = new Map();
    categoriesById = new Map();
    for (const category of categories) {
        const parent = lookup.get(category.parentId);
        const parentId = parent && !lookup.has(parent.parentId) ? parent.id : '';
        categoriesById.set(category.id, { ...category, parentId });
        if (parentId) {
            if (!children.has(parentId)) children.set(parentId, []);
            children.get(parentId).push(category);
        } else {
            roots.push(category);
        }
    }

    categorySelect.replaceChildren(new Option('Todas as categorias', ''));
    for (const category of roots) {
        categorySelect.add(new Option(category.name, category.id));
        for (const child of children.get(category.id) ?? []) {
            categorySelect.add(new Option(category.name + ' › ' + child.name, child.id));
        }
    }
    categorySelect.value = categoriesById.has(selected) ? selected : '';
    categorySelect.disabled = !categories.length;
    categoryChips.replaceChildren(...Array.from(categorySelect.options, option => {
        const link = document.createElement('a');
        link.href = '#produtos';
        link.dataset.category = option.value;
        link.textContent = option.value ? option.text : 'Todos';
        link.addEventListener('click', () => selectCategory(option.value));
        return link;
    }));
    categoryChips.hidden = !categories.length;
}

function filterCatalog() {
    const query = searchKey(el('catalogSearch').value);
    const category = categorySelect.value;
    for (const link of categoryChips.children) {
        const active = link.dataset.category === category;
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
    }
    el('clearFilters').hidden = !query && !category;
    if (!catalogReady) return;

    let count = 0;
    for (const { card, name, categoryId } of cards) {
        const matchesCategory = !category || categoryId === category ||
            categoriesById.get(categoryId)?.parentId === category;
        card.hidden = !matchesCategory || !name.includes(query);
        if (!card.hidden) count++;
    }
    el('catalogResult').textContent = count
        ? count + (count === 1 ? ' produto encontrado' : ' produtos encontrados')
        : query || category ? 'Nenhum produto encontrado para esses filtros.' : 'Em breve: catálogo LEME.';
}

function selectCategory(categoryId) {
    categorySelect.value = categoriesById.has(categoryId) ? categoryId : '';
    el('catalogSearch').value = '';
    filterCatalog();
}

function updateProductWhatsAppLink(link, product) {
    link.hidden = !productWhatsApp;
    if (productWhatsApp) {
        link.href = contact.linkFor(productWhatsApp, 'Olá! Gostaria de informações sobre o produto ' + product.name + '.');
    } else {
        link.removeAttribute('href');
    }
}

function renderProductWhatsApp(settings, whatsapp) {
    const number = settings?.mostrarZapProdutos === true ? whatsapp || '' : '';
    if (number === productWhatsApp) return;
    productWhatsApp = number;
    for (const { id, whatsappLink } of cards) {
        updateProductWhatsAppLink(whatsappLink, catalog.get(id));
    }
}

function renderProducts(records) {
    const grid = el('products');
    const stock = value => Math.max(0, Math.floor(Number(value)) || 0);
    const products = records.filter(product => product.ativo !== false).map(product => ({
        id: product.id,
        name: String(product.nome || 'Produto'),
        description: String(product.descricao ?? ''),
        categoryId: product.categoria ?? '',
        category: categoriesById.get(product.categoria)?.name ?? '',
        price: validPrice(product.preco),
        oldPrice: validPrice(product.precoAntigo),
        stock: stock(product.estoque),
        imageUrl: catalogImageUrl(product.imagem),
        variants: Array.isArray(product.variantes) ? product.variantes.filter(option => option?.id && option.nome)
            .map(option => ({ id: String(option.id), name: String(option.nome), stock: stock(option.estoque) })) : []
    }));
    catalog = new Map(products.map(product => [product.id, product]));
    const previous = new Map(cards.map(entry => [entry.id, entry]));
    cards = products.map(product => {
        const { imageUrl, ...details } = product;
        const content = JSON.stringify(details);
        const entry = previous.get(product.id);
        if (entry?.content === content && entry.imageUrl === imageUrl) return entry;
        const card = productCard(product);
        const whatsappLink = document.createElement('a');
        whatsappLink.className = 'text-link product-whatsapp';
        whatsappLink.textContent = 'Consultar no WhatsApp';
        whatsappLink.setAttribute('aria-label', 'Consultar ' + product.name + ' no WhatsApp');
        whatsappLink.target = '_blank';
        whatsappLink.rel = 'noopener noreferrer';
        updateProductWhatsAppLink(whatsappLink, product);
        card.append(whatsappLink);
        return {
            id: product.id,
            content,
            imageUrl,
            card,
            whatsappLink,
            name: searchKey([product.name, product.category].join(' ')),
            categoryId: product.categoryId
        };
    });
    const currentCards = new Set(cards.map(entry => entry.card));
    for (const { card } of previous.values()) {
        if (!currentCards.has(card)) grid.removeChild(card);
    }
    cards.forEach(({ card }, index) => {
        const current = grid.children[index];
        if (current !== card) grid.insertBefore(card, current ?? null);
    });
}

function watchCatalog() {
    stopCatalog();
    const grid = el('products');
    const retry = el('retryCatalog');
    const unsubscribe = [];
    let records;
    let categoriesReady = false;
    stopCatalog = () => unsubscribe.splice(0).forEach(stop => stop());

    retry.hidden = true;
    grid.setAttribute('aria-busy', 'true');
    el('catalogResult').textContent = 'Carregando produtos…';
    const refresh = () => {
        if (!records || !categoriesReady) return;
        renderProducts(records);
        catalogReady = true;
        filterCatalog();
        updateCartAvailability();
        grid.setAttribute('aria-busy', 'false');
    };
    const fail = () => {
        stopCatalog();
        catalogReady = false;
        invalidateCheckout();
        updateCartTotals();
        el('catalogResult').textContent = 'Não foi possível atualizar o catálogo agora.';
        retry.hidden = false;
        grid.setAttribute('aria-busy', 'false');
    };
    try {
        unsubscribe.push(window.DB.produtos.observar(products => {
            records = products;
            refresh();
        }, fail));
        unsubscribe.push(window.DB.categorias.observar(categories => {
            renderCategories(categories);
            categoriesReady = true;
            refresh();
        }, fail));
    } catch {
        fail();
    }
}

function socialProfile(value, domain, aliases = []) {
    const profile = value.replace(/^@/, '');
    if (/^[a-z0-9._-]+$/i.test(profile)) {
        return 'https://www.' + domain + '/' + encodeURIComponent(profile);
    }
    try {
        const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
        const hosts = [domain, ...aliases];
        if (url.username || url.password ||
            !hosts.some(host => url.hostname === host || url.hostname.endsWith('.' + host))) return '';
        url.protocol = 'https:';
        return url.href;
    } catch {
        return '';
    }
}

function renderStoreInfo(settings, whatsapp) {
    const text = key => String(settings[key] ?? '').trim();
    const contactText = text('textoContato');
    const address = text('endereco');
    const hours = text('horario');
    const phone = text('telefone');
    const digits = phone.replace(/\D/g, '');
    const email = text('email');
    const links = [
        ['WhatsApp', whatsapp && 'https://wa.me/' + whatsapp],
        [phone, /^\d{8,15}$/.test(digits) && 'tel:' + (phone.startsWith('+') ? '+' : '') + digits],
        [email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && 'mailto:' + encodeURIComponent(email).replace('%40', '@')],
        ['Instagram', socialProfile(text('instagram'), 'instagram.com')],
        ['Facebook', socialProfile(text('facebook'), 'facebook.com', ['fb.com', 'fb.me'])]
    ].filter(([, href]) => href);
    const showContact = settings.mostrarContato !== false && Boolean(contactText || links.length);
    const showLocation = settings.mostrarLocalizacao !== false && Boolean(address || hours);
    const showMap = showLocation && Boolean(address) && settings.mostrarMapa !== false;

    el('storeInfo').hidden = !showContact && !showLocation;
    el('storeInfoLink').hidden = el('storeInfo').hidden;
    el('storeInfoLink').textContent = showContact && showLocation ? 'Contato e localização' :
        showContact ? 'Contato' : 'Localização';
    el('storeContact').hidden = !showContact;
    el('storeContactTitle').textContent = text('tituloContato') || 'Contato';
    el('storeContactText').textContent = contactText;
    el('storeContactText').hidden = !contactText;
    el('storeContactLinks').hidden = !links.length;
    el('storeContactLinks').replaceChildren(...links.map(([label, href]) => {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.textContent = label;
        link.href = href;
        if (href.startsWith('https://')) {
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
        }
        item.append(link);
        return item;
    }));

    el('storeLocation').hidden = !showLocation;
    el('storeLocationTitle').textContent = text('tituloLocalizacao') || 'Localização';
    el('storeAddress').textContent = address;
    el('storeAddress').hidden = !address;
    el('storeHours').textContent = hours;
    el('storeHoursBlock').hidden = !hours;
    const map = el('storeMap');
    const mapLink = el('storeMapLink');
    map.hidden = mapLink.hidden = !showMap;
    if (showMap) {
        const query = encodeURIComponent(address);
        const embed = 'https://www.google.com/maps?q=' + query + '&output=embed';
        if (map.src !== embed) map.src = embed;
        mapLink.href = 'https://www.google.com/maps/search/?api=1&query=' + query;
    } else {
        map.removeAttribute('src');
        mapLink.removeAttribute('href');
    }
}

function newOrderAttempt() {
    const random = crypto.getRandomValues(new Uint8Array(28));
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const codigo = Array.from(random.subarray(0, 12), value => alphabet[value & 31]).join('');
    const tentativa = Array.from(random.subarray(12), value => value.toString(16).padStart(2, '0')).join('');
    const items = cart.map(({ id, variantId, price, qty }) => ({ id, variantId, price, qty }));
    return { codigo, tentativa, items };
}

function buildOrder(attempt, customer, address) {
    const { subtotal, couponDiscount, discountedSubtotal, pixSubtotal, shipping: envio } = cartPricing();
    const payment = paymentSelect.value;
    const produtos = payment === 'pix' ? pixSubtotal : discountedSubtotal;
    const tipo = deliverySelect.value;
    const frete = (envio?.valor ?? 0) / 100;
    const total = produtos + (envio?.valor ?? 0);
    const amount = cashAmount();
    return {
        codigo: attempt.codigo,
        tentativa: attempt.tentativa,
        tipo,
        cliente: customer,
        endereco: tipo === 'entrega' ? address : '',
        regiaoId: tipo === 'entrega' ? regionSelect.value : '',
        regiao: envio?.regiao || '',
        retirada: tipo === 'retirada' ? pickupDate.value + ' ' + pickupTime.value : '',
        pagamento: paymentLabels[payment],
        itens: cart.map(item => {
            const product = catalog.get(item.id);
            const variant = product.variants.find(option => option.id === item.variantId);
            return {
                id: item.id, vid: item.variantId, nome: product.name, variante: variant?.name ?? '',
                qtd: item.qty, preco: product.price
            };
        }),
        desconto: (subtotal - produtos) / 100,
        descontoPix: (discountedSubtotal - produtos) / 100,
        ...(couponDiscount ? { cupomId: appliedCoupon.id, cupom: appliedCoupon.codigo, descontoCupom: couponDiscount / 100 } : {}),
        ...(amount > total ? { troco: amount / 100 } : {}),
        frete,
        total: total / 100
    };
}

function orderMessage(order) {
    const items = order.itens.map(item => '- ' + item.nome + (item.variante ? ' (' + item.variante + ')' : '') +
        ' | Quantidade: ' + item.qtd + ' | ' + money(item.preco));
    const totalLabel = order.descontoPix && !order.descontoCupom
        ? 'Total estimado no Pix (' + percent.format(pixDiscount / 100) + ' OFF nos produtos)' : 'Total estimado';
    return [
        'Olá, LEME! Gostaria de confirmar o pedido #' + order.codigo + '.',
        ...items,
        'Recebimento: ' + deliveryLabels[order.tipo],
        ...(order.regiao ? ['Região: ' + order.regiao] : []),
        ...(order.retirada ? ['Retirada: ' + pickupLabel(order.retirada)] : []),
        ...(order.tipo === 'entrega' ? ['Frete: ' + (order.frete ? money(order.frete) : 'Grátis')] : []),
        'Pagamento: ' + order.pagamento,
        ...(order.troco ? ['Troco para ' + money(order.troco)] : []),
        ...(order.descontoCupom ? ['Cupom ' + order.cupom + ': − ' + money(order.descontoCupom)] : []),
        ...(order.descontoCupom && order.descontoPix ? ['Desconto no Pix: − ' + money(order.descontoPix)] : []),
        totalLabel + ': ' + money(order.total)
    ].join('\n');
}

function prepareOrderWhatsApp() {
    return contact.prepareLink(el('checkoutWhatsButton'), cartLink, el('checkoutWhatsStatus'), receiptMessage);
}

function showOrderReceipt(attempt, message) {
    for (const sent of attempt.items) {
        const index = cart.findIndex(item => item.id === sent.id && item.variantId === sent.variantId && item.price === sent.price);
        if (index < 0) continue;
        if (cart[index].qty > sent.qty) cart[index].qty -= sent.qty;
        else cart.splice(index, 1);
    }
    saveCart();
    try { localStorage.setItem('lo_ultimo_pedido', attempt.codigo); } catch { /* O código continua no comprovante. */ }
    setPendingOrder(null);
    checkoutStep = 0;
    el('checkoutName').value = '';
    el('checkoutPhone').value = '';
    cancelCepLookup();
    cepInput.value = '';
    for (const field of Object.values(addressFields)) field.value = '';
    filledCep = '';
    autofilledAddress.clear();
    regionSelect.value = '';
    suggestedRegion = '';
    el('checkoutCepStatus').textContent = '';
    el('checkoutRegionStatus').textContent = '';
    changeInput.value = '';
    clearCoupon();
    pickupDate.value = '';
    updatePickupTimes();
    renderCart();
    el('checkoutStatus').textContent = '';
    el('checkoutConfirmation').textContent = 'Pedido #' + attempt.codigo + ' registrado. A loja ainda vai confirmar.';
    el('checkoutTracking').href = 'nova-loja/acompanhar.html?c=' + encodeURIComponent(attempt.codigo);
    el('checkoutReceipt').hidden = false;
    receiptMessage = message || 'Olá, LEME! Gostaria de confirmar o pedido #' + attempt.codigo + '.';
    if (!mobileCart.matches || cartDialog.open) el('checkoutConfirmation').focus();
    void prepareOrderWhatsApp();
}

function goToCheckoutStep(step, focus = el('checkoutStepTitle')) {
    checkoutStep = step;
    invalidateCheckout();
    updateCartTotals();
    focus.focus();
}

function checkoutReceivingError(name, phone, address) {
    const delivery = deliverySelect.value;
    if (!deliveryMethods?.includes(delivery)) return 'Escolha uma forma de recebimento disponível.';
    if (!name || !/^(?:55)?[1-9]\d{9,10}$/.test(phone)) {
        return 'Informe seu nome e telefone com DDD.';
    }
    if (delivery === 'entrega') {
        if (!readCep()) return 'Informe um CEP de 8 dígitos.';
        if (!['logradouro', 'numero', 'bairro', 'localidade'].every(key => addressFields[key].value.trim()) ||
            !/^[a-z]{2}$/i.test(addressFields.uf.value.trim())) {
            return 'Preencha rua, número, bairro, cidade e UF para a entrega.';
        }
        if (address.length > 240) return 'Reduza o endereço e o complemento para continuar.';
        if (!deliveryRegions) return 'Frete temporariamente indisponível. Tente novamente em instantes.';
        if (!shippingQuote(receiving.centavos(cartTotal()))) return 'Selecione uma região com frete disponível para continuar.';
    }
    if (delivery === 'retirada' && !receiving.horariosRetirada(deliverySettings, pickupDate.value).includes(pickupTime.value)) {
        return 'Escolha uma data e um horário disponíveis para retirada.';
    }
    return '';
}

function submitCheckout(event) {
    event.preventDefault();
    if (el('checkout').disabled) return;
    if (checkoutStep === 0) {
        goToCheckoutStep(1);
        return;
    }
    const name = el('checkoutName').value.trim();
    const phone = el('checkoutPhone').value.replace(/\D/g, '');
    const address = formatAddress();
    const error = checkoutReceivingError(name, phone, address);
    if (error) {
        if (checkoutStep !== 1) goToCheckoutStep(1);
        el('checkoutStatus').textContent = error;
        el('checkoutStatus').focus();
        return;
    }
    if (checkoutStep === 1) {
        goToCheckoutStep(2);
        return;
    }
    return registerOrder({ nome: name, telefone: phone }, address);
}

async function registerOrder(customer, address) {
    const attempt = newOrderAttempt();
    const order = buildOrder(attempt, customer, address);
    const message = orderMessage(order);
    setPendingOrder(attempt);
    orderBusy = true;
    updateCartTotals();
    el('checkoutStatus').textContent = 'Registrando pedido…';
    try {
        await window.DB.pedidos.criar(order);
    } catch (error) {
        if (error.code === 'pedido-invalido') {
            setPendingOrder(null);
            el('checkoutStatus').textContent = error.message;
        } else {
            el('checkoutStatus').textContent = 'Não foi possível confirmar o registro. Verifique o pedido pendente antes de tentar novamente.';
        }
        return;
    } finally {
        orderBusy = false;
        updateCartTotals();
    }
    showOrderReceipt(attempt, message);
}

async function resolvePendingOrder() {
    if (!pendingOrder || orderBusy) return;
    const attempt = pendingOrder;
    orderBusy = true;
    updateCartTotals();
    el('checkoutStatus').textContent = 'Verificando pedido pendente…';
    try {
        const result = await window.DB.pedidos.cancelarTentativa(attempt.codigo, attempt.tentativa);
        if (result.estado === 'registrado') {
            const receipt = await window.DB.pedidos.verificar(attempt.codigo, attempt.tentativa);
            if (receipt.estado !== 'registrado') throw new Error('Pedido sem acompanhamento');
            showOrderReceipt(attempt);
        } else {
            setPendingOrder(null);
            el('checkoutStatus').textContent = 'O pedido não foi registrado. Você pode tentar novamente.';
        }
    } catch {
        el('checkoutStatus').textContent = 'Ainda não foi possível verificar o pedido. Tente novamente quando a conexão voltar.';
    } finally {
        orderBusy = false;
        updateCartTotals();
    }
}

const giftTypeMap = {
    'Azulejos personalizados': 'Azulejo personalizado',
    'Canecas personalizadas': 'Caneca personalizada',
    'Mini bags': 'Mini bag',
    Ecobags: 'Ecobag',
    Chaveiros: 'Chaveiro personalizado',
    Lembrancinhas: 'Lembrancinha',
    'Brindes corporativos': 'Brindes corporativos',
    Fardas: 'Farda'
};

function clearQuote() {
    el('quoteSummary').hidden = true;
    el('customStatus').textContent = '';
    contact.clearLink(customLink);
}

function selectRequest(category, suggestion) {
    const type = el('type');
    const selected = giftTypeMap[category] ?? category;
    const option = [...type.options].find(entry => searchKey(entry.value) === searchKey(selected));
    if (option?.value) type.value = option.value;
    else if (suggestion) type.value = 'Outro';
    const notes = el('notes');
    if (suggestion && !notes.value.trim() && (suggestion !== category || !option?.value)) {
        notes.value = 'Tenho interesse em: ' + suggestion;
    }
    clearQuote();
}

const services = [
    ['Combo mãe e filho(a)', '♡'],
    ['Combo pai e filho(a)', '✧'],
    ['Combo família', '❀'],
    ['Fardas', '✦'],
    ['Camisas para aniversário', '♢'],
    ['Body infantil', '☼'],
    ['Ecobags', '♧'],
    ['Camisas de time', '★'],
    ['Animes e personagens', '✺']
];
for (const [service, symbol] of services) {
    const link = document.createElement('a');
    link.className = 'service-tile';
    link.href = '#personalizar';
    const illustration = document.createElement('span');
    illustration.className = 'service-icon';
    illustration.setAttribute('aria-hidden', 'true');
    illustration.textContent = symbol;
    const title = document.createElement('strong');
    title.textContent = service;
    const arrow = document.createElement('span');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.className = 'link-arrow';
    const bottom = document.createElement('span');
    bottom.className = 'service-bottom';
    bottom.append(title, arrow);
    link.append(illustration, bottom);
    link.addEventListener('click', () => selectRequest(service, service));
    el('services').append(link);
}

for (const link of document.querySelectorAll('[data-gift-request]')) {
    link.addEventListener('click', () => selectRequest(link.dataset.giftRequest));
}
el('catalogSearch').addEventListener('input', filterCatalog);
categorySelect.addEventListener('change', filterCatalog);
el('clearFilters').addEventListener('click', () => {
    selectCategory('');
    el('catalogSearch').focus();
});
el('retryCatalog').addEventListener('click', watchCatalog);
cartShortcut.addEventListener('click', openCartFromLink);
el('closeCart').addEventListener('click', () => cartDialog.close());
cartDialog.addEventListener('click', event => {
    if (event.target === cartDialog) cartDialog.close();
});
cartDialog.addEventListener('close', () => {
    if (cartDialog.open) return;
    cartDialog.before(cartPanel);
    const target = cartOpener?.isConnected ? cartOpener : cartShortcut;
    target.focus({ preventScroll: true });
    cartOpener = undefined;
});
paymentSelect.addEventListener('change', () => {
    invalidateCheckout();
    updateCartTotals();
});
changeInput.addEventListener('input', () => {
    invalidateCheckout();
    updateCartTotals();
});
deliverySelect.addEventListener('change', () => {
    invalidateCheckout();
    updateReceivingFields();
    updateCartTotals();
});
regionSelect.addEventListener('change', () => {
    suggestedRegion = '';
    el('checkoutRegionStatus').textContent = '';
    invalidateCheckout();
    updateCartTotals();
});
cepInput.addEventListener('input', updateCepInput);
cepInput.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        void lookupCheckoutCep();
    }
});
cepButton.addEventListener('click', lookupCheckoutCep);
addressFields.bairro.addEventListener('input', () => { suggestDeliveryRegion(); updateCartTotals(); });
el('editCheckoutAddress').addEventListener('click', () => goToCheckoutStep(1, cepInput));
pickupDate.addEventListener('change', () => { invalidateCheckout(); updatePickupTimes(); });
pickupTime.addEventListener('change', invalidateCheckout);
el('checkoutForm').addEventListener('submit', submitCheckout);
el('checkoutReceivingStep').addEventListener('input', invalidateCheckout);
el('checkoutBack').addEventListener('click', () => {
    if (checkoutStep > 0 && !orderBusy && !pendingOrder) goToCheckoutStep(checkoutStep - 1);
});
el('applyCoupon').addEventListener('click', applyCoupon);
el('removeCoupon').addEventListener('click', () => {
    clearCoupon();
    invalidateCheckout();
    updateCartTotals();
});
couponInput.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        applyCoupon();
    }
});
el('checkoutRetry').addEventListener('click', resolvePendingOrder);
el('checkoutWhatsButton').addEventListener('click', prepareOrderWhatsApp);
const quoteForm = el('quoteForm');
quoteForm.addEventListener('input', event => {
    event.target.setCustomValidity?.('');
    clearQuote();
});
quoteForm.addEventListener('submit', event => {
    event.preventDefault();
    const size = el('size');
    const notes = el('notes');
    for (const field of [size, notes]) {
        if (!field.value.trim()) {
            field.setCustomValidity('Preencha este campo antes de revisar.');
            field.reportValidity();
            return;
        }
    }
    const details = ['Produto: ' + el('type').value, 'Quantidade e medidas: ' + size.value.trim(),
        'Detalhes: ' + notes.value.trim()].join('\n');
    el('quoteDetails').textContent = details;
    el('quoteSummary').hidden = false;
    contact.prepareLink(el('custom'), customLink, el('customStatus'),
        'Olá, LEME! Gostaria de solicitar um orçamento.\n\n' + details);
});
window.addEventListener('pageshow', event => {
    if (event.persisted) {
        cart = readCart();
        renderCart();
    }
});
window.addEventListener('storage', event => {
    if (event.key === cartKey || event.key === null) {
        cart = readCart();
        renderCart();
    }
});
filterCatalog();
renderCart();
if (pendingOrder) el('checkoutStatus').textContent = 'Verifique o pedido pendente antes de registrar outro.';
watchCatalog();
if (window.DB.configurado) {
    window.DB.fretes.observarCatalogo(renderDeliveryRegions, () => renderDeliveryRegions(undefined));
}
contact.observeSettings((settings, whatsapp) => {
    renderProductWhatsApp(settings, whatsapp);
    renderStoreInfo(settings, whatsapp);
    renderDeliveryMethods(settings);
    renderPaymentMethods(settings);
}, () => {
    renderProductWhatsApp();
    renderDeliveryMethods();
    renderPaymentMethods();
});
