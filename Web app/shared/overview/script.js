const dialog = document.getElementById('details-dialog');
const manilaDate = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
});
const recordsAddedCount = document.getElementById('records-added-count');
const documentCount = document.getElementById('document-count');
const attentionCases = document.getElementById('attention-cases');

function renderDailySummary() {
    if (ProtectStore.error) return;
    const today = manilaDate.format(new Date());
    recordsAddedCount.textContent = ProtectStore.recordsAddedByDate().get(today) ?? 0;
    documentCount.textContent = ProtectStore.documentsReceivedOn(today);
}

function renderAttentionCases() {
    const status = 'Absconding probationer';
    const cases = ProtectStore.load().filter(record =>
        ProtectStore.caseStatus(record) === status || ProtectStore.followUpOverdue(record));
    attentionCases.replaceChildren();

    if (cases.length === 0) {
        const cell = attentionCases.insertRow().insertCell();
        cell.colSpan = 2;
        cell.textContent = ProtectStore.error ? 'Could not load cases.' : 'No absconding or overdue follow-up cases.';
        return;
    }

    for (const record of cases) {
        const row = attentionCases.insertRow();
        const link = document.createElement('a');
        link.href = `../record/recordnames/recordnames.html?case=${encodeURIComponent(record.caseId)}#follow-ups`;
        link.textContent = record.docket ? `${record.client} · ${record.docket}` : record.client;
        row.insertCell().append(link);
        row.insertCell().textContent = ProtectStore.caseStatus(record) === status
            ? status : 'Follow-up overdue · Review needed';
    }
}

window.addEventListener('protect-auth-ready', () => {
    renderDailySummary();
    renderAttentionCases();
});
ProtectStore.watchDocumentCount(() => manilaDate.format(new Date()), renderDailySummary);
