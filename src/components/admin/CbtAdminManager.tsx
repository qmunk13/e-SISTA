import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  KeyRound,
  MonitorCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Shuffle,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  batchCreateCbtQuestionsApi,
  bulkRemoveCbtQuestionsApi,
  bulkResetCbtExamApi,
  bulkUnlockCbtExamApi,
  copyCbtQuestionsApi,
  fetchCbtAdminOverview,
  fetchCbtMonitorApi,
  fetchCbtQuestionsAdminApi,
  fetchCbtResponseDetailsApi,
  importCbtExcelApi,
  mergeAsasToGoogleSheetApi,
  removeCbtExamApi,
  removeCbtQuestionApi,
  resetCbtResponseApi,
  saveCbtConfigApi,
  saveCbtExamApi,
  saveCbtQuestionApi,
  saveEssayGradesApi,
  toggleCbtExamStatusApi,
  unlockCbtResponseApi,
  type AsasWorkbookStats,
  type SheetMergeSummary,
} from '../../lib/api.ts';
import {
  getGoogleSheetsAccessToken,
  getGoogleSheetsUserEmail,
  initGoogleSheetsAuth,
  logoutGoogleSheets,
  signInWithGoogleSheets,
} from '../../lib/googleSheetsAuth.ts';
import {
  ALL_CLASS_NUMBERS,
  type CbtConfig,
  type CbtExam,
  type CbtJodohPair,
  type CbtMonitorRow,
  type CbtQuestion,
  type CbtQuestionType,
  type CbtResponse,
  type CbtShuffleConfig,
} from '../../shared/types.ts';
import { StudentAvatar } from '../StudentAvatar.tsx';

type CbtAdminTab = 'jadwal' | 'bank_soal' | 'monitor' | 'pengaturan';

const QUESTION_TYPE_LABELS: Record<CbtQuestionType, string> = {
  PG: 'Pilihan Ganda',
  PG_KOMPLEKS: 'PG Kompleks (Banyak Jawaban)',
  BS: 'Benar / Salah (AKM Tabel)',
  JODOH: 'Menjodohkan',
  Esai: 'Esai / Uraian',
};

const DEFAULT_SHUFFLE: CbtShuffleConfig = {
  PG: false,
  PG_KOMPLEKS: false,
  BS: false,
  JODOH: false,
  Esai: false,
};

function toLocalDatetimeInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 16);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function CbtAdminManager() {
  const [subTab, setSubTab] = useState<CbtAdminTab>('jadwal');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [config, setConfig] = useState<CbtConfig | null>(null);
  const [exams, setExams] = useState<CbtExam[]>([]);
  const [studentAccountsCount, setStudentAccountsCount] = useState(0);

  // Selected Exam for Bank Soal & Monitor
  const [selectedExamId, setSelectedExamId] = useState('');
  const [questions, setQuestions] = useState<CbtQuestion[]>([]);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);

  // Monitor state
  const [monitorRows, setMonitorRows] = useState<CbtMonitorRow[]>([]);
  const [monitorResponses, setMonitorResponses] = useState<CbtResponse[]>([]);
  const [monitorClassFilter, setMonitorClassFilter] = useState('ALL');

  // Exam Modal
  const [examModalOpen, setExamModalOpen] = useState(false);
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [exSubject, setExSubject] = useState('');
  const [exMapel, setExMapel] = useState('');
  const [exJenis, setExJenis] = useState('Penilaian Akhir Semester');
  const [exClasses, setExClasses] = useState<string[]>([...ALL_CLASS_NUMBERS]);
  const [exStart, setExStart] = useState(() => toLocalDatetimeInput(new Date().toISOString()));
  const [exEnd, setExEnd] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 7 * 86400000).toISOString())
  );
  const [exDuration, setExDuration] = useState(60);
  const [exPin, setExPin] = useState('');
  const [exKkm, setExKkm] = useState(75);
  const [exMaxViol, setExMaxViol] = useState(3);
  const [exShuffle, setExShuffle] = useState<CbtShuffleConfig>(DEFAULT_SHUFFLE);

  // Question Modal
  const [qModalOpen, setQModalOpen] = useState(false);
  const [editingQId, setEditingQId] = useState<string | null>(null);
  const [qType, setQType] = useState<CbtQuestionType>('PG');
  const [qContent, setQContent] = useState('');
  const [qImageUrl, setQImageUrl] = useState('');
  const [qPoint, setQPoint] = useState(1);
  const [qOptions, setQOptions] = useState<string[]>(['', '', '', '']);
  const [qPgKey, setQPgKey] = useState('');
  const [qPgKompleksKeys, setQPgKompleksKeys] = useState<string[]>([]);
  const [qBsStatements, setQBsStatements] = useState<Array<{ text: string; key: 'Benar' | 'Salah' }>>([
    { text: '', key: 'Benar' },
    { text: '', key: 'Salah' },
  ]);
  const [qJodohPairs, setQJodohPairs] = useState<CbtJodohPair[]>([
    { q: '', a: '' },
    { q: '', a: '' },
  ]);
  const [qJodohDistractors, setQJodohDistractors] = useState('');
  const [qEsaiRubrik, setQEsaiRubrik] = useState('');

  // Batch & Copy & Preview Modals
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copySourceId, setCopySourceId] = useState('');
  const [previewQ, setPreviewQ] = useState<CbtQuestion | null>(null);

  // Essay Grade / Response Detail Modal
  const [detailModal, setDetailModal] = useState<{
    response: CbtResponse;
    exam: CbtExam | null;
    questions: CbtQuestion[];
  } | null>(null);
  const [essayDraft, setEssayDraft] = useState<Record<string, number>>({});

  // Settings draft
  const [cfgSheetId, setCfgSheetId] = useState('');
  const [cfgShowResult, setCfgShowResult] = useState(true);
  const [cfgFullscreen, setCfgFullscreen] = useState(true);
  const [cfgMaxViol, setCfgMaxViol] = useState(3);
  const [newSubjectName, setNewSubjectName] = useState('');

  const [saving, setSaving] = useState(false);

  // ASAS Workbook & Google Sheets Merge State
  const [activeSpreadsheetId, setActiveSpreadsheetId] = useState('');
  const [asasWorkbook, setAsasWorkbook] = useState<AsasWorkbookStats | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(() => getGoogleSheetsAccessToken());
  const [googleEmail, setGoogleEmail] = useState<string | null>(() => getGoogleSheetsUserEmail());
  const [googleAuthBusy, setGoogleAuthBusy] = useState(false);
  const [mergeConfirmOpen, setMergeConfirmOpen] = useState(false);
  const [mergingToSheet, setMergingToSheet] = useState(false);
  const [mergeResult, setMergeResult] = useState<SheetMergeSummary | null>(null);

  // Filter Exams List (helpful when 126 ASAS exams are loaded)
  const [examSearch, setExamSearch] = useState('');
  const [examClassFilter, setExamClassFilter] = useState('ALL');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const ov = await fetchCbtAdminOverview();
      setConfig(ov.config);
      setActiveSpreadsheetId(ov.activeSpreadsheetId);
      setAsasWorkbook(ov.asasWorkbook);
      setExams(ov.exams);
      setStudentAccountsCount(ov.studentAccountsCount);
      setCfgSheetId(ov.config.cbtSpreadsheetId);
      setCfgShowResult(ov.config.showExamResult);
      setCfgFullscreen(ov.config.allowFullscreenStrict);
      setCfgMaxViol(ov.config.maxViolationsDefault);
      if (!selectedExamId && ov.exams.length > 0) {
        setSelectedExamId(ov.exams[0].id);
      }
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat modul CBT.');
    } finally {
      setLoading(false);
    }
  }, [selectedExamId]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const unsub = initGoogleSheetsAuth(
      (user, token) => {
        setGoogleToken(token);
        setGoogleEmail(user.email ?? null);
      },
      () => {
        setGoogleToken(getGoogleSheetsAccessToken());
        setGoogleEmail(getGoogleSheetsUserEmail());
      }
    );
    return () => unsub();
  }, []);

  const handleGoogleSheetsSignIn = async () => {
    setGoogleAuthBusy(true);
    setError('');
    try {
      const res = await signInWithGoogleSheets();
      setGoogleToken(res.accessToken);
      setGoogleEmail(res.user.email ?? null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal masuk dengan akun Google untuk izin Google Sheets.'
      );
    } finally {
      setGoogleAuthBusy(false);
    }
  };

  const handleConfirmMergeToGoogleSheet = async () => {
    if (!googleToken) {
      setMergeConfirmOpen(false);
      setError('Silakan klik "Sign in with Google" terlebih dahulu.');
      return;
    }
    setMergingToSheet(true);
    setError('');
    try {
      const res = await mergeAsasToGoogleSheetApi(googleToken, activeSpreadsheetId);
      setMergeResult(res.summary);
      setMergeConfirmOpen(false);
      setNotice(
        `Berhasil menggabungkan ${res.summary.totalInserted.toLocaleString('id-ID')} baris ke Spreadsheet "${res.summary.spreadsheetTitle}" (${res.summary.totalSkipped} baris sudah ada dilewati).`
      );
    } catch (err) {
      setMergeConfirmOpen(false);
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal menggabungkan data ASAS ke Google Spreadsheet.'
      );
    } finally {
      setMergingToSheet(false);
    }
  };

  const loadExamQuestions = useCallback(async (examId: string) => {
    if (!examId) {
      setQuestions([]);
      return;
    }
    try {
      const res = await fetchCbtQuestionsAdminApi(examId);
      setQuestions(res.questions);
      setSelectedQuestionIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar soal.');
    }
  }, []);

  const loadMonitor = useCallback(async (examId: string) => {
    if (!examId) {
      setMonitorRows([]);
      return;
    }
    try {
      const res = await fetchCbtMonitorApi(examId);
      setMonitorRows(res.rows);
      setMonitorResponses(res.responses);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat monitor ujian.');
    }
  }, []);

  useEffect(() => {
    if (subTab === 'bank_soal' && selectedExamId) loadExamQuestions(selectedExamId);
    if (subTab === 'monitor' && selectedExamId) loadMonitor(selectedExamId);
  }, [subTab, selectedExamId, loadExamQuestions, loadMonitor]);

  const openCreateExam = () => {
    setEditingExamId(null);
    setExSubject('');
    setExMapel(config?.subjects[0] ?? 'Matematika');
    setExJenis('Penilaian Akhir Semester');
    setExClasses([...ALL_CLASS_NUMBERS]);
    setExStart(toLocalDatetimeInput(new Date().toISOString()));
    setExEnd(toLocalDatetimeInput(new Date(Date.now() + 7 * 86400000).toISOString()));
    setExDuration(60);
    setExPin(String(Math.floor(100000 + Math.random() * 900000)));
    setExKkm(75);
    setExMaxViol(config?.maxViolationsDefault ?? 3);
    setExShuffle(DEFAULT_SHUFFLE);
    setExamModalOpen(true);
  };

  const openEditExam = (ex: CbtExam) => {
    setEditingExamId(ex.id);
    setExSubject(ex.subject);
    setExMapel(ex.mapel);
    setExJenis(ex.jenisUjian);
    setExClasses(ex.targetKelas);
    setExStart(toLocalDatetimeInput(ex.startDate));
    setExEnd(toLocalDatetimeInput(ex.endDate));
    setExDuration(ex.durationMinutes);
    setExPin(ex.pin);
    setExKkm(ex.kkm);
    setExMaxViol(ex.maxViolations);
    setExShuffle(ex.shuffleConfig);
    setExamModalOpen(true);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await saveCbtExamApi({
        id: editingExamId ?? undefined,
        subject: exSubject,
        mapel: exMapel || exSubject,
        jenisUjian: exJenis,
        targetKelas: exClasses,
        startDate: new Date(exStart).toISOString(),
        endDate: new Date(exEnd).toISOString(),
        durationMinutes: Number(exDuration),
        pin: exPin,
        kkm: Number(exKkm),
        maxViolations: Number(exMaxViol),
        shuffleConfig: exShuffle,
      });
      setExamModalOpen(false);
      setSelectedExamId(res.exam.id);
      setNotice(`Jadwal ujian "${res.exam.subject}" tersimpan (PIN: ${res.exam.pin}).`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan jadwal ujian.');
    } finally {
      setSaving(false);
    }
  };

  const openQuestionModal = (q?: CbtQuestion) => {
    if (!selectedExamId) {
      setError('Buat atau pilih jadwal ujian terlebih dahulu.');
      return;
    }
    if (!q) {
      setEditingQId(null);
      setQType('PG');
      setQContent('');
      setQImageUrl('');
      setQPoint(1);
      setQOptions(['', '', '', '']);
      setQPgKey('');
      setQPgKompleksKeys([]);
      setQBsStatements([
        { text: '', key: 'Benar' },
        { text: '', key: 'Salah' },
      ]);
      setQJodohPairs([
        { q: '', a: '' },
        { q: '', a: '' },
      ]);
      setQJodohDistractors('');
      setQEsaiRubrik('');
      setQModalOpen(true);
      return;
    }

    setEditingQId(q.id);
    setQType(q.type);
    setQContent(q.content);
    setQImageUrl(q.imageUrl);
    setQPoint(q.point || 1);

    if (q.type === 'PG') {
      const opts = Array.isArray(q.options) ? q.options.map(String) : ['', '', '', ''];
      setQOptions(opts.length > 0 ? opts : ['', '', '', '']);
      setQPgKey(String(q.correctAnswer ?? ''));
    } else if (q.type === 'PG_KOMPLEKS') {
      const opts = Array.isArray(q.options) ? q.options.map(String) : ['', '', '', ''];
      setQOptions(opts.length > 0 ? opts : ['', '', '', '']);
      setQPgKompleksKeys(Array.isArray(q.correctAnswer) ? q.correctAnswer.map(String) : []);
    } else if (q.type === 'BS') {
      const stmts = Array.isArray(q.options) ? q.options.map(String) : [];
      const keyObj = (q.correctAnswer && typeof q.correctAnswer === 'object' ? q.correctAnswer : {}) as Record<
        string,
        'Benar' | 'Salah'
      >;
      setQBsStatements(
        stmts.map((text, idx) => ({
          text,
          key: keyObj[String(idx)] === 'Salah' ? 'Salah' : 'Benar',
        }))
      );
    } else if (q.type === 'JODOH') {
      const raw = q.options as { pairs?: CbtJodohPair[]; distractors?: string[] } | CbtJodohPair[];
      const pairs = Array.isArray(raw) ? raw : raw?.pairs ?? [];
      const distractors = !Array.isArray(raw) && Array.isArray(raw?.distractors) ? raw.distractors : [];
      setQJodohPairs(pairs.length > 0 ? pairs : [{ q: '', a: '' }]);
      setQJodohDistractors(distractors.join(', '));
    } else {
      setQEsaiRubrik(String(q.correctAnswer ?? ''));
    }
    setQModalOpen(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamId) return;
    setSaving(true);
    try {
      let options: unknown = [];
      let correctAnswer: unknown = '';

      if (qType === 'PG') {
        const cleanOpts = qOptions.map((o) => o.trim()).filter(Boolean);
        if (cleanOpts.length < 2) throw new Error('Minimal 2 opsi jawaban untuk Pilihan Ganda.');
        if (!cleanOpts.includes(qPgKey)) throw new Error('Pilih salah satu opsi sebagai Kunci Jawaban.');
        options = cleanOpts;
        correctAnswer = qPgKey;
      } else if (qType === 'PG_KOMPLEKS') {
        const cleanOpts = qOptions.map((o) => o.trim()).filter(Boolean);
        if (cleanOpts.length < 2) throw new Error('Minimal 2 opsi untuk PG Kompleks.');
        if (qPgKompleksKeys.length === 0) throw new Error('Centang minimal 1 kunci jawaban benar.');
        options = cleanOpts;
        correctAnswer = qPgKompleksKeys;
      } else if (qType === 'BS') {
        const cleanStmts = qBsStatements.filter((s) => s.text.trim());
        if (cleanStmts.length === 0) throw new Error('Tambahkan minimal 1 pernyataan Benar/Salah.');
        options = cleanStmts.map((s) => s.text.trim());
        const keyMap: Record<string, string> = {};
        cleanStmts.forEach((s, idx) => {
          keyMap[String(idx)] = s.key;
        });
        correctAnswer = keyMap;
      } else if (qType === 'JODOH') {
        const cleanPairs = qJodohPairs.filter((p) => p.q.trim() && p.a.trim());
        if (cleanPairs.length < 2) throw new Error('Minimal 2 pasangan menjodohkan.');
        const distractors = qJodohDistractors
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        options = { pairs: cleanPairs, distractors };
        correctAnswer = 'Auto-Check';
      } else {
        options = [];
        correctAnswer = qEsaiRubrik.trim();
      }

      await saveCbtQuestionApi({
        id: editingQId ?? undefined,
        examId: selectedExamId,
        type: qType,
        content: qContent,
        imageUrl: qImageUrl,
        options,
        correctAnswer,
        isRequired: true,
        point: Number(qPoint) || 1,
      });
      setQModalOpen(false);
      setNotice('Soal CBT berhasil disimpan.');
      await loadExamQuestions(selectedExamId);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan soal.');
    } finally {
      setSaving(false);
    }
  };

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamId) return;
    setSaving(true);
    try {
      const res = await batchCreateCbtQuestionsApi(selectedExamId, batchText);
      setBatchModalOpen(false);
      setBatchText('');
      setNotice(`${res.count} soal berhasil ditambahkan dari teks batch.`);
      await loadExamQuestions(selectedExamId);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses batch soal.');
    } finally {
      setSaving(false);
    }
  };

  const handleImportExcelFile = async (e: React.ChangeEvent<HTMLInputElement>, targetExamId?: string) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaving(true);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const base64 = btoa(binary);
      const res = await importCbtExcelApi({ base64, targetExamId });
      setNotice(
        `Impor Excel selesai: ${res.examsAdded} jadwal ujian dan ${res.questionsAdded} soal ditambahkan.`
      );
      await loadOverview();
      if (selectedExamId) await loadExamQuestions(selectedExamId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengimpor file Excel.');
    } finally {
      setSaving(false);
      e.target.value = '';
    }
  };

  const handleDownloadQuestionTemplate = () => {
    const wb = XLSX.utils.book_new();
    const rows = [
      {
        Type: 'PG',
        Content: 'Ibu kota negara Indonesia adalah?',
        ImageURL: '',
        Options: JSON.stringify(['Bandung', 'Jakarta', 'Surabaya', 'Medan']),
        CorrectAnswer: 'Jakarta',
        Point: 2,
      },
      {
        Type: 'BS',
        Content: 'Tentukan Benar atau Salah pernyataan berikut:',
        ImageURL: '',
        Options: JSON.stringify(['Air mendidih pada 100°C', 'Matahari mengelilingi bumi']),
        CorrectAnswer: JSON.stringify({ '0': 'Benar', '1': 'Salah' }),
        Point: 2,
      },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Questions');
    XLSX.writeFile(wb, 'Template_Soal_CBT_SISTA.xlsx');
  };

  const handleExportExamResults = () => {
    const exam = exams.find((x) => x.id === selectedExamId);
    const rows = monitorRows.map((r) => ({
      UserID: r.userId,
      NISN: r.nisn,
      NamaSiswa: r.nama,
      Kelas: r.kelas,
      Status: r.monitorStatus,
      Terjawab: `${r.answeredCount}/${r.totalQuestions}`,
      Pelanggaran: r.violationCount,
      NilaiAkhir: r.score,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Nilai_Ujian');
    XLSX.writeFile(wb, `Hasil_CBT_${(exam?.subject || 'Ujian').replace(/\s+/g, '_')}.xlsx`);
  };

  const openResponseDetails = async (responseId: string) => {
    try {
      const det = await fetchCbtResponseDetailsApi(responseId);
      setEssayDraft(det.response.essayGrades || {});
      setDetailModal(det);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuka detail jawaban.');
    }
  };

  const handleSaveEssayGrades = async () => {
    if (!detailModal) return;
    setSaving(true);
    try {
      const res = await saveEssayGradesApi(detailModal.response.id, essayDraft);
      setDetailModal({ ...detailModal, response: res.response });
      setNotice(`Nilai esai & skor akhir (${res.response.totalScore}) berhasil diperbarui.`);
      if (selectedExamId) await loadMonitor(selectedExamId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan nilai esai.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await saveCbtConfigApi({
        cbtSpreadsheetId: cfgSheetId,
        showExamResult: cfgShowResult,
        allowFullscreenStrict: cfgFullscreen,
        maxViolationsDefault: Number(cfgMaxViol) || 3,
        subjects: config?.subjects,
      });
      setConfig(res.config);
      setNotice('Pengaturan CBT & sinkronisasi Spreadsheet CBT berhasil disimpan.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan CBT.');
    } finally {
      setSaving(false);
    }
  };

  const filteredMonitorRows = useMemo(() => {
    return monitorRows.filter((r) => (monitorClassFilter === 'ALL' ? true : r.kelas === monitorClassFilter));
  }, [monitorRows, monitorClassFilter]);

  const monitorStats = useMemo(() => {
    let belum = 0;
    let mengerjakan = 0;
    let selesai = 0;
    let curang = 0;
    for (const r of filteredMonitorRows) {
      if (r.monitorStatus === 'Belum Login') belum++;
      else if (r.monitorStatus === 'Selesai') selesai++;
      else if (r.monitorStatus === 'Curang') curang++;
      else mengerjakan++;
    }
    return { belum, mengerjakan, selesai, curang, total: filteredMonitorRows.length };
  }, [filteredMonitorRows]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">
            Manajemen Ujian Online (CBT) SISTA
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Kelola jadwal ujian, bank soal (PG, PG Kompleks, Benar/Salah, Menjodohkan, Esai), impor Excel, monitor proctoring, serta koreksi esai. ·{' '}
            <strong className="text-teal-800">{studentAccountsCount} akun siswa</strong> siap login dari sheet <code className="font-mono bg-slate-100 px-1 rounded">USERS</code>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 cursor-pointer">
            <Upload className="w-4 h-4 text-teal-700" />
            <span>Impor Workbook Excel CBT</span>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => handleImportExcelFile(e)}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={openCreateExam}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Jadwal Ujian</span>
          </button>
        </div>
      </section>

      {/* ASAS GANJIL 2026 ok.xlsx & Google Spreadsheet Sync Banner */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-teal-700" />
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Sinkronisasi &amp; Gabungkan <span className="font-mono">ASAS GANJIL 2026 ok.xlsx</span> ke Google Spreadsheet
              </h3>
            </div>
            <p className="text-xs text-slate-600">
              {asasWorkbook?.exists
                ? `Data ASAS GANJIL 2026 ok.xlsx sudah dimuat otomatis ke CBT SISTA (${asasWorkbook.examsCount} ujian, ${asasWorkbook.questionsCount.toLocaleString('id-ID')} soal, ${asasWorkbook.responsesCount.toLocaleString('id-ID')} hasil, ${asasWorkbook.logsCount} log, ${asasWorkbook.subjectsCount} mapel).`
                : `Total CBT termuat: ${exams.length} ujian.`}
              {' '}Target Spreadsheet ID:{' '}
              <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-800">
                {activeSpreadsheetId || '1hnVXY-ZoD__91QJD9257nKMpTefeq-n4MMCDNAaza7E'}
              </code>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!googleToken ? (
              <button
                type="button"
                disabled={googleAuthBusy}
                onClick={handleGoogleSheetsSignIn}
                className="gsi-material-button inline-flex items-center gap-2.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold shadow-xs cursor-pointer disabled:opacity-60"
              >
                <span className="w-4 h-4 shrink-0 inline-block">
                  <svg viewBox="0 0 48 48" className="w-4 h-4 block">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                </span>
                <span>{googleAuthBusy ? 'Menghubungkan...' : 'Sign in with Google'}</span>
              </button>
            ) : (
              <>
                {googleEmail && (
                  <span className="text-xs text-slate-600 bg-slate-100 px-2.5 py-1.5 rounded-lg">
                    Google: <strong className="text-slate-900">{googleEmail}</strong>
                  </span>
                )}
                <button
                  type="button"
                  disabled={mergingToSheet}
                  onClick={() => setMergeConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>{mergingToSheet ? 'Menggabungkan...' : 'Gabungkan ke Spreadsheet'}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await logoutGoogleSheets();
                    setGoogleToken(null);
                    setGoogleEmail(null);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Putus Google
                </button>
              </>
            )}
          </div>
        </div>

        {mergeResult && (
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 space-y-2">
            <div className="text-xs font-bold text-emerald-900">
              Hasil Penggabungan ke &ldquo;{mergeResult.spreadsheetTitle}&rdquo;:
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
              {mergeResult.tabsUpdated.map((t) => (
                <div key={t.tabName} className="bg-white border border-emerald-200 rounded-lg p-2">
                  <div className="font-mono font-bold text-slate-800">{t.tabName}</div>
                  <div className="text-emerald-700 font-semibold">+{t.inserted} baru</div>
                  {t.skippedExisting > 0 && (
                    <div className="text-[11px] text-slate-500">{t.skippedExisting} sudah ada</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-900 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="font-bold text-red-700 cursor-pointer">
            Tutup
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="font-bold text-emerald-700 cursor-pointer">
            Tutup
          </button>
        </div>
      )}

      {/* Sub Navigation */}
      <div className="bg-white border border-slate-200 rounded-2xl p-2 flex flex-wrap gap-1.5">
        {(
          [
            ['jadwal', 'Jadwal Ujian', CalendarDays],
            ['bank_soal', 'Bank Soal', BookOpen],
            ['monitor', 'Monitor & Koreksi Nilai', MonitorCheck],
            ['pengaturan', 'Mapel & Pengaturan CBT', Settings],
          ] as Array<[CbtAdminTab, string, typeof CalendarDays]>
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              subTab === id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* SUBTAB 1: JADWAL UJIAN */}
      {subTab === 'jadwal' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          {exams.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={examSearch}
                  onChange={(e) => setExamSearch(e.target.value)}
                  placeholder="Cari nama ujian, mapel, atau PIN..."
                  className="w-full sm:w-64 rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm"
                />
                <select
                  value={examClassFilter}
                  onChange={(e) => setExamClassFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm bg-white"
                >
                  <option value="ALL">Semua Kelas (4–12)</option>
                  {ALL_CLASS_NUMBERS.map((k) => (
                    <option key={k} value={k}>
                      Kelas {k}
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-xs font-semibold text-slate-500">
                Menampilkan{' '}
                {
                  exams.filter((ex) => {
                    const matchCls =
                      examClassFilter === 'ALL' || ex.targetKelas.includes(examClassFilter);
                    const q = examSearch.trim().toLowerCase();
                    const matchSearch =
                      !q ||
                      ex.subject.toLowerCase().includes(q) ||
                      ex.mapel.toLowerCase().includes(q) ||
                      ex.pin.toLowerCase().includes(q) ||
                      ex.id.toLowerCase().includes(q);
                    return matchCls && matchSearch;
                  }).length
                }{' '}
                dari {exams.length} ujian
              </div>
            </div>
          )}

          {loading && exams.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-teal-700" />
              Memuat daftar ujian CBT...
            </div>
          ) : exams.length === 0 ? (
            <div className="py-12 text-center space-y-3 border border-dashed border-slate-300 rounded-xl bg-slate-50">
              <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-bold text-slate-800">Belum Ada Jadwal Ujian CBT</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Klik <strong>Buat Jadwal Ujian</strong> untuk membuat ujian baru, atau gunakan{' '}
                <strong>Impor Workbook Excel CBT</strong> untuk mengimpor file ujian seperti <code className="font-mono">.xlsx</code> langsung.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {exams
                .filter((ex) => {
                  const matchCls =
                    examClassFilter === 'ALL' || ex.targetKelas.includes(examClassFilter);
                  const q = examSearch.trim().toLowerCase();
                  const matchSearch =
                    !q ||
                    ex.subject.toLowerCase().includes(q) ||
                    ex.mapel.toLowerCase().includes(q) ||
                    ex.pin.toLowerCase().includes(q) ||
                    ex.id.toLowerCase().includes(q);
                  return matchCls && matchSearch;
                })
                .map((ex) => (
                <div
                  key={ex.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-mono text-slate-500">{ex.id}</span>
                        <h3 className="text-base font-bold text-slate-900">{ex.subject}</h3>
                        <div className="text-xs text-slate-600">
                          {ex.mapel} · {ex.jenisUjian}
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold shrink-0 ${
                          ex.status === 'Aktif'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : ex.status === 'Completed'
                            ? 'bg-blue-50 text-blue-800 border border-blue-200'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {ex.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs text-slate-700">
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 font-mono">
                        <KeyRound className="w-3.5 h-3.5 text-rose-600" />
                        PIN: <strong>{ex.pin}</strong>
                      </span>
                      <span className="px-2 py-1 rounded-lg bg-white border border-slate-200">
                        Durasi: <strong>{ex.durationMinutes} mnt</strong>
                      </span>
                      <span className="px-2 py-1 rounded-lg bg-white border border-slate-200">
                        Soal: <strong>{ex.questionCount ?? 0}</strong>
                      </span>
                    </div>

                    <div className="text-xs text-slate-600">
                      Kelas Target:{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {ex.targetKelas.join(', ')}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedExamId(ex.id);
                          setSubTab('bank_soal');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
                      >
                        Kelola Soal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedExamId(ex.id);
                          setSubTab('monitor');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                      >
                        Monitor
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditExam(ex)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const next = ex.status === 'Aktif' ? 'Non-Aktif' : 'Aktif';
                          await toggleCbtExamStatusApi(ex.id, next);
                          await loadOverview();
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        {ex.status === 'Aktif' ? 'Non-Aktifkan' : 'Aktifkan'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await removeCbtExamApi(ex.id);
                          await loadOverview();
                        }}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Hapus Ujian"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SUBTAB 2: BANK SOAL */}
      {subTab === 'bank_soal' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div className="flex-1 max-w-md">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Pilih Ujian</label>
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
              >
                <option value="">-- Pilih Ujian --</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.subject} (Kelas {ex.targetKelas.join(',')}) · {ex.questionCount ?? 0} soal
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openQuestionModal()}
                disabled={!selectedExamId}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-45 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Soal</span>
              </button>
              <button
                type="button"
                onClick={() => setBatchModalOpen(true)}
                disabled={!selectedExamId}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
              >
                <ClipboardCheck className="w-4 h-4 text-teal-700" />
                <span>Tempel Teks Batch</span>
              </button>
              <button
                type="button"
                onClick={() => setCopyModalOpen(true)}
                disabled={!selectedExamId || exams.length < 2}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
              >
                <Copy className="w-4 h-4" />
                <span>Salin Soal</span>
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <span>Impor Excel Soal</span>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  disabled={!selectedExamId}
                  onChange={(e) => handleImportExcelFile(e, selectedExamId)}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={handleDownloadQuestionTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Template</span>
              </button>
            </div>
          </div>

          {selectedQuestionIds.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-amber-900">
                {selectedQuestionIds.length} soal dipilih
              </span>
              <button
                type="button"
                onClick={async () => {
                  await bulkRemoveCbtQuestionsApi(selectedQuestionIds);
                  await loadExamQuestions(selectedExamId);
                  await loadOverview();
                }}
                className="px-3 py-1.5 rounded-lg bg-rose-700 text-white font-semibold hover:bg-rose-800 cursor-pointer"
              >
                Hapus Soal Terpilih
              </button>
            </div>
          )}

          {questions.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Belum ada soal pada ujian ini. Tambahkan soal secara manual, tempel batch teks, atau impor Excel.
            </div>
          ) : (
            <div className="space-y-2.5">
              {questions.map((q, idx) => (
                <div
                  key={q.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedQuestionIds.includes(q.id)}
                      onChange={(e) =>
                        setSelectedQuestionIds((prev) =>
                          e.target.checked ? [...prev, q.id] : prev.filter((id) => id !== q.id)
                        )
                      }
                      className="mt-1 w-4 h-4 rounded"
                    />
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900">#{idx + 1}</span>
                        <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
                          {QUESTION_TYPE_LABELS[q.type]}
                        </span>
                        <span className="font-mono text-slate-500">Bobot: {q.point}</span>
                      </div>
                      <div className="text-sm font-medium text-slate-900 line-clamp-2 whitespace-pre-line">
                        {q.content}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewQ(q)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 inline mr-1" />
                      Lihat
                    </button>
                    <button
                      type="button"
                      onClick={() => openQuestionModal(q)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await removeCbtQuestionApi(q.id);
                        await loadExamQuestions(selectedExamId);
                        await loadOverview();
                      }}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SUBTAB 3: MONITOR & KOREKSI NILAI */}
      {subTab === 'monitor' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
              >
                <option value="">-- Pilih Ujian --</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.subject} (PIN: {ex.pin})
                  </option>
                ))}
              </select>

              <select
                value={monitorClassFilter}
                onChange={(e) => setMonitorClassFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="ALL">Semua Kelas</option>
                {ALL_CLASS_NUMBERS.map((cls) => (
                  <option key={cls} value={cls}>
                    Kelas {cls}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => loadMonitor(selectedExamId)}
                disabled={!selectedExamId}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!selectedExamId) return;
                  const res = await bulkUnlockCbtExamApi(selectedExamId);
                  setNotice(`${res.count} peserta yang terkunci berhasil di-Unlock.`);
                  await loadMonitor(selectedExamId);
                }}
                disabled={!selectedExamId}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>Unlock Semua</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!selectedExamId) return;
                  const res = await bulkResetCbtExamApi(selectedExamId);
                  setNotice(`${res.count} data pengerjaan ujian di-Reset.`);
                  await loadMonitor(selectedExamId);
                }}
                disabled={!selectedExamId || monitorResponses.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-300 bg-rose-50 text-rose-800 text-xs font-semibold hover:bg-rose-100 disabled:opacity-45 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Semua</span>
              </button>
              <button
                type="button"
                onClick={handleExportExamResults}
                disabled={filteredMonitorRows.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Nilai Excel</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-slate-500 font-semibold">Belum Login</div>
              <div className="text-lg font-extrabold text-slate-900 font-mono">{monitorStats.belum}</div>
            </div>
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
              <div className="text-blue-700 font-semibold">Sedang Mengerjakan</div>
              <div className="text-lg font-extrabold text-blue-900 font-mono">{monitorStats.mengerjakan}</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-emerald-700 font-semibold">Selesai</div>
              <div className="text-lg font-extrabold text-emerald-900 font-mono">{monitorStats.selesai}</div>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
              <div className="text-rose-700 font-semibold">Terkunci / Curang</div>
              <div className="text-lg font-extrabold text-rose-900 font-mono">{monitorStats.curang}</div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">Siswa</th>
                  <th className="py-2.5 pr-3 font-semibold">Kelas</th>
                  <th className="py-2.5 pr-3 font-semibold">Status</th>
                  <th className="py-2.5 pr-3 font-semibold">Progres</th>
                  <th className="py-2.5 pr-3 font-semibold">Pelanggaran</th>
                  <th className="py-2.5 pr-3 font-semibold text-right">Nilai</th>
                  <th className="py-2.5 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMonitorRows.map((row) => (
                  <tr key={row.userId} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <StudentAvatar name={row.nama} photoUrl={row.pasFoto} sizeClass="w-8 h-8" textClass="text-[10px]" />
                        <div>
                          <div className="font-semibold text-slate-900">{row.nama}</div>
                          <div className="text-[11px] font-mono text-slate-500">{row.userId}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-bold text-slate-800">{row.kelas}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${
                          row.monitorStatus === 'Selesai'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : row.monitorStatus === 'Curang'
                            ? 'bg-rose-50 text-rose-800 border border-rose-200'
                            : row.monitorStatus === 'Mengerjakan' || row.monitorStatus === 'Sudah Login'
                            ? 'bg-blue-50 text-blue-800 border border-blue-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {row.monitorStatus}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs">
                      {row.answeredCount}/{row.totalQuestions}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs">
                      <span className={row.violationCount > 0 ? 'text-rose-700 font-bold' : 'text-slate-500'}>
                        {row.violationCount}x
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-slate-900">
                      {row.responseId ? row.score : '-'}
                      {row.hasUngradedEssay && (
                        <div className="text-[10px] font-sans text-amber-700 font-semibold">Perlu Koreksi Esai</div>
                      )}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap space-x-1">
                      {row.responseId && (
                        <>
                          <button
                            type="button"
                            onClick={() => openResponseDetails(row.responseId!)}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                          >
                            Detail / Koreksi
                          </button>
                          {row.monitorStatus === 'Curang' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await unlockCbtResponseApi(row.responseId!);
                                await loadMonitor(selectedExamId);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 cursor-pointer"
                            >
                              Unlock
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await resetCbtResponseApi(row.responseId!);
                              await loadMonitor(selectedExamId);
                            }}
                            className="px-2 py-1 rounded-lg border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50 cursor-pointer"
                          >
                            Reset
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SUBTAB 4: PENGATURAN CBT & MAPEL */}
      {subTab === 'pengaturan' && config && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
          <h3 className="text-base font-bold text-slate-900">Pengaturan Sistem CBT &amp; Master Mata Pelajaran</h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfgShowResult}
                  onChange={(e) => setCfgShowResult(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span className="text-sm font-semibold text-slate-800">
                  Tampilkan Nilai Otomatis ke Siswa Setelah Selesai Ujian
                </span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfgFullscreen}
                  onChange={(e) => setCfgFullscreen(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span className="text-sm font-semibold text-slate-800">
                  Aktifkan Anti-Cheat &amp; Deteksi Pindah Tab Browser
                </span>
              </label>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Batas Pelanggaran Default sebelum Diskualifikasi
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={cfgMaxViol}
                  onChange={(e) => setCfgMaxViol(Number(e.target.value))}
                  className="w-32 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                ID Google Spreadsheet Khusus CBT (Opsional)
              </label>
              <input
                type="text"
                value={cfgSheetId}
                onChange={(e) => setCfgSheetId(e.target.value)}
                placeholder="Kosongkan jika menggunakan tab UJIAN & SOAL di Spreadsheet SISTA utama"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
              />
              <p className="text-[11px] text-slate-500">
                Jika Anda punya file Google Spreadsheet terpisah khusus CBT (dengan tab <code className="font-mono">Exams</code>, <code className="font-mono">Questions</code>, <code className="font-mono">Master_Data</code>), masukkan ID-nya di sini untuk sinkronisasi langsung.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-700">Daftar Mata Pelajaran ({config.subjects.length})</div>
            <div className="flex flex-wrap gap-1.5">
              {config.subjects.map((sub) => (
                <span
                  key={sub}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs font-medium text-slate-800"
                >
                  <span>{sub}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) =>
                        prev ? { ...prev, subjects: prev.subjects.filter((s) => s !== sub) } : prev
                      )
                    }
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2 max-w-sm">
              <input
                type="text"
                value={newSubjectName}
                onChange={(e) => setNewSubjectName(e.target.value)}
                placeholder="Tambah nama mata pelajaran..."
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = newSubjectName.trim();
                  if (!trimmed || !config) return;
                  if (!config.subjects.includes(trimmed)) {
                    setConfig({ ...config, subjects: [...config.subjects, trimmed] });
                  }
                  setNewSubjectName('');
                }}
                className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Tambah Mapel
              </button>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan CBT'}</span>
            </button>
          </div>
        </form>
      )}

      {/* MODAL: CREATE / EDIT EXAM */}
      {examModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveExam}
            className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-5 space-y-4 shadow-xl my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingExamId ? 'Edit Jadwal Ujian CBT' : 'Buat Jadwal Ujian CBT Baru'}
              </h3>
              <button type="button" onClick={() => setExamModalOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Judul Ujian</label>
                <input
                  type="text"
                  required
                  value={exSubject}
                  onChange={(e) => setExSubject(e.target.value)}
                  placeholder="Contoh: ASAS Matematika Kelas 8"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mata Pelajaran</label>
                <input
                  type="text"
                  list="cbt-mapel-list"
                  required
                  value={exMapel}
                  onChange={(e) => setExMapel(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <datalist id="cbt-mapel-list">
                  {config?.subjects.map((m) => <option key={m} value={m} />)}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Waktu Mulai</label>
                <input
                  type="datetime-local"
                  required
                  value={exStart}
                  onChange={(e) => setExStart(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Waktu Selesai</label>
                <input
                  type="datetime-local"
                  required
                  value={exEnd}
                  onChange={(e) => setExEnd(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Durasi (Menit)</label>
                <input
                  type="number"
                  min={5}
                  required
                  value={exDuration}
                  onChange={(e) => setExDuration(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">PIN Sesi Ujian</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    required
                    value={exPin}
                    onChange={(e) => setExPin(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => setExPin(String(Math.floor(100000 + Math.random() * 900000)))}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    Acak
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">KKM / Jenis Ujian</label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={exKkm}
                    onChange={(e) => setExKkm(Number(e.target.value))}
                    className="w-20 rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                  <input
                    type="text"
                    value={exJenis}
                    onChange={(e) => setExJenis(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Batas Pelanggaran Tab</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={exMaxViol}
                  onChange={(e) => setExMaxViol(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-700 mb-1.5">Target Kelas (Angka 4–12)</div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_CLASS_NUMBERS.map((cls) => {
                  const checked = exClasses.includes(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() =>
                        setExClasses((prev) =>
                          checked ? prev.filter((c) => c !== cls) : [...prev, cls]
                        )
                      }
                      className={`px-3 py-1 rounded-lg text-xs font-mono font-bold border cursor-pointer ${
                        checked
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {cls}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Shuffle className="w-3.5 h-3.5 text-teal-700" />
                <span>Pengaturan Acak Soal per Tipe</span>
              </div>
              <div className="flex flex-wrap gap-3 text-xs">
                {(['PG', 'PG_KOMPLEKS', 'BS', 'JODOH', 'Esai'] as CbtQuestionType[]).map((t) => (
                  <label key={t} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={exShuffle[t]}
                      onChange={(e) => setExShuffle((prev) => ({ ...prev, [t]: e.target.checked }))}
                    />
                    <span>{t}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setExamModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer">
                {saving ? 'Menyimpan...' : 'Simpan Jadwal Ujian'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADD / EDIT QUESTION */}
      {qModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveQuestion}
            className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-5 space-y-4 shadow-xl my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingQId ? 'Edit Soal CBT' : 'Tambah Soal CBT Baru'}
              </h3>
              <button type="button" onClick={() => setQModalOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tipe Soal</label>
                <select
                  value={qType}
                  onChange={(e) => setQType(e.target.value as CbtQuestionType)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {(Object.keys(QUESTION_TYPE_LABELS) as CbtQuestionType[]).map((t) => (
                    <option key={t} value={t}>
                      {QUESTION_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Bobot Nilai</label>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={qPoint}
                  onChange={(e) => setQPoint(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Pertanyaan / Stimulus</label>
              <textarea
                rows={4}
                required
                value={qContent}
                onChange={(e) => setQContent(e.target.value)}
                placeholder="Tulis pertanyaan soal di sini..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">URL Gambar Ilustrasi (Opsional)</label>
              <input
                type="url"
                value={qImageUrl}
                onChange={(e) => setQImageUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>

            {/* Dynamic Answer Builder by Type */}
            {(qType === 'PG' || qType === 'PG_KOMPLEKS') && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Opsi Jawaban ({qType === 'PG' ? 'Pilih 1 Kunci' : 'Centang Semua Kunci Benar'})
                  </span>
                  <button
                    type="button"
                    onClick={() => setQOptions((prev) => [...prev, ''])}
                    className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    + Tambah Opsi
                  </button>
                </div>
                {qOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    {qType === 'PG' ? (
                      <input
                        type="radio"
                        name="pg-key"
                        checked={Boolean(opt.trim()) && qPgKey === opt.trim()}
                        onChange={() => setQPgKey(opt.trim())}
                      />
                    ) : (
                      <input
                        type="checkbox"
                        checked={Boolean(opt.trim()) && qPgKompleksKeys.includes(opt.trim())}
                        onChange={(e) => {
                          const val = opt.trim();
                          if (!val) return;
                          setQPgKompleksKeys((prev) =>
                            e.target.checked ? [...prev, val] : prev.filter((x) => x !== val)
                          );
                        }}
                      />
                    )}
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => {
                        const val = e.target.value;
                        const old = opt.trim();
                        setQOptions((prev) => prev.map((x, i) => (i === idx ? val : x)));
                        if (qType === 'PG' && qPgKey === old) setQPgKey(val.trim());
                      }}
                      placeholder={`Opsi ${String.fromCharCode(65 + idx)}`}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                    {qOptions.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setQOptions((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-rose-600 p-1 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {qType === 'BS' && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Daftar Pernyataan Benar / Salah</span>
                  <button
                    type="button"
                    onClick={() => setQBsStatements((prev) => [...prev, { text: '', key: 'Benar' }])}
                    className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    + Tambah Pernyataan
                  </button>
                </div>
                {qBsStatements.map((st, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={st.text}
                      onChange={(e) =>
                        setQBsStatements((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, text: e.target.value } : x))
                        )
                      }
                      placeholder={`Pernyataan ${idx + 1}`}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                    <select
                      value={st.key}
                      onChange={(e) =>
                        setQBsStatements((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, key: e.target.value as 'Benar' | 'Salah' } : x
                          )
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                    >
                      <option value="Benar">Benar</option>
                      <option value="Salah">Salah</option>
                    </select>
                  </div>
                ))}
              </div>
            )}

            {qType === 'JODOH' && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Pasangan Pernyataan (Kiri → Kanan)</span>
                  <button
                    type="button"
                    onClick={() => setQJodohPairs((prev) => [...prev, { q: '', a: '' }])}
                    className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    + Tambah Pasangan
                  </button>
                </div>
                {qJodohPairs.map((pair, idx) => (
                  <div key={idx} className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={pair.q}
                      onChange={(e) =>
                        setQJodohPairs((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, q: e.target.value } : x))
                        )
                      }
                      placeholder={`Soal kiri ${idx + 1}`}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                    <input
                      type="text"
                      value={pair.a}
                      onChange={(e) =>
                        setQJodohPairs((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, a: e.target.value } : x))
                        )
                      }
                      placeholder={`Pasangan kanan ${idx + 1}`}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                  </div>
                ))}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Pengecoh Tambahan di Kolom Kanan (pisahkan dengan koma, opsional)
                  </label>
                  <input
                    type="text"
                    value={qJodohDistractors}
                    onChange={(e) => setQJodohDistractors(e.target.value)}
                    placeholder="Contoh: Opsi Pengecoh 1, Opsi Pengecoh 2"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            )}

            {qType === 'Esai' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pedoman / Kunci Jawaban Esai (untuk referensi pengoreksi)
                </label>
                <textarea
                  rows={2}
                  value={qEsaiRubrik}
                  onChange={(e) => setQEsaiRubrik(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setQModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer">
                {saving ? 'Menyimpan...' : 'Simpan Soal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: BATCH PASTE */}
      {batchModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleBatchSubmit} className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Tempel Soal Batch dari Word / Teks</h3>
              <button type="button" onClick={() => setBatchModalOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Format yang didukung: nomor soal (<code className="font-mono">1. ...</code>), opsi (<code className="font-mono">A. ...</code> sampai <code className="font-mono">E. ...</code>), dan baris kunci (<code className="font-mono">Jawaban: B</code>).
            </p>
            <textarea
              rows={10}
              required
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              placeholder={`1. Berapakah hasil dari 6 x 7?\nA. 36\nB. 42\nC. 48\nD. 54\nJawaban: B`}
              className="w-full rounded-xl border border-slate-300 p-3 text-xs font-mono"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setBatchModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer">
                {saving ? 'Memproses...' : 'Proses & Simpan Soal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: COPY QUESTIONS */}
      {copyModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Salin Soal dari Ujian Lain</h3>
            <select
              value={copySourceId}
              onChange={(e) => setCopySourceId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">-- Pilih Ujian Sumber --</option>
              {exams
                .filter((e) => e.id !== selectedExamId)
                .map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.subject} ({ex.questionCount ?? 0} soal)
                  </option>
                ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCopyModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer">
                Batal
              </button>
              <button
                type="button"
                disabled={!copySourceId}
                onClick={async () => {
                  const count = await copyCbtQuestionsApi(copySourceId, selectedExamId);
                  setCopyModalOpen(false);
                  setNotice(`${count} soal berhasil disalin.`);
                  await loadExamQuestions(selectedExamId);
                  await loadOverview();
                }}
                className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-45 cursor-pointer"
              >
                Salin Sekarang
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PREVIEW QUESTION */}
      {previewQ && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 text-xs font-bold">
                {QUESTION_TYPE_LABELS[previewQ.type]} · Bobot {previewQ.point}
              </span>
              <button type="button" onClick={() => setPreviewQ(null)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-sm text-slate-900 whitespace-pre-line font-medium">{previewQ.content}</div>
            {previewQ.imageUrl && (
              <img src={previewQ.imageUrl} alt="Ilustrasi soal" className="max-h-56 rounded-xl border border-slate-200 object-contain" />
            )}
            <div className="text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
              <div className="font-bold text-slate-700">Kunci Jawaban:</div>
              <pre className="font-mono whitespace-pre-wrap text-slate-800">
                {typeof previewQ.correctAnswer === 'string'
                  ? previewQ.correctAnswer
                  : JSON.stringify(previewQ.correctAnswer, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DETAIL & KOREKSI ESAI */}
      {detailModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full p-5 space-y-4 shadow-xl my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Lembar Jawaban &amp; Koreksi: {detailModal.response.userNama}
                </h3>
                <div className="text-xs text-slate-500">
                  Kelas {detailModal.response.kelas} · Skor Otomatis: <strong>{detailModal.response.autoScore}</strong> · Skor Total:{' '}
                  <strong className="text-teal-800">{detailModal.response.totalScore}</strong>
                </div>
              </div>
              <button type="button" onClick={() => setDetailModal(null)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {detailModal.questions.map((q, idx) => {
                const ans = detailModal.response.answers[q.id];
                return (
                  <div key={q.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800">
                        #{idx + 1} · {q.type} (Bobot maks: {q.point})
                      </span>
                    </div>
                    <div className="text-sm text-slate-900 whitespace-pre-line">{q.content}</div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="font-semibold text-slate-500">Jawaban Siswa: </span>
                      <span className="font-mono text-slate-900">
                        {ans === undefined
                          ? '(Tidak dijawab)'
                          : typeof ans === 'string'
                          ? ans
                          : JSON.stringify(ans)}
                      </span>
                    </div>
                    {q.type === 'Esai' && (
                      <div className="flex items-center gap-3 pt-1">
                        <label className="font-semibold text-teal-800">
                          Beri Poin Esai (0 – {q.point}):
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={q.point}
                          step={0.5}
                          value={essayDraft[q.id] ?? 0}
                          onChange={(e) =>
                            setEssayDraft((prev) => ({
                              ...prev,
                              [q.id]: Number(e.target.value),
                            }))
                          }
                          className="w-24 rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-sm font-mono font-bold"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button type="button" onClick={() => setDetailModal(null)} className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer">
                Tutup
              </button>
              {detailModal.questions.some((q) => q.type === 'Esai') && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveEssayGrades}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Nilai Esai & Hitung Ulang'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL: MERGE ASAS TO GOOGLE SPREADSHEET */}
      {mergeConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-extrabold text-slate-900">
              Gabungkan Data ke Google Spreadsheet?
            </h3>
            <p className="text-xs sm:text-sm text-slate-600">
              Aksi ini akan menulis dan menggabungkan data dari <strong className="text-slate-900">ASAS GANJIL 2026 ok.xlsx</strong> serta ujian CBT aktif ke Spreadsheet:
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
              <div>
                <span className="text-slate-500">ID Spreadsheet:</span>{' '}
                <code className="font-mono font-bold text-slate-900">
                  {activeSpreadsheetId || '1hnVXY-ZoD__91QJD9257nKMpTefeq-n4MMCDNAaza7E'}
                </code>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-slate-700 pt-1">
                <div>• Tab <strong>MAPEL</strong>: {asasWorkbook?.subjectsCount ?? config?.subjects.length ?? 0} mapel</div>
                <div>• Tab <strong>UJIAN &amp; JADWAL_UJIAN</strong>: {asasWorkbook?.examsCount ?? exams.length} ujian</div>
                <div>• Tab <strong>SOAL</strong>: {(asasWorkbook?.questionsCount ?? 0).toLocaleString('id-ID')} soal</div>
                <div>• Tab <strong>HASIL_UJIAN</strong>: {(asasWorkbook?.responsesCount ?? 0).toLocaleString('id-ID')} hasil</div>
                <div>• Tab <strong>LOG_UJIAN</strong>: {asasWorkbook?.logsCount ?? 0} log</div>
              </div>
              <div className="text-[11px] text-emerald-700 font-semibold pt-1">
                Baris yang ID-nya sudah ada di Spreadsheet otomatis dilewati agar tidak ganda.
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={mergingToSheet}
                onClick={() => setMergeConfirmOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={mergingToSheet}
                onClick={handleConfirmMergeToGoogleSheet}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-bold hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{mergingToSheet ? 'Sedang Menggabungkan...' : 'Ya, Gabungkan Sekarang'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
