(() => {
    'use strict';

    const el = id => document.getElementById(id);
    const canvas = el('stage');
    const context = canvas.getContext('2d');
    const contact = window.LEME_CONTACT;
    const orderLink = el('fittingLink');
    const models = { Básica: 'basica', Oversized: 'oversized' };
    const colors = { Branco: 'branco', 'Off-white': 'offwhite', Preto: 'preto' };
    const sides = { front: 'Frente', back: 'Costas' };
    const frontPositions = {
        chest: { x: 495, y: 353, width: 88, rotation: 0 },
        center: { x: 415, y: 435, width: 275, rotation: 0 }
    };
    // Centro do tronco nas imagens das costas, nas coordenadas da prévia.
    const backCenters = {
        Básica: { Branco: 449, 'Off-white': 406, Preto: 376 },
        Oversized: { Branco: 442, 'Off-white': 408, Preto: 382 }
    };
    const freePosition = { minX: 215, maxX: 575, minY: 270, maxY: 700 };
    const widthFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
    const constrain = (value, min, max) => Math.max(min, Math.min(max, value));
    const sideButtons = document.querySelectorAll('[data-art-side]');
    const positionButtons = document.querySelectorAll('[data-print-position]');
    const files = { front: null, back: null };
    const images = new Map();
    const state = { model: 'Básica', color: 'Branco', side: 'front', art: { front: null, back: null } };
    let frame = null;
    let background = null;
    let dragging = null;
    let previewRequest = 0;

    function printPositions(side) {
        if (side === 'front') return frontPositions;
        const x = backCenters[state.model][state.color];
        const y = state.model === 'Básica' ? 435 : 455;
        return {
            center: { x, y, width: 275, rotation: 0 },
            upper: { x, y: y - 110, width: 165, rotation: 0 }
        };
    }

    function printArea(side) {
        if (side !== 'back') return null;
        const x = backCenters[state.model][state.color];
        const halfWidth = state.model === 'Básica' ? 140 : 158;
        return { left: x - halfWidth, right: x + halfWidth, top: 226, bottom: 710 };
    }

    function artLayout(art, area) {
        const ratio = art.source.height / art.source.width;
        const angle = art.rotation * Math.PI / 180;
        if (!area) {
            return { x: art.x, y: art.y, width: art.width, height: art.width * ratio, angle };
        }
        const cos = Math.abs(Math.cos(angle));
        const sin = Math.abs(Math.sin(angle));
        const horizontal = cos + ratio * sin;
        const vertical = sin + ratio * cos;
        const maxWidth = Math.min(374, (area.right - area.left) / horizontal, (area.bottom - area.top) / vertical);
        const width = Math.min(art.width, maxWidth);
        const dx = Math.min(width * horizontal, area.right - area.left) / 2;
        const dy = Math.min(width * vertical, area.bottom - area.top) / 2;
        const limits = { minX: area.left + dx, maxX: area.right - dx, minY: area.top + dy, maxY: area.bottom - dy };
        return {
            x: constrain(art.x, limits.minX, limits.maxX), y: constrain(art.y, limits.minY, limits.maxY),
            width, height: width * ratio, angle, limits, maxWidth
        };
    }

    function visibleImageArea(img, type) {
        const full = { x: 0, y: 0, width: img.naturalWidth, height: img.naturalHeight };
        if (type === 'image/jpeg') return full;

        // Analisa só uma amostra reduzida. A prévia e o PNG usam a imagem original.
        const scale = Math.min(1, 1024 / Math.max(full.width, full.height));
        const sample = document.createElement('canvas');
        const width = sample.width = Math.max(1, Math.round(full.width * scale));
        const height = sample.height = Math.max(1, Math.round(full.height * scale));
        const ctx = sample.getContext('2d', { willReadFrequently: true });
        if (!ctx) return full;
        ctx.drawImage(img, 0, 0, width, height);
        const pixels = ctx.getImageData(0, 0, width, height).data;
        let left = width, top = height, right = 0, bottom = 0;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                if (!pixels[(y * width + x) * 4 + 3]) continue;
                left = Math.min(left, x);
                right = Math.max(right, x + 1);
                top = Math.min(top, y);
                bottom = y + 1;
            }
        }
        if (!bottom) return null;
        const padding = scale < 1 ? 1 : 0;
        const x = Math.floor(Math.max(0, left - padding) * full.width / width);
        const y = Math.floor(Math.max(0, top - padding) * full.height / height);
        return {
            x, y,
            width: Math.ceil(Math.min(width, right + padding) * full.width / width) - x,
            height: Math.ceil(Math.min(height, bottom + padding) * full.height / height) - y
        };
    }

    function loadImage(path) {
        if (!images.has(path)) {
            const pending = new Promise((resolve, reject) => {
                const image = new Image();
                image.onload = () => resolve(image);
                image.onerror = () => reject(new Error('Não foi possível carregar a imagem.'));
                image.src = path;
            }).catch(error => {
                images.delete(path);
                throw error;
            });
            images.set(path, pending);
        }
        return images.get(path);
    }

    function loadShirt(model, color, side) {
        return loadImage('assets/' + models[model] + '-' + colors[color] + '-' + side + '.webp');
    }

    function paint(ctx, shirt, art, area) {
        ctx.fillStyle = '#f5efe7';
        ctx.fillRect(0, 0, 900, 900);
        if (background) ctx.drawImage(background, 0, 0, 900, 900);
        if (!shirt) return;
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,.12)';
        ctx.shadowBlur = 23;
        ctx.shadowOffsetY = 16;
        ctx.drawImage(shirt, 40, 100, 740, 740);
        ctx.restore();
        if (!art) return;
        const { x, y, width, height, angle } = artLayout(art, area);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        const source = art.source;
        ctx.drawImage(art.img, source.x, source.y, source.width, source.height, -width / 2, -height / 2, width, height);
        ctx.restore();
    }

    function draw() {
        paint(context, frame, state.art[state.side], printArea(state.side));
    }

    async function refreshPreview() {
        const request = ++previewRequest;
        frame = null;
        draw();
        el('retryPreview').hidden = true;
        el('previewStatus').textContent = 'Carregando a prévia…';
        canvas.setAttribute('aria-busy', 'true');
        try {
            const shirt = await loadShirt(state.model, state.color, state.side);
            if (request !== previewRequest) return;
            frame = shirt;
            draw();
            el('previewStatus').textContent = '';
        } catch {
            if (request !== previewRequest) return;
            el('previewStatus').textContent = 'Não foi possível carregar esta camisa.';
            el('retryPreview').hidden = false;
        } finally {
            if (request === previewRequest) canvas.setAttribute('aria-busy', 'false');
        }
    }

    function invalidateOrder() {
        contact.clearLink(orderLink);
        el('fittingStatus').textContent = '';
    }

    function setSelected(button, selected) {
        button.setAttribute('aria-pressed', String(selected));
        button.classList.toggle('selected', selected);
    }

    function syncControls() {
        const art = state.art[state.side];
        const sidePositions = printPositions(state.side);
        const center = sidePositions.center;
        const area = printArea(state.side);
        const layout = art && artLayout(art, area);
        el('viewInfo').textContent = [state.model, state.color, sides[state.side]].join(' · ');
        el('editing').textContent = state.side === 'front' ? 'Editando a frente' : 'Editando as costas';
        for (const button of sideButtons) {
            const active = button.dataset.artSide === state.side;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
        }
        for (const button of positionButtons) {
            const key = button.dataset.printPosition;
            const position = sidePositions[key];
            const selected = Boolean(art && position && Object.entries(position).every(([prop, value]) => art[prop] === value));
            button.hidden = !position;
            if (key === 'center') button.textContent = state.side === 'front' ? 'Centro da frente' : 'Centro das costas';
            setSelected(button, selected);
        }
        for (const button of document.querySelectorAll('#models button, #colors button')) {
            setSelected(button, button.dataset.model === state.model || button.dataset.color === state.color);
        }
        el('fileName').textContent = art?.name ?? 'Você pode colocar uma arte diferente em cada lado.';
        for (const id of ['removeArt', 'copyArt', 'artPosition', 'artWidth', 'artRotation']) el(id).disabled = !art;
        const width = el('artWidth');
        const maxWidth = (layout?.maxWidth ?? 374) / 11;
        width.min = area ? Math.min(1, maxWidth) : 8;
        width.max = maxWidth;
        width.step = area ? 'any' : 1;
        width.value = (layout?.width ?? 275) / 11;
        el('widthLabel').textContent = widthFormat.format(Number(width.value)) + ' cm (aprox.)';
        const fitStatus = el('printFitStatus');
        const fitNotice = area && layout && layout.width < art.width ? 'Largura ajustada para caber na área das costas.' : '';
        if (fitStatus.textContent !== fitNotice) fitStatus.textContent = fitNotice;
        el('artRotation').value = art?.rotation ?? 0;
        el('rotationLabel').textContent = el('artRotation').value + '°';
        for (const [axis, id, suffix] of [['x', 'artX', 'X'], ['y', 'artY', 'Y']]) {
            const input = el(id);
            const limits = layout?.limits ?? freePosition;
            input.min = limits['min' + suffix];
            input.max = limits['max' + suffix];
            input.step = area ? 'any' : 1;
            input.value = layout?.[axis] ?? center[axis];
            const movement = Math.round(Number(input.value) - center[axis]);
            const direction = axis === 'x'
                ? movement < 0 ? 'à esquerda' : 'à direita'
                : movement < 0 ? 'para cima' : 'para baixo';
            const text = movement ? Math.abs(movement) + ' px ' + direction : 'Centralizada';
            el(axis + 'Label').textContent = text;
            input.setAttribute('aria-valuetext', text);
        }
        const bothSides = state.art.front && state.art.back;
        el('download').textContent = bothSides ? 'Salvar frente e costas em PNG' : 'Salvar prévia em PNG';
    }

    function updateArt() {
        syncControls();
        draw();
        invalidateOrder();
    }

    function changeView(key, value) {
        if (state[key] === value) return;
        dragging = null;
        const back = state.art.back;
        const previousCenter = printPositions('back').center;
        state[key] = value;
        if (back && key !== 'side') {
            const nextCenter = printPositions('back').center;
            back.x = clamp(back.x + nextCenter.x - previousCenter.x, 215, 575);
            back.y = clamp(back.y + nextCenter.y - previousCenter.y, 270, 700);
        }
        el('artStatus').textContent = '';
        syncControls();
        invalidateOrder();
        refreshPreview();
    }

    for (const button of sideButtons) {
        button.onclick = () => changeView('side', button.dataset.artSide);
    }
    for (const button of positionButtons) {
        button.onclick = () => {
            const art = state.art[state.side];
            const position = printPositions(state.side)[button.dataset.printPosition];
            if (!art || !position) return;
            Object.assign(art, position);
            el('artStatus').textContent = 'Posição aplicada: ' + button.textContent + '.';
            updateArt();
        };
    }
    el('retryPreview').onclick = refreshPreview;
    for (const button of document.querySelectorAll('#models button')) {
        button.onclick = () => changeView('model', button.dataset.model);
    }
    for (const button of document.querySelectorAll('#colors button')) {
        button.onclick = () => changeView('color', button.dataset.color);
    }

    el('artFile').onchange = event => {
        const file = event.target.files[0];
        if (!file) return;
        const side = state.side;
        event.target.value = '';
        files[side] = null;
        const status = el('artStatus');
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
            status.textContent = 'Escolha uma arte PNG, JPG ou WebP de até 12 MB.';
            return;
        }
        const img = new Image();
        const url = URL.createObjectURL(file);
        files[side] = img;
        status.textContent = 'Carregando arte para ' + sides[side].toLowerCase() + '…';
        img.onload = () => {
            URL.revokeObjectURL(url);
            if (files[side] !== img) return;
            files[side] = null;
            const source = visibleImageArea(img, file.type);
            if (!source) {
                status.textContent = 'A imagem está totalmente transparente. Escolha uma arte visível.';
                return;
            }
            state.art[side] = { img, source, name: file.name, ...printPositions(side).center };
            status.textContent = 'Arte adicionada: ' + sides[side].toLowerCase() + '.';
            updateArt();
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            if (files[side] !== img) return;
            files[side] = null;
            status.textContent = 'Não foi possível abrir a imagem. Escolha outro arquivo.';
        };
        img.src = url;
    };

    el('removeArt').onclick = () => {
        files[state.side] = null;
        state.art[state.side] = null;
        dragging = null;
        el('artStatus').textContent = 'Arte removida.';
        updateArt();
        el('artFile').focus();
    };

    el('copyArt').onclick = () => {
        const art = state.art[state.side];
        if (!art) return;
        const other = state.side === 'front' ? 'back' : 'front';
        files[other] = null;
        const source = printPositions(state.side).center;
        const target = printPositions(other).center;
        state.art[other] = { ...art,
            x: clamp(art.x - source.x + target.x, 215, 575),
            y: clamp(art.y - source.y + target.y, 270, 700),
            width: other === 'front' ? Math.max(art.width, 88) : art.width
        };
        el('artStatus').textContent = 'Arte copiada: ' + sides[other].toLowerCase() + '.';
        updateArt();
    };

    for (const [id, key, multiplier] of [
        ['artX', 'x', 1], ['artY', 'y', 1], ['artWidth', 'width', 11], ['artRotation', 'rotation', 1]
    ]) {
        el(id).oninput = event => {
            const art = state.art[state.side];
            if (!art) return;
            art[key] = Number(event.target.value) * multiplier;
            updateArt();
        };
    }
    function pointerPosition(event) {
        const rect = canvas.getBoundingClientRect();
        return {
            x: (event.clientX - rect.left) * 900 / rect.width,
            y: (event.clientY - rect.top) * 900 / rect.height
        };
    }

    const clamp = (value, min, max) => constrain(Math.round(value), min, max);
    canvas.addEventListener('pointerdown', event => {
        const art = state.art[state.side];
        if (!art || !frame || dragging || event.button !== 0) return;
        const { x, y, width, height, angle } = artLayout(art, printArea(state.side));
        const point = pointerPosition(event);
        const dx = point.x - x;
        const dy = point.y - y;
        const localX = dx * Math.cos(angle) + dy * Math.sin(angle);
        const localY = dy * Math.cos(angle) - dx * Math.sin(angle);
        if (Math.abs(localX) > width / 2 || Math.abs(localY) > height / 2) return;
        dragging = { id: event.pointerId, dx, dy };
        canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
        if (dragging?.id !== event.pointerId) return;
        const art = state.art[state.side];
        if (!art) return;
        const point = pointerPosition(event);
        const { limits = freePosition } = artLayout(art, printArea(state.side));
        art.x = clamp(point.x - dragging.dx, limits.minX, limits.maxX);
        art.y = clamp(point.y - dragging.dy, limits.minY, limits.maxY);
        updateArt();
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        canvas.addEventListener(name, event => {
            if (dragging?.id === event.pointerId) dragging = null;
        });
    }

    async function exportPreview() {
        const { model, color, art, side } = state;
        const views = art.front && art.back ? ['front', 'back'] : [art.front ? 'front' : art.back ? 'back' : side];
        const snapshots = views.map(view => ({ view, art: art[view] && { ...art[view] }, area: printArea(view) }));
        const shirts = await Promise.all(views.map(view => loadShirt(model, color, view)));
        const output = document.createElement('canvas');
        output.width = 900 * views.length;
        output.height = views.length === 2 ? 950 : 900;
        const ctx = output.getContext('2d');
        for (const [index, snapshot] of snapshots.entries()) {
            ctx.save();
            ctx.translate(index * 900, output.height - 900);
            paint(ctx, shirts[index], snapshot.art, snapshot.area);
            if (views.length === 2) {
                ctx.fillStyle = '#f5efe7';
                ctx.fillRect(0, -50, 900, 50);
                ctx.font = 'bold 24px sans-serif';
                ctx.textAlign = 'center';
                ctx.fillStyle = '#463529';
                ctx.fillText(sides[snapshot.view], 450, -15);
            }
            ctx.restore();
        }
        const blob = await new Promise(resolve => output.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('Exportação indisponível');
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'LEME-previa-' + (views.length === 2 ? 'frente-e-costas' : sides[views[0]].toLowerCase()) + '.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    el('download').onclick = async () => {
        const button = el('download');
        const status = el('feedback');
        button.disabled = true;
        status.textContent = 'Preparando PNG…';
        try {
            await exportPreview();
            status.textContent = 'PNG gerado. Consulte os downloads do navegador.';
        } catch {
            status.textContent = 'Não foi possível salvar a prévia. Tente novamente.';
        } finally {
            button.disabled = false;
        }
    };

    el('fittingOrder').addEventListener('input', invalidateOrder);
    el('fittingOrder').addEventListener('submit', event => {
        event.preventDefault();
        const { model, color, art } = state;
        const message = [
            'Olá, LEME! Gostaria de solicitar um orçamento para uma camisa personalizada.',
            '', 'Modelo: ' + model, 'Cor: ' + color, 'Tamanho: ' + el('size').value,
            'Quantidade: ' + el('quantity').valueAsNumber,
            ...Object.entries(sides).map(([side, name]) => 'Arte (' + name.toLowerCase() + '): ' + (art[side]?.name ?? 'Sem arte')),
            'Observações: ' + (el('notes').value.trim() || 'Nenhuma'),
            ...(art.front || art.back ? ['', 'Vou anexar a prévia e a arte na conversa.'] : []),
            '', 'Aguardo confirmação de medidas, valor e prazo.'
        ].join('\n');
        contact.prepareLink(el('whatsapp'), orderLink, el('fittingStatus'), message);
    });

    syncControls();
    const firstPreview = refreshPreview();
    const backgroundReady = loadImage('assets/fundo-loja-leme.jpg').then(image => {
        background = image;
        draw();
    });
    Promise.allSettled([firstPreview, backgroundReady]).then(() => window.Splash?.fechar());
})();
