import fs from 'fs';
import path from 'path';
import {
  getJenjangFromKelas,
  normalizeKelasAngka,
  type CbtExam,
  type CbtQuestion,
  type CbtResponse,
  type StudentRecord,
} from '../src/shared/types.ts';
import { importCbtExcelBuffer, type CbtRawLogRow } from './cbtService.ts';
import { validateSpreadsheetId } from './sheetsService.ts';

export interface SheetMergeSummary {
  spreadsheetId: string;
  spreadsheetTitle: string;
  workbookFound: boolean;
  tabsUpdated: Array<{
    tabName: string;
    inserted: number;
    skippedExisting: number;
  }>;
  totalInserted: number;
  totalSkipped: number;
}

function normHeader(raw: string): string {
  return raw.toLowerCase().replace(/[\s_.-]+/g, '');
}

function buildRowFromHeaders(
  headers: string[],
  fields: Record<string, string | number | boolean>
): string[] {
  const normalizedMap = new Map<string, string>();
  for (const [k, v] of Object.entries(fields)) {
    normalizedMap.set(normHeader(k), String(v ?? ''));
  }
  return headers.map((h) => normalizedMap.get(normHeader(h)) ?? '');
}

async function sheetsApiJson<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiMsg =
      (body as { error?: { message?: string } })?.error?.message ||
      `Google Sheets API error (HTTP ${res.status})`;
    throw new Error(apiMsg);
  }
  return body as T;
}

async function appendRowsChunked(
  spreadsheetId: string,
  tabTitle: string,
  rows: string[][],
  accessToken: string
): Promise<number> {
  if (rows.length === 0) return 0;
  const CHUNK_SIZE = 450;
  let totalAppended = 0;

  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const range = encodeURIComponent(`'${tabTitle}'!A1`);
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

    await sheetsApiJson(url, accessToken, {
      method: 'POST',
      body: JSON.stringify({ values: chunk }),
    });
    totalAppended += chunk.length;
  }

  return totalAppended;
}

export function getLocalAsasWorkbookStats(): {
  exists: boolean;
  fileName: string;
  examsCount: number;
  questionsCount: number;
  responsesCount: number;
  logsCount: number;
  subjectsCount: number;
} {
  const fileName = 'ASAS GANJIL 2026 ok.xlsx';
  const filePath = path.resolve(process.cwd(), fileName);
  if (!fs.existsSync(filePath)) {
    return {
      exists: false,
      fileName,
      examsCount: 0,
      questionsCount: 0,
      responsesCount: 0,
      logsCount: 0,
      subjectsCount: 0,
    };
  }
  const parsed = importCbtExcelBuffer({ buffer: fs.readFileSync(filePath) });
  return {
    exists: true,
    fileName,
    examsCount: parsed.exams.length,
    questionsCount: parsed.questions.length,
    responsesCount: parsed.responses.length,
    logsCount: parsed.logs.length,
    subjectsCount: parsed.subjects.length,
  };
}

export async function mergeCbtAndAsasToGoogleSheet(params: {
  spreadsheetId: string;
  googleAccessToken: string;
  appExams: CbtExam[];
  appQuestions: CbtQuestion[];
  appResponses: CbtResponse[];
  appSubjects: string[];
  students: StudentRecord[];
}): Promise<SheetMergeSummary> {
  const spreadsheetId = validateSpreadsheetId(params.spreadsheetId);
  const token = params.googleAccessToken.trim();
  if (!token) {
    throw new Error('Token akses Google Sheets tidak ditemukan. Silakan masuk dengan Google terlebih dahulu.');
  }

  // 1. Load ASAS GANJIL 2026 ok.xlsx if present on workspace and merge with current app state
  const filePath = path.resolve(process.cwd(), 'ASAS GANJIL 2026 ok.xlsx');
  const workbookFound = fs.existsSync(filePath);

  const examMap = new Map<string, CbtExam>();
  const questionMap = new Map<string, CbtQuestion>();
  const responseMap = new Map<string, CbtResponse>();
  const logMap = new Map<string, CbtRawLogRow>();
  const subjectSet = new Set<string>(params.appSubjects);

  for (const ex of params.appExams) examMap.set(ex.id, ex);
  for (const q of params.appQuestions) questionMap.set(`${q.examId}::${q.id}`, q);
  for (const r of params.appResponses) responseMap.set(r.id, r);

  if (workbookFound) {
    const parsed = importCbtExcelBuffer({ buffer: fs.readFileSync(filePath) });
    for (const s of parsed.subjects) subjectSet.add(s);
    for (const ex of parsed.exams) {
      if (!examMap.has(ex.id)) examMap.set(ex.id, ex);
    }
    for (const q of parsed.questions) {
      const key = `${q.examId}::${q.id}`;
      if (!questionMap.has(key)) questionMap.set(key, q);
    }
    for (const r of parsed.responses) {
      if (!responseMap.has(r.id)) responseMap.set(r.id, r);
    }
    for (const l of parsed.logs) {
      if (!logMap.has(l.id)) logMap.set(l.id, l);
    }
  }

  const allExams = Array.from(examMap.values());
  const allQuestions = Array.from(questionMap.values());
  const allResponses = Array.from(responseMap.values());
  const allLogs = Array.from(logMap.values());
  const allSubjects = Array.from(subjectSet).filter(Boolean);

  const qCountByExam = new Map<string, number>();
  for (const q of allQuestions) {
    qCountByExam.set(q.examId, (qCountByExam.get(q.examId) ?? 0) + 1);
  }

  const studentByNisn = new Map<string, StudentRecord>();
  for (const s of params.students) {
    if (s.nisn) studentByNisn.set(s.nisn.replace(/^0+/, ''), s);
    if (s.id) studentByNisn.set(s.id.replace(/^0+/, ''), s);
  }

  // 2. Inspect target spreadsheet metadata
  const meta = await sheetsApiJson<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=properties.title,sheets.properties.title`,
    token
  );

  const spreadsheetTitle = meta.properties?.title || spreadsheetId;
  const availableTabs = (meta.sheets ?? [])
    .map((s) => s.properties?.title || '')
    .filter(Boolean);

  const findExactTab = (candidates: string[]) =>
    availableTabs.find((t) => candidates.some((c) => t.toLowerCase() === c.toLowerCase()));

  const mapelTab = findExactTab(['MAPEL']);
  const ujianTab = findExactTab(['UJIAN', 'Exams']);
  const jadwalUjianTab = findExactTab(['JADWAL_UJIAN']);
  const soalTab = findExactTab(['SOAL', 'Questions']);
  const hasilTab = findExactTab(['HASIL_UJIAN', 'Responses']);
  const logTab = findExactTab(['LOG_UJIAN', 'Logs']);

  const activeTargets = [
    mapelTab,
    ujianTab,
    jadwalUjianTab,
    soalTab,
    hasilTab,
    logTab,
  ].filter((x): x is string => Boolean(x));

  if (activeTargets.length === 0) {
    throw new Error(
      'Spreadsheet tujuan belum memiliki tab UJIAN / SOAL / MAPEL / HASIL_UJIAN.'
    );
  }

  // 3. Batch-read headers (row 1) and existing primary IDs (col A) in 1 request
  const rangeParams = activeTargets
    .flatMap((t) => [`'${t}'!1:1`, `'${t}'!A2:A`])
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&');

  const batchRes = await sheetsApiJson<{
    valueRanges?: Array<{ range?: string; values?: string[][] }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchGet?${rangeParams}`,
    token
  );

  const tabInfo = new Map<string, { headers: string[]; existingIds: Set<string> }>();
  const valueRanges = batchRes.valueRanges ?? [];
  activeTargets.forEach((tabName, idx) => {
    const headerRange = valueRanges[idx * 2];
    const idRange = valueRanges[idx * 2 + 1];
    const headers = (headerRange?.values?.[0] ?? []).map((h) => String(h ?? '').trim());
    const existingIds = new Set<string>(
      (idRange?.values ?? [])
        .map((row) => String(row?.[0] ?? '').trim())
        .filter(Boolean)
    );
    tabInfo.set(tabName, { headers, existingIds });
  });

  const tabsUpdated: SheetMergeSummary['tabsUpdated'] = [];
  const nowIso = new Date().toISOString();

  // 4A. Merge MAPEL
  if (mapelTab && tabInfo.has(mapelTab)) {
    const info = tabInfo.get(mapelTab)!;
    const headers = info.headers.length > 0
      ? info.headers
      : ['MapelID', 'Kode', 'NamaMapel', 'Kategori', 'KKM', 'Jenjang', 'Kelas', 'Status'];
    // Check existing NamaMapel names if we want to avoid duplicate names
    const rowsToInsert: string[][] = [];
    allSubjects.forEach((subject, idx) => {
      const id = `MPL-ASAS-${String(idx + 1).padStart(3, '0')}`;
      if (info.existingIds.has(id)) return;
      const kode = subject
        .replace(/[^A-Za-z0-9 ]/g, '')
        .split(/\s+/)
        .map((w) => w.slice(0, 3).toUpperCase())
        .join('')
        .slice(0, 8) || `MPL${idx + 1}`;
      rowsToInsert.push(
        buildRowFromHeaders(headers, {
          MapelID: id,
          Kode: kode,
          NamaMapel: subject,
          Kategori: 'Wajib',
          KKM: 75,
          Jenjang: 'Paket A, Paket B, Paket C',
          Kelas: '4, 5, 6, 7, 8, 9, 10, 11, 12',
          Kelompok: 'Rombel Tambora',
          Status: 'Aktif',
        })
      );
    });
    const inserted = await appendRowsChunked(spreadsheetId, mapelTab, rowsToInsert, token);
    tabsUpdated.push({
      tabName: mapelTab,
      inserted,
      skippedExisting: allSubjects.length - rowsToInsert.length,
    });
  }

  // 4B. Merge UJIAN
  if (ujianTab && tabInfo.has(ujianTab)) {
    const info = tabInfo.get(ujianTab)!;
    const headers = info.headers;
    const rowsToInsert: string[][] = [];
    for (const ex of allExams) {
      if (info.existingIds.has(ex.id)) continue;
      const kelasStr = ex.targetKelas.map((k) => normalizeKelasAngka(k) || k).join(', ');
      const jenjang = getJenjangFromKelas(ex.targetKelas[0] || '4');
      rowsToInsert.push(
        buildRowFromHeaders(headers, {
          UjianID: ex.id,
          ExamID: ex.id,
          BankSoalID: `BS-${ex.id}`,
          NamaUjian: ex.subject,
          Subject: ex.subject,
          Mapel: ex.mapel,
          Kelas: kelasStr,
          Class: kelasStr,
          JenisUjian: ex.jenisUjian,
          Tanggal: ex.startDate.slice(0, 10),
          Date: ex.startDate,
          JamMulai: '08:00',
          JamSelesai: '12:00',
          Durasi: `${ex.durationMinutes} Menit`,
          Duration: ex.durationMinutes,
          DurasiMenit: ex.durationMinutes,
          Peserta: ex.targetKelas.join(', '),
          Proktor: 'Admin Rombel Tambora',
          JumlahSoal: qCountByExam.get(ex.id) ?? 0,
          AcakSoal: JSON.stringify(ex.shuffleConfig),
          ShuffleConfig: JSON.stringify(ex.shuffleConfig),
          AcakOpsi: ex.shuffleConfig.PG ? 'TRUE' : 'FALSE',
          TampilkanNilai: 'TRUE',
          Token: ex.pin,
          PIN: ex.pin,
          Status: ex.status,
          CreatedAt: nowIso,
          UpdatedAt: nowIso,
          KKM: ex.kkm,
          TahunAjaran: ex.tahunAjaran,
          Semester: ex.semester,
          Jenjang: jenjang,
          BatasPelanggaran: ex.maxViolations,
        })
      );
    }
    const inserted = await appendRowsChunked(spreadsheetId, ujianTab, rowsToInsert, token);
    tabsUpdated.push({
      tabName: ujianTab,
      inserted,
      skippedExisting: allExams.length - rowsToInsert.length,
    });
  }

  // 4C. Merge JADWAL_UJIAN
  if (jadwalUjianTab && tabInfo.has(jadwalUjianTab)) {
    const info = tabInfo.get(jadwalUjianTab)!;
    const headers = info.headers;
    const rowsToInsert: string[][] = [];
    for (const ex of allExams) {
      const jadwalId = `JDW-${ex.id}`;
      if (info.existingIds.has(jadwalId)) continue;
      const kelasStr = ex.targetKelas.map((k) => normalizeKelasAngka(k) || k).join(', ');
      rowsToInsert.push(
        buildRowFromHeaders(headers, {
          JadwalUjianID: jadwalId,
          UjianID: ex.id,
          NamaUjian: ex.subject,
          Mapel: ex.mapel,
          NamaMapel: ex.mapel,
          Kelas: kelasStr,
          NamaKelas: `Kelas ${kelasStr}`,
          Tanggal: ex.startDate.slice(0, 10),
          JamMulai: '08:00',
          JamSelesai: '12:00',
          Ruang: 'CBT Online SISTA',
          Proktor: 'Admin Rombel Tambora',
          Token: ex.pin,
          Status: ex.status,
          CreatedAt: nowIso,
          UpdatedAt: nowIso,
          BankSoalID: `BS-${ex.id}`,
          JenisUjian: ex.jenisUjian,
          Durasi: ex.durationMinutes,
          JumlahSoal: qCountByExam.get(ex.id) ?? 0,
          AcakSoal: ex.shuffleConfig.PG ? 'TRUE' : 'FALSE',
          AcakOpsi: ex.shuffleConfig.PG ? 'TRUE' : 'FALSE',
          TampilkanNilai: 'TRUE',
        })
      );
    }
    const inserted = await appendRowsChunked(spreadsheetId, jadwalUjianTab, rowsToInsert, token);
    tabsUpdated.push({
      tabName: jadwalUjianTab,
      inserted,
      skippedExisting: allExams.length - rowsToInsert.length,
    });
  }

  // 4D. Merge SOAL
  if (soalTab && tabInfo.has(soalTab)) {
    const info = tabInfo.get(soalTab)!;
    const headers = info.headers;
    const rowsToInsert: string[][] = [];
    for (const q of allQuestions) {
      if (info.existingIds.has(q.id)) continue;
      const ex = examMap.get(q.examId);
      const kelasStr = ex ? ex.targetKelas.join(', ') : '';
      const jenjang = ex ? getJenjangFromKelas(ex.targetKelas[0] || '4') : 'Paket A';
      const opts = Array.isArray(q.options) ? q.options.map(String) : [];
      const optJson = JSON.stringify(q.options ?? []);
      const keyStr =
        typeof q.correctAnswer === 'string'
          ? q.correctAnswer
          : JSON.stringify(q.correctAnswer ?? '');

      rowsToInsert.push(
        buildRowFromHeaders(headers, {
          DetailSoalID: q.id,
          QuestionID: q.id,
          SOAL_ID: q.id,
          UjianID: q.examId,
          ExamID: q.examId,
          BankSoalID: `BS-${q.examId}`,
          MataPelajaran: ex?.mapel ?? '',
          MAPEL_ID: ex?.mapel ?? '',
          Kelas: kelasStr,
          Jenjang: jenjang,
          NomorSoal: q.order,
          Pertanyaan: q.content,
          Content: q.content,
          LinkGambar: q.imageUrl,
          GambarIlustrasiUrl: q.imageUrl,
          GAMBAR_URL: q.imageUrl,
          TipeSoal: q.type,
          TIPE: q.type,
          Type: q.type,
          PilihanA: opts[0] ?? '',
          PilihanB: opts[1] ?? '',
          PilihanC: opts[2] ?? '',
          PilihanD: opts[3] ?? '',
          PilihanE: opts[4] ?? '',
          KunciJawaban: keyStr,
          CorrectAnswer: keyStr,
          Bobot: q.point,
          Point: q.point,
          CreatedAt: nowIso,
          UpdatedAt: nowIso,
          AcakOpsi: ex?.shuffleConfig.PG ? 'TRUE' : 'FALSE',
          StatusSoal: 'Aktif',
          OptionsJSON: optJson,
          Options: optJson,
          Semester: ex?.semester ?? 'Ganjil',
          IsRequired: q.isRequired ? 'TRUE' : 'FALSE',
        })
      );
    }
    const inserted = await appendRowsChunked(spreadsheetId, soalTab, rowsToInsert, token);
    tabsUpdated.push({
      tabName: soalTab,
      inserted,
      skippedExisting: allQuestions.length - rowsToInsert.length,
    });
  }

  // 4E. Merge HASIL_UJIAN
  if (hasilTab && tabInfo.has(hasilTab)) {
    const info = tabInfo.get(hasilTab)!;
    const headers = info.headers;
    const rowsToInsert: string[][] = [];
    for (const r of allResponses) {
      if (info.existingIds.has(r.id)) continue;
      const ex = examMap.get(r.examId);
      const kkm = ex?.kkm ?? 75;
      rowsToInsert.push(
        buildRowFromHeaders(headers, {
          HasilUjianID: r.id,
          ResponseID: r.id,
          UjianID: r.examId,
          NamaUjian: r.examSubject || ex?.subject || r.examId,
          SiswaID: r.userId,
          NISN: r.userId,
          NamaSiswa: r.userNama,
          Kelas: r.kelas,
          TotalSoal: qCountByExam.get(r.examId) ?? 0,
          Nilai: r.totalScore,
          NilaiMentah: r.autoScore,
          StatusTuntas: r.totalScore >= kkm ? 'Tuntas' : 'Belum Tuntas',
          WaktuSelesai: r.submitTime || r.startTime,
          CreatedAt: r.startTime,
          Pelanggaran: r.violationCount,
          JawabanDetailJSON: JSON.stringify(r.answers ?? {}),
        })
      );
    }
    const inserted = await appendRowsChunked(spreadsheetId, hasilTab, rowsToInsert, token);
    tabsUpdated.push({
      tabName: hasilTab,
      inserted,
      skippedExisting: allResponses.length - rowsToInsert.length,
    });
  }

  // 4F. Merge LOG_UJIAN
  if (logTab && tabInfo.has(logTab)) {
    const info = tabInfo.get(logTab)!;
    const headers = info.headers;
    const rowsToInsert: string[][] = [];
    for (const l of allLogs) {
      if (info.existingIds.has(l.id)) continue;
      const st = studentByNisn.get(l.userId.replace(/^0+/, ''));
      const kelas = st?.kelas || '';
      rowsToInsert.push(
        buildRowFromHeaders(headers, {
          LogUjianID: l.id,
          UjianID: l.examId,
          SiswaID: st?.id || l.userId,
          NISN: st?.nisn || l.userId,
          NamaSiswa: st?.nama || l.userId,
          Jenjang: kelas ? getJenjangFromKelas(kelas) : '',
          Kelas: kelas,
          Waktu: l.timestamp,
          Aktivitas: l.details,
          Pelanggaran: l.violationCount,
          Status: 'Tercatat',
          Keterangan: l.details,
        })
      );
    }
    const inserted = await appendRowsChunked(spreadsheetId, logTab, rowsToInsert, token);
    tabsUpdated.push({
      tabName: logTab,
      inserted,
      skippedExisting: allLogs.length - rowsToInsert.length,
    });
  }

  const totalInserted = tabsUpdated.reduce((sum, t) => sum + t.inserted, 0);
  const totalSkipped = tabsUpdated.reduce((sum, t) => sum + t.skippedExisting, 0);

  return {
    spreadsheetId,
    spreadsheetTitle,
    workbookFound,
    tabsUpdated,
    totalInserted,
    totalSkipped,
  };
}
