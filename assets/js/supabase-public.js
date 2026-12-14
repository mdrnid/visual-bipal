/**
 * Lapisan Data Publik Supabase (Read-Only)
 * Menggunakan SUPABASE_ANON_KEY dengan schema 'api' (view personnel_public).
 * Zero PII, zero secret.
 */
import { SUPABASE_URL, SUPABASE_ANON_KEY, APP_CONFIG } from './config.js?v=8';

const CACHE_KEY = (APP_CONFIG.cacheKey || 'bipal_publik_cache') + '_v6';
const CACHE_TTL_MS = (APP_CONFIG.cacheTtlMinutes ?? 1) * 60 * 1000;

/**
 * Menghasilkan URL publik foto dari bucket storage public-photos
 * @param {string|null} photoPath 
 * @returns {string|null}
 */
export function photoUrl(photoPath) {
    if (!photoPath) return null;
    const clean = String(photoPath).trim().replace(/^\/+/, '');
    if (!clean) return null;
    return `${SUPABASE_URL}/storage/v1/object/public/public-photos/${clean}`;
}

/**
 * Normalisasi klaster divisi teknis pengawasan Bawaslu.
 */
export function classifyDivision(raw) {
    const s = String(raw || '').toLowerCase();
    if (!s || s === '2') return 'Lainnya / Umum';
    if (s.includes('sdm') || s.includes('diklat') || s.includes('organisasi')) return 'SDMO, Diklat & Datin';
    if (s.includes('cegah') || s.includes('parmas') || s.includes('humas') || s.includes('hpph') || s.includes('hp2h') || s.includes('hubal')) return 'Pencegahan, Parmas & Humas';
    if (s.includes('langgar') || s.includes('ppps') || s.includes('penanganan')) return 'Penanganan Pelanggaran & Sengketa';
    if (s.includes('hukum') || s.includes('sengketa')) return 'Hukum & Penyelesaian Sengketa';
    if (s.includes('ketua')) return 'Pimpinan / Koordinator Wilayah';
    return 'Lainnya / Umum';
}

/**
 * Normalisasi baris Supabase menjadi objek minimal aman publik.
 */
function normalizeRecord(row) {
    const kabkota = row.district ? String(row.district).trim() : 'Provinsi Sulawesi Selatan';
    let jabatan = row.position ? String(row.position).trim() : '';
    if (!jabatan) {
        jabatan = kabkota.toLowerCase().includes('provinsi') ? 'Anggota' : 'Jabatan belum tercatat';
    }
    const rawGender = String(row.gender || '').trim().toUpperCase();
    const gender = rawGender === 'L' ? 'Laki-laki' : rawGender === 'P' ? 'Perempuan' : '';
    const rawDivision = row.division || row.wakordiv || '';
    const divisiKlaster = classifyDivision(rawDivision);

    return {
        id: row.id,
        nama: row.name ? String(row.name).trim() : '(Tanpa nama)',
        jabatan,
        kabkota,
        gender,
        divisi: rawDivision,
        divisiKlaster,
        fotoUrl: photoUrl(row.photo_path),
        pendidikan: row.education ? String(row.education).trim() : '',
        alamatKantor: row.office_address ? String(row.office_address).trim() : '',
        emailKantor: row.office_email ? String(row.office_email).trim() : '',
        website: row.website ? String(row.website).trim() : '',
        facebook: row.facebook ? String(row.facebook).trim() : '',
        instagram: row.instagram ? String(row.instagram).trim() : '',
        wakordiv: row.wakordiv ? String(row.wakordiv).trim() : '',
        masaJabatan: row.term_end ? String(row.term_end).trim() : '',
    };
}

/**
 * Membaca data personel dari cache sessionStorage jika masih valid.
 */
function getFromCache() {
    try {
        const raw = sessionStorage.getItem(CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.timestamp || !Array.isArray(parsed.records)) return null;
        if (Date.now() - parsed.timestamp > CACHE_TTL_MS) {
            sessionStorage.removeItem(CACHE_KEY);
            return null;
        }
        return parsed.records;
    } catch {
        return null;
    }
}

/**
 * Menyimpan data ke sessionStorage.
 */
function saveToCache(records) {
    try {
        sessionStorage.setItem(CACHE_KEY, JSON.stringify({
            timestamp: Date.now(),
            records,
        }));
    } catch (e) {
        console.warn('[bipal-publik] Gagal menyimpan ke sessionStorage:', e);
    }
}

/**
 * Menghapus cache sessionStorage.
 */
export function clearCache() {
    try {
        sessionStorage.removeItem(CACHE_KEY);
    } catch {
        // Abaikan kegagalan storage
    }
}

/**
 * Mengambil data personel publik langsung dari Supabase REST API.
 * Mendukung paginasi Range header otomatis jika baris > 1000.
 * @param {{ force?: boolean }} options 
 * @returns {Promise<Array<{ id: string, nama: string, jabatan: string, kabkota: string, fotoUrl: string|null }>>}
 */
export async function fetchPersonnel({ force = false } = {}) {
    if (!force) {
        const cached = getFromCache();
        if (cached && cached.length > 0) {
            return cached;
        }
    }

    const pageSize = 1000;
    let offset = 0;
    let allRows = [];
    let hasMore = true;

    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Accept-Profile': 'api',
        'Accept': 'application/json',
    };

    while (hasMore) {
        const url = `${SUPABASE_URL}/rest/v1/personnel_public?select=id,name,position,district,photo_path,gender,division,wakordiv,education,office_address,office_email,website,facebook,instagram,term_end&order=district.asc,name.asc`;
        const response = await fetch(url, {
            method: 'GET',
            cache: 'no-store',
            headers: {
                ...headers,
                'Range': `${offset}-${offset + pageSize - 1}`,
                'Range-Unit': 'items',
            },
        });

        if (!response.ok) {
            const errorText = await response.text().catch(() => '');
            throw new Error(`Gagal memuat data dari Supabase (${response.status}): ${errorText || response.statusText}`);
        }

        const rows = await response.json();
        if (!Array.isArray(rows) || rows.length === 0) {
            hasMore = false;
            break;
        }

        allRows.push(...rows);

        if (rows.length < pageSize) {
            hasMore = false;
        } else {
            offset += pageSize;
        }
    }

    const normalized = allRows.map(normalizeRecord);
    saveToCache(normalized);
    return normalized;
}

/**
 * URL publik berkas bukti penghargaan dari bucket award-proofs
 */
export function proofUrl(path) {
    if (!path) return null;
    const s = String(path).trim();
    if (!s) return null;
    if (s.startsWith('http://') || s.startsWith('https://')) return s;
    const clean = s.replace(/^\/+/, '').replace(/^award-proofs\//, '');
    return `${SUPABASE_URL}/storage/v1/object/public/award-proofs/${clean}`;
}

/**
 * Mengambil data penghargaan publik per personel dari Supabase REST API.
 * @param {string} personnelId - UUID personel
 * @returns {Promise<Array<{ id: string, title: string, category: string, issuer: string, awardedOn: string, fileUrl: string|null }>>}
 */
export async function fetchAwards(personnelId) {
    if (!personnelId) return [];

    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Accept-Profile': 'api',
        'Accept': 'application/json',
    };

    try {
        const cols = 'id,title,category,issuer,awarded_on,proof_object_path,proof_local_path';
        const awardsUrl = `${SUPABASE_URL}/rest/v1/awards?select=${cols}&personnel_id=eq.${encodeURIComponent(personnelId)}&order=awarded_on.desc.nullslast`;
        let response = await fetch(awardsUrl, { method: 'GET', headers });

        // Fallback jika tabel awards belum diizinkan
        if (!response.ok) {
            const fallbackUrl = `${SUPABASE_URL}/rest/v1/awards_public?select=${cols}&personnel_id=eq.${encodeURIComponent(personnelId)}&order=awarded_on.desc.nullslast`;
            response = await fetch(fallbackUrl, { method: 'GET', headers });
        }

        if (!response.ok) return [];

        const rows = await response.json();
        if (!Array.isArray(rows)) return [];

        return rows.map(r => ({
            id: r.id,
            title: r.title || '',
            category: r.category || '',
            issuer: r.issuer || '',
            awardedOn: r.awarded_on || '',
            fileUrl: proofUrl(r.proof_object_path || r.proof_local_path),
        }));
    } catch {
        return [];
    }
}

/* ==================== PENGAWAS ADHOC 2024 (PUBLIK, ZERO PII) ==================== */

const VALID_ADHOC_SORTS = new Set([
    'district',
    'subdistrict',
    'village',
    'tps_number',
    'name',
    'gender',
    'sheet_group',
]);

function sanitizeAdhocQuery(raw) {
    return String(raw || '')
        .replace(/[,()*\\]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
}

/**
 * Mengambil ringkasan statistik Pengawas Adhoc 2024 via RPC publik api.get_adhoc_summary.
 * Beban sangat ringan (< 5 KB), zero PII.
 */
export async function fetchAdhocSummary({ electionType = '', sheetGroup = '', district = '' } = {}) {
    const url = `${SUPABASE_URL}/rest/v1/rpc/get_adhoc_summary`;
    const response = await fetch(url, {
        method: 'POST',
        cache: 'no-store',
        headers: {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
            'Accept-Profile': 'api',
            'Content-Profile': 'api',
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify({
            p_election_type: electionType || null,
            p_sheet_group: sheetGroup || null,
            p_district: district || null,
        }),
    });

    if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Gagal memuat ringkasan Adhoc (${response.status}): ${errorText || response.statusText}`);
    }

    return await response.json();
}

/**
 * Mengambil halaman data Pengawas Adhoc publik (view api.adhoc_public — ZERO PII)
 * dengan server-side pagination (Range header) dan exact count.
 */
export async function fetchAdhocPage({
    electionType = '',
    sheetGroup = '',
    district = '',
    subdistrict = '',
    q = '',
    page = 0,
    pageSize = 50,
    sortKey = 'district',
    sortDir = 'asc',
} = {}) {
    const safePage = Math.max(0, Number(page) || 0);
    const safeSize = Math.min(100, Math.max(10, Number(pageSize) || 50));
    const safeSort = VALID_ADHOC_SORTS.has(sortKey) ? sortKey : 'district';
    const safeDir = String(sortDir || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';

    const params = [];
    params.push(
        'select=id,election_type,sheet_group,province,district,subdistrict,village,tps_number,name,gender,religion,election_experience,org_experience'
    );

    if (electionType) params.push(`election_type=eq.${encodeURIComponent(electionType)}`);
    if (sheetGroup) params.push(`sheet_group=eq.${encodeURIComponent(sheetGroup)}`);
    if (district) params.push(`district=eq.${encodeURIComponent(district)}`);
    if (subdistrict) params.push(`subdistrict=eq.${encodeURIComponent(subdistrict)}`);

    const cleanQ = sanitizeAdhocQuery(q);
    if (cleanQ) {
        const pat = `*${encodeURIComponent(cleanQ)}*`;
        params.push(
            `or=(name.ilike.${pat},district.ilike.${pat},subdistrict.ilike.${pat},village.ilike.${pat},tps_number.ilike.${pat})`
        );
    }

    params.push(`order=${safeSort}.${safeDir}.nullslast,name.asc`);

    const from = safePage * safeSize;
    const to = from + safeSize - 1;
    const url = `${SUPABASE_URL}/rest/v1/adhoc_public?${params.join('&')}`;

    const response = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        headers: {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
            'Accept-Profile': 'api',
            'Accept': 'application/json',
            'Prefer': 'count=exact',
            'Range': `${from}-${to}`,
            'Range-Unit': 'items',
        },
    });

    if (response.status === 416) {
        return { items: [], total: 0, page: safePage, pageSize: safeSize };
    }

    if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Gagal memuat data Adhoc publik (${response.status}): ${errorText || response.statusText}`);
    }

    const rows = await response.json();
    const contentRange = response.headers.get('Content-Range') || '';
    const match = contentRange.match(/\/(\d+)$/);
    const total = match ? Number(match[1]) : Array.isArray(rows) ? rows.length : 0;

    return {
        items: Array.isArray(rows) ? rows : [],
        total,
        page: safePage,
        pageSize: safeSize,
    };
}
