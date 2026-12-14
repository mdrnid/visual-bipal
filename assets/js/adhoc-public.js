/**
 * Modul Pengawas Adhoc 2024 — Portal Visual Publik (Read-Only, Zero PII)
 * Dikelompokkan tegas berdasarkan Event (File) & Sheet asli:
 *   - Pemilu 2024: Sheet Kecamatan & Sheet Kelurahan / Desa
 *   - Pemilihan 2024: Sheet PANWASCAM, Sheet PKD, & Sheet PTPS
 */
import { fetchAdhocSummary, fetchAdhocPage } from './supabase-public.js?v=8';
import { ensureChartLib, applyDefaults, barChart, donutChart, PALETTE } from './charts.js?v=6';
import { $, $$, toast } from './ui.js?v=8';
import { esc } from './text-utils.js';

const ADHOC_EVENTS = {
    PEMILU_2024: {
        label: 'Pemilu 2024',
        shortLabel: 'Pemilu',
        badgeClass: 'adhoc-badge--pemilu',
        sheetCount: 2,
    },
    PEMILIHAN_2024: {
        label: 'Pemilihan 2024',
        shortLabel: 'Pemilihan',
        badgeClass: 'adhoc-badge--pemilihan',
        sheetCount: 3,
    },
};

const SHEET_LABELS = {
    KECAMATAN: 'Kecamatan',
    KELURAHANDESA: 'Kelurahan / Desa',
    PANWASCAM: 'PANWASCAM',
    PKD: 'PKD',
    PTPS: 'PTPS',
};

const state = {
    bound: false,
    electionType: '',
    sheetGroup: '',
    district: '',
    subdistrict: '',
    q: '',
    page: 0,
    pageSize: 50,
    sortKey: 'district',
    sortDir: 'asc',
    items: [],
    total: 0,
    summary: null,
    reqSeq: 0,
    loading: false,
};

function fmtNum(n) {
    return Number(n || 0).toLocaleString('id-ID');
}

function eventLabel(type) {
    return ADHOC_EVENTS[type]?.label || type || '—';
}

function sheetLabel(group) {
    return SHEET_LABELS[group] || group || '—';
}

function genderLabel(code) {
    if (code === 'L') return 'Laki-laki';
    if (code === 'P') return 'Perempuan';
    return '';
}

function debounce(fn, ms = 280) {
    let t;
    return (...args) => {
        clearTimeout(t);
        t = setTimeout(() => fn(...args), ms);
    };
}

function updateBadge(totalAll) {
    const badge = $('#adhocBadge');
    if (!badge) return;
    const count = Number(totalAll || 0);
    badge.textContent = fmtNum(count);
    badge.hidden = count <= 0;
}

export async function refreshAdhocPublicBadge() {
    try {
        const summary = await fetchAdhocSummary();
        if (summary) updateBadge(summary.total_all);
    } catch (err) {
        console.warn('[adhoc-public] Gagal memuat badge Adhoc:', err.message);
    }
}

/* ---------- Kartu Event & Pill Sheet ---------- */

function renderGroupCards(summary) {
    const byGroup = new Map();
    for (const row of summary?.by_group || []) {
        byGroup.set(`${row.election_type}|${row.sheet_group}`, Number(row.count || 0));
    }

    const pemiluKec = byGroup.get('PEMILU_2024|KECAMATAN') || 0;
    const pemiluDesa = byGroup.get('PEMILU_2024|KELURAHANDESA') || 0;
    const pemiluTotal = pemiluKec + pemiluDesa;

    const pemilihanPanwas = byGroup.get('PEMILIHAN_2024|PANWASCAM') || 0;
    const pemilihanPkd = byGroup.get('PEMILIHAN_2024|PKD') || 0;
    const pemilihanPtps = byGroup.get('PEMILIHAN_2024|PTPS') || 0;
    const pemilihanTotal = pemilihanPanwas + pemilihanPkd + pemilihanPtps;

    const setText = (id, val) => {
        const el = $(id);
        if (el) el.textContent = fmtNum(val);
    };

    setText('#adhocCountAll', pemiluTotal + pemilihanTotal);
    setText('#adhocCountPemilu', pemiluTotal);
    setText('#adhocCountPemiluKec', pemiluKec);
    setText('#adhocCountPemiluDesa', pemiluDesa);
    setText('#adhocCountPemilihan', pemilihanTotal);
    setText('#adhocCountPemilihanPanwas', pemilihanPanwas);
    setText('#adhocCountPemilihanPkd', pemilihanPkd);
    setText('#adhocCountPemilihanPtps', pemilihanPtps);

    updateBadge(summary?.total_all);

    const activeKey = `${state.electionType}|${state.sheetGroup}`;
    const btnAll = $('#btnAdhocAll');
    if (btnAll) {
        const isAll = !state.electionType && !state.sheetGroup;
        btnAll.classList.toggle('btn--primary', isAll);
        btnAll.classList.toggle('btn--ghost', !isAll);
    }

    $$('[data-event-card]').forEach((card) => {
        card.classList.toggle('is-active', card.dataset.eventCard === state.electionType);
    });

    $$('[data-adhoc-select]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.adhocSelect === activeKey);
    });

    const labelEl = $('#adhocActiveGroupLabel');
    if (labelEl) {
        const parts = [];
        if (state.electionType) {
            parts.push(eventLabel(state.electionType));
            if (state.sheetGroup) {
                parts.push('Sheet: ' + sheetLabel(state.sheetGroup));
            } else {
                const n = ADHOC_EVENTS[state.electionType]?.sheetCount || 0;
                parts.push(`Semua ${n} Sheet`);
            }
        } else {
            parts.push('Semua Event & 5 Sheet');
        }
        if (state.district) parts.push(state.district);
        if (state.subdistrict) parts.push('Kec. ' + state.subdistrict);
        labelEl.textContent = parts.join(' · ');
    }
}

/* ---------- Filter Wilayah Cascading ---------- */

function renderWilayahFilters(summary) {
    const distSel = $('#adhocDistrict');
    const subSel = $('#adhocSubdistrict');

    if (distSel) {
        const districts = Array.isArray(summary?.districts) ? [...summary.districts] : [];
        if (state.district && !districts.includes(state.district)) {
            districts.unshift(state.district);
        }
        distSel.innerHTML =
            '<option value="">Semua Kab/Kota</option>' +
            districts
                .map(
                    (d) => `<option value="${esc(d)}"${d === state.district ? ' selected' : ''}>${esc(d)}</option>`
                )
                .join('');
    }

    if (subSel) {
        if (!state.district) {
            subSel.disabled = true;
            subSel.innerHTML = '<option value="">Pilih Kab/Kota dahulu</option>';
        } else {
            const subs = Array.isArray(summary?.subdistricts) ? summary.subdistricts : [];
            const names = subs.map((s) => s.subdistrict);
            const extraOpt =
                state.subdistrict && !names.includes(state.subdistrict)
                    ? `<option value="${esc(state.subdistrict)}" selected>${esc(state.subdistrict)}</option>`
                    : '';
            subSel.disabled = false;
            subSel.innerHTML =
                '<option value="">Semua Kecamatan</option>' +
                extraOpt +
                subs
                    .map(
                        (s) =>
                            `<option value="${esc(s.subdistrict)}"${
                                s.subdistrict === state.subdistrict ? ' selected' : ''
                            }>${esc(s.subdistrict)} (${fmtNum(s.count)})</option>`
                    )
                    .join('');
        }
    }
}

/* ---------- Grafik Ringkasan Adhoc ---------- */

async function renderAdhocCharts(summary) {
    if (!summary) return;
    try {
        await ensureChartLib();
    } catch (err) {
        console.warn('[adhoc-public] Chart.js gagal dimuat:', err);
        return;
    }
    applyDefaults();

    const distTitle = $('#adhocChartDistrictTitle');
    const distHint = $('#adhocHintDistrict');
    const barColor = state.electionType === 'PEMILU_2024' ? '#2563EB' : PALETTE[0];

    if (state.district && Array.isArray(summary.subdistricts) && summary.subdistricts.length > 0) {
        const sortedSubs = [...summary.subdistricts].sort((a, b) => b.count - a.count);
        const topSubs = sortedSubs.slice(0, 20);
        if (distTitle) distTitle.textContent = `Sebaran per Kecamatan — ${state.district}`;
        if (distHint) {
            distHint.textContent =
                sortedSubs.length > 20
                    ? `Top 20 dari ${sortedSubs.length} kecamatan`
                    : `${sortedSubs.length} kecamatan`;
        }
        barChart(
            'chAdhocDistrict',
            {
                labels: topSubs.map((s) => s.subdistrict),
                values: topSubs.map((s) => s.count),
            },
            { horizontal: true, color: barColor, suffix: ' orang' }
        );
    } else {
        const rows = Array.isArray(summary.by_district) ? summary.by_district : [];
        if (distTitle) {
            distTitle.textContent = state.sheetGroup
                ? `Sebaran ${eventLabel(state.electionType)} (${sheetLabel(state.sheetGroup)}) per Kab/Kota`
                : state.electionType
                  ? `Sebaran ${eventLabel(state.electionType)} per Kabupaten / Kota`
                  : 'Sebaran Pengawas Adhoc per Kabupaten / Kota';
        }
        if (distHint) distHint.textContent = `${rows.length} kab/kota`;
        barChart(
            'chAdhocDistrict',
            {
                labels: rows.map((r) => r.district),
                values: rows.map((r) => r.count),
            },
            { horizontal: rows.length > 8, color: barColor, suffix: ' orang' }
        );
    }

    const grpTitle = $('#adhocChartGroupTitle');
    const grpHint = $('#adhocHintGroup');
    const genderRows = Array.isArray(summary.by_gender) ? summary.by_gender : [];
    const knownGenderCount = genderRows
        .filter((g) => g.gender === 'L' || g.gender === 'P')
        .reduce((acc, g) => acc + Number(g.count || 0), 0);

    if (state.sheetGroup && knownGenderCount > 0) {
        if (grpTitle) grpTitle.textContent = `Komposisi Jenis Kelamin — ${sheetLabel(state.sheetGroup)}`;
        if (grpHint) grpHint.textContent = `${fmtNum(summary.total)} orang`;
        const labels = [];
        const values = [];
        for (const g of genderRows) {
            labels.push(g.gender === 'L' ? 'Laki-laki' : g.gender === 'P' ? 'Perempuan' : 'Belum tercatat');
            values.push(g.count);
        }
        donutChart('chAdhocGroup', { labels, values });
        return;
    }

    const byGroup = new Map();
    for (const row of summary.by_group || []) {
        byGroup.set(`${row.election_type}|${row.sheet_group}`, Number(row.count || 0));
    }

    if (state.electionType === 'PEMILU_2024') {
        if (grpTitle) grpTitle.textContent = 'Proporsi Sheet Pemilu 2024';
        if (grpHint) grpHint.textContent = '2 sheet';
        donutChart(
            'chAdhocGroup',
            {
                labels: ['Sheet: Kecamatan', 'Sheet: Kelurahan / Desa'],
                values: [
                    byGroup.get('PEMILU_2024|KECAMATAN') || 0,
                    byGroup.get('PEMILU_2024|KELURAHANDESA') || 0,
                ],
            },
            { colors: ['#2563EB', '#60A5FA'] }
        );
    } else if (state.electionType === 'PEMILIHAN_2024') {
        if (grpTitle) grpTitle.textContent = 'Proporsi Sheet Pemilihan 2024';
        if (grpHint) grpHint.textContent = '3 sheet';
        donutChart('chAdhocGroup', {
            labels: ['Sheet: PANWASCAM', 'Sheet: PKD', 'Sheet: PTPS'],
            values: [
                byGroup.get('PEMILIHAN_2024|PANWASCAM') || 0,
                byGroup.get('PEMILIHAN_2024|PKD') || 0,
                byGroup.get('PEMILIHAN_2024|PTPS') || 0,
            ],
        });
    } else {
        if (grpTitle) grpTitle.textContent = 'Proporsi 5 Kelompok Sheet';
        if (grpHint) grpHint.textContent = 'Pemilu (2) & Pemilihan (3)';
        donutChart(
            'chAdhocGroup',
            {
                labels: [
                    'Pemilu · Kecamatan',
                    'Pemilu · Kel/Desa',
                    'Pemilihan · PANWASCAM',
                    'Pemilihan · PKD',
                    'Pemilihan · PTPS',
                ],
                values: [
                    byGroup.get('PEMILU_2024|KECAMATAN') || 0,
                    byGroup.get('PEMILU_2024|KELURAHANDESA') || 0,
                    byGroup.get('PEMILIHAN_2024|PANWASCAM') || 0,
                    byGroup.get('PEMILIHAN_2024|PKD') || 0,
                    byGroup.get('PEMILIHAN_2024|PTPS') || 0,
                ],
            },
            { colors: ['#2563EB', '#60A5FA', '#F58220', '#FFB366', '#D96A00'] }
        );
    }
}

/* ---------- Tabel Publik (Zero PII, Paginated) ---------- */

function activeColumns() {
    const showTps =
        !state.sheetGroup || state.sheetGroup === 'PTPS' || state.electionType === 'PEMILIHAN_2024';
    const showVillage = state.sheetGroup !== 'KECAMATAN' && state.sheetGroup !== 'PANWASCAM';
    const showGender = state.electionType !== 'PEMILIHAN_2024';

    const cols = [
        { key: 'sheet_group', label: 'Event / Sheet', sortable: true },
        { key: 'district', label: 'Kab / Kota', sortable: true },
        { key: 'subdistrict', label: 'Kecamatan', sortable: true },
    ];
    if (showVillage) cols.push({ key: 'village', label: 'Desa / Kelurahan', sortable: true });
    if (showTps) cols.push({ key: 'tps_number', label: 'TPS', sortable: true });
    cols.push({ key: 'name', label: 'Nama Lengkap', sortable: true });
    if (showGender) cols.push({ key: 'gender', label: 'Jenis Kelamin', sortable: true });
    return cols;
}

function renderAdhocTable() {
    const thead = $('#adhocGrid thead');
    const tbody = $('#adhocGrid tbody');
    if (!thead || !tbody) return;

    const cols = activeColumns();
    thead.innerHTML =
        '<tr>' +
        '<th style="width:56px; text-align:center;">No.</th>' +
        cols
            .map((c) => {
                if (!c.sortable) return `<th>${esc(c.label)}</th>`;
                const isSorted = state.sortKey === c.key;
                const arrow = isSorted ? (state.sortDir === 'asc' ? ' ↑' : ' ↓') : '';
                return `<th data-adhoc-sort="${esc(c.key)}" class="${isSorted ? 'th-sorted' : ''}">${esc(c.label)}${
                    arrow ? `<span class="sort-icon">${arrow}</span>` : ''
                }</th>`;
            })
            .join('') +
        '</tr>';

    const start = state.page * state.pageSize;

    if (state.loading) {
        tbody.innerHTML = `<tr><td class="empty" colspan="${cols.length + 1}">Memuat data Pengawas Adhoc…</td></tr>`;
    } else if (!state.items.length) {
        tbody.innerHTML = `<tr><td class="empty" colspan="${cols.length + 1}">Tidak ada data Pengawas Adhoc yang cocok dengan filter saat ini.</td></tr>`;
    } else {
        tbody.innerHTML = state.items
            .map((row, idx) => {
                const evMeta = ADHOC_EVENTS[row.election_type] || { shortLabel: row.election_type, badgeClass: '' };
                const cells = cols.map((c) => {
                    if (c.key === 'sheet_group') {
                        return `<td><div class="adhoc-cell-group">
                            <span class="adhoc-badge ${esc(evMeta.badgeClass)}">${esc(evMeta.shortLabel)}</span>
                            <span class="adhoc-sheet-tag">${esc(sheetLabel(row.sheet_group))}</span>
                        </div></td>`;
                    }
                    if (c.key === 'gender') {
                        const g = genderLabel(row.gender);
                        if (!g) return '<td><span class="na-cell">—</span></td>';
                        const cls = row.gender === 'L' ? 'badge-gender--male' : 'badge-gender--female';
                        return `<td><span class="badge-gender ${cls}">${esc(g)}</span></td>`;
                    }
                    if (c.key === 'tps_number') {
                        return row.tps_number
                            ? `<td style="text-align:center; font-variant-numeric:tabular-nums;">${esc(row.tps_number)}</td>`
                            : '<td style="text-align:center;"><span class="na-cell">—</span></td>';
                    }
                    if (c.key === 'name') {
                        return `<td><strong>${esc(row.name || '—')}</strong></td>`;
                    }
                    const val = row[c.key];
                    return `<td>${val ? esc(val) : '<span class="na-cell">—</span>'}</td>`;
                });

                return `<tr data-adhoc-id="${esc(row.id)}" tabindex="0">
                    <td style="text-align:center; color:#64748b;">${fmtNum(start + idx + 1)}</td>
                    ${cells.join('')}
                </tr>`;
            })
            .join('');
    }

    const total = state.total;
    const from = total > 0 ? start + 1 : 0;
    const to = Math.min(start + state.items.length, total);

    const countEl = $('#adhocTableCount');
    if (countEl) countEl.textContent = `(${fmtNum(total)} orang)`;

    const pagerInfo = $('#adhocPagerInfo');
    if (pagerInfo) {
        pagerInfo.textContent = `Menampilkan ${fmtNum(from)}–${fmtNum(to)} dari ${fmtNum(total)} pengawas`;
    }

    const prevBtn = $('#adhocPrevPage');
    if (prevBtn) prevBtn.disabled = state.page <= 0 || state.loading;
    const nextBtn = $('#adhocNextPage');
    if (nextBtn) nextBtn.disabled = to >= total || state.loading;
}

/* ---------- Drawer Detail Publik (Zero PII) ---------- */

function openAdhocPublicDrawer(rec) {
    const drawer = $('#drawer');
    if (!drawer || !rec) return;

    const titleEl = $('#drawerTitle');
    if (titleEl) titleEl.textContent = rec.name || '(Tanpa nama)';

    const evMeta = ADHOC_EVENTS[rec.election_type] || { label: rec.election_type, badgeClass: '' };
    const infoRows = [
        ['Nama Lengkap', rec.name],
        ['Event / Sumber Data', eventLabel(rec.election_type)],
        ['Kelompok Sheet', sheetLabel(rec.sheet_group)],
        ['Provinsi', rec.province || 'Sulawesi Selatan'],
        ['Kabupaten / Kota', rec.district],
        ['Kecamatan', rec.subdistrict],
        ['Desa / Kelurahan', rec.village],
        ['No. TPS', rec.tps_number],
        ['Jenis Kelamin', genderLabel(rec.gender)],
        ['Agama', rec.religion],
        ['Pengalaman Kepemiluan', rec.election_experience],
        ['Pengalaman Organisasi', rec.org_experience],
    ]
        .filter(([, v]) => v !== '' && v !== null && v !== undefined)
        .map(
            ([label, value]) => `
                <div class="public-dl__row">
                    <dt>${esc(label)}</dt>
                    <dd>${esc(value)}</dd>
                </div>`
        )
        .join('');

    const bodyEl = $('#drawerBody');
    if (bodyEl) {
        bodyEl.innerHTML = `
            <div class="public-drawer-profile" style="text-align:left; padding-bottom:14px;">
                <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
                    <span class="adhoc-badge ${esc(evMeta.badgeClass)}">${esc(eventLabel(rec.election_type))}</span>
                    <span class="adhoc-sheet-tag">Sheet: ${esc(sheetLabel(rec.sheet_group))}</span>
                </div>
                <h3 class="public-drawer-name" style="margin:0;">${esc(rec.name || '(Tanpa nama)')}</h3>
                <p class="muted" style="margin:6px 0 0; font-size:13px;">${esc(
                    [rec.district, rec.subdistrict, rec.village].filter(Boolean).join(' · ')
                )}</p>
            </div>

            <div class="drawer-section">
                <div class="drawer-section__header">
                    <h3 class="drawer-section__title">Informasi Publik Pengawas Adhoc</h3>
                </div>
                <dl class="public-dl">${infoRows}</dl>
            </div>

            <p class="adhoc-privacy-note">
                Demi perlindungan data pribadi, informasi kontak dan identitas pribadi (NIK, tempat/tanggal lahir, nomor HP, email, dan alamat rumah) tidak ditampilkan pada portal publik.
            </p>
        `;
    }

    drawer.hidden = false;
    document.body.style.overflow = 'hidden';

    const closeBtn = drawer.querySelector('[data-close]');
    if (closeBtn) closeBtn.focus();
}

/* ---------- Load Data ---------- */

async function loadPageOnly() {
    const seq = ++state.reqSeq;
    state.loading = true;
    renderAdhocTable();

    try {
        const res = await fetchAdhocPage({
            electionType: state.electionType,
            sheetGroup: state.sheetGroup,
            district: state.district,
            subdistrict: state.subdistrict,
            q: state.q,
            page: state.page,
            pageSize: state.pageSize,
            sortKey: state.sortKey,
            sortDir: state.sortDir,
        });
        if (seq !== state.reqSeq) return;
        state.items = res.items;
        state.total = res.total;
    } catch (err) {
        if (seq !== state.reqSeq) return;
        console.error('[adhoc-public] loadPageOnly error:', err);
        toast('Gagal memuat daftar Pengawas Adhoc.', 'warn');
        state.items = [];
        state.total = 0;
    } finally {
        if (seq === state.reqSeq) {
            state.loading = false;
            renderAdhocTable();
        }
    }
}

export async function loadAdhocPublic({ force = false } = {}) {
    const seq = ++state.reqSeq;
    state.loading = true;
    renderAdhocTable();

    try {
        const [summary, pageRes] = await Promise.all([
            fetchAdhocSummary({
                electionType: state.electionType,
                sheetGroup: state.sheetGroup,
                district: state.district,
            }),
            fetchAdhocPage({
                electionType: state.electionType,
                sheetGroup: state.sheetGroup,
                district: state.district,
                subdistrict: state.subdistrict,
                q: state.q,
                page: state.page,
                pageSize: state.pageSize,
                sortKey: state.sortKey,
                sortDir: state.sortDir,
            }),
        ]);

        if (seq !== state.reqSeq) return;

        state.summary = summary;
        state.items = pageRes.items;
        state.total = pageRes.total;

        renderGroupCards(summary);
        renderWilayahFilters(summary);
        await renderAdhocCharts(summary);

        if (force) {
            toast('Data Pengawas Adhoc berhasil diperbarui!', 'success');
        }
    } catch (err) {
        if (seq !== state.reqSeq) return;
        console.error('[adhoc-public] loadAdhocPublic error:', err);
        toast('Gagal memuat data Pengawas Adhoc publik.', 'warn');
        state.items = [];
        state.total = 0;
    } finally {
        if (seq === state.reqSeq) {
            state.loading = false;
            renderAdhocTable();
        }
    }
}

/* ---------- Event Binding ---------- */

export function initAdhocPublic() {
    if (state.bound) return;
    state.bound = true;

    refreshAdhocPublicBadge();

    $('#btnAdhocAll')?.addEventListener('click', () => {
        state.electionType = '';
        state.sheetGroup = '';
        state.page = 0;
        loadAdhocPublic();
    });

    $('#view-adhoc')?.addEventListener('click', (e) => {
        const selectBtn = e.target.closest('[data-adhoc-select]');
        if (selectBtn) {
            const [evType = '', shGroup = ''] = (selectBtn.dataset.adhocSelect || '|').split('|');
            state.electionType = evType;
            state.sheetGroup = shGroup;
            state.page = 0;
            loadAdhocPublic();
            return;
        }

        const sortTh = e.target.closest('th[data-adhoc-sort]');
        if (sortTh) {
            const key = sortTh.dataset.adhocSort;
            if (state.sortKey === key) {
                state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
            } else {
                state.sortKey = key;
                state.sortDir = 'asc';
            }
            state.page = 0;
            loadPageOnly();
            return;
        }

        const tr = e.target.closest('tr[data-adhoc-id]');
        if (tr) {
            const rec = state.items.find((r) => String(r.id) === String(tr.dataset.adhocId));
            if (rec) openAdhocPublicDrawer(rec);
        }
    });

    $('#adhocGrid')?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const tr = e.target.closest('tr[data-adhoc-id]');
        if (!tr) return;
        e.preventDefault();
        const rec = state.items.find((r) => String(r.id) === String(tr.dataset.adhocId));
        if (rec) openAdhocPublicDrawer(rec);
    });

    $('#adhocSearch')?.addEventListener(
        'input',
        debounce((e) => {
            state.q = e.target.value;
            state.page = 0;
            loadPageOnly();
        }, 280)
    );

    $('#adhocDistrict')?.addEventListener('change', (e) => {
        state.district = e.target.value;
        state.subdistrict = '';
        state.page = 0;
        loadAdhocPublic();
    });

    $('#adhocSubdistrict')?.addEventListener('change', (e) => {
        state.subdistrict = e.target.value;
        state.page = 0;
        loadPageOnly();
    });

    $('#btnAdhocReset')?.addEventListener('click', () => {
        state.electionType = '';
        state.sheetGroup = '';
        state.district = '';
        state.subdistrict = '';
        state.q = '';
        state.page = 0;
        const searchEl = $('#adhocSearch');
        if (searchEl) searchEl.value = '';
        loadAdhocPublic();
    });

    $('#adhocPageSize')?.addEventListener('change', (e) => {
        state.pageSize = Number(e.target.value) || 50;
        state.page = 0;
        loadPageOnly();
    });

    $('#adhocPrevPage')?.addEventListener('click', () => {
        if (state.page > 0) {
            state.page -= 1;
            loadPageOnly();
        }
    });

    $('#adhocNextPage')?.addEventListener('click', () => {
        if ((state.page + 1) * state.pageSize < state.total) {
            state.page += 1;
            loadPageOnly();
        }
    });
}
