const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const now = new Date('2026-12-09T15:00:00.000Z');
const date = now.toLocaleDateString('sv-SE');
const criadoEm = now.toISOString();
class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [criadoEm])); }
}
const item = preco => ({ id: 'p', nome: 'Produto', preco, qtd: 1 });
const pedido = (id, status, total) => ({
    id, codigo: id.toUpperCase(), status, total, criadoEm, cliente: { nome: 'Cliente' },
    pagamento: 'Pix', itens: [item(total)]
});

function boot({ vendas = [], pedidos = [], contas = [] } = {}) {
    const nodes = new Map();
    const $ = key => {
        if (!nodes.has(key)) nodes.set(key, { style: {}, innerHTML: '' });
        return nodes.get(key);
    };
    const opened = [];
    const Admin = {
        modulos: [], telas: {}, $, toast() {}, carregando() {},
        rotuloPedido: { novo: 'Novo', confirmado: 'Confirmado', cancelado: 'Cancelado' },
        verPedido: async id => { opened.push(id); }
    };
    const firestore = {
        collection: () => ({
            where() { return this; },
            limit() { return this; },
            async get() { return { empty: true }; }
        })
    };
    const document = { createElement: () => ({}), body: { appendChild() {} },
        addEventListener() {}, querySelectorAll: () => [] };
    const window = { Admin, firebaseConfig: { apiKey: 'teste' } };
    const ctx = vm.createContext({ window, document, console, Date: FixedDate,
        firebase: { initializeApp() {}, firestore: () => firestore } });
    const load = name => vm.runInContext(readFileSync(require.resolve('../js/' + name + '.js'), 'utf8'), ctx);
    load('db');
    ctx.DB = window.DB;
    Object.assign(ctx.DB, { moeda: value => 'R$ ' + value,
        vendas: { listarEntre: async () => vendas },
        pedidos: { ...ctx.DB.pedidos, listarEntre: async () => pedidos },
        contas: { listar: async () => contas },
        produtos: { listar: async () => [] }, categorias: { listar: async () => [] }, clientes: { listar: async () => [] }
    });
    for (const name of ['admin-relatorios', 'admin-pdv']) load(name);
    Admin.modulos.forEach(init => init(Admin));
    return { Admin, $, opened };
}

test('reports confirmed online sales as revenue and counts online cash only when received', async () => {
    const vendas = [{ id: 'pdv1', numero: 1, status: 'concluida', total: 40, criadoEm,
        itens: [item(40)], pagamentos: [{ forma: 'Dinheiro', valor: 10 }, { forma: 'A prazo', valor: 30 }] }];
    const pedidos = [pedido('novo', 'novo', 70), pedido('pendente', 'confirmado', 80),
        pedido('pago', 'confirmado', 90), pedido('cancelado', 'cancelado', 100)];
    const contas = [
        { tipo: 'receber', escopo: 'empresa', origem: 'site', status: 'pago', valor: 90, valorPago: 93, pagoEm: date, vencimento: date },
        { tipo: 'receber', escopo: 'empresa', origem: 'pdv', status: 'pago', valor: 30, pagoEm: date, vencimento: date },
        { tipo: 'receber', escopo: 'empresa', origem: 'site', status: 'pendente', valor: 80, vencimento: date }
    ];
    const { Admin, $ } = boot({ vendas, pedidos, contas });
    await Admin.telas.relatorios();
    const html = $('#rel-corpo').innerHTML;
    assert.ok(html.includes('<span>Receita de vendas</span><strong>R$ 210</strong>'));
    assert.ok(html.includes('<span>Entradas</span><strong>R$ 133</strong>'));
    assert.ok(html.includes('R$ 133</td>'), 'the cash-flow chart table uses the same total');
    assert.ok(html.includes('<span>A receber (em aberto)</span><strong>R$ 80</strong>'));
});

test('sales history mixes PDV and catalog orders and keeps their actions distinct', async () => {
    const vendas = [{ id: 'pdv1', numero: 1, status: 'concluida', total: 40, criadoEm,
        cliente: 'Balcão', pagamentos: [{ forma: 'Dinheiro', valor: 40 }] }];
    const pedidos = [pedido('online', 'confirmado', 80), pedido('novo', 'novo', 70), pedido('cancelado', 'cancelado', 90)];
    const { Admin, $, opened } = boot({ vendas, pedidos });
    await Admin.telas.pdv();
    $('#pdv-sub').onclick({ target: { closest: () => ({ dataset: { sub: 'vendas' } }) } });
    await new Promise(resolve => setImmediate(resolve));
    const historico = $('#pdv-corpo');
    assert.match(historico.innerHTML, /2 venda\(s\) · R\$ 120/);
    assert.match(historico.innerHTML, /#ONLINE[\s\S]+Loja online/);
    assert.match(historico.innerHTML, /data-pedido="novo"/);
    assert.match(historico.innerHTML, /data-pedido="cancelado"/);
    assert.match(historico.innerHTML, /data-ver="pdv1"/);
    await historico.onclick({ target: { closest: selector => selector === '[data-pedido]' ? { dataset: { pedido: 'online' } } : null } });
    assert.deepEqual(opened, ['online']);
});
