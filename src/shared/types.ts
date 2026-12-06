export type JenjangPaket = 'Paket A' | 'Paket B' | 'Paket C';

export type AgendaJenis =
  | 'non_akademik'
  | 'pemilihan_kandidat'
  | 'pemilihan_opsi'
  | 'voting_kebijakan'
  | 'custom_voting';

export type PolicyStance = 'Setuju' | 'Tidak Setuju' | 'Netral';

export interface StudentRecord {
  id: string;
  noPdkt: string;
  nisn: string;
  nama: string;
  kelas: string; // Angka polos: '4' .. '12'
  jenjang: JenjangPaket;
  jenisKelamin: string;
  kelompokBelajar: string;
  kelurahan: string;
  pasFoto: string;
  status: string;
}

export interface AssessorRecord {
  id: string;
  nama: string;
  peran: string;
  jabatan: string;
  status: string;
}

export interface AgendaOption {
  id: string;
  agendaId: string;
  urutan: number;
  judul: string;
  subjudul: string;
  deskripsi: string;
  visi: string;
  misi: string;
  fotoUrl: string;
}

export interface AssessmentQuestion {
  id: string;
  agendaId: string;
  nomor: number;
  aspek: string;
  pertanyaan: string;
  aktif: boolean;
}

export interface VotingAgenda {
  id: string;
  judul: string;
  deskripsi: string;
  jenis: AgendaJenis;
  isOpen: boolean;
  targetKelas: string[]; // ['4','5',...'12']
  requireStudentTarget: boolean;
  allowCustomVoter: boolean;
  periode: string;
  createdAt: string;
  updatedAt: string;
  options: AgendaOption[];
  questions: AssessmentQuestion[];
}

export interface VoteRecord {
  id: string;
  agendaId: string;
  pemilihNama: string;
  pemilihPeran: string;
  kelas: string;
  siswaId: string;
  siswaNama: string;
  optionId: string;
  optionLabel: string;
  sikap: PolicyStance | '';
  alasan: string;
  createdAt: string;
}

export interface AssessmentRecord {
  id: string;
  agendaId: string;
  penilaiNama: string;
  kelas: string;
  siswaId: string;
  siswaNama: string;
  scores: Record<string, number>; // question number or id -> 0..100 step 5
  jumlahPertanyaan: number;
  nilaiRataRata: number;
  nilaiPredikatAngka: number;
  predikatLabel: string;
  catatanPembinaan: string;
  createdAt: string;
}

export interface HistoricalSheetAssessment {
  timestamp: string;
  penilai: string;
  kelas: string;
  namaSiswa: string;
  totalSkorLama: string;
  catatan: string;
}

export interface SheetCandidateRecord {
  id: string;
  urutan: number;
  judul: string;
  subjudul: string;
  deskripsi: string;
  visi: string;
  misi: string;
  fotoUrl: string;
}

export interface ConnectionConfig {
  spreadsheetId: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseConnected: boolean;
  supabaseError?: string;
  sheetError?: string;
  lastSheetSyncAt?: string;
}

export const ALL_CLASS_NUMBERS = ['4', '5', '6', '7', '8', '9', '10', '11', '12'] as const;

const ROMAN_TO_CLASS: Record<string, string> = {
  IV: '4',
  V: '5',
  VI: '6',
  VII: '7',
  VIII: '8',
  IX: '9',
  X: '10',
  XI: '11',
  XII: '12',
};

export function normalizeKelasAngka(raw: string): string {
  const cleaned = String(raw ?? '').trim().toUpperCase();
  if (!cleaned) return '';
  if (ROMAN_TO_CLASS[cleaned]) return ROMAN_TO_CLASS[cleaned];
  const digits = cleaned.replace(/[^\d]/g, '');
  if ((ALL_CLASS_NUMBERS as readonly string[]).includes(digits)) return digits;
  // Also match "KELAS X", "PAKET C X", etc.
  const tokens = cleaned.split(/[\s\-_/]+/);
  for (const tok of tokens) {
    if (ROMAN_TO_CLASS[tok]) return ROMAN_TO_CLASS[tok];
  }
  return '';
}

export function getJenjangFromKelas(kelas: string): JenjangPaket {
  const num = Number.parseInt(normalizeKelasAngka(kelas) || kelas, 10);
  if (num >= 4 && num <= 6) return 'Paket A';
  if (num >= 7 && num <= 9) return 'Paket B';
  return 'Paket C';
}

export const AGENDA_JENIS_LABELS: Record<AgendaJenis, string> = {
  non_akademik: 'Penilaian Non-Akademik (30 Pertanyaan)',
  pemilihan_kandidat: 'Pemilihan Ketua / Pengurus / Kandidat',
  pemilihan_opsi: 'Pemilihan Tempat Wisata / Opsi Kegiatan',
  voting_kebijakan: 'Voting Setuju / Tidak Setuju Kebijakan',
  custom_voting: 'Agenda E-Voting Kustom',
};

/* ============================================================================
 * MODUL KEUANGAN & TABUNGAN SISTA
 * ============================================================================ */

export interface FeeItemRecord {
  id: string;
  kodeBiaya: string;
  namaBiaya: string;
  kategori: string;
  jenjang: string;
  targetKelas: string;
  nominal: number;
  periode: string;
  wajib: string;
  status: string;
}

export interface BillingRecord {
  id: string;
  noPdkt: string;
  namaSiswa: string;
  kelas: string;
  kodeBiaya: string;
  namaBiaya: string;
  tahunAjaran: string;
  semester: string;
  tanggalTagihan: string;
  jatuhTempo: string;
  nominal: number;
  diskon: number;
  totalBayar: number;
  sisaTagihan: number;
  status: 'LUNAS' | 'BELUM LUNAS' | 'DICICIL' | string;
  keterangan: string;
  source?: 'sheet' | 'local';
}

export interface PaymentRecord {
  id: string;
  tagihanId: string;
  invoiceId: string;
  siswaId: string;
  namaSiswa: string;
  kelas: string;
  tanggal: string;
  metodePembayaran: string;
  nominal: number;
  status: string;
  catatan: string;
  source?: 'sheet' | 'local';
}

export interface SavingsTxRecord {
  id: string;
  siswaId: string;
  nisn: string;
  namaSiswa: string;
  kelas: string;
  tanggal: string;
  jenis: 'SETOR' | 'TARIK';
  debit: number;
  kredit: number;
  saldoSebelumnya: number;
  saldoAkhir: number;
  petugasId: string;
  keterangan: string;
  status: string;
  source?: 'sheet' | 'local';
}

export interface CashLedgerRecord {
  id: string;
  tanggal: string;
  kategori: string;
  jenis: 'MASUK' | 'KELUAR';
  masuk: number;
  keluar: number;
  nominal: number;
  keterangan: string;
  petugas: string;
  referensi: string;
  status: string;
  source?: 'sheet' | 'local';
}

export interface ExpenseRecord {
  id: string;
  tanggal: string;
  kategori: string;
  namaPengeluaran: string;
  nominal: number;
  penerima: string;
  metodePembayaran: string;
  petugasId: string;
  keterangan: string;
  status: string;
  source?: 'sheet' | 'local';
}

export interface StudentFinanceSummary {
  siswaId: string;
  noPdkt: string;
  nisn: string;
  nama: string;
  kelas: string;
  jenjang: JenjangPaket;
  pasFoto: string;
  saldoTabungan: number;
  totalSetor: number;
  totalTarik: number;
  lastTabunganDate: string;
  totalTagihan: number;
  totalTerbayar: number;
  totalTunggakan: number;
  jumlahTagihanBelumLunas: number;
}

export interface FinanceOverviewPayload {
  summary: {
    totalSaldoTabungan: number;
    totalSetorTabungan: number;
    totalTarikTabungan: number;
    totalPenabungAktif: number;
    totalTagihanNominal: number;
    totalTerbayarNominal: number;
    totalTunggakanNominal: number;
    jumlahTagihanBelumLunas: number;
    totalKasMasuk: number;
    totalKasKeluar: number;
    saldoKasBersih: number;
    totalPengeluaran: number;
  };
  studentSummaries: StudentFinanceSummary[];
  feeItems: FeeItemRecord[];
  billings: BillingRecord[];
  payments: PaymentRecord[];
  savings: SavingsTxRecord[];
  cashLedger: CashLedgerRecord[];
  expenses: ExpenseRecord[];
}

/* ============================================================================
 * MODUL UJIAN ONLINE (CBT) SISTA
 * ============================================================================ */

export type CbtQuestionType = 'PG' | 'PG_KOMPLEKS' | 'BS' | 'JODOH' | 'Esai';

export type CbtShuffleConfig = Record<CbtQuestionType, boolean>;

export interface CbtExam {
  id: string;
  subject: string;
  mapel: string;
  targetKelas: string[]; // ['4', '5', ...]
  jenisUjian: string;
  startDate: string; // ISO string or YYYY-MM-DDTHH:mm
  endDate: string;
  durationMinutes: number;
  pin: string;
  status: 'Aktif' | 'Non-Aktif' | 'Completed';
  shuffleConfig: CbtShuffleConfig;
  kkm: number;
  tahunAjaran: string;
  semester: string;
  maxViolations: number;
  questionCount?: number;
  source?: 'local' | 'sheet' | 'import';
}

export interface CbtJodohPair {
  q: string;
  a: string;
}

export interface CbtQuestion {
  id: string;
  examId: string;
  type: CbtQuestionType;
  content: string;
  imageUrl: string;
  // PG & PG_KOMPLEKS: string[]
  // BS: string[] (list of statements)
  // JODOH: { pairs: CbtJodohPair[]; distractors?: string[] } OR CbtJodohPair[]
  // Esai: []
  options: unknown;
  // PG: string
  // PG_KOMPLEKS: string[]
  // BS: Record<string, 'Benar' | 'Salah' | 'Sesuai' | 'Tidak Sesuai'>
  // JODOH: 'Auto-Check'
  // Esai: string
  correctAnswer: unknown;
  isRequired: boolean;
  point: number;
  order: number;
}

export interface CbtSanitizedQuestion {
  id: string;
  examId: string;
  type: CbtQuestionType;
  content: string;
  imageUrl: string;
  options: unknown;
  leftItems?: string[];
  rightItems?: string[];
  isRequired: boolean;
  point: number;
}

export interface CbtViolationLog {
  timestamp: string;
  details: string;
}

export type CbtAttemptStatus = 'In Progress' | 'Completed' | 'Curang';

export interface CbtResponse {
  id: string;
  userId: string;
  userNama: string;
  kelas: string;
  examId: string;
  examSubject: string;
  answers: Record<string, unknown>;
  essayGrades: Record<string, number>;
  autoScore: number;
  totalScore: number;
  startTime: string;
  submitTime: string;
  status: CbtAttemptStatus;
  violationCount: number;
  violationLogs: CbtViolationLog[];
}

export interface CbtConfig {
  cbtSpreadsheetId: string;
  showExamResult: boolean;
  allowFullscreenStrict: boolean;
  maxViolationsDefault: number;
  subjects: string[];
}

export interface CbtMonitorRow {
  userId: string;
  nisn: string;
  nama: string;
  kelas: string;
  pasFoto: string;
  monitorStatus: 'Belum Login' | 'Sudah Login' | 'Mengerjakan' | 'Selesai' | 'Curang';
  responseId?: string;
  score: number;
  violationCount: number;
  startTime?: string;
  submitTime?: string;
  answeredCount: number;
  totalQuestions: number;
  hasUngradedEssay: boolean;
}

