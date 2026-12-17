(() => {
    'use strict';

    function middleInitial(value) {
        const letter = String(value || '').match(/[\p{L}]/u)?.[0];
        return letter ? `${letter.toLocaleUpperCase()}.` : '';
    }

    function formatClientName(value) {
        const name = String(value || '').trim().replace(/\s+/g, ' ');
        if (!name) return '';

        let surname;
        let givenNames;
        if (name.includes(',')) {
            const comma = name.indexOf(',');
            surname = name.slice(0, comma).trim();
            givenNames = name.slice(comma + 1).trim().split(' ');
        } else {
            const parts = name.split(' ');
            if (parts.length < 2) return name;
            const particles = new Set(['de', 'del', 'dela', 'la', 'las', 'los', 'san', 'santa', 'van', 'von', 'bin', 'al']);
            let surnameStart = parts.length - 1;
            while (surnameStart > 1 && particles.has(parts[surnameStart - 1].toLocaleLowerCase())) surnameStart--;
            surname = parts.slice(surnameStart).join(' ');
            givenNames = [parts[0], ...parts.slice(1, surnameStart)];
        }

        const firstName = givenNames.shift() || '';
        const initial = middleInitial(givenNames[0]);
        return `${surname}, ${firstName}${initial ? ` ${initial}` : ''}`.trim();
    }

    window.ProtectFormatClientName = formatClientName;
})();
