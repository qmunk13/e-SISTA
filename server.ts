import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  authenticateAdminPassword,
  claimInitialAdminPassword,
  getAdminAuthStatus,
  requireAdmin,
  revokeBearerToken,
  verifyBearerToken,
} from './server/authService.ts';
import { revokeCbtStudentToken, verifyCbtStudentToken } from './server/cbtService.ts';
import {
  batchCreateCbtQuestions,
  bulkDeleteCbtQuestions,
  bulkResetCbtExam,
  bulkUnlockCbtExam,
  copyCbtQuestions,
  createBillingRecord,
  deleteAgenda,
  deleteAssessmentRecord,
  deleteCbtExam,
  deleteCbtQuestion,
  deleteVoteRecord,
  getBootstrapState,
  getCbtAdminOverview,
  getCbtExamQuestionsAdmin,
  getCbtMonitorData,
  getCbtPublicInfo,
  getCbtResponseDetails,
  getFinanceOverview,
  getPublicConfig,
  getStudentCbtQuestions,
  importCbtExcelData,
  initializeStore,
  logStudentCbtViolation,
  loginStudentCbt,
  mergeAsasWorkbookToSpreadsheet,
  persistClaimedAdminHash,
  recordBillingPayment,
  recordExpenseTransaction,
  recordSavingsTransaction,
  resetAgendaVotes,
  resetCbtResponse,
  saveEssayGrades,
  submitAssessment,
  submitStudentCbt,
  submitVote,
  syncFromSpreadsheet,
  syncStudentCbtProgress,
  toggleAgendaOpen,
  toggleCbtExamStatus,
  unlockCbtResponse,
  updateCbtConfig,
  updateConnectionConfig,
  upsertAgenda,
  upsertCbtExam,
  upsertCbtQuestion,
} from './server/store.ts';
import { testSupabaseConnection } from './server/supabaseService.ts';
import { generateSupabaseSqlScript } from './src/shared/supabaseSql.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  // Kick off live spreadsheet & optional Supabase initialization immediately while mounting server
  void initializeStore().catch((err) => {
    console.error('Background store init warning:', err instanceof Error ? err.message : err);
  });

  // Health & Public Booth Routes (No login required for Voting/Assessment Booth)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'sista-evoting-non-akademik' });
  });

  app.get('/api/bootstrap', async (_req, res) => {
    try {
      const data = await getBootstrapState(false);
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat data sistem.' });
    }
  });

  app.post('/api/votes', async (req, res) => {
    try {
      const vote = await submitVote(req.body ?? {});
      res.status(201).json({ vote });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengirim suara.' });
    }
  });

  app.post('/api/assessments', async (req, res) => {
    try {
      const assessment = await submitAssessment(req.body ?? {});
      res.status(201).json({ assessment });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengirim penilaian.' });
    }
  });

  // Admin Auth Routes
  app.get('/api/admin/auth/status', async (req, res) => {
    await initializeStore();
    const status = getAdminAuthStatus();
    const authenticated = verifyBearerToken(req.headers.authorization);
    res.json({ ...status, authenticated });
  });

  app.post('/api/admin/auth/setup', async (req, res) => {
    try {
      const password = String(req.body?.password ?? '');
      const { hash, token } = claimInitialAdminPassword(password);
      await persistClaimedAdminHash(hash);
      res.status(201).json({ token });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat kata sandi admin.' });
    }
  });

  app.post('/api/admin/auth/login', async (req, res) => {
    try {
      await initializeStore();
      const username = typeof req.body?.username === 'string' ? req.body.username : '';
      const password = String(req.body?.password ?? '');
      const token = authenticateAdminPassword(password, username);
      res.json({ token });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Kata sandi salah.' });
    }
  });

  app.post('/api/admin/auth/logout', (req, res) => {
    revokeBearerToken(req.headers.authorization);
    res.json({ ok: true });
  });

  // Protected Admin Routes (Bearer token verified on server)
  app.get('/api/admin/bootstrap', requireAdmin, async (_req, res) => {
    try {
      const data = await getBootstrapState(true);
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat data admin.' });
    }
  });

  app.get('/api/config', requireAdmin, (_req, res) => {
    const cfg = getPublicConfig(true);
    res.json({
      ...cfg,
      sqlScript: generateSupabaseSqlScript(cfg.spreadsheetId),
    });
  });

  app.post('/api/config', requireAdmin, async (req, res) => {
    try {
      const { spreadsheetId, supabaseUrl, supabaseAnonKey } = req.body ?? {};
      const updated = await updateConnectionConfig({
        spreadsheetId: typeof spreadsheetId === 'string' ? spreadsheetId : undefined,
        supabaseUrl: typeof supabaseUrl === 'string' ? supabaseUrl : undefined,
        supabaseAnonKey: typeof supabaseAnonKey === 'string' ? supabaseAnonKey : undefined,
      });
      res.json({
        ...updated,
        sqlScript: generateSupabaseSqlScript(updated.spreadsheetId),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.' });
    }
  });

  app.post('/api/config/test-supabase', requireAdmin, async (req, res) => {
    try {
      const { supabaseUrl, supabaseAnonKey } = req.body ?? {};
      const result = await testSupabaseConnection(String(supabaseUrl ?? ''), String(supabaseAnonKey ?? ''));
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Gagal menguji koneksi Supabase.' });
    }
  });

  app.post('/api/sheets/sync', requireAdmin, async (_req, res) => {
    try {
      const summary = await syncFromSpreadsheet(true);
      const data = await getBootstrapState(true);
      res.json({ summary, data });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyinkronkan Spreadsheet.' });
    }
  });

  app.post('/api/agendas', requireAdmin, async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.judul || !body.jenis) {
        res.status(400).json({ error: 'Judul dan jenis agenda wajib diisi.' });
        return;
      }
      const agenda = await upsertAgenda(body);
      res.json({ agenda });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan agenda.' });
    }
  });

  app.patch('/api/agendas/:id/status', requireAdmin, async (req, res) => {
    try {
      const agenda = await toggleAgendaOpen(req.params.id, Boolean(req.body?.isOpen));
      res.json({ agenda });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui status bilik.' });
    }
  });

  app.delete('/api/agendas/:id', requireAdmin, async (req, res) => {
    try {
      await deleteAgenda(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus agenda.' });
    }
  });

  app.post('/api/agendas/:id/reset-votes', requireAdmin, async (req, res) => {
    try {
      await resetAgendaVotes(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mereset suara agenda.' });
    }
  });

  app.delete('/api/votes/:id', requireAdmin, async (req, res) => {
    try {
      await deleteVoteRecord(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus suara.' });
    }
  });

  app.delete('/api/assessments/:id', requireAdmin, async (req, res) => {
    try {
      await deleteAssessmentRecord(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus penilaian.' });
    }
  });

  // ============================================================================
  // FINANCE & SAVINGS ROUTES (Admin Authenticated)
  // ============================================================================
  app.get('/api/finance/overview', requireAdmin, async (_req, res) => {
    try {
      const overview = await getFinanceOverview();
      res.json(overview);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat data keuangan & tabungan.' });
    }
  });

  app.post('/api/finance/savings', requireAdmin, async (req, res) => {
    try {
      const tx = await recordSavingsTransaction(req.body ?? {});
      res.status(201).json({ tx });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mencatat transaksi tabungan.' });
    }
  });

  app.post('/api/finance/payments', requireAdmin, async (req, res) => {
    try {
      const payment = await recordBillingPayment(req.body ?? {});
      res.status(201).json({ payment });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mencatat pembayaran tagihan.' });
    }
  });

  app.post('/api/finance/billings', requireAdmin, async (req, res) => {
    try {
      const billing = await createBillingRecord(req.body ?? {});
      res.status(201).json({ billing });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat tagihan baru.' });
    }
  });

  app.post('/api/finance/expenses', requireAdmin, async (req, res) => {
    try {
      const expense = await recordExpenseTransaction(req.body ?? {});
      res.status(201).json({ expense });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mencatat pengeluaran kas.' });
    }
  });

  // ============================================================================
  // CBT ONLINE EXAM ROUTES (Student Portal + Admin Manager)
  // ============================================================================
  app.get('/api/cbt/public-info', async (_req, res) => {
    try {
      const info = await getCbtPublicInfo();
      res.json(info);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat info CBT.' });
    }
  });

  app.post('/api/cbt/login', async (req, res) => {
    try {
      const result = await loginStudentCbt({
        userInput: String(req.body?.userInput ?? ''),
        password: String(req.body?.password ?? ''),
        pin: String(req.body?.pin ?? ''),
      });
      res.json(result);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Login ujian CBT gagal.' });
    }
  });

  app.post('/api/cbt/logout', (req, res) => {
    revokeCbtStudentToken(req.headers.authorization);
    res.json({ ok: true });
  });

  app.post('/api/cbt/questions', async (req, res) => {
    try {
      const sess = verifyCbtStudentToken(req.headers.authorization);
      if (!sess) {
        res.status(401).json({ error: 'Sesi ujian tidak valid atau habis. Silakan login ulang.' });
        return;
      }
      const data = await getStudentCbtQuestions({
        userId: sess.userId,
        userNama: sess.userNama,
        kelas: sess.kelas,
        examId: sess.examId,
      });
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memuat soal ujian.' });
    }
  });

  app.post('/api/cbt/sync', async (req, res) => {
    try {
      const sess = verifyCbtStudentToken(req.headers.authorization);
      if (!sess) {
        res.status(401).json({ error: 'Sesi ujian habis.' });
        return;
      }
      const result = await syncStudentCbtProgress({
        userId: sess.userId,
        examId: sess.examId,
        answers: (req.body?.answers ?? {}) as Record<string, unknown>,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan jawaban sementara.' });
    }
  });

  app.post('/api/cbt/log-violation', async (req, res) => {
    try {
      const sess = verifyCbtStudentToken(req.headers.authorization);
      if (!sess) {
        res.status(401).json({ error: 'Sesi ujian habis.' });
        return;
      }
      const result = await logStudentCbtViolation({
        userId: sess.userId,
        examId: sess.examId,
        details: String(req.body?.details ?? 'Keluar dari layar ujian'),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mencatat pelanggaran.' });
    }
  });

  app.post('/api/cbt/submit', async (req, res) => {
    try {
      const sess = verifyCbtStudentToken(req.headers.authorization);
      if (!sess) {
        res.status(401).json({ error: 'Sesi ujian habis.' });
        return;
      }
      const result = await submitStudentCbt({
        userId: sess.userId,
        examId: sess.examId,
        answers: (req.body?.answers ?? {}) as Record<string, unknown>,
        forceFinish: Boolean(req.body?.forceFinish),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengirim jawaban ujian.' });
    }
  });

  // CBT Admin Routes
  app.get('/api/cbt/admin/overview', requireAdmin, async (_req, res) => {
    try {
      res.json(await getCbtAdminOverview());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat ringkasan CBT.' });
    }
  });

  app.post('/api/cbt/admin/exams', requireAdmin, async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.subject) {
        res.status(400).json({ error: 'Judul / Mata pelajaran ujian wajib diisi.' });
        return;
      }
      const exam = await upsertCbtExam(body);
      res.json({ exam });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan jadwal ujian.' });
    }
  });

  app.patch('/api/cbt/admin/exams/:id/status', requireAdmin, async (req, res) => {
    try {
      const exam = await toggleCbtExamStatus(req.params.id, req.body?.status ?? 'Aktif');
      res.json({ exam });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengubah status ujian.' });
    }
  });

  app.delete('/api/cbt/admin/exams/:id', requireAdmin, async (req, res) => {
    try {
      await deleteCbtExam(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus ujian.' });
    }
  });

  app.get('/api/cbt/admin/questions/:examId', requireAdmin, async (req, res) => {
    try {
      res.json({ questions: await getCbtExamQuestionsAdmin(req.params.examId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memuat soal ujian.' });
    }
  });

  app.post('/api/cbt/admin/questions', requireAdmin, async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.examId || !body.type || !body.content) {
        res.status(400).json({ error: 'Ujian, tipe soal, dan pertanyaan wajib diisi.' });
        return;
      }
      const question = await upsertCbtQuestion(body);
      res.json({ question });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan soal.' });
    }
  });

  app.post('/api/cbt/admin/questions/batch', requireAdmin, async (req, res) => {
    try {
      const created = await batchCreateCbtQuestions(
        String(req.body?.examId ?? ''),
        String(req.body?.rawText ?? '')
      );
      res.json({ count: created.length, questions: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memproses teks soal.' });
    }
  });

  app.post('/api/cbt/admin/questions/copy', requireAdmin, async (req, res) => {
    try {
      const count = await copyCbtQuestions(
        String(req.body?.sourceExamId ?? ''),
        String(req.body?.targetExamId ?? '')
      );
      res.json({ count });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyalin soal.' });
    }
  });

  app.post('/api/cbt/admin/import-excel', requireAdmin, async (req, res) => {
    try {
      const result = await importCbtExcelData({
        base64: String(req.body?.base64 ?? ''),
        targetExamId: typeof req.body?.targetExamId === 'string' && req.body.targetExamId.trim()
          ? req.body.targetExamId.trim()
          : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengimpor file Excel CBT.' });
    }
  });

  app.delete('/api/cbt/admin/questions/:id', requireAdmin, async (req, res) => {
    try {
      await deleteCbtQuestion(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus soal.' });
    }
  });

  app.post('/api/cbt/admin/questions/bulk-delete', requireAdmin, async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
      await bulkDeleteCbtQuestions(ids);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus soal terpilih.' });
    }
  });

  app.get('/api/cbt/admin/monitor/:examId', requireAdmin, async (req, res) => {
    try {
      res.json(await getCbtMonitorData(req.params.examId));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memuat monitor ujian.' });
    }
  });

  app.post('/api/cbt/admin/responses/:id/unlock', requireAdmin, async (req, res) => {
    try {
      await unlockCbtResponse(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuka kunci peserta.' });
    }
  });

  app.post('/api/cbt/admin/responses/:id/reset', requireAdmin, async (req, res) => {
    try {
      await resetCbtResponse(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mereset jawaban peserta.' });
    }
  });

  app.post('/api/cbt/admin/exams/:examId/bulk-unlock', requireAdmin, async (req, res) => {
    try {
      const count = await bulkUnlockCbtExam(req.params.examId);
      res.json({ count });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuka kunci massal.' });
    }
  });

  app.post('/api/cbt/admin/exams/:examId/bulk-reset', requireAdmin, async (req, res) => {
    try {
      const count = await bulkResetCbtExam(req.params.examId);
      res.json({ count });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mereset ujian massal.' });
    }
  });

  app.post('/api/cbt/admin/responses/:id/essay-grade', requireAdmin, async (req, res) => {
    try {
      const response = await saveEssayGrades(
        req.params.id,
        (req.body?.essayGrades ?? {}) as Record<string, number>
      );
      res.json({ response });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan nilai esai.' });
    }
  });

  app.get('/api/cbt/admin/responses/:id/details', requireAdmin, async (req, res) => {
    try {
      res.json(await getCbtResponseDetails(req.params.id));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memuat detail jawaban.' });
    }
  });

  app.post('/api/cbt/admin/config', requireAdmin, async (req, res) => {
    try {
      const config = await updateCbtConfig(req.body ?? {});
      res.json({ config });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan CBT.' });
    }
  });

  app.post('/api/cbt/admin/merge-to-google-sheet', requireAdmin, async (req, res) => {
    try {
      const tokenHeader = req.headers['x-google-access-token'];
      const googleAccessToken = Array.isArray(tokenHeader) ? tokenHeader[0] : String(tokenHeader ?? '');
      if (!googleAccessToken.trim()) {
        res.status(401).json({ error: 'Token izin Google Sheets belum tersedia. Silakan Sign in with Google terlebih dahulu.' });
        return;
      }
      const targetSpreadsheetId =
        typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId : undefined;
      const summary = await mergeAsasWorkbookToSpreadsheet(googleAccessToken, targetSpreadsheetId);
      res.json({ summary });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menggabungkan data CBT ke Google Spreadsheet.' });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SISTA E-Voting & Penilaian Non-Akademik running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
