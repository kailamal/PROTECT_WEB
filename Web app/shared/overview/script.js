const date = document.getElementById('dashboard-date');
const manilaDate = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
});
const monthName = new Intl.DateTimeFormat('en-PH', { month: 'long', timeZone: 'UTC' });
const dayLabel = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' });
const attentionList = document.getElementById('attention-list');
const attentionEmpty = document.getElementById('attention-empty');
const attentionEmptyMessage = document.getElementById('attention-empty-message');

attentionList.addEventListener('scroll', () => {
    attentionList.classList.toggle('is-scrolled', attentionList.scrollTop > 1);
}, { passive: true });

const periods = [
    { mode: 'day', prefix: '' },
    { mode: 'month', prefix: 'monthly-' },
    { mode: 'year', prefix: 'yearly-' }
].map(({ mode, prefix }) => ({
    mode,
    recordsTitle: document.getElementById(`${prefix}records-added-title`),
    documentsTitle: document.getElementById(`${prefix}documents-received-title`),
    recordsCount: document.getElementById(`${prefix}records-added-count`),
    documentsCount: document.getElementById(`${prefix}documents-received-count`)
}));
const pendingDocumentPeriods = new Set();

let today = manilaDate.format(new Date());
date.value = today;

function renderActivity() {
    const currentDay = manilaDate.format(new Date());
    if (!date.value || (date.value === today && today !== currentDay)) date.value = currentDay;
    window.ProtectCalendar?.refresh(date);
    today = currentDay;

    const selectedDate = date.value;
    const [year, month] = selectedDate.split('-');
    const selectedMonth = `${year}-${month}`;
    const selectedMonthName = monthName.format(new Date(`2000-${month}-01T00:00:00Z`));
    const recordsByDate = ProtectStore.recordsAddedByDate();
    let monthlyTotal = 0;
    let yearlyTotal = 0;

    for (const [activityDate, count] of recordsByDate) {
        if (!activityDate.startsWith(`${year}-`)) continue;
        yearlyTotal += count;
        if (activityDate.startsWith(`${selectedMonth}-`)) monthlyTotal += count;
    }

    const totals = {
        day: { key: selectedDate, label: selectedDate === today ? 'Today' : dayLabel.format(new Date(selectedDate)), count: recordsByDate.get(selectedDate) || 0 },
        month: { key: selectedMonth, label: `${selectedMonthName} ${year}`, count: monthlyTotal },
        year: { key: year, label: year, count: yearlyTotal }
    };

    for (const period of periods) {
        const { key, label, count } = totals[period.mode];
        period.recordsTitle.textContent = label;
        period.documentsTitle.textContent = label;
        period.recordsCount.textContent = count;
        void refreshDocumentCount(period, selectedDate, key);
    }
}

async function refreshDocumentCount(period, activityDate, key) {
    const requestKey = `${period.mode}:${key}`;
    if (period.requestKey !== requestKey) {
        period.requestKey = requestKey;
        period.documentsCount.textContent = '\u2014';
    }
    if (!window.ProtectAuthReady || pendingDocumentPeriods.has(requestKey)) return;
    pendingDocumentPeriods.add(requestKey);

    try {
        const args = { activity_date: activityDate };
        const isDaily = period.mode === 'day';
        if (!isDaily) args.activity_period = period.mode;
        const rpc = isDaily ? 'shared_document_count' : 'shared_document_period_count';
        const { data, error } = await window.ProtectAuth.client.rpc(rpc, args);
        if (!error && Number.isSafeInteger(data) && period.requestKey === requestKey) {
            period.documentsCount.textContent = data;
        }
    } catch {
        // Keep the last count for this period while reconnecting.
    } finally {
        pendingDocumentPeriods.delete(requestKey);
    }
}

const attentionNameOrder = new Intl.Collator(undefined, { sensitivity: 'base' });

function renderAttention() {
    const status = 'Absconding probationer';
    const entries = ProtectStore.load()
        .filter(record => ProtectStore.caseStatus(record) === status)
        .sort((first, second) => attentionNameOrder.compare(
            (first.client || '').trim(),
            (second.client || '').trim()
        ))
        .map(record => {
            const entry = document.createElement('li');
            const name = document.createElement('strong');
            name.textContent = record.client;
            const label = document.createElement('span');
            label.textContent = status;
            entry.append(name, label);
            return entry;
        });

    attentionList.replaceChildren(...entries);
    attentionList.hidden = entries.length === 0;
    attentionEmpty.hidden = entries.length > 0;
    if (window.ProtectAuthReady) {
        attentionEmptyMessage.textContent = 'No cases marked Absconding probationer.';
    }
}

function renderOverview() {
    renderActivity();
    renderAttention();
}

date.addEventListener('change', () => {
    today = manilaDate.format(new Date());
    renderActivity();
});
window.addEventListener('pageshow', renderOverview);
window.addEventListener('protect-auth-ready', renderOverview);
window.addEventListener('protect-cases-updated', renderOverview);
window.addEventListener('focus', renderActivity);
window.setInterval(() => {
    if (!document.hidden) renderActivity();
}, 10000);
renderOverview();
