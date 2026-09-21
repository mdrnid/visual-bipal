/**
 * Lapisan antarmuka pengguna (UI) BIPAL Publik (Read-Only)
 * Mengelola rendering kartu Kab/Kota (Level 1), daftar personel (Level 2),
 * filter bar, KPI, drawer 4 field, dan banner status.
 */
import { esc, initials } from './text-utils.js';
import { fetchAwards } from './supabase-public.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/**
 * Menampilkan pesan toast ringan
 */
export function toast(message, tone = 'info') {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast toast--' + tone;
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(() => {
        el.hidden = true;
    }, 4000);
}

/**
 * Menampilkan status banner (loading, error, empty)
 */
export function showState(kind, title, detail = '') {
    const box = $('#stateBox');
    if (!box) return;
    if (kind === 'hidden') {
        box.hidden = true;
        return;
    }
    box.hidden = false;
    box.className = 'state state--' + kind;
    const iconSvg = kind === 'error'
        ? '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
        : '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>';
    box.innerHTML =
        kind === 'loading'
            ? '<div class="spinner"></div><p>' + esc(title) + '</p>'
            : '<div class="state__icon">' + iconSvg + '</div>' +
              '<h2>' + esc(title) + '</h2>' +
              (detail ? '<p>' + esc(detail) + '</p>' : '');
}

/**
 * Render kartu avatar (foto atau inisial)
 */
export function avatarHtml(person, { size = 'md', className = '' } = {}) {
    const initialsText = esc(initials(person?.nama || ''));
    const classes = ['avatar', `avatar--${size}`, className].filter(Boolean).join(' ');
    
    if (person?.fotoUrl) {
        return `
            <div class="${classes} has-photo" role="img" aria-label="Foto ${esc(person.nama)}">
                <span class="avatar__initials" aria-hidden="true">${initialsText}</span>
                <img class="avatar__img" src="${esc(person.fotoUrl)}" alt="" loading="lazy" decoding="async">
            </div>
        `;
    }
    return `
        <div class="${classes}" role="img" aria-label="Foto ${esc(person?.nama || 'personel')}">
            <span class="avatar__initials" aria-hidden="true">${initialsText}</span>
        </div>
    `;
}

/**
 * Hydrate avatar agar jika gambar gagal termuat, fallback ke inisial dengan mulus (aman CSP).
 */
export function hydrateAvatars(root = document) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const images = root.querySelectorAll('.avatar__img');
    images.forEach((img) => {
        img.addEventListener('error', () => {
            const parent = img.closest('.avatar');
            if (parent) {
                parent.classList.remove('has-photo');
            }
            img.remove();
        });
    });
}

/**
 * Render kartu KPI
 */
export function renderKpis(selector, items) {
    const el = $(selector);
    if (!el) return;
    el.innerHTML = items
        .map(
            (k) =>
                '<article class="kpi">' +
                '<p class="kpi__label">' + esc(k.label) + '</p>' +
                '<p class="kpi__value">' + esc(k.value) + '</p>' +
                '<p class="kpi__hint">' + esc(k.hint) + '</p>' +
                '</article>'
        )
        .join('');
}

/**
 * Mengisi pilihan dropdown filter
 */
export function fillFacet(selectEl, values, current, allLabel) {
    if (!selectEl) return;
    selectEl.innerHTML =
        '<option value="">' +
        esc(allLabel) +
        '</option>' +
        values
            .map(
                (v) =>
                    '<option value="' + esc(v) + '"' + (v === current ? ' selected' : '') + '>' + esc(v) + '</option>'
            )
            .join('');
}

/**
 * LEVEL 1: Render grid kartu Kabupaten / Kota (Persis gaya dir-location-card project utama)
 */
export function renderDistrictGrid(containerEl, districtCounts, onSelectDistrict) {
    if (!containerEl) return;
    if (!districtCounts || districtCounts.length === 0) {
        containerEl.className = 'dir-grid dir-location-grid';
        containerEl.innerHTML = '<div class="dir-empty">Tidak ada Kabupaten/Kota pada data yang sedang dipilih.</div>';
        return;
    }

    containerEl.className = 'dir-grid dir-location-grid';
    containerEl.innerHTML = districtCounts
        .map(({ district, count }) => {
            return `
                <a class="dir-location-card" role="button" tabindex="0" data-district="${esc(district)}" aria-label="Buka direktori ${esc(district)}">
                    <div class="dir-location-kicker">Kabupaten / Kota</div>
                    <h3 class="dir-location-name">${esc(district)}</h3>
                    <div class="dir-location-meta">Provinsi Sulawesi Selatan</div>
                    <div class="dir-location-count">${count} Personel</div>
                    <span class="dir-location-arrow" aria-hidden="true">→</span>
                </a>
            `;
        })
        .join('');

    // Pasang keyboard & click accessibility
    const cards = containerEl.querySelectorAll('.dir-location-card');
    cards.forEach((card) => {
        const district = card.getAttribute('data-district');
        const trigger = (e) => {
            e.preventDefault();
            if (typeof onSelectDistrict === 'function') onSelectDistrict(district);
        };

        card.addEventListener('click', trigger);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                trigger(e);
            }
        });
    });
}

/**
 * LEVEL 2: Render grid daftar personel (Persis gaya dir-person-card project utama, zero PII)
 */
export function renderPersonnelGrid(containerEl, records, onSelectPerson) {
    if (!containerEl) return;
    if (!records || records.length === 0) {
        containerEl.className = 'dir-grid dir-person-grid';
        containerEl.innerHTML = '<div class="dir-empty">Tidak ada personel pada Kabupaten/Kota ini.</div>';
        return;
    }

    containerEl.className = 'dir-grid dir-person-grid';
    containerEl.innerHTML = records
        .map((r) => {
            return `
                <article class="dir-person-card" data-id="${esc(r.id)}" role="button" tabindex="0" aria-label="Buka detail ${esc(r.nama)}">
                    <div class="dir-person-top">
                        ${avatarHtml(r, { size: 'lg' })}
                        <div class="dir-person-main">
                            <h3 class="dir-person-name">${esc(r.nama)}</h3>
                            <p class="dir-person-role">${esc(r.jabatan)}</p>
                        </div>
                    </div>
                    <div class="dir-person-tags">
                        <span class="dir-person-tag">${esc(r.kabkota)}</span>
                    </div>
                    <div class="dir-person-hint">Lihat detail personel →</div>
                </article>
            `;
        })
        .join('');

    hydrateAvatars(containerEl);

    if (typeof onSelectPerson === 'function') {
        const personCards = containerEl.querySelectorAll('.dir-person-card');
        personCards.forEach((card) => {
            const id = card.getAttribute('data-id');
            const person = records.find((p) => String(p.id) === String(id));
            if (!person) return;

            const trigger = (e) => {
                e.preventDefault();
                onSelectPerson(person);
            };
            card.addEventListener('click', trigger);
            card.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    trigger(e);
                }
            });
        });
    }
}

/**
 * Drawer Detail Personel Lengkap
 */
let lastFocusedTrigger = null;

/**
 * Format tanggal ISO ke format Indonesia
 */
function formatTanggal(dateStr) {
    if (!dateStr) return '';
    try {
        const d = new Date(dateStr);
        return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch {
        return dateStr;
    }
}

/**
 * Render sosial media links
 */
function renderSocialLinks(person) {
    const links = [];
    if (person.instagram) {
        const handle = person.instagram.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/$/, '');
        links.push(`
            <a class="social-chip social-chip--ig" href="https://instagram.com/${esc(handle)}" target="_blank" rel="noopener" title="Instagram">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>
                <span>@${esc(handle)}</span>
            </a>
        `);
    }
    if (person.facebook) {
        const fbUrl = person.facebook.startsWith('http') ? person.facebook : `https://facebook.com/${person.facebook}`;
        const fbName = person.facebook.replace(/^https?:\/\/(www\.)?facebook\.com\//, '').replace(/\/$/, '');
        links.push(`
            <a class="social-chip social-chip--fb" href="${esc(fbUrl)}" target="_blank" rel="noopener" title="Facebook">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>
                <span>${esc(fbName || person.facebook)}</span>
            </a>
        `);
    }
    if (person.website) {
        const siteUrl = person.website.startsWith('http') ? person.website : `https://${person.website}`;
        const siteName = person.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
        links.push(`
            <a class="social-chip social-chip--web" href="${esc(siteUrl)}" target="_blank" rel="noopener" title="Website">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
                <span>${esc(siteName)}</span>
            </a>
        `);
    }
    if (person.emailKantor) {
        links.push(`
            <a class="social-chip social-chip--email" href="mailto:${esc(person.emailKantor)}" title="Email Kantor">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                <span>${esc(person.emailKantor)}</span>
            </a>
        `);
    }
    return links.join('');
}

function renderAwardsHtml(awards) {
    if (!awards || awards.length === 0) {
        return `
            <div class="drawer-section">
                <div class="drawer-section__header">
                    <h3 class="drawer-section__title">Penghargaan</h3>
                </div>
                <p class="awards__empty">Belum ada data penghargaan tercatat.</p>
            </div>
        `;
    }
    const items = awards.map(a => {
        const meta = [];
        if (a.category) meta.push(`<span class="award-tag">${esc(a.category)}</span>`);
        if (a.issuer) meta.push(`<span class="award-tag award-tag--issuer">${esc(a.issuer)}</span>`);
        if (a.awardedOn) meta.push(`<span class="award-tag award-tag--date">${esc(formatTanggal(a.awardedOn))}</span>`);
        return `
            <li class="award-item">
                <div class="award-item__title">${esc(a.title)}</div>
                <div class="award-item__footer">
                    ${meta.length ? '<div class="award-item__meta">' + meta.join('') + '</div>' : ''}
                    ${a.fileUrl ? `
                        <a class="award__link" href="${esc(a.fileUrl)}" target="_blank" rel="noopener" title="Lihat Berkas Dokumen">
                            <span class="award__badge award__badge--pdf">PDF</span>
                            <span>Lihat Berkas ↗</span>
                        </a>
                    ` : ''}
                </div>
            </li>
        `;
    }).join('');

    return `
        <div class="drawer-section">
            <div class="drawer-section__header">
                <h3 class="drawer-section__title">Penghargaan</h3>
                <span class="drawer-section__count">${awards.length}</span>
            </div>
            <ul class="awards-list">${items}</ul>
        </div>
    `;
}

export function openPublicDrawer(person) {
    const drawer = $('#drawer');
    if (!drawer || !person) return;

    lastFocusedTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const titleEl = $('#drawerTitle');
    if (titleEl) titleEl.textContent = person.nama || '(Tanpa nama)';

    const bodyEl = $('#drawerBody');
    if (bodyEl) {
        // Determine social media links
        const socialHtml = renderSocialLinks(person);
        const hasSocial = socialHtml.length > 0;

        // Build info rows - only show non-empty fields
        const infoRows = [];
        infoRows.push({ label: 'Nama Lengkap', value: person.nama });
        infoRows.push({ label: 'Jabatan', value: person.jabatan });
        infoRows.push({ label: 'Kabupaten / Kota', value: person.kabkota });

        if (person.pendidikan) {
            infoRows.push({ label: 'Jenjang Pendidikan', value: person.pendidikan });
        }
        if (person.divisi) {
            infoRows.push({ label: 'Divisi', value: person.divisi });
        }
        if (person.wakordiv && person.wakordiv !== person.divisi) {
            infoRows.push({ label: 'Koordinator Divisi', value: person.wakordiv });
        }
        if (person.alamatKantor) {
            infoRows.push({ label: 'Alamat Kantor', value: person.alamatKantor });
        }
        if (person.masaJabatan) {
            infoRows.push({ label: 'Akhir Masa Jabatan', value: formatTanggal(person.masaJabatan) });
        }

        const dlRows = infoRows.map(r => `
            <div class="public-dl__row">
                <dt>${esc(r.label)}</dt>
                <dd>${esc(r.value)}</dd>
            </div>
        `).join('');

        bodyEl.innerHTML = `
            <div class="public-drawer-profile">
                <div style="display: flex; justify-content: center; margin-bottom: 16px;">
                    ${avatarHtml(person, { size: 'xl' })}
                </div>
                <h3 class="public-drawer-name">${esc(person.nama)}</h3>
                <div class="public-drawer-badges">
                    <span class="public-drawer-badge">${esc(person.jabatan)}</span>
                    ${person.pendidikan ? '<span class="public-drawer-edu">' + esc(person.pendidikan) + '</span>' : ''}
                </div>
            </div>

            <div class="drawer-section">
                <div class="drawer-section__header">
                    <h3 class="drawer-section__title">Informasi Personel</h3>
                </div>
                <dl class="public-dl">${dlRows}</dl>
            </div>

            ${hasSocial ? `
                <div class="drawer-section">
                    <div class="drawer-section__header">
                        <h3 class="drawer-section__title">Kontak & Media Sosial</h3>
                    </div>
                    <div class="social-links">${socialHtml}</div>
                </div>
            ` : ''}

            <div id="drawerAwardsSection">
                <div class="drawer-section">
                    <div class="drawer-section__header">
                        <h3 class="drawer-section__title">Penghargaan</h3>
                    </div>
                    <div class="awards-loading">
                        <div class="spinner spinner--sm"></div>
                        <span>Memuat data penghargaan…</span>
                    </div>
                </div>
            </div>
        `;
        hydrateAvatars(bodyEl);

        // Fetch awards asynchronously
        fetchAwards(person.id).then(awards => {
            const awardsEl = bodyEl.querySelector('#drawerAwardsSection');
            if (awardsEl) {
                awardsEl.innerHTML = renderAwardsHtml(awards);
            }
        });
    }

    drawer.hidden = false;
    document.body.style.overflow = 'hidden';

    const closeBtn = drawer.querySelector('[data-close]');
    if (closeBtn) closeBtn.focus();
}

export function closeDrawer() {
    const drawer = $('#drawer');
    if (!drawer || drawer.hidden) return;
    drawer.hidden = true;
    document.body.style.overflow = '';
    if (lastFocusedTrigger && typeof lastFocusedTrigger.focus === 'function') {
        lastFocusedTrigger.focus();
    }
}
