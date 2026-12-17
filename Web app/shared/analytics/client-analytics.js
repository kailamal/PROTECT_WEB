'use strict';

(() => {
    const byId = id => document.getElementById(id);
    const activityCaseCards = byId('activity-case-cards');
    const manilaDay = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
    });
    const ageGroups = ['18–25', '26–35', '36–45', '46–55', '56 and above'];
    const genderColors = {
        Female: '#aa253a',
        Male: '#246690'
    };
    const sexualityColors = {
        Lesbian: '#a65216',
        Gay: '#237866',
        Bisexual: '#764592',
        Other: '#687386'
    };
    const genders = Object.keys(genderColors);
    const sexualities = Object.keys(sexualityColors);
    let lastResultKey;

    function text(value) {
        return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
    }

    function key(value) {
        return text(value).toLocaleLowerCase('en-PH');
    }

    function registrationDay(record) {
        const day = ProtectStore.recordDate(record);
        return /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(day) ? day : '';
    }

    function genderOf(record) {
        const value = record.gender !== undefined ? record.gender : record.sex;
        return genders.find(gender => key(value) === key(gender)) || '';
    }

    function sexualityOf(record) {
        return sexualities.find(sexuality => key(record.sexuality) === key(sexuality)) || '';
    }

    function clientKey(record) {
        if (record.clientId) return 'client:' + record.clientId;
        const name = key(record.client);
        const birth = text(record.dateOfBirth);
        const contact = text(record.contact).replace(/\D/g, '').replace(/^63(\d{10})$/, '0$1');
        if (name && (birth || contact.length >= 7)) return JSON.stringify([name, birth || contact]);
        return 'case:' + record.caseId;
    }

    function uniqueClients(records) {
        const clients = new Map();
        for (const record of records) {
            const identity = clientKey(record);
            const current = clients.get(identity);
            if (!current || registrationDay(record) > registrationDay(current)) {
                clients.set(identity, record);
            }
        }
        return [...clients.values()];
    }

    function ageGroup(record, reference) {
        const birth = text(record.dateOfBirth);
        const birthDate = new Date(birth);
        let age;
        if (/^\d{4}-\d{2}-\d{2}$/.test(birth) && birth <= reference &&
            Number.isFinite(birthDate.getTime()) && birthDate.toISOString().slice(0, 10) === birth) {
            age = Number(reference.slice(0, 4)) - Number(birth.slice(0, 4));
            if (reference.slice(5) < birth.slice(5)) age--;
        } else if (/^\d{1,3}$/.test(String(record.age ?? '').trim())) {
            age = Number(record.age);
        }
        if (!Number.isInteger(age) || age < 18 || age > 130) return '';
        const index = [25, 35, 45, 55, 130].findIndex(maximum => age <= maximum);
        return ageGroups[index];
    }

    function group(items, valueOf, fixed = []) {
        const groups = new Map(fixed.map(label => [key(label), { label, count: 0 }]));
        for (const item of items) {
            const label = valueOf(item);
            if (!label) continue;
            const token = key(label);
            const row = groups.get(token) || { label, count: 0 };
            row.count++;
            groups.set(token, row);
        }
        return [...groups.values()];
    }

    function ranked(rows) {
        return rows.slice().sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    }

    function element(tag, value, className) {
        const node = document.createElement(tag);
        if (value !== undefined) node.textContent = value;
        if (className) node.className = className;
        return node;
    }

    function percent(value, total) {
        return total ? (value / total * 100).toFixed(1) + '%' : '—';
    }

    function table(title, columns, rows) {
        const previous = Array.from(activityCaseCards.querySelectorAll('table')).find(item =>
            item.caption?.textContent === title);
        const rowKey = label => label.replace(/^\d+\. /, '');
        const previousRows = new Map(Array.from(previous?.tBodies[0]?.rows ?? [], row =>
            [rowKey(row.cells[0].textContent), row.cells]));
        const grid = element('table');
        grid.append(element('caption', title, 'sr-only'));
        const heading = grid.createTHead().insertRow();
        for (const column of columns) {
            const cell = element('th', column);
            cell.scope = 'col';
            heading.append(cell);
        }
        const body = grid.createTBody();
        for (const [index, [label, ...values]] of rows.entries()) {
            const row = body.insertRow();
            const headingCell = element('th', label);
            headingCell.scope = 'row';
            row.append(headingCell);
            values.forEach((value, column) => {
                const cell = row.insertCell();
                const percentage = typeof value === 'string' && value.endsWith('%');
                if (typeof value !== 'number' && !percentage) {
                    cell.textContent = value;
                    return;
                }
                const prior = parseFloat(previousRows.get(rowKey(label))?.[column + 1]?.textContent);
                animateAnalyticsValue(cell, parseFloat(value), {
                    from: Number.isFinite(prior) ? prior : 0,
                    decimals: percentage ? 1 : 0,
                    suffix: percentage ? '%' : '',
                    delay: (activityCaseCards.hidden ? 550 : 100) + index * 45
                });
            });
        }
        const container = element('div', undefined, 'client-table-scroll');
        container.append(grid);
        return container;
    }

    function bar(count, maximum, index) {
        const track = element('span', undefined, 'client-chart-track');
        track.setAttribute('aria-hidden', 'true');
        const fill = element('span', undefined, 'client-chart-fill');
        fill.style.width = (maximum ? count / maximum * 100 : 0) + '%';
        fill.style.setProperty('--mark-delay', `${index * 60}ms`);
        track.append(fill);
        return track;
    }

    function card(title) {
        const panel = element('section', undefined, 'client-analytics-card');
        panel.append(element('h3', title));
        return panel;
    }

    function distribution(title, rows, total, options = {}) {
        const panel = options.nested
            ? element('section', undefined, 'demographic-analytics-panel') : card(title);
        if (options.nested) panel.append(element('h3', title));
        if (options.rank && !rows.length) {
            panel.classList.add('client-analytics-empty');
            panel.append(element('p', 'No recorded data for this selection.'));
        }
        if (options.doughnut) {
            const colors = options.colors || {};
            const chart = element('div', undefined, 'client-gender-chart');
            chart.setAttribute('aria-hidden', 'true');
            let cumulativeCount = 0;
            const stops = rows.filter(row => row.count > 0).map(row => {
                const start = cumulativeCount / total * 100;
                cumulativeCount += row.count;
                const end = cumulativeCount / total * 100;
                return `${colors[row.label]} ${start}% ${end}%`;
            });
            if (stops.length) {
                chart.style.background = stops.length === 1
                    ? colors[rows.find(row => row.count > 0).label]
                    : `conic-gradient(${stops.join(', ')})`;
            } else {
                chart.classList.add('is-empty');
            }
            const legend = element('div', undefined, 'client-chart-legend');
            for (const row of rows) {
                const label = element('span', row.label);
                label.style.setProperty('--legend-color', colors[row.label]);
                legend.append(label);
            }
            const visual = element('div', undefined, 'client-gender-visual');
            visual.append(chart, legend);
            panel.append(visual);
        }
        if (rows.length) {
            const grid = table(title, [options.label || 'Group', options.unit || 'Clients',
                ...(options.clientCounts ? ['Clients'] : []), 'Share'],
            rows.map((row, index) => [options.rank ? (index + 1) + '. ' + row.label : row.label,
                row.count, ...(options.clientCounts ? [row.clients] : []), percent(row.count, total)]));
            if (!options.doughnut) {
                const maximum = Math.max(...rows.map(row => row.count));
                [...grid.querySelectorAll('tbody tr')].forEach((row, index) =>
                    row.cells[0].append(bar(rows[index].count, maximum, index)));
            }
            panel.append(grid);
        }
        if (options.note) panel.append(element('p', options.note, 'client-analytics-note'));
        return panel;
    }

    function renderResults(data) {
        const known = rows => rows.reduce((sum, row) => sum + row.count, 0);
        const unknown = (total, rows, label) => {
            const count = total - known(rows);
            return count > 0 ? count + ' ' + label + ' excluded from these shares.' : '';
        };
        const demographics = element('section', undefined, 'client-analytics-card demographics-analytics-card');
        demographics.append(
            distribution('Gender analytics', data.genders, known(data.genders), {
                label: 'Gender', doughnut: true, colors: genderColors, nested: true,
                note: unknown(data.clientCount, data.genders, 'clients with unrecorded gender')
            }),
            distribution('Sexuality analytics', data.sexualities, known(data.sexualities), {
                label: 'Sexuality', doughnut: true, colors: sexualityColors, nested: true,
                note: unknown(data.clientCount, data.sexualities, 'clients with unrecorded sexuality')
            })
        );
        activityCaseCards.replaceChildren(
            demographics,
            distribution('Top 3 case categories by offense', data.categories, data.caseCount, {
                label: 'Offense', unit: 'Cases', rank: true, clientCounts: true
            }),
            distribution('Age analytics', data.ages, known(data.ages), {
                label: 'Age group',
                note: unknown(data.clientCount, data.ages, 'clients outside the listed ranges or without a recorded age')
            })
        );
        if (activityCaseCards.hidden) {
            Array.from(activityCaseCards.children).forEach((panel, index) => {
                panel.dataset.panelEntrance = String(6 + index);
            });
        }
    }

    function render() {
        if (!window.ProtectAuthReady) return;
        const period = getAnalyticsPeriod();
        const cases = ProtectStore.load().filter(record => period.includes(registrationDay(record)));
        const clients = uniqueClients(cases);
        const date = manilaDay.format(new Date());
        const offenses = group(cases, record => text(record.offense));
        const categories = ranked(offenses).slice(0, 3).map(row => ({
            ...row, clients: uniqueClients(cases.filter(record => key(record.offense) === key(row.label))).length
        }));
        const data = {
            clientCount: clients.length, caseCount: cases.length, categories,
            genders: group(clients, genderOf, genders),
            sexualities: group(clients, sexualityOf, sexualities),
            ages: group(clients, record => ageGroup(record, date), ageGroups)
        };
        const resultKey = JSON.stringify(data);
        if (lastResultKey !== resultKey) {
            renderResults(data);
            lastResultKey = resultKey;
        }
        activityCaseCards.hidden = false;
    }

    for (const event of ['analytics-period-change', 'protect-auth-ready', 'protect-cases-updated', 'pageshow']) {
        window.addEventListener(event, render);
    }
    render();
})();
