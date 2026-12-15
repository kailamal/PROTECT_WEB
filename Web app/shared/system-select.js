(() => {
    'use strict';

    const widgets = new Map();
    let nextId = 0;

    function selectLabel(select) {
        const explicitLabel = select.getAttribute('aria-label');
        if (explicitLabel) return explicitLabel.trim();
        const labels = Array.from(select.labels || []).map(label => {
            const copy = label.cloneNode(true);
            copy.querySelectorAll('select, .app-select-menu').forEach(element => element.remove());
            return copy.textContent.replace(/\s+/g, ' ').trim();
        }).filter(Boolean);
        return labels.join(' ') || select.name || 'Select an option';
    }

    function close(widget, restoreFocus = false) {
        if (!widget.open) return;
        widget.open = false;
        widget.select.setAttribute('aria-expanded', 'false');
        widget.select.removeAttribute('aria-activedescendant');
        if (widget.popoverShown) {
            widget.menu.hidePopover();
            widget.popoverShown = false;
        }
        widget.menu.hidden = true;
        if (restoreFocus) widget.select.focus();
    }

    function activateOption(widget, index, showFocus = true) {
        const options = Array.from(widget.menu.querySelectorAll('[role="option"]'));
        if (!options.length) return;
        let nextIndex = Math.max(0, Math.min(index, options.length - 1));
        if (options[nextIndex].getAttribute('aria-disabled') === 'true') {
            const direction = index < 0 ? 1 : -1;
            while (nextIndex >= 0 && nextIndex < options.length &&
                options[nextIndex].getAttribute('aria-disabled') === 'true') {
                nextIndex += direction;
            }
            if (nextIndex < 0 || nextIndex >= options.length) return;
        }
        options.forEach((option, optionIndex) => {
            if (showFocus && optionIndex === nextIndex) option.dataset.active = 'true';
            else delete option.dataset.active;
        });
        widget.select.setAttribute('aria-activedescendant', options[nextIndex].id);
        options[nextIndex].scrollIntoView({ block: 'nearest' });
    }

    function positionMenu(widget) {
        const rect = widget.select.getBoundingClientRect();
        const maxHeight = Math.max(80, Math.min(280, window.innerHeight - 24));
        const configuredWidth = Number(widget.select.dataset.menuWidth);
        const requestedWidth = Number.isFinite(configuredWidth) && configuredWidth > 0
            ? configuredWidth
            : rect.width;
        const width = Math.min(requestedWidth, window.innerWidth - 16);
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
        widget.menu.style.maxHeight = `${maxHeight}px`;
        widget.menu.style.width = `${width}px`;

        const menuHeight = Math.min(widget.menu.scrollHeight, maxHeight);
        const fitsBelow = rect.bottom + menuHeight + 8 <= window.innerHeight;
        const top = fitsBelow
            ? rect.bottom + 4
            : Math.max(8, rect.top - menuHeight - 4);
        widget.menu.dataset.placement = fitsBelow ? 'below' : 'above';
        widget.menu.style.left = `${left}px`;
        widget.menu.style.top = `${top}px`;
    }

    function update(widget) {
        const options = Array.from(widget.select.options).map((option, index) => {
            const item = document.createElement('div');
            item.id = `${widget.id}-option-${index}`;
            item.className = 'app-select-option';
            item.setAttribute('role', 'option');
            item.setAttribute('aria-selected', String(index === widget.select.selectedIndex));
            if (option.disabled) item.setAttribute('aria-disabled', 'true');

            const checkmark = document.createElement('span');
            checkmark.className = 'app-select-check';
            checkmark.setAttribute('aria-hidden', 'true');
            checkmark.textContent = '\u2713';
            const label = document.createElement('span');
            label.textContent = option.label;
            item.append(checkmark, label);

            item.addEventListener('pointerdown', event => event.preventDefault());
            item.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                if (option.disabled) return;
                const changed = widget.select.selectedIndex !== index;
                widget.select.selectedIndex = index;
                update(widget);
                close(widget);
                widget.select.focus();
                if (changed) {
                    widget.select.dispatchEvent(new Event('input', { bubbles: true }));
                    widget.select.dispatchEvent(new Event('change', { bubbles: true }));
                } else {
                    widget.select.dispatchEvent(new Event('protect-select-reselect'));
                }
            });
            return item;
        });
        widget.menu.replaceChildren(...options);
    }

    function open(widget) {
        widgets.forEach(other => {
            if (other !== widget) close(other);
        });
        update(widget);
        widget.menu.hidden = false;
        widget.open = true;
        if (widget.usesPopover) {
            widget.menu.showPopover();
            widget.popoverShown = true;
        }
        widget.select.setAttribute('aria-expanded', 'true');
        positionMenu(widget);

        const selectedIndex = widget.select.selectedIndex;
        const selected = widget.menu.children[selectedIndex];
        const firstEnabled = Array.from(widget.menu.children)
            .find(option => option.getAttribute('aria-disabled') !== 'true');
        activateOption(widget, selected?.getAttribute('aria-disabled') === 'true'
            ? Array.from(widget.menu.children).indexOf(firstEnabled)
            : selectedIndex, false);
    }

    function enhance(select) {
        if (select.multiple || select.size > 1 || select.hasAttribute('data-native-select') ||
            select.dataset.appSelectEnhanced === 'true') return;
        select.dataset.appSelectEnhanced = 'true';
        select.classList.add('app-select');

        const id = `app-select-${++nextId}`;
        const menu = document.createElement('div');
        menu.id = `${id}-options`;
        menu.className = 'app-select-menu';
        menu.setAttribute('role', 'listbox');
        menu.setAttribute('aria-label', selectLabel(select));
        menu.hidden = true;

        const dialog = select.closest('dialog');
        const usesPopover = !dialog && typeof menu.showPopover === 'function';
        if (usesPopover) menu.setAttribute('popover', 'manual');
        const widget = {
            id,
            menu,
            open: false,
            popoverShown: false,
            select,
            usesPopover
        };
        widgets.set(select, widget);
        select.setAttribute('aria-haspopup', 'listbox');
        select.setAttribute('aria-controls', menu.id);
        select.setAttribute('aria-expanded', 'false');
        (dialog || document.body).append(menu);

        select.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            event.preventDefault();
            select.focus({ preventScroll: true });
            if (widget.open) close(widget);
            else open(widget);
        });
        select.addEventListener('click', event => event.preventDefault());
        select.addEventListener('keydown', event => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const delta = event.key === 'ArrowDown' ? 1 : -1;
                if (!widget.open) {
                    open(widget);
                    const selectedOption = select.options[select.selectedIndex];
                    if (selectedOption && !selectedOption.disabled) {
                        const activeId = select.getAttribute('aria-activedescendant');
                        const currentIndex = Array.from(menu.children)
                            .findIndex(option => option.id === activeId);
                        activateOption(widget, currentIndex + delta);
                    }
                } else {
                    const activeId = select.getAttribute('aria-activedescendant');
                    const currentIndex = Array.from(menu.children)
                        .findIndex(option => option.id === activeId);
                    activateOption(widget, currentIndex + delta);
                }
            } else if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                if (!widget.open) open(widget);
                else {
                    const activeId = select.getAttribute('aria-activedescendant');
                    Array.from(menu.children).find(option => option.id === activeId)?.click();
                }
            } else if ((event.key === 'Escape' || event.key === 'Tab') && widget.open) {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    close(widget, true);
                } else {
                    close(widget);
                }
            } else if ((event.key === 'Home' || event.key === 'End') && widget.open) {
                event.preventDefault();
                activateOption(widget, event.key === 'Home' ? 0 : menu.children.length - 1);
            }
        });
        menu.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                close(widget, true);
            }
        });
        select.addEventListener('change', () => update(widget));
        widget.optionsObserver = new MutationObserver(() => update(widget));
        widget.optionsObserver.observe(select, {
            characterData: true,
            childList: true,
            subtree: true
        });
        update(widget);
    }

    function enhanceWithin(root) {
        if (root.nodeType !== Node.ELEMENT_NODE) return;
        if (root.matches('select')) enhance(root);
        root.querySelectorAll('select').forEach(enhance);
    }

    function refreshAll() {
        widgets.forEach(widget => update(widget));
    }

    document.addEventListener('pointerdown', event => {
        widgets.forEach(widget => {
            if (widget.open && !widget.menu.contains(event.target) && !widget.select.contains(event.target)) {
                close(widget);
            }
        });
    });
    document.addEventListener('reset', event => {
        window.setTimeout(() => {
            widgets.forEach(widget => {
                if (event.target.contains(widget.select)) update(widget);
            });
        }, 0);
    }, true);
    window.addEventListener('resize', () => widgets.forEach(widget => close(widget)));
    window.addEventListener('scroll', event => {
        widgets.forEach(widget => {
            if (widget.open && !widget.menu.contains(event.target)) close(widget);
        });
    }, true);

    enhanceWithin(document.documentElement);
    const observer = new MutationObserver(records => {
        records.forEach(record => record.addedNodes.forEach(enhanceWithin));
        widgets.forEach((widget, select) => {
            if (!select.isConnected) {
                close(widget);
                widget.optionsObserver.disconnect();
                widget.menu.remove();
                widgets.delete(select);
            }
        });
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });

    window.ProtectSelects = { refreshAll };
})();
