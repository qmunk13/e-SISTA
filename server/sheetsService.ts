import {
  ALL_CLASS_NUMBERS,
  getJenjangFromKelas,
  normalizeKelasAngka,
  type AssessorRecord,
  type BillingRecord,
  type CashLedgerRecord,
  type CbtExam,
  type CbtQuestion,
  type CbtQuestionType,
  type ExpenseRecord,
  type FeeItemRecord,
  type HistoricalSheetAssessment,
  type PaymentRecord,
  type SavingsTxRecord,
  type SheetCandidateRecord,
  type StudentRecord,
} from '../src/shared/types.ts';

export interface SheetAdminCredential {
  userId: string;
  username: string;
  email: string;
  nama: string;
  roleId: string;
  password: string;
}

export interface SheetStudentCredential {
  userId: string;
  username: string;
  nama: string;
  password: string;
  kelas?: string;
}

export interface SheetSyncResult {
  spreadsheetId: string;
  tabCount: number;
  tabs: Array<{ name: string; gid: string }>;
  students: StudentRecord[];
  totalStudentRows: number;
  assessors: AssessorRecord[];
  historicalAssessments: HistoricalSheetAssessment[];
  candidates: SheetCandidateRecord[];
  adminCredentials: SheetAdminCredential[];
  studentCredentials: SheetStudentCredential[];
  feeItems: FeeItemRecord[];
  billings: BillingRecord[];
  payments: PaymentRecord[];
  savings: SavingsTxRecord[];
  cashLedger: CashLedgerRecord[];
  expenses: ExpenseRecord[];
  cbtSubjects: string[];
  cbtExams: CbtExam[];
  cbtQuestions: CbtQuestion[];
  syncedAt: string;
}

const VALID_CLASS_SET = new Set<string>(ALL_CLASS_NUMBERS);

export function validateSpreadsheetId(id: string): string {
  const trimmed = id.trim();
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(trimmed)) {
    throw new Error('ID Spreadsheet tidak valid. Pastikan hanya berisi huruf, angka, garis bawah, atau tanda hubung.');
  }
  return trimmed;
}

export function parseIdrNumber(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  let s = String(raw ?? '').trim();
  if (!s || s === '-' || s === '—') return 0;
  s = s.replace(/^rp\.?\s*/i, '').replace(/\s+/g, '');
  // Indonesian thousands separator: 180.000 or 1.250.000
  if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    return Number.parseFloat(s.replace(/\./g, '')) || 0;
  }
  // Indonesian decimal with dots thousands: 1.250.000,50
  if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) {
    return Number.parseFloat(s.replace(/\./g, '').replace(',', '.')) || 0;
  }
  // Standard comma thousands: 180,000
  if (/^-?\d{1,3}(,\d{3})+$/.test(s)) {
    return Number.parseFloat(s.replace(/,/g, '')) || 0;
  }
  const numeric = Number.parseFloat(s.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(numeric) ? numeric : 0;
}

function extractGvizJson(rawText: string): {
  table?: {
    cols?: Array<{ label?: string }>;
    rows?: Array<{ c?: Array<{ v?: unknown; f?: string } | null> }>;
  };
} {
  const start = rawText.indexOf('{');
  const end = rawText.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Format respons Google Spreadsheet tidak dikenali.');
  }
  return JSON.parse(rawText.slice(start, end + 1));
}

function cellVal(cell: { v?: unknown; f?: string } | null | undefined): string {
  if (!cell) return '';
  if (cell.f !== undefined && cell.f !== null) return String(cell.f).trim();
  if (cell.v !== undefined && cell.v !== null) return String(cell.v).trim();
  return '';
}

function normalizeClassNumber(raw: string): string {
  const normalized = normalizeKelasAngka(raw);
  if (VALID_CLASS_SET.has(normalized)) return normalized;
  return '';
}

function normalizeHeader(raw: string): string {
  return raw.toLowerCase().replace(/[\s_.-]+/g, '');
}

async function discoverTabs(spreadsheetId: string): Promise<Array<{ name: string; gid: string }>> {
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/htmlview`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'SISTA-Module/1.0' },
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        `Akses Google Spreadsheet ditolak (HTTP ${res.status}). Buka Spreadsheet di Google Sheets -> klik "Bagikan" -> ubah akses umum menjadi "Siapa saja yang memiliki link" (Pelihat).`
      );
    }
    throw new Error(`Gagal mengakses Google Spreadsheet (HTTP ${res.status}).`);
  }
  const html = await res.text();
  const matches = [...html.matchAll(/name:\s*"([^"]+)",\s*pageUrl:[^,]+,\s*gid:\s*"([^"]+)"/g)];
  if (matches.length > 0) {
    return matches.map((m) => ({ name: m[1], gid: m[2] }));
  }
  const altMatches = [...html.matchAll(/items\.push\(\{name:\s*"([^"]+)"[^}]*gid:\s*"([^"]+)"/g)];
  return altMatches.map((m) => ({ name: m[1], gid: m[2] }));
}

async function fetchSheetRows(spreadsheetId: string, gid: string): Promise<string[][]> {
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:json&gid=${encodeURIComponent(gid)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'SISTA-Module/1.0' },
  });
  if (!res.ok) {
    throw new Error(`Gagal membaca tab gid=${gid} (HTTP ${res.status}).`);
  }
  const text = await res.text();
  const data = extractGvizJson(text);
  const colLabels = (data.table?.cols ?? []).map((c) => (c.label ?? '').trim());
  const rows = (data.table?.rows ?? []).map((r) => (r.c ?? []).map((c) => cellVal(c)));

  // If Google GViz promoted row 1 into cols[].label, prepend it as row 0
  if (colLabels.some((lbl) => lbl.length > 0)) {
    return [colLabels, ...rows];
  }
  return rows;
}

function findHeaderIndex(headers: string[], aliases: string[], fallback = -1): number {
  const normalizedAliases = aliases.map(normalizeHeader);
  const idx = headers.findIndex((h) => normalizedAliases.includes(normalizeHeader(h)));
  return idx >= 0 ? idx : fallback;
}

function parseJsonSafe<T>(raw: string, fallback: T): T {
  const s = raw.trim();
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

function mapCbtType(raw: string): CbtQuestionType {
  const t = raw.trim().toUpperCase();
  if (t === 'PG_KOMPLEKS' || t === 'PG KOMPLEKS' || t === 'PGK') return 'PG_KOMPLEKS';
  if (t === 'BS' || t === 'BENAR_SALAH' || t === 'BENAR/SALAH') return 'BS';
  if (t === 'JODOH' || t === 'MENJODOHKAN') return 'JODOH';
  if (t === 'ESAI' || t === 'ESSAY' || t === 'URAIAN') return 'Esai';
  return 'PG';
}

function parseClassList(raw: string): string[] {
  const parts = raw
    .split(/[,;|]+/)
    .map((x) => normalizeClassNumber(x))
    .filter(Boolean);
  return parts.length > 0 ? Array.from(new Set(parts)) : [...ALL_CLASS_NUMBERS];
}

function parseShuffleValue(raw: string): CbtExam['shuffleConfig'] {
  const upper = raw.trim().toUpperCase();
  if (upper === 'TRUE' || upper === 'YA' || upper === '1') {
    return { PG: true, PG_KOMPLEKS: true, BS: true, JODOH: true, Esai: true };
  }
  const parsed = parseJsonSafe<Partial<CbtExam['shuffleConfig']>>(raw, {});
  return {
    PG: Boolean(parsed.PG),
    PG_KOMPLEKS: Boolean(parsed.PG_KOMPLEKS),
    BS: Boolean(parsed.BS),
    JODOH: Boolean(parsed.JODOH),
    Esai: Boolean(parsed.Esai),
  };
}

export async function fetchCbtTabsFromSpreadsheet(rawSpreadsheetId: string): Promise<{
  subjects: string[];
  exams: CbtExam[];
  questions: CbtQuestion[];
  studentCredentials: SheetStudentCredential[];
}> {
  const spreadsheetId = validateSpreadsheetId(rawSpreadsheetId);
  const tabs = await discoverTabs(spreadsheetId);
  const findTab = (candidates: string[]) =>
    tabs.find((t) => candidates.some((name) => t.name.toLowerCase() === name.toLowerCase()));

  const subjectsSet = new Set<string>();
  const exams: CbtExam[] = [];
  const questions: CbtQuestion[] = [];
  const studentCredentials: SheetStudentCredential[] = [];

  // 1. MAPEL or Master_Data
  const mapelTab = findTab(['MAPEL', 'MATA_PELAJARAN']);
  if (mapelTab) {
    const rows = await fetchSheetRows(spreadsheetId, mapelTab.gid);
    if (rows.length > 1) {
      const headers = rows[0];
      const idxNama = findHeaderIndex(headers, ['namamapel', 'mapel', 'subject', 'nama'], 2);
      for (let i = 1; i < rows.length; i++) {
        const val = (rows[i][idxNama] ?? '').trim();
        if (val && normalizeHeader(val) !== 'namamapel') subjectsSet.add(val);
      }
    }
  }

  const masterTab = findTab(['Master_Data']);
  if (masterTab) {
    const rows = await fetchSheetRows(spreadsheetId, masterTab.gid);
    if (rows.length > 1) {
      const headers = rows[0];
      const idxMapel = findHeaderIndex(headers, ['listmapel', 'mapel', 'subject'], 1);
      for (let i = 1; i < rows.length; i++) {
        const val = (rows[i][idxMapel] ?? '').trim();
        if (val && normalizeHeader(val) !== 'listmapel') subjectsSet.add(val);
      }
    }
  }

  // 2. Exams (GAS CBT schema OR UJIAN SISTA schema)
  const examsTab = findTab(['Exams', 'UJIAN']);
  if (examsTab) {
    const rows = await fetchSheetRows(spreadsheetId, examsTab.gid);
    if (rows.length > 1) {
      const headers = rows[0];
      const idxId = findHeaderIndex(headers, ['examid', 'ujianid', 'id'], 0);
      const idxSubject = findHeaderIndex(headers, ['subject', 'namaujian', 'mapel'], 1);
      const idxMapel = findHeaderIndex(headers, ['mapel', 'subject'], idxSubject);
      const idxClass = findHeaderIndex(headers, ['class', 'kelas'], 2);
      const idxStart = findHeaderIndex(headers, ['date', 'tanggal', 'startdate'], 3);
      const idxDur = findHeaderIndex(headers, ['durasimenit', 'duration', 'durasi'], 4);
      const idxPin = findHeaderIndex(headers, ['pin', 'token'], 5);
      const idxStatus = findHeaderIndex(headers, ['status'], 6);
      const idxEnd = findHeaderIndex(headers, ['enddate', 'jamselesai'], 7);
      const idxShuffle = findHeaderIndex(headers, ['shuffleconfig', 'acaksoal'], -1);
      const idxJenis = findHeaderIndex(headers, ['jenisujian', 'jenis'], -1);
      const idxKkm = findHeaderIndex(headers, ['kkm'], -1);
      const idxTa = findHeaderIndex(headers, ['tahunajaran'], -1);
      const idxSem = findHeaderIndex(headers, ['semester'], -1);
      const idxMaxViol = findHeaderIndex(headers, ['bataspelanggaran', 'maxviolations'], -1);

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const id = (r[idxId] ?? '').trim();
        const subject = (r[idxSubject] ?? '').trim();
        if (!id || !subject || normalizeHeader(id) === 'examid' || normalizeHeader(id) === 'ujianid') continue;
        const mapel = (r[idxMapel] ?? '').trim() || subject;
        if (mapel) subjectsSet.add(mapel);

        const rawStatus = (r[idxStatus] ?? 'Aktif').trim().toLowerCase();
        const status: CbtExam['status'] =
          rawStatus === 'completed' || rawStatus === 'selesai'
            ? 'Completed'
            : rawStatus === 'non-aktif' || rawStatus === 'nonaktif' || rawStatus === 'tidak aktif'
            ? 'Non-Aktif'
            : 'Aktif';

        exams.push({
          id,
          subject,
          mapel,
          targetKelas: parseClassList(r[idxClass] ?? ''),
          jenisUjian: (idxJenis >= 0 ? r[idxJenis] : '') || 'Ujian CBT',
          startDate: (r[idxStart] ?? '').trim() || new Date().toISOString(),
          endDate: (r[idxEnd] ?? '').trim() || new Date(Date.now() + 7 * 86400000).toISOString(),
          durationMinutes: Math.max(5, Number.parseInt(r[idxDur] ?? '60', 10) || 60),
          pin: (r[idxPin] ?? '').trim() || '12345',
          status,
          shuffleConfig: idxShuffle >= 0 ? parseShuffleValue(r[idxShuffle] ?? '') : {
            PG: false,
            PG_KOMPLEKS: false,
            BS: false,
            JODOH: false,
            Esai: false,
          },
          kkm: idxKkm >= 0 ? Number.parseInt(r[idxKkm] ?? '75', 10) || 75 : 75,
          tahunAjaran: (idxTa >= 0 ? r[idxTa] : '') || '2026/2027',
          semester: (idxSem >= 0 ? r[idxSem] : '') || 'Ganjil',
          maxViolations: idxMaxViol >= 0 ? Math.max(1, Number.parseInt(r[idxMaxViol] ?? '3', 10) || 3) : 3,
          source: 'sheet',
        });
      }
    }
  }

  // 3. Questions (GAS CBT schema OR SOAL SISTA schema)
  const qTab = findTab(['Questions', 'SOAL']);
  if (qTab) {
    const rows = await fetchSheetRows(spreadsheetId, qTab.gid);
    if (rows.length > 1) {
      const headers = rows[0];
      const idxId = findHeaderIndex(headers, ['questionid', 'detailsoalid', 'soalid', 'id'], 0);
      const idxExamId = findHeaderIndex(headers, ['examid', 'ujianid'], 1);
      const idxType = findHeaderIndex(headers, ['type', 'tipesoal', 'tipe'], 2);
      const idxContent = findHeaderIndex(headers, ['content', 'pertanyaan'], 3);
      const idxImg = findHeaderIndex(headers, ['imageurl', 'linkgambar', 'gambarurl', 'gambarilustrasiurl'], 4);
      const idxOpt = findHeaderIndex(headers, ['options', 'optionsjson'], 5);
      const idxKey = findHeaderIndex(headers, ['correctanswer', 'kuncijawaban'], 6);
      const idxReq = findHeaderIndex(headers, ['isrequired'], 7);
      const idxPoint = findHeaderIndex(headers, ['point', 'bobot'], 8);

      const idxOptA = findHeaderIndex(headers, ['pilihana'], -1);
      const idxOptB = findHeaderIndex(headers, ['pilihanb'], -1);
      const idxOptC = findHeaderIndex(headers, ['pilihanc'], -1);
      const idxOptD = findHeaderIndex(headers, ['pilihand'], -1);
      const idxOptE = findHeaderIndex(headers, ['pilihane'], -1);

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const id = (r[idxId] ?? '').trim();
        const examId = (r[idxExamId] ?? '').trim();
        const content = (r[idxContent] ?? '').trim();
        if (!id || !examId || !content || normalizeHeader(id) === 'questionid' || normalizeHeader(id) === 'detailsoalid') {
          continue;
        }
        const type = mapCbtType(r[idxType] ?? 'PG');
        let options: unknown = idxOpt >= 0 ? parseJsonSafe(r[idxOpt] ?? '', null) : null;
        if (options === null && idxOptA >= 0) {
          options = [r[idxOptA], r[idxOptB], r[idxOptC], r[idxOptD], r[idxOptE]]
            .map((v) => (v ?? '').trim())
            .filter(Boolean);
        }
        if (options === null) options = [];

        const rawKey = idxKey >= 0 ? (r[idxKey] ?? '').trim() : '';
        let correctAnswer: unknown = rawKey;
        if (type === 'PG_KOMPLEKS' || type === 'BS') {
          correctAnswer = parseJsonSafe(rawKey, type === 'PG_KOMPLEKS' ? rawKey.split(',').map((s) => s.trim()).filter(Boolean) : {});
        } else if (type === 'JODOH') {
          correctAnswer = rawKey || 'Auto-Check';
        }

        const pointVal = idxPoint >= 0 ? Number.parseFloat(r[idxPoint] ?? '1') : 1;
        questions.push({
          id,
          examId,
          type,
          content,
          imageUrl: idxImg >= 0 ? (r[idxImg] ?? '').trim() : '',
          options,
          correctAnswer,
          isRequired: idxReq >= 0 ? (r[idxReq] ?? '').trim().toUpperCase() !== 'FALSE' : true,
          point: Number.isFinite(pointVal) && pointVal > 0 ? pointVal : 1,
          order: i,
        });
      }
    }
  }

  // 4. Optional GAS CBT 'Users' tab if dedicated CBT sheet is used
  const cbtUsersTab = findTab(['Users']);
  if (cbtUsersTab) {
    const rows = await fetchSheetRows(spreadsheetId, cbtUsersTab.gid);
    if (rows.length > 1) {
      const headers = rows[0];
      const idxId = findHeaderIndex(headers, ['userid'], 0);
      const idxNama = findHeaderIndex(headers, ['nama'], 1);
      const idxPass = findHeaderIndex(headers, ['password'], 2);
      const idxRole = findHeaderIndex(headers, ['role'], 3);
      const idxClass = findHeaderIndex(headers, ['class', 'kelas'], 4);
      const idxAct = findHeaderIndex(headers, ['isactive', 'status'], 6);
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const role = (r[idxRole] ?? '').trim().toLowerCase();
        const active = (r[idxAct] ?? 'TRUE').trim().toUpperCase();
        if (role !== 'siswa' || (active === 'FALSE' || active === 'TIDAK AKTIF')) continue;
        const userId = (r[idxId] ?? '').trim();
        const password = (r[idxPass] ?? '').trim();
        const nama = (r[idxNama] ?? '').trim();
        if (userId && password && nama) {
          studentCredentials.push({
            userId,
            username: userId,
            nama,
            password,
            kelas: normalizeClassNumber(r[idxClass] ?? ''),
          });
        }
      }
    }
  }

  return {
    subjects: Array.from(subjectsSet),
    exams,
    questions,
    studentCredentials,
  };
}

export async function fetchSpreadsheetData(rawSpreadsheetId: string): Promise<SheetSyncResult> {
  const spreadsheetId = validateSpreadsheetId(rawSpreadsheetId);
  const tabs = await discoverTabs(spreadsheetId);

  const findTab = (candidates: string[]) =>
    tabs.find((t) => candidates.some((name) => t.name.toLowerCase() === name.toLowerCase()));

  const siswaTab = findTab(['SISWA', 'DATA_SISWA', 'WARGA_BELAJAR']);
  const guruTab = findTab(['GURU', 'TUTOR', 'PENILAI']);
  const nonDapodikTab = findTab(['Penilaian_Non_Dapodik']);
  const kandidatTab = findTab(['KANDIDAT', 'E_VOTING', 'CALON']);
  const usersTab = findTab(['USERS', 'USER', 'PENGGUNA', 'AKUN']);

  // Finance tabs
  const biayaTab = findTab(['BIAYA']);
  const tagihanTab = findTab(['TAGIHAN']);
  const pembayaranTab = findTab(['PEMBAYARAN']);
  const tabunganTab = findTab(['TABUNGAN']);
  const kasTab = findTab(['KAS']);
  const pengeluaranTab = findTab(['PENGELUARAN']);

  const students: StudentRecord[] = [];
  let totalStudentRows = 0;

  if (siswaTab) {
    const rows = await fetchSheetRows(spreadsheetId, siswaTab.gid);
    if (rows.length > 0) {
      const headers = rows[0];
      const isLegacyWideSheet = headers.length > 50;

      const idxNoPdkt = findHeaderIndex(headers, ['nopdkt', 'no_pdkt', 'id'], isLegacyWideSheet ? 0 : -1);
      const idxNisn = findHeaderIndex(headers, ['nisn'], isLegacyWideSheet ? 2 : -1);
      const idxNama = findHeaderIndex(headers, ['namalengkap', 'nama_lengkap', 'nama', 'namasiswa'], isLegacyWideSheet ? 3 : -1);
      const idxJk = findHeaderIndex(headers, ['jeniskelamin', 'jenis_kelamin', 'jk', 'lp'], isLegacyWideSheet ? 4 : -1);
      const idxKelurahan = findHeaderIndex(headers, ['kelurahan'], isLegacyWideSheet ? 20 : -1);
      const idxFoto = findHeaderIndex(headers, ['pasfoto', 'pas_foto', 'foto'], isLegacyWideSheet ? 39 : -1);
      const idxKelompok = findHeaderIndex(headers, ['kelompokbelajar', 'kelompok_belajar'], isLegacyWideSheet ? 85 : -1);
      const idxStatus = findHeaderIndex(headers, ['status', 'statussiswa'], isLegacyWideSheet ? 91 : -1);
      const idxKelas = findHeaderIndex(headers, ['kelassaatini', 'kelas_saat_ini', 'kelas', 'tingkat'], isLegacyWideSheet ? 92 : -1);

      if (idxNama >= 0 && idxKelas >= 0) {
        totalStudentRows = Math.max(0, rows.length - 1);
        for (let i = 1; i < rows.length; i++) {
          const r = rows[i];
          const nama = (r[idxNama] ?? '').trim();
          const normNama = normalizeHeader(nama);
          if (!nama || normNama === 'namalengkap' || normNama === 'nama') continue;

          const rawStatus = idxStatus >= 0 ? (r[idxStatus] ?? '').trim() : 'Aktif';
          const status = rawStatus || 'Aktif';
          const kelas = normalizeClassNumber(r[idxKelas] ?? '');
          if (status.toLowerCase() !== 'aktif' || !kelas) continue;

          const noPdkt = idxNoPdkt >= 0 ? (r[idxNoPdkt] ?? '').trim() : '';
          const nisn = idxNisn >= 0 ? (r[idxNisn] ?? '').trim() : '';
          const id = nisn && nisn !== '-' ? nisn : noPdkt || `SISWA-${i}`;

          students.push({
            id,
            noPdkt,
            nisn,
            nama,
            kelas,
            jenjang: getJenjangFromKelas(kelas),
            jenisKelamin: idxJk >= 0 ? (r[idxJk] ?? '').trim() : '',
            kelompokBelajar: idxKelompok >= 0 ? (r[idxKelompok] ?? '').trim() : '',
            kelurahan: idxKelurahan >= 0 ? (r[idxKelurahan] ?? '').trim() : '',
            pasFoto: idxFoto >= 0 ? (r[idxFoto] ?? '').trim() : '',
            status,
          });
        }
      }
    }
  }

  const assessors: AssessorRecord[] = [];
  if (guruTab) {
    const rows = await fetchSheetRows(spreadsheetId, guruTab.gid);
    if (rows.length > 0) {
      const headers = rows[0];
      const isLegacyWideGuru = headers.length > 15;

      const idxId = findHeaderIndex(headers, ['guruid', 'guru_id', 'id'], isLegacyWideGuru ? 0 : -1);
      const idxNama = findHeaderIndex(headers, ['nama', 'namaguru', 'namapenilai'], isLegacyWideGuru ? 4 : -1);
      const idxJabatan = findHeaderIndex(headers, ['jabatan', 'peran'], isLegacyWideGuru ? 13 : -1);
      const idxStatus = findHeaderIndex(headers, ['status'], isLegacyWideGuru ? 19 : -1);

      if (idxNama >= 0) {
        const seenNames = new Set<string>();
        for (let i = 1; i < rows.length; i++) {
          const r = rows[i];
          const nama = (r[idxNama] ?? '').trim();
          const normNama = normalizeHeader(nama);
          if (!nama || normNama === 'nama' || normNama === 'namaguru' || seenNames.has(normNama)) continue;
          const status = idxStatus >= 0 ? (r[idxStatus] ?? 'Aktif').trim() : 'Aktif';
          if (status && status.toLowerCase() !== 'aktif') continue;
          seenNames.add(normNama);
          const jabatan = idxJabatan >= 0 ? (r[idxJabatan] ?? '').trim() : '';
          assessors.push({
            id: idxId >= 0 && (r[idxId] ?? '').trim() ? r[idxId].trim() : `GURU-${i}`,
            nama,
            peran: jabatan && jabatan !== 'None' ? jabatan : 'Tutor / Pengurus',
            jabatan: jabatan && jabatan !== 'None' ? jabatan : 'Tutor Rombel',
            status: status || 'Aktif',
          });
        }
      }
    }
  }

  const historicalAssessments: HistoricalSheetAssessment[] = [];
  if (nonDapodikTab) {
    const rows = await fetchSheetRows(spreadsheetId, nonDapodikTab.gid);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const timestamp = (r[0] ?? '').trim();
      const penilai = (r[1] ?? '').trim();
      const kelas = (r[2] ?? '').trim();
      const namaSiswa = (r[3] ?? '').trim();
      const totalSkorLama = (r[4] ?? '').trim();
      const catatan = (r[35] ?? '').trim();
      if (i === 0 && normalizeHeader(penilai) === 'penilai') continue;
      if (!namaSiswa || !penilai) continue;
      historicalAssessments.push({
        timestamp,
        penilai,
        kelas,
        namaSiswa,
        totalSkorLama,
        catatan,
      });
    }
  }

  const candidates: SheetCandidateRecord[] = [];
  if (kandidatTab) {
    const rows = await fetchSheetRows(spreadsheetId, kandidatTab.gid);
    if (rows.length > 0) {
      const headers = rows[0];
      const idxId = findHeaderIndex(headers, ['id', 'votingid', 'kode'], -1);
      const idxUrutan = findHeaderIndex(headers, ['nokandidat', 'no_kandidat', 'nomor', 'urutan'], -1);
      const idxNama = findHeaderIndex(headers, ['nama', 'namakandidat', 'namaketua', 'judul'], -1);
      const idxWakil = findHeaderIndex(headers, ['namawakil', 'wakil', 'subjudul', 'kelas'], -1);
      const idxDeskripsi = findHeaderIndex(headers, ['deskripsi', 'keterangan', 'program'], -1);
      const idxVisi = findHeaderIndex(headers, ['visi'], -1);
      const idxMisi = findHeaderIndex(headers, ['misi'], -1);
      const idxFoto = findHeaderIndex(headers, ['foto', 'fotokandidaturl', 'fotourl', 'pasfoto', 'gambar'], -1);
      const idxStatus = findHeaderIndex(headers, ['status'], -1);

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const judul = idxNama >= 0 ? (r[idxNama] ?? '').trim() : '';
        const normJudul = normalizeHeader(judul);
        if (!judul || normJudul === 'nama' || normJudul === 'namaketua' || normJudul === 'namakandidat') continue;

        const status = idxStatus >= 0 ? (r[idxStatus] ?? '').trim().toLowerCase() : '';
        if (status && status !== 'aktif' && status !== 'active' && status !== 'open') continue;

        const rawId = idxId >= 0 ? (r[idxId] ?? '').trim() : '';
        const rawNo = idxUrutan >= 0 ? Number.parseInt(r[idxUrutan] ?? '', 10) : NaN;
        const urutan = Number.isFinite(rawNo) && rawNo > 0 ? rawNo : candidates.length + 1;

        candidates.push({
          id: rawId || `sheet-cand-${urutan}`,
          urutan,
          judul,
          subjudul: idxWakil >= 0 ? (r[idxWakil] ?? '').trim() : '',
          deskripsi: idxDeskripsi >= 0 ? (r[idxDeskripsi] ?? '').trim() : '',
          visi: idxVisi >= 0 ? (r[idxVisi] ?? '').trim() : '',
          misi: idxMisi >= 0 ? (r[idxMisi] ?? '').trim() : '',
          fotoUrl: idxFoto >= 0 ? (r[idxFoto] ?? '').trim() : '',
        });
      }
    }
  }

  const adminCredentials: SheetAdminCredential[] = [];
  const studentCredentials: SheetStudentCredential[] = [];
  const studentClassLookup = new Map<string, string>();
  for (const s of students) {
    if (s.nisn) studentClassLookup.set(s.nisn.trim(), s.kelas);
    if (s.noPdkt) studentClassLookup.set(s.noPdkt.trim(), s.kelas);
    studentClassLookup.set(s.nama.trim().toLowerCase(), s.kelas);
  }

  if (usersTab) {
    const rows = await fetchSheetRows(spreadsheetId, usersTab.gid);
    if (rows.length > 0) {
      const headers = rows[0];
      const idxUserId = findHeaderIndex(headers, ['userid', 'user_id', 'id'], 0);
      const idxUsername = findHeaderIndex(headers, ['username', 'user'], -1);
      const idxPassword = findHeaderIndex(headers, ['password', 'passwordhash', 'sandi', 'katasandi', 'pass'], -1);
      const idxRoleId = findHeaderIndex(headers, ['roleid', 'role_id', 'role', 'peran'], -1);
      const idxNama = findHeaderIndex(headers, ['nama', 'namalengkap', 'name'], -1);
      const idxEmail = findHeaderIndex(headers, ['email', 'surel'], -1);
      const idxStatus = findHeaderIndex(headers, ['status', 'aktif'], -1);

      const seenAssessorNames = new Set(assessors.map((a) => normalizeHeader(a.nama)));

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const userId = idxUserId >= 0 ? (r[idxUserId] ?? '').trim() : '';
        const username = idxUsername >= 0 ? (r[idxUsername] ?? '').trim() : '';
        const password = idxPassword >= 0 ? (r[idxPassword] ?? '').trim() : '';
        const roleId = idxRoleId >= 0 ? (r[idxRoleId] ?? '').trim() : '';
        const nama = idxNama >= 0 ? (r[idxNama] ?? '').trim() : '';
        const email = idxEmail >= 0 ? (r[idxEmail] ?? '').trim() : '';
        const rawStatus = idxStatus >= 0 ? (r[idxStatus] ?? '').trim() : 'Aktif';

        const normNama = normalizeHeader(nama);
        const normUserId = normalizeHeader(userId);
        if (
          normUserId === 'userid' ||
          normUserId === 'usrguruid' ||
          normNama === 'nama' ||
          username.toLowerCase() === 'nip'
        ) {
          continue;
        }

        const normStatus = rawStatus.toLowerCase();
        const isActive =
          !normStatus ||
          normStatus === 'aktif' ||
          normStatus === 'active' ||
          normStatus === '1' ||
          normStatus === 'true' ||
          normStatus === 'ya';
        if (!isActive) continue;

        const normRole = roleId.toLowerCase();
        const isAdminRole =
          normRole === 'rl-001' ||
          normRole === 'admin' ||
          normRole === 'superadmin' ||
          normRole.includes('admin') ||
          userId.toUpperCase().includes('ADMIN') ||
          username.toLowerCase() === 'superadmin';

        if (isAdminRole && password) {
          adminCredentials.push({
            userId: userId || `ADMIN-${i}`,
            username,
            email,
            nama: nama || username || 'Administrator',
            roleId: roleId || 'RL-001',
            password,
          });
        }

        const isTutorRole =
          normRole === 'rl-019' ||
          normRole.includes('guru') ||
          normRole.includes('tutor') ||
          userId.toUpperCase().startsWith('USR_GR_');

        if (isTutorRole && nama && !seenAssessorNames.has(normalizeHeader(nama))) {
          seenAssessorNames.add(normalizeHeader(nama));
          assessors.push({
            id: userId || `USERS-GURU-${i}`,
            nama,
            peran: 'Tutor / Pengurus',
            jabatan: 'Tutor Rombel',
            status: rawStatus || 'Aktif',
          });
        }

        const isStudentRole =
          normRole === 'rl-026' ||
          normRole === 'siswa' ||
          (!isAdminRole && !isTutorRole && userId.toUpperCase().startsWith('USR_'));

        if (isStudentRole && password && (username || userId)) {
          const matchedKelas =
            studentClassLookup.get(username) ||
            studentClassLookup.get(nama.toLowerCase()) ||
            '';
          studentCredentials.push({
            userId: userId || username,
            username: username || userId,
            nama: nama || username,
            password,
            kelas: matchedKelas,
          });
        }
      }
    }
  }

  // Parse Finance Tabs: BIAYA, TAGIHAN, PEMBAYARAN, TABUNGAN, KAS, PENGELUARAN
  const feeItems: FeeItemRecord[] = [];
  if (biayaTab) {
    const rows = await fetchSheetRows(spreadsheetId, biayaTab.gid);
    if (rows.length > 1) {
      const headers = rows[0];
      const idxId = findHeaderIndex(headers, ['biayaid', 'id'], 1);
      const idxKode = findHeaderIndex(headers, ['kodebiaya', 'kode'], 2);
      const idxNama = findHeaderIndex(headers, ['namabiaya', 'nama'], 3);
      const idxKat = findHeaderIndex(headers, ['kategori'], 4);
      const idxJen = findHeaderIndex(headers, ['jenjang'], 5);
      const idxKelas = findHeaderIndex(headers, ['targetkelas', 'kelasid'], 6);
      const idxNom = findHeaderIndex(headers, ['nominal'], 10);
      const idxPer = findHeaderIndex(headers, ['periode'], 11);
      const idxWajib = findHeaderIndex(headers, ['wajib'], 12);
      const idxStat = findHeaderIndex(headers, ['status'], 13);

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const id = (r[idxId] ?? '').trim();
        const nama = (r[idxNama] ?? '').trim();
        if (!id || !nama || normalizeHeader(id) === 'biayaid') continue;
        feeItems.push({
          id,
          kodeBiaya: (r[idxKode] ?? '').trim(),
          namaBiaya: nama,
          kategori: (r[idxKat] ?? '').trim(),
          jenjang: (r[idxJen] ?? '').trim(),
          targetKelas: normalizeClassNumber(r[idxKelas] ?? '') || (r[idxKelas] ?? '').trim(),
          nominal: parseIdrNumber(r[idxNom]),
          periode: (r[idxPer] ?? '').trim(),
          wajib: (r[idxWajib] ?? '').trim(),
          status: (r[idxStat] ?? 'AKTIF').trim(),
        });
      }
    }
  }

  const billings: BillingRecord[] = [];
  if (tagihanTab) {
    const rows = await fetchSheetRows(spreadsheetId, tagihanTab.gid);
    if (rows.length > 1) {
      const headers = rows[0];
      const idxId = findHeaderIndex(headers, ['tagihanid', 'id'], 0);
      const idxPdkt = findHeaderIndex(headers, ['nopdkt', 'siswaid'], 1);
      const idxNama = findHeaderIndex(headers, ['namasiswa', 'nama'], 2);
      const idxKelas = findHeaderIndex(headers, ['kelas'], 3);
      const idxKode = findHeaderIndex(headers, ['kodebiaya'], 4);
      const idxBiaya = findHeaderIndex(headers, ['namabiaya'], 5);
      const idxTa = findHeaderIndex(headers, ['tahunajaran'], 6);
      const idxSem = findHeaderIndex(headers, ['semester'], 7);
      const idxTgl = findHeaderIndex(headers, ['tanggaltagihan'], 8);
      const idxJt = findHeaderIndex(headers, ['jatuhtempo'], 9);
      const idxNom = findHeaderIndex(headers, ['nominal'], 10);
      const idxDiskon = findHeaderIndex(headers, ['diskon'], 11);
      const idxTotalBayar = findHeaderIndex(headers, ['totalbayar'], 14);
      const idxSisa = findHeaderIndex(headers, ['sisatagihan'], 15);
      const idxStatus = findHeaderIndex(headers, ['status'], 16);
      const idxKet = findHeaderIndex(headers, ['keterangan'], 17);

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const id = (r[idxId] ?? '').trim();
        const namaSiswa = (r[idxNama] ?? '').trim();
        if (!id || !namaSiswa || normalizeHeader(id) === 'tagihanid') continue;
        const nominal = parseIdrNumber(r[idxNom]);
        const diskon = parseIdrNumber(r[idxDiskon]);
        const totalBayar = parseIdrNumber(r[idxTotalBayar]);
        const rawSisa = r[idxSisa] ?? '';
        const sisaTagihan = rawSisa ? parseIdrNumber(rawSisa) : Math.max(0, nominal - diskon - totalBayar);
        const rawStatus = (r[idxStatus] ?? '').trim().toUpperCase();
        const status = rawStatus || (sisaTagihan <= 0 ? 'LUNAS' : totalBayar > 0 ? 'DICICIL' : 'BELUM LUNAS');

        billings.push({
          id,
          noPdkt: (r[idxPdkt] ?? '').trim(),
          namaSiswa,
          kelas: normalizeClassNumber(r[idxKelas] ?? '') || (r[idxKelas] ?? '').trim(),
          kodeBiaya: (r[idxKode] ?? '').trim(),
          namaBiaya: (r[idxBiaya] ?? '').trim(),
          tahunAjaran: (r[idxTa] ?? '').trim(),
          semester: (r[idxSem] ?? '').trim(),
          tanggalTagihan: (r[idxTgl] ?? '').trim(),
          jatuhTempo: (r[idxJt] ?? '').trim(),
          nominal,
          diskon,
          totalBayar,
          sisaTagihan,
          status,
          keterangan: (r[idxKet] ?? '').trim(),
          source: 'sheet',
        });
      }
    }
  }

  const payments: PaymentRecord[] = [];
  if (pembayaranTab) {
    const rows = await fetchSheetRows(spreadsheetId, pembayaranTab.gid);
    if (rows.length > 1) {
      const headers = rows[0];
      const idxId = findHeaderIndex(headers, ['pembayaranid', 'id'], 0);
      const idxTag = findHeaderIndex(headers, ['tagihanid'], 1);
      const idxInv = findHeaderIndex(headers, ['invoiceid'], 2);
      const idxSiswa = findHeaderIndex(headers, ['siswaid', 'nopdkt'], 3);
      const idxNama = findHeaderIndex(headers, ['namasiswa'], 4);
      const idxKelas = findHeaderIndex(headers, ['kelas'], 5);
      const idxTgl = findHeaderIndex(headers, ['tanggal'], 6);
      const idxMetode = findHeaderIndex(headers, ['metodepembayaran', 'metode'], 7);
      const idxNom = findHeaderIndex(headers, ['nominal'], 8);
      const idxStat = findHeaderIndex(headers, ['status'], 9);
      const idxCat = findHeaderIndex(headers, ['catatan', 'keterangan'], 10);

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const id = (r[idxId] ?? '').trim();
        const namaSiswa = (r[idxNama] ?? '').trim();
        if (!id || !namaSiswa || normalizeHeader(id) === 'pembayaranid') continue;
        payments.push({
          id,
          tagihanId: (r[idxTag] ?? '').trim(),
          invoiceId: (r[idxInv] ?? '').trim(),
          siswaId: (r[idxSiswa] ?? '').trim(),
          namaSiswa,
          kelas: normalizeClassNumber(r[idxKelas] ?? '') || (r[idxKelas] ?? '').trim(),
          tanggal: (r[idxTgl] ?? '').trim(),
          metodePembayaran: (r[idxMetode] ?? '').trim() || 'TUNAI',
          nominal: parseIdrNumber(r[idxNom]),
          status: (r[idxStat] ?? 'PAID').trim(),
          catatan: (r[idxCat] ?? '').trim(),
          source: 'sheet',
        });
      }
    }
  }

  const savings: SavingsTxRecord[] = [];
  if (tabunganTab) {
    const rows = await fetchSheetRows(spreadsheetId, tabunganTab.gid);
    if (rows.length > 1) {
      const headers = rows[0];
      const idxId = findHeaderIndex(headers, ['tabunganid', 'id'], 1);
      const idxSiswa = findHeaderIndex(headers, ['siswaid', 'nopdkt'], 2);
      const idxNisn = findHeaderIndex(headers, ['nisn'], 3);
      const idxNama = findHeaderIndex(headers, ['namasiswa'], 4);
      const idxKelas = findHeaderIndex(headers, ['kelas'], 5);
      const idxTgl = findHeaderIndex(headers, ['tanggal'], 6);
      const idxJenis = findHeaderIndex(headers, ['jenis'], 7);
      const idxDebit = findHeaderIndex(headers, ['debit'], 8);
      const idxKredit = findHeaderIndex(headers, ['kredit'], 9);
      const idxSPrev = findHeaderIndex(headers, ['saldosebelumnya'], 10);
      const idxSAkhir = findHeaderIndex(headers, ['saldoakhir'], 11);
      const idxPet = findHeaderIndex(headers, ['petugasid', 'petugas'], 12);
      const idxKet = findHeaderIndex(headers, ['keterangan'], 13);
      const idxStat = findHeaderIndex(headers, ['status'], 14);

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const id = (r[idxId] ?? '').trim();
        const namaSiswa = (r[idxNama] ?? '').trim();
        if (!id || !namaSiswa || normalizeHeader(id) === 'tabunganid') continue;
        const rawJenis = (r[idxJenis] ?? '').trim().toUpperCase();
        const jenis: 'SETOR' | 'TARIK' = rawJenis.includes('TARIK') || rawJenis.includes('KELUAR') ? 'TARIK' : 'SETOR';

        savings.push({
          id,
          siswaId: (r[idxSiswa] ?? '').trim(),
          nisn: (r[idxNisn] ?? '').trim(),
          namaSiswa,
          kelas: normalizeClassNumber(r[idxKelas] ?? '') || (r[idxKelas] ?? '').trim(),
          tanggal: (r[idxTgl] ?? '').trim(),
          jenis,
          debit: parseIdrNumber(r[idxDebit]),
          kredit: parseIdrNumber(r[idxKredit]),
          saldoSebelumnya: parseIdrNumber(r[idxSPrev]),
          saldoAkhir: parseIdrNumber(r[idxSAkhir]),
          petugasId: (r[idxPet] ?? '').trim(),
          keterangan: (r[idxKet] ?? '').trim(),
          status: (r[idxStat] ?? 'SUKSES').trim(),
          source: 'sheet',
        });
      }
    }
  }

  const cashLedger: CashLedgerRecord[] = [];
  if (kasTab) {
    const rows = await fetchSheetRows(spreadsheetId, kasTab.gid);
    if (rows.length > 1) {
      const headers = rows[0];
      const idxId = findHeaderIndex(headers, ['kasid', 'id'], 0);
      const idxTgl = findHeaderIndex(headers, ['tanggal'], 1);
      const idxKat = findHeaderIndex(headers, ['kategori'], 2);
      const idxJenis = findHeaderIndex(headers, ['jenis'], 3);
      const idxMasuk = findHeaderIndex(headers, ['masuk'], 4);
      const idxKeluar = findHeaderIndex(headers, ['keluar'], 5);
      const idxNom = findHeaderIndex(headers, ['nominal'], 6);
      const idxKet = findHeaderIndex(headers, ['keterangan'], 7);
      const idxPet = findHeaderIndex(headers, ['petugas'], 8);
      const idxRef = findHeaderIndex(headers, ['referensi'], 9);
      const idxStat = findHeaderIndex(headers, ['status'], 10);

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const id = (r[idxId] ?? '').trim();
        if (!id || normalizeHeader(id) === 'kasid') continue;
        const rawJenis = (r[idxJenis] ?? '').trim().toUpperCase();
        const masuk = parseIdrNumber(r[idxMasuk]);
        const keluar = parseIdrNumber(r[idxKeluar]);
        const jenis: 'MASUK' | 'KELUAR' =
          rawJenis === 'MASUK' || (masuk > 0 && keluar === 0) ? 'MASUK' : 'KELUAR';
        cashLedger.push({
          id,
          tanggal: (r[idxTgl] ?? '').trim(),
          kategori: (r[idxKat] ?? '').trim(),
          jenis,
          masuk,
          keluar,
          nominal: parseIdrNumber(r[idxNom]) || Math.max(masuk, keluar),
          keterangan: (r[idxKet] ?? '').trim(),
          petugas: (r[idxPet] ?? '').trim(),
          referensi: (r[idxRef] ?? '').trim(),
          status: (r[idxStat] ?? 'LUNAS').trim(),
          source: 'sheet',
        });
      }
    }
  }

  const expenses: ExpenseRecord[] = [];
  if (pengeluaranTab) {
    const rows = await fetchSheetRows(spreadsheetId, pengeluaranTab.gid);
    if (rows.length > 1) {
      const headers = rows[0];
      const idxId = findHeaderIndex(headers, ['pengeluaranid', 'id'], 0);
      const idxTgl = findHeaderIndex(headers, ['tanggal'], 1);
      const idxKat = findHeaderIndex(headers, ['kategori'], 2);
      const idxNama = findHeaderIndex(headers, ['namapengeluaran', 'nama'], 3);
      const idxNom = findHeaderIndex(headers, ['nominal'], 4);
      const idxPen = findHeaderIndex(headers, ['penerima'], 5);
      const idxMet = findHeaderIndex(headers, ['metodepembayaran', 'metode'], 6);
      const idxPet = findHeaderIndex(headers, ['petugasid', 'petugas'], 8);
      const idxKet = findHeaderIndex(headers, ['keterangan'], 9);
      const idxStat = findHeaderIndex(headers, ['status'], 10);

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const id = (r[idxId] ?? '').trim();
        const nama = (r[idxNama] ?? '').trim();
        if (!id || !nama || normalizeHeader(id) === 'pengeluaranid') continue;
        expenses.push({
          id,
          tanggal: (r[idxTgl] ?? '').trim(),
          kategori: (r[idxKat] ?? '').trim(),
          namaPengeluaran: nama,
          nominal: parseIdrNumber(r[idxNom]),
          penerima: (r[idxPen] ?? '').trim(),
          metodePembayaran: (r[idxMet] ?? '').trim() || 'TUNAI',
          petugasId: (r[idxPet] ?? '').trim(),
          keterangan: (r[idxKet] ?? '').trim(),
          status: (r[idxStat] ?? 'SELESAI').trim(),
          source: 'sheet',
        });
      }
    }
  }

  // Also read CBT tabs on the main spreadsheet if populated
  let cbtSubjects: string[] = [];
  let cbtExams: CbtExam[] = [];
  let cbtQuestions: CbtQuestion[] = [];
  try {
    const cbtRes = await fetchCbtTabsFromSpreadsheet(spreadsheetId);
    cbtSubjects = cbtRes.subjects;
    cbtExams = cbtRes.exams;
    cbtQuestions = cbtRes.questions;
    if (cbtRes.studentCredentials.length > 0) {
      for (const sc of cbtRes.studentCredentials) {
        if (!studentCredentials.some((x) => x.userId === sc.userId)) {
          studentCredentials.push(sc);
        }
      }
    }
  } catch {
    // Optional CBT tabs may be empty or absent
  }

  return {
    spreadsheetId,
    tabCount: tabs.length,
    tabs,
    students,
    totalStudentRows,
    assessors,
    historicalAssessments,
    candidates,
    adminCredentials,
    studentCredentials,
    feeItems,
    billings,
    payments,
    savings,
    cashLedger,
    expenses,
    cbtSubjects,
    cbtExams,
    cbtQuestions,
    syncedAt: new Date().toISOString(),
  };
}

