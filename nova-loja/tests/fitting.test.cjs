const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

test('the fitting preview and editor share the side, and presets update only that side', async () => {
    const nodes = new Map();
    const element = (dataset = {}) => ({
        dataset, hidden: false, classList: { toggle() {} }, attributes: new Map(),
        setAttribute(name, value) { this.attributes.set(name, value); },
        addEventListener() {}
    });
    const el = id => {
        if (!nodes.has(id)) nodes.set(id, element());
        return nodes.get(id);
    };
    const sides = ['front', 'back', 'front', 'back'].map(artSide => element({ artSide }));
    const [chest, center, upper] = ['chest', 'center', 'upper'].map(printPosition => element({ printPosition }));
    const black = element({ color: 'Preto' });
    const oversized = element({ model: 'Oversized' });
    const drawn = [];
    const rendered = [];
    const drawingContext = (positions, images) => ({
        fillRect() {}, save() {}, restore() {}, rotate() {}, fillText() {},
        translate(x, y) { positions.push([x, y]); },
        drawImage(img, ...args) { if (img.src.startsWith('blob:')) images.push(args); }
    });
    el('stage').getContext = () => drawingContext(drawn, rendered);
    const exported = [];
    let download = '';
    const document = {
        getElementById: el,
        querySelectorAll(selector) {
            if (selector === '[data-art-side]') return sides;
            if (selector === '[data-print-position]') return [chest, center, upper];
            if (selector === '#colors button') return [black];
            if (selector === '#models button') return [oversized];
            return [];
        },
        createElement(tag) {
            if (tag === 'canvas') {
                return {
                    getContext(_type, options) {
                        if (!options?.willReadFrequently) return drawingContext([], exported);
                        let src;
                        return {
                            drawImage(img) { src = img.src; },
                            getImageData(_x, _y, width, height) {
                                const data = new Uint8ClampedArray(width * height * 4);
                                if (src !== 'blob:vazia.png') {
                                    for (let y = 0; y < height; y++) {
                                        for (let x = 0; x < width; x++) {
                                            if (src === 'blob:margens.png' && (x < 35 || x >= 85 || y < 10 || y >= 40)) continue;
                                            data[(y * width + x) * 4 + 3] = 255;
                                        }
                                    }
                                }
                                return { data };
                            }
                        };
                    },
                    toBlob: callback => callback({})
                };
            }
            return { click() { download = this.download; } };
        }
    };
    let clears = 0;
    let splashCloses = 0;
    let finishBackground;
    class ImageFixture {
        naturalHeight = 100;
        naturalWidth = 100;
        get src() { return this.path; }
        set src(path) {
            this.path = path;
            if (path === 'blob:alta.png') this.naturalHeight = 400;
            if (path === 'assets/fundo-loja-leme.jpg') finishBackground = () => this.onerror();
            else queueMicrotask(() => this.onload());
        }
    }
    const context = vm.createContext({
        document,
        window: {
            LEME_CONTACT: { clearLink() { clears++; } },
            Splash: { fechar() { splashCloses++; } }
        },
        Image: ImageFixture,
        URL: { createObjectURL: file => 'blob:' + (file.name ?? 'png'), revokeObjectURL() {} },
        setTimeout() {}
    });
    vm.runInContext(readFileSync(require.resolve('../../provador.js'), 'utf8'), context);
    const flush = () => new Promise(resolve => setImmediate(resolve));
    const upload = async name => {
        el('artFile').onchange({ target: { files: [{ name, type: 'image/png', size: 50 }] } });
        await flush();
    };
    await flush();
    assert.equal(el('stage').attributes.get('aria-busy'), 'false');
    assert.equal(splashCloses, 0);
    finishBackground();
    await flush();
    assert.equal(splashCloses, 1, 'optional background errors still reveal the provador');
    assert.equal(el('artPosition').disabled, true);
    await upload('frente.png');
    chest.onclick();
    assert.equal(chest.attributes.get('aria-pressed'), 'true');
    assert.equal(el('artWidth').value, 8);
    assert.match(el('xLabel').textContent, /direita/);
    const frontPosition = drawn.at(-1);
    const previousClears = clears;

    sides[3].onclick();
    assert.equal(sides[1].attributes.get('aria-pressed'), 'true');
    assert.match(el('viewInfo').textContent, /Costas/);
    assert.equal(chest.hidden, true);
    assert.equal(upper.hidden, false);
    assert.equal(center.textContent, 'Centro das costas');
    assert.equal(el('artPosition').disabled, true);
    await upload('costas.png');
    upper.onclick();
    assert.equal(el('artWidth').value, 15);
    assert.match(el('yLabel').textContent, /para cima/);
    assert.ok(clears > previousClears);
    el('artRotation').oninput({ target: { value: '10' } });
    assert.equal(upper.attributes.get('aria-pressed'), 'false');

    center.onclick();
    assert.deepEqual(drawn.at(-1), [449, 435]);
    black.onclick();
    await flush();
    assert.deepEqual(drawn.at(-1), [376, 435]);
    assert.equal(center.attributes.get('aria-pressed'), 'true');
    oversized.onclick();
    await flush();
    assert.deepEqual(drawn.at(-1), [382, 455]);
    upper.onclick();
    assert.deepEqual(drawn.at(-1), [382, 345]);

    sides[0].onclick();
    await flush();
    assert.equal(sides[2].attributes.get('aria-pressed'), 'true');
    assert.equal(chest.attributes.get('aria-pressed'), 'true');
    assert.equal(upper.hidden, true);
    assert.equal(el('fileName').textContent, 'frente.png');
    assert.deepEqual(drawn.at(-1), frontPosition);

    sides[1].onclick();
    await flush();
    await upload('alta.png');
    assert.deepEqual(rendered.at(-1).slice(-2), [121, 484]);
    assert.deepEqual(drawn.at(-1), [382, 468]);
    assert.match(el('printFitStatus').textContent, /ajustada/);
    await el('download').onclick();
    assert.deepEqual(exported.at(-1).slice(-2), [121, 484]);
    assert.match(download, /frente-e-costas/);
    await upload('costas.png');
    el('artWidth').oninput({ target: { value: '34' } });
    assert.deepEqual(rendered.at(-1).slice(-2), [316, 316]);
    assert.equal(drawn.at(-1)[0], 382);

    await upload('margens.png');
    assert.deepEqual(rendered.at(-1).slice(0, 4), [35, 10, 50, 30]);
    assert.deepEqual(rendered.at(-1).slice(-2), [275, 165]);
    assert.deepEqual(drawn.at(-1), [382, 455]);
    await el('download').onclick();
    assert.deepEqual(exported.at(-1).slice(0, 4), [35, 10, 50, 30]);
    await upload('vazia.png');
    assert.match(el('artStatus').textContent, /totalmente transparente/);
    assert.equal(el('fileName').textContent, 'margens.png');
    assert.equal(splashCloses, 1, 'changing sides and colors does not restart the opening screen');
});

test('an opted-in opening screen shows immediately and closes on timeout', () => {
    const classes = new Set();
    const timers = new Map();
    let removed = false;
    const splash = {
        hidden: true,
        hasAttribute: name => name === 'data-show-on-load',
        classList: { add: name => classes.add(name), contains: name => classes.has(name) },
        remove() { removed = true; }
    };
    const window = {};
    vm.runInNewContext(readFileSync(require.resolve('../js/splash.js'), 'utf8'), {
        window,
        document: { getElementById: () => removed ? null : splash },
        setTimeout(callback, delay) { timers.set(delay, callback); }
    });
    assert.equal(splash.hidden, false);
    timers.get(10000)();
    assert.ok(classes.has('saindo'));
    timers.get(600)();
    assert.equal(removed, true);
});
