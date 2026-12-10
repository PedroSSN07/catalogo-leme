const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { before, after, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, getDocs, collection, writeBatch, updateDoc, deleteDoc } = require('firebase/firestore');
const firebaseCompat = require('firebase/compat/app');
require('firebase/compat/firestore');
let env, db, admin;
const code = 'AB123456CD';
const token = 'a'.repeat(32);
const pickupDay = new Date(Date.now() + 21 * 60 * 60 * 1000);
if (pickupDay.getUTCDay() === 0) pickupDay.setUTCDate(pickupDay.getUTCDate() + 1);
const retirada = pickupDay.toISOString().slice(0, 10) + ' 09:00';
const summary = () => ({ codigo: code, status: 'novo', tipo: 'retirada', criadoEm: '2026-11-04T12:00:00.000Z', atualizadoEm: '2026-11-04T12:00:00.000Z', total: 25, itens: [{ nome: 'Produto', qtd: 1 }] });
function order(s = summary()) { return { ...s, tentativa: token, cliente: { nome: 'Pessoa privada', telefone: '00000000' }, resumo: s }; }
function create({ s = summary(), p = order(s), r = { codigo: code, tentativa: token, estado: 'registrado' }, omit = '', writer = admin } = {}) {
  const batch = writeBatch(writer);
  if (omit !== 'pedidos') batch.set(doc(writer, 'pedidos', code), p);
  if (omit !== 'acompanhamento') batch.set(doc(writer, 'acompanhamento', code), s);
  if (omit !== 'recibos') batch.set(doc(writer, 'recibos', code), r);
  return batch.commit();
}
function applicationApi(firestore) {
  const window = { firebaseConfig: { apiKey: 'emulator-only' } };
  const sdk = { initializeApp() {}, firestore: Object.assign(() => firestore, { FieldValue: firebaseCompat.firestore.FieldValue }) };
  // Keep objects in the SDK's realm: Firestore rejects VM-created Object prototypes.
  for (const file of ['db.js', 'recebimento.js', 'pedidos.js']) {
    new Function('window', 'firebase', readFileSync(resolve(__dirname, '../../js', file), 'utf8'))(window, sdk);
  }
  return { ...window.DB.pedidos, movimentos: window.DB.movimentos, fretes: window.DB.fretes };
}
before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Run through npm test; never connect to production');
  const rules = readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8');
  env = await initializeTestEnvironment({ projectId: 'demo-leme-contract', firestore: { rules } });
  db = env.unauthenticatedContext().firestore();
  admin = env.authenticatedContext('admin', { email: 'admin@leme.test' }).firestore();
});
async function resetDatabase() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(context =>
    setDoc(doc(context.firestore(), 'administradores', 'admin'), { papel: 'admin' }));
}
beforeEach(resetDatabase);
after(async () => { if (env) await env.cleanup(); });
test('admin membership follows the UID and can only be managed outside the client', async () => {
  const member = doc(admin, 'administradores', 'admin');
  const outsider = env.authenticatedContext('other', { email: 'admin@leme.test' }).firestore();
  const changedEmail = env.authenticatedContext('admin', { email: 'new-address@leme.test' }).firestore();
  await assertSucceeds(getDocs(collection(changedEmail, 'pedidos')));
  await assertFails(getDocs(collection(outsider, 'pedidos')));
  await assertFails(getDoc(member));
  await assertFails(setDoc(doc(admin, 'administradores', 'other'), { papel: 'admin' }));
  await assertFails(setDoc(doc(outsider, 'administradores', 'other'), { papel: 'admin' }));
  await env.withSecurityRulesDisabled(context => deleteDoc(doc(context.firestore(), 'administradores', 'admin')));
  await assertFails(getDocs(collection(admin, 'pedidos')));
});
test('application DB reconciles registered receipts and closes abandoned attempts', async () => {
  const api = applicationApi(db);
  assert.equal((await api.verificar(code, token)).estado, 'ausente');
  await assertSucceeds(create());
  assert.equal((await api.verificar(code, token)).estado, 'registrado');
  await assert.rejects(api.verificar(code, 'b'.repeat(32)), /Conflito/);
  assert.equal((await api.cancelarTentativa(code, token)).estado, 'registrado');
  const publicData = (await getDoc(doc(db, 'acompanhamento', code))).data();
  assert.equal('nome' in publicData, false);
  const cancelled = 'AA0011223344';
  assert.equal((await api.cancelarTentativa(cancelled, token)).estado, 'cancelado');
  assert.equal((await api.verificar(cancelled, token)).estado, 'cancelado');
  assert.equal((await getDoc(doc(admin, 'pedidos', cancelled))).exists(), false);
});
test('authenticated status changes restore reserved stock exactly once', async () => {
  await assertSucceeds(setDoc(doc(admin, 'produtos', 'produto'), { nome: 'Produto', estoque: 0 }));
  await assertSucceeds(create({ p: { ...order(), estoqueBaixado: true, estoqueNaCriacao: true,
    itens: [{ id: 'produto', vid: '', nome: 'Produto', qtd: 1 }] } }));
  const api = applicationApi(admin);
  await api.atualizarStatus(code, 'confirmado');
  assert.equal((await getDoc(doc(admin, 'produtos', 'produto'))).data().estoque, 0);
  const conta = doc(admin, 'contas', 'pedido-site-' + code);
  assert.equal((await getDoc(conta)).data().status, 'pendente');
  assert.equal((await getDoc(conta)).data().valor, 25);
  await assertFails(getDoc(doc(db, 'contas', 'pedido-site-' + code)));
  await Promise.all([api.atualizarStatus(code, 'cancelado'), api.atualizarStatus(code, 'cancelado')]);
  assert.equal((await getDoc(doc(admin, 'produtos', 'produto'))).data().estoque, 1);
  assert.equal((await getDocs(collection(admin, 'movimentos'))).size, 1);
  assert.equal((await getDoc(doc(db, 'acompanhamento', code))).data().status, 'cancelado');
  assert.equal((await getDoc(conta)).exists(), false);
});
test('checkout registers the maximum of distinct products and admin confirmation lowers stock', async () => {
  const api = applicationApi(db);
  const lista = Array.from({ length: api.limiteItens }, (_, i) => ({
    id: 'produto-' + i, vid: 'v', qtd: 1, preco: 25
  }));
  await setDoc(doc(admin, 'configuracoes', 'geral'), { pagamentos: { pix: true }, pixDesconto: 7.5 });
  await Promise.all(lista.map(item => setDoc(doc(admin, 'produtos', item.id), {
    nome: item.id, preco: item.preco, estoque: 1, variantes: [{ id: 'v', nome: 'Variação', estoque: 1 }]
  })));
  const entrada = { codigo: 'SPARK1234567', tentativa: token, tipo: 'retirada', retirada, pagamento: 'Pix',
    cliente: { nome: 'Cliente', telefone: '85999990000' }, endereco: '',
    total: Math.round(2500 * lista.length * .925) / 100, itens: lista };
  await assert.rejects(api.criar({ ...entrada, itens: [...lista, lista[0]] }), { code: 'pedido-invalido' });
  assert.equal(await api.criar(entrada), entrada.codigo);
  assert.equal(await api.criar(entrada), entrada.codigo);
  await Promise.all(lista.map(async item => assert.equal((await getDoc(doc(db, 'produtos', item.id))).data().estoque, 1)));
  await assertFails(getDoc(doc(db, 'reservasEstoque', token)));
  assert.equal((await getDoc(doc(admin, 'reservasEstoque', token))).exists(), false);
  assert.equal((await getDoc(doc(db, 'acompanhamento', entrada.codigo))).data().itens.length, api.limiteItens);
  const adminApi = applicationApi(admin);
  await assertFails(api.atualizarStatus(entrada.codigo, 'confirmado'));
  await adminApi.atualizarStatus(entrada.codigo, 'confirmado');
  await Promise.all(lista.map(async item => assert.equal((await getDoc(doc(db, 'produtos', item.id))).data().estoque, 0)));
  const historico = await adminApi.movimentos.listarEntre('criadoEm', '2000', '2100');
  assert.equal(historico.length, lista.length);
  assert.ok(historico.every(m => m.tipo === 'pedido_site' && m.qtd === -1 && m.antes === 1 && m.depois === 0));
});
test('admin confirmation lowers the maximum of product variations and preserves other variant data', async () => {
  const api = applicationApi(db);
  const ref = doc(admin, 'produtos', 'camisa');
  const variantes = Array.from({ length: api.limiteItens + 1 }, (_, i) => ({
    id: 'v-' + i, nome: 'Variação ' + i, estoque: 1, codigo: 'SKU-' + i
  }));
  await setDoc(ref, { nome: 'Camisa', preco: 40, estoque: variantes.length, variantes });
  const entrada = { codigo: 'SPARK7654321', tentativa: token, tipo: 'retirada', retirada, pagamento: 'Pix',
    cliente: { nome: 'Cliente', telefone: '85999990000' }, endereco: '', total: 40 * api.limiteItens,
    itens: variantes.slice(0, -1).map(variacao => ({ id: 'camisa', vid: variacao.id, qtd: 1, preco: 40 })) };
  await api.criar(entrada);
  assert.deepEqual((await getDoc(ref)).data().variantes, variantes);
  await applicationApi(admin).atualizarStatus(entrada.codigo, 'confirmado');
  const produto = (await getDoc(ref)).data();
  assert.equal(produto.estoque, 1);
  assert.deepEqual(produto.variantes, variantes.map((v, i) => ({ ...v, estoque: i < api.limiteItens ? 0 : 1 })));
});
test('two pending orders for the last unit can be registered, but only one is confirmed', async () => {
  const api = applicationApi(db);
  const ref = doc(admin, 'produtos', 'camisa');
  await setDoc(ref, { nome: 'Camisa', preco: 40, estoque: 1 });
  const pedido = { codigo: 'SPARK0000001', tentativa: token, tipo: 'retirada', retirada, pagamento: 'Pix',
    cliente: { nome: 'Cliente', telefone: '85999990000' }, endereco: '', total: 40,
    itens: [{ id: 'camisa', vid: '', qtd: 1, preco: 40 }] };
  const concorrente = { ...pedido, codigo: 'SPARK0000002', tentativa: 'b'.repeat(32) };
  await Promise.all([api.criar(pedido), api.criar(concorrente)]);
  assert.equal((await getDoc(ref)).data().estoque, 1);
  const adminApi = applicationApi(admin);
  const resultados = await Promise.allSettled([adminApi.atualizarStatus(pedido.codigo, 'confirmado'),
    adminApi.atualizarStatus(concorrente.codigo, 'confirmado')]);
  assert.equal(resultados.filter(item => item.status === 'fulfilled').length, 1);
  assert.match(resultados.find(item => item.status === 'rejected').reason.message, /Estoque insuficiente/);
  assert.equal((await getDoc(ref)).data().estoque, 0);
  assert.equal((await getDocs(collection(admin, 'pedidos'))).size, 2);
  assert.equal((await getDocs(collection(admin, 'reservasEstoque'))).size, 0);
});
test('Spark delivery uses active region rates, the minimum and free shipping before Pix', async () => {
  const api = applicationApi(db);
  const adminApi = applicationApi(admin);
  await setDoc(doc(admin, 'produtos', 'camisa'), { nome: 'Camisa', preco: 50, estoque: 6 });
  const config = doc(admin, 'configuracoes', 'geral');
  await setDoc(config, { pedidoMinimo: 110, taxaEntrega: 10, freteGratisAcima: 150, pixDesconto: 10 });
  const legacy = doc(admin, 'fretes', 'centro');
  await setDoc(legacy, { nome: 'Centro', valor: 18, prazo: '2 dias', ativo: true });
  await adminApi.fretes.inicializar();
  const politica = doc(db, 'configuracoes', 'fretes');
  assert.equal((await getDoc(politica)).data().regioes.centro.valor, 18);
  const pedido = { codigo: 'SPARK0000003', tentativa: token, tipo: 'entrega', pagamento: 'Pix',
    cliente: { nome: 'Cliente', telefone: '85999990000' }, endereco: 'Rua de teste, 1',
    regiaoId: 'centro', total: 108, itens: [{ id: 'camisa', vid: '', qtd: 2, preco: 50 }] };
  await assert.rejects(api.criar(pedido), /valor mínimo/);
  await updateDoc(config, { pedidoMinimo: 100 });
  await api.criar(pedido);
  const salvo = (await getDoc(doc(admin, 'pedidos', pedido.codigo))).data();
  assert.deepEqual([salvo.subtotal, salvo.desconto, salvo.frete, salvo.total, salvo.regiao], [100, 10, 18, 108, 'Centro']);

  await updateDoc(config, { freteGratisAcima: 100 });
  const gratis = { ...pedido, codigo: 'SPARK0000004', tentativa: 'b'.repeat(32), total: 90 };
  await api.criar(gratis);
  assert.equal((await getDoc(doc(admin, 'pedidos', gratis.codigo))).data().frete, 0);
  await adminApi.fretes.remover('centro');
  assert.deepEqual((await getDoc(politica)).data().regioes, {});
  await updateDoc(config, { freteGratisAcima: 0 });
  const padrao = { ...pedido, codigo: 'SPARK0000005', tentativa: 'c'.repeat(32), regiaoId: '', total: 100 };
  await api.criar(padrao);
  assert.equal((await getDoc(doc(admin, 'pedidos', padrao.codigo))).data().frete, 10);
});
test('Spark rules keep stock writes restricted to admins after a public checkout', async () => {
  const api = applicationApi(db);
  const ref = doc(admin, 'produtos', 'camisa');
  await setDoc(ref, { nome: 'Camisa', preco: 40, estoque: 1 });
  const pedido = { codigo: 'SPARK0000001', tentativa: token, tipo: 'retirada', retirada, pagamento: 'Pix',
    cliente: { nome: 'Cliente', telefone: '85999990000' }, endereco: '', total: 40,
    itens: [{ id: 'camisa', vid: '', qtd: 1, preco: 40 }] };
  await assertSucceeds(api.criar(pedido));
  await assertFails(updateDoc(doc(db, 'produtos', 'camisa'), { estoque: 0 }));
  assert.deepEqual((await getDoc(ref)).data(), { nome: 'Camisa', preco: 40, estoque: 1 });
  assert.equal((await getDocs(collection(admin, 'pedidos'))).size, 1);
});
test('Spark validates coupons with Pix and shipping across the largest cart', async () => {
  const api = applicationApi(db);
  const itens = Array.from({ length: api.limiteItens }, (_, i) => ({ id: 'produto-' + i, vid: '', qtd: 1, preco: 25 }));
  const cupom = doc(admin, 'cupons', 'promo');
  await Promise.all([
    setDoc(doc(admin, 'configuracoes', 'geral'), { pedidoMinimo: 100, pixDesconto: 7.5, taxaEntrega: 18, freteGratisAcima: 100 }),
    setDoc(doc(admin, 'configuracoes', 'fretes'), { regioes: {} }),
    setDoc(cupom, { codigo: 'LEME20', tipo: 'fixo', valor: 20, minimo: 101, ativo: true }),
    ...itens.map(item => setDoc(doc(admin, 'produtos', item.id), { nome: item.id, preco: item.preco, estoque: 2 }))
  ]);
  const pedido = { codigo: 'CUPOM1234567', tentativa: token, tipo: 'entrega', pagamento: 'Pix',
    cliente: { nome: 'Cliente', telefone: '85999990000' }, endereco: 'Rua de teste, 1',
    cupom: 'LEME20', cupomId: 'promo', total: 74, itens };
  await assert.rejects(api.criar(pedido), /cupom mudou/);
  await updateDoc(cupom, { minimo: 100, ativo: false });
  await assert.rejects(api.criar(pedido), /cupom mudou/);
  await updateDoc(cupom, { ativo: true });

  const adulterado = applicationApi({
    collection: db.collection.bind(db),
    runTransaction: run => db.runTransaction(tx => run({
      get: tx.get.bind(tx), update: tx.update.bind(tx),
      set: (ref, value) => tx.set(ref, ref.parent.id === 'pedidos' ? { ...value, descontoCupom: 21 } : value)
    }))
  });
  await assertFails(adulterado.criar(pedido));
  assert.equal((await getDoc(doc(db, 'produtos', itens[0].id))).data().estoque, 2);
  await api.criar(pedido);
  const salvo = (await getDoc(doc(admin, 'pedidos', pedido.codigo))).data();
  assert.deepEqual([salvo.cupom, salvo.descontoCupom, salvo.descontoPix, salvo.desconto, salvo.frete, salvo.total],
    ['LEME20', 20, 6, 26, 0, 74]);
  const resumo = (await getDoc(doc(db, 'acompanhamento', pedido.codigo))).data();
  assert.equal(resumo.total, 74);
  assert.equal(Object.hasOwn(resumo, 'cupom'), false);

  await updateDoc(cupom, { tipo: 'percentual', valor: 12.5 });
  const percentual = { ...pedido, codigo: 'CUPOM1234568', tentativa: 'b'.repeat(32), tipo: 'retirada', endereco: '',
    retirada, pagamento: 'Dinheiro', total: 87.5 };
  await assert.rejects(api.criar({ ...percentual, troco: 87 }), /valor para troco/);
  await assert.rejects(api.criar({ ...percentual, pagamento: 'Cartão de crédito', troco: 100 }), /valor para troco/);
  await api.criar({ ...percentual, troco: 100.5 });
  const pedidoDinheiro = (await getDoc(doc(admin, 'pedidos', percentual.codigo))).data();
  assert.equal(pedidoDinheiro.descontoCupom, 12.5);
  assert.equal(pedidoDinheiro.troco, 100.5);
  assert.equal(Object.hasOwn(pedidoDinheiro.resumo, 'troco'), false);
});

test('blocks direct anonymous checkout writes and preserves public tracking reads', async () => {
  await assertFails(create({ writer: db }));
  await assertFails(setDoc(doc(db, 'produtos', 'p'), { estoque: 0 }));
  await assertSucceeds(create());
  assert.deepEqual((await assertSucceeds(getDoc(doc(db, 'acompanhamento', code)))).data(), summary());
  await assertSucceeds(getDoc(doc(db, 'recibos', code)));
  await assertFails(getDoc(doc(db, 'pedidos', code)));
  for (const name of ['pedidos', 'acompanhamento', 'recibos']) await assertFails(getDocs(collection(db, name)));
});
test('each orphan/partial batch is rejected atomically', async () => {
  for (const omit of ['pedidos', 'acompanhamento', 'recibos']) await assertFails(create({ omit }));
  assert.equal((await getDoc(doc(db, 'recibos', code))).exists(), false);
});
test('public PII, nested extra keys and malformed types are rejected', async () => {
  for (const mutation of [ { nome: 'Pessoa' }, { telefone: '123' }, { total: '25' }, { itens: [{ nome: 'Produto', qtd: 1, cliente: 'Pessoa' }] }, { itens: [{ nome: 'Produto', qtd: '1' }] }, { itens: [{ nome: 123, qtd: 1 }] } ]) {
    const s = { ...summary(), ...mutation };
    await assertFails(create({ s }));
  }
});
test('validates final item of maximum list and rejects oversized list', async () => {
  const s = summary(); s.itens = Array.from({ length: 50 }, (_, i) => ({ nome: 'Produto ' + i, qtd: i + 1 }));
  await assertSucceeds(create({ s }));
  await resetDatabase();
  s.itens[49].telefone = 'private'; await assertFails(create({ s }));
  delete s.itens[49].telefone; s.itens.push({ nome: 'Produto', qtd: 1 }); await assertFails(create({ s }));
});
test('item projection rejects empty, missing, fractional and coerced values', async () => {
  for (const itens of [[], [{}], [{ nome: 'P' }], [{ qtd: 1 }], [{ nome: null, qtd: 1 }], [{ nome: ['P'], qtd: 1 }], [{ nome: 'P', qtd: 1.5 }], [{ nome: 'P', qtd: '1' }], [{ nome: 'P', qtd: true }]]) {
    await assertFails(create({ s: { ...summary(), itens } }));
  }
});
test('mismatched summary or receipt cannot attest another order', async () => {
  await assertFails(create({ p: order({ ...summary(), total: 99 }) }));
  await assertFails(create({ r: { codigo: code, tentativa: 'b'.repeat(32), estado: 'registrado' } }));
  await assertFails(create({ r: { codigo: code, tentativa: token, estado: 'registrado', nome: 'Pessoa' } }));
});
test('concurrent submissions persist exactly once and reject overwrites', async () => {
  const results = await Promise.allSettled([create(), create()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  await assertFails(create());
  await assertFails(updateDoc(doc(db, 'acompanhamento', code), { status: 'cancelado' }));
  await assertFails(updateDoc(doc(db, 'recibos', code), { tentativa: 'b'.repeat(32) }));
});
test('administrator replaces a legacy summary, removing private fields', async () => {
  await assertSucceeds(create());
  await env.withSecurityRulesDisabled(async ctx => setDoc(doc(ctx.firestore(), 'acompanhamento', code), { ...summary(), nome: 'Legado', telefone: '123' }));
  const s = { ...summary(), status: 'confirmado' };
  const b = writeBatch(admin); b.set(doc(admin, 'pedidos', code), order(s)); b.set(doc(admin, 'acompanhamento', code), s);
  await assertSucceeds(b.commit());
  assert.deepEqual((await getDoc(doc(db, 'acompanhamento', code))).data(), s);
  await assertFails(updateDoc(doc(admin, 'acompanhamento', code), { nome: 'Pessoa' }));
});
test('cancellation tombstone prevents stale submission and cannot replace a registered receipt', async () => {
  const ref = doc(db, 'recibos', code);
  const canceled = { codigo: code, tentativa: token, estado: 'cancelado' };
  await assertSucceeds(setDoc(ref, canceled));
  await assertFails(create());
  await assertFails(deleteDoc(doc(admin, 'recibos', code)));
  await assertFails(setDoc(ref, { ...canceled, estado: 'registrado' }));
  await assertFails(setDoc(doc(admin, 'recibos', code), { ...canceled, estado: 'registrado' }));
  await resetDatabase();
  await assertSucceeds(create());
  await assertFails(setDoc(ref, canceled));
});
test('cancellation cannot coexist with order, tracking or malformed receipt', async () => {
  await assertFails(create({ r: { codigo: code, tentativa: token, estado: 'cancelado' } }));
  await assertFails(setDoc(doc(db, 'recibos', code), { codigo: code, tentativa: token, estado: 'cancelado', cliente: 'Pessoa' }));
  await assertFails(setDoc(doc(db, 'recibos', code), { codigo: code, tentativa: 'short', estado: 'cancelado' }));
});
