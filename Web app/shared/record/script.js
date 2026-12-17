'use strict';

let records = ProtectStore.load();

const byId = id => document.getElementById(id);
const clientNameOrder = new Intl.Collator(undefined, { sensitivity: 'base' });
const recordListBox = document.querySelector('#records-page .table-container');
const recordListFooter = document.querySelector('#records-page .table-footer');
const recordMain = recordListBox.closest('main');
const categoriesByStatus = {
    'Active Supervision': 'Probation Supervision',
    'Absconding probationer': 'Probation Supervision',
    'Under Investigation': 'Probation Integration'
};
let currentView = 'active';
const savingStatuses = new Set();
const caseStatuses = ['Absconding probationer', 'Active Supervision', 'Under Investigation', 'Terminate'];
const terminatedStatuses = ['Terminated'];

function fitRecordListToViewport() {
    if (window.matchMedia('(max-width: 650px)').matches) {
        recordListBox.style.maxHeight = '';
        return;
    }

    const availableHeight = recordMain.getBoundingClientRect().bottom -
        recordListBox.getBoundingClientRect().top -
        recordListFooter.getBoundingClientRect().height -
        parseFloat(getComputedStyle(recordListFooter).marginTop || '0') - 12;
    recordListBox.style.maxHeight = `${Math.max(120, Math.floor(availableHeight))}px`;
}

function formatDate(value) {
    return new Date(`${value}T12:00:00`).toLocaleDateString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric'
    });
}

function filteredRecords() {
    const search = byId('search').value.trim().toLowerCase();
    const officer = byId('officer-filter').value;
    const status = byId('status-filter').value;
    const category = byId('category-filter').value;
    return records.filter(record => {
        const caseStatus = ProtectStore.caseStatus(record);
        if (record.archived !== (currentView === 'archived')) {
            return false;
        }
        const recordCategory = record.category || categoriesByStatus[caseStatus];
        const matchesCategory = !category || recordCategory === category;
        const matchesStatus = status === 'empty' ? !(caseStatus ?? '').trim() : !status || caseStatus === status;
        return matchesCategory &&
            `${record.client} ${record.docket || ''} ${record.caseId}`.toLowerCase().includes(search) &&
            (!officer || record.officer === officer) &&
            matchesStatus;
    }).sort((first, second) => clientNameOrder.compare(
        window.ProtectFormatClientName(first.client),
        window.ProtectFormatClientName(second.client)
    ));
}

function readCsv(text) {
    const source = text.replace(/^\uFEFF/, '');
    const field = /("(?:[^"]|"")*"|[^",\r\n]*)(,|\r\n|\n|\r|$)/gy;
    const rows = [];
    let row = [];
    let offset = 0;
    while (offset < source.length || row.length) {
        const match = field.exec(source);
        if (!match) throw new Error(`Invalid CSV near row ${rows.length + 1}.`);
        const [, value, delimiter] = match;
        row.push(value.startsWith('"') ? value.slice(1, -1).replaceAll('""', '"') : value);
        offset = field.lastIndex;
        if (delimiter !== ',') {
            rows.push(row);
            row = [];
        }
    }
    return rows;
}

function readImportRecords(rows, controls, excel = null) {
    const normalize = value => value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const fields = new Map(controls.map(control => [normalize(control.name), control]));
    const aliases = {
        clientname: 'client', caseclient: 'client', fullname: 'client', name: 'client',
        casetype: 'supervision', supervisiontype: 'supervision', ppadocketno: 'docket',
        ppadockettype: 'category', address: 'area', offensetestlabel: 'offense',
        rehabtype: 'rehab', compliance: 'complied', sampleclientid: 'number',
        supervisingincharge: 'sourceOfficer', supervisingofficeremail: 'sourceOfficerEmail',
        docketnumber: 'docket', criminalcaseno: 'criminalCase',
        educationalattainment: 'education', mobileno: 'contact', mobilenumber: 'contact',
        rehabtypeoutin: 'rehab', supervisionstart: 'start', supervisionend: 'end',
        supervisionstartdate: 'start', supervisionenddate: 'end',
        supervisionstartstatus: 'startStatus', supervisionendstatus: 'endStatus'
    };
    const metadata = ['number', 'sourceOfficer', 'sourceOfficerEmail'];
    function fieldName(header) {
        const key = normalize(header);
        return aliases[key] || fields.get(key)?.name;
    }
    const headerIndex = rows.findIndex(row => row.values.map(fieldName).includes('client'));
    if (headerIndex < 0) throw new Error('The file needs a Client, Client Name, or Name column.');
    const headers = rows[headerIndex].values;
    const columns = headers.map(fieldName);
    const mapped = columns.filter(Boolean);
    if (new Set(mapped).size !== mapped.length) {
        throw new Error('The file has duplicate column labels for the same record field.');
    }

    function readRecord({ values, number }) {
        if (values.slice(headers.length).some(value => value.trim())) {
            throw new Error(`Row ${number} has a different number of fields from the header.`);
        }
        const record = {};
        columns.forEach((name, column) => {
            if (!name) return;
            let value = (values[column] ?? '').trim();
            if (metadata.includes(name)) {
                record[name] = value;
                return;
            }
            if (name === 'category') {
                if (!value) return;
                if (value.toUpperCase() === 'PI') value = 'Probation Integration';
                if (value.toUpperCase() === 'PS') value = 'Probation Supervision';
            }
            if (name === 'supervision' && !value) return;
            if (name === 'supervision' && /^Probation (Integration|Supervision)$/i.test(value)) {
                record.sourceSupervisionType = value;
                value = 'Probation';
            }
            if (excel && ['start', 'end'].includes(name) && /^\d+(\.\d+)?$/.test(value)) {
                const serial = Math.floor(Number(value));
                const epoch = excel.date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 60 ? 31 : 30);
                const converted = new Date(epoch + serial * 86400000);
                if (!Number.isNaN(converted.getTime())) value = converted.toISOString().slice(0, 10);
            }
            const control = fields.get(normalize(name));
            if (!control) return;
            const input = control.cloneNode(true);
            if (value && input.tagName === 'SELECT') {
                const option = [...input.options].find(item => item.value.toLowerCase() === value.toLowerCase());
                if (!option && ['education', 'complied', 'startStatus', 'endStatus'].includes(name)) {
                    record[name] = value;
                    return;
                }
                value = option?.value ?? value;
            }
            input.value = value;
            if (input.value !== value || !input.checkValidity() ||
                (input.maxLength >= 0 && value.length > input.maxLength)) {
                throw new Error(`Row ${number}: enter a valid value for ${headers[column]}.`);
            }
            record[name] = value;
        });
        if (record.docket) {
            const docketPrefix = record.docket.match(/^(PI|PS)\s*-\s*/i)?.[1].toUpperCase();
            const prefix = record.category ? (record.category === 'Probation Supervision' ? 'PS' : 'PI') : docketPrefix;
            if (prefix) {
                record.category = prefix === 'PS' ? 'Probation Supervision' : 'Probation Integration';
                record.docket = `${prefix}-${record.docket.replace(/^(?:PI|PS)\s*-\s*/i, '')}`;
            }
        }
        return record;
    }

    const imported = [];
    const invalid = [];
    for (const row of rows.slice(headerIndex + 1)) {
        if (row.values.every(value => !value.trim())) continue;
        try {
            imported.push(readRecord(row));
        } catch (error) {
            invalid.push(error.message);
        }
    }
    return { imported, invalid };
}

function showActiveRecords() {
    records = ProtectStore.load();
    for (const id of ['search', 'officer-filter', 'status-filter', 'category-filter']) {
        byId(id).value = '';
    }
    document.querySelector('[data-view="active"]').click();
}

const importButton = byId('import-button');
const importFile = byId('import-file');

function matchingImportCases(incoming, cases) {
    const normalize = value => (value || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const docket = normalize(incoming.docket);
    const docketMatches = docket ? cases.filter(record => normalize(record.docket) === docket) : [];
    if (docketMatches.length) return docketMatches;

    const name = normalize(incoming.client);
    return cases.filter(record => (!docket || !normalize(record.docket)) && normalize(record.client) === name);
}

function reviewImport(imported) {
    const candidates = ProtectStore.load();
    const additions = [];

    for (const incoming of imported) {
        if (matchingImportCases(incoming, candidates).length) continue;
        const record = {
            ...incoming, supervision: incoming.supervision || 'Probation',
            caseId: crypto.randomUUID(), createdAt: new Date().toISOString(), status: ''
        };
        additions.push(record);
        candidates.push(record);
    }
    return additions;
}

async function saveUniqueImport(imported) {
    const additions = reviewImport(imported);
    if (additions.length) await ProtectStore.saveImport(additions, []);
    return additions.length;
}

async function saveImportInBatches(imported, reportProgress) {
    let batchSize = 20;
    let processed = 0;
    let added = 0;
    await ProtectStore.refresh();
    while (processed < imported.length) {
        const batch = imported.slice(processed, processed + batchSize);
        try {
            try {
                added += await saveUniqueImport(batch);
            } catch (error) {
                if (error.code !== '40001') throw error;
                await ProtectStore.refresh();
                added += await saveUniqueImport(batch);
            }
        } catch (error) {
            if (error.code !== '57014' || batch.length === 1) throw error;
            batchSize = Math.floor(batch.length / 2);
            continue;
        }
        processed += batch.length;
        reportProgress(added, processed);
    }
}

importButton.addEventListener('click', () => importFile.click());
importFile.addEventListener('change', async () => {
    const file = importFile.files[0];
    importFile.value = '';
    if (!file || importButton.disabled) return;
    const feedback = byId('feedback');
    importButton.disabled = true;
    feedback.textContent = 'Importing records…';
    let added = 0;
    try {
        const assignedOfficer = window.ProtectCurrentUser?.email;
        if (!assignedOfficer) throw new Error('Sign in to PROTECT before importing records.');
        if (!/\.(xlsx|csv)$/i.test(file.name)) {
            throw new Error('Choose an Excel (.xlsx) or CSV file.');
        }
        const controls = [...byId('record-form').querySelectorAll('input[name], select[name]')];
        const excel = /\.xlsx$/i.test(file.name) ? await window.readProtectWorkbook(await file.arrayBuffer()) : null;
        const rows = excel?.rows ?? readCsv(await file.text()).map((values, index) => ({ values, number: index + 1 }));
        const { imported, invalid } = readImportRecords(rows, controls, excel);
        if (!imported.length && !invalid.length) throw new Error('There are no records below the column headers.');
        await saveImportInBatches(imported, (saved, processed) => {
            added = saved;
            feedback.textContent = `Importing records… Checked ${processed} of ${imported.length}. Added ${added}.`;
        });
        showActiveRecords();
        const messages = [`Import complete. Added ${added}. Skipped ${imported.length - added} duplicates.`];
        if (invalid.length) {
            messages.push(`Skipped ${invalid.length} invalid rows. ${invalid.slice(0, 3).join(' ')}`);
        }
        feedback.textContent = messages.join(' ');
    } catch (error) {
        if (added) showActiveRecords();
        const reason = error.message || 'Could not import this file.';
        feedback.textContent = added
            ? `Import stopped after adding ${added} records. ${reason} Re-import the same file to continue.`
            : reason;
    } finally {
        importButton.disabled = false;
    }
});

function recordIcon(paths) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const pathData of paths) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', pathData);
        svg.append(path);
    }
    return svg;
}

function recordField(label, value, paths) {
    const td = document.createElement('td');
    td.className = 'record-detail-cell';
    td.setAttribute('role', 'cell');
    const heading = document.createElement('span');
    heading.className = 'record-field-label';
    heading.append(recordIcon(paths), document.createTextNode(label));
    const valueElement = document.createElement('span');
    valueElement.className = 'record-field-value';
    if (typeof value === 'string') valueElement.textContent = value || '\u2014';
    else valueElement.append(value);
    td.append(heading, valueElement);
    return td;
}

function showDetails(title, paragraphs) {
    byId('details-dialog').classList.remove('status-guide-dialog');
    byId('details-title').textContent = title;
    byId('details-content').replaceChildren(...paragraphs.map(text => {
        const p = document.createElement('p');
        p.textContent = text;
        return p;
    }));
    byId('details-dialog').showModal();
}

function showStatusGuide() {
    const statuses = [
        ['Absconding probationer', 'Difficult to contact or locate, and unresponsive or uncooperative during follow-ups.'],
        ['Active Supervision', 'Cooperates, communicates regularly, and submits daily reports.'],
        ['Under Investigation', 'Has yet to submit today’s report and is still being monitored.'],
        ['Terminate', 'The case is in its final supervision month and is awaiting final termination.'],
        ['Terminated', 'The case has been officially terminated and moved to Archived.']
    ];
    const dialog = byId('details-dialog');
    const list = document.createElement('ul');
    list.className = 'status-guide-list';

    for (const [status, description] of statuses) {
        const item = document.createElement('li');
        const dot = document.createElement('span');
        const text = document.createElement('p');
        const label = document.createElement('strong');

        dot.className = 'status-guide-dot';
        dot.setAttribute('aria-hidden', 'true');
        label.textContent = status;
        text.append(label, ` — ${description}`);
        item.append(dot, text);
        list.append(item);
    }

    dialog.classList.add('status-guide-dialog');
    byId('details-title').textContent = 'Case statuses';
    byId('details-content').replaceChildren(list);
    dialog.showModal();
}

function openRecord(record) {
    window.location.href = `recordnames/recordnames.html?case=${encodeURIComponent(record.caseId)}`;
}

async function saveCaseStatus(record, status) {
    if (![...caseStatuses, ...terminatedStatuses].includes(status) || savingStatuses.has(record.caseId) ||
        status === ProtectStore.caseStatus(record)) return;
    const updated = { ...record, archived: status === 'Terminated', status };
    const entry = {
        date: new Date().toLocaleDateString('en-GB', {
            day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Manila'
        }),
        title: `Case status changed to ${status}`
    };
    updated.history = [entry, ...(record.history || [])];
    const feedback = byId('feedback');
    savingStatuses.add(record.caseId);
    feedback.textContent = 'Saving case status…';
    try {
        const canWrite = window.ProtectCurrentProfile.role === 'supervisor' ||
            record.officerId === window.ProtectCurrentUser.id;
        if (canWrite) {
            await ProtectStore.update(updated);
        } else if (status === 'Terminated') {
            await ProtectStore.manageSharedCase(updated, 'terminate');
        } else {
            // Save the new status while the case is still archived so an unsuccessful
            // restore never exposes the case with its previous status.
            const statusUpdate = { ...updated, archived: record.archived };
            await ProtectStore.updateSharedOverview(statusUpdate, {
                client: record.client, supervision: record.supervision, status
            });
            if (record.archived && status !== 'Terminated') {
                await ProtectStore.manageSharedCase({ ...statusUpdate, archived: false }, 'restore');
            }
        }
        feedback.textContent = `Case status changed to ${status}.`;
    } catch {
        feedback.textContent = 'Could not complete the status change. Refresh the records and try again.';
    } finally {
        savingStatuses.delete(record.caseId);
        records = ProtectStore.load();
        render();
    }
}

function caseStatusControl(record) {
    const status = ProtectStore.caseStatus(record);
    const profile = window.ProtectCurrentProfile;
    const className = status ? `status status-${status.toLowerCase().replaceAll(' ', '-')}` : 'status';
    if (!profile?.is_active || !['supervisor', 'officer'].includes(profile.role)) {
        const badge = document.createElement('span');
        badge.className = className;
        badge.textContent = status || '\u2014';
        return badge;
    }

    const control = document.createElement('span');
    control.className = `${className} case-status-control`;
    const select = document.createElement('select');
    select.setAttribute('data-native-select', '');
    select.setAttribute('aria-label', `Case status for ${record.client}`);
    select.className = 'case-status-select';
    select.disabled = savingStatuses.has(record.caseId);
    const availableStatuses = status === 'Terminate' || status === 'Terminated'
        ? terminatedStatuses : caseStatuses;
    if (!availableStatuses.includes(status)) {
        const placeholder = new Option(status || 'Select status', status || '');
        placeholder.disabled = true;
        select.append(placeholder);
    }
    select.append(...availableStatuses.map(option => new Option(option, option)));
    select.value = status || '';
    select.addEventListener('change', () => {
        const selectedStatus = select.value;
        select.disabled = true;
        void saveCaseStatus(record, selectedStatus);
    });
    control.append(select);
    return control;
}

function render() {
    const officerFilter = byId('officer-filter');
    const selectedOfficer = officerFilter.value;
    const officers = new Map();
    for (const record of records) {
        if (!record.officer) continue;
        const label = ProtectStore.officerLabel(record);
        if (!officers.has(record.officer) || label !== record.officer) officers.set(record.officer, label);
    }
    officerFilter.replaceChildren(new Option('All officers', ''),
        ...[...officers].sort((first, second) => first[1].localeCompare(second[1]))
            .map(([officer, label]) => new Option(label, officer)));
    officerFilter.value = officers.has(selectedOfficer) ? selectedOfficer : '';

    const list = filteredRecords();
    const tbody = byId('records-body');
    tbody.replaceChildren();

    list.forEach(record => {
        const row = document.createElement('tr');
        row.dataset.caseId = record.caseId;
        row.setAttribute('role', 'row');
        row.tabIndex = 0;
        row.setAttribute('aria-label', `Open record for ${record.client}`);
        row.addEventListener('click', event => {
            if (!event.target.closest('.case-status-control')) openRecord(record);
        });
        row.addEventListener('keydown', event => {
            if (event.target === row && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
                openRecord(record);
            }
        });
        const clientCell = document.createElement('td');
        clientCell.className = 'record-client-cell';
        clientCell.setAttribute('role', 'cell');
        const avatar = document.createElement('span');
        avatar.className = 'record-avatar';
        avatar.setAttribute('aria-hidden', 'true');
        const initials = String(record.client || '').trim().split(/\s+/)
            .slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase();
        avatar.textContent = initials;
        if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(record.profilePhoto)) {
            const photo = document.createElement('img');
            photo.alt = '';
            photo.addEventListener('error', () => { avatar.textContent = initials; }, { once: true });
            photo.src = record.profilePhoto;
            avatar.replaceChildren(photo);
        }
        const identity = document.createElement('div');
        identity.className = 'record-identity';
        const name = document.createElement('span');
        name.className = 'client-name';
        name.textContent = window.ProtectFormatClientName(record.client);
        const id = document.createElement('span');
        id.className = 'case-id';
        id.textContent = record.docket || '\u2014';
        identity.append(name, id);
        clientCell.append(avatar, identity);
        row.append(
            clientCell,
            recordField('Case Type', record.supervision, ['M3 6h7l2 2h9v11H3z', 'M3 9h18']),
            recordField('Assigned Officer', ProtectStore.officerLabel(record), [
                'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
                'M4 21c.3-4.2 3.4-7 8-7s7.7 2.8 8 7'
            ]),
            recordField('Case Status', caseStatusControl(record), ['M3 12h4l3-7 4 14 3-7h4'])
        );
        tbody.append(row);
    });

    const archived = currentView === 'archived';
    const archivedCount = records.filter(record => record.archived).length;
    byId('active-count').textContent = records.length - archivedCount;
    byId('archived-count').textContent = archivedCount;
    byId('records-page').classList.toggle('archive-view', archived);
    document.querySelectorAll('[data-view]').forEach(tab => {
        const selected = tab.dataset.view === currentView;
        tab.classList.toggle('active', selected);
        tab.setAttribute('aria-pressed', String(selected));
    });

    const emptyState = byId('empty-state');
    emptyState.hidden = list.length > 0;
    byId('empty-state-message').textContent = archived && !archivedCount
        ? 'No archived cases yet.' : 'No matching records found.';
    byId('record-count').textContent = `${list.length} ${list.length === 1 ? 'record' : 'records'}`;

    window.ProtectSelects?.refreshAll();
    fitRecordListToViewport();
}

['search', 'officer-filter', 'category-filter'].forEach(id => {
    byId(id).addEventListener(id === 'search' ? 'input' : 'change', () => {
        recordListBox.scrollTop = 0;
        render();
    });
});

function applyStatusFilter() {
    const status = byId('status-filter').value;
    if (status === 'Terminated') currentView = 'archived';
    else if (status && status !== 'Terminate') currentView = 'active';
    recordListBox.scrollTop = 0;
    render();
}

byId('status-filter').addEventListener('change', applyStatusFilter);

document.querySelectorAll('[data-view]').forEach(button => {
    button.addEventListener('click', () => {
        currentView = button.dataset.view;
        byId('status-filter').value = '';
        recordListBox.scrollTop = 0;
        render();
    });
});

byId('status-guide').addEventListener('click', showStatusGuide);
window.addEventListener('resize', fitRecordListToViewport);
window.addEventListener('load', fitRecordListToViewport);
const recordForm = byId('record-form');
let additionalCases = [];
const birthdayInput = recordForm.querySelector('[name="dateOfBirth"]');
const clientNameInput = recordForm.querySelector('[name="client"]');
clientNameInput.addEventListener('blur', () => {
    clientNameInput.value = window.ProtectFormatClientName(clientNameInput.value);
});
function updateAgeFromBirthday() {
    const birthday = birthdayInput.value;
    const today = new Date();
    const todayValue = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    birthdayInput.max = todayValue;
    if (!birthday || birthday > todayValue) {
        document.getElementById('birthday-age-summary')?.replaceChildren();
        recordForm.querySelector('[name="age"]')?.remove();
        return;
    }
    const [year, month, day] = birthday.split('-').map(Number);
    let age = today.getFullYear() - year;
    if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age--;
    const ageSummary = document.getElementById('birthday-age-summary');
    if (ageSummary) ageSummary.textContent = `Age: ${age}`;
    let savedAge = recordForm.querySelector('[name="age"]');
    if (!savedAge) {
        savedAge = document.createElement('input');
        savedAge.type = 'hidden';
        savedAge.name = 'age';
        recordForm.append(savedAge);
    }
    savedAge.value = String(age);
}
birthdayInput.addEventListener('input', updateAgeFromBirthday);
birthdayInput.addEventListener('change', updateAgeFromBirthday);
birthdayInput.addEventListener('protect-calendar-ready', updateAgeFromBirthday);
updateAgeFromBirthday();
window.setInterval(updateAgeFromBirthday, 60 * 60 * 1000);
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateAgeFromBirthday();
});
const mobileInput = byId('mobile-contact');
const mobilePicker = window.intlTelInput(mobileInput, {
    initialCountry: 'ph',
    separateDialCode: true,
    validationNumberTypes: ['MOBILE', 'FIXED_LINE_OR_MOBILE']
});
const wizard = byId('record-wizard');
const wizardPanels = [...wizard.querySelectorAll('[data-record-step]')];
const wizardSteps = [...wizard.querySelectorAll('.wizard-steps li')];
const photoInput = byId('profile-photo');
const submitRecord = byId('wizard-submit');
const formError = byId('form-error');
const offenseInput = byId('offense');
const offenseControl = byId('offense-control');
const offenseToggle = byId('offense-toggle');
const offenseMenu = byId('offense-options');
const offenseValues = Array.from(byId('offense-options-source').options, option => option.value);
let recordStep = 0;
let profilePhoto = '';
let offenseMenuOpen = false;
let activeOffenseIndex = -1;
let visibleOffenseValues = [];
let suppressOffenseInput = false;

document.body.append(offenseMenu);

function closeOffenseMenu() {
    offenseMenuOpen = false;
    offenseMenu.hidden = true;
    offenseInput.setAttribute('aria-expanded', 'false');
    offenseToggle.setAttribute('aria-expanded', 'false');
    offenseToggle.setAttribute('aria-label', 'Show offense options');
    offenseInput.removeAttribute('aria-activedescendant');
    activeOffenseIndex = -1;
}

function positionOffenseMenu() {
    const rect = offenseInput.getBoundingClientRect();
    const maxHeight = Math.max(80, Math.min(280, window.innerHeight - 24));
    const width = Math.min(rect.width, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    offenseMenu.style.maxHeight = `${maxHeight}px`;
    offenseMenu.style.width = `${width}px`;

    const menuHeight = Math.min(offenseMenu.scrollHeight, maxHeight);
    const fitsBelow = rect.bottom + menuHeight + 8 <= window.innerHeight;
    const top = fitsBelow ? rect.bottom + 4 : Math.max(8, rect.top - menuHeight - 4);
    offenseMenu.dataset.placement = fitsBelow ? 'below' : 'above';
    offenseMenu.style.left = `${left}px`;
    offenseMenu.style.top = `${top}px`;
}

function renderOffenseOptions(query) {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const selectedValue = offenseInput.value.trim().toLocaleLowerCase();
    visibleOffenseValues = offenseValues
        .map((value, index) => ({ value, index }))
        .filter(option => option.value.toLocaleLowerCase().includes(normalizedQuery));

    const options = visibleOffenseValues.map(({ value, index }) => {
        const option = document.createElement('div');
        option.id = `offense-option-${index}`;
        option.className = 'app-select-option';
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(value.toLocaleLowerCase() === selectedValue));

        const checkmark = document.createElement('span');
        checkmark.className = 'app-select-check';
        checkmark.setAttribute('aria-hidden', 'true');
        checkmark.textContent = '\u2713';
        const label = document.createElement('span');
        label.textContent = value;
        option.append(checkmark, label);

        option.addEventListener('pointerdown', event => event.preventDefault());
        option.addEventListener('click', () => {
            closeOffenseMenu();
            offenseInput.value = value;
            suppressOffenseInput = true;
            offenseInput.dispatchEvent(new Event('input', { bubbles: true }));
            offenseInput.dispatchEvent(new Event('change', { bubbles: true }));
            suppressOffenseInput = false;
            offenseInput.focus({ preventScroll: true });
        });
        return option;
    });

    if (!options.length) {
        const emptyOption = document.createElement('div');
        emptyOption.className = 'app-select-option';
        emptyOption.setAttribute('role', 'option');
        emptyOption.setAttribute('aria-disabled', 'true');
        emptyOption.setAttribute('aria-selected', 'false');
        emptyOption.textContent = 'No matching offenses';
        options.push(emptyOption);
    }

    offenseMenu.replaceChildren(...options);
    offenseMenu.scrollTop = 0;
    offenseInput.removeAttribute('aria-activedescendant');
    activeOffenseIndex = -1;
}

function openOffenseMenu(query = offenseInput.value) {
    renderOffenseOptions(query);
    offenseMenu.hidden = false;
    offenseMenuOpen = true;
    offenseInput.setAttribute('aria-expanded', 'true');
    offenseToggle.setAttribute('aria-expanded', 'true');
    offenseToggle.setAttribute('aria-label', 'Hide offense options');
    positionOffenseMenu();
}

function moveActiveOffense(direction) {
    if (!visibleOffenseValues.length) return;
    activeOffenseIndex = activeOffenseIndex < 0
        ? (direction > 0 ? 0 : visibleOffenseValues.length - 1)
        : Math.max(0, Math.min(activeOffenseIndex + direction, visibleOffenseValues.length - 1));
    offenseMenu.querySelectorAll('[role="option"]').forEach(option => delete option.dataset.active);
    const option = byId(`offense-option-${visibleOffenseValues[activeOffenseIndex].index}`);
    option.dataset.active = 'true';
    offenseInput.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
}

function showRecordStep(step) {
    closeOffenseMenu();
    recordStep = step;
    wizard.classList.toggle('is-reviewing', step === 2);
    wizardPanels.forEach((panel, index) => { panel.hidden = index !== step; });
    wizardSteps.forEach((item, index) => {
        item.classList.toggle('is-complete', index < step);
        if (index === step) item.setAttribute('aria-current', 'step');
        else item.removeAttribute('aria-current');
    });
    byId('back-button').hidden = step === 0;
    byId('back-button').textContent = 'Back';
    if (step === 1) byId('case-officer').value = currentOfficerLabel() || 'Unassigned';
    submitRecord.textContent = step === 2 ? 'Create record' : 'Continue';
    byId('wizard-hint').textContent = [
        'Step 1 of 3 \u00b7 Next: add court and supervision details.',
        'Step 2 of 3 \u00b7 Next: review your entries.',
        recordAssignmentNote()
    ][step];
    formError.textContent = '';
    wizardPanels[step].querySelector('h2').focus();
}

function updatePhotoPreview() {
    const preview = byId('photo-preview');
    preview.hidden = !profilePhoto;
    if (profilePhoto) preview.src = profilePhoto;
    else preview.removeAttribute('src');
    byId('remove-photo').hidden = !profilePhoto;
}

function closeRecordWizard() {
    closeOffenseMenu();
    wizard.hidden = true;
    byId('records-page').hidden = false;
    recordForm.reset();
    additionalCases = [];
    mobilePicker.setNumber('');
    mobilePicker.setCountry('ph');
    byId('review-personal').replaceChildren();
    byId('review-case').replaceChildren();
    profilePhoto = '';
    submitRecord.disabled = false;
    updatePhotoPreview();
    byId('new-button').focus();
}

byId('new-button').addEventListener('click', () => {
    additionalCases = [];
    formError.textContent = '';
    byId('records-page').hidden = true;
    wizard.hidden = false;
    showRecordStep(0);
    byId('new-title').focus();
});
byId('cancel-button').addEventListener('click', closeRecordWizard);
byId('back-button').addEventListener('click', () => showRecordStep(recordStep - 1));
offenseInput.addEventListener('focus', () => openOffenseMenu());
offenseInput.addEventListener('input', () => {
    if (!suppressOffenseInput) openOffenseMenu(offenseInput.value);
});
offenseInput.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!offenseMenuOpen) openOffenseMenu(offenseInput.value);
        moveActiveOffense(event.key === 'ArrowDown' ? 1 : -1);
    } else if ((event.key === 'Home' || event.key === 'End') && offenseMenuOpen && visibleOffenseValues.length) {
        event.preventDefault();
        activeOffenseIndex = event.key === 'Home' ? -1 : visibleOffenseValues.length;
        moveActiveOffense(event.key === 'Home' ? 1 : -1);
    } else if (event.key === 'Enter' && offenseMenuOpen && visibleOffenseValues.length) {
        event.preventDefault();
        const selectedIndex = activeOffenseIndex >= 0 ? activeOffenseIndex : 0;
        byId(`offense-option-${visibleOffenseValues[selectedIndex].index}`).click();
    } else if (event.key === 'Escape' && offenseMenuOpen) {
        event.preventDefault();
        closeOffenseMenu();
    } else if (event.key === 'Tab' && offenseMenuOpen) {
        closeOffenseMenu();
    }
});
offenseToggle.addEventListener('pointerdown', event => event.preventDefault());
offenseToggle.addEventListener('click', () => {
    if (offenseMenuOpen) {
        closeOffenseMenu();
        return;
    }
    offenseInput.focus({ preventScroll: true });
    openOffenseMenu('');
});
offenseControl.addEventListener('focusout', event => {
    if (!offenseControl.contains(event.relatedTarget) && !offenseMenu.contains(event.relatedTarget)) {
        closeOffenseMenu();
    }
});
document.addEventListener('pointerdown', event => {
    if (offenseMenuOpen && !offenseControl.contains(event.target) && !offenseMenu.contains(event.target)) {
        closeOffenseMenu();
    }
});
window.addEventListener('resize', closeOffenseMenu);
window.addEventListener('scroll', event => {
    if (offenseMenuOpen && !offenseMenu.contains(event.target)) closeOffenseMenu();
}, true);
for (const key of ['start', 'end']) {
    const date = recordForm.elements[key];
    const status = recordForm.elements[`${key}Status`];
    date.addEventListener('input', () => { if (date.value) status.value = ''; });
    status.addEventListener('change', () => {
        if (status.value) date.value = '';
        window.ProtectCalendar?.refresh(date);
    });
}
byId('upload-photo').addEventListener('click', () => photoInput.click());
byId('remove-photo').addEventListener('click', () => {
    photoInput.value = '';
    profilePhoto = '';
    submitRecord.disabled = false;
    formError.textContent = '';
    updatePhotoPreview();
    byId('upload-photo').focus();
});

photoInput.addEventListener('change', async () => {
    const file = photoInput.files[0];
    if (!file) return;
    formError.textContent = '';
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 5 * 1024 * 1024) {
        photoInput.value = '';
        submitRecord.disabled = false;
        formError.textContent = 'Choose a JPG or PNG photo up to 5 MB.';
        return;
    }
    submitRecord.disabled = true;
    try {
        const bitmap = await createImageBitmap(file);
        try {
            if (photoInput.files[0] !== file) return;
            const canvas = document.createElement('canvas');
            const size = Math.min(bitmap.width, bitmap.height);
            canvas.width = canvas.height = Math.min(size, 256);
            canvas.getContext('2d').drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2,
                size, size, 0, 0, canvas.width, canvas.height);
            profilePhoto = canvas.toDataURL('image/jpeg', .85);
            updatePhotoPreview();
        } finally {
            bitmap.close();
        }
    } catch (error) {
        if (photoInput.files[0] === file) formError.textContent = 'This photo could not be opened. Choose another image.';
    } finally {
        if (photoInput.files[0] === file) {
            photoInput.value = '';
            submitRecord.disabled = false;
        }
    }
});

function currentOfficerLabel() {
    const user = window.ProtectCurrentUser;
    return ProtectStore.profileName(user) || user?.email;
}

function recordAssignmentNote() {
    const officer = currentOfficerLabel();
    const assignment = officer ? `The new case will be assigned to ${officer}.` : 'The new case will be unassigned.';
    return `${assignment} Documents can be added after creation.`;
}

function reviewEntries(panel, record) {
    return [...panel.querySelectorAll('.wizard-grid label')].filter(label => label.control?.name).map(label => {
        const field = label.control;
        let value = record[field.name];
        if (field.name === 'contact' && value) {
            const digits = value.replace(/\D/g, '');
            value = digits.length > 4 ? `\u2022\u2022\u2022\u2022 \u2022\u2022\u2022 ${digits.slice(-4)}` : '\u2022\u2022\u2022\u2022';
        }
        if (field.type === 'date') value = value ? formatDate(value) : record[`${field.name}Status`];
        return [label.firstChild.textContent.trim(), value];
    });
}

function renderReviewEntries(list, entries) {
    list.replaceChildren(...entries.map(([label, value]) => {
        const group = document.createElement('div');
        const term = document.createElement('dt');
        const detail = document.createElement('dd');
        term.textContent = label;
        detail.textContent = value || '\u2014';
        group.append(term, detail);
        return group;
    }));
}

function reviewRecord(record) {
    const personal = reviewEntries(wizardPanels[0], record);
    personal.push(['Profile photo', record.profilePhoto ? 'Attached' : 'Not added \u00b7 Optional']);
    const caseDetails = reviewEntries(wizardPanels[1], record);
    caseDetails.splice(1, 0, ['Category', record.category]);
    caseDetails.push(['Supervising-in-Charge', currentOfficerLabel() || record.officer]);
    renderReviewEntries(byId('review-personal'), personal);
    renderReviewEntries(byId('review-case'), caseDetails);
    additionalCases.forEach((entry, index) => {
        const heading = document.createElement('h3');
        heading.textContent = `Additional case ${index + 1}`;
        byId('review-case').append(heading);
        renderReviewEntries(byId('review-case'), [
            ['Category', entry.category], ['Docket No.', entry.docket], ['Court', entry.court],
            ['Criminal case no.', entry.criminalCase], ['Offense', entry.offense],
            ['Rehab Type (OUT/IN)', entry.rehab], ['Complied', entry.complied]
        ]);
    });
}

byId('add-case-entry').addEventListener('click', () => {
    const value = name => recordForm.querySelector(`[name="${name}"]`)?.value.trim() || '';
    const entry = { category: value('category'), docket: value('docket'), court: value('court'),
        criminalCase: value('criminalCase'), offense: value('offense'), rehab: value('rehab'), complied: value('complied') };
    if (!entry.offense && !entry.docket && !entry.criminalCase) {
        formError.textContent = 'Enter an offense or case number before adding another case.';
        offenseInput.focus();
        return;
    }
    additionalCases.push(entry);
    for (const key of ['docket', 'court', 'criminalCase', 'offense', 'rehab', 'complied']) {
        const field = recordForm.querySelector(`[name="${key}"]`);
        if (field) field.value = '';
    }
    formError.textContent = `Case ${additionalCases.length} added. Enter the next case details.`;
    offenseInput.focus();
});

recordForm.addEventListener('submit', async event => {
    event.preventDefault();
    closeOffenseMenu();
    if (submitRecord.disabled) return;
    formError.textContent = '';
    for (const field of wizardPanels[recordStep].querySelectorAll('input[name], select[name]')) {
        if (!field.reportValidity()) return;
        if (field.required && !field.value.trim()) {
            formError.textContent = `Enter a ${field.labels[0].firstChild.textContent.trim().toLowerCase()}.`;
            field.focus();
            return;
        }
    }

    const record = Object.fromEntries([...new FormData(recordForm)].map(([key, value]) => [key, value.trim()]));
    record.client = window.ProtectFormatClientName(record.client);
    if (!/^.+,\s+\S+\s+[\p{L}]\.$/u.test(record.client)) {
        formError.textContent = 'Enter the client name as Last, First, and middle initial (for example, Rivera, Abigail S.).';
        clientNameInput.focus();
        return;
    }
    if (record.contact) {
        if (!/^[+\d\s().-]+$/.test(record.contact) || !mobilePicker.isValidNumber()) {
            if (recordStep !== 0) showRecordStep(0);
            formError.textContent = 'Enter a valid mobile number for the selected country.';
            mobileInput.focus();
            return;
        }
        record.contact = mobilePicker.getNumber();
    }
    if (record.docket) {
        const prefix = record.category === 'Probation Supervision' ? 'PS' : 'PI';
        record.docket = `${prefix}-${record.docket.replace(/^(?:PI|PS)\s*-\s*/i, '')}`;
    }
    record.status = '';
    record.officer = window.ProtectCurrentUser?.email || 'Unassigned';
    if (profilePhoto) record.profilePhoto = profilePhoto;
    const casesToSave = [record, ...additionalCases.map(entry => ({ ...record, ...entry }))];
    casesToSave.forEach(caseRecord => {
        if (caseRecord.docket) {
            const prefix = caseRecord.category === 'Probation Supervision' ? 'PS' : 'PI';
            caseRecord.docket = `${prefix}-${caseRecord.docket.replace(/^(?:PI|PS)\s*-\s*/i, '')}`;
        }
    });

    if (recordStep < 2) {
        if (recordStep === 1) reviewRecord(record);
        showRecordStep(recordStep + 1);
        return;
    }
    const createdAt = new Date().toISOString();
    casesToSave.forEach(caseRecord => { caseRecord.caseId = crypto.randomUUID(); caseRecord.createdAt = createdAt; });
    submitRecord.disabled = true;
    try {
        await ProtectStore.createMany(casesToSave);
    } catch {
        formError.textContent = 'Could not save this record to Supabase. Check your connection and account access.';
        return;
    } finally {
        submitRecord.disabled = false;
    }
    closeRecordWizard();
    showActiveRecords();
});

document.querySelectorAll('[data-section]').forEach(button => {
    button.addEventListener('click', () => showDetails(button.dataset.section, [
        'This section has not been connected yet. Use Overview or Records to visit the available pages.'
    ]));
});

render();

window.addEventListener('protect-account-updated', render);

const moveBrowserRecords = byId('move-browser-records');
const browserRecordsAction = byId('browser-records-action');
window.addEventListener('protect-auth-ready', () => {
    records = ProtectStore.load();
    render();
    const count = ProtectStore.legacyRecords().length;
    browserRecordsAction.hidden = !count;
    if (count) {
        const office = window.ProtectCurrentUser?.user_metadata?.profile_office?.trim().toLowerCase();
        moveBrowserRecords.disabled = office !== 'digos';
        moveBrowserRecords.textContent = office === 'digos'
            ? `Move ${count} browser ${count === 1 ? 'record' : 'records'} to the shared database`
            : 'Switch to Digos to move older browser records';
    }
});
moveBrowserRecords.addEventListener('click', async () => {
    if (moveBrowserRecords.disabled) return;
    moveBrowserRecords.disabled = true;
    const feedback = byId('feedback');
    feedback.textContent = 'Moving browser records to the shared database...';
    try {
        await ProtectStore.moveLegacyRecords();
        showActiveRecords();
        browserRecordsAction.hidden = true;
        feedback.textContent = 'Your browser records were moved to the shared database.';
    } catch {
        feedback.textContent = 'The move could not finish. Your browser records are still available. Click the move button to retry.';
    } finally {
        moveBrowserRecords.disabled = false;
    }
});
window.addEventListener('protect-cases-updated', () => {
    records = ProtectStore.load();
    render();
});

window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    records = ProtectStore.load();
    render();
});

// Open the case selected from the Documents page.
const url = new URL(window.location.href);
if (url.searchParams.has('deleted')) {
    byId('feedback').textContent = url.searchParams.get('deleted') === '1'
        ? 'Case deleted.' : 'Case deleted. Some files may still need cleanup in Supabase Storage.';
    url.searchParams.delete('deleted');
    history.replaceState(history.state, '', url);
}
const requestedCase = url.searchParams.get('case');
if (requestedCase) {
    byId('search').value = requestedCase;
    render();
}
