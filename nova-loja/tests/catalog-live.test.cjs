const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

class Element {
    constructor() {
        this.children = [];
        this.value = '';
        this.dataset = {};
        this.isConnected = true;
        this.classList = { toggle() {} };
        this.events = {};
    }
    setAttribute() {}
    focus() { this.focused = true; }
    scrollIntoView() { this.scrolledIntoView = true; }
    removeAttribute(name) { delete this[name]; }
    addEventListener(name, callback) { this.events[name] = callback; }
    append(...children) { this.children.push(...children); }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
    insertBefore(child, before) {
        this.children = this.children.filter(node => node !== child);
        this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
    }
    replaceChildren(...children) { this.children = children; }
    get options() { return this.children; }
    add(option) { this.append(option); }
    querySelector() { return null; }
}

function boot({ products = [], categories = [], coupons = [], settings = {}, regions = {}, cart = [],
    orders = new Map(), session = new Map(), mobile = false, fetchCep } = {}) {
    const data = { produtos: products, categorias: categories, geral: [{ whatsapp: '5585999990000', ...settings }],
        fretes: [{ regioes: regions }], cupons: coupons };
    const listeners = new Map();
    let disconnected = false;
    let loseCommitResponse = false;
    let retryTransaction = false;
    let idSequence = 0;
    let pendingTransaction = Promise.resolve();
    const orderDoc = path => {
        const [collection, id] = path.split('/');
        const record = data[collection]?.find(row => row.id === id);
        const fields = record ? Object.fromEntries(Object.entries(record).filter(([key]) => key !== 'id')) : orders.get(path);
        return { id, ref: reference(path), exists: Boolean(fields), data: () => fields };
    };
    const snapshot = name => {
        if (!data[name]) return orderDoc(name);
        const docs = data[name].map(({ id, ...fields }) => ({ id, exists: true, data: () => fields }));
        return ['geral', 'fretes'].includes(name) ? docs[0] : { docs };
    };
    const reference = name => ({
        id: name.split('/').at(-1),
        path: name,
        doc: (id = 'auto-' + ++idSequence) => reference(name === 'configuracoes' ? id : name + '/' + id),
        get: async () => {
            if (disconnected) throw new Error('offline');
            return snapshot(name);
        },
        onSnapshot(next, error) {
            const listener = { next, error };
            assert.equal(listeners.has(name), false);
            listeners.set(name, listener);
            queueMicrotask(() => {
                if (listeners.get(name) === listener) next(snapshot(name));
            });
            return () => { if (listeners.get(name) === listener) listeners.delete(name); };
        }
    });
    const nodes = new Map();
    const el = id => {
        if (!nodes.has(id)) nodes.set(id, new Element());
        return nodes.get(id);
    };
    el('checkoutLink').hidden = true;
    el('floatingWhatsApp').hidden = true;
    const cartDialog = el('cartDialog');
    cartDialog.open = false;
    cartDialog.showModal = () => { cartDialog.open = true; };
    cartDialog.close = () => { cartDialog.open = false; cartDialog.events.close(); };
    cartDialog.before = panel => cartDialog.removeChild(panel);
    const documentEvents = new Map();
    const document = {
        baseURI: 'https://catalog.example/',
        getElementById: el,
        createElement: tag => Object.assign(new Element(), { tag }),
        querySelectorAll: () => [],
        addEventListener(name, callback) { documentEvents.set(name, callback); }
    };
    const window = { firebaseConfig: { apiKey: 'test' }, matchMedia: () => ({ matches: mobile }), addEventListener() {} };
    const firestore = {
        collection: reference,
        runTransaction(write) {
            const run = pendingTransaction.then(async () => {
                if (disconnected) throw new Error('offline');
                const writes = new Map();
                const get = async ref => {
                    assert.equal(writes.size, 0, 'all transaction reads must precede writes');
                    return snapshot(ref.path);
                };
                const set = (ref, value) => writes.set(ref.path, JSON.parse(JSON.stringify(value)));
                const tx = { get, getAll: (...refs) => Promise.all(refs.map(get)), set,
                    create(ref, value) { assert.equal(snapshot(ref.path).exists, false); set(ref, value); },
                    update(ref, changes) { set(ref, { ...snapshot(ref.path).data(), ...changes }); },
                    delete(ref) { writes.set(ref.path, null); }
                };
                let result = await write(tx);
                if (retryTransaction) {
                    retryTransaction = false;
                    writes.clear();
                    result = await write(tx);
                }
                let stockChanged = false;
                for (const [path, value] of writes) {
                    if (path.startsWith('produtos/')) {
                        const id = path.split('/')[1];
                        data.produtos = data.produtos.map(product => product.id === id ? { ...value, id } : product);
                        stockChanged = true;
                    } else if (value) {
                        orders.set(path, value);
                    } else {
                        orders.delete(path);
                    }
                }
                if (stockChanged) listeners.get('produtos')?.next(snapshot('produtos'));
                if (loseCommitResponse) {
                    disconnected = true;
                    loseCommitResponse = false;
                    throw new Error('offline');
                }
                return result;
            });
            pendingTransaction = run.catch(() => {});
            return run;
        }
    };
    const sdkFirestore = Object.assign(() => firestore, { FieldValue: { serverTimestamp: () => 'server-time' } });
    const context = vm.createContext({
        window, document, URL, crypto: webcrypto, AbortController, setTimeout, clearTimeout, fetch: fetchCep,
        localStorage: { getItem: () => JSON.stringify(cart), setItem() {} },
        sessionStorage: { getItem: key => session.get(key) ?? null, setItem: (key, value) => session.set(key, value),
            removeItem: key => session.delete(key) },
        firebase: { initializeApp() {}, firestore: sdkFirestore },
        Option: class { constructor(text, value) { Object.assign(this, { text, value }); } }
    });
    for (const path of ['../js/db.js', '../js/recebimento.js', '../js/pedidos.js', '../../contact.js', '../../store.js']) {
        vm.runInContext(readFileSync(require.resolve(path), 'utf8'), context, { filename: path });
    }
    documentEvents.get('DOMContentLoaded')?.();
    return {
        el, contact: window.LEME_CONTACT, orders, session, api: window.DB.pedidos, finance: window.DB.contas,
        product(id) { return snapshot('produtos/' + id).data(); },
        offline() { disconnected = true; },
        online() { disconnected = false; },
        interruptAfterCommit() { loseCommitResponse = true; },
        retryNextTransaction() { retryTransaction = true; },
        publish(name, records) {
            data[name] = records;
            listeners.get(name)?.next(snapshot(name));
        },
        fail(name) { listeners.get(name).error(new Error('permission-denied')); }
    };
}

const flush = () => new Promise(resolve => setImmediate(resolve));
const shirt = { id: 'shirt', nome: 'Camisa', categoria: 'clothes', preco: 50, estoque: 4 };
const clothes = { id: 'clothes', nome: 'Roupas' };
const cartItem = { id: 'shirt', name: 'Camisa', variantId: '', variantName: '', price: 50, qty: 2 };
const pickupOnly = { entregaAtiva: false, retiradaAtiva: true };
const pickupDay = new Date(Date.now() + 21 * 60 * 60 * 1000);
if (pickupDay.getUTCDay() === 0) pickupDay.setUTCDate(pickupDay.getUTCDate() + 1);
const pickupDate = pickupDay.toISOString().slice(0, 10);
const retirada = pickupDate + ' 09:00';

test('adding a product opens the mobile cart and brings the desktop cart into view', async () => {
    for (const mobile of [true, false]) {
        const state = boot({ products: [shirt], mobile });
        const { el } = state;
        await flush();
        const productForm = el('products').children[0].children.find(node => node.tag === 'form');
        const quantity = productForm.children[0].children[0].children[1];
        const addButton = productForm.children[2];
        const dialog = el('cartDialog');
        const event = { preventDefault() {} };
        quantity.valueAsNumber = 5;
        productForm.events.submit(event);
        assert.equal(dialog.open, false);
        assert.equal(el('cartCount').textContent, 0);

        quantity.valueAsNumber = 1;
        productForm.events.submit(event);
        assert.equal(el('cartCount').textContent, 1);
        assert.equal(el('cartTitle').focused, true);
        assert.equal(dialog.open, mobile);
        if (!mobile) {
            assert.equal(el('carrinho').scrolledIntoView, true);
            continue;
        }

        assert.equal(dialog.children[0], el('carrinho'));
        await submitOrder(state);
        el('checkoutName').value = 'Cliente';
        el('closeCart').events.click();
        assert.equal(dialog.open, false);
        assert.equal(addButton.focused, true);
        const shortcut = el('cartShortcut');
        shortcut.events.click({ ...event, currentTarget: shortcut });
        assert.equal(dialog.open, true);
        assert.match(el('checkoutStepTitle').textContent, /Etapa 2 de 3/);
        assert.equal(el('checkoutName').value, 'Cliente');
    }
});

test('cart updates admin coupons live and keeps discounts in the order and WhatsApp message', async () => {
    const coupon = { id: 'promo', codigo: 'LEME10', tipo: 'percentual', valor: 10, minimo: 100, ativo: true };
    const { el, orders, publish } = boot({
        products: [shirt], cart: [cartItem], coupons: [coupon], settings: {
            ...pickupOnly, pixDesconto: 5, pagamentos: { pix: true, credito: false, debito: false, dinheiro: false }
        }
    });
    await flush();
    el('checkoutCoupon').value = '  leme10 ';
    assert.equal(typeof el('applyCoupon').events.click, 'function', 'coupon can be applied from the cart');
    el('applyCoupon').events.click();
    await flush();
    assert.match(el('couponStatus').textContent, /LEME10.*10,00/);
    assert.match(el('total').textContent, /90,00/);
    assert.match(el('pixTotal').textContent, /85,50/);
    publish('cupons', [{ ...coupon, minimo: 120 }]);
    assert.match(el('couponStatus').textContent, /120,00/);
    assert.match(el('total').textContent, /100,00/);
    publish('cupons', [{ ...coupon, ativo: false }]);
    assert.match(el('couponStatus').textContent, /indisponível/);
    assert.match(el('total').textContent, /100,00/);
    assert.equal(el('checkout').disabled, true);
    el('removeCoupon').events.click();
    assert.equal(el('checkout').disabled, false);
    publish('cupons', [{ ...coupon, tipo: 'fixo', valor: 20 }]);
    el('checkoutCoupon').value = 'LEME10';
    el('applyCoupon').events.click();
    await flush();
    fillReceiving({ el });
    for (let step = 0; step < 3; step++) await submitOrder({ el });
    const [, order] = [...orders].find(([path]) => path.startsWith('pedidos/'));
    assert.deepEqual([order.cupom, order.descontoCupom, order.descontoPix, order.total], ['LEME10', 20, 4, 76]);
    const message = new URL(el('checkoutLink').href).searchParams.get('text');
    assert.match(message, /Cupom LEME10: − R\$\s*20,00\nDesconto no Pix: − R\$\s*4,00\nTotal estimado: R\$\s*76,00/);
    assert.equal(el('checkoutCoupon').value, '');
});

test('an open catalog updates products, stock and category filters after Firestore writes', async () => {
    const state = boot({
        products: [shirt], categories: [clothes],
        settings: { ...pickupOnly, pagamentos: { pix: true, credito: false, debito: false, dinheiro: false } },
        cart: [cartItem]
    });
    await flush();
    const grid = state.el('products');
    const select = state.el('catalogCategory');
    assert.equal(grid.children[0].children[1].textContent, 'Camisa');
    assert.equal(state.el('checkout').disabled, false);
    const card = grid.children[0];
    const cartLine = state.el('cart').children[0];
    state.publish('produtos', [shirt, { id: 'mug', nome: 'Caneca', preco: 25, estoque: 2 }]);
    assert.equal(grid.children.length, 2);
    assert.equal(grid.children[0], card);
    assert.equal(state.el('cart').children[0], cartLine);

    select.value = 'clothes';
    state.el('catalogSearch').value = '  camisa';
    state.publish('categorias', [{ ...clothes, nome: 'Vestuário' }]);
    assert.equal(select.options[1].text, 'Vestuário');
    assert.equal(select.value, 'clothes');
    assert.equal(state.el('catalogSearch').value, '  camisa');

    state.publish('produtos', [{ ...shirt, nome: 'Camisa nova', estoque: 1 }]);
    assert.equal(grid.children[0].children[1].textContent, 'Camisa nova');
    assert.equal(state.el('checkout').disabled, true);
    assert.match(state.el('cartValidation').textContent, /estoque disponível \(1\)/);
    state.publish('produtos', [{ ...shirt, preco: 60 }]);
    assert.match(state.el('cartValidation').textContent, /preço.*mudou/);
    state.publish('produtos', [{ ...shirt, ativo: false }]);
    assert.equal(grid.children.length, 0);
    state.publish('categorias', []);
    assert.equal(select.value, '');
});

test('catalog retry replaces failed listeners and resumes live updates', async () => {
    const state = boot({ products: [shirt], categories: [clothes] });
    await flush();
    state.fail('produtos');
    const retry = state.el('retryCatalog');
    assert.equal(retry.hidden, false);
    retry.events.click();
    await flush();
    assert.equal(retry.hidden, true);
    state.publish('produtos', []);
    assert.equal(state.el('products').children.length, 0);
});

test('catalog displays the old price only when it exceeds the current price', async () => {
    const { el, publish } = boot({ products: [{ ...shirt, precoAntigo: 70 }] });
    await flush();
    const priceLabel = () => {
        const card = el('products').children[0];
        return card.children.find(node => node.className === 'price') ??
            card.children.find(node => node.tag === 'form')?.children.find(node => node.className === 'price');
    };
    const previous = () => priceLabel()?.children.find(node => node.tag === 's');
    assert.match(previous()?.textContent ?? '', /70,00/);
    assert.match(priceLabel().children[1], /50,00/);

    publish('produtos', [{ ...shirt, precoAntigo: 90 }]);
    assert.match(previous()?.textContent ?? '', /90,00/);
    publish('produtos', [{ ...shirt, precoAntigo: 95, estoque: 0 }]);
    assert.match(previous()?.textContent ?? '', /95,00/);

    for (const precoAntigo of [undefined, 0, 40, 50, Infinity]) {
        publish('produtos', [{ ...shirt, precoAntigo }]);
        assert.equal(previous(), undefined);
        assert.match(priceLabel().textContent, /50,00/);
    }

    publish('produtos', [{ ...shirt, preco: null, precoAntigo: 70 }]);
    assert.equal(priceLabel(), undefined);
});

test('a prepared WhatsApp link follows the phone saved in the admin panel', async () => {
    const state = boot();
    await flush();
    const link = state.el('customLink');
    await state.contact.prepareLink(state.el('custom'), link, state.el('customStatus'), 'Olá');
    assert.match(link.href, /^https:\/\/wa\.me\/5585999990000\?/);
    state.publish('geral', [{ whatsapp: '5585999990001' }]);
    assert.match(link.href, /^https:\/\/wa\.me\/5585999990001\?/);
    assert.equal(new URL(link.href).searchParams.get('text'), 'Olá');
    state.publish('geral', [{ whatsapp: '' }]);
    assert.equal(link.hidden, true);
    assert.equal(link.href, undefined);
});

test('the floating WhatsApp button follows the store setting and phone in real time', async () => {
    const { el, publish, fail } = boot({ settings: { zapFlutuante: false } });
    await flush();
    const link = el('floatingWhatsApp');
    assert.equal(link.hidden, true);
    assert.equal(link.href, undefined);

    publish('geral', [{ zapFlutuante: true, whatsapp: '+55 (85) 99999-0001' }]);
    assert.equal(link.hidden, false);
    assert.equal(link.href, 'https://wa.me/5585999990001');
    publish('geral', [{ zapFlutuante: true, whatsapp: '5585999990002' }]);
    assert.equal(link.href, 'https://wa.me/5585999990002');

    publish('geral', [{ zapFlutuante: false, whatsapp: '5585999990002' }]);
    assert.equal(link.hidden, true);
    assert.equal(link.href, undefined);
    publish('geral', [{ zapFlutuante: true, whatsapp: 'invalid' }]);
    assert.equal(link.hidden, true);
    assert.equal(link.href, undefined);
    publish('geral', [{ whatsapp: '5585999990002' }]);
    assert.equal(link.hidden, false);
    fail('geral');
    assert.equal(link.hidden, true);
    assert.equal(link.href, undefined);
});

test('the floating WhatsApp button subscribes after deferred Firebase initialization', () => {
    const link = Object.assign(new Element(), { hidden: true });
    let start;
    let subscriptions = 0;
    const window = {};
    vm.runInNewContext(readFileSync(require.resolve('../../contact.js'), 'utf8'), {
        window,
        document: {
            getElementById: () => link,
            addEventListener(name, callback) {
                assert.equal(name, 'DOMContentLoaded');
                start = callback;
            }
        }
    });
    window.DB = {
        configurado: true,
        config: {
            observar(emit) {
                subscriptions++;
                emit({ zapFlutuante: true, whatsapp: '5585999990001' });
            }
        }
    };
    assert.equal(link.hidden, true);
    start();
    assert.equal(link.href, 'https://wa.me/5585999990001');
    let received;
    window.LEME_CONTACT.observeSettings(settings => { received = settings; });
    assert.equal(received.zapFlutuante, true);
    assert.equal(subscriptions, 1);
});

test('product cards follow the WhatsApp toggle and phone without replacing the card', async () => {
    const state = boot({ products: [shirt], settings: { mostrarZapProdutos: false } });
    await flush();
    const grid = state.el('products');
    const card = grid.children[0];
    const link = card.children.find(node => node.className?.includes('product-whatsapp'));
    assert.ok(link?.hidden);
    assert.equal(link.href, undefined);

    state.publish('geral', [{ whatsapp: '5585999990001', mostrarZapProdutos: true }]);
    assert.equal(grid.children[0], card);
    assert.equal(link.hidden, false);
    assert.match(link.href, /^https:\/\/wa\.me\/5585999990001\?/);
    assert.match(new URL(link.href).searchParams.get('text'), /Camisa/);

    state.publish('produtos', [shirt, { id: 'mug', nome: 'Caneca', preco: 25, estoque: 0 }]);
    const newLink = grid.children[1].children.find(node => node.className?.includes('product-whatsapp'));
    assert.equal(newLink.hidden, false);
    assert.match(new URL(newLink.href).searchParams.get('text'), /Caneca/);
    state.publish('geral', [{ whatsapp: '5585999990002', mostrarZapProdutos: false }]);
    assert.equal(link.hidden, true);
    assert.equal(newLink.hidden, true);

    state.publish('geral', [{ whatsapp: '5585999990002' }]);
    assert.match(link.href, /^https:\/\/wa\.me\/5585999990002\?/);
    state.publish('geral', [{ whatsapp: '', mostrarZapProdutos: true }]);
    assert.equal(link.hidden, true);
    assert.equal(link.href, undefined);
});

test('checkout offers only enabled payment methods and updates an open cart', async () => {
    const settings = pagamentos => ({ ...pickupOnly, whatsapp: '5585999990000',
        pagamentos, pixDesconto: 5, pagamentoAviso: 'Confirme no atendimento.' });
    const state = boot({
        products: [shirt],
        settings: settings({ pix: false, credito: false, debito: true, dinheiro: true }),
        cart: [cartItem]
    });
    const { el, publish } = state;
    await flush();
    await submitOrder(state);
    fillReceiving(state);
    await submitOrder(state);
    const select = el('checkoutPayment');
    const checkout = el('checkout');
    assert.deepEqual(select.options.map(option => option.value), ['', 'debito', 'dinheiro']);
    assert.equal(checkout.disabled, true);
    assert.equal(el('pixPromo').hidden, true);
    assert.equal(el('faqPix').hidden, true);
    assert.equal(el('pixTotal').hidden, true);
    assert.equal(el('paymentNotice').textContent, 'Confirme no atendimento.');

    select.value = 'debito';
    select.events.change();
    assert.equal(checkout.disabled, false);

    publish('geral', [settings({ pix: true, credito: false, debito: false, dinheiro: false })]);
    assert.equal(select.value, 'pix');
    assert.equal(el('pixPromo').hidden, false);
    assert.equal(el('faqPix').hidden, false);
    assert.match(el('total').textContent, /95,00/);

    publish('geral', [settings({ pix: false, credito: false, debito: false, dinheiro: false })]);
    assert.equal(select.disabled, true);
    assert.equal(checkout.disabled, true);
    assert.equal(el('pixTotal').hidden, true);
});

test('the configured Pix discount updates the promotion and cart', async () => {
    const { el, publish } = boot({
        products: [shirt],
        settings: { pagamentos: { pix: true, credito: false, debito: false, dinheiro: false } },
        cart: [cartItem]
    });
    await flush();
    const settings = { whatsapp: '5585999990000', pagamentos: { pix: true, credito: false, debito: false, dinheiro: false } };
    assert.equal(el('pixPromo').hidden, true);
    assert.equal(el('faqPix').hidden, true);
    assert.equal(el('pixTotal').hidden, true);

    publish('geral', [{ ...settings, pixDesconto: 7.5 }]);
    assert.equal(el('pixPromo').hidden, false);
    assert.match(el('pixPromoLabel').textContent, /7,5%/);
    assert.match(el('faqPix').textContent, /7,5%/);
    assert.match(el('pixTotal').textContent, /7,5%.*92,50/);

    for (const pixDesconto of [0, -5, 150, '7.5']) {
        publish('geral', [{ ...settings, pixDesconto }]);
        assert.equal(el('pixPromo').hidden, true);
        assert.equal(el('pixTotal').hidden, true);
    }
    assert.equal(el('checkoutPayment').value, 'pix');
});

const orderSettings = { ...pickupOnly, pixDesconto: 7.5,
    pagamentos: { pix: true, credito: false, debito: false, dinheiro: false } };

function selectReceivingMethod({ el }, method) {
    el('checkoutDelivery').value = method;
    el('checkoutDelivery').events.change();
}

function fillReceiving(state, method = 'retirada') {
    state.el('checkoutName').value = 'Nome privado';
    state.el('checkoutPhone').value = '(85) 99900-1234';
    selectReceivingMethod(state, method);
    if (method === 'retirada') {
        state.el('checkoutPickupDate').value = pickupDate;
        state.el('checkoutPickupDate').events.change();
        state.el('checkoutPickupTime').value = '09:00';
    }
}

function fillAddress(state, street = 'Rua do teste') {
    state.el('checkoutCep').value = '60000-000';
    state.el('checkoutAddress').value = street;
    state.el('checkoutAddressNumber').value = '25';
    state.el('checkoutNeighborhood').value = 'Bairro do teste';
    state.el('checkoutCity').value = 'Fortaleza';
    state.el('checkoutState').value = 'CE';
}

const submitOrder = state => state.el('checkoutForm').events.submit({ preventDefault() {} });
const orderCount = state => [...state.orders.keys()].filter(path => path.startsWith('pedidos/')).length;

async function readyCheckout(settings = orderSettings, { review = true } = {}) {
    const state = boot({ products: [shirt], settings, cart: [cartItem] });
    await flush();
    await submitOrder(state);
    fillReceiving(state, settings.retiradaAtiva ? 'retirada' : 'entrega');
    if (review) await submitOrder(state);
    return state;
}

test('checkout advances through three steps, preserves input and shows the selected payment total', async () => {
    const settings = { ...orderSettings, entregaAtiva: true, retiradaAtiva: true,
        pagamentos: { pix: true, credito: true, debito: false, dinheiro: false } };
    const state = boot({ products: [shirt], settings, cart: [cartItem],
        regions: { centro: { nome: 'Centro', valor: 18 } } });
    const { el } = state;
    await flush();
    assert.match(el('checkoutStepTitle').textContent, /Etapa 1 de 3/);
    assert.equal(el('checkoutReceivingStep').hidden, true);
    assert.match(el('total').textContent, /Subtotal.*100,00/);
    await submitOrder(state);
    assert.match(el('checkoutStepTitle').textContent, /Etapa 2 de 3/);
    assert.equal(el('checkoutDeliveryField').hidden, false);
    assert.equal(el('checkoutDelivery').value, '');
    assert.deepEqual(el('checkoutDelivery').options.map(option => option.value), ['', 'entrega', 'retirada']);
    assert.equal(el('checkoutRegionField').hidden, true);
    assert.equal(el('checkoutAddressField').hidden, true);
    assert.equal(el('checkoutPickupFields').hidden, true);
    await submitOrder(state);
    assert.match(el('checkoutStatus').textContent, /nome e telefone/);
    fillReceiving(state, 'entrega');
    assert.equal(el('checkoutRegionField').hidden, false);
    assert.deepEqual(el('checkoutRegion').options.map(option => option.text), ['Selecione sua região', 'Centro']);
    assert.equal(el('checkoutAddressField').hidden, true);
    await submitOrder(state);
    assert.match(el('checkoutStatus').textContent, /Selecione sua região/);
    el('checkoutRegion').value = 'centro';
    el('checkoutRegion').events.change();
    assert.equal(el('checkoutAddressField').hidden, false);
    selectReceivingMethod(state, 'retirada');
    assert.equal(el('checkoutRegionField').hidden, true);
    assert.equal(el('checkoutAddressField').hidden, true);
    assert.equal(el('checkoutPickupFields').hidden, false);
    selectReceivingMethod(state, 'entrega');
    assert.equal(el('checkoutAddressField').hidden, false);
    fillAddress(state);
    await submitOrder(state);
    assert.match(el('checkoutStepTitle').textContent, /Etapa 3 de 3/);
    assert.equal(el('checkout').textContent, 'Registrar pedido');
    assert.match(el('checkoutReviewItems').children[0].textContent, /2× Camisa/);
    assert.match(el('checkoutReviewDelivery').textContent, /Rua do teste, 25.*Fortaleza\/CE.*CEP 60000-000.*Centro/);
    assert.match(el('total').textContent, /118,00/);
    assert.equal(orderCount(state), 0);
    el('checkoutPayment').value = 'pix';
    el('checkoutPayment').events.change();
    assert.match(el('total').textContent, /110,50/);
    el('editCheckoutAddress').events.click();
    assert.match(el('checkoutStepTitle').textContent, /Etapa 2 de 3/);
    assert.equal(el('checkoutCep').focused, true);
    assert.equal(el('checkoutAddressNumber').value, '25');
    el('checkoutBack').events.click();
    assert.equal(el('checkoutCartStep').hidden, false);
    await submitOrder(state);
    assert.equal(el('checkoutName').value, 'Nome privado');
    assert.equal(el('checkoutAddress').value, 'Rua do teste');
    assert.equal(el('checkoutRegion').value, 'centro');
    await submitOrder(state);
    assert.equal(el('checkoutPayment').value, 'pix');
    await submitOrder(state);
    assert.equal(orderCount(state), 1);
    assert.equal(el('checkoutForm').hidden, true);
    assert.equal(el('checkoutReceipt').hidden, false);
});

test('CEP lookup preserves the chosen region and live changes can require a new selection', async () => {
    const settings = { ...orderSettings, entregaAtiva: true, retiradaAtiva: false };
    const pending = [];
    const fetchCep = (url, options) => new Promise(resolve => pending.push({ url, options, resolve }));
    const centro = { nome: 'Centro', valor: 18, prazo: '2 dias' };
    const bairros = { nome: 'Bairros próximos', valor: 12 };
    const state = boot({ settings, products: [shirt], cart: [cartItem], regions: { centro, bairros }, fetchCep });
    const { el, publish } = state;
    await flush();
    await submitOrder(state);
    fillReceiving(state, 'entrega');
    el('checkoutRegion').value = 'bairros';
    el('checkoutRegion').events.change();
    const cep = el('checkoutCep');
    const lookup = el('lookupCheckoutCep').events.click;
    cep.value = '600';
    await lookup();
    assert.equal(pending.length, 0);
    assert.match(el('checkoutCepStatus').textContent, /8 dígitos/);

    cep.value = '60000111';
    cep.events.input();
    const first = lookup();
    cep.value = '60000222';
    cep.events.input();
    assert.equal(pending[0].options.signal.aborted, true);
    const second = lookup();
    assert.equal(pending[1].url, 'https://viacep.com.br/ws/60000222/json/');
    assert.equal(pending[1].options.credentials, 'omit');
    assert.equal(pending[1].options.referrerPolicy, 'no-referrer');
    el('checkoutAddressNumber').value = '25';
    pending[1].resolve({ ok: true, json: async () => ({
        logradouro: 'Rua nova', bairro: 'Centro', localidade: 'Fortaleza', uf: 'CE'
    }) });
    await second;
    pending[0].resolve({ ok: true, json: async () => ({ logradouro: 'Rua antiga' }) });
    await first;
    assert.equal(el('checkoutAddress').value, 'Rua nova');
    assert.equal(el('checkoutAddressNumber').value, '25');
    assert.equal(el('checkoutRegion').value, 'bairros');
    assert.match(el('cartShipping').textContent, /12,00/);
    assert.equal(el('checkoutReceivingStep').hidden, false);

    publish('fretes', [{ regioes: { centro, demais: { nome: 'Demais regiões', valor: 20 } } }]);
    assert.equal(el('checkoutRegion').value, '');
    assert.equal(el('checkoutDeliveryField').hidden, false);
    assert.equal(el('checkoutAddressField').hidden, true);
    assert.deepEqual(el('checkoutRegion').options.map(option => option.text),
        ['Selecione sua região', 'Centro', 'Demais regiões']);
    el('checkoutRegion').value = 'centro';
    el('checkoutRegion').events.change();
    assert.match(el('cartShipping').textContent, /18,00.*2 dias/);
    await submitOrder(state);
    assert.match(el('checkoutReviewDelivery').textContent, /Rua nova, 25.*CEP 60000-222/);
});

test('an unavailable CEP lookup leaves manual delivery available', async () => {
    const state = boot({ settings: { ...orderSettings, entregaAtiva: true, retiradaAtiva: false },
        products: [shirt], cart: [cartItem], fetchCep: async () => { throw new Error('offline'); } });
    const { el } = state;
    await flush();
    await submitOrder(state);
    fillReceiving(state, 'entrega');
    assert.equal(el('checkoutRegionField').hidden, true);
    assert.equal(el('checkoutAddressField').hidden, false);
    fillAddress(state);
    await el('lookupCheckoutCep').events.click();
    assert.match(el('checkoutCepStatus').textContent, /manual/);
    assert.equal(el('checkoutAddress').value, 'Rua do teste');
    await submitOrder(state);
    assert.match(el('checkoutStepTitle').textContent, /Etapa 3 de 3/);
});

test('shipping and minimum purchase update in an open cart before Pix discount', async () => {
    const settings = { ...orderSettings, entregaAtiva: true, retiradaAtiva: false, pedidoMinimo: 110, freteGratisAcima: 120 };
    const regions = { centro: { nome: 'Centro', valor: 18, prazo: '2 dias' } };
    const state = boot({ settings, regions, products: [shirt], cart: [cartItem] });
    const { el, publish } = state;
    await flush();
    assert.equal(el('checkoutDelivery').value, '');
    selectReceivingMethod(state, 'entrega');
    assert.equal(el('checkoutRegionField').hidden, false);
    el('checkoutRegion').value = 'centro';
    el('checkoutRegion').events.change();
    assert.match(el('cartShipping').textContent, /18,00.*2 dias/);
    assert.match(el('pixTotal').textContent, /110,50/);
    assert.match(el('cartValidation').textContent, /110,00/);
    assert.equal(el('checkout').disabled, true);

    publish('geral', [{ ...settings, pedidoMinimo: 100, freteGratisAcima: 100 }]);
    assert.equal(el('checkout').disabled, false);
    assert.match(el('cartShipping').textContent, /Frete grátis/);
    assert.match(el('pixTotal').textContent, /92,50/);
});

test('cash change is optional and uses the order total after discounts and shipping', async () => {
    const settings = { ...orderSettings, entregaAtiva: true, retiradaAtiva: false,
        pagamentos: { pix: true, dinheiro: true, credito: false, debito: false } };
    const state = boot({ products: [shirt], settings, cart: [cartItem],
        regions: { centro: { nome: 'Centro', valor: 18 } },
        coupons: [{ id: 'fixo', codigo: 'MENOS10', tipo: 'fixo', valor: 10, ativo: true }] });
    const { el } = state;
    await flush();
    el('checkoutCoupon').value = 'MENOS10';
    el('applyCoupon').events.click();
    await flush();
    assert.equal(el('checkoutChangeField').hidden, true);
    await submitOrder(state);
    fillReceiving(state, 'entrega');
    el('checkoutRegion').value = 'centro';
    el('checkoutRegion').events.change();
    fillAddress(state);
    await submitOrder(state);
    el('checkoutPayment').value = 'dinheiro';
    el('checkoutPayment').events.change();
    const change = el('checkoutChange');
    const status = el('checkoutChangeStatus');
    assert.equal(el('checkoutChangeField').hidden, false);
    assert.equal(el('checkout').disabled, false);
    change.value = '100';
    change.events.input();
    assert.match(status.textContent, /108,00/);
    assert.equal(el('checkout').disabled, true);
    change.value = '108';
    change.events.input();
    assert.match(status.textContent, /sem troco/);
    assert.equal(el('checkout').disabled, false);
    el('checkoutPayment').value = 'pix';
    el('checkoutPayment').events.change();
    assert.equal(el('checkoutChangeField').hidden, true);
    el('checkoutPayment').value = 'dinheiro';
    el('checkoutPayment').events.change();
    change.value = '120,50';
    change.events.input();
    assert.match(status.textContent, /12,50/);
    await submitOrder(state);
    const [, order] = [...state.orders].find(([path]) => path.startsWith('pedidos/'));
    assert.deepEqual([order.total, order.troco], [108, 120.5]);
    assert.equal(Object.hasOwn(order.resumo, 'troco'), false);
    assert.match(new URL(el('checkoutLink').href).searchParams.get('text'), /Troco para R\$\s*120,50/);
});

test('pickup respects the configured hours and stores the chosen slot without freight', async () => {
    const state = await readyCheckout({ ...orderSettings, retiradaHoraInicio: '13:00',
        retiradaHoraFim: '14:00', retiradaIntervalo: 30, retiradaEndereco: 'Loja LEME' }, { review: false });
    const { el } = state;
    assert.equal(el('checkoutRegionField').hidden, true);
    assert.equal(el('checkoutDeliveryField').hidden, false);
    assert.equal(el('checkoutPickupFields').hidden, false);
    assert.match(el('checkoutPickupNotice').textContent, /Loja LEME/);
    assert.deepEqual(el('checkoutPickupTime').options.map(option => option.value), ['', '13:00', '13:30', '14:00']);
    await submitOrder(state);
    assert.equal(orderCount(state), 0, 'an unavailable time cannot register an order');
    el('checkoutPickupTime').value = '13:30';
    await submitOrder(state);
    await submitOrder(state);
    const pedido = [...state.orders].find(([path]) => path.startsWith('pedidos/'))[1];
    assert.equal(pedido.retirada, pickupDate + ' 13:30');
    assert.equal(pedido.frete, 0);
});

test('registers a single new order with private customer data before offering WhatsApp', async () => {
    const state = await readyCheckout({ ...orderSettings, entregaAtiva: true, retiradaAtiva: false }, { review: false });
    await submitOrder(state);
    assert.equal(orderCount(state), 0, 'delivery requires an address');
    fillAddress(state, 'Endereco privado');
    await submitOrder(state);
    await Promise.all([submitOrder(state), submitOrder(state)]);
    await flush();
    assert.equal(orderCount(state), 1);
    const [order] = [...state.orders].filter(([path]) => path.startsWith('pedidos/')).map(([, value]) => value);
    assert.deepEqual(order.cliente, { nome: 'Nome privado', telefone: '85999001234' });
    assert.equal(order.endereco, 'Endereco privado, 25 · Bairro do teste · Fortaleza/CE · CEP 60000-000');
    assert.equal(order.status, 'novo');
    assert.equal(order.estoqueBaixado, false);
    assert.equal(state.product('shirt').estoque, 4);
    assert.equal(order.fretePendente, false);
    assert.equal(order.frete, 10);
    assert.equal(order.total, 102.5);
    assert.equal(order.desconto, 7.5);
    assert.deepEqual(order.itens, [{ id: 'shirt', vid: '', nome: 'Camisa', variante: '', qtd: 2, preco: 50, posicao: -1 }]);
    const summary = state.orders.get('acompanhamento/' + order.codigo);
    assert.deepEqual(summary.itens, [{ nome: 'Camisa', qtd: 2 }]);
    assert.doesNotMatch(JSON.stringify(summary), /privado|85999001234/);
    assert.equal(state.orders.get('recibos/' + order.codigo).estado, 'registrado');
    assert.match(state.el('checkoutTracking').href, new RegExp(order.codigo + '$'));
    assert.match(state.el('checkoutConfirmation').textContent, /registrado/);
    assert.equal(state.el('cartCount').textContent, 0);
    const message = new URL(state.el('checkoutLink').href).searchParams.get('text');
    assert.ok(message.includes(order.codigo));
    assert.match(message, /Pagamento: Pix[\s\S]+7,5% OFF nos produtos\): R\$\s*102,50/);
    assert.doesNotMatch(message, /privado|85999001234/);
    assert.equal(state.session.size, 0);
});

test('recovers a committed order after a lost response without recording it again', async () => {
    const state = await readyCheckout();
    state.interruptAfterCommit();
    await submitOrder(state);
    assert.equal(orderCount(state), 1);
    assert.equal(state.el('checkoutTracking').href, undefined);
    assert.equal(state.el('checkoutLink').hidden, true);
    assert.equal(state.el('checkoutRetry').hidden, false);
    assert.doesNotMatch(JSON.stringify([...state.session.values()]), /privado|85999001234/);
    await submitOrder(state);
    assert.equal(orderCount(state), 1);
    const reopened = boot({ products: [shirt], settings: orderSettings, cart: [cartItem],
        orders: state.orders, session: state.session });
    await flush();
    assert.equal(reopened.el('checkoutRetry').hidden, false);
    await reopened.el('checkoutRetry').events.click();
    await flush();
    assert.equal(orderCount(reopened), 1);
    assert.match(reopened.el('checkoutConfirmation').textContent, /registrado/);
    assert.equal(reopened.el('cartCount').textContent, 0);
});

test('lets the customer retry only after an uncommitted attempt is closed', async () => {
    const state = await readyCheckout();
    state.offline();
    await submitOrder(state);
    assert.equal(orderCount(state), 0);
    assert.equal(state.el('cartCount').textContent, 2);
    assert.equal(state.el('checkout').disabled, true);
    state.online();
    await state.el('checkoutRetry').events.click();
    assert.equal(orderCount(state), 0);
    assert.equal(state.el('checkout').disabled, false);
    await submitOrder(state);
    assert.equal(orderCount(state), 1);
    assert.equal([...state.orders].filter(([path, item]) => path.startsWith('recibos/') && item.estado === 'cancelado').length, 1);
});

test('lowers variant stock once on admin confirmation and restores it once on cancellation', async () => {
    const product = { ...shirt, estoque: 3, variantes: [
        { id: 'p', nome: 'P', estoque: 1 }, { id: 'm', nome: 'M', estoque: 2 }
    ] };
    const state = boot({ products: [product], settings: orderSettings });
    const order = {
        codigo: 'ABCD12345678', tentativa: 'a'.repeat(32), tipo: 'retirada', retirada, pagamento: 'Pix',
        cliente: { nome: 'Pessoa', telefone: '85999001234' }, total: 46.25,
        itens: [{ id: 'shirt', vid: 'p', qtd: 1, preco: 50 }]
    };
    state.retryNextTransaction();
    await Promise.all([state.api.criar(order), state.api.criar(order)]);
    assert.equal(state.product('shirt').estoque, 3);
    assert.deepEqual(state.product('shirt').variantes.map(item => item.estoque), [1, 2]);
    assert.equal(orderCount(state), 1);
    await assert.rejects(state.api.atualizarStatus(order.codigo, 'enviado'), /Confirme o pedido/);
    await Promise.all([state.api.atualizarStatus(order.codigo, 'confirmado'), state.api.atualizarStatus(order.codigo, 'confirmado')]);
    assert.equal(state.product('shirt').estoque, 2);
    assert.deepEqual(state.product('shirt').variantes.map(item => item.estoque), [0, 2]);
    await Promise.all([state.api.atualizarStatus(order.codigo, 'cancelado'), state.api.atualizarStatus(order.codigo, 'cancelado')]);
    assert.equal(state.product('shirt').estoque, 3);
    assert.deepEqual(state.product('shirt').variantes.map(item => item.estoque), [1, 2]);
    assert.equal(state.orders.get('acompanhamento/' + order.codigo).status, 'cancelado');
    assert.equal(state.orders.has('reservasEstoque/' + order.tentativa), false);
    assert.deepEqual([...state.orders].filter(([path]) => path.startsWith('movimentos/')).map(([, movimento]) => movimento.qtd), [-1, 1]);
});

test('confirmed catalog orders create one receivable and preserve recorded payments after cancellation', async () => {
    const state = await readyCheckout();
    await submitOrder(state);
    const pedido = [...state.orders].find(([path]) => path.startsWith('pedidos/'))[1];
    const id = 'pedido-site-' + pedido.codigo;
    const conta = () => state.orders.get('contas/' + id);
    assert.equal(conta(), undefined);
    await Promise.all([state.api.atualizarStatus(pedido.codigo, 'confirmado'),
        state.api.atualizarStatus(pedido.codigo, 'confirmado')]);
    assert.equal(conta().status, 'pendente');
    assert.equal(conta().valor, pedido.total);
    assert.equal([...state.orders.keys()].filter(path => path.startsWith('contas/')).length, 1);
    await state.finance.atualizarVinculada(id, { status: 'pago', valorPago: pedido.total, pagoEm: '2026-12-09' });
    await state.api.atualizarStatus(pedido.codigo, 'cancelado');
    assert.equal(conta().status, 'pago');
    assert.equal(state.product('shirt').estoque, 4);
    await state.finance.atualizarVinculada(id, { status: 'pendente', valorPago: null, pagoEm: null });
    assert.equal(conta(), undefined);
});

test('an existing confirmed order can generate its receivable explicitly', async () => {
    const codigo = 'ABCD12345678';
    const orders = new Map([['pedidos/' + codigo, { codigo, status: 'confirmado', total: 75 }]]);
    const state = boot({ orders });
    const conta = () => orders.get('contas/pedido-site-' + codigo);
    assert.equal(conta(), undefined);
    await Promise.all([state.api.gerarConta(codigo), state.api.gerarConta(codigo)]);
    assert.equal(conta().valor, 75);
    assert.equal(orders.size, 2);
    await state.api.excluir(codigo);
    assert.equal(conta(), undefined);
});

test('rejects unavailable items and only confirms one of two orders for the last unit', async () => {
    const state = boot({ products: [{ ...shirt, estoque: 1 }, { ...shirt, id: 'other', estoque: 0 }], settings: orderSettings });
    const order = {
        codigo: 'ABCD12345678', tentativa: 'a'.repeat(32), tipo: 'retirada', retirada, pagamento: 'Pix',
        cliente: { nome: 'Pessoa', telefone: '85999001234' }, total: 46.25,
        itens: [{ id: 'shirt', vid: '', qtd: 1, preco: 50 }]
    };
    const incomplete = { ...order, total: 92.5, itens: [...order.itens, { id: 'other', vid: '', qtd: 1, preco: 50 }] };
    await assert.rejects(state.api.criar(incomplete), { code: 'pedido-invalido' });
    assert.equal(state.orders.size, 0);
    assert.equal(state.product('shirt').estoque, 1);
    const otherOrder = { ...order, codigo: 'DEFG12345678', tentativa: 'b'.repeat(32) };
    await Promise.all([state.api.criar(order), state.api.criar(otherOrder)]);
    assert.equal(state.product('shirt').estoque, 1);
    const results = await Promise.allSettled([state.api.atualizarStatus(order.codigo, 'confirmado'),
        state.api.atualizarStatus(otherOrder.codigo, 'confirmado')]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.match(results.find(result => result.status === 'rejected').reason.message, /Estoque insuficiente/);
    assert.equal(orderCount(state), 2);
    assert.equal(state.product('shirt').estoque, 0);
});

test('the catalog updates both top notices while keeping the Pix rate tied to payment settings', async () => {
    const { el, publish } = boot();
    await flush();
    assert.match(el('topNoticeText').textContent ?? '', /Peças feitas com carinho/);
    assert.equal(el('topNotices').hidden, false);

    const settings = { avisoTopo: 'Frete local disponível', avisoPixTopo: 'Economize {desconto} no Pix', pixDesconto: 6.25 };
    publish('geral', [settings]);
    assert.equal(el('topNoticeText').textContent, 'Frete local disponível');
    assert.equal(el('pixPromoLabel').textContent, 'Economize 6,25% no Pix');
    assert.equal(el('topNoticeSeparator').hidden, false);

    publish('geral', [{ ...settings, avisoTopo: '   ' }]);
    assert.equal(el('topNoticeText').hidden, true);
    assert.equal(el('topNoticeSeparator').hidden, true);
    assert.equal(el('topNotices').hidden, false);

    publish('geral', [{ ...settings, avisoTopo: '', pagamentos: { pix: false } }]);
    assert.equal(el('topNotices').hidden, true);

    publish('geral', [{ ...settings, avisoPixTopo: '' }]);
    assert.equal(el('topNotices').hidden, false);
    assert.equal(el('pixPromo').hidden, true);
    assert.equal(el('faqPix').hidden, false);
});

test('catalog shows public contact details and updates location and visibility without a reload', async () => {
    const settings = {
        telefone: '(85) 3333-4444',
        email: 'loja@example.com',
        instagram: '@leme.loja',
        facebook: 'facebook.com/leme.loja',
        endereco: 'Rua do Sol, 21, Fortaleza',
        horario: 'Seg a sáb, 9h às 17h',
        tituloContato: 'Atendimento',
        tituloLocalizacao: 'Visite a loja',
        textoContato: 'Fale com a nossa equipe.'
    };
    const { el, publish } = boot({ settings });
    await flush();
    assert.equal(el('storeInfo').hidden, false);
    assert.equal(el('storeContactTitle').textContent, settings.tituloContato);
    assert.equal(el('storeContactText').textContent, settings.textoContato);
    assert.equal(el('storeLocationTitle').textContent, settings.tituloLocalizacao);
    assert.equal(el('storeAddress').textContent, settings.endereco);
    assert.equal(el('storeHours').textContent, settings.horario);
    assert.deepEqual(el('storeContactLinks').children.map(item => item.children[0].href), [
        'https://wa.me/5585999990000', 'tel:8533334444', 'mailto:loja@example.com',
        'https://www.instagram.com/leme.loja', 'https://facebook.com/leme.loja'
    ]);
    assert.equal(new URL(el('storeMap').src).searchParams.get('q'), settings.endereco);

    publish('geral', [{ ...settings, mostrarContato: false, mostrarMapa: false, endereco: 'Rua da Praia, 10' }]);
    assert.equal(el('storeContact').hidden, true);
    assert.equal(el('storeLocation').hidden, false);
    assert.equal(el('storeAddress').textContent, 'Rua da Praia, 10');
    assert.equal(el('storeMap').hidden, true);
    assert.equal(el('storeMap').src, undefined);

    publish('geral', [{ ...settings, endereco: 'Rua da Praia, 10', mostrarMapa: true }]);
    assert.equal(el('storeMap').hidden, false);
    assert.equal(new URL(el('storeMapLink').href).searchParams.get('query'), 'Rua da Praia, 10');

    publish('geral', [{ ...settings, endereco: '', mostrarLocalizacao: false,
        instagram: 'javascript:alert(1)', facebook: 'https://facebook.com.example.com/leme' }]);
    assert.equal(el('storeLocation').hidden, true);
    assert.equal(el('storeContact').hidden, false);
    assert.equal(el('storeContactLinks').children.length, 2);

    publish('geral', [{ whatsapp: '' }]);
    assert.equal(el('storeInfo').hidden, true);
    assert.equal(el('storeInfoLink').hidden, true);
});
