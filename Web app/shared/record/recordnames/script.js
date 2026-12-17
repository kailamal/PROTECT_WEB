'use strict';

window.addEventListener('protect-auth-ready', () => {
const byId = id => document.getElementById(id);
const records = ProtectStore.load();
const caseId = new URLSearchParams(location.search).get('case');
const client = caseId ? records.find(record => record.caseId === caseId) : records[0];
const overviewFields = [
    ['No.', 'number'], ['Name', 'client'], ['Docket No.', 'docket'],
    ['Court', 'court'], ['Criminal Case No.', 'criminalCase'], ['Offense', 'offense'],
    ['Rehab Type (OUT/IN)', 'rehab'], ['Complied', 'complied'], ['Address', 'area'],
    ['Occupation', 'occupation'], ['Educational Attainment', 'education'],
    ['Age', 'age'], ['Gender', 'gender'], ['Sexuality', 'sexuality'], ['Mobile Number', 'contact'], ['Remarks', 'remarks'],
    ['Supervising-in-Charge', 'officer']
];
const overviewGroups = [
    ['Personal Details', ['number', 'client', 'gender', 'sexuality', 'age']],
    ['Court and Case Details', ['docket', 'court', 'criminalCase', 'offense']],
    ['Rehabilitation and Compliance', ['rehab', 'complied']],
    ['Other Information', ['area', 'occupation', 'education', 'contact', 'remarks', 'officer']]
];
const overviewLabels = new Map(overviewFields.map(([label, key]) => [key, label]));
const importedFieldLabels = new Map([
    ['number', 'Sample Client ID'],
    ['category', 'PPA Docket Type'], ['sourceSupervisionType', 'Supervision Type'],
    ['startStatus', 'Supervision Start Status'], ['start', 'Supervision Start Date'],
    ['endStatus', 'Supervision End Status'], ['end', 'Supervision End Date']
]);

function historyEntry(date, title, detail) {
    const li = document.createElement('li');
    const time = document.createElement('time');
    time.textContent = date;
    const content = document.createElement('div');
    content.textContent = title;
    const small = document.createElement('small');
    small.textContent = detail;
    if (detail) content.append(small);
    li.append(time, content);
    return li;
}

function render() {
    const formattedClientName = window.ProtectFormatClientName(client.client);
    document.title = `${formattedClientName} | PROTECT`;
    byId('client-name').textContent = formattedClientName;
    byId('upload-case').textContent = `${formattedClientName} \u00b7 ${client.caseId.slice(0, 6).toUpperCase()}`;
    byId('upload-case-documents-title').textContent = `Documents for ${formattedClientName}`;
    const avatar = byId('client-avatar');
    const initials = formattedClientName.replace(',', '').trim().split(/\s+/).filter(part => !/^\p{L}\.$/u.test(part))
        .slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase();
    avatar.textContent = initials;
    if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(client.profilePhoto)) {
        const photo = document.createElement('img');
        photo.alt = '';
        photo.addEventListener('error', () => {
            if (avatar.contains(photo)) avatar.textContent = initials;
        }, { once: true });
        photo.src = client.profilePhoto;
        avatar.replaceChildren(photo);
    }
    byId('archive-label').hidden = !client.archived;
    const archiveButton = byId('archive-button');
    archiveButton.textContent = client.archived ? 'Restore' : 'Terminate';
    archiveButton.title = client.archived ? 'Move this case to Active cases' : 'Move this case to Archived';
    const overviewCards = byId('overview-cards');
    overviewCards.replaceChildren();
    overviewGroups.forEach(([title, keys], index) => {
        const card = document.createElement('section');
        card.className = 'overview-card';
        card.dataset.panelEntrance = String(index + 1);
        const heading = document.createElement('h3');
        heading.textContent = title;
        const fields = document.createElement('dl');
        fields.className = 'overview-fields';

        const importedKeys = title === 'Court and Case Details'
            ? ['category', 'sourceSupervisionType', 'startStatus', 'start', 'endStatus', 'end']
            : [];
        const visibleKeys = [...keys, ...importedKeys.filter(key => client.number && client[key])];
        visibleKeys.forEach(key => {
            const label = document.createElement('dt');
            label.textContent = (client.number && importedFieldLabels.get(key)) || overviewLabels.get(key);
            const valueElement = document.createElement('dd');
            if (key === 'offense') valueElement.classList.add('offense-list-value');
            const value = key === 'number' ? client.number || records.indexOf(client) + 1
                : key === 'client' ? formattedClientName
                : key === 'gender' ? client.gender ?? client.sex : client[key];
            valueElement.textContent = value === '' || value == null ? '\u2014' : value;
            fields.append(label, valueElement);
        });

        card.append(heading, fields);
        overviewCards.append(card);
    });
    const history = byId('history-list');
    history.replaceChildren();
    const entries = client.history || [];
    byId('history-empty').hidden = entries.length > 0;
    entries.slice(0, 5).forEach(entry => history.append(historyEntry(entry.date, entry.title, entry.detail)));
}

function addEvent(title, record = client) {
    record.history = record.history || [];
    record.history.unshift({
        date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Manila' }),
        title
    });
}

if (!client) {
    document.querySelector('.client-page').replaceChildren();
    const heading = document.createElement('h1');
    heading.textContent = 'Client record not found';
    const link = document.createElement('a');
    link.href = '../record.html';
    link.textContent = 'Return to Records';
    document.querySelector('.client-page').append(heading, link);
} else {
    const profile = window.ProtectCurrentProfile;
    const canWrite = profile?.is_active && (profile.role === 'supervisor' ||
        (profile.role === 'officer' && client.officerId === window.ProtectCurrentUser.id));
    const canManageCase = canWrite || (profile?.is_active && profile.role === 'officer');
    for (const id of ['edit-button', 'archive-button']) {
        byId(id).disabled = !canManageCase;
    }
    let savingCase = false;

    const editFieldGroups = [
        ['edit-case-fields', [
            ['Name', 'client'], ['Docket No.', 'docket'], ['Court', 'court'],
            ['Criminal Case No.', 'criminalCase'], ['Offense', 'offense'],
            ['Rehab Type (OUT/IN)', 'rehab'], ['Completed', 'complied']
        ]],
        ['edit-personal-fields', [
            ['Age', 'age'], ['Gender', 'gender'], ['Sexuality', 'sexuality'], ['Address', 'area'],
            ['Occupation', 'occupation'], ['Educational Attainment', 'education'], ['Remarks', 'remarks']
        ]],
        ['edit-contact-fields', [
            ['Mobile Number', 'contact'], ['Supervising-in-Charge', 'officer']
        ]]
    ];
    const additionalFields = [
        ['Start', 'start'], ['End', 'end'], ['Category', 'category'],
        ['Supervision', 'supervision'], ['Case Status', 'status'],
        ['Date Received', 'received'], ['Date Granted', 'granted'], ['Term', 'term']
    ];
    const editForm = byId('edit-form');
    let offenseEntries;
    let activeOffenseControl;
    const offenseOptions = [
        'For court verification', 'Revised Penal Code (Act No. 3815)',
        'Batas Pambansa Blg. 22 — Bouncing Checks Law', 'RA 4136 — Land Transportation and Traffic Code',
        'RA 7610 — Special Protection of Children Against Abuse, Exploitation and Discrimination Act',
        'RA 7832 — Anti-Electricity and Electric Transmission Lines/Materials Pilferage Act',
        'RA 8484 — Access Devices Regulation Act', 'RA 8749 — Philippine Clean Air Act',
        'RA 8792 — Electronic Commerce Act', 'RA 9003 — Ecological Solid Waste Management Act',
        'RA 9165 — Comprehensive Dangerous Drugs Act',
        'RA 9262 — Anti-Violence Against Women and Their Children Act',
        'RA 10173 — Data Privacy Act', 'RA 10175 — Cybercrime Prevention Act',
        'RA 10586 — Anti-Drunk and Drugged Driving Act',
        'RA 10591 — Comprehensive Firearms and Ammunition Regulation Act',
        'RA 10883 — New Anti-Carnapping Act', 'RA 10913 — Anti-Distracted Driving Act',
        'RA 11313 — Safe Spaces Act', 'RA 11934 — SIM Registration Act',
        'RA 3019 — Anti-Graft and Corrupt Practices Act',
        'RA 6713 — Code of Conduct and Ethical Standards for Public Officials and Employees',
        'RA 8049, as amended by RA 11053 — Anti-Hazing Act',
        'RA 9147 — Wildlife Resources Conservation and Protection Act',
        'RA 9208, as amended — Anti-Trafficking in Persons Act', 'RA 9287 — Illegal Numbers Games',
        'RA 9995 — Anti-Photo and Video Voyeurism Act',
        'RA 11235 — Motorcycle Crime Prevention Act', 'RA 11930 — Anti-OSAEC and Anti-CSAEM Act'
    ];
    const offenseMenu = document.createElement('div');
    offenseMenu.className = 'app-select-menu offense-menu';
    offenseMenu.setAttribute('role', 'listbox');
    offenseMenu.setAttribute('aria-label', 'Offense options');
    offenseMenu.hidden = true;
    document.body.append(offenseMenu);
    function closeOffenseMenu() {
        if (activeOffenseControl) {
            activeOffenseControl.input.setAttribute('aria-expanded', 'false');
            activeOffenseControl.toggle.setAttribute('aria-expanded', 'false');
        }
        offenseMenu.hidden = true;
        activeOffenseControl = null;
    }
    function positionOffenseMenu() {
        if (!activeOffenseControl) return;
        const rect = activeOffenseControl.input.getBoundingClientRect();
        const width = Math.min(rect.width, window.innerWidth - 16);
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
        const height = Math.min(offenseMenu.scrollHeight, 280);
        const below = rect.bottom + height + 8 <= window.innerHeight;
        offenseMenu.style.width = `${width}px`;
        offenseMenu.style.left = `${left}px`;
        offenseMenu.style.top = `${below ? rect.bottom + 4 : Math.max(8, rect.top - height - 4)}px`;
        offenseMenu.dataset.placement = below ? 'below' : 'above';
    }
    function openOffenseMenu(control, query = control.input.value) {
        activeOffenseControl = control;
        const normalized = query.trim().toLocaleLowerCase();
        const matches = offenseOptions.filter(value => value.toLocaleLowerCase().includes(normalized));
        offenseMenu.replaceChildren(...matches.map(value => {
            const option = document.createElement('div');
            option.className = 'app-select-option';
            option.setAttribute('role', 'option');
            option.textContent = value;
            option.addEventListener('pointerdown', event => event.preventDefault());
            option.addEventListener('click', () => {
                control.input.value = value;
                control.input.dispatchEvent(new Event('input', { bubbles: true }));
                control.input.dispatchEvent(new Event('change', { bubbles: true }));
                closeOffenseMenu();
            });
            return option;
        }));
        if (!matches.length) {
            const empty = document.createElement('div');
            empty.className = 'app-select-option';
            empty.textContent = 'No matching offenses';
            offenseMenu.append(empty);
        }
        offenseMenu.hidden = false;
        control.input.setAttribute('aria-expanded', 'true');
        control.toggle.setAttribute('aria-expanded', 'true');
        positionOffenseMenu();
    }
    document.addEventListener('pointerdown', event => {
        if (activeOffenseControl && !activeOffenseControl.wrapper.contains(event.target) && !offenseMenu.contains(event.target)) {
            closeOffenseMenu();
        }
    });
    window.addEventListener('resize', positionOffenseMenu);
    window.addEventListener('scroll', positionOffenseMenu, true);
    function appendEditField(container, [label, key]) {
        if (key === 'offense') {
            const wrapper = document.createElement('div');
            wrapper.className = 'multi-offense-field';
            const heading = document.createElement('div');
            heading.className = 'multi-offense-heading';
            const title = document.createElement('span');
            title.textContent = label;
            const addButton = document.createElement('button');
            addButton.type = 'button';
            addButton.className = 'add-offense-button';
            addButton.textContent = '+';
            addButton.setAttribute('aria-label', 'Add another offense');
            heading.append(title, addButton);
            offenseEntries = document.createElement('div');
            offenseEntries.className = 'multi-offense-entries';
            wrapper.append(heading, offenseEntries);
            container.append(wrapper);
            addButton.addEventListener('click', () => addOffenseInput('', true));
            addOffenseInput();
            return;
        }
        const wrapper = document.createElement('label');
        wrapper.textContent = label;
        const options = {
            rehab: ['', 'OUT', 'IN'],
            complied: ['', 'Yes', 'No'],
            gender: ['', 'Female', 'Male'],
            sexuality: ['', 'Gay', 'Bisexual', 'Lesbian', 'Other'],
            category: ['', 'Probation Integration', 'Probation Supervision'],
            supervision: ['Probation', 'Parole'],
            status: ['', 'Absconding probationer', 'Active Supervision', 'Under Investigation', 'Terminate']
        };
        const existingValue = key === 'gender' ? client.gender ?? client.sex : client[key];
        if (['rehab', 'status', 'complied', 'gender', 'sexuality'].includes(key) && existingValue && !options[key].includes(existingValue)) {
            options[key].push(existingValue);
        }
        const input = document.createElement(options[key] ? 'select' : 'input');
        input.name = key;
        if (options[key]) {
            options[key].forEach(value => {
                const option = document.createElement('option');
                option.value = value;
                const emptyLabels = { status: 'No status', category: 'Select Category' };
                option.textContent = value || emptyLabels[key] || '\u2014';
                input.append(option);
            });
        } else {
            input.type = ['received', 'granted', 'start', 'end'].includes(key) ? 'date' : key === 'contact' ? 'tel' : 'text';
            input.maxLength = 160;
            input.placeholder = '\u2014';
            if (key === 'age') {
                input.type = 'number';
                input.min = '0';
                input.max = '130';
            }
        }
        input.required = key === 'client';
        input.readOnly = key === 'officer';
        if (key === 'client') {
            input.placeholder = 'Last, First M.';
            input.addEventListener('blur', () => { input.value = window.ProtectFormatClientName(input.value); });
        }
        wrapper.append(input);
        container.append(wrapper);
    }
    function addOffenseInput(value = '', focus = false) {
        const wrapper = document.createElement('div');
        wrapper.className = 'offense-control case-edit-offense-control';
        const input = document.createElement('input');
        input.type = 'text';
        input.name = 'offense-entry';
        input.maxLength = 160;
        input.placeholder = 'Enter an offense';
        input.value = value;
        input.setAttribute('aria-label', `Offense ${offenseEntries.children.length + 1}`);
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-haspopup', 'listbox');
        input.setAttribute('aria-expanded', 'false');
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'offense-toggle case-edit-offense-toggle';
        toggle.setAttribute('aria-label', 'Show offense options');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m3 6 5 5 5-5"></path></svg>';
        wrapper.append(input, toggle);
        offenseEntries.append(wrapper);
        const control = { wrapper, input, toggle };
        input.addEventListener('focus', () => openOffenseMenu(control));
        input.addEventListener('input', () => openOffenseMenu(control));
        input.addEventListener('keydown', event => {
            if (event.key === 'Escape') closeOffenseMenu();
            else if (event.key === 'Enter' && !offenseMenu.hidden) {
                event.preventDefault();
                offenseMenu.querySelector('.app-select-option[role="option"]')?.click();
            }
        });
        toggle.addEventListener('pointerdown', event => event.preventDefault());
        toggle.addEventListener('click', () => {
            if (activeOffenseControl === control && !offenseMenu.hidden) closeOffenseMenu();
            else { input.focus({ preventScroll: true }); openOffenseMenu(control, ''); }
        });
        if (focus) input.focus();
    }
    function populateOffenseInputs(value) {
        offenseEntries.replaceChildren();
        const entries = String(value || '').split(/\r?\n/).map(item => item.trim()).filter(Boolean);
        (entries.length ? entries : ['']).forEach(item => addOffenseInput(item));
    }
    editFieldGroups.forEach(([containerId, fields]) => {
        fields.forEach(field => appendEditField(byId(containerId), field));
    });
    additionalFields.forEach(field => appendEditField(byId('edit-additional-fields'), field));
    const editFields = [...editFieldGroups.flatMap(([, fields]) => fields), ...additionalFields];
    editForm.querySelectorAll('.case-edit-section').forEach(section => {
        section.addEventListener('toggle', () => {
            if (!section.open) return;
            editForm.querySelectorAll('.case-edit-section').forEach(otherSection => {
                if (otherSection !== section) otherSection.open = false;
            });
        });
    });
    function closeEditor() {
        editForm.hidden = true;
        byId('client-header').hidden = false;
        byId('case-tabs').hidden = false;
        byId('case-content').hidden = false;
        byId('edit-button').focus();
    }
    byId('edit-button').addEventListener('click', () => {
        editFields.forEach(([, key]) => {
            if (key === 'offense') {
                populateOffenseInputs(client.offense);
                return;
            }
            const field = editForm.elements.namedItem(key);
            field.value = key === 'status' ? (ProtectStore.caseStatus(client) || '')
                : key === 'client' ? window.ProtectFormatClientName(client[key])
                : key === 'gender' ? (client.gender ?? client.sex ?? '') : (client[key] ?? '');
            if (field.type === 'date') window.ProtectCalendar?.refresh(field);
        });
        editForm.querySelectorAll('.case-edit-section').forEach((section, index) => {
            section.open = index === 0;
        });
        byId('edit-error').textContent = '';
        byId('client-header').hidden = true;
        byId('case-tabs').hidden = true;
        byId('case-content').hidden = true;
        editForm.hidden = false;
        byId('edit-title').focus();
    });
    byId('cancel-edit').addEventListener('click', closeEditor);
    editForm.addEventListener('invalid', event => {
        const details = event.target.closest('details');
        if (details) details.open = true;
    }, true);
    editForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (!canManageCase || savingCase) return;
        const values = new FormData(event.currentTarget);
        if (!String(values.get('client')).trim()) {
            byId('edit-error').textContent = 'Enter a client name.';
            return;
        }
        const formattedName = window.ProtectFormatClientName(values.get('client'));
        if (!/^.+,\s+\S+\s+[\p{L}]\.$/u.test(formattedName)) {
            byId('edit-error').textContent = 'Enter the client name as Last, First, and middle initial (for example, Rivera, Abigail S.).';
            return;
        }
        values.set('client', formattedName);
        const updated = { ...client, history: [...(client.history || [])] };
        const changes = {};
        editFields.forEach(([, key]) => {
            if (key === 'officer') return;
            if (key === 'offense') {
                const value = values.getAll('offense-entry').map(item => String(item).trim()).filter(Boolean).join('\n');
                changes.offense = value;
                updated.offense = value;
                return;
            }
            const value = String(values.get(key)).trim();
            changes[key] = value;
            updated[key] = value;
            if (value && ['start', 'end'].includes(key)) updated[`${key}Status`] = '';
        });
        addEvent('Case overview updated', updated);
        savingCase = true;
        try {
            if (canWrite) await ProtectStore.update(updated);
            else await ProtectStore.updateSharedOverview(updated, changes);
        } catch {
            byId('edit-error').textContent = 'Could not save changes. Check your connection or reload if the case changed.';
            return;
        } finally {
            savingCase = false;
        }
        Object.assign(client, updated);
        byId('feedback').textContent = 'Changes saved to Supabase.';
        closeEditor();
        render();
    });
    byId('archive-button').addEventListener('click', async () => {
        if (!canManageCase || savingCase) return;
        const updated = { ...client, archived: !client.archived, history: [...(client.history || [])] };
        addEvent(updated.archived ? 'Case terminated' : 'Case restored', updated);
        savingCase = true;
        try {
            if (canWrite) await ProtectStore.update(updated);
            else await ProtectStore.manageSharedCase(updated, updated.archived ? 'terminate' : 'restore');
            Object.assign(client, updated);
            render();
        } catch {
            byId('feedback').textContent = 'Could not update case status. Refresh the record and try again.';
        } finally {
            savingCase = false;
        }
    });
    const tabs = document.querySelectorAll('[data-tab]');
    const fileInput = byId('document-file');
    const senderDisplay = byId('document-sender');
    const caseNoteTypeInput = byId('case-note-type');
    caseNoteTypeInput.addEventListener('input', () => caseNoteTypeInput.setCustomValidity(''));
    const selection = byId('upload-selection');
    const fileList = byId('case-document-files');
    const uploadFileList = byId('upload-case-document-files');
    const fileSizes = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
    let selectedFile = null;
    function setCaseTab(view) {
        byId('overview-panel').hidden = view !== 'overview';
        byId('documents-panel').hidden = view !== 'documents';
        tabs.forEach(tab => {
            const selected = tab.dataset.tab === view;
            tab.classList.toggle('active', selected);
            tab.setAttribute('aria-pressed', String(selected));
        });
    }

    function documentSender() {
        const user = window.ProtectCurrentUser;
        const name = user?.user_metadata?.full_name || user?.user_metadata?.name;
        return (typeof name === 'string' && name.trim()) || user?.email || '';
    }

    function openUpload() {
        if (!canWrite) return;
        senderDisplay.textContent = documentSender();
        caseNoteTypeInput.value = '';
        caseNoteTypeInput.setCustomValidity('');
        setCaseTab('documents');
        byId('case-content').hidden = true;
        byId('upload-panel').hidden = false;
        byId('upload-title').focus();
    }

    function closeUpload() {
        clearDocument();
        byId('upload-panel').hidden = true;
        byId('client-header').hidden = false;
        byId('case-tabs').hidden = false;
        byId('case-content').hidden = false;
    }

    tabs.forEach(button => {
        button.addEventListener('click', () => {
            if (button.dataset.tab === 'documents') {
                if (canWrite) openUpload();
                else setCaseTab('documents');
            } else {
                if (!byId('upload-panel').hidden) closeUpload();
                setCaseTab('overview');
                button.focus();
            }
        });
    });
    byId('open-upload').disabled = !canWrite;
    byId('open-upload').addEventListener('click', openUpload);
    byId('choose-document').addEventListener('click', () => fileInput.click());

    function updateFileSelection() {
        const hasFile = Boolean(selectedFile);
        byId('upload-formats').hidden = hasFile;
        byId('choose-document').hidden = hasFile;
        byId('selected-document').hidden = !hasFile;
        byId('attach-document').hidden = !hasFile;
    }

    function clearDocument() {
        selectedFile = null;
        fileInput.value = '';
        selection.textContent = '';
        updateFileSelection();
    }

    byId('remove-document').addEventListener('click', () => {
        clearDocument();
        byId('choose-document').focus();
    });

    fileInput.addEventListener('change', () => {
        const file = fileInput.files[0];
        if (!file) return;
        const extension = /\.(pdf|jpe?g|png)$/i.exec(file.name)?.[1].toUpperCase();
        if (!extension) {
            clearDocument();
            selection.textContent = 'Choose a PDF, JPG or PNG file.';
            return;
        }
        selectedFile = file;
        const type = extension === 'JPEG' ? 'JPG' : extension;
        let size = `${fileSizes.format(file.size)} B`;
        if (file.size >= 1024 ** 2) size = `${fileSizes.format(file.size / 1024 ** 2)} MB`;
        else if (file.size >= 1024) size = `${fileSizes.format(file.size / 1024)} KB`;
        byId('selected-document-name').textContent = file.name;
        byId('selected-document-details').textContent = `${type} \u00b7 ${size}`;
        selection.textContent = '';
        updateFileSelection();
        byId('remove-document').focus();
    });

    function renderDocuments() {
        const entries = client.documents || [];
        const lists = [
            [fileList, byId('case-documents-empty'), byId('case-document-status')],
            [uploadFileList, byId('upload-case-documents-empty'), byId('upload-case-document-status')]
        ];

        lists.forEach(([targetList, emptyMessage, statusMessage]) => {
            targetList.replaceChildren();
            entries.forEach(entry => {
                const item = document.createElement('li');
                const link = document.createElement('a');
                link.className = 'text-button';
                link.href = `../../document/document.html?file=${encodeURIComponent(entry.id)}`;
                link.textContent = entry.name;
                link.setAttribute('aria-label', `Open ${entry.name}`);
                item.append(link);
                targetList.append(item);
            });
            targetList.hidden = entries.length === 0;
            emptyMessage.hidden = entries.length > 0;
            statusMessage.textContent = '';
        });
        byId('document-total').textContent = entries.length;
    }

    const uploadButton = byId('attach-document');
    uploadButton.addEventListener('click', async () => {
        if (!selectedFile || uploadButton.disabled) return;
        const sender = documentSender();
        const category = caseNoteTypeInput.value.trim();
        caseNoteTypeInput.setCustomValidity(category ? '' : 'Enter a case note type.');
        if (!caseNoteTypeInput.reportValidity()) return;
        if (!sender) {
            selection.textContent = 'Sign in again to identify the sender before uploading.';
            return;
        }
        const file = selectedFile;
        const [type] = byId('selected-document-details').textContent.split(' \u00b7 ');
        if (!canWrite || savingCase) return;
        savingCase = true;
        let entry;
        const controls = [uploadButton, caseNoteTypeInput, byId('remove-document')];
        controls.forEach(control => { control.disabled = true; });
        selection.textContent = 'Uploading…';
        try {
            entry = await ProtectDocumentFiles.save(file, client.caseId, { sender, type, category });
        } catch {
            selection.textContent = 'The document could not be saved. Try uploading it again.';
            return;
        } finally {
            controls.forEach(control => { control.disabled = false; });
            savingCase = false;
        }
        ProtectStore.acceptDocument(client.caseId, entry);
        client.documents = [entry, ...(client.documents || []).filter(document => document.id !== entry.id)];
        renderDocuments();
        closeUpload();
        setCaseTab('overview');
        byId('feedback').textContent = 'Document uploaded.';
        document.querySelector('[data-tab="overview"]').focus();
    });
    window.addEventListener('pageshow', async event => {
        if (!event.persisted) return;
        try { await ProtectStore.refresh(); } catch { return; }
        const latest = ProtectStore.load();
        const currentCase = latest.find(record => record.caseId === client.caseId);
        if (!currentCase) {
            location.reload();
            return;
        }
        Object.assign(client, currentCase);
        records.splice(0, records.length, ...latest.map(record => record === currentCase ? client : record));
        renderDocuments();
        render();
    });
    renderDocuments();
    render();
}
}, { once: true });
