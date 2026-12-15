'use strict';

window.ProtectVisits = (() => {
    const legacyKey = 'protect-walk-ins-v1';
    const visitFields = 'id,name,purpose,date,time,notes,assigned_staff';
    const officeDate = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Manila', calendar: 'gregory', numberingSystem: 'latn',
        year: 'numeric', month: '2-digit', day: '2-digit'
    });
    let sharedVisits = [];
    let pendingRefresh;
    const visitsAddedDuringRefresh = new Map();

    function currentOffice() {
        const office = window.ProtectCurrentUser?.user_metadata?.profile_office;
        return typeof office === 'string' ? office.trim().toLowerCase() : '';
    }

    function storagePrefix() {
        const user = window.ProtectCurrentUser;
        const userId = user?.id;
        const office = currentOffice();
        return userId && office ? `protect-walk-ins-v2:${userId}:${office}:` : '';
    }

    function legacyVisits() {
        if (currentOffice() !== 'digos') return [];
        try {
            const visits = JSON.parse(sessionStorage.getItem(legacyKey));
            return Array.isArray(visits) ? visits : [];
        } catch {
            return [];
        }
    }

    function preOfficeVisits() {
        const userId = window.ProtectCurrentUser?.id;
        if (!userId || currentOffice() !== 'digos') return [];
        const prefix = `protect-walk-ins-v2:${userId}:`;
        const visits = [];
        try {
            for (const key of Object.keys(localStorage)) {
                if (!key.startsWith(prefix)) continue;
                const id = key.slice(prefix.length);
                if (/^(digos|davao|tagum|bansalan):/.test(id)) continue;
                const visit = JSON.parse(localStorage.getItem(key));
                if (visit) visits.push({ ...visit, id, legacyStorageKey: key });
            }
        } catch { /* Keep showing visits from the current session if storage is unavailable. */ }
        return visits;
    }

    function manualVisits() {
        const prefix = storagePrefix();
        if (!prefix) return [];
        const visits = [...legacyVisits(), ...preOfficeVisits()];
        try {
            for (const key of Object.keys(localStorage)) {
                if (!key.startsWith(prefix)) continue;
                const visit = JSON.parse(localStorage.getItem(key));
                if (visit) visits.push({ ...visit, id: key.slice(prefix.length) });
            }
        } catch { /* Keep showing visits from the current session if storage is unavailable. */ }
        return visits;
    }

    function load() {
        const records = window.ProtectCurrentProfile?.role === 'mobile_walk_ins' ? [] : ProtectStore.load();
        const registrations = records.filter(record => record.date).map(record => ({
            name: record.client, caseId: record.caseId, date: record.date,
            time: '', purpose: 'Case registration',
            assigned_staff: ProtectStore.officerLabel?.(record) || record.officerName || record.officer
        }));
        const sharedIds = new Set(sharedVisits.map(visit => visit.id));
        const local = manualVisits().filter(visit => !sharedIds.has(visit.id));
        return [...sharedVisits, ...local, ...registrations].sort((a, b) =>
            b.date.localeCompare(a.date) || b.time.localeCompare(a.time));
    }

    function table() {
        return window.ProtectAuth.client.from('walk_in_visits');
    }

    async function add(visit) {
        let { data, error } = await table().insert(visit)
            .select(visitFields).abortSignal(AbortSignal.timeout(12000)).single();
        if (error?.code === '23505' && visit.id) {
            const existing = await table().select(visitFields)
                .eq('id', visit.id).abortSignal(AbortSignal.timeout(12000)).maybeSingle();
            if (existing.data) ({ data, error } = existing);
        }
        if (error) throw error;
        if (pendingRefresh) visitsAddedDuringRefresh.set(data.id, data);
        sharedVisits = [data, ...sharedVisits.filter(row => row.id !== data.id)];
    }

    async function fetchVisits() {
        const previous = manualVisits().filter(visit => visit.id && visit.time);
        if (previous.length) {
            const { error } = await table().upsert(previous.map(({ id, name, purpose, date, time, notes }) =>
                ({ id, name, purpose, date, time, notes: notes || '' })),
                { onConflict: 'id', ignoreDuplicates: true }).abortSignal(AbortSignal.timeout(12000));
            if (!error) {
                try {
                    const prefix = storagePrefix();
                    const legacyPrefix = `protect-walk-ins-v2:${window.ProtectCurrentUser.id}:`;
                    previous.forEach(visit => {
                        localStorage.removeItem(prefix + visit.id);
                        if (currentOffice() === 'digos') {
                            localStorage.removeItem(visit.legacyStorageKey || legacyPrefix + visit.id);
                        }
                    });
                } catch { /* Shared IDs also prevent duplicate display. */ }
            }
        }
        const visits = [];
        const pageSize = 500;
        for (let start = 0; ; start += pageSize) {
            const { data, error } = await table().select(visitFields)
                .order('date', { ascending: false }).order('time', { ascending: false }).order('id')
                .range(start, start + pageSize - 1).abortSignal(AbortSignal.timeout(12000));
            if (error) throw error;
            visits.push(...data);
            if (data.length < pageSize) break;
        }
        const fetchedIds = new Set(visits.map(visit => visit.id));
        sharedVisits = [...visits, ...[...visitsAddedDuringRefresh.values()].filter(visit => !fetchedIds.has(visit.id))];
    }

    function today() {
        const parts = Object.fromEntries(officeDate.formatToParts(new Date())
            .map(({ type, value }) => [type, value]));
        return `${parts.year}-${parts.month}-${parts.day}`;
    }

    function formatDate(date) {
        return new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', {
            day: '2-digit', month: 'short', year: 'numeric'
        });
    }

    function formatTime(time) {
        return time ? new Date(`2000-01-01T${time}`).toLocaleTimeString('en-PH', {
            hour: 'numeric', minute: '2-digit', hour12: true
        }) : '—';
    }

    function watch(render, status) {
        async function refresh() {
            if (!window.ProtectCurrentUser || pendingRefresh) return;
            pendingRefresh = fetchVisits();
            try {
                await pendingRefresh;
                status.textContent = '';
            } catch {
                status.textContent = 'Could not sync walk-ins. Check your connection and sign-in.';
            } finally {
                pendingRefresh = null;
                visitsAddedDuringRefresh.clear();
                render();
            }
        }
        window.addEventListener('protect-auth-ready', refresh);
        window.addEventListener('pageshow', refresh);
        window.addEventListener('focus', refresh);
        window.setInterval(() => { if (!document.hidden) refresh(); }, 5000);
    }

    return { load, add, today, formatDate, formatTime, watch };
})();
