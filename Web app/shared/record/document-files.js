'use strict';

window.ProtectDocumentFiles = (() => {
    const db = () => window.ProtectAuth.client;
    const bucket = () => db().storage.from('protect-documents');
    const contentTypes = { PDF: 'application/pdf', JPG: 'image/jpeg', PNG: 'image/png' };
    const fileSizes = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
    const categories = Object.freeze([
        'Case note',
        'Supervision case note',
        'Client interview note',
        'Community interview report',
        'Home or field visit note',
        'Office reporting or contact note',
        'Intake worksheet or client profile',
        'Waiver or consent',
        'Request for records check',
        'Assessment',
        'Post-Sentence Investigation Report (PSIR)',
        'Pre-Parole Investigation Report (PPIR)',
        'Pre-Executive Clemency Investigation Report',
        'Post-Release Investigation Report',
        'Court order',
        'Board of Pardons and Parole order',
        'Probation order',
        'Discharge on Parole or release document',
        'Certificate of undertaking',
        'Briefing or arrival report',
        'Supervision',
        'Personal development or supervision treatment plan',
        'Attendance monitoring',
        'Progress report',
        'Status report',
        'Compliance',
        'Employment',
        'Counseling or rehabilitation',
        'Community service',
        'Drug test result',
        'Non-reporting or absconding report',
        'Violation report',
        'Infraction report',
        'Referral or transfer of residence',
        'Modification or revocation',
        'Final Report on Termination of Probation',
        'Parole or pardon summary report',
        'Certificate of Final Release and Discharge',
        'Other'
    ]);

    function open() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open('protect-document-files', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('files', { autoIncrement: true });
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async function access(mode, action) {
        const database = await open();
        try {
            return await new Promise((resolve, reject) => {
                const transaction = database.transaction('files', mode);
                const request = action(transaction.objectStore('files'));
                transaction.oncomplete = () => resolve(request.result);
                transaction.onabort = () => reject(transaction.error);
            });
        } finally {
            database.close();
        }
    }

    function fromRow(row) {
        const size = row.size_bytes;
        const displaySize = size >= 1024 ** 2 ? `${fileSizes.format(size / 1024 ** 2)} MB` :
            size >= 1024 ? `${fileSizes.format(size / 1024)} KB` : `${size} B`;
        return {
            id: row.id, path: row.storage_path, name: row.name, sender: row.sender,
            type: row.file_type || row.name.split('.').pop().toUpperCase().replace(/^JPEG$/, 'JPG'),
            size: displaySize, updated: row.created_at, category: row.category, version: row.version,
            archived: row.archived
        };
    }

    async function remove(paths) {
        for (let offset = 0; offset < paths.length; offset += 100) {
            const batch = paths.slice(offset, offset + 100);
            const { data, error } = await bucket().remove(batch);
            if (error) throw error;
            if (data.length !== batch.length) throw new Error('Some files could not be removed.');
        }
    }

    async function save(file, caseId, metadata, legacyId = null) {
        const id = legacyId || crypto.randomUUID();
        const path = `${caseId}/${id}`;
        const { error: uploadError } = await bucket().upload(path, file, { contentType: contentTypes[metadata.type] });
        const alreadyUploaded = legacyId && ['409', 'Duplicate', 'ResourceAlreadyExists']
            .includes(String(uploadError?.statusCode || uploadError?.error));
        if (uploadError && !alreadyUploaded) throw uploadError;
        const row = {
            id, case_id: caseId, storage_path: path, name: metadata.name || file.name,
            sender: metadata.sender || '', file_type: metadata.type, size_bytes: file.size,
            category: metadata.category || 'Case note', version: metadata.version || 1,
            archived: Boolean(metadata.archived), created_at: metadata.updated || new Date().toISOString()
        };
        const documents = db().from('documents');
        const { error } = legacyId
            ? await documents.upsert(row, { onConflict: 'id', ignoreDuplicates: true })
            : await documents.insert(row);
        if (error) {
            if (!alreadyUploaded) await remove([path]).catch(() => {});
            throw error;
        }
        return fromRow(row);
    }

    async function moveLegacy(caseId, document) {
        const source = new TextEncoder().encode(`PROTECT document ${caseId}/${document.id}`);
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', source));
        const hex = [...hash.slice(0, 16)].map(value => value.toString(16).padStart(2, '0')).join('');
        const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
        const { data, error } = await db().from('documents').select('id').eq('id', id).maybeSingle();
        if (error) throw error;
        if (data) return;
        const contents = await access('readonly', files => files.get(document.id));
        if (!contents) throw new Error('A document file is missing from this browser.');
        await save(contents, caseId, document, id);
    }

    return {
        categories, save, remove, moveLegacy, fromRow,
        async load(entry) {
            const { data, error } = await bucket().download(entry.path);
            if (error) throw error;
            return data;
        },
        async download(entry) {
            const file = await this.load(entry);
            if (!file) throw new Error('File unavailable');
            const url = URL.createObjectURL(file);
            const link = document.createElement('a');
            link.href = url;
            link.download = entry.name;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
    };
})();
