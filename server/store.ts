import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  ALL_CLASS_NUMBERS,
  normalizeKelasAngka,
  type AgendaOption,
  type AssessmentQuestion,
  type AssessmentRecord,
  type AssessorRecord,
  type BillingRecord,
  type CashLedgerRecord,
  type CbtConfig,
  type CbtExam,
  type CbtMonitorRow,
  type CbtQuestion,
  type CbtResponse,
  type CbtSanitizedQuestion,
  type ConnectionConfig,
  type ExpenseRecord,
  type FeeItemRecord,
  type FinanceOverviewPayload,
  type HistoricalSheetAssessment,
  type PaymentRecord,
  type SavingsTxRecord,
  type SheetCandidateRecord,
  type StudentRecord,
  type VoteRecord,
  type VotingAgenda,
} from '../src/shared/types.ts';
import { buildDefaultQuestionsForAgenda, calculateAssessmentSummary } from '../src/shared/rubric.ts';
import {
  fetchCbtTabsFromSpreadsheet,
  fetchSpreadsheetData,
  validateSpreadsheetId,
  type SheetStudentCredential,
} from './sheetsService.ts';
import { buildFinanceOverview, type FinanceStateOverlay } from './financeService.ts';
import {
  authenticateCbtStudent,
  buildSanitizedQuestionsForStudent,
  createCbtStudentSession,
  gradeCbtSubmission,
  importCbtExcelBase64,
  importCbtExcelBuffer,
  parseBatchQuestionsText,
} from './cbtService.ts';
import {
  getLocalAsasWorkbookStats,
  mergeCbtAndAsasToGoogleSheet,
  type SheetMergeSummary,
} from './googleSheetsMergeService.ts';
import {
  createSupabaseBridge,
  loadAllFromSupabase,
  testSupabaseConnection,
  validateSupabaseUrl,
} from './supabaseService.ts';
import {
  exportAuthSessions,
  getClaimedAdminHash,
  registerAuthPersistHook,
  restoreAuthSessions,
  setClaimedAdminHashFromStore,
  setSheetAdminUsers,
} from './authService.ts';

const RUNTIME_STATE_FILE = path.resolve(process.cwd(), '.sista-server-state.json');

const DEFAULT_SPREADSHEET_ID =
  process.env.DEFAULT_SPREADSHEET_ID?.trim() || '1hnVXY-ZoD__91QJD9257nKMpTefeq-n4MMCDNAaza7E';

interface ServerRuntimeState {
  spreadsheetId: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseConnected: boolean;
  supabaseError?: string;
  sheetError?: string;
  lastSheetSyncAt?: string;
  students: StudentRecord[];
  assessors: AssessorRecord[];
  historicalAssessments: HistoricalSheetAssessment[];
  sheetCandidates: SheetCandidateRecord[];
  agendas: VotingAgenda[];
  votes: VoteRecord[];
  assessments: AssessmentRecord[];
  // Finance (sheet + overlay)
  feeItems: FeeItemRecord[];
  sheetBillings: BillingRecord[];
  sheetPayments: PaymentRecord[];
  sheetSavings: SavingsTxRecord[];
  sheetCash: CashLedgerRecord[];
  sheetExpenses: ExpenseRecord[];
  financeOverlay: FinanceStateOverlay;
  // CBT (server-side student credentials + persisted exams/questions/responses)
  cbtStudentCredentials: SheetStudentCredential[];
  cbtConfig: CbtConfig;
  cbtExams: CbtExam[];
  cbtQuestions: CbtQuestion[];
  cbtResponses: CbtResponse[];
}

function createInitialNonAcademicAgenda(): VotingAgenda {
  const id = 'agenda-non-akademik-default';
  const now = new Date().toISOString();
  return {
    id,
    judul: 'Penilaian Non-Akademik Warga Belajar Semester Ganjil',
    deskripsi:
      'Penilaian 30 indikator berbasis aspek Kedisiplinan, Sikap & Perilaku, Partisipasi, Komitmen, Kemandirian, Interaksi Sosial, serta Perkembangan & Potensi pada skala 0-100 (kelipatan 5).',
    jenis: 'non_akademik',
    isOpen: true,
    targetKelas: [...ALL_CLASS_NUMBERS],
    requireStudentTarget: true,
    allowCustomVoter: true,
    periode: '2026/2027',
    createdAt: now,
    updatedAt: now,
    options: [],
    questions: buildDefaultQuestionsForAgenda(id),
  };
}

function createInitialCandidateVotingAgenda(): VotingAgenda {
  const id = 'agenda-evoting-kandidat-default';
  const now = new Date().toISOString();
  return {
    id,
    judul: 'Pemilihan Ketua & Pengurus (E-Voting Digital)',
    deskripsi:
      'Pemilihan kandidat ketua dan pengurus Rombongan Belajar Karang Taruna Kecamatan Tambora.',
    jenis: 'pemilihan_kandidat',
    isOpen: true,
    targetKelas: [...ALL_CLASS_NUMBERS],
    requireStudentTarget: false,
    allowCustomVoter: true,
    periode: '2026/2027',
    createdAt: now,
    updatedAt: now,
    options: [],
    questions: [],
  };
}

const DEFAULT_CBT_SUBJECTS = [
  'Pendidikan Agama dan Budi Pekerti',
  'Pendidikan Pancasila',
  'Bahasa Indonesia',
  'Matematika',
  'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
  'Bahasa Inggris',
  'Seni Budaya & Prakarya',
  'PJOK',
  'Informatika',
  'Keterampilan / Pemberdayaan',
];

const state: ServerRuntimeState = {
  spreadsheetId: DEFAULT_SPREADSHEET_ID,
  supabaseUrl: process.env.SUPABASE_URL?.trim() || '',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY?.trim() || '',
  supabaseConnected: false,
  students: [],
  assessors: [],
  historicalAssessments: [],
  sheetCandidates: [],
  agendas: [createInitialNonAcademicAgenda(), createInitialCandidateVotingAgenda()],
  votes: [],
  assessments: [],
  feeItems: [],
  sheetBillings: [],
  sheetPayments: [],
  sheetSavings: [],
  sheetCash: [],
  sheetExpenses: [],
  financeOverlay: {
    addedSavings: [],
    addedPayments: [],
    addedBillings: [],
    addedExpenses: [],
    addedCash: [],
  },
  cbtStudentCredentials: [],
  cbtConfig: {
    cbtSpreadsheetId: '',
    showExamResult: true,
    allowFullscreenStrict: true,
    maxViolationsDefault: 3,
    subjects: [...DEFAULT_CBT_SUBJECTS],
  },
  cbtExams: [],
  cbtQuestions: [],
  cbtResponses: [],
};

let activeSupabaseClient: SupabaseClient | null = null;
let initialBootPromise: Promise<void> | null = null;

function saveRuntimeStateToDisk(): void {
  try {
    const payload = {
      spreadsheetId: state.spreadsheetId,
      supabaseUrl: state.supabaseUrl,
      supabaseAnonKey: state.supabaseAnonKey,
      adminPasswordHash: getClaimedAdminHash(),
      sessions: exportAuthSessions(),
      agendas: state.agendas,
      votes: state.votes,
      assessments: state.assessments,
      financeOverlay: state.financeOverlay,
      cbtConfig: state.cbtConfig,
      cbtExams: state.cbtExams,
      cbtQuestions: state.cbtQuestions,
      cbtResponses: state.cbtResponses,
    };
    fs.writeFileSync(RUNTIME_STATE_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch (err) {
    console.error('Runtime state save warning:', err instanceof Error ? err.message : err);
  }
}

function loadRuntimeStateFromDisk(): void {
  try {
    if (!fs.existsSync(RUNTIME_STATE_FILE)) return;
    const raw = fs.readFileSync(RUNTIME_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<{
      spreadsheetId: string;
      supabaseUrl: string;
      supabaseAnonKey: string;
      adminPasswordHash: string;
      sessions: Array<{ token: string; createdAt: number; expiresAt: number }>;
      agendas: VotingAgenda[];
      votes: VoteRecord[];
      assessments: AssessmentRecord[];
      financeOverlay: FinanceStateOverlay;
      cbtConfig: CbtConfig;
      cbtExams: CbtExam[];
      cbtQuestions: CbtQuestion[];
      cbtResponses: CbtResponse[];
    }>;

    if (parsed.spreadsheetId) state.spreadsheetId = parsed.spreadsheetId;
    if (!state.supabaseUrl && parsed.supabaseUrl) state.supabaseUrl = parsed.supabaseUrl;
    if (!state.supabaseAnonKey && parsed.supabaseAnonKey) state.supabaseAnonKey = parsed.supabaseAnonKey;
    if (parsed.adminPasswordHash) setClaimedAdminHashFromStore(parsed.adminPasswordHash);
    if (parsed.sessions) restoreAuthSessions(parsed.sessions);
    if (Array.isArray(parsed.agendas) && parsed.agendas.length > 0) {
      state.agendas = parsed.agendas;
      if (!state.agendas.some((a) => a.jenis === 'pemilihan_kandidat')) {
        state.agendas.push(createInitialCandidateVotingAgenda());
      }
    }
    if (Array.isArray(parsed.votes)) state.votes = parsed.votes;
    if (Array.isArray(parsed.assessments)) state.assessments = parsed.assessments;
    if (parsed.financeOverlay) {
      state.financeOverlay = {
        addedSavings: Array.isArray(parsed.financeOverlay.addedSavings) ? parsed.financeOverlay.addedSavings : [],
        addedPayments: Array.isArray(parsed.financeOverlay.addedPayments) ? parsed.financeOverlay.addedPayments : [],
        addedBillings: Array.isArray(parsed.financeOverlay.addedBillings) ? parsed.financeOverlay.addedBillings : [],
        addedExpenses: Array.isArray(parsed.financeOverlay.addedExpenses) ? parsed.financeOverlay.addedExpenses : [],
        addedCash: Array.isArray(parsed.financeOverlay.addedCash) ? parsed.financeOverlay.addedCash : [],
      };
    }
    if (parsed.cbtConfig) {
      state.cbtConfig = {
        ...state.cbtConfig,
        ...parsed.cbtConfig,
        subjects:
          Array.isArray(parsed.cbtConfig.subjects) && parsed.cbtConfig.subjects.length > 0
            ? parsed.cbtConfig.subjects
            : state.cbtConfig.subjects,
      };
    }
    if (Array.isArray(parsed.cbtExams)) state.cbtExams = parsed.cbtExams;
    if (Array.isArray(parsed.cbtQuestions)) state.cbtQuestions = parsed.cbtQuestions;
    if (Array.isArray(parsed.cbtResponses)) state.cbtResponses = parsed.cbtResponses;
  } catch (err) {
    console.error('Runtime state load warning:', err instanceof Error ? err.message : err);
  }
}

registerAuthPersistHook(() => {
  saveRuntimeStateToDisk();
});

function getSupabaseClient(): SupabaseClient | null {
  if (state.supabaseUrl && state.supabaseAnonKey && state.supabaseConnected) {
    if (!activeSupabaseClient) {
      activeSupabaseClient = createSupabaseBridge(state.supabaseUrl, state.supabaseAnonKey);
    }
    return activeSupabaseClient;
  }
  return null;
}

export async function initializeStore(): Promise<void> {
  if (initialBootPromise) return initialBootPromise;
  initialBootPromise = (async () => {
    // 0. Restore persisted server-side runtime state (admin password hash, sessions, Supabase config, agendas)
    loadRuntimeStateFromDisk();

    // 1. Check env or persisted Supabase if configured
    if (state.supabaseUrl && state.supabaseAnonKey) {
      const check = await testSupabaseConnection(state.supabaseUrl, state.supabaseAnonKey);
      state.supabaseConnected = check.ok;
      state.supabaseError = check.error;
      if (check.ok) {
        activeSupabaseClient = createSupabaseBridge(state.supabaseUrl, state.supabaseAnonKey);
        const supaData = await loadAllFromSupabase(activeSupabaseClient);
        if (supaData.spreadsheetId) state.spreadsheetId = supaData.spreadsheetId;
        if (supaData.adminPasswordHash) setClaimedAdminHashFromStore(supaData.adminPasswordHash);
        if (supaData.agendas.length > 0) {
          state.agendas = supaData.agendas;
          if (!state.agendas.some((a) => a.jenis === 'pemilihan_kandidat')) {
            state.agendas.push(createInitialCandidateVotingAgenda());
          }
        }
        state.votes = supaData.votes;
        state.assessments = supaData.assessments;
        if (supaData.students.length > 0) state.students = supaData.students;
        if (supaData.assessors.length > 0) state.assessors = supaData.assessors;
        if (supaData.financeAddedSavings.length > 0) state.financeOverlay.addedSavings = supaData.financeAddedSavings;
        if (supaData.financeAddedPayments.length > 0) state.financeOverlay.addedPayments = supaData.financeAddedPayments;
        if (supaData.financeAddedBillings.length > 0) state.financeOverlay.addedBillings = supaData.financeAddedBillings;
        if (supaData.financeAddedExpenses.length > 0) state.financeOverlay.addedExpenses = supaData.financeAddedExpenses;
        if (supaData.cbtConfig) {
          state.cbtConfig = {
            ...state.cbtConfig,
            ...supaData.cbtConfig,
            subjects:
              supaData.cbtConfig.subjects && supaData.cbtConfig.subjects.length > 0
                ? supaData.cbtConfig.subjects
                : state.cbtConfig.subjects,
          };
        }
        if (supaData.cbtExams.length > 0) state.cbtExams = supaData.cbtExams;
        if (supaData.cbtQuestions.length > 0) state.cbtQuestions = supaData.cbtQuestions;
        if (supaData.cbtResponses.length > 0) state.cbtResponses = supaData.cbtResponses;
      }
    }

    // 2. Always sync live from active Google Spreadsheet on boot
    try {
      await syncFromSpreadsheet(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      state.sheetError = msg;
      console.error('Initial spreadsheet sync warning:', msg);
    }

    // 3. Auto-load ASAS GANJIL 2026 ok.xlsx from workspace if CBT exams are still empty
    const bundledAsasPath = path.resolve(process.cwd(), 'ASAS GANJIL 2026 ok.xlsx');
    if (state.cbtExams.length === 0 && fs.existsSync(bundledAsasPath)) {
      try {
        const buffer = fs.readFileSync(bundledAsasPath);
        const parsed = importCbtExcelBuffer({ buffer });
        mergeSheetCbtData(parsed.subjects, parsed.exams, parsed.questions);
        if (parsed.responses.length > 0 && state.cbtResponses.length === 0) {
          state.cbtResponses = parsed.responses;
        }
        console.log(
          `Auto-loaded ASAS GANJIL 2026 ok.xlsx: ${parsed.exams.length} ujian, ${parsed.questions.length} soal, ${parsed.responses.length} hasil.`
        );
      } catch (err) {
        console.error('Auto-load ASAS GANJIL 2026 ok.xlsx warning:', err instanceof Error ? err.message : err);
      }
    }

    saveRuntimeStateToDisk();
  })();
  return initialBootPromise;
}

function mergeSheetCbtData(
  incomingSubjects: string[],
  incomingExams: CbtExam[],
  incomingQuestions: CbtQuestion[]
) {
  if (incomingSubjects.length > 0) {
    state.cbtConfig.subjects = Array.from(new Set([...state.cbtConfig.subjects, ...incomingSubjects]));
  }
  for (const ex of incomingExams) {
    if (!state.cbtExams.some((e) => e.id === ex.id)) {
      state.cbtExams.push(ex);
    }
  }
  for (const q of incomingQuestions) {
    if (!state.cbtQuestions.some((existing) => existing.id === q.id)) {
      state.cbtQuestions.push(q);
    }
  }
}

export async function syncFromSpreadsheet(pushToSupabase = true): Promise<{
  studentsCount: number;
  assessorsCount: number;
  historicalCount: number;
  candidatesCount: number;
  syncedAt: string;
}> {
  let result;
  try {
    result = await fetchSpreadsheetData(state.spreadsheetId);
    state.sheetError = undefined;
  } catch (err) {
    state.sheetError = err instanceof Error ? err.message : 'Gagal membaca Google Spreadsheet.';
    throw err;
  }
  state.students = result.students;
  state.assessors = result.assessors;
  state.historicalAssessments = result.historicalAssessments;
  state.sheetCandidates = result.candidates;
  state.lastSheetSyncAt = result.syncedAt;
  state.feeItems = result.feeItems;
  state.sheetBillings = result.billings;
  state.sheetPayments = result.payments;
  state.sheetSavings = result.savings;
  state.sheetCash = result.cashLedger;
  state.sheetExpenses = result.expenses;
  state.cbtStudentCredentials = result.studentCredentials;
  setSheetAdminUsers(result.adminCredentials);

  mergeSheetCbtData(result.cbtSubjects, result.cbtExams, result.cbtQuestions);

  if (state.cbtConfig.cbtSpreadsheetId) {
    try {
      const extCbt = await fetchCbtTabsFromSpreadsheet(state.cbtConfig.cbtSpreadsheetId);
      mergeSheetCbtData(extCbt.subjects, extCbt.exams, extCbt.questions);
      for (const sc of extCbt.studentCredentials) {
        if (!state.cbtStudentCredentials.some((x) => x.userId === sc.userId)) {
          state.cbtStudentCredentials.push(sc);
        }
      }
    } catch (err) {
      console.error('External CBT spreadsheet sync warning:', err instanceof Error ? err.message : err);
    }
  }

  // If Spreadsheet has real candidates in Kandidat / E_VOTING tab, populate candidate agenda if its options are still empty
  if (result.candidates.length > 0) {
    const existingCandAgenda = state.agendas.find((a) => a.jenis === 'pemilihan_kandidat');
    const targetAgendaId = existingCandAgenda?.id ?? 'agenda-evoting-kandidat-default';
    if (!existingCandAgenda || existingCandAgenda.options.length === 0) {
      await upsertAgenda({
        id: targetAgendaId,
        judul: existingCandAgenda?.judul ?? 'Pemilihan Ketua & Pengurus (E-Voting Digital)',
        deskripsi:
          existingCandAgenda?.deskripsi ??
          'Pemilihan kandidat ketua dan pengurus Rombongan Belajar Karang Taruna Kecamatan Tambora.',
        jenis: 'pemilihan_kandidat',
        isOpen: existingCandAgenda?.isOpen ?? true,
        targetKelas: existingCandAgenda?.targetKelas ?? [...ALL_CLASS_NUMBERS],
        requireStudentTarget: false,
        allowCustomVoter: true,
        periode: existingCandAgenda?.periode ?? '2026/2027',
        options: result.candidates.map((c, idx) => ({
          id: c.id,
          agendaId: targetAgendaId,
          urutan: c.urutan || idx + 1,
          judul: c.judul,
          subjudul: c.subjudul,
          deskripsi: c.deskripsi,
          visi: c.visi,
          misi: c.misi,
          fotoUrl: c.fotoUrl,
        })),
      });
    }
  }

  const client = getSupabaseClient();
  if (client && pushToSupabase) {
    await client.from('sista_settings').upsert({
      id: 'default',
      spreadsheet_id: state.spreadsheetId,
      admin_password_hash: getClaimedAdminHash(),
      updated_at: result.syncedAt,
    });

    if (result.students.length > 0) {
      const rows = result.students.map((s) => ({
        id: s.id,
        no_pdkt: s.noPdkt,
        nisn: s.nisn,
        nama: s.nama,
        kelas: s.kelas,
        jenjang: s.jenjang,
        jenis_kelamin: s.jenisKelamin,
        kelompok_belajar: s.kelompokBelajar,
        kelurahan: s.kelurahan,
        pas_foto: s.pasFoto,
        status: s.status,
        synced_at: result.syncedAt,
      }));
      await client.from('sista_students').upsert(rows, { onConflict: 'id' });
    }

    if (result.assessors.length > 0) {
      const rows = result.assessors.map((a) => ({
        id: a.id,
        nama: a.nama,
        peran: a.peran,
        jabatan: a.jabatan,
        status: a.status,
        synced_at: result.syncedAt,
      }));
      await client.from('sista_assessors').upsert(rows, { onConflict: 'id' });
    }
  }

  return {
    studentsCount: result.students.length,
    assessorsCount: result.assessors.length,
    historicalCount: result.historicalAssessments.length,
    candidatesCount: result.candidates.length,
    syncedAt: result.syncedAt,
  };
}

export function getPublicConfig(includeAdminSecrets = false): ConnectionConfig {
  return {
    spreadsheetId: state.spreadsheetId,
    supabaseUrl: state.supabaseUrl,
    supabaseAnonKey: includeAdminSecrets ? state.supabaseAnonKey : '',
    supabaseConnected: state.supabaseConnected,
    supabaseError: state.supabaseError,
    sheetError: state.sheetError,
    lastSheetSyncAt: state.lastSheetSyncAt,
  };
}

export async function persistClaimedAdminHash(hash: string): Promise<void> {
  saveRuntimeStateToDisk();
  const client = getSupabaseClient();
  if (client) {
    await client.from('sista_settings').upsert({
      id: 'default',
      spreadsheet_id: state.spreadsheetId,
      admin_password_hash: hash,
      updated_at: new Date().toISOString(),
    });
  }
}

export async function updateConnectionConfig(input: {
  spreadsheetId?: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
}): Promise<ConnectionConfig> {
  if (typeof input.spreadsheetId === 'string' && input.spreadsheetId.trim()) {
    state.spreadsheetId = validateSpreadsheetId(input.spreadsheetId);
  }

  const nextUrl = typeof input.supabaseUrl === 'string' ? validateSupabaseUrl(input.supabaseUrl) : state.supabaseUrl;
  const nextKey = typeof input.supabaseAnonKey === 'string' ? input.supabaseAnonKey.trim() : state.supabaseAnonKey;

  state.supabaseUrl = nextUrl;
  state.supabaseAnonKey = nextKey;
  activeSupabaseClient = null;

  if (nextUrl && nextKey) {
    const check = await testSupabaseConnection(nextUrl, nextKey);
    state.supabaseConnected = check.ok;
    state.supabaseError = check.error;
    if (check.ok) {
      activeSupabaseClient = createSupabaseBridge(nextUrl, nextKey);
      const supaData = await loadAllFromSupabase(activeSupabaseClient);
      if (supaData.adminPasswordHash) setClaimedAdminHashFromStore(supaData.adminPasswordHash);
      if (supaData.agendas.length > 0) {
        state.agendas = supaData.agendas;
      } else {
        for (const ag of state.agendas) {
          await upsertAgenda(ag);
        }
      }
      state.votes = supaData.votes;
      state.assessments = supaData.assessments;
      await syncFromSpreadsheet(true);
    }
  } else {
    state.supabaseConnected = false;
    state.supabaseError = nextUrl || nextKey ? 'URL dan Anon Key Supabase harus diisi lengkap.' : undefined;
  }

  if (typeof input.spreadsheetId === 'string' && input.spreadsheetId.trim()) {
    await syncFromSpreadsheet(true);
  }

  saveRuntimeStateToDisk();
  return getPublicConfig(true);
}

export async function getBootstrapState(isAdmin = false): Promise<{
  config: ConnectionConfig;
  students: StudentRecord[];
  assessors: AssessorRecord[];
  agendas: VotingAgenda[];
  votes: VoteRecord[];
  assessments: AssessmentRecord[];
  historicalAssessments: HistoricalSheetAssessment[];
  sheetCandidates: SheetCandidateRecord[];
}> {
  await initializeStore();

  const client = getSupabaseClient();
  if (client) {
    try {
      const supaData = await loadAllFromSupabase(client);
      if (supaData.adminPasswordHash) setClaimedAdminHashFromStore(supaData.adminPasswordHash);
      if (supaData.agendas.length > 0) {
        state.agendas = supaData.agendas;
        if (!state.agendas.some((a) => a.jenis === 'pemilihan_kandidat')) {
          state.agendas.push(createInitialCandidateVotingAgenda());
        }
      }
      state.votes = supaData.votes;
      state.assessments = supaData.assessments;
      if (supaData.students.length > 0) state.students = supaData.students;
      if (supaData.assessors.length > 0) state.assessors = supaData.assessors;
    } catch (err) {
      console.error('Supabase refresh warning:', err instanceof Error ? err.message : err);
    }
  }

  return {
    config: getPublicConfig(isAdmin),
    students: state.students,
    assessors: state.assessors,
    agendas: isAdmin ? state.agendas : state.agendas.filter((a) => a.isOpen),
    votes: state.votes,
    assessments: state.assessments,
    historicalAssessments: isAdmin ? state.historicalAssessments : [],
    sheetCandidates: isAdmin ? state.sheetCandidates : [],
  };
}

export async function upsertAgenda(agendaInput: Partial<VotingAgenda> & { judul: string; jenis: VotingAgenda['jenis'] }): Promise<VotingAgenda> {
  const now = new Date().toISOString();
  const id = agendaInput.id?.trim() || `agenda-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const existing = state.agendas.find((a) => a.id === id);

  let questions: AssessmentQuestion[] = agendaInput.questions ?? existing?.questions ?? [];
  if (agendaInput.jenis === 'non_akademik' && questions.length === 0) {
    questions = buildDefaultQuestionsForAgenda(id);
  }

  const options: AgendaOption[] = (agendaInput.options ?? existing?.options ?? []).map((opt, idx) => ({
    id: opt.id?.trim() || `${id}-opt-${idx + 1}-${Date.now()}`,
    agendaId: id,
    urutan: opt.urutan ?? idx + 1,
    judul: opt.judul.trim(),
    subjudul: (opt.subjudul ?? '').trim(),
    deskripsi: (opt.deskripsi ?? '').trim(),
    visi: (opt.visi ?? '').trim(),
    misi: (opt.misi ?? '').trim(),
    fotoUrl: (opt.fotoUrl ?? '').trim(),
  }));

  const agenda: VotingAgenda = {
    id,
    judul: agendaInput.judul.trim(),
    deskripsi: (agendaInput.deskripsi ?? existing?.deskripsi ?? '').trim(),
    jenis: agendaInput.jenis,
    isOpen: agendaInput.isOpen ?? existing?.isOpen ?? true,
    targetKelas:
      agendaInput.targetKelas && agendaInput.targetKelas.length > 0
        ? agendaInput.targetKelas
        : existing?.targetKelas ?? [...ALL_CLASS_NUMBERS],
    requireStudentTarget:
      agendaInput.requireStudentTarget ??
      (agendaInput.jenis === 'non_akademik' ? true : existing?.requireStudentTarget ?? false),
    allowCustomVoter: agendaInput.allowCustomVoter ?? existing?.allowCustomVoter ?? true,
    periode: (agendaInput.periode ?? existing?.periode ?? '2026/2027').trim(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    options,
    questions,
  };

  const client = getSupabaseClient();
  if (client) {
    const { error: agErr } = await client.from('sista_agendas').upsert({
      id: agenda.id,
      judul: agenda.judul,
      deskripsi: agenda.deskripsi,
      jenis: agenda.jenis,
      is_open: agenda.isOpen,
      target_kelas: agenda.targetKelas,
      require_student_target: agenda.requireStudentTarget,
      allow_custom_voter: agenda.allowCustomVoter,
      periode: agenda.periode,
      created_at: agenda.createdAt,
      updated_at: agenda.updatedAt,
    });
    if (agErr) throw new Error(agErr.message);

    // Replace options cleanly
    await client.from('sista_agenda_options').delete().eq('agenda_id', agenda.id);
    if (agenda.options.length > 0) {
      const { error: optErr } = await client.from('sista_agenda_options').insert(
        agenda.options.map((o) => ({
          id: o.id,
          agenda_id: agenda.id,
          urutan: o.urutan,
          judul: o.judul,
          subjudul: o.subjudul,
          deskripsi: o.deskripsi,
          visi: o.visi,
          misi: o.misi,
          foto_url: o.fotoUrl,
        }))
      );
      if (optErr) throw new Error(optErr.message);
    }

    // Replace questions cleanly if non_akademik
    if (agenda.jenis === 'non_akademik') {
      await client.from('sista_assessment_questions').delete().eq('agenda_id', agenda.id);
      if (agenda.questions.length > 0) {
        const { error: qErr } = await client.from('sista_assessment_questions').insert(
          agenda.questions.map((q) => ({
            id: q.id || `${agenda.id}-q-${q.nomor}`,
            agenda_id: agenda.id,
            nomor: q.nomor,
            aspek: q.aspek,
            pertanyaan: q.pertanyaan,
            aktif: q.aktif,
          }))
        );
        if (qErr) throw new Error(qErr.message);
      }
    }
  }

  const idx = state.agendas.findIndex((a) => a.id === agenda.id);
  if (idx >= 0) {
    state.agendas[idx] = agenda;
  } else {
    state.agendas.push(agenda);
  }
  saveRuntimeStateToDisk();
  return agenda;
}

export async function toggleAgendaOpen(agendaId: string, isOpen: boolean): Promise<VotingAgenda> {
  const found = state.agendas.find((a) => a.id === agendaId);
  if (!found) throw new Error('Agenda tidak ditemukan.');
  found.isOpen = isOpen;
  found.updatedAt = new Date().toISOString();

  const client = getSupabaseClient();
  if (client) {
    const { error } = await client
      .from('sista_agendas')
      .update({ is_open: isOpen, updated_at: found.updatedAt })
      .eq('id', agendaId);
    if (error) throw new Error(error.message);
  }
  saveRuntimeStateToDisk();
  return found;
}

export async function deleteAgenda(agendaId: string): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('sista_agendas').delete().eq('id', agendaId);
    if (error) throw new Error(error.message);
  }
  state.agendas = state.agendas.filter((a) => a.id !== agendaId);
  state.votes = state.votes.filter((v) => v.agendaId !== agendaId);
  state.assessments = state.assessments.filter((a) => a.agendaId !== agendaId);
  saveRuntimeStateToDisk();
}

export async function submitVote(input: {
  agendaId: string;
  pemilihNama: string;
  pemilihPeran?: string;
  kelas?: string;
  siswaId?: string;
  siswaNama?: string;
  optionId?: string;
  optionLabel?: string;
  sikap?: VoteRecord['sikap'];
  alasan?: string;
}): Promise<VoteRecord> {
  const agenda = state.agendas.find((a) => a.id === input.agendaId);
  if (!agenda) throw new Error('Agenda E-Voting tidak ditemukan.');
  if (!agenda.isOpen) throw new Error('Bilik untuk agenda ini sedang ditutup oleh Admin.');

  const cleanVoter = input.pemilihNama.trim();
  if (!cleanVoter) throw new Error('Nama pemilih wajib diisi.');

  const cleanSiswaId = (input.siswaId ?? '').trim();
  const cleanKelas = (input.kelas ?? '').trim();

  // Duplicate check: same voter (or same student target) in the same agenda
  const duplicate = state.votes.find((v) => {
    if (v.agendaId !== agenda.id) return false;
    if (cleanSiswaId && v.siswaId && v.siswaId === cleanSiswaId) return true;
    return v.pemilihNama.toLowerCase() === cleanVoter.toLowerCase() && v.kelas === cleanKelas;
  });
  if (duplicate) {
    throw new Error('Pemilih ini sudah tercatat memberikan suara pada agenda ini.');
  }

  const record: VoteRecord = {
    id: `vote-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    agendaId: agenda.id,
    pemilihNama: cleanVoter,
    pemilihPeran: (input.pemilihPeran ?? 'Warga Belajar').trim(),
    kelas: cleanKelas,
    siswaId: cleanSiswaId,
    siswaNama: (input.siswaNama ?? '').trim(),
    optionId: (input.optionId ?? '').trim(),
    optionLabel: (input.optionLabel ?? '').trim(),
    sikap: input.sikap ?? '',
    alasan: (input.alasan ?? '').trim(),
    createdAt: new Date().toISOString(),
  };

  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('sista_votes').insert({
      id: record.id,
      agenda_id: record.agendaId,
      pemilih_nama: record.pemilihNama,
      pemilih_peran: record.pemilihPeran,
      kelas: record.kelas,
      siswa_id: record.siswaId,
      siswa_nama: record.siswaNama,
      option_id: record.optionId,
      option_label: record.optionLabel,
      sikap: record.sikap,
      alasan: record.alasan,
      created_at: record.createdAt,
    });
    if (error) throw new Error(error.message);
  }

  state.votes.unshift(record);
  saveRuntimeStateToDisk();
  return record;
}

export async function submitAssessment(input: {
  agendaId: string;
  penilaiNama: string;
  kelas: string;
  siswaId: string;
  siswaNama: string;
  scores: Record<string, number>;
  catatanPembinaan?: string;
}): Promise<AssessmentRecord> {
  const agenda = state.agendas.find((a) => a.id === input.agendaId);
  if (!agenda) throw new Error('Agenda penilaian tidak ditemukan.');
  if (!agenda.isOpen) throw new Error('Bilik penilaian untuk agenda ini sedang ditutup oleh Admin.');

  const penilaiNama = input.penilaiNama.trim();
  const kelas = input.kelas.trim();
  const siswaId = input.siswaId.trim();
  const siswaNama = input.siswaNama.trim();

  if (!penilaiNama || !kelas || !siswaId || !siswaNama) {
    throw new Error('Nama penilai, kelas, dan siswa target wajib dilengkapi.');
  }

  // Duplicate check: same assessor + same student + same agenda
  const duplicate = state.assessments.find(
    (a) =>
      a.agendaId === agenda.id &&
      a.penilaiNama.toLowerCase() === penilaiNama.toLowerCase() &&
      a.siswaId === siswaId
  );
  if (duplicate) {
    throw new Error(`Siswa ${siswaNama} sudah dinilai oleh ${penilaiNama} pada agenda ini.`);
  }

  // Validate each score is 0..100 step 5
  const sanitizedScores: Record<string, number> = {};
  for (const [k, v] of Object.entries(input.scores ?? {})) {
    const num = Number(v);
    if (!Number.isFinite(num) || num < 0 || num > 100 || num % 5 !== 0) {
      throw new Error(`Skor pertanyaan ${k} harus kelipatan 5 antara 0 sampai 100.`);
    }
    sanitizedScores[k] = num;
  }

  const questions =
    agenda.questions.length > 0 ? agenda.questions : buildDefaultQuestionsForAgenda(agenda.id);
  const summary = calculateAssessmentSummary(sanitizedScores, questions);
  if (summary.answeredCount === 0) {
    throw new Error('Minimal satu pertanyaan penilaian harus diberi skor.');
  }

  const record: AssessmentRecord = {
    id: `assess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    agendaId: agenda.id,
    penilaiNama,
    kelas,
    siswaId,
    siswaNama,
    scores: sanitizedScores,
    jumlahPertanyaan: summary.answeredCount,
    nilaiRataRata: summary.average,
    nilaiPredikatAngka: summary.predikat.score,
    predikatLabel: summary.predikat.label,
    catatanPembinaan: (input.catatanPembinaan ?? '').trim(),
    createdAt: new Date().toISOString(),
  };

  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('sista_assessments').insert({
      id: record.id,
      agenda_id: record.agendaId,
      penilai_nama: record.penilaiNama,
      kelas: record.kelas,
      siswa_id: record.siswaId,
      siswa_nama: record.siswaNama,
      scores_json: record.scores,
      jumlah_pertanyaan: record.jumlahPertanyaan,
      nilai_rata_rata: record.nilaiRataRata,
      nilai_predikat_angka: record.nilaiPredikatAngka,
      predikat_label: record.predikatLabel,
      catatan_pembinaan: record.catatanPembinaan,
      created_at: record.createdAt,
    });
    if (error) {
      if (error.code === '23505') {
        throw new Error(`Siswa ${siswaNama} sudah dinilai oleh ${penilaiNama} pada agenda ini.`);
      }
      throw new Error(error.message);
    }
  }

  state.assessments.unshift(record);
  saveRuntimeStateToDisk();
  return record;
}

export async function deleteAssessmentRecord(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('sista_assessments').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }
  state.assessments = state.assessments.filter((a) => a.id !== id);
  saveRuntimeStateToDisk();
}

export async function deleteVoteRecord(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('sista_votes').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }
  state.votes = state.votes.filter((v) => v.id !== id);
  saveRuntimeStateToDisk();
}

export async function resetAgendaVotes(agendaId: string): Promise<void> {
  const found = state.agendas.find((a) => a.id === agendaId);
  if (!found) throw new Error('Agenda tidak ditemukan.');

  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('sista_votes').delete().eq('agenda_id', agendaId);
    if (error) throw new Error(error.message);
  }
  state.votes = state.votes.filter((v) => v.agendaId !== agendaId);
  saveRuntimeStateToDisk();
}

// ============================================================================
// FINANCE & SAVINGS OPERATIONS (Spreadsheet + Supabase/Runtime Persistence)
// ============================================================================

async function persistFinanceTxToSupabase(
  id: string,
  txType: 'SAVINGS' | 'PAYMENT' | 'BILLING' | 'EXPENSE',
  payload: unknown
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.from('sista_finance_transactions').upsert({
      id,
      tx_type: txType,
      payload_json: payload,
      created_at: new Date().toISOString(),
    });
  } catch {
    // Graceful fallback if optional table not yet created in Supabase
  }
}

export async function getFinanceOverview(): Promise<FinanceOverviewPayload> {
  await initializeStore();
  return buildFinanceOverview({
    students: state.students,
    feeItems: state.feeItems,
    sheetBillings: state.sheetBillings,
    sheetPayments: state.sheetPayments,
    sheetSavings: state.sheetSavings,
    sheetCash: state.sheetCash,
    sheetExpenses: state.sheetExpenses,
    overlay: state.financeOverlay,
  });
}

export async function recordSavingsTransaction(input: {
  siswaId: string;
  jenis: 'SETOR' | 'TARIK';
  nominal: number;
  keterangan?: string;
  petugasId?: string;
}): Promise<SavingsTxRecord> {
  await initializeStore();
  const nominal = Math.round(Number(input.nominal) || 0);
  if (nominal <= 0) throw new Error('Nominal transaksi tabungan harus lebih dari 0.');

  const overview = await getFinanceOverview();
  const studentSummary = overview.studentSummaries.find(
    (s) => s.siswaId === input.siswaId || s.nisn === input.siswaId || s.noPdkt === input.siswaId
  );
  if (!studentSummary) throw new Error('Data siswa tidak ditemukan.');

  if (input.jenis === 'TARIK' && nominal > studentSummary.saldoTabungan) {
    throw new Error(
      `Saldo tabungan ${studentSummary.nama} tidak mencukupi (Saldo saat ini Rp ${studentSummary.saldoTabungan.toLocaleString('id-ID')}).`
    );
  }

  const saldoSebelumnya = studentSummary.saldoTabungan;
  const saldoAkhir = input.jenis === 'SETOR' ? saldoSebelumnya + nominal : saldoSebelumnya - nominal;
  const nowDate = new Date().toISOString().slice(0, 10);

  const tx: SavingsTxRecord = {
    id: `TAB-LOC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    siswaId: studentSummary.siswaId,
    nisn: studentSummary.nisn,
    namaSiswa: studentSummary.nama,
    kelas: studentSummary.kelas,
    tanggal: nowDate,
    jenis: input.jenis,
    debit: input.jenis === 'SETOR' ? nominal : 0,
    kredit: input.jenis === 'TARIK' ? nominal : 0,
    saldoSebelumnya,
    saldoAkhir,
    petugasId: (input.petugasId ?? 'admin').trim() || 'admin',
    keterangan: (input.keterangan ?? (input.jenis === 'SETOR' ? 'Setor Tabungan' : 'Tarik Tabungan')).trim(),
    status: 'SUKSES',
    source: 'local',
  };

  state.financeOverlay.addedSavings.unshift(tx);
  await persistFinanceTxToSupabase(tx.id, 'SAVINGS', tx);
  saveRuntimeStateToDisk();
  return tx;
}

export async function recordBillingPayment(input: {
  tagihanId: string;
  nominal: number;
  metodePembayaran?: string;
  catatan?: string;
}): Promise<PaymentRecord> {
  await initializeStore();
  const nominal = Math.round(Number(input.nominal) || 0);
  if (nominal <= 0) throw new Error('Nominal pembayaran harus lebih dari 0.');

  const overview = await getFinanceOverview();
  const billing = overview.billings.find((b) => b.id === input.tagihanId);
  if (!billing) throw new Error('Data tagihan tidak ditemukan.');
  if (billing.sisaTagihan <= 0) throw new Error('Tagihan ini sudah lunas.');
  if (nominal > billing.sisaTagihan) {
    throw new Error(`Nominal melebihi sisa tagihan (Sisa Rp ${billing.sisaTagihan.toLocaleString('id-ID')}).`);
  }

  const metode = (input.metodePembayaran ?? 'TUNAI').trim().toUpperCase();
  if (metode === 'TABUNGAN') {
    await recordSavingsTransaction({
      siswaId: billing.noPdkt || billing.namaSiswa,
      jenis: 'TARIK',
      nominal,
      keterangan: `Potong Tabungan untuk ${billing.namaBiaya} [${billing.id}]`,
      petugasId: 'admin',
    });
  }

  const nowDate = new Date().toISOString().slice(0, 10);
  const payment: PaymentRecord = {
    id: `BAY-LOC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    tagihanId: billing.id,
    invoiceId: `INV-${Date.now().toString().slice(-6)}`,
    siswaId: billing.noPdkt,
    namaSiswa: billing.namaSiswa,
    kelas: billing.kelas,
    tanggal: nowDate,
    metodePembayaran: metode,
    nominal,
    status: 'PAID',
    catatan: (input.catatan ?? `Pembayaran ${billing.namaBiaya}`).trim(),
    source: 'local',
  };

  const cashEntry: CashLedgerRecord = {
    id: `KM-LOC-${Date.now()}`,
    tanggal: nowDate,
    kategori: billing.namaBiaya,
    jenis: 'MASUK',
    masuk: nominal,
    keluar: 0,
    nominal,
    keterangan: `Pembayaran ${billing.namaBiaya} - ${billing.namaSiswa} (${billing.kelas})`,
    petugas: 'Admin SISTA',
    referensi: payment.id,
    status: 'LUNAS',
    source: 'local',
  };

  state.financeOverlay.addedPayments.unshift(payment);
  state.financeOverlay.addedCash.unshift(cashEntry);
  await persistFinanceTxToSupabase(payment.id, 'PAYMENT', payment);
  saveRuntimeStateToDisk();
  return payment;
}

export async function createBillingRecord(input: {
  siswaId: string;
  namaBiaya: string;
  kodeBiaya?: string;
  nominal: number;
  diskon?: number;
  tahunAjaran?: string;
  semester?: string;
  jatuhTempo?: string;
  keterangan?: string;
}): Promise<BillingRecord> {
  await initializeStore();
  const nominal = Math.round(Number(input.nominal) || 0);
  const diskon = Math.max(0, Math.round(Number(input.diskon) || 0));
  if (nominal <= 0 || !input.namaBiaya.trim()) {
    throw new Error('Nama biaya dan nominal tagihan wajib diisi.');
  }

  const student = state.students.find(
    (s) => s.noPdkt === input.siswaId || s.nisn === input.siswaId || s.id === input.siswaId
  );
  if (!student) throw new Error('Siswa tidak ditemukan.');

  const nowDate = new Date().toISOString().slice(0, 10);
  const net = Math.max(0, nominal - diskon);
  const billing: BillingRecord = {
    id: `TAG-LOC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    noPdkt: student.noPdkt || student.id,
    namaSiswa: student.nama,
    kelas: student.kelas,
    kodeBiaya: (input.kodeBiaya ?? 'CUSTOM').trim(),
    namaBiaya: input.namaBiaya.trim(),
    tahunAjaran: (input.tahunAjaran ?? '2026/2027').trim(),
    semester: (input.semester ?? 'Ganjil').trim(),
    tanggalTagihan: nowDate,
    jatuhTempo: (input.jatuhTempo ?? nowDate).trim(),
    nominal,
    diskon,
    totalBayar: 0,
    sisaTagihan: net,
    status: net === 0 ? 'LUNAS' : 'BELUM LUNAS',
    keterangan: (input.keterangan ?? '').trim(),
    source: 'local',
  };

  state.financeOverlay.addedBillings.unshift(billing);
  await persistFinanceTxToSupabase(billing.id, 'BILLING', billing);
  saveRuntimeStateToDisk();
  return billing;
}

export async function recordExpenseTransaction(input: {
  kategori: string;
  namaPengeluaran: string;
  nominal: number;
  penerima?: string;
  metodePembayaran?: string;
  keterangan?: string;
}): Promise<ExpenseRecord> {
  await initializeStore();
  const nominal = Math.round(Number(input.nominal) || 0);
  if (nominal <= 0 || !input.namaPengeluaran.trim()) {
    throw new Error('Nama pengeluaran dan nominal harus valid.');
  }

  const nowDate = new Date().toISOString().slice(0, 10);
  const expense: ExpenseRecord = {
    id: `EXP-LOC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    tanggal: nowDate,
    kategori: (input.kategori || 'Operasional').trim(),
    namaPengeluaran: input.namaPengeluaran.trim(),
    nominal,
    penerima: (input.penerima ?? '-').trim(),
    metodePembayaran: (input.metodePembayaran ?? 'TUNAI').trim(),
    petugasId: 'admin',
    keterangan: (input.keterangan ?? '').trim(),
    status: 'SELESAI',
    source: 'local',
  };

  const cashOut: CashLedgerRecord = {
    id: `KK-LOC-${Date.now()}`,
    tanggal: nowDate,
    kategori: expense.kategori,
    jenis: 'KELUAR',
    masuk: 0,
    keluar: nominal,
    nominal,
    keterangan: `${expense.namaPengeluaran}${expense.penerima && expense.penerima !== '-' ? ` (${expense.penerima})` : ''}`,
    petugas: 'Admin SISTA',
    referensi: expense.id,
    status: 'LUNAS',
    source: 'local',
  };

  state.financeOverlay.addedExpenses.unshift(expense);
  state.financeOverlay.addedCash.unshift(cashOut);
  await persistFinanceTxToSupabase(expense.id, 'EXPENSE', expense);
  saveRuntimeStateToDisk();
  return expense;
}

// ============================================================================
// MODUL UJIAN ONLINE (CBT) SISTA
// ============================================================================

async function syncCbtToSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.from('sista_cbt_settings').upsert({
      id: 'default',
      cbt_spreadsheet_id: state.cbtConfig.cbtSpreadsheetId,
      show_exam_result: state.cbtConfig.showExamResult,
      allow_fullscreen_strict: state.cbtConfig.allowFullscreenStrict,
      max_violations_default: state.cbtConfig.maxViolationsDefault,
      subjects_json: state.cbtConfig.subjects,
      updated_at: new Date().toISOString(),
    });
  } catch {
    // Ignore if user hasn't executed the new CBT SQL tables yet
  }
}

async function upsertCbtExamToSupabase(exam: CbtExam): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.from('sista_cbt_exams').upsert({
      id: exam.id,
      subject: exam.subject,
      mapel: exam.mapel,
      target_kelas: exam.targetKelas,
      jenis_ujian: exam.jenisUjian,
      start_date: exam.startDate,
      end_date: exam.endDate,
      duration_minutes: exam.durationMinutes,
      pin: exam.pin,
      status: exam.status,
      shuffle_config: exam.shuffleConfig,
      kkm: exam.kkm,
      tahun_ajaran: exam.tahunAjaran,
      semester: exam.semester,
      max_violations: exam.maxViolations,
      source: exam.source ?? 'local',
      updated_at: new Date().toISOString(),
    });
  } catch {
    // Ignore optional schema lag
  }
}

async function upsertCbtQuestionToSupabase(q: CbtQuestion): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.from('sista_cbt_questions').upsert({
      id: q.id,
      exam_id: q.examId,
      type: q.type,
      content: q.content,
      image_url: q.imageUrl,
      options_json: q.options,
      correct_answer_json: q.correctAnswer,
      is_required: q.isRequired,
      point: q.point,
      sort_order: q.order,
    });
  } catch {
    // Ignore optional schema lag
  }
}

async function upsertCbtResponseToSupabase(r: CbtResponse): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.from('sista_cbt_responses').upsert({
      id: r.id,
      user_id: r.userId,
      user_nama: r.userNama,
      kelas: r.kelas,
      exam_id: r.examId,
      exam_subject: r.examSubject,
      answers_json: r.answers,
      essay_grades_json: r.essayGrades,
      auto_score: r.autoScore,
      total_score: r.totalScore,
      start_time: r.startTime,
      submit_time: r.submitTime || null,
      status: r.status,
      violation_count: r.violationCount,
      violation_logs_json: r.violationLogs,
    });
  } catch {
    // Ignore optional schema lag
  }
}

export async function getCbtPublicInfo() {
  await initializeStore();
  return {
    activeExamCount: state.cbtExams.filter((e) => e.status === 'Aktif').length,
    showExamResult: state.cbtConfig.showExamResult,
    allowFullscreenStrict: state.cbtConfig.allowFullscreenStrict,
    studentAccountsCount: state.cbtStudentCredentials.length,
  };
}

export async function loginStudentCbt(input: {
  userInput: string;
  password: string;
  pin: string;
}) {
  await initializeStore();
  const auth = authenticateCbtStudent({
    userInput: input.userInput,
    password: input.password,
    pin: input.pin,
    studentCredentials: state.cbtStudentCredentials,
    students: state.students,
    exams: state.cbtExams,
  });

  const token = createCbtStudentSession({
    userId: auth.userId,
    userNama: auth.userNama,
    kelas: auth.kelas,
    examId: auth.exam.id,
  });

  const existingResp = state.cbtResponses.find(
    (r) => r.userId === auth.userId && r.examId === auth.exam.id
  );

  if (existingResp?.status === 'Curang') {
    throw new Error(
      'AKSES DITOLAK: Anda didiskualifikasi pada ujian ini karena melebihi batas pelanggaran. Hubungi Pengawas untuk membuka kunci (Unlock).'
    );
  }

  const viewResultsOnly = existingResp?.status === 'Completed' || auth.exam.status === 'Completed';

  return {
    token,
    userId: auth.userId,
    userNama: auth.userNama,
    kelas: auth.kelas,
    exam: auth.exam,
    viewResultsOnly,
    showExamResult: state.cbtConfig.showExamResult,
    allowFullscreenStrict: state.cbtConfig.allowFullscreenStrict,
    response: existingResp
      ? {
          id: existingResp.id,
          totalScore: state.cbtConfig.showExamResult ? existingResp.totalScore : 0,
          autoScore: state.cbtConfig.showExamResult ? existingResp.autoScore : 0,
          status: existingResp.status,
          startTime: existingResp.startTime,
          submitTime: existingResp.submitTime,
          violationCount: existingResp.violationCount,
          hasEssay: state.cbtQuestions.some((q) => q.examId === auth.exam.id && q.type === 'Esai'),
        }
      : null,
  };
}

export async function getStudentCbtQuestions(params: {
  userId: string;
  userNama: string;
  kelas: string;
  examId: string;
}): Promise<{
  exam: CbtExam;
  questions: CbtSanitizedQuestion[];
  savedAnswers: Record<string, unknown>;
  startTime: string;
  violationCount: number;
  responseId: string;
}> {
  await initializeStore();
  const exam = state.cbtExams.find((e) => e.id === params.examId);
  if (!exam) throw new Error('Ujian tidak ditemukan.');

  let resp = state.cbtResponses.find(
    (r) => r.userId === params.userId && r.examId === params.examId
  );

  if (resp?.status === 'Completed') {
    throw new Error('Anda sudah menyelesaikan ujian ini.');
  }
  if (resp?.status === 'Curang') {
    throw new Error('AKSES DITOLAK: Anda didiskualifikasi karena pelanggaran. Minta Pengawas melakukan Unlock.');
  }

  if (!resp) {
    resp = {
      id: `RESP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: params.userId,
      userNama: params.userNama,
      kelas: params.kelas,
      examId: exam.id,
      examSubject: exam.subject,
      answers: {},
      essayGrades: {},
      autoScore: 0,
      totalScore: 0,
      startTime: new Date().toISOString(),
      submitTime: '',
      status: 'In Progress',
      violationCount: 0,
      violationLogs: [],
    };
    state.cbtResponses.unshift(resp);
    await upsertCbtResponseToSupabase(resp);
    saveRuntimeStateToDisk();
  }

  const examQuestions = state.cbtQuestions.filter((q) => q.examId === exam.id);
  const sanitized = buildSanitizedQuestionsForStudent(examQuestions, exam.shuffleConfig);

  return {
    exam,
    questions: sanitized,
    savedAnswers: resp.answers,
    startTime: resp.startTime,
    violationCount: resp.violationCount,
    responseId: resp.id,
  };
}

export async function syncStudentCbtProgress(params: {
  userId: string;
  examId: string;
  answers: Record<string, unknown>;
}): Promise<{ ok: boolean; status: CbtResponse['status']; violationCount: number }> {
  await initializeStore();
  const resp = state.cbtResponses.find(
    (r) => r.userId === params.userId && r.examId === params.examId
  );
  if (!resp) throw new Error('Sesi jawaban belum dimulai.');
  if (resp.status === 'Curang') throw new Error('Ujian terkunci karena pelanggaran.');
  if (resp.status === 'Completed') throw new Error('Ujian sudah selesai.');

  resp.answers = { ...resp.answers, ...params.answers };
  await upsertCbtResponseToSupabase(resp);
  saveRuntimeStateToDisk();
  return { ok: true, status: resp.status, violationCount: resp.violationCount };
}

export async function logStudentCbtViolation(params: {
  userId: string;
  examId: string;
  details: string;
}): Promise<{ violationCount: number; maxViolations: number; disqualified: boolean }> {
  await initializeStore();
  const exam = state.cbtExams.find((e) => e.id === params.examId);
  const resp = state.cbtResponses.find(
    (r) => r.userId === params.userId && r.examId === params.examId
  );
  if (!resp) throw new Error('Sesi ujian tidak ditemukan.');
  if (resp.status === 'Completed') {
    return {
      violationCount: resp.violationCount,
      maxViolations: exam?.maxViolations ?? 3,
      disqualified: false,
    };
  }

  resp.violationCount += 1;
  resp.violationLogs.push({
    timestamp: new Date().toISOString(),
    details: params.details.slice(0, 200),
  });
  const maxViol = exam?.maxViolations ?? state.cbtConfig.maxViolationsDefault ?? 3;
  const disqualified = resp.violationCount >= maxViol;
  if (disqualified) {
    resp.status = 'Curang';
  }

  await upsertCbtResponseToSupabase(resp);
  saveRuntimeStateToDisk();
  return { violationCount: resp.violationCount, maxViolations: maxViol, disqualified };
}

export async function submitStudentCbt(params: {
  userId: string;
  examId: string;
  answers: Record<string, unknown>;
  forceFinish?: boolean;
}): Promise<{
  response: CbtResponse;
  showExamResult: boolean;
  hasEssay: boolean;
}> {
  await initializeStore();
  const exam = state.cbtExams.find((e) => e.id === params.examId);
  if (!exam) throw new Error('Ujian tidak ditemukan.');
  const resp = state.cbtResponses.find(
    (r) => r.userId === params.userId && r.examId === params.examId
  );
  if (!resp) throw new Error('Sesi ujian belum ditemukan.');
  if (resp.status === 'Curang' && !params.forceFinish) {
    throw new Error('Tidak dapat mengirim karena akun terkunci pelanggaran.');
  }

  resp.answers = { ...resp.answers, ...params.answers };
  const examQuestions = state.cbtQuestions.filter((q) => q.examId === exam.id);
  const { autoScore, totalScore } = gradeCbtSubmission(examQuestions, resp.answers, resp.essayGrades);

  resp.autoScore = autoScore;
  resp.totalScore = totalScore;
  resp.status = 'Completed';
  resp.submitTime = new Date().toISOString();

  await upsertCbtResponseToSupabase(resp);
  saveRuntimeStateToDisk();

  return {
    response: {
      ...resp,
      autoScore: state.cbtConfig.showExamResult ? resp.autoScore : 0,
      totalScore: state.cbtConfig.showExamResult ? resp.totalScore : 0,
    },
    showExamResult: state.cbtConfig.showExamResult,
    hasEssay: examQuestions.some((q) => q.type === 'Esai'),
  };
}

export async function getCbtAdminOverview() {
  await initializeStore();
  const qCountByExam = new Map<string, number>();
  for (const q of state.cbtQuestions) {
    qCountByExam.set(q.examId, (qCountByExam.get(q.examId) ?? 0) + 1);
  }
  return {
    config: state.cbtConfig,
    activeSpreadsheetId: state.spreadsheetId,
    asasWorkbook: getLocalAsasWorkbookStats(),
    exams: state.cbtExams.map((ex) => ({
      ...ex,
      questionCount: qCountByExam.get(ex.id) ?? 0,
    })),
    responsesCount: state.cbtResponses.length,
    totalQuestionsCount: state.cbtQuestions.length,
    studentAccountsCount: state.cbtStudentCredentials.length,
  };
}

export async function upsertCbtExam(input: Partial<CbtExam> & { subject: string }): Promise<CbtExam> {
  await initializeStore();
  const id = input.id?.trim() || `EXM-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  const existing = state.cbtExams.find((e) => e.id === id);
  const targetKelas =
    Array.isArray(input.targetKelas) && input.targetKelas.length > 0
      ? Array.from(new Set(input.targetKelas.map((k) => normalizeKelasAngka(k) || k)))
      : existing?.targetKelas ?? [...ALL_CLASS_NUMBERS];

  const exam: CbtExam = {
    id,
    subject: input.subject.trim(),
    mapel: (input.mapel ?? input.subject).trim(),
    targetKelas,
    jenisUjian: (input.jenisUjian ?? existing?.jenisUjian ?? 'Penilaian Harian').trim(),
    startDate: input.startDate || existing?.startDate || new Date().toISOString(),
    endDate: input.endDate || existing?.endDate || new Date(Date.now() + 7 * 86400000).toISOString(),
    durationMinutes: Math.max(5, Number(input.durationMinutes ?? existing?.durationMinutes ?? 60)),
    pin: (input.pin ?? existing?.pin ?? String(Math.floor(100000 + Math.random() * 900000))).trim(),
    status: input.status ?? existing?.status ?? 'Aktif',
    shuffleConfig: input.shuffleConfig ?? existing?.shuffleConfig ?? {
      PG: false,
      PG_KOMPLEKS: false,
      BS: false,
      JODOH: false,
      Esai: false,
    },
    kkm: Number(input.kkm ?? existing?.kkm ?? 75),
    tahunAjaran: (input.tahunAjaran ?? existing?.tahunAjaran ?? '2026/2027').trim(),
    semester: (input.semester ?? existing?.semester ?? 'Ganjil').trim(),
    maxViolations: Math.max(1, Number(input.maxViolations ?? existing?.maxViolations ?? state.cbtConfig.maxViolationsDefault)),
    source: existing?.source ?? 'local',
  };

  if (exam.mapel && !state.cbtConfig.subjects.includes(exam.mapel)) {
    state.cbtConfig.subjects.push(exam.mapel);
  }

  const idx = state.cbtExams.findIndex((e) => e.id === id);
  if (idx >= 0) state.cbtExams[idx] = exam;
  else state.cbtExams.unshift(exam);

  await upsertCbtExamToSupabase(exam);
  saveRuntimeStateToDisk();
  return {
    ...exam,
    questionCount: state.cbtQuestions.filter((q) => q.examId === exam.id).length,
  };
}

export async function toggleCbtExamStatus(examId: string, status: CbtExam['status']): Promise<CbtExam> {
  await initializeStore();
  const exam = state.cbtExams.find((e) => e.id === examId);
  if (!exam) throw new Error('Ujian tidak ditemukan.');
  exam.status = status;
  await upsertCbtExamToSupabase(exam);
  saveRuntimeStateToDisk();
  return exam;
}

export async function deleteCbtExam(examId: string): Promise<void> {
  await initializeStore();
  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('sista_cbt_exams').delete().eq('id', examId);
    } catch {
      // ignore
    }
  }
  state.cbtExams = state.cbtExams.filter((e) => e.id !== examId);
  state.cbtQuestions = state.cbtQuestions.filter((q) => q.examId !== examId);
  state.cbtResponses = state.cbtResponses.filter((r) => r.examId !== examId);
  saveRuntimeStateToDisk();
}

export async function getCbtExamQuestionsAdmin(examId: string): Promise<CbtQuestion[]> {
  await initializeStore();
  return state.cbtQuestions
    .filter((q) => q.examId === examId)
    .sort((a, b) => a.order - b.order);
}

export async function upsertCbtQuestion(input: Partial<CbtQuestion> & { examId: string; type: CbtQuestion['type']; content: string }): Promise<CbtQuestion> {
  await initializeStore();
  const exam = state.cbtExams.find((e) => e.id === input.examId);
  if (!exam) throw new Error('Ujian tujuan tidak ditemukan.');

  const id = input.id?.trim() || `Q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const existing = state.cbtQuestions.find((q) => q.id === id);
  const currentMaxOrder = state.cbtQuestions
    .filter((q) => q.examId === input.examId)
    .reduce((m, q) => Math.max(m, q.order), 0);

  const q: CbtQuestion = {
    id,
    examId: input.examId,
    type: input.type,
    content: input.content.trim(),
    imageUrl: (input.imageUrl ?? '').trim(),
    options: input.options ?? [],
    correctAnswer: input.correctAnswer ?? '',
    isRequired: input.isRequired ?? true,
    point: Math.max(0.5, Number(input.point ?? 1) || 1),
    order: input.order ?? existing?.order ?? currentMaxOrder + 1,
  };

  const idx = state.cbtQuestions.findIndex((item) => item.id === id);
  if (idx >= 0) state.cbtQuestions[idx] = q;
  else state.cbtQuestions.push(q);

  await upsertCbtQuestionToSupabase(q);
  saveRuntimeStateToDisk();
  return q;
}

export async function batchCreateCbtQuestions(examId: string, rawText: string): Promise<CbtQuestion[]> {
  await initializeStore();
  const exam = state.cbtExams.find((e) => e.id === examId);
  if (!exam) throw new Error('Ujian tidak ditemukan.');
  const parsed = parseBatchQuestionsText(rawText, examId);
  if (parsed.length === 0) {
    throw new Error('Format teks soal tidak dikenali. Gunakan format "1. Pertanyaan", "A. Pilihan", "Jawaban: B".');
  }

  let nextOrder = state.cbtQuestions
    .filter((q) => q.examId === examId)
    .reduce((m, q) => Math.max(m, q.order), 0);

  for (const q of parsed) {
    q.order = ++nextOrder;
    state.cbtQuestions.push(q);
    await upsertCbtQuestionToSupabase(q);
  }
  saveRuntimeStateToDisk();
  return parsed;
}

export async function copyCbtQuestions(sourceExamId: string, targetExamId: string): Promise<number> {
  await initializeStore();
  const sourceQuestions = state.cbtQuestions.filter((q) => q.examId === sourceExamId);
  if (sourceQuestions.length === 0) throw new Error('Ujian sumber belum memiliki soal.');

  let nextOrder = state.cbtQuestions
    .filter((q) => q.examId === targetExamId)
    .reduce((m, q) => Math.max(m, q.order), 0);

  for (const src of sourceQuestions) {
    const clone: CbtQuestion = {
      ...src,
      id: `Q-CPY-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      examId: targetExamId,
      order: ++nextOrder,
    };
    state.cbtQuestions.push(clone);
    await upsertCbtQuestionToSupabase(clone);
  }
  saveRuntimeStateToDisk();
  return sourceQuestions.length;
}

export async function importCbtExcelData(params: {
  base64: string;
  targetExamId?: string;
}): Promise<{ examsAdded: number; questionsAdded: number; responsesAdded: number }> {
  await initializeStore();
  const parsed = importCbtExcelBase64(params);
  let examsAdded = 0;
  let questionsAdded = 0;
  let responsesAdded = 0;

  for (const s of parsed.subjects) {
    if (s && !state.cbtConfig.subjects.includes(s)) state.cbtConfig.subjects.push(s);
  }

  for (const ex of parsed.exams) {
    if (!state.cbtExams.some((e) => e.id === ex.id)) {
      state.cbtExams.push(ex);
      await upsertCbtExamToSupabase(ex);
      examsAdded++;
    }
  }

  for (const q of parsed.questions) {
    if (!state.cbtQuestions.some((existing) => existing.id === q.id && existing.examId === q.examId)) {
      state.cbtQuestions.push(q);
      await upsertCbtQuestionToSupabase(q);
      questionsAdded++;
    }
  }

  for (const resp of parsed.responses) {
    if (!state.cbtResponses.some((r) => r.id === resp.id)) {
      state.cbtResponses.push(resp);
      responsesAdded++;
    }
  }

  saveRuntimeStateToDisk();
  return { examsAdded, questionsAdded, responsesAdded };
}

export async function deleteCbtQuestion(questionId: string): Promise<void> {
  await initializeStore();
  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('sista_cbt_questions').delete().eq('id', questionId);
    } catch {
      // ignore
    }
  }
  state.cbtQuestions = state.cbtQuestions.filter((q) => q.id !== questionId);
  saveRuntimeStateToDisk();
}

export async function bulkDeleteCbtQuestions(questionIds: string[]): Promise<void> {
  await initializeStore();
  const idSet = new Set(questionIds);
  const client = getSupabaseClient();
  if (client && questionIds.length > 0) {
    try {
      await client.from('sista_cbt_questions').delete().in('id', questionIds);
    } catch {
      // ignore
    }
  }
  state.cbtQuestions = state.cbtQuestions.filter((q) => !idSet.has(q.id));
  saveRuntimeStateToDisk();
}

export async function getCbtMonitorData(examId: string): Promise<{
  exam: CbtExam;
  rows: CbtMonitorRow[];
  responses: CbtResponse[];
}> {
  await initializeStore();
  const exam = state.cbtExams.find((e) => e.id === examId);
  if (!exam) throw new Error('Ujian tidak ditemukan.');

  const examQuestions = state.cbtQuestions.filter((q) => q.examId === examId);
  const essayIds = examQuestions.filter((q) => q.type === 'Esai').map((q) => q.id);
  const targetStudents = state.students.filter(
    (s) => exam.targetKelas.length === 0 || exam.targetKelas.includes(s.kelas)
  );

  const examResponses = state.cbtResponses.filter((r) => r.examId === examId);
  const respByKey = new Map<string, CbtResponse>();
  for (const r of examResponses) {
    respByKey.set(r.userId.toLowerCase(), r);
    respByKey.set(r.userNama.toLowerCase(), r);
  }

  const rows: CbtMonitorRow[] = targetStudents.map((s) => {
    const resp =
      respByKey.get((s.nisn || '').toLowerCase()) ||
      respByKey.get((s.noPdkt || '').toLowerCase()) ||
      respByKey.get(s.id.toLowerCase()) ||
      respByKey.get(s.nama.toLowerCase());

    let monitorStatus: CbtMonitorRow['monitorStatus'] = 'Belum Login';
    if (resp) {
      if (resp.status === 'Curang') monitorStatus = 'Curang';
      else if (resp.status === 'Completed') monitorStatus = 'Selesai';
      else monitorStatus = Object.keys(resp.answers).length > 0 ? 'Mengerjakan' : 'Sudah Login';
    }

    const hasUngradedEssay =
      Boolean(resp) &&
      essayIds.some((qid) => resp!.answers[qid] !== undefined && resp!.essayGrades[qid] === undefined);

    return {
      userId: s.nisn || s.noPdkt || s.id,
      nisn: s.nisn,
      nama: s.nama,
      kelas: s.kelas,
      pasFoto: s.pasFoto,
      monitorStatus,
      responseId: resp?.id,
      score: resp?.totalScore ?? 0,
      violationCount: resp?.violationCount ?? 0,
      startTime: resp?.startTime,
      submitTime: resp?.submitTime,
      answeredCount: resp ? Object.keys(resp.answers).length : 0,
      totalQuestions: examQuestions.length,
      hasUngradedEssay,
    };
  });

  return { exam, rows, responses: examResponses };
}

export async function unlockCbtResponse(responseId: string): Promise<void> {
  await initializeStore();
  const resp = state.cbtResponses.find((r) => r.id === responseId);
  if (!resp) throw new Error('Data pengerjaan tidak ditemukan.');
  resp.status = 'In Progress';
  resp.violationCount = 0;
  await upsertCbtResponseToSupabase(resp);
  saveRuntimeStateToDisk();
}

export async function resetCbtResponse(responseId: string): Promise<void> {
  await initializeStore();
  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('sista_cbt_responses').delete().eq('id', responseId);
    } catch {
      // ignore
    }
  }
  state.cbtResponses = state.cbtResponses.filter((r) => r.id !== responseId);
  saveRuntimeStateToDisk();
}

export async function bulkUnlockCbtExam(examId: string): Promise<number> {
  await initializeStore();
  let count = 0;
  for (const r of state.cbtResponses) {
    if (r.examId === examId && r.status === 'Curang') {
      r.status = 'In Progress';
      r.violationCount = 0;
      await upsertCbtResponseToSupabase(r);
      count++;
    }
  }
  saveRuntimeStateToDisk();
  return count;
}

export async function bulkResetCbtExam(examId: string): Promise<number> {
  await initializeStore();
  const before = state.cbtResponses.length;
  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('sista_cbt_responses').delete().eq('exam_id', examId);
    } catch {
      // ignore
    }
  }
  state.cbtResponses = state.cbtResponses.filter((r) => r.examId !== examId);
  saveRuntimeStateToDisk();
  return before - state.cbtResponses.length;
}

export async function saveEssayGrades(
  responseId: string,
  essayGrades: Record<string, number>
): Promise<CbtResponse> {
  await initializeStore();
  const resp = state.cbtResponses.find((r) => r.id === responseId);
  if (!resp) throw new Error('Data pengerjaan siswa tidak ditemukan.');
  const examQuestions = state.cbtQuestions.filter((q) => q.examId === resp.examId);
  resp.essayGrades = { ...resp.essayGrades, ...essayGrades };
  const graded = gradeCbtSubmission(examQuestions, resp.answers, resp.essayGrades);
  resp.autoScore = graded.autoScore;
  resp.totalScore = graded.totalScore;
  await upsertCbtResponseToSupabase(resp);
  saveRuntimeStateToDisk();
  return resp;
}

export async function getCbtResponseDetails(responseId: string): Promise<{
  response: CbtResponse;
  exam: CbtExam | null;
  questions: CbtQuestion[];
}> {
  await initializeStore();
  const response = state.cbtResponses.find((r) => r.id === responseId);
  if (!response) throw new Error('Data pengerjaan tidak ditemukan.');
  const exam = state.cbtExams.find((e) => e.id === response.examId) ?? null;
  const questions = state.cbtQuestions
    .filter((q) => q.examId === response.examId)
    .sort((a, b) => a.order - b.order);
  return { response, exam, questions };
}

export async function updateCbtConfig(input: Partial<CbtConfig>): Promise<CbtConfig> {
  await initializeStore();
  if (typeof input.cbtSpreadsheetId === 'string') {
    const trimmed = input.cbtSpreadsheetId.trim();
    state.cbtConfig.cbtSpreadsheetId = trimmed ? validateSpreadsheetId(trimmed) : '';
  }
  if (typeof input.showExamResult === 'boolean') {
    state.cbtConfig.showExamResult = input.showExamResult;
  }
  if (typeof input.allowFullscreenStrict === 'boolean') {
    state.cbtConfig.allowFullscreenStrict = input.allowFullscreenStrict;
  }
  if (typeof input.maxViolationsDefault === 'number') {
    state.cbtConfig.maxViolationsDefault = Math.max(1, Math.min(20, input.maxViolationsDefault));
  }
  if (Array.isArray(input.subjects)) {
    state.cbtConfig.subjects = Array.from(new Set(input.subjects.map((s) => s.trim()).filter(Boolean)));
  }

  if (state.cbtConfig.cbtSpreadsheetId) {
    const ext = await fetchCbtTabsFromSpreadsheet(state.cbtConfig.cbtSpreadsheetId);
    mergeSheetCbtData(ext.subjects, ext.exams, ext.questions);
    for (const sc of ext.studentCredentials) {
      if (!state.cbtStudentCredentials.some((x) => x.userId === sc.userId)) {
        state.cbtStudentCredentials.push(sc);
      }
    }
  }

  await syncCbtToSupabase();
  saveRuntimeStateToDisk();
  return state.cbtConfig;
}

export async function mergeAsasWorkbookToSpreadsheet(
  googleAccessToken: string,
  targetSpreadsheetId?: string
): Promise<SheetMergeSummary> {
  await initializeStore();
  const spreadsheetId = targetSpreadsheetId?.trim() || state.spreadsheetId;
  return mergeCbtAndAsasToGoogleSheet({
    spreadsheetId,
    googleAccessToken,
    appExams: state.cbtExams,
    appQuestions: state.cbtQuestions,
    appResponses: state.cbtResponses,
    appSubjects: state.cbtConfig.subjects,
    students: state.students,
  });
}

// Keep unused createClient import referenced safely if needed
export type { SupabaseClient };
export { createClient };

