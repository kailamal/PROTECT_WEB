'use strict';

import { getDocument, GlobalWorkerOptions } from '../node_modules/pdfjs-dist/build/pdf.mjs';

GlobalWorkerOptions.workerSrc = new URL('../node_modules/pdfjs-dist/build/pdf.worker.mjs', import.meta.url).href;
GlobalWorkerOptions.rendererSrc = new URL('../node_modules/pdfjs-dist/build/pdf.renderer.mjs', import.meta.url).href;

let documents = [];

const byId = id => document.getElementById(id);
byId('category-filter').append(...ProtectDocumentFiles.categories.map(category => new Option(category, category)));
const pageSize = 6;
const documentListBox = byId('document-list').querySelector('.table-container');
const documentPagination = byId('document-list').querySelector('.table-footer');
let view = 'all';
let page = 1;
let selectedDocument = null;
let previewObjectUrl = null;
let previewRenderVersion = 0;

function fitDocumentListAboveProfile() {
    const sidebarFooter = document.querySelector('.sidebar-footer');
    if (!sidebarFooter || window.matchMedia('(max-width: 650px)').matches) {
        documentListBox.style.maxHeight = '';
        documentListBox.style.overflowY = '';
        return;
    }

    const availableHeight = sidebarFooter.getBoundingClientRect().top -
        documentListBox.getBoundingClientRect().top -
        documentPagination.getBoundingClientRect().height -
        parseFloat(getComputedStyle(documentPagination).marginTop || '0') - 12;
    if (availableHeight > 0) {
        documentListBox.style.maxHeight = `${Math.floor(availableHeight)}px`;
        documentListBox.style.overflowY = 'auto';
    } else {
        documentListBox.style.maxHeight = '';
        documentListBox.style.overflowY = '';
    }
}

function dateLabel(value) {
    return new Date(value).toLocaleDateString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric'
    });
}

function linkedCase(file) {
    return `../record/recordnames/recordnames.html?case=${encodeURIComponent(file.caseId)}`;
}

function displayedCaseKey(file) {
    return file.caseId.slice(0, 6).toUpperCase();
}

function isDuplicate(file) {
    return !file.archived && documents.some(other =>
        other.id !== file.id && !other.archived &&
        other.name === file.name && other.caseId === file.caseId &&
        other.size === file.size && other.version === file.version
    );
}

function matchingDocuments() {
    const query = byId('search').value.trim().toLowerCase();
    const category = byId('category-filter').value;
    return documents.filter(file => {
        let inView = view === 'all' || file.archived;
        if (view === 'duplicates') {
            inView = isDuplicate(file);
        }
        return inView && (!category || category === file.category) &&
            `${file.name} ${file.client} ${file.caseId}`.toLowerCase().includes(query);
    });
}

async function showPreview(file) {
    const renderVersion = ++previewRenderVersion;
    selectedDocument = file;
    byId('preview-title').textContent = file.name;
    byId('linked-case-id').textContent = displayedCaseKey(file);
    byId('preview-meta').textContent = `${file.type} \u00b7 ${file.size} \u00b7 Version ${file.version}`;
    byId('preview-feedback').textContent = '';
    byId('case-link').href = linkedCase(file);
    byId('case-link').textContent = file.client;
    byId('document-list').hidden = true;
    byId('document-detail').hidden = false;
    document.title = `${file.name} | PROTECT`;

    const pdfDocument = byId('pdf-document');
    const preview = byId('document-file-preview');
    const message = byId('document-preview-message');
    pdfDocument.replaceChildren();
    pdfDocument.hidden = true;
    preview.hidden = true;
    preview.removeAttribute('src');
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
    message.textContent = 'Loading document preview…';
    message.hidden = false;

    try {
        const contents = await ProtectDocumentFiles.load(file);
        if (renderVersion !== previewRenderVersion) return;
        if (!contents) throw new Error('Stored document file is unavailable');

        const type = String(file.type).toUpperCase();
        if (type === 'PDF') {
            pdfDocument.hidden = false;
            const pdf = await getDocument({ data: await contents.arrayBuffer() }).promise;
            if (renderVersion !== previewRenderVersion) return;

            const outputScale = Math.min(window.devicePixelRatio || 1, 2);
            for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
                message.textContent = `Rendering page ${pageNumber} of ${pdf.numPages}…`;
                const page = await pdf.getPage(pageNumber);
                if (renderVersion !== previewRenderVersion) return;

                const baseViewport = page.getViewport({ scale: 1 });
                const viewport = page.getViewport({
                    scale: Math.max(0.1, (pdfDocument.clientWidth - 20) / baseViewport.width)
                });
                const canvas = document.createElement('canvas');
                const context = canvas.getContext('2d', { alpha: false });
                if (!context) throw new Error('Unable to create a PDF page canvas');
                canvas.className = 'pdf-document-page';
                canvas.width = Math.ceil(viewport.width * outputScale);
                canvas.height = Math.ceil(viewport.height * outputScale);
                canvas.setAttribute('role', 'img');
                canvas.setAttribute('aria-label', `Page ${pageNumber} of ${pdf.numPages}`);
                pdfDocument.append(canvas);
                await page.render({
                    canvasContext: context,
                    viewport,
                    transform: outputScale === 1 ? null : [outputScale, 0, 0, outputScale, 0, 0]
                }).promise;
                if (renderVersion !== previewRenderVersion) return;
            }
            message.textContent = '';
            message.hidden = true;
            return;
        }

        if (!['JPG', 'JPEG', 'PNG'].includes(type)) {
            message.textContent = 'This file type cannot be previewed in the browser.';
            return;
        }

        preview.title = `Preview of ${file.name}`;
        preview.hidden = false;
        preview.onload = () => {
            if (renderVersion !== previewRenderVersion) return;
            message.textContent = '';
            message.hidden = true;
        };
        preview.onerror = () => {
            if (renderVersion !== previewRenderVersion) return;
            message.textContent = 'Preview unavailable. Use Download file to view this document.';
            message.hidden = false;
        };
        previewObjectUrl = URL.createObjectURL(contents);
        preview.src = previewObjectUrl;
    } catch (error) {
        console.error('Unable to load document preview:', error);
        if (renderVersion === previewRenderVersion) {
            message.textContent = 'File preview could not be loaded. Use Download file to view this document.';
            message.hidden = false;
        }
    }
}

function render() {
    documents = ProtectStore.load().flatMap(record =>
        (record.documents || []).map(file => ({
            ...file, client: record.client, caseId: record.caseId, archived: Boolean(record.archived)
        }))
    ).sort((first, second) => second.updated.localeCompare(first.updated));
    byId('document-list').classList.toggle('archive-view', view === 'archived');
    byId('document-list').classList.toggle('duplicate-view', view === 'duplicates');
    const files = matchingDocuments();
    const pageCount = Math.max(1, Math.ceil(files.length / pageSize));
    page = Math.min(page, pageCount);
    const start = (page - 1) * pageSize;
    const body = byId('documents-body');
    body.replaceChildren();
    files.slice(start, start + pageSize).forEach(file => {
        const row = document.createElement('tr');
        const nameCell = document.createElement('td');
        const fileLink = document.createElement('a');
        fileLink.className = 'document-button';
        fileLink.href = `?file=${encodeURIComponent(file.id)}`;
        fileLink.textContent = file.name;
        fileLink.title = file.name;
        const meta = document.createElement('span');
        meta.className = 'document-meta';
        meta.textContent = `${file.type} \u00b7 ${file.size} \u00b7 Version ${file.version}`;
        nameCell.append(fileLink, meta);
        const clientCell = document.createElement('td');
        const link = document.createElement('a');
        link.className = 'client-link';
        link.href = linkedCase(file);
        link.textContent = file.client;
        const caseId = document.createElement('span');
        caseId.className = 'document-meta';
        caseId.textContent = displayedCaseKey(file);
        clientCell.append(link, caseId);
        const category = document.createElement('td');
        category.textContent = file.category;
        const updated = document.createElement('td');
        updated.textContent = dateLabel(file.updated);
        row.append(nameCell, clientCell, category, updated);
        body.append(row);
    });
    byId('all-count').textContent = documents.length;
    byId('archived-count').textContent = documents.filter(file => file.archived).length;
    byId('duplicates-count').textContent = documents.filter(isDuplicate).length;
    byId('empty-state').hidden = files.length > 0;
    byId('empty-state-message').textContent = view === 'duplicates'
        ? 'No duplicate documents found.' : 'No matching documents found.';
    byId('document-count').textContent = files.length
        ? `Recent documents \u00b7 ${start + 1}\u2013${Math.min(start + pageSize, files.length)} of ${files.length}`
        : '0 documents';
    byId('previous').disabled = page === 1;
    byId('next').disabled = page === pageCount;
    const currentPage = byId('current-page');
    currentPage.textContent = page;
    currentPage.setAttribute('aria-label', `Page ${page} of ${pageCount}`);
    fitDocumentListAboveProfile();
}

byId('search').addEventListener('input', () => { page = 1; render(); });
byId('category-filter').addEventListener('change', () => { page = 1; render(); });
byId('previous').addEventListener('click', () => { page--; render(); });
byId('next').addEventListener('click', () => { page++; render(); });
byId('download-document').addEventListener('click', async () => {
    if (!selectedDocument) return;
    try {
        await ProtectDocumentFiles.download(selectedDocument);
    } catch {
        byId('preview-feedback').textContent = 'The file could not be downloaded.';
    }
});

document.querySelectorAll('[data-view]').forEach(button => {
    button.addEventListener('click', () => {
        view = button.dataset.view;
        page = 1;
        document.querySelectorAll('[data-view]').forEach(tab => {
            tab.classList.toggle('active', tab === button);
            tab.setAttribute('aria-pressed', String(tab === button));
        });
        render();
    });
});

document.querySelectorAll('[data-section]').forEach(button => {
    button.addEventListener('click', () => {
        byId('details-title').textContent = button.dataset.section;
        byId('details-dialog').showModal();
    });
});

const params = new URLSearchParams(location.search);
const requestedFile = params.get('file');
byId('search').value = params.get('case') || '';

function renderPage() {
    render();
    if (!requestedFile) return;
    const file = documents.find(entry => String(entry.id) === requestedFile);
    if (file) {
        showPreview(file);
    } else {
        byId('document-detail').hidden = true;
        byId('document-list').hidden = false;
        byId('feedback').textContent = 'This document is no longer available.';
    }
}

if (window.ProtectAuthReady) renderPage();
else window.addEventListener('protect-auth-ready', renderPage, { once: true });
window.addEventListener('protect-cases-updated', render);
window.addEventListener('resize', fitDocumentListAboveProfile);
window.addEventListener('load', fitDocumentListAboveProfile);
window.addEventListener('pagehide', () => {
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
});
window.addEventListener('pageshow', event => {
    if (event.persisted) renderPage();
});
