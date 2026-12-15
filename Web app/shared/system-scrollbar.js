(() => {
    const idleDelay = 850;
    const fadeDuration = 350;
    const timers = new WeakMap();
    const scrollableOverflow = /^(auto|scroll|overlay)$/;

    function showScrollbar(container) {
        if (!container) return;
        clearTimeout(timers.get(container));
        container.classList.remove('scrollbar-fading');
        container.classList.add('scrollbar-visible');

        timers.set(container, setTimeout(() => {
            container.classList.add('scrollbar-fading');
            container.classList.remove('scrollbar-visible');
            timers.set(container, setTimeout(() => {
                container.classList.remove('scrollbar-fading');
                timers.delete(container);
            }, fadeDuration));
        }, idleDelay));
    }

    function nearestScrollable(target) {
        const page = document.scrollingElement;
        for (let element = target; element instanceof Element; element = element.parentElement) {
            const vertical = element.scrollHeight > element.clientHeight;
            const horizontal = element.scrollWidth > element.clientWidth;
            if (!vertical && !horizontal) continue;

            const { overflowX, overflowY } = getComputedStyle(element);
            if ((vertical && scrollableOverflow.test(overflowY))
                || (horizontal && scrollableOverflow.test(overflowX))) return element;

            if (element === page && ((vertical && overflowY === 'visible')
                || (horizontal && overflowX === 'visible'))) return element;
        }
        return null;
    }

    document.addEventListener('scroll', event => {
        showScrollbar(event.target === document ? document.scrollingElement : event.target);
    }, { capture: true, passive: true });

    for (const type of ['pointerover', 'pointerdown', 'wheel', 'focusin']) {
        document.addEventListener(type, event => showScrollbar(nearestScrollable(event.target)),
            { passive: true });
    }

    let pointerFrame;
    document.addEventListener('pointermove', event => {
        if (pointerFrame !== undefined) return;
        pointerFrame = requestAnimationFrame(() => {
            pointerFrame = undefined;
            showScrollbar(nearestScrollable(event.target));
        });
    }, { passive: true });
})();
