const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function boot(saved = {}, dark = false, blocked = false) {
  const root = { dataset: {}, lang: '', style: { colorScheme: '' } };
  const context = { document: { documentElement: root, addEventListener() {} },
    localStorage: { getItem(k) { if (blocked) throw Error('blocked'); return saved[k]; }, setItem(k,v) { if (blocked) throw Error('blocked'); saved[k] = v; } },
    matchMedia: () => ({ matches: dark, addEventListener() {} }), window: { addEventListener() {}, dispatchEvent() {} }, CustomEvent: class {}, console };
  vm.runInNewContext(fs.readFileSync(require.resolve('../js/preferences.js'), 'utf8'), context);
  return { ui: context.window.StoreUI, root, saved };
}
test('defaults to Portuguese and system theme', () => { const b = boot({}, true); assert.equal(b.root.lang, 'pt-BR'); assert.equal(b.root.dataset.theme, 'dark'); });
test('saved choices take priority over system theme', () => { const b = boot({lo_theme:'light',lo_language:'en'}, true); assert.equal(b.root.dataset.theme,'light'); assert.equal(b.root.lang,'en'); });
test('blocked storage and invalid values are safe', () => { assert.equal(boot({},false,true).root.lang,'pt-BR'); assert.equal(boot({lo_theme:'invalid',lo_language:'fr'}).root.dataset.theme,'light'); });
test('translates interface while retaining unknown content and BRL values', () => { const {ui} = boot({lo_language:'en'}); assert.equal(ui.t('Adicionar ao carrinho'),'Add to cart'); assert.equal(ui.t('3 produtos'),'3 products'); assert.equal(ui.t('Tênis Aurora'),'Tênis Aurora'); assert.equal(ui.t('R$ 129,90'),'R$ 129,90'); });
