// Restore the rail before the destination page can paint its collapsed layout.
if (window.matchMedia('(min-width: 651px)').matches) {
    try {
        const state = JSON.parse(sessionStorage.getItem('protect-desktop-sidebar-expanded'));
        if (state?.url === location.href && Date.now() - state.time < 5000) {
            document.documentElement.classList.add('sidebar-hover-restored');
        }
    } catch {
        // The sidebar still works when session storage is unavailable.
    }
}

window.addEventListener('pagereveal', ({ viewTransition }) => {
    if (!viewTransition) return;

    const root = document.documentElement;
    root.classList.add('page-transitioning');
    const timeout = setTimeout(() => viewTransition.skipTransition(), 2500);
    const finish = () => {
        clearTimeout(timeout);
        root.classList.remove('page-transitioning');
    };
    viewTransition.finished.then(finish, finish);
});
