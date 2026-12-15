'use strict';

window.ProtectDocumentFiles = (() => {
    const db = () => window.ProtectAuth.client;
    const bucket = () => db().storage.from('protect-documents');
    const contentTypes = { PDF: 'application/pdf', JPG: 'image/jpeg', PNG: 'image/png' };

    const fileSizes = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

    function formatSize(bytes) {
        if (bytes >= 1024 ** 2) return `${fileSizes.format(bytes / 1024 ** 2)} MB`;
        if (bytes >= 1024) return `${fileSizes.format(bytes / 1024)} KB`;
        return `${fileSizes.format(bytes)} B`;
    }

    async function remove(paths) {
        for (let offset = 0; offset < paths.length; offset += 100) {
            const batch = paths.slice(offset, offset + 100);
            const { data, error } = await bucket().remove(batch);
            if (error) throw error;
            if (data.length !== batch.length) throw new Error('Some files could not be removed');
        }
    }

    async function save(file, caseId, { sender, type }) {
        const id = crypto.randomUUID();
        const path = `${caseId}/${id}`;
        const { error: uploadError } = await bucket().upload(path, file, { contentType: contentTypes[type] });
        if (uploadError) throw uploadError;
        const { error } = await db().from('documents').insert({
            id, case_id: caseId, storage_path: path, name: file.name, sender,
            file_type: type, size_bytes: file.size, category: 'Case note'
        });
        if (error) {
            await remove([path]);
            throw error;
        }
        return id;
    }

    async function unlink(entry) {
        const { error } = await db().from('documents').delete()
            .eq('id', entry.id).eq('case_id', entry.caseId).eq('storage_path', entry.path)
            .select('id').single();
        if (error) throw error;
    }

    async function download(entry) {
        const { data: file, error } = await bucket().download(entry.path);
        if (error) throw error;
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = entry.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return { save, download, remove, unlink, formatSize };
})();
