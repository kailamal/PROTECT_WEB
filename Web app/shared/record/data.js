'use strict';

window.ProtectStore = (() => {
    const key = 'protect-records-v2';
    let records = [];
    let pendingRefresh;
    let changeVersion = 0;
    const db = () => window.ProtectAuth.client;
    const cases = () => db().from('cases');

    function profileName(user) {
        const name = user?.user_metadata?.full_name || user?.user_metadata?.name;
        return typeof name === 'string' ? name.trim() : '';
    }

    function officerLabel(record) {
        const user = window.ProtectCurrentUser;
        const isCurrentOfficer = user && (record.officerId
            ? record.officerId === user.id
            : Boolean(user.email) && record.officer === user.email);
        return (isCurrentOfficer && profileName(user)) || record.officerName || record.officer;
    }

    function legacyRecords() {
        try {
            const saved = JSON.parse(sessionStorage.getItem(key));
            if (Array.isArray(saved)) return saved;
        } catch (error) { /* Storage may be unavailable when opening local files. */ }
        return [];
    }
    async function readPages(makeQuery) {
        const rows = [];
        for (let offset = 0; ; offset += 100) {
            const { data, error } = await makeQuery().range(offset, offset + 99);
            if (error) throw error;
            rows.push(...data);
            if (data.length < 100) return rows;
        }
    }

    function refresh() {
        if (pendingRefresh) return pendingRefresh;
        const version = changeVersion;
        pendingRefresh = db().rpc('sync_terminated_cases').then(({ error }) => {
            if (error) throw error;
            return Promise.all([
                readPages(() => cases().select('id,client_name,officer_id,supervision,status,archived,created_at,revision,details')
                    .order('created_at', { ascending: false }).order('id')),
                db().rpc('office_documents')
            ]);
        }).then(([caseRows, documentRows]) => {
            if (version !== changeVersion) return;
            if (documentRows.error) throw documentRows.error;
            const documents = new Map();
            const knownCases = new Set(caseRows.map(row => row.id));
            const standaloneCases = new Map();
            for (const row of documentRows.data || []) {
                if (!knownCases.has(row.case_id)) {
                    standaloneCases.set(row.case_id, {
                        caseId: row.case_id, client: row.client_name,
                        archived: row.case_archived, documents: []
                    });
                }
                if (!documents.has(row.case_id)) documents.set(row.case_id, []);
                documents.get(row.case_id).push(window.ProtectDocumentFiles.fromRow(row));
            }
            records = [...caseRows.map(row => ({
                ...row.details, caseId: row.id, officerId: row.officer_id, revision: row.revision,
                client: row.client_name, supervision: row.supervision, archived: row.archived,
                status: row.details.status ?? row.status, createdAt: row.created_at,
                officer: row.details.officer || (row.officer_id === window.ProtectCurrentUser.id
                    ? window.ProtectCurrentUser.email : 'Assigned officer'),
                documents: documents.get(row.id) || []
            })), ...standaloneCases.values()];
        }).finally(() => { pendingRefresh = null; });
        return pendingRefresh;
    }

    function caseFields(record) {
        const { caseId, client, officerId, supervision, archived, createdAt, revision, documents, ...details } = record;
        return { client_name: client, supervision: supervision || 'Probation', archived: Boolean(archived), details };
    }

    function newCaseRows(newRecords) {
        const profile = window.ProtectCurrentUser;
        return newRecords.map(record => {
            record.revision = crypto.randomUUID();
            record.officerId = profile.id;
            record.officer = profile.email;
            record.officerName = profileName(profile);
            return { id: record.caseId, created_at: record.createdAt, revision: record.revision, ...caseFields(record) };
        });
    }

    async function createMany(newRecords) {
        const rows = newCaseRows(newRecords);
        const { error } = await cases().insert(rows);
        if (error) throw error;
        changeVersion++;
        records = [...newRecords, ...records];
    }

    async function saveImport(additions, replacements) {
        const updatedRecords = replacements.map(record => ({
            ...record, revision: crypto.randomUUID()
        }));
        const { error } = await db().rpc('save_case_import', {
            new_cases: newCaseRows(additions),
            replacement_cases: updatedRecords.map((record, index) => ({
                id: record.caseId, expected_revision: replacements[index].revision,
                revision: record.revision, ...caseFields(record)
            }))
        });
        if (error) throw error;

        changeVersion++;
        const updatedById = new Map(updatedRecords.map(record => [record.caseId, record]));
        records = [...additions, ...records.map(record => updatedById.get(record.caseId) || record)];
    }

    async function update(record) {
        const revision = crypto.randomUUID();
        const { error } = await cases().update({ ...caseFields(record), revision })
            .eq('id', record.caseId).eq('revision', record.revision).select('id').single();
        if (error) throw error;
        acceptUpdate(record, revision);
    }

    async function updateSharedOverview(record, changes) {
        const { data: revision, error } = await db().rpc('update_shared_case_overview', {
            case_ref: record.caseId, expected_revision: record.revision, overview_changes: changes
        });
        if (error) throw error;
        acceptUpdate(record, revision);
    }

    function acceptUpdate(record, revision) {
        changeVersion++;
        record.revision = revision;
        records = records.map(entry => entry.caseId === record.caseId ? record : entry);
    }

    function acceptDocument(caseId, document) {
        changeVersion++;
        records = records.map(record => record.caseId === caseId
            ? { ...record, documents: [document, ...(record.documents || []).filter(entry => entry.id !== document.id)] }
            : record);
        window.dispatchEvent(new CustomEvent('protect-cases-updated'));
    }

    async function manageSharedCase(record, action) {
        const { data, error } = await db().rpc('manage_shared_case', {
            case_ref: record.caseId, expected_revision: record.revision, case_action: action
        });
        if (error) throw error;
        if (action === 'delete') {
            forgetCase(record);
            return data.paths;
        }
        acceptUpdate(record, data.revision);
    }

    async function remove(record) {
        const { data, error } = await db().rpc('delete_case_record', {
            case_ref: record.caseId, expected_revision: record.revision
        });
        if (error) throw error;
        forgetCase(record);
        return data;
    }

    function forgetCase(record) {
        changeVersion++;
        records = records.filter(entry => entry.caseId !== record.caseId);
    }

    async function moveLegacyRecords() {
        const previous = legacyRecords();
        if (previous.length === 0) return;
        const office = window.ProtectCurrentUser?.user_metadata?.profile_office;
        if (typeof office !== 'string' || office.trim().toLowerCase() !== 'digos') {
            throw new Error('Legacy browser records must be moved while Digos is selected.');
        }
        const rows = previous.map(record => ({
            id: record.caseId,
            created_at: record.createdAt || new Date().toISOString(),
            ...caseFields({
                ...record,
                officer: window.ProtectCurrentUser.email,
                officerName: profileName(window.ProtectCurrentUser)
            })
        }));
        const { error } = await cases().upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
        if (error) throw error;
        for (const record of previous) {
            for (const document of record.documents || []) {
                await window.ProtectDocumentFiles.moveLegacy(record.caseId, document);
            }
        }
        changeVersion++;
        if (pendingRefresh) await pendingRefresh.catch(() => {});
        await refresh();
        sessionStorage.removeItem(key);
    }
    function caseStatus(record) {
        if (record.archived || record.status === 'Terminated') return 'Terminated';
        if (record.status === 'Terminate') return 'Terminate';
        const endDate = record.end;
        if (typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
            const today = manilaDate.format(new Date());
            if (endDate.slice(0, 7) === today.slice(0, 7) && endDate >= today) return 'Terminate';
        }
        return record.status;
    }
    const manilaDate = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
    });
    function recordDate(record) {
        const createdAt = Date.parse(record.createdAt);
        return Number.isFinite(createdAt) ? manilaDate.format(createdAt) :
            (typeof record.date === 'string' ? record.date : '');
    }
    function completedAppointmentsByDate() {
        const counts = new Map();
        for (const record of records) {
            const date = recordDate(record);
            if (date) counts.set(date, (counts.get(date) || 0) + 1);
        }
        return counts;
    }
    return {
        load: () => records.slice(), refresh, createMany, saveImport, update, updateSharedOverview, manageSharedCase,
        remove, legacyRecords, moveLegacyRecords, acceptDocument,
        caseStatus, officerLabel, profileName,
        recordDate,
        completedAppointmentsByDate,
        recordsAddedByDate: completedAppointmentsByDate
    };
})();
