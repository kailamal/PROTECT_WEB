(() => {
    'use strict';

    if (typeof HTMLElement.prototype.showPopover !== 'function') return;

    const calendars = new WeakMap();
    let closeActiveCalendar;

    const todayFormatter = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
    });
    const displayFormatter = new Intl.DateTimeFormat('en-GB', {
        day: '2-digit', month: '2-digit', year: 'numeric'
    });
    const monthFormatter = new Intl.DateTimeFormat('en-US', {
        month: 'long', year: 'numeric'
    });
    const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
        weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
    });
    const weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
    const copiedStyles = [
        'height', 'min-height', 'padding', 'border', 'border-radius', 'background',
        'color', 'color-scheme', 'font-family', 'font-size', 'font-weight',
        'line-height', 'text-align', 'box-shadow'
    ];
    let pickerCount = 0;

    function parseDate(value) {
        const [year, month, day] = value.split('-').map(Number);
        const date = new Date(0);
        date.setFullYear(year, month - 1, day);
        date.setHours(0, 0, 0, 0);
        return date;
    }

    function toDateValue(date) {
        const year = String(date.getFullYear()).padStart(4, '0');
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    function makeElement(name, className, text) {
        const element = document.createElement(name);
        if (className) element.className = className;
        if (text) element.textContent = text;
        return element;
    }

    function makeArrow(direction) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', direction === 'previous' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6');
        svg.append(path);
        return svg;
    }

    function getFieldName(input) {
        const label = Array.from(input.labels || []).find(item => item.textContent.trim());
        return input.getAttribute('aria-label') || (label
            ? label.textContent.replace(/\*/g, '').replace(/\s+/g, ' ').trim()
            : input.name || 'date');
    }

    function attachCalendar(input) {
        const inputStyles = getComputedStyle(input);
        const fieldName = getFieldName(input);
        const picker = makeElement('span', 'system-date-picker');
        const trigger = makeElement('button', 'system-calendar-trigger');
        const valueLabel = makeElement('span', 'system-calendar-trigger-value');
        const ageLabel = input.name === 'dateOfBirth' ? makeElement('span', 'system-calendar-age') : null;
        const calendarIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const calendar = makeElement('div', 'system-calendar-popover');
        const pickerId = ++pickerCount;
        const calendarId = `system-calendar-popup-${pickerId}`;
        let visibleMonth;

        picker.style.width = input.closest('.page-header') ? inputStyles.width : '100%';
        input.before(picker);
        picker.append(input);
        input.classList.add('system-calendar-input');

        trigger.type = 'button';
        trigger.id = `${calendarId}-trigger`;
        trigger.setAttribute('aria-haspopup', 'dialog');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-controls', calendarId);
        trigger.append(valueLabel);

        for (const property of copiedStyles) {
            const value = inputStyles.getPropertyValue(property);
            if (value) trigger.style.setProperty(property, value);
        }
        if (input.closest('.dashboard')) {
            trigger.style.borderStyle = 'solid';
            trigger.style.borderWidth = '1px';
        }
        if (input.closest('.paired-fields')) {
            trigger.style.border = '0';
            trigger.style.borderRadius = '0';
            trigger.style.background = 'transparent';
        }

        calendarIcon.setAttribute('viewBox', '0 0 24 24');
        calendarIcon.setAttribute('aria-hidden', 'true');
        calendarIcon.setAttribute('focusable', 'false');
        calendarIcon.innerHTML = '<rect x="3.5" y="5" width="17" height="16" rx="2"></rect><path d="M7.5 3v4M16.5 3v4M3.5 10h17"></path>';
        if (ageLabel) {
            ageLabel.id = 'birthday-age-summary';
            ageLabel.setAttribute('aria-live', 'polite');
            trigger.append(ageLabel);
        }
        trigger.append(calendarIcon);

        calendar.id = calendarId;
        calendar.setAttribute('role', 'dialog');
        calendar.setAttribute('aria-label', `Choose ${fieldName.toLowerCase()}`);
        calendar.setAttribute('popover', 'manual');

        const header = makeElement('div', 'system-calendar-header');
        const previousButton = makeElement('button', 'system-calendar-nav');
        const nextButton = makeElement('button', 'system-calendar-nav');
        const monthLabel = makeElement('button', 'system-calendar-month');
        const weekdayRow = makeElement('div', 'system-calendar-weekdays');
        const daysGrid = makeElement('div', 'system-calendar-days');
        const footer = makeElement('div', 'system-calendar-footer');
        const clearButton = makeElement('button', 'system-calendar-footer-action', 'Clear');
        const todayButton = makeElement('button', 'system-calendar-footer-action', 'Today');

        previousButton.type = 'button';
        previousButton.setAttribute('aria-label', 'Previous month');
        previousButton.append(makeArrow('previous'));
        nextButton.type = 'button';
        nextButton.setAttribute('aria-label', 'Next month');
        nextButton.append(makeArrow('next'));
        monthLabel.type = 'button';
        monthLabel.setAttribute('aria-label', 'Choose month and year');
        monthLabel.setAttribute('aria-expanded', 'false');
        weekdayRow.setAttribute('aria-hidden', 'true');
        weekdays.forEach(day => weekdayRow.append(makeElement('span', '', day)));
        clearButton.type = 'button';
        todayButton.type = 'button';
        header.append(previousButton, monthLabel, nextButton);
        footer.append(clearButton, todayButton);
        calendar.append(header, weekdayRow, daysGrid, footer);
        picker.append(trigger, calendar);
        const monthYearPicker = makeElement('div', 'system-calendar-month-year-picker');
        const monthSelect = makeElement('select', 'system-calendar-month-select');
        const yearSelect = makeElement('select', 'system-calendar-year-select');
        monthSelect.dataset.nativeSelect = '';
        yearSelect.dataset.nativeSelect = '';
        monthSelect.setAttribute('aria-label', 'Month');
        yearSelect.setAttribute('aria-label', 'Year');
        for (let month = 0; month < 12; month += 1) {
            const option = makeElement('option', '', new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date(2020, month, 1)));
            option.value = String(month);
            monthSelect.append(option);
        }
        monthYearPicker.append(monthSelect, yearSelect);
        monthYearPicker.hidden = true;
        header.append(monthYearPicker);

        function updateTrigger() {
            trigger.disabled = input.matches(':disabled') || input.readOnly;
            trigger.removeAttribute('aria-invalid');
            const displayValue = input.value ? displayFormatter.format(parseDate(input.value)) : 'Select date';
            valueLabel.textContent = displayValue;
            trigger.setAttribute('aria-label', input.value
                ? `${fieldName}: ${displayValue}`
                : `Choose ${fieldName.toLowerCase()}`);
        }

        function isAllowed(value) {
            return (!input.min || value >= input.min) && (!input.max || value <= input.max);
        }

        function renderCalendar() {
            const year = visibleMonth.getFullYear();
            const month = visibleMonth.getMonth();
            const firstWeekday = visibleMonth.getDay();
            const selectedValue = input.value;
            const currentDate = todayFormatter.format(new Date());
            monthLabel.textContent = monthFormatter.format(visibleMonth);
            monthSelect.value = String(month);
            yearSelect.replaceChildren();
            const currentYear = visibleMonth.getFullYear();
            const minYear = input.min ? Number(input.min.slice(0, 4)) : 1900;
            const maxYear = input.max ? Number(input.max.slice(0, 4)) : new Date().getFullYear() + 20;
            for (let yearOption = Math.max(1, minYear); yearOption <= Math.max(currentYear, maxYear); yearOption += 1) {
                const option = makeElement('option', '', String(yearOption));
                option.value = String(yearOption);
                yearSelect.append(option);
            }
            yearSelect.value = String(currentYear);
            daysGrid.replaceChildren();

            for (let index = 0; index < 42; index += 1) {
                const day = new Date(visibleMonth);
                day.setDate(index - firstWeekday + 1);
                const value = toDateValue(day);
                const dayButton = makeElement('button', 'system-calendar-day', String(day.getDate()));
                dayButton.type = 'button';
                dayButton.dataset.date = value;
                dayButton.disabled = year < 1 || day.getFullYear() < 1 || !isAllowed(value);
                dayButton.setAttribute('aria-label', weekdayFormatter.format(day));
                dayButton.setAttribute('aria-pressed', String(value === selectedValue));
                if (day.getMonth() !== month) dayButton.classList.add('is-outside-month');
                if (value === selectedValue) dayButton.classList.add('is-selected');
                if (value === currentDate) {
                    dayButton.classList.add('is-today');
                    dayButton.setAttribute('aria-current', 'date');
                }
                dayButton.addEventListener('click', () => setDate(value));
                daysGrid.append(dayButton);
            }
            todayButton.disabled = !isAllowed(currentDate);
        }

        function positionCalendar() {
            const triggerBounds = trigger.getBoundingClientRect();
            const calendarWidth = calendar.offsetWidth;
            const calendarHeight = calendar.offsetHeight;
            const left = Math.max(8, Math.min(
                triggerBounds.right - calendarWidth,
                window.innerWidth - calendarWidth - 8
            ));
            const spaceBelow = window.innerHeight - triggerBounds.bottom - 8;
            const top = spaceBelow >= calendarHeight ? triggerBounds.bottom + 8
                : Math.max(8, triggerBounds.top - calendarHeight - 8);
            calendar.style.left = `${left}px`;
            calendar.style.top = `${Math.max(8, Math.min(top, window.innerHeight - calendarHeight - 8))}px`;
        }

        function openCalendar() {
            if (trigger.disabled || calendar.matches(':popover-open')) return;
            closeActiveCalendar?.();
            const today = todayFormatter.format(new Date());
            const initialDay = input.value || (isAllowed(today) ? today : today < input.min ? input.min : input.max);
            visibleMonth = parseDate(initialDay);
            visibleMonth.setDate(1);
            renderCalendar();
            calendar.showPopover();
            closeActiveCalendar = closeCalendar;
            positionCalendar();
            trigger.setAttribute('aria-expanded', 'true');
            const day = daysGrid.querySelector(`[data-date="${initialDay}"]:not(:disabled)`);
            (day || daysGrid.querySelector('button:not(:disabled)') || previousButton).focus({ preventScroll: true });
        }

        function closeCalendar(returnFocus = false) {
            if (calendar.matches(':popover-open')) calendar.hidePopover();
            if (closeActiveCalendar === closeCalendar) closeActiveCalendar = undefined;
            trigger.setAttribute('aria-expanded', 'false');
            if (returnFocus) trigger.focus();
        }

        function setDate(value) {
            if (value && !isAllowed(value)) return;
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            closeCalendar(true);
        }

        function changeMonth(offset) {
            const nextMonth = new Date(visibleMonth);
            nextMonth.setMonth(nextMonth.getMonth() + offset);
            if (nextMonth.getFullYear() < 1) return;
            visibleMonth = nextMonth;
            renderCalendar();
        }

        monthLabel.addEventListener('click', () => {
            monthYearPicker.hidden = !monthYearPicker.hidden;
            monthLabel.setAttribute('aria-expanded', String(!monthYearPicker.hidden));
            if (!monthYearPicker.hidden) monthSelect.focus();
        });
        function applySelectedMonthYear() {
            const date = new Date(Number(yearSelect.value), Number(monthSelect.value), 1);
            if (date.getFullYear() < 1) return;
            visibleMonth = date;
            renderCalendar();
            positionCalendar();
        }
        monthSelect.addEventListener('change', applySelectedMonthYear);
        yearSelect.addEventListener('change', applySelectedMonthYear);

        trigger.addEventListener('click', () => {
            if (calendar.matches(':popover-open')) closeCalendar();
            else openCalendar();
        });
        previousButton.addEventListener('click', () => changeMonth(-1));
        nextButton.addEventListener('click', () => changeMonth(1));
        daysGrid.addEventListener('keydown', event => {
            const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
            const offset = offsets[event.key];
            if (!offset || !event.target.dataset.date) return;
            event.preventDefault();
            const day = parseDate(event.target.dataset.date);
            day.setDate(day.getDate() + offset);
            const value = toDateValue(day);
            if (day.getFullYear() < 1 || !isAllowed(value)) return;
            if (day.getMonth() !== visibleMonth.getMonth() || day.getFullYear() !== visibleMonth.getFullYear()) {
                visibleMonth = day;
                visibleMonth.setDate(1);
                renderCalendar();
            }
            daysGrid.querySelector(`[data-date="${value}"]`)?.focus();
        });
        clearButton.addEventListener('click', () => setDate(''));
        todayButton.addEventListener('click', () => setDate(todayFormatter.format(new Date())));
        input.addEventListener('change', updateTrigger);
        input.addEventListener('input', updateTrigger);
        input.addEventListener('invalid', event => {
            event.preventDefault();
            trigger.setAttribute('aria-invalid', 'true');
            if (!closeActiveCalendar) openCalendar();
        });
        if (input.form) {
            input.form.addEventListener('reset', () => window.setTimeout(updateTrigger, 0));
        }

        Array.from(input.labels || []).filter(label => !label.contains(input)).forEach(label => {
            label.addEventListener('click', event => {
                if (event.target instanceof Element && event.target.closest('button')) return;
                event.preventDefault();
                openCalendar();
            });
        });

        document.addEventListener('pointerdown', event => {
            if (!picker.contains(event.target) && calendar.matches(':popover-open')) closeCalendar();
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && calendar.matches(':popover-open')) {
                event.preventDefault();
                closeCalendar(true);
            }
        });
        window.addEventListener('resize', () => {
            if (calendar.matches(':popover-open')) positionCalendar();
        });
        window.addEventListener('scroll', () => {
            if (calendar.matches(':popover-open')) positionCalendar();
        }, true);

        calendars.set(input, updateTrigger);
        updateTrigger();
        input.dispatchEvent(new Event('protect-calendar-ready'));
    }

    function refresh(input) {
        calendars.get(input)?.();
    }

    function connect(input) {
        if (!calendars.has(input)) attachCalendar(input);
    }

    const dateSelector = 'input[type="date"]';
    document.querySelectorAll(dateSelector).forEach(connect);
    new MutationObserver(records => {
        for (const record of records) {
            if (record.type === 'attributes') refresh(record.target);
            for (const node of record.addedNodes) {
                if (!(node instanceof Element) || !node.isConnected) continue;
                if (node.matches(dateSelector)) connect(node);
                node.querySelectorAll(dateSelector).forEach(connect);
            }
        }
    }).observe(document.body, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'readonly', 'value']
    });
    window.ProtectCalendar = { refresh };
})();
