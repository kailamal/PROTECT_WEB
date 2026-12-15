'use strict';

window.ProtectStore = (() => {
    let records = [];
    let loadError = null;
    let sharedDocumentCount = null;
    const db = () => window.ProtectAuth.client;
    const table = () => db().from('cases');

    async function readPages(makeQuery) {
        const rows = [];
        const pageSize = 100;
        for (let offset = 0; ; offset += pageSize) {
            const { data, error } = await makeQuery().range(offset, offset + pageSize - 1);
            if (error) throw error;
            rows.push(...data);
            if (data.length < pageSize) return rows;
        }
    }

    async function refresh() {
        records = [];
        loadError = null;
        try {
            const [cases, documents] = await Promise.all([
                readPages(() => table().select('id, client_name, officer_id, supervision, status, archived, created_at, revision, details')
                    .order('created_at', { ascending: false }).order('id')),
                window.ProtectDocumentFiles ? readPages(() => db().from('documents')
                    .select('id, case_id, storage_path, name, sender, file_type, size_bytes, created_at, category, version, archived')
                    .order('created_at', { ascending: false }).order('id')) : []
            ]);
            const filesByCase = new Map();
            for (const row of documents) {
                if (!filesByCase.has(row.case_id)) filesByCase.set(row.case_id, []);
                filesByCase.get(row.case_id).push({
                    id: row.id, path: row.storage_path, name: row.name, sender: row.sender,
                    type: row.file_type || row.name.split('.').pop().toUpperCase().replace(/^JPEG$/, 'JPG'),
                    size: window.ProtectDocumentFiles.formatSize(row.size_bytes), updated: row.created_at,
                    category: row.category, version: row.version, archived: row.archived
                });
            }
            records = cases.map(row => ({
                ...row.details, caseId: row.id, createdAt: row.created_at, revision: row.revision,
                client: row.client_name, supervision: row.supervision, archived: row.archived,
                status: row.details.status ?? row.status,
                officer: row.details.officer || (row.officer_id === window.ProtectCurrentUser.id
                    ? window.ProtectCurrentUser.email : 'Assigned officer'),
                documents: filesByCase.get(row.id) || []
            }));
        } catch (error) {
            loadError = error;
        }
    }

    function caseFields(record) {
        const { caseId, client, supervision, archived, createdAt, revision, documents, ...details } = record;
        return { client_name: client, supervision, archived: Boolean(archived), details };
    }

    async function create(record) {
        const revision = crypto.randomUUID();
        const { error } = await table().insert({ id: record.caseId, ...caseFields(record), revision });
        if (error) throw error;
        record.revision = revision;
    }

    async function update(record) {
        const nextVersion = crypto.randomUUID();
        const { error } = await table().update({ ...caseFields(record), revision: nextVersion })
            .eq('id', record.caseId).eq('revision', record.revision).select('id').single();
        if (error) throw error;
        record.revision = nextVersion;
    }

    async function remove(record) {
        const { data, error } = await db().rpc('delete_case_record', {
            case_ref: record.caseId, expected_revision: record.revision
        });
        if (error) throw error;
        return data;
    }

    function caseStatus(record) {
        return record.archived ? 'Terminated' : record.status;
    }

    const manilaDate = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
    });

    function recordsAddedByDate() {
        const counts = new Map();
        for (const record of records) {
            const createdAt = Date.parse(record.createdAt);
            const date = Number.isFinite(createdAt) ? manilaDate.format(createdAt) : record.date;
            if (date) counts.set(date, (counts.get(date) || 0) + 1);
        }
        return counts;
    }

    function documentsReceivedOn(selectedDate) {
        if (sharedDocumentCount?.date === selectedDate) return sharedDocumentCount.count;
        let count = 0;
        for (const record of records) {
            for (const document of record.documents) {
                const createdAt = Date.parse(document.updated);
                if (Number.isFinite(createdAt) && manilaDate.format(createdAt) === selectedDate) count++;
            }
        }
        return count;
    }

    function watchDocumentCount(getDate, render) {
        let pendingDate;
        let request = 0;

        async function sync() {
            const profile = window.ProtectCurrentProfile;
            if (!profile?.is_active || !['administrator', 'supervisor', 'officer'].includes(profile.role)) return;
            const date = getDate();
            if (date === pendingDate) return;
            pendingDate = date;
            const current = ++request;
            try {
                const { data, error } = await db().rpc('shared_document_count', { activity_date: date });
                if (current === request && !error && Number.isSafeInteger(data)) {
                    sharedDocumentCount = { date, count: data };
                    if (date === getDate()) render();
                }
            } catch {
                // Keep the last count while the connection recovers.
            } finally {
                if (current === request) pendingDate = undefined;
            }
        }

        window.addEventListener('protect-auth-ready', sync);
        window.addEventListener('focus', sync);
        window.setInterval(() => { if (!document.hidden) sync(); }, 10000);
        return sync;
    }

    function followUpOverdue(record, today = manilaDate.format(new Date())) {
        if (record.archived || ['Terminated', 'Under Investigation'].includes(record.status) ||
            record.category === 'Probation Integration' ||
            (record.supervision !== 'Probation' && record.category !== 'Probation Supervision')) return false;

        const createdAt = Date.parse(record.createdAt);
        let baseline = record.start || (Number.isFinite(createdAt) ? manilaDate.format(createdAt) : '');
        for (const attempt of record.followUps || []) {
            if (attempt.outcome === 'Successful' && attempt.date <= today && attempt.date > baseline) {
                baseline = attempt.date;
            }
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(baseline)) return false;
        const [year, month, day] = baseline.split('-').map(Number);
        const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        const anniversary = new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
        return today > anniversary;
    }

    return {
        refresh, load: () => records.slice(), get error() { return loadError; },
        create, update, remove, caseStatus, recordsAddedByDate, documentsReceivedOn,
        watchDocumentCount, followUpOverdue
    };
})();
