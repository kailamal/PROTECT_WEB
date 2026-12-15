const activityCategories = [
    { key: 'records', label: 'Records' },
    { key: 'documents', label: 'Documents' },
    { key: 'walk-ins', label: 'Walk-ins' }
];
const activityDate = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
});
const dailyCountsDate = document.getElementById('daily-counts-date');
const dailyCountsBreakdown = document.getElementById('completed-appointments-breakdown');
const appointmentChart = document.getElementById('appointment-chart');
let selectedDailyDate = '';
const dailyDate = () => selectedDailyDate || activityDate.format(new Date());

function activityCountsForDate(date) {
    const records = ProtectStore.recordsAddedByDate().get(date) ?? 0;
    const documents = ProtectStore.documentsReceivedOn(date);
    const walkIns = ProtectVisits.load().filter(visit => visit.date === date).length;
    return [records, documents, walkIns];
}

function svgElement(name, attributes, label = '') {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (label) element.textContent = label;
    return element;
}

function renderAppointmentChart(date, counts) {
    const chart = appointmentChart;
    chart.removeAttribute('hidden');
    chart.replaceChildren();

    const axisMax = Math.max(50, Math.ceil(Math.max(...counts) / 50) * 50);
    const width = chart.clientWidth || 600;
    const left = 42;
    const right = width - 12;
    const top = 20;
    const baseline = 165;
    const x = (left + right) / 2;
    const categoryWidth = (right - left) / activityCategories.length;
    const barWidth = Math.min(52, categoryWidth * 0.5);
    chart.setAttribute('viewBox', `0 0 ${width} 200`);
    chart.setAttribute('aria-label', `Daily records, documents, and walk-ins on a count scale from 0 to ${axisMax}. See Daily counts for exact values.`);
    const countFormat = new Intl.NumberFormat('en-US');
    const yForCount = count => baseline - (baseline - top) * count / axisMax;

    chart.append(
        svgElement('path', {
            d: `M ${left} ${top} V ${baseline} H ${right}`,
            class: 'appointment-chart-axis'
        })
    );
    for (let count = 0; count <= axisMax; count += axisMax / 5) {
        chart.append(svgElement('text', {
            x: left - 8, y: yForCount(count), 'text-anchor': 'end',
            'dominant-baseline': 'middle', class: 'appointment-axis-label'
        }, countFormat.format(count)));
    }
    activityCategories.forEach(({ key, label }, categoryIndex) => {
        const count = counts[categoryIndex];
        if (!count) return;
        const barX = left + (categoryIndex + 0.5) * categoryWidth - barWidth / 2;
        const y = yForCount(count);
        const bar = svgElement('rect', {
            x: barX, y, width: barWidth, height: baseline - y, class: `appointment-bar ${key}`
        });
        bar.append(svgElement('title', {}, `${date} · ${label} · ${countFormat.format(count)}`));
        chart.append(bar, svgElement('text', {
            x: barX + barWidth / 2, y: y - 4, 'text-anchor': 'middle',
            class: 'appointment-bar-label'
        }, countFormat.format(count)));
    });
    chart.append(svgElement('text', { x, y: 184, 'text-anchor': 'middle', class: 'appointment-axis-label' }, date));
}

function renderCompletedAppointments() {
    const today = activityDate.format(new Date());
    dailyCountsDate.max = today;
    if (selectedDailyDate > today) selectedDailyDate = '';
    const date = selectedDailyDate || today;
    if (dailyCountsDate.value !== date) dailyCountsDate.value = date;

    const counts = activityCountsForDate(date);
    document.getElementById('completed-appointments-total').textContent =
        counts.some(count => count > 0) ? '' : 'No activity recorded for this date.';
    renderAppointmentChart(date, counts);
    const row = document.createElement('tr');
    row.insertCell().textContent = date;
    for (const count of counts) row.insertCell().textContent = count;
    document.getElementById('completed-appointments-dates').replaceChildren(row);
}

dailyCountsDate.addEventListener('change', () => {
    const today = activityDate.format(new Date());
    const date = dailyCountsDate.value;
    selectedDailyDate = date && date < today ? date : '';
    renderCompletedAppointments();
    syncDocumentCount();
});
dailyCountsBreakdown.addEventListener('toggle', () => {
    if (dailyCountsBreakdown.open) renderCompletedAppointments();
});

function renderCaseSummary() {
    const records = ProtectStore.load();
    const statusKeys = new Map([
        ['Active Supervision', 'active'],
        ['Terminated', 'terminated'],
        ['Absconding probationer', 'absconding']
    ]);
    const counts = { active: 0, terminated: 0, absconding: 0, closed: 0, other: 0 };
    for (const record of records) {
        const status = record.archived ? 'closed' : statusKeys.get(ProtectStore.caseStatus(record)) || 'other';
        counts[status]++;
    }

    const total = records.length;
    const share = total ? counts.active / total * 100 : 0;
    document.getElementById('active-share').textContent = total ? `${share.toFixed(1)}%` : '—';
    document.getElementById('active-share-description').textContent =
        total ? `${counts.active} of ${total} total cases` : 'No cases recorded';
    document.getElementById('active-share-ring').style.setProperty('--share', `${share}%`);
    for (const [status, count] of Object.entries(counts)) {
        const metric = document.getElementById(`${status}-total`);
        if (metric) metric.textContent = count;
    }
}

function renderAnalytics() {
    renderCaseSummary();
    renderCompletedAppointments();
}

window.addEventListener('protect-auth-ready', renderAnalytics);
ProtectVisits.watch(renderCompletedAppointments, document.getElementById('walk-in-sync-status'));
const syncDocumentCount = ProtectStore.watchDocumentCount(dailyDate, renderCompletedAppointments);
new ResizeObserver(() => {
    const date = dailyDate();
    renderAppointmentChart(date, activityCountsForDate(date));
}).observe(appointmentChart);
renderAnalytics();
