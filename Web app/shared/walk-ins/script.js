'use strict';

const byId = id => document.getElementById(id);
const logCard = byId('walk-in-log');
const walkInDate = byId('walk-in-date');
walkInDate.value = ProtectVisits.today();

function makeCell(text) {
    const td = document.createElement('td');
    td.textContent = text;
    return td;
}

function showVisit(visit) {
    byId('visit-title').textContent = visit.name;
    byId('visit-details').replaceChildren();
    [['Time', ProtectVisits.formatTime(visit.time)], ['Date', ProtectVisits.formatDate(visit.date)], ['Purpose', visit.purpose],
        ['Assigned staff', visit.assigned_staff || '\u2014'],
        ['Case ID', visit.caseId || 'No linked case']].forEach(([label, value]) => {
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = label;
        dd.textContent = value;
        byId('visit-details').append(dt, dd);
    });
    byId('case-link').hidden = !visit.caseId;
    byId('case-link').style.display = visit.caseId ? '' : 'none';
    byId('case-link').href = visit.caseId
        ? `../record/recordnames/recordnames.html?case=${encodeURIComponent(visit.caseId)}`
        : '../record/record.html';
    byId('visit-note').textContent = visit.caseId
        ? 'Open the linked case to review client information.'
        : 'No linked client record is available.';
    byId('visit-dialog').showModal();
}

function renderVisits() {
    const selectedDate = walkInDate.value || ProtectVisits.today();
    walkInDate.value = selectedDate;
    window.ProtectCalendar?.refresh(walkInDate);
    const visits = ProtectVisits.load().filter(visit => visit.date === selectedDate);
    byId('walk-in-count').textContent = `${visits.length} ${visits.length === 1 ? 'visit' : 'visits'} recorded`;
    byId('walk-in-body').replaceChildren();
    byId('walk-in-empty').hidden = visits.length > 0;
    byId('walk-in-empty').querySelector('span').textContent = 'No walk-ins recorded for this date.';
    visits.forEach(visit => {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'visit-button';
        button.textContent = visit.name;
        button.setAttribute('aria-label', `View visit for ${visit.name}`);
        button.addEventListener('click', () => showVisit(visit));
        td.append(button);
        const staff = makeCell(visit.assigned_staff || '\u2014');
        staff.className = 'visit-staff';
        tr.append(td, makeCell(ProtectVisits.formatTime(visit.time)),
            makeCell(ProtectVisits.formatDate(visit.date)), makeCell(visit.purpose), staff);
        byId('walk-in-body').append(tr);
    });
    fitLogCardAboveProfile();
}

function fitLogCardAboveProfile() {
    const sidebarFooter = document.querySelector('.sidebar-footer');
    if (!sidebarFooter || window.matchMedia('(max-width: 650px)').matches) {
        logCard.style.height = '';
        logCard.style.maxHeight = '';
        return;
    }

    const availableHeight = sidebarFooter.getBoundingClientRect().top -
        logCard.getBoundingClientRect().top - 12;
    if (availableHeight > 0) {
        logCard.style.height = `${Math.floor(availableHeight)}px`;
        logCard.style.maxHeight = `${Math.floor(availableHeight)}px`;
    } else {
        logCard.style.height = '';
        logCard.style.maxHeight = '';
    }
}

byId('close-visit').addEventListener('click', () => byId('visit-dialog').close());
walkInDate.addEventListener('change', () => {
    if (!walkInDate.value) walkInDate.value = ProtectVisits.today();
    renderVisits();
});
window.addEventListener('resize', fitLogCardAboveProfile);
window.addEventListener('load', fitLogCardAboveProfile);
ProtectVisits.watch(renderVisits, byId('walk-in-sync'));
