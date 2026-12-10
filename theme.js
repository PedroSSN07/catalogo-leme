(() => {
    const key = 'leme.theme';
    const modes = ['system', 'dark', 'light'];
    const system = matchMedia('(prefers-color-scheme: dark)');
    const root = document.documentElement;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    let preference = 'system';
    let controls = [];
    let themedImages = [];

    function readPreference() {
        try {
            const saved = localStorage.getItem(key);
            preference = modes.includes(saved) ? saved : 'system';
        } catch {
            // The current page can still keep the choice in memory.
        }
    }

    function apply() {
        const theme = preference === 'system' ? (system.matches ? 'dark' : 'light') : preference;
        root.dataset.theme = theme;
        root.dataset.themePreference = preference;
        if (themeColor) themeColor.content = theme === 'dark' ? '#191612' : '#faf8f5';
        for (const control of controls) control.value = preference;
        for (const { image, lightSrc } of themedImages) {
            const src = theme === 'dark' ? image.dataset.darkSrc : lightSrc;
            if (image.getAttribute('src') !== src) image.setAttribute('src', src);
        }
    }

    readPreference();
    apply();

    system.addEventListener('change', () => {
        if (preference === 'system') apply();
    });
    window.addEventListener('storage', event => {
        if (event.key !== key && event.key !== null) return;
        readPreference();
        apply();
    });
    window.addEventListener('pageshow', event => {
        if (!event.persisted) return;
        readPreference();
        apply();
    });
    document.addEventListener('DOMContentLoaded', () => {
        controls = [...document.querySelectorAll('[data-theme-choice]')];
        themedImages = [...document.querySelectorAll('img[data-dark-src]')].map(image => ({
            image,
            lightSrc: image.getAttribute('src'),
        }));
        for (const control of controls) {
            control.addEventListener('change', () => {
                preference = modes.includes(control.value) ? control.value : 'system';
                try {
                    localStorage.setItem(key, preference);
                } catch {
                    // Storage restrictions should not prevent switching themes.
                }
                apply();
            });
            control.closest('label').hidden = false;
        }
        apply();
    });
})();
