import type {
  AssessmentRecord,
  AssessorRecord,
  BillingRecord,
  CbtConfig,
  CbtExam,
  CbtMonitorRow,
  CbtQuestion,
  CbtResponse,
  CbtSanitizedQuestion,
  ConnectionConfig,
  ExpenseRecord,
  FinanceOverviewPayload,
  HistoricalSheetAssessment,
  PaymentRecord,
  SavingsTxRecord,
  SheetCandidateRecord,
  StudentRecord,
  VoteRecord,
  VotingAgenda,
} from '../shared/types.ts';

export interface BootstrapPayload {
  config: ConnectionConfig;
  students: StudentRecord[];
  assessors: AssessorRecord[];
  agendas: VotingAgenda[];
  votes: VoteRecord[];
  assessments: AssessmentRecord[];
  historicalAssessments: HistoricalSheetAssessment[];
  sheetCandidates?: SheetCandidateRecord[];
}

export interface AdminAuthStatus {
  configured: boolean;
  source: 'sheet_users' | 'env' | 'claimed' | 'none';
  sheetAdminCount?: number;
  authenticated: boolean;
}

// Keep admin session token strictly in JS memory (never localStorage/sessionStorage)
let adminBearerToken = '';

export function setAdminBearerToken(token: string): void {
  adminBearerToken = token;
}

export function getAdminBearerToken(): string {
  return adminBearerToken;
}

function adminHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (adminBearerToken) {
    headers.Authorization = `Bearer ${adminBearerToken}`;
  }
  return headers;
}

async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  retries = 2
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetch(url, init);
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Gagal menghubungi server SISTA.');
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Permintaan gagal (HTTP ${res.status})`);
  }
  return data as T;
}

export async function fetchBootstrap(): Promise<BootstrapPayload> {
  const res = await fetchWithRetry('/api/bootstrap');
  return handleJson<BootstrapPayload>(res);
}

export async function fetchAdminAuthStatus(): Promise<AdminAuthStatus> {
  const res = await fetchWithRetry('/api/admin/auth/status', {
    headers: adminHeaders(),
  });
  return handleJson<AdminAuthStatus>(res);
}

export async function setupInitialAdmin(password: string): Promise<{ token: string }> {
  const res = await fetch('/api/admin/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return handleJson<{ token: string }>(res);
}

export async function loginAdmin(
  password: string,
  username?: string
): Promise<{ token: string }> {
  const res = await fetch('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, username: username?.trim() || undefined }),
  });
  return handleJson<{ token: string }>(res);
}

export async function logoutAdmin(): Promise<void> {
  await fetch('/api/admin/auth/logout', {
    method: 'POST',
    headers: adminHeaders(),
  });
  adminBearerToken = '';
}

export async function fetchAdminBootstrap(): Promise<BootstrapPayload> {
  const res = await fetchWithRetry('/api/admin/bootstrap', {
    headers: adminHeaders(),
  });
  return handleJson<BootstrapPayload>(res);
}

export async function fetchConnectionConfig(): Promise<ConnectionConfig & { sqlScript: string }> {
  const res = await fetchWithRetry('/api/config', {
    headers: adminHeaders(),
  });
  return handleJson<ConnectionConfig & { sqlScript: string }>(res);
}

export async function saveConnectionConfig(payload: {
  spreadsheetId?: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
}): Promise<ConnectionConfig & { sqlScript: string }> {
  const res = await fetch('/api/config', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJson<ConnectionConfig & { sqlScript: string }>(res);
}

export async function testSupabaseCredentials(payload: {
  supabaseUrl: string;
  supabaseAnonKey: string;
}): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/config/test-supabase', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJson<{ ok: boolean; error?: string }>(res);
}

export async function syncSpreadsheetNow(): Promise<{
  summary: { studentsCount: number; assessorsCount: number; historicalCount: number; syncedAt: string };
  data: BootstrapPayload;
}> {
  const res = await fetch('/api/sheets/sync', {
    method: 'POST',
    headers: adminHeaders(),
  });
  return handleJson(res);
}

export async function saveAgenda(
  agenda: Partial<VotingAgenda> & { judul: string; jenis: VotingAgenda['jenis'] }
): Promise<{ agenda: VotingAgenda }> {
  const res = await fetch('/api/agendas', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(agenda),
  });
  return handleJson<{ agenda: VotingAgenda }>(res);
}

export async function toggleAgendaStatus(id: string, isOpen: boolean): Promise<{ agenda: VotingAgenda }> {
  const res = await fetch(`/api/agendas/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ isOpen }),
  });
  return handleJson<{ agenda: VotingAgenda }>(res);
}

export async function removeAgenda(id: string): Promise<void> {
  const res = await fetch(`/api/agendas/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  });
  await handleJson<{ ok: boolean }>(res);
}

export async function resetAgendaVotesApi(id: string): Promise<void> {
  const res = await fetch(`/api/agendas/${encodeURIComponent(id)}/reset-votes`, {
    method: 'POST',
    headers: adminHeaders(),
  });
  await handleJson<{ ok: boolean }>(res);
}

export async function castVote(payload: {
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
}): Promise<{ vote: VoteRecord }> {
  const res = await fetch('/api/votes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<{ vote: VoteRecord }>(res);
}

export async function removeVote(id: string): Promise<void> {
  const res = await fetch(`/api/votes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  });
  await handleJson<{ ok: boolean }>(res);
}

export async function submitNonAcademicAssessment(payload: {
  agendaId: string;
  penilaiNama: string;
  kelas: string;
  siswaId: string;
  siswaNama: string;
  scores: Record<string, number>;
  catatanPembinaan?: string;
}): Promise<{ assessment: AssessmentRecord }> {
  const res = await fetch('/api/assessments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<{ assessment: AssessmentRecord }>(res);
}

export async function removeAssessment(id: string): Promise<void> {
  const res = await fetch(`/api/assessments/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  });
  await handleJson<{ ok: boolean }>(res);
}

/* ============================================================================
 * FINANCE & SAVINGS API CLIENT
 * ============================================================================ */

export async function fetchFinanceOverview(): Promise<FinanceOverviewPayload> {
  const res = await fetchWithRetry('/api/finance/overview', {
    headers: adminHeaders(),
  });
  return handleJson<FinanceOverviewPayload>(res);
}

export async function postSavingsTransaction(payload: {
  siswaId: string;
  jenis: 'SETOR' | 'TARIK';
  nominal: number;
  keterangan?: string;
}): Promise<{ tx: SavingsTxRecord }> {
  const res = await fetch('/api/finance/savings', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJson<{ tx: SavingsTxRecord }>(res);
}

export async function postBillingPayment(payload: {
  tagihanId: string;
  nominal: number;
  metodePembayaran?: string;
  catatan?: string;
}): Promise<{ payment: PaymentRecord }> {
  const res = await fetch('/api/finance/payments', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJson<{ payment: PaymentRecord }>(res);
}

export async function postNewBilling(payload: {
  siswaId: string;
  namaBiaya: string;
  kodeBiaya?: string;
  nominal: number;
  diskon?: number;
  tahunAjaran?: string;
  semester?: string;
  jatuhTempo?: string;
  keterangan?: string;
}): Promise<{ billing: BillingRecord }> {
  const res = await fetch('/api/finance/billings', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJson<{ billing: BillingRecord }>(res);
}

export async function postExpenseTransaction(payload: {
  kategori: string;
  namaPengeluaran: string;
  nominal: number;
  penerima?: string;
  metodePembayaran?: string;
  keterangan?: string;
}): Promise<{ expense: ExpenseRecord }> {
  const res = await fetch('/api/finance/expenses', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJson<{ expense: ExpenseRecord }>(res);
}

/* ============================================================================
 * CBT ONLINE EXAM API CLIENT (STUDENT + ADMIN)
 * ============================================================================ */

let cbtStudentBearerToken = '';

export function setCbtStudentBearerToken(token: string): void {
  cbtStudentBearerToken = token;
}

function cbtHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (cbtStudentBearerToken) {
    headers.Authorization = `Bearer ${cbtStudentBearerToken}`;
  }
  return headers;
}

export async function fetchCbtPublicInfo(): Promise<{
  activeExamCount: number;
  showExamResult: boolean;
  allowFullscreenStrict: boolean;
  studentAccountsCount: number;
}> {
  const res = await fetchWithRetry('/api/cbt/public-info');
  return handleJson(res);
}

export interface CbtLoginResult {
  token: string;
  userId: string;
  userNama: string;
  kelas: string;
  exam: CbtExam;
  viewResultsOnly: boolean;
  showExamResult: boolean;
  allowFullscreenStrict: boolean;
  response: {
    id: string;
    totalScore: number;
    autoScore: number;
    status: CbtResponse['status'];
    startTime: string;
    submitTime: string;
    violationCount: number;
    hasEssay: boolean;
  } | null;
}

export async function loginStudentCbtApi(payload: {
  userInput: string;
  password: string;
  pin: string;
}): Promise<CbtLoginResult> {
  const res = await fetch('/api/cbt/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<CbtLoginResult>(res);
}

export async function logoutStudentCbtApi(): Promise<void> {
  await fetch('/api/cbt/logout', {
    method: 'POST',
    headers: cbtHeaders(),
  });
  cbtStudentBearerToken = '';
}

export async function fetchStudentCbtQuestionsApi(): Promise<{
  exam: CbtExam;
  questions: CbtSanitizedQuestion[];
  savedAnswers: Record<string, unknown>;
  startTime: string;
  violationCount: number;
  responseId: string;
}> {
  const res = await fetch('/api/cbt/questions', {
    method: 'POST',
    headers: cbtHeaders({ 'Content-Type': 'application/json' }),
  });
  return handleJson(res);
}

export async function syncStudentCbtProgressApi(answers: Record<string, unknown>): Promise<{
  ok: boolean;
  status: CbtResponse['status'];
  violationCount: number;
}> {
  const res = await fetch('/api/cbt/sync', {
    method: 'POST',
    headers: cbtHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ answers }),
  });
  return handleJson(res);
}

export async function logStudentCbtViolationApi(details: string): Promise<{
  violationCount: number;
  maxViolations: number;
  disqualified: boolean;
}> {
  const res = await fetch('/api/cbt/log-violation', {
    method: 'POST',
    headers: cbtHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ details }),
  });
  return handleJson(res);
}

export async function submitStudentCbtApi(
  answers: Record<string, unknown>,
  forceFinish = false
): Promise<{
  response: CbtResponse;
  showExamResult: boolean;
  hasEssay: boolean;
}> {
  const res = await fetch('/api/cbt/submit', {
    method: 'POST',
    headers: cbtHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ answers, forceFinish }),
  });
  return handleJson(res);
}

export interface AsasWorkbookStats {
  exists: boolean;
  fileName: string;
  examsCount: number;
  questionsCount: number;
  responsesCount: number;
  logsCount: number;
  subjectsCount: number;
}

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

// CBT Admin API
export async function fetchCbtAdminOverview(): Promise<{
  config: CbtConfig;
  activeSpreadsheetId: string;
  asasWorkbook: AsasWorkbookStats;
  exams: CbtExam[];
  responsesCount: number;
  totalQuestionsCount: number;
  studentAccountsCount: number;
}> {
  const res = await fetchWithRetry('/api/cbt/admin/overview', {
    headers: adminHeaders(),
  });
  return handleJson(res);
}

export async function saveCbtExamApi(
  exam: Partial<CbtExam> & { subject: string }
): Promise<{ exam: CbtExam }> {
  const res = await fetch('/api/cbt/admin/exams', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(exam),
  });
  return handleJson<{ exam: CbtExam }>(res);
}

export async function toggleCbtExamStatusApi(
  examId: string,
  status: CbtExam['status']
): Promise<{ exam: CbtExam }> {
  const res = await fetch(`/api/cbt/admin/exams/${encodeURIComponent(examId)}/status`, {
    method: 'PATCH',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ status }),
  });
  return handleJson<{ exam: CbtExam }>(res);
}

export async function removeCbtExamApi(examId: string): Promise<void> {
  const res = await fetch(`/api/cbt/admin/exams/${encodeURIComponent(examId)}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  });
  await handleJson<{ ok: boolean }>(res);
}

export async function fetchCbtQuestionsAdminApi(
  examId: string
): Promise<{ questions: CbtQuestion[] }> {
  const res = await fetchWithRetry(`/api/cbt/admin/questions/${encodeURIComponent(examId)}`, {
    headers: adminHeaders(),
  });
  return handleJson(res);
}

export async function saveCbtQuestionApi(
  q: Partial<CbtQuestion> & { examId: string; type: CbtQuestion['type']; content: string }
): Promise<{ question: CbtQuestion }> {
  const res = await fetch('/api/cbt/admin/questions', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(q),
  });
  return handleJson(res);
}

export async function batchCreateCbtQuestionsApi(
  examId: string,
  rawText: string
): Promise<{ count: number; questions: CbtQuestion[] }> {
  const res = await fetch('/api/cbt/admin/questions/batch', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ examId, rawText }),
  });
  return handleJson(res);
}

export async function copyCbtQuestionsApi(
  sourceExamId: string,
  targetExamId: string
): Promise<{ count: number }> {
  const res = await fetch('/api/cbt/admin/questions/copy', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ sourceExamId, targetExamId }),
  });
  return handleJson(res);
}

export async function importCbtExcelApi(payload: {
  base64: string;
  targetExamId?: string;
}): Promise<{ examsAdded: number; questionsAdded: number; responsesAdded?: number }> {
  const res = await fetch('/api/cbt/admin/import-excel', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function removeCbtQuestionApi(id: string): Promise<void> {
  const res = await fetch(`/api/cbt/admin/questions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  });
  await handleJson<{ ok: boolean }>(res);
}

export async function bulkRemoveCbtQuestionsApi(ids: string[]): Promise<void> {
  const res = await fetch('/api/cbt/admin/questions/bulk-delete', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ ids }),
  });
  await handleJson<{ ok: boolean }>(res);
}

export async function fetchCbtMonitorApi(examId: string): Promise<{
  exam: CbtExam;
  rows: CbtMonitorRow[];
  responses: CbtResponse[];
}> {
  const res = await fetchWithRetry(`/api/cbt/admin/monitor/${encodeURIComponent(examId)}`, {
    headers: adminHeaders(),
  });
  return handleJson(res);
}

export async function unlockCbtResponseApi(responseId: string): Promise<void> {
  const res = await fetch(`/api/cbt/admin/responses/${encodeURIComponent(responseId)}/unlock`, {
    method: 'POST',
    headers: adminHeaders(),
  });
  await handleJson<{ ok: boolean }>(res);
}

export async function resetCbtResponseApi(responseId: string): Promise<void> {
  const res = await fetch(`/api/cbt/admin/responses/${encodeURIComponent(responseId)}/reset`, {
    method: 'POST',
    headers: adminHeaders(),
  });
  await handleJson<{ ok: boolean }>(res);
}

export async function bulkUnlockCbtExamApi(examId: string): Promise<{ count: number }> {
  const res = await fetch(`/api/cbt/admin/exams/${encodeURIComponent(examId)}/bulk-unlock`, {
    method: 'POST',
    headers: adminHeaders(),
  });
  return handleJson(res);
}

export async function bulkResetCbtExamApi(examId: string): Promise<{ count: number }> {
  const res = await fetch(`/api/cbt/admin/exams/${encodeURIComponent(examId)}/bulk-reset`, {
    method: 'POST',
    headers: adminHeaders(),
  });
  return handleJson(res);
}

export async function saveEssayGradesApi(
  responseId: string,
  essayGrades: Record<string, number>
): Promise<{ response: CbtResponse }> {
  const res = await fetch(`/api/cbt/admin/responses/${encodeURIComponent(responseId)}/essay-grade`, {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ essayGrades }),
  });
  return handleJson(res);
}

export async function fetchCbtResponseDetailsApi(responseId: string): Promise<{
  response: CbtResponse;
  exam: CbtExam | null;
  questions: CbtQuestion[];
}> {
  const res = await fetchWithRetry(
    `/api/cbt/admin/responses/${encodeURIComponent(responseId)}/details`,
    { headers: adminHeaders() }
  );
  return handleJson(res);
}

export async function saveCbtConfigApi(
  payload: Partial<CbtConfig>
): Promise<{ config: CbtConfig }> {
  const res = await fetch('/api/cbt/admin/config', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function mergeAsasToGoogleSheetApi(
  googleAccessToken: string,
  spreadsheetId?: string
): Promise<{ summary: SheetMergeSummary }> {
  const res = await fetch('/api/cbt/admin/merge-to-google-sheet', {
    method: 'POST',
    headers: adminHeaders({
      'Content-Type': 'application/json',
      'x-google-access-token': googleAccessToken,
    }),
    body: JSON.stringify({ spreadsheetId }),
  });
  return handleJson(res);
}

