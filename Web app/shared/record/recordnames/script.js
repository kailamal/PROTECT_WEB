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
        ['Age', 'age'], ['Sex', 'sex'], ['Mobile Number', 'contact'], ['Remarks', 'remarks'],
        ['Supervising-in-Charge', 'officer']
    ];
    let revealed = false;
    const followUpForm = byId('follow-up-form');
    const attemptDate = followUpForm.elements.attemptDate;
    const manilaDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' });
    attemptDate.max = attemptDate.value = manilaDate.format(new Date());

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
        document.title = `${client.client} | P.R.O.T.E.C.T`;
        byId('client-name').textContent = client.client;
        byId('upload-case').textContent = `${client.client} \u00b7 ${client.caseId}`;
        const avatar = byId('client-avatar');
        avatar.textContent = client.client.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase();
        if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(client.profilePhoto)) {
            const photo = document.createElement('img');
            photo.src = client.profilePhoto;
            photo.alt = '';
            avatar.replaceChildren(photo);
        }
        byId('archive-label').hidden = !client.archived;
        const archiveButton = byId('archive-button');
        archiveButton.hidden = false;
        archiveButton.textContent = client.archived ? 'Restore' : 'Close case';
        archiveButton.title = client.archived ? 'Move this case to Active cases' : 'Confirm closure and move this case to Archived';
        byId('case-headings').replaceChildren();
        byId('case-values').replaceChildren();
        overviewFields.forEach(([label, key]) => {
            const th = document.createElement('th');
            th.scope = 'col';
            th.textContent = label;
            const td = document.createElement('td');
            let value = key === 'number' ? records.indexOf(client) + 1 : client[key];
            if (key === 'contact' && value && !revealed) value = `\u2022\u2022\u2022\u2022 ${value.slice(-4)}`;
            td.textContent = value === '' || value == null ? '\u2014' : value;
            byId('case-headings').append(th);
            byId('case-values').append(td);
        });
        byId('contact-number').textContent = client.contact
            ? revealed ? client.contact : `\u2022\u2022\u2022\u2022 ${client.contact.slice(-4)}` : 'Not provided';
        byId('residential-area').textContent = client.area || 'Not provided';
        byId('reveal-button').disabled = !client.contact;
        byId('reveal-button').textContent = revealed ? 'Hide contact' : 'Reveal contact \u2192';
        const history = byId('history-list');
        history.replaceChildren();
        const entries = client.history || [];
        byId('history-empty').hidden = entries.length > 0;
        entries.slice(0, 5).forEach(entry => history.append(historyEntry(entry.date, entry.title, entry.detail)));
        const followUps = [...(client.followUps || [])].sort((a, b) => b.date.localeCompare(a.date));
        followUpForm.hidden = Boolean(client.archived);
        byId('follow-up-review').hidden = !ProtectStore.followUpOverdue(client) || client.status === 'Absconding probationer';
        byId('follow-up-empty').hidden = followUps.length > 0;
        byId('follow-up-list').replaceChildren(...followUps.map(attempt => historyEntry(attempt.date, attempt.outcome)));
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
        heading.textContent = ProtectStore.error ? 'Could not load the case' : 'Client record not found';
        const link = document.createElement('a');
        link.href = '../record.html';
        link.textContent = 'Return to Records';
        document.querySelector('.client-page').append(heading, link);
    } else {
        const primaryEditFields = overviewFields.filter(([, key]) => key !== 'number');
        const additionalFields = [
            ['Start', 'start'], ['End', 'end'], ['Category', 'category'],
            ['Supervision', 'supervision'], ['Case Status', 'status'],
            ['Date Received', 'received'], ['Date Granted', 'granted'], ['Term', 'term']
        ];
        const editForm = byId('edit-form');
        function appendEditField(container, [label, key]) {
            const wrapper = document.createElement('label');
            wrapper.textContent = label;
            const options = {
                rehab: ['', 'OUT', 'IN'],
                complied: ['', 'Yes', 'No'],
                category: ['', 'Probation Integration', 'Probation Supervision'],
                supervision: ['Probation', 'Parole'],
                status: ['', 'Absconding probationer', 'Active Supervision', 'Under Investigation', 'Terminated']
            };
            if (['rehab', 'status'].includes(key) && client[key] && !options[key].includes(client[key])) {
                options[key].push(client[key]);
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
            wrapper.append(input);
            container.append(wrapper);
        }
        primaryEditFields.forEach(field => appendEditField(byId('edit-fields'), field));
        additionalFields.forEach(field => appendEditField(byId('edit-additional-fields'), field));
        const editFields = [...primaryEditFields, ...additionalFields];
        function closeEditor() {
            editForm.hidden = true;
            byId('case-content').hidden = false;
            byId('edit-button').focus();
        }
        byId('edit-button').addEventListener('click', () => {
            editFields.forEach(([, key]) => { editForm.elements.namedItem(key).value = client[key] ?? ''; });
            const contact = editForm.elements.namedItem('contact');
            if (!revealed && client.contact) contact.value = '';
            contact.placeholder = !revealed && client.contact ? `\u2022\u2022\u2022\u2022 \u2022\u2022\u2022 ${client.contact.slice(-4)}` : '\u2014';
            editForm.querySelector('details').open = false;
            byId('edit-error').textContent = '';
            byId('case-content').hidden = true;
            editForm.hidden = false;
            byId('edit-title').focus();
        });
        byId('cancel-edit').addEventListener('click', closeEditor);
        editForm.addEventListener('invalid', event => {
            const details = event.target.closest('details');
            if (details) details.open = true;
        }, true);
        let savingCase = false;
        followUpForm.addEventListener('submit', async event => {
            event.preventDefault();
            if (savingCase || client.archived) return;
            attemptDate.max = manilaDate.format(new Date());
            if (!followUpForm.reportValidity()) return;

            const outcome = followUpForm.elements.outcome.value;
            const updated = { ...client, followUps: [
                { date: attemptDate.value, outcome }, ...(client.followUps || [])
            ] };
            const button = followUpForm.querySelector('button');
            const feedback = byId('follow-up-feedback');
            savingCase = button.disabled = true;
            feedback.textContent = 'Saving follow-up…';
            try {
                await ProtectStore.update(updated);
                Object.assign(client, updated);
                followUpForm.reset();
                attemptDate.value = attemptDate.max;
                render();
                feedback.textContent = 'Follow-up saved.';
            } catch {
                feedback.textContent = 'Could not save the follow-up. Check your connection or reload if the case changed.';
            } finally {
                savingCase = button.disabled = false;
            }
        });
        editForm.addEventListener('submit', async event => {
            event.preventDefault();
            if (savingCase) return;
            const values = new FormData(event.currentTarget);
            if (!String(values.get('client')).trim()) {
                byId('edit-error').textContent = 'Enter a client name.';
                return;
            }
            const updated = { ...client, history: [...(client.history || [])] };
            editFields.forEach(([, key]) => {
                const value = String(values.get(key)).trim();
                if (key === 'officer' || (key === 'contact' && !revealed && !value)) return;
                updated[key] = value;
                if (value && ['start', 'end'].includes(key)) updated[`${key}Status`] = '';
            });
            addEvent('Case overview updated', updated);
            savingCase = true;
            try {
                await ProtectStore.update(updated);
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
        byId('reveal-button').addEventListener('click', () => { revealed = !revealed; render(); });
        byId('archive-button').addEventListener('click', async () => {
            if (savingCase) return;
            const archived = !client.archived;
            if (archived && !window.confirm('Confirm that supervision or investigation has officially ended. Close and archive this case?')) return;
            const updated = { ...client, archived, history: [...(client.history || [])] };
            addEvent(archived ? 'Case officially closed' : 'Case restored', updated);
            savingCase = true;
            try {
                await ProtectStore.update(updated);
                Object.assign(client, updated);
                byId('feedback').textContent = 'Changes saved to Supabase.';
                render();
            } catch {
                byId('feedback').textContent = 'Could not update the case. Check your connection or reload if the case changed.';
            } finally {
                savingCase = false;
            }
        });
        byId('delete-button').addEventListener('click', () => byId('confirm-dialog').showModal());
        byId('cancel-delete').addEventListener('click', () => byId('confirm-dialog').close());
        byId('confirm-delete').addEventListener('click', async () => {
            if (savingCase) return;
            savingCase = true;
            let paths;
            try {
                paths = await ProtectStore.remove(client);
            } catch {
                byId('confirm-dialog').close();
                byId('feedback').textContent = 'Could not delete the case. Check your connection or reload if the case changed.';
                savingCase = false;
                return;
            }
            try {
                await ProtectDocumentFiles.remove(paths);
                location.replace('../record.html?deleted=1');
            } catch {
                location.replace('../record.html?deleted=cleanup');
            }
        });
        const tabs = document.querySelectorAll('[data-tab]');
        const fileInput = byId('document-file');
        const senderInput = byId('document-sender');
        const selection = byId('upload-selection');
        const fileList = byId('case-document-files');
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

        function openUpload() {
            const user = window.ProtectCurrentUser;
            senderInput.value = user?.user_metadata?.full_name || user?.email || '';
            setCaseTab('documents');
            byId('case-content').hidden = true;
            byId('upload-panel').hidden = false;
            byId('upload-title').focus();
        }

        function closeUpload() {
            clearDocument();
            byId('upload-panel').hidden = true;
            byId('case-content').hidden = false;
            byId('case-documents-title').focus();
        }

        tabs.forEach(button => {
            button.addEventListener('click', () => {
                if (button.dataset.tab === 'documents') openUpload();
                else setCaseTab('overview');
            });
        });
        byId('open-upload').addEventListener('click', openUpload);
        byId('back-to-documents').addEventListener('click', closeUpload);
        byId('cancel-upload').addEventListener('click', closeUpload);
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
            if (file.size > 10 * 1024 ** 2) {
                clearDocument();
                selection.textContent = 'Choose a file up to 10 MB.';
                return;
            }
            selectedFile = file;
            const type = extension === 'JPEG' ? 'JPG' : extension;
            byId('selected-document-name').textContent = file.name;
            byId('selected-document-details').textContent =
                `${type} \u00b7 ${ProtectDocumentFiles.formatSize(file.size)}`;
            selection.textContent = '';
            updateFileSelection();
            byId('remove-document').focus();
        });

        function renderDocuments() {
            const entries = client.documents || [];
            fileList.replaceChildren();
            entries.forEach(entry => {
                const item = document.createElement('li');
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'text-button';
                button.textContent = entry.name;
                button.addEventListener('click', async () => {
                    try {
                        await ProtectDocumentFiles.download(entry);
                    } catch {
                        byId('case-document-status').textContent = 'The file could not be downloaded.';
                    }
                });
                item.append(button);
                fileList.append(item);
            });
            fileList.hidden = entries.length === 0;
            byId('case-documents-empty').hidden = entries.length > 0;
            byId('document-total').textContent = entries.length;
        }

        const uploadButton = byId('attach-document');
        uploadButton.addEventListener('click', async () => {
            if (!selectedFile || uploadButton.disabled) return;
            const sender = senderInput.value.trim();
            senderInput.value = sender;
            if (!senderInput.reportValidity()) return;
            const file = selectedFile;
            const [type] = byId('selected-document-details').textContent.split(' \u00b7 ');
            let id;
            const controls = [uploadButton, senderInput, byId('remove-document'), byId('cancel-upload'), byId('back-to-documents')];
            controls.forEach(control => { control.disabled = true; });
            selection.textContent = 'Uploading…';
            try {
                id = await ProtectDocumentFiles.save(file, client.caseId, { sender, type });
            } catch {
                selection.textContent = 'The document could not be saved. Try uploading it again.';
                return;
            } finally {
                controls.forEach(control => { control.disabled = false; });
            }
            closeUpload();
            location.href = `../../document/document.html?file=${encodeURIComponent(id)}`;
        });
        renderDocuments();
        render();
    }
}, { once: true });
