'use strict';

const activityChart = document.getElementById('activity-chart');
const manilaDate = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
});
const today = () => manilaDate.format(new Date());
let selectedAnalyticsDate = today();
const analyticsSyncStatus = document.getElementById('analytics-sync-status');
const periodButtons = document.querySelectorAll('.analytics-period-card');
const monthFormat = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const periodPicker = document.getElementById('analytics-period-picker');
const periodPickerTitle = document.getElementById('analytics-picker-title');
const periodPickerOptions = document.getElementById('analytics-period-picker-options');
let analyticsMode = 'day';
let lastPeriodButtonClick = '';

function closePeriodPicker() {
    periodPicker.hidden = true;
}

function openPeriodPicker(mode) {
    const records = ProtectStore.load();
    const selected = selectedAnalyticsDate || today();
    const [selectedYear, selectedMonth] = selected.split('-').map(Number);
    const yearValues = [...new Set(records.map(record => ProtectStore.recordDate(record).slice(0, 4))
        .filter(year => /^\d{4}$/.test(year)).map(Number))];
    const currentYear = Number(today().slice(0, 4));
    const earliestYear = Math.min(currentYear, ...yearValues);
    const years = Array.from({ length: currentYear - earliestYear + 1 }, (_, index) => currentYear - index);
    const counts = new Map();
    for (const record of records) {
        const date = ProtectStore.recordDate(record);
        const key = mode === 'day' ? date : mode === 'month' ? date.slice(0, 7) : date.slice(0, 4);
        const validKey = mode === 'day' ? /^\d{4}-\d{2}-\d{2}$/
            : mode === 'month' ? /^\d{4}-\d{2}$/ : /^\d{4}$/;
        if (validKey.test(key)) counts.set(key, (counts.get(key) || 0) + 1);
    }
    periodPickerOptions.replaceChildren();
    if (mode === 'day') {
        periodPickerTitle.textContent = `Choose a day in ${monthFormat.format(new Date(`${selected.slice(0, 7)}-01T00:00:00Z`))}`;
        periodPickerOptions.className = 'analytics-period-picker-options day-options';
        const daysInMonth = new Date(Date.UTC(selectedYear, selectedMonth, 0)).getUTCDate();
        for (let day = 1; day <= daysInMonth; day++) {
            const key = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'analytics-period-card analytics-period-day';
            button.setAttribute('aria-pressed', String(key === selected));
            button.innerHTML = `<strong>${day}</strong><span class="analytics-period-count">${counts.get(key) || 0} records</span>`;
            button.addEventListener('click', () => selectPeriodDate(selectedYear, selectedMonth, 'day', day));
            periodPickerOptions.append(button);
        }
    } else if (mode === 'month') {
        periodPickerTitle.textContent = `Choose a month in ${selectedYear}`;
        periodPickerOptions.className = 'analytics-period-picker-options month-options';
        for (let month = 1; month <= 12; month++) {
            const key = `${selectedYear}-${String(month).padStart(2, '0')}`;
            const name = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'long' })
                .format(new Date(`${key}-01T00:00:00Z`));
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'analytics-period-card analytics-period-month';
            button.setAttribute('aria-pressed', String(month === selectedMonth));
            button.innerHTML = `<strong>${name}</strong><span class="analytics-period-count">${counts.get(key) || 0} records</span>`;
            button.addEventListener('click', () => selectPeriodDate(selectedYear, month, 'month'));
            periodPickerOptions.append(button);
        }
    } else {
        periodPickerTitle.textContent = 'Choose a year';
        periodPickerOptions.className = 'analytics-period-picker-options year-options';
        for (const year of years) {
            const key = String(year);
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'analytics-period-card analytics-period-year';
            button.setAttribute('aria-pressed', String(year === selectedYear));
            button.innerHTML = `<strong>${year}</strong><span class="analytics-period-count">${counts.get(key) || 0} records</span>`;
            button.addEventListener('click', () => selectPeriodDate(year, selectedMonth, 'year'));
            periodPickerOptions.append(button);
        }
    }
    periodPicker.hidden = false;
    (periodPickerOptions.querySelector('[aria-pressed="true"]') || periodPicker.querySelector('button'))?.focus();
}

function selectPeriodDate(year, month, mode, day = 1) {
    selectedAnalyticsDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    analyticsMode = mode;
    lastPeriodButtonClick = mode;
    closePeriodPicker();
    renderAnalytics();
    window.dispatchEvent(new Event('analytics-period-change'));
}

for (const button of periodButtons) {
    button.addEventListener('click', () => {
        const mode = button.dataset.period;
        if (mode === analyticsMode && lastPeriodButtonClick === mode) {
            openPeriodPicker(mode);
            return;
        }
        analyticsMode = button.dataset.period;
        lastPeriodButtonClick = mode;
        closePeriodPicker();
        renderAnalytics();
        window.dispatchEvent(new Event('analytics-period-change'));
    });
}
document.getElementById('analytics-picker-close').addEventListener('click', closePeriodPicker);
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !periodPicker.hidden) closePeriodPicker();
});
function svgElement(name, attributes, label = '') {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (label) element.textContent = label;
    return element;
}

const numberFrames = new WeakMap();

function animateAnalyticsValue(element, value, { from = 0, decimals = 0, suffix = '', delay = 0 } = {}) {
    cancelAnimationFrame(numberFrames.get(element));
    numberFrames.delete(element);
    const format = number => number.toFixed(decimals) + suffix;
    if (from === value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        element.textContent = format(value);
        return;
    }

    let start;
    element.textContent = format(from);
    const step = time => {
        if (!element.isConnected) return;
        if (document.documentElement.matches('.auth-pending, .page-transitioning')) {
            start = undefined;
            numberFrames.set(element, requestAnimationFrame(step));
            return;
        }
        start ??= time + delay;
        const progress = Math.max(0, Math.min((time - start) / 650, 1));
        const eased = 1 - (1 - progress) ** 3;
        element.textContent = format(progress === 1 ? value : from + (value - from) * eased);
        if (progress < 1) numberFrames.set(element, requestAnimationFrame(step));
        else numberFrames.delete(element);
    };
    numberFrames.set(element, requestAnimationFrame(step));
}

function dateInManila(value) {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? manilaDate.format(timestamp) : '';
}

function getAnalyticsPeriod(mode = analyticsMode) {
    const date = selectedAnalyticsDate || today();
    const [year, month] = date.split('-');
    const monthKey = `${year}-${month}`;
    if (mode === 'month') return {
        label: monthFormat.format(new Date(`${monthKey}-01T00:00:00Z`)),
        title: 'Monthly', includes: day => day.startsWith(monthKey + '-')
    };
    if (mode === 'year') return {
        label: year, title: 'Yearly', includes: day => day.startsWith(year + '-')
    };
    return { label: date, title: 'Daily', includes: day => day === date };
}

function countRecords(period, recordsByDate) {
    let count = 0;
    for (const [day, total] of recordsByDate) {
        if (period.includes(day)) count += total;
    }
    return count;
}

function getActivity(period, recordCount) {
    const records = ProtectStore.load();
    const documentCount = records.reduce((count, record) => count + (record.documents || []).filter(file =>
        period.includes(dateInManila(file.updated))
    ).length, 0);
    const walkInCount = ProtectVisits.load().filter(visit =>
        period.includes(visit.date || '') && visit.purpose !== 'Case registration'
    ).length;

    return { date: period.label, records: recordCount, documents: documentCount, walkIns: walkInCount };
}

let lastChartData;
let lastChartWidth;

function renderActivityChart(activity) {
    const chart = activityChart;
    const values = [
        ['records', activity.records],
        ['documents', activity.documents],
        ['walkins', activity.walkIns]
    ];
    const maximum = Math.max(...values.map(([, count]) => count));
    const axisMaximum = Math.max(50, Math.ceil(maximum / 50) * 50);
    const width = chart.clientWidth || 600;
    const dataKey = JSON.stringify(activity);
    const dataChanged = dataKey !== lastChartData;
    if (!dataChanged && width === lastChartWidth) return;
    lastChartData = dataKey;
    lastChartWidth = width;
    chart.classList.toggle('activity-chart-animating', dataChanged);
    const left = 42;
    const right = width - 12;
    const top = 18;
    const bottom = 166;
    const height = bottom - top;
    const categoryWidth = (right - left) / values.length;
    const barWidth = Math.min(52, categoryWidth * 0.5);
    chart.setAttribute('viewBox', `0 0 ${width} 200`);
    const previousLabels = new Map(Array.from(chart.querySelectorAll('[data-activity-value]'), label =>
        [label.dataset.activityValue, Number(label.textContent)]));
    chart.replaceChildren();
    chart.setAttribute('aria-label',
        `Records, documents, and walk-ins for ${activity.date}: ${activity.records}, ${activity.documents}, ${activity.walkIns}`);

    for (let tick = 0; tick <= 5; tick++) {
        const y = bottom - height * tick / 5;
        const value = Math.round(axisMaximum * tick / 5);
        chart.append(
            svgElement('line', {
                x1: left, x2: right, y1: y, y2: y, class: 'activity-grid-line'
            }),
            svgElement('text', {
                x: left - 10, y: y + 4, 'text-anchor': 'end', class: 'activity-axis-label'
            }, String(value))
        );
    }

    chart.append(
        svgElement('line', { x1: left, x2: left, y1: top, y2: bottom, class: 'activity-axis-line' }),
        svgElement('line', { x1: left, x2: right, y1: bottom, y2: bottom, class: 'activity-axis-line' })
    );

    values.forEach(([category, count], index) => {
        if (!count) return;
        const center = left + (index + 0.5) * categoryWidth;
        const barHeight = height * count / axisMaximum;
        const y = bottom - barHeight;
        const column = svgElement('rect', {
            x: center - barWidth / 2, y, width: barWidth, height: barHeight,
            rx: 2, class: `activity-column activity-bar-${category}`
        });
        const label = svgElement('text', {
            x: center, y: y - 6,
            'text-anchor': 'middle', class: 'activity-axis-label activity-value-label'
        }, String(count));
        label.dataset.activityValue = category;
        if (dataChanged) {
            animateAnalyticsValue(label, count, {
                from: previousLabels.get(category) ?? 0, delay: 480 + index * 85
            });
        }
        const group = svgElement('g', {});
        group.style.setProperty('--mark-delay', `${index * 85}ms`);
        group.append(column, label);
        chart.append(group);
    });

    chart.append(svgElement('text', {
        x: (left + right) / 2, y: 190, 'text-anchor': 'middle', class: 'activity-date-label'
    }, activity.date));
}

let lastActivitySummary;

function renderActivity(period, recordsByDate) {
    const activity = getActivity(period, countRecords(period, recordsByDate));
    const { records, documents, walkIns } = activity;
    const total = records + documents + walkIns;
    const summary = document.getElementById('daily-activity-total');
    const summaryKey = JSON.stringify([records, documents, walkIns]);
    if (summaryKey !== lastActivitySummary) {
        const previousCounts = summary.querySelectorAll('[data-activity-count]');
        summary.replaceChildren();
        if (total) {
            const accessibleText = document.createElement('span');
            accessibleText.className = 'sr-only';
            accessibleText.textContent = `${records} records · ${documents} documents · ${walkIns} walk-ins`;
            const counts = document.createElement('span');
            counts.setAttribute('aria-hidden', 'true');
            [[records, 'records'], [documents, 'documents'], [walkIns, 'walk-ins']].forEach(([value, unit], index) => {
                const number = document.createElement('span');
                number.dataset.activityCount = '';
                if (index > 0) counts.append(' · ');
                counts.append(number, ` ${unit}`);
                animateAnalyticsValue(number, value, {
                    from: Number(previousCounts[index]?.textContent ?? 0), delay: 380 + index * 50
                });
            });
            summary.append(accessibleText, counts);
        } else {
            summary.textContent = 'No activity recorded for this period.';
        }
        lastActivitySummary = summaryKey;
    }
    document.getElementById('activity-title').textContent = `${period.title} activity`;
    renderActivityChart(activity);
}

let previousCaseCounts = {};
let previousCaseTotal;

function renderCaseSummary(period) {
    const records = ProtectStore.load().filter(record => period.includes(ProtectStore.recordDate(record)));
    const statusKeys = new Map([
        ['Active Supervision', 'active'],
        ['Under Investigation', 'investigation'],
        ['Terminate', 'terminated'],
        ['Absconding probationer', 'absconding']
    ]);
    const counts = { active: 0, terminated: 0, absconding: 0, investigation: 0 };
    for (const record of records) {
        const key = statusKeys.get(ProtectStore.caseStatus(record));
        if (key) counts[key]++;
    }

    const total = records.length;
    const statuses = ['active', 'absconding', 'investigation', 'terminated'];
    statuses.forEach((status, index) => {
        if (counts[status] === previousCaseCounts[status]) return;
        const metric = document.getElementById(`${status}-total`);
        animateAnalyticsValue(metric, counts[status], { from: Number(metric.textContent), delay: 95 * index });
    });

    const updateShare = total !== previousCaseTotal || counts.active !== previousCaseCounts.active;
    previousCaseCounts = counts;
    previousCaseTotal = total;
    if (!updateShare) return;

    const description = document.getElementById('active-share-description');
    if (!total) {
        description.textContent = 'No cases recorded';
        return;
    }
    const activeShare = counts.active / total * 100;
    const previousValues = description.querySelectorAll('span');
    const values = [counts.active, total, activeShare].map((value, index) => {
        const number = document.createElement('span');
        const percentage = index === 2;
        animateAnalyticsValue(number, value, {
            from: parseFloat(previousValues[index]?.textContent ?? '0'),
            decimals: percentage ? 1 : 0,
            suffix: percentage ? '%' : ''
        });
        return number;
    });
    description.replaceChildren(values[0], ' of ', values[1], ' cases · ', values[2]);
}

function renderAnalytics() {
    const period = getAnalyticsPeriod();
    const recordsByDate = ProtectStore.recordsAddedByDate();
    renderCaseSummary(period);
    renderActivity(period, recordsByDate);
    for (const button of periodButtons) {
        const mode = button.dataset.period;
        const option = getAnalyticsPeriod(mode);
        button.setAttribute('aria-pressed', String(mode === analyticsMode));
        button.querySelector('.analytics-period-label').textContent = option.label;
        button.querySelector('.analytics-period-count').textContent = `${countRecords(option, recordsByDate)} records`;
    }
}

window.addEventListener('pageshow', renderAnalytics);
window.addEventListener('protect-auth-ready', renderAnalytics);
window.addEventListener('protect-cases-updated', renderAnalytics);
ProtectVisits.watch(renderAnalytics, analyticsSyncStatus);
new ResizeObserver(() => {
    const period = getAnalyticsPeriod();
    renderActivityChart(getActivity(period, countRecords(period, ProtectStore.recordsAddedByDate())));
}).observe(activityChart);
renderAnalytics();
