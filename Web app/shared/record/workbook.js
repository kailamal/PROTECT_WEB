'use strict';

// Read the worksheet values from an ordinary, unencrypted Excel workbook.
window.readProtectWorkbook = async function (buffer) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);
    const decoder = new TextDecoder();
    const entries = new Map();
    let directoryEnd = bytes.length - 22;
    while (directoryEnd >= Math.max(0, bytes.length - 65557) &&
        (view.getUint32(directoryEnd, true) !== 0x06054b50 ||
            directoryEnd + 22 + view.getUint16(directoryEnd + 20, true) !== bytes.length)) {
        directoryEnd--;
    }
    if (directoryEnd < Math.max(0, bytes.length - 65557)) throw new Error('Invalid Excel workbook.');

    let position = view.getUint32(directoryEnd + 16, true);
    const count = view.getUint16(directoryEnd + 10, true);
    for (let index = 0; index < count; index++) {
        if (position + 46 > directoryEnd || view.getUint32(position, true) !== 0x02014b50) {
            throw new Error('Invalid Excel workbook directory.');
        }
        const nameSize = view.getUint16(position + 28, true);
        const name = decoder.decode(bytes.subarray(position + 46, position + 46 + nameSize));
        entries.set(name, {
            method: view.getUint16(position + 10, true),
            length: view.getUint32(position + 20, true),
            size: view.getUint32(position + 24, true),
            offset: view.getUint32(position + 42, true)
        });
        position += 46 + nameSize + view.getUint16(position + 30, true) + view.getUint16(position + 32, true);
    }

    async function xml(path) {
        const entry = entries.get(path);
        if (!entry || entry.size > 20 * 1024 * 1024 || entry.offset + 30 > bytes.length ||
            view.getUint32(entry.offset, true) !== 0x04034b50) {
            throw new Error('Missing or oversized Excel workbook data.');
        }
        const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) +
            view.getUint16(entry.offset + 28, true);
        const payload = bytes.subarray(start, start + entry.length);
        let content = payload;
        if (entry.method === 8) {
            const reader = new Blob([payload]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
            content = new Uint8Array(entry.size);
            let written = 0;
            try {
                for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
                    content.set(chunk.value, written);
                    written += chunk.value.length;
                }
                if (written !== entry.size) throw new Error('Incomplete Excel workbook data.');
            } finally {
                await reader.cancel();
            }
        } else if (entry.method !== 0 || payload.length !== entry.size) {
            throw new Error('Unsupported Excel workbook compression.');
        }
        const result = new DOMParser().parseFromString(decoder.decode(content), 'application/xml');
        if (result.querySelector('parsererror')) throw new Error('Invalid Excel worksheet data.');
        return result;
    }

    const tags = (node, name) => [...node.getElementsByTagNameNS('*', name)];
    const cellText = node => tags(node, 't').map(text => text.textContent).join('');
    const workbook = await xml('xl/workbook.xml');
    const relationships = await xml('xl/_rels/workbook.xml.rels');
    const sheets = tags(workbook, 'sheet');
    const sheet = sheets.find(item => item.getAttribute('name') === 'Probation Test Data') ||
        sheets.find(item => !['hidden', 'veryHidden'].includes(item.getAttribute('state')));
    const id = sheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const target = tags(relationships, 'Relationship').find(item => item.getAttribute('Id') === id);
    if (!target || target.getAttribute('TargetMode') === 'External') throw new Error('No records worksheet found.');
    const path = new URL(target.getAttribute('Target'), 'https://workbook.invalid/xl/workbook.xml').pathname.slice(1);
    const worksheet = await xml(path);
    const strings = entries.has('xl/sharedStrings.xml') ? tags(await xml('xl/sharedStrings.xml'), 'si').map(cellText) : [];
    const date1904 = ['1', 'true'].includes(tags(workbook, 'workbookPr')[0]?.getAttribute('date1904'));
    const rows = tags(worksheet, 'row').map(row => {
        const values = [];
        for (const cell of tags(row, 'c')) {
            const letters = cell.getAttribute('r')?.match(/^[A-Z]{1,3}/)?.[0];
            if (!letters) continue;
            const column = [...letters].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
            const value = tags(cell, 'v')[0]?.textContent ?? '';
            const type = cell.getAttribute('t');
            values[column] = type === 'inlineStr' ? cellText(cell) : type === 's' ? strings[Number(value)] ?? '' : value;
        }
        return { number: Number(row.getAttribute('r')), values };
    });
    return { rows, date1904 };
};
