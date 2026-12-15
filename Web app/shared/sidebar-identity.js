(() => {
    'use strict';

    const key = 'protect-sidebar-identity';
    const tile = document.querySelector('.sidebar-footer .officer');

    function clear() {
        try {
            sessionStorage.removeItem(key);
        } catch { /* Browser storage is optional. */ }
    }

    // The sign-in page clears any display data left by a previous account.
    if (!tile) {
        clear();
        return;
    }

    function photoUrl(value) {
        if (typeof value !== 'string' || !value) return '';
        if (value.length <= 180000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
        try {
            const url = new URL(value, location.origin);
            return url.protocol === 'https:' || url.origin === location.origin ? url.href : '';
        } catch {
            return '';
        }
    }

    function render(identity) {
        const account = document.querySelector('.sidebar-footer .officer');
        account.querySelector('.officer-name').textContent = identity?.name || 'Signed-in official';
        account.querySelector('.officer-role').textContent = identity?.role || 'Account';

        const avatar = account.querySelector('.avatar, .sidebar-avatar');
        const source = photoUrl(identity?.photo);
        const currentImage = avatar.querySelector('img');
        const initials = identity?.initials || '';
        if ((currentImage?.src || '') === source && avatar.textContent === initials) return;
        avatar.textContent = initials;
        if (!source) return;

        const image = document.createElement('img');
        image.alt = '';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('load', () => image.classList.add('is-loaded'), { once: true });
        image.addEventListener('error', () => image.remove(), { once: true });
        image.src = source;
        if (image.complete && image.naturalWidth) image.classList.add('is-loaded');
        avatar.append(image);
    }

    function restore() {
        let identity;
        try {
            identity = JSON.parse(sessionStorage.getItem(key));
            if (identity?.id) {
                const localPhoto = localStorage.getItem(`protect-profile-picture:${identity.id}`);
                if (photoUrl(localPhoto)) identity.photo = localPhoto;
            }
        } catch { /* Browser storage is optional. */ }
        render(identity?.id ? identity : null);
    }

    window.ProtectSidebarIdentity = {
        remember(identity) {
            render(identity);
            try {
                sessionStorage.setItem(key, JSON.stringify(identity));
            } catch { /* Browser storage is optional. */ }
        },
        clear() {
            clear();
            render(null);
        }
    };

    restore();
    window.addEventListener('pageshow', event => {
        if (event.persisted) restore();
    });
})();
