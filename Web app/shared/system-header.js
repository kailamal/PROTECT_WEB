const pinnedPageHeader = document.querySelector('.pinned-page-header');

if (pinnedPageHeader) {
    const updateHeaderFade = () => {
        const atTop = pinnedPageHeader.getBoundingClientRect().top <= 1;
        pinnedPageHeader.classList.toggle('is-scrolled', atTop && window.scrollY > 1);
    };
    window.addEventListener('scroll', updateHeaderFade, { passive: true });
    window.addEventListener('resize', updateHeaderFade);
    window.addEventListener('pageshow', updateHeaderFade);
    updateHeaderFade();
}

document.querySelectorAll('main.dashboard .page-header').forEach(header => {
    const now = new Date();
    const utilities = document.createElement('div');
    utilities.className = 'header-utilities';

    let actions = header.querySelector('.header-actions');
    const datePicker = header.querySelector('.date-picker');
    if (datePicker) {
        actions = document.createElement('div');
        actions.className = 'header-actions';
        datePicker.replaceWith(actions);
        actions.append(datePicker);
    } else {
        const date = document.createElement('time');
        date.className = 'header-date';
        date.dateTime = [
            now.getFullYear(),
            String(now.getMonth() + 1).padStart(2, '0'),
            String(now.getDate()).padStart(2, '0')
        ].join('-');
        date.textContent = new Intl.DateTimeFormat('en-US', {
            month: '2-digit',
            day: '2-digit',
            year: 'numeric'
        }).format(now);
        utilities.append(date);
    }

    if (!header.hasAttribute('data-hide-notification')) {
        const notification = document.createElement('span');
        notification.className = 'header-notification';
        notification.setAttribute('aria-hidden', 'true');
        notification.innerHTML = '<svg viewBox="0 0 24 24" focusable="false"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12h4" /></svg>';
        utilities.append(notification);
    }
    if (!utilities.childElementCount) return;
    if (datePicker) {
        actions.append(utilities);
    } else if (!actions) {
        actions = document.createElement('div');
        actions.className = 'header-actions';
        header.append(actions);
        actions.append(utilities);
    } else {
        actions.prepend(utilities);
    }
});

let skipSidebarPageTransition = false;

document.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const link = target.closest('.sidebar .nav-link, .sidebar-footer > a.officer');
    if (!(link instanceof HTMLAnchorElement)
        || event.defaultPrevented
        || event.button !== 0
        || event.metaKey
        || event.ctrlKey
        || event.shiftKey
        || event.altKey) return;

    skipSidebarPageTransition = true;
}, true);

window.addEventListener('pageswap', event => {
    if (!skipSidebarPageTransition || !event.viewTransition) return;
    event.viewTransition.skipTransition();
});
