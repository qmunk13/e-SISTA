import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AgendaOption,
  AssessmentQuestion,
  AssessmentRecord,
  AssessorRecord,
  BillingRecord,
  CashLedgerRecord,
  CbtConfig,
  CbtExam,
  CbtQuestion,
  CbtResponse,
  ExpenseRecord,
  PaymentRecord,
  SavingsTxRecord,
  StudentRecord,
  VoteRecord,
  VotingAgenda,
} from '../src/shared/types.ts';

export function validateSupabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Format URL Supabase tidak valid.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('URL Supabase harus menggunakan protokol https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error('Host URL Supabase tidak diizinkan.');
  }
  return trimmed;
}

export function createSupabaseBridge(url: string, anonKey: string): SupabaseClient {
  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function testSupabaseConnection(
  url: string,
  anonKey: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const cleanUrl = validateSupabaseUrl(url);
    if (!cleanUrl || !anonKey.trim()) {
      return { ok: false, error: 'URL dan Anon Key Supabase wajib diisi.' };
    }
    const client = createSupabaseBridge(cleanUrl, anonKey.trim());
    const { error } = await client.from('sista_agendas').select('id').limit(1);
    if (error) {
      if (error.message.includes('relation') || error.code === '42P01' || error.message.includes('schema cache')) {
        return {
          ok: false,
          error: 'Terhubung ke Supabase, tetapi tabel SISTA belum dibuat. Silakan salin dan jalankan Skrip SQL di SQL Editor Supabase terlebih dahulu.',
        };
      }
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal menghubungi Supabase.' };
  }
}

export async function loadAllFromSupabase(client: SupabaseClient): Promise<{
  spreadsheetId?: string;
  adminPasswordHash?: string;
  students: StudentRecord[];
  assessors: AssessorRecord[];
  agendas: VotingAgenda[];
  votes: VoteRecord[];
  assessments: AssessmentRecord[];
  financeAddedSavings: SavingsTxRecord[];
  financeAddedPayments: PaymentRecord[];
  financeAddedBillings: BillingRecord[];
  financeAddedExpenses: ExpenseRecord[];
  financeAddedCash: CashLedgerRecord[];
  cbtConfig?: Partial<CbtConfig>;
  cbtExams: CbtExam[];
  cbtQuestions: CbtQuestion[];
  cbtResponses: CbtResponse[];
}> {
  const [
    settingsRes,
    studentsRes,
    assessorsRes,
    agendasRes,
    optionsRes,
    questionsRes,
    votesRes,
    assessmentsRes,
    financeRes,
    cbtSettingsRes,
    cbtExamsRes,
    cbtQuestionsRes,
    cbtResponsesRes,
  ] = await Promise.all([
    client.from('sista_settings').select('*').eq('id', 'default').maybeSingle(),
    client.from('sista_students').select('*').order('kelas', { ascending: true }).order('nama', { ascending: true }),
    client.from('sista_assessors').select('*').order('nama', { ascending: true }),
    client.from('sista_agendas').select('*').order('created_at', { ascending: true }),
    client.from('sista_agenda_options').select('*').order('urutan', { ascending: true }),
    client.from('sista_assessment_questions').select('*').order('nomor', { ascending: true }),
    client.from('sista_votes').select('*').order('created_at', { ascending: false }),
    client.from('sista_assessments').select('*').order('created_at', { ascending: false }),
    client.from('sista_finance_transactions').select('*').order('created_at', { ascending: false }),
    client.from('sista_cbt_settings').select('*').eq('id', 'default').maybeSingle(),
    client.from('sista_cbt_exams').select('*').order('updated_at', { ascending: false }),
    client.from('sista_cbt_questions').select('*').order('sort_order', { ascending: true }),
    client.from('sista_cbt_responses').select('*').order('start_time', { ascending: false }),
  ]);

  if (agendasRes.error) throw new Error(agendasRes.error.message);

  const students: StudentRecord[] = (studentsRes.data ?? []).map((row) => ({
    id: String(row.id),
    noPdkt: String(row.no_pdkt ?? ''),
    nisn: String(row.nisn ?? ''),
    nama: String(row.nama),
    kelas: String(row.kelas),
    jenjang: row.jenjang,
    jenisKelamin: String(row.jenis_kelamin ?? ''),
    kelompokBelajar: String(row.kelompok_belajar ?? ''),
    kelurahan: String(row.kelurahan ?? ''),
    pasFoto: String(row.pas_foto ?? ''),
    status: String(row.status ?? 'Aktif'),
  }));

  const assessors: AssessorRecord[] = (assessorsRes.data ?? []).map((row) => ({
    id: String(row.id),
    nama: String(row.nama),
    peran: String(row.peran ?? 'Tutor / Pengurus'),
    jabatan: String(row.jabatan ?? ''),
    status: String(row.status ?? 'Aktif'),
  }));

  const optionsByAgenda = new Map<string, AgendaOption[]>();
  for (const row of optionsRes.data ?? []) {
    const agendaId = String(row.agenda_id);
    const list = optionsByAgenda.get(agendaId) ?? [];
    list.push({
      id: String(row.id),
      agendaId,
      urutan: Number(row.urutan ?? 1),
      judul: String(row.judul),
      subjudul: String(row.subjudul ?? ''),
      deskripsi: String(row.deskripsi ?? ''),
      visi: String(row.visi ?? ''),
      misi: String(row.misi ?? ''),
      fotoUrl: String(row.foto_url ?? ''),
    });
    optionsByAgenda.set(agendaId, list);
  }

  const questionsByAgenda = new Map<string, AssessmentQuestion[]>();
  for (const row of questionsRes.data ?? []) {
    const agendaId = String(row.agenda_id);
    const list = questionsByAgenda.get(agendaId) ?? [];
    list.push({
      id: String(row.id),
      agendaId,
      nomor: Number(row.nomor),
      aspek: String(row.aspek),
      pertanyaan: String(row.pertanyaan),
      aktif: Boolean(row.aktif ?? true),
    });
    questionsByAgenda.set(agendaId, list);
  }

  const agendas: VotingAgenda[] = (agendasRes.data ?? []).map((row) => {
    const id = String(row.id);
    return {
      id,
      judul: String(row.judul),
      deskripsi: String(row.deskripsi ?? ''),
      jenis: row.jenis,
      isOpen: Boolean(row.is_open),
      targetKelas: Array.isArray(row.target_kelas) ? row.target_kelas.map(String) : ['4', '5', '6', '7', '8', '9', '10', '11', '12'],
      requireStudentTarget: Boolean(row.require_student_target),
      allowCustomVoter: Boolean(row.allow_custom_voter ?? true),
      periode: String(row.periode ?? '2026/2027'),
      createdAt: String(row.created_at ?? new Date().toISOString()),
      updatedAt: String(row.updated_at ?? new Date().toISOString()),
      options: optionsByAgenda.get(id) ?? [],
      questions: questionsByAgenda.get(id) ?? [],
    };
  });

  const votes: VoteRecord[] = (votesRes.data ?? []).map((row) => ({
    id: String(row.id),
    agendaId: String(row.agenda_id),
    pemilihNama: String(row.pemilih_nama),
    pemilihPeran: String(row.pemilih_peran ?? 'Warga Belajar'),
    kelas: String(row.kelas ?? ''),
    siswaId: String(row.siswa_id ?? ''),
    siswaNama: String(row.siswa_nama ?? ''),
    optionId: String(row.option_id ?? ''),
    optionLabel: String(row.option_label ?? ''),
    sikap: (row.sikap ?? '') as VoteRecord['sikap'],
    alasan: String(row.alasan ?? ''),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  }));

  const assessments: AssessmentRecord[] = (assessmentsRes.data ?? []).map((row) => ({
    id: String(row.id),
    agendaId: String(row.agenda_id),
    penilaiNama: String(row.penilai_nama),
    kelas: String(row.kelas),
    siswaId: String(row.siswa_id),
    siswaNama: String(row.siswa_nama),
    scores: (row.scores_json ?? {}) as Record<string, number>,
    jumlahPertanyaan: Number(row.jumlah_pertanyaan ?? 30),
    nilaiRataRata: Number(row.nilai_rata_rata ?? 0),
    nilaiPredikatAngka: Number(row.nilai_predikat_angka ?? 0),
    predikatLabel: String(row.predikat_label ?? ''),
    catatanPembinaan: String(row.catatan_pembinaan ?? ''),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  }));

  const financeAddedSavings: SavingsTxRecord[] = [];
  const financeAddedPayments: PaymentRecord[] = [];
  const financeAddedBillings: BillingRecord[] = [];
  const financeAddedExpenses: ExpenseRecord[] = [];
  const financeAddedCash: CashLedgerRecord[] = [];

  if (!financeRes.error && Array.isArray(financeRes.data)) {
    for (const row of financeRes.data) {
      const payload = row.payload_json as Record<string, unknown> | undefined;
      if (!payload) continue;
      if (row.tx_type === 'SAVINGS') financeAddedSavings.push(payload as unknown as SavingsTxRecord);
      else if (row.tx_type === 'PAYMENT') financeAddedPayments.push(payload as unknown as PaymentRecord);
      else if (row.tx_type === 'BILLING') financeAddedBillings.push(payload as unknown as BillingRecord);
      else if (row.tx_type === 'EXPENSE') financeAddedExpenses.push(payload as unknown as ExpenseRecord);
    }
  }

  const cbtConfig: Partial<CbtConfig> | undefined =
    !cbtSettingsRes.error && cbtSettingsRes.data
      ? {
          cbtSpreadsheetId: String(cbtSettingsRes.data.cbt_spreadsheet_id ?? ''),
          showExamResult: Boolean(cbtSettingsRes.data.show_exam_result ?? true),
          allowFullscreenStrict: Boolean(cbtSettingsRes.data.allow_fullscreen_strict ?? true),
          maxViolationsDefault: Number(cbtSettingsRes.data.max_violations_default ?? 3),
          subjects: Array.isArray(cbtSettingsRes.data.subjects_json)
            ? cbtSettingsRes.data.subjects_json.map(String)
            : [],
        }
      : undefined;

  const cbtExams: CbtExam[] =
    !cbtExamsRes.error && Array.isArray(cbtExamsRes.data)
      ? cbtExamsRes.data.map((row) => ({
          id: String(row.id),
          subject: String(row.subject),
          mapel: String(row.mapel),
          targetKelas: Array.isArray(row.target_kelas) ? row.target_kelas.map(String) : ['4', '5', '6', '7', '8', '9', '10', '11', '12'],
          jenisUjian: String(row.jenis_ujian ?? 'Ujian CBT'),
          startDate: String(row.start_date),
          endDate: String(row.end_date),
          durationMinutes: Number(row.duration_minutes ?? 60),
          pin: String(row.pin ?? '12345'),
          status: (row.status ?? 'Aktif') as CbtExam['status'],
          shuffleConfig: (row.shuffle_config ?? {
            PG: false,
            PG_KOMPLEKS: false,
            BS: false,
            JODOH: false,
            Esai: false,
          }) as CbtExam['shuffleConfig'],
          kkm: Number(row.kkm ?? 75),
          tahunAjaran: String(row.tahun_ajaran ?? '2026/2027'),
          semester: String(row.semester ?? 'Ganjil'),
          maxViolations: Number(row.max_violations ?? 3),
          source: (row.source ?? 'local') as CbtExam['source'],
        }))
      : [];

  const cbtQuestions: CbtQuestion[] =
    !cbtQuestionsRes.error && Array.isArray(cbtQuestionsRes.data)
      ? cbtQuestionsRes.data.map((row) => ({
          id: String(row.id),
          examId: String(row.exam_id),
          type: row.type,
          content: String(row.content),
          imageUrl: String(row.image_url ?? ''),
          options: row.options_json ?? [],
          correctAnswer: row.correct_answer_json ?? '',
          isRequired: Boolean(row.is_required ?? true),
          point: Number(row.point ?? 1),
          order: Number(row.sort_order ?? 1),
        }))
      : [];

  const cbtResponses: CbtResponse[] =
    !cbtResponsesRes.error && Array.isArray(cbtResponsesRes.data)
      ? cbtResponsesRes.data.map((row) => ({
          id: String(row.id),
          userId: String(row.user_id),
          userNama: String(row.user_nama),
          kelas: String(row.kelas),
          examId: String(row.exam_id),
          examSubject: String(row.exam_subject),
          answers: (row.answers_json ?? {}) as Record<string, unknown>,
          essayGrades: (row.essay_grades_json ?? {}) as Record<string, number>,
          autoScore: Number(row.auto_score ?? 0),
          totalScore: Number(row.total_score ?? 0),
          startTime: String(row.start_time),
          submitTime: row.submit_time ? String(row.submit_time) : '',
          status: row.status,
          violationCount: Number(row.violation_count ?? 0),
          violationLogs: Array.isArray(row.violation_logs_json) ? row.violation_logs_json : [],
        }))
      : [];

  return {
    spreadsheetId: settingsRes.data?.spreadsheet_id ? String(settingsRes.data.spreadsheet_id) : undefined,
    adminPasswordHash: settingsRes.data?.admin_password_hash ? String(settingsRes.data.admin_password_hash) : undefined,
    students,
    assessors,
    agendas,
    votes,
    assessments,
    financeAddedSavings,
    financeAddedPayments,
    financeAddedBillings,
    financeAddedExpenses,
    financeAddedCash,
    cbtConfig,
    cbtExams,
    cbtQuestions,
    cbtResponses,
  };
}

