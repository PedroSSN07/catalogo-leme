document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.getElementById('storeMenuToggle');
    const nav = document.getElementById('storeNavigation');
    if (!toggle || !nav) return;
    const header = toggle.closest('.site-header');
    const actions = toggle.parentElement;
    const themeControl = actions.querySelector('.theme-control');
    const responsiveMenu = matchMedia('(max-width: 1024px), (hover: none) and (pointer: coarse)');
    const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';
    const setOpen = open => {
        toggle.setAttribute('aria-expanded', String(open));
        header.classList.toggle('menu-open', open);
    };

    toggle.addEventListener('click', event => {
        const open = !isOpen();
        setOpen(open);
        if (open && event.detail === 0) nav.querySelector('a')?.focus();
    });

    document.addEventListener('click', event => {
        if (!isOpen() || toggle.contains(event.target)) return;
        const link = event.target.closest('#storeNavigation a');
        if (!link && nav.contains(event.target)) return;
        setOpen(false);
        const href = link?.getAttribute('href');
        if (href?.startsWith('#')) {
            const section = document.getElementById(href.slice(1));
            if (section) {
                if (!section.hasAttribute('tabindex')) section.tabIndex = -1;
                section.focus({ preventScroll: true });
            }
        }
    });

    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !isOpen()) return;
        setOpen(false);
        toggle.focus();
    });

    const placeThemeControl = () => {
        if (!themeControl) return;
        const focused = document.activeElement;
        const wasFocused = themeControl.contains(focused);
        (responsiveMenu.matches ? nav : actions).append(themeControl);
        if (wasFocused) (responsiveMenu.matches ? toggle : focused).focus();
    };

    header.classList.add('has-menu');
    placeThemeControl();
    responsiveMenu.addEventListener('change', () => {
        setOpen(false);
        placeThemeControl();
    });
});

