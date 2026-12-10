window.LEME_CONTACT = (() => {
    let phone;
    let phoneRequest;
    let observing = false;
    let latestSettings;
    let displaySettings;
    let settingsUnavailable;
    const pending = new WeakMap();
    const prepared = new Map();
    const floatingLink = document.getElementById('floatingWhatsApp');

    function readPhone(settings) {
        const number = String(settings.whatsapp ?? '').replace(/\D/g, '');
        return /^55[1-9]\d{9,10}$/.test(number) ? number : '';
    }

    function linkFor(number, message) {
        return 'https://wa.me/' + number + '?text=' + encodeURIComponent(message);
    }

    function renderFloatingLink(settings) {
        if (!floatingLink) return;
        if (settings?.zapFlutuante === true && phone) {
            floatingLink.href = 'https://wa.me/' + phone;
            floatingLink.hidden = false;
        } else {
            floatingLink.hidden = true;
            floatingLink.removeAttribute('href');
        }
    }

    function updatePhone(number) {
        phone = number;
        for (const [link, { message, status }] of prepared) {
            if (number) {
                link.href = linkFor(number, message);
            } else {
                clearLink(link);
                status.textContent = 'O WhatsApp da loja está indisponível. Tente novamente.';
            }
        }
    }

    function startObserving() {
        if (observing) return;
        window.DB.config.observar(settings => {
            latestSettings = settings;
            updatePhone(readPhone(settings));
            renderFloatingLink(settings);
            displaySettings?.(settings, phone);
        }, () => {
            observing = false;
            latestSettings = undefined;
            updatePhone(undefined);
            renderFloatingLink();
            settingsUnavailable?.();
        });
        observing = true;
    }

    function observeSettings(render, onError) {
        displaySettings = render;
        settingsUnavailable = onError;
        try {
            if (latestSettings) render?.(latestSettings, phone);
            else if (window.DB?.configurado) startObserving();
            else settingsUnavailable?.();
        } catch {
            settingsUnavailable?.();
        }
    }

    async function getPhone() {
        if (phone !== undefined) return phone;
        phoneRequest ??= window.DB.config.obter().then(readPhone).finally(() => { phoneRequest = undefined; });
        return phoneRequest;
    }

    function clearLink(link) {
        const request = pending.get(link);
        request?.button.removeAttribute('aria-busy');
        pending.delete(link);
        prepared.delete(link);
        link.hidden = true;
        link.removeAttribute('href');
    }

    async function prepareLink(button, link, status, message) {
        clearLink(link);
        const request = { button };
        pending.set(link, request);
        button.setAttribute('aria-busy', 'true');
        status.textContent = 'Consultando o WhatsApp da loja…';
        try {
            startObserving();
            const firstNumber = await getPhone();
            if (pending.get(link) !== request) return;
            const number = phone ?? firstNumber;
            if (!number) throw new Error('WhatsApp indisponível');
            prepared.set(link, { message, status });
            link.href = linkFor(number, message);
            link.hidden = false;
            status.textContent = 'Resumo pronto. Abra o WhatsApp para revisar e enviar.';
            if (document.activeElement === button) link.focus();
        } catch {
            if (pending.get(link) === request) {
                status.textContent = 'Não foi possível abrir o contato da loja. Tente novamente.';
            }
        } finally {
            if (pending.get(link) === request) {
                pending.delete(link);
                button.removeAttribute('aria-busy');
            }
        }
    }

    if (floatingLink) {
        document.addEventListener('DOMContentLoaded', () => {
            try {
                if (window.DB?.configurado) startObserving();
            } catch {
                renderFloatingLink();
            }
        }, { once: true });
    }

    return { clearLink, prepareLink, observeSettings, linkFor };
})();
