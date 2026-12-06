import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Maximize2,
  Minimize2,
  MonitorCheck,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import {
  fetchCbtPublicInfo,
  fetchStudentCbtQuestionsApi,
  loginStudentCbtApi,
  logoutStudentCbtApi,
  logStudentCbtViolationApi,
  setCbtStudentBearerToken,
  submitStudentCbtApi,
  syncStudentCbtProgressApi,
  type CbtLoginResult,
} from '../../lib/api.ts';
import {
  getJenjangFromKelas,
  type CbtExam,
  type CbtQuestionType,
  type CbtResponse,
  type CbtSanitizedQuestion,
} from '../../shared/types.ts';

interface CbtStudentPortalProps {
  onBackToBooth?: () => void;
}

type PortalStage = 'login' | 'exam' | 'result' | 'locked';

const TYPE_LABELS: Record<CbtQuestionType, string> = {
  PG: 'Pilihan Ganda',
  PG_KOMPLEKS: 'Pilihan Ganda Kompleks',
  BS: 'Benar / Salah',
  JODOH: 'Menjodohkan',
  Esai: 'Uraian / Esai',
};

function formatClockSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function cleanRichText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|tr)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isQuestionAnswered(q: CbtSanitizedQuestion, val: unknown): boolean {
  if (val === undefined || val === null) return false;
  if (q.type === 'PG' || q.type === 'Esai') {
    return String(val).trim().length > 0;
  }
  if (q.type === 'PG_KOMPLEKS') {
    return Array.isArray(val) && val.length > 0;
  }
  if (q.type === 'BS') {
    const opts = Array.isArray(q.options) ? q.options : [];
    const obj = typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, string>) : {};
    if (opts.length === 0) return Object.keys(obj).length > 0;
    return opts.every((_, idx) => Boolean(obj[String(idx)]));
  }
  if (q.type === 'JODOH') {
    const leftItems = q.leftItems ?? [];
    const obj = typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, string>) : {};
    if (leftItems.length === 0) return Object.keys(obj).length > 0;
    return leftItems.every((item) => Boolean(obj[item]));
  }
  return false;
}

export function CbtStudentPortal({ onBackToBooth }: CbtStudentPortalProps) {
  const [stage, setStage] = useState<PortalStage>('login');
  const [publicInfo, setPublicInfo] = useState<{
    activeExamCount: number;
    showExamResult: boolean;
    allowFullscreenStrict: boolean;
    studentAccountsCount: number;
  } | null>(null);

  // Login Form
  const [userInput, setUserInput] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Active Session State
  const [studentMeta, setStudentMeta] = useState<{
    userId: string;
    userNama: string;
    kelas: string;
  } | null>(null);
  const [exam, setExam] = useState<CbtExam | null>(null);
  const [questions, setQuestions] = useState<CbtSanitizedQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const answersRef = useRef<Record<string, unknown>>({});
  answersRef.current = answers;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [startTimeIso, setStartTimeIso] = useState('');
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [violationCount, setViolationCount] = useState(0);
  const [allowFullscreenStrict, setAllowFullscreenStrict] = useState(false);
  const [showExamResult, setShowExamResult] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [violationModal, setViolationModal] = useState<{
    count: number;
    max: number;
    details: string;
  } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [runnerError, setRunnerError] = useState('');

  // Result / Receipt State
  const [completedSummary, setCompletedSummary] = useState<{
    totalScore: number;
    autoScore: number;
    status: CbtResponse['status'];
    startTime: string;
    submitTime: string;
    violationCount: number;
    hasEssay: boolean;
  } | null>(null);

  const lastViolationTriggerRef = useRef(0);
  const wasFullscreenRef = useRef(false);
  const autoSubmittedRef = useRef(false);

  const loadInfo = useCallback(async () => {
    try {
      const info = await fetchCbtPublicInfo();
      setPublicInfo(info);
    } catch {
      // ignore initial info error; login will display explicit error if needed
    }
  }, []);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  const handlePerformSubmit = useCallback(
    async (forceFinish = false) => {
      if (submitting) return;
      setSubmitting(true);
      setRunnerError('');
      try {
        const res = await submitStudentCbtApi(answersRef.current, forceFinish);
        setShowExamResult(res.showExamResult);
        setCompletedSummary({
          totalScore: res.response.totalScore,
          autoScore: res.response.autoScore,
          status: res.response.status,
          startTime: res.response.startTime,
          submitTime: res.response.submitTime,
          violationCount: res.response.violationCount,
          hasEssay: res.hasEssay,
        });
        setShowSubmitModal(false);
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        setStage(res.response.status === 'Curang' ? 'locked' : 'result');
      } catch (err) {
        setRunnerError(
          err instanceof Error ? err.message : 'Gagal mengumpulkan jawaban ujian.'
        );
      } finally {
        setSubmitting(false);
      }
    },
    [submitting]
  );

  // Countdown Timer when stage === 'exam'
  useEffect(() => {
    if (stage !== 'exam' || !exam || !startTimeIso) return;
    autoSubmittedRef.current = false;

    const computeRemaining = () => {
      const startMs = Date.parse(startTimeIso);
      const durationMs = Math.max(1, exam.durationMinutes || 60) * 60 * 1000;
      const deadlineMs = (Number.isFinite(startMs) ? startMs : Date.now()) + durationMs;
      return Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));
    };

    setRemainingSeconds(computeRemaining());

    const timer = setInterval(() => {
      const left = computeRemaining();
      setRemainingSeconds(left);
      if (left <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        handlePerformSubmit(true);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [stage, exam, startTimeIso, handlePerformSubmit]);

  // Background Sync every 15 seconds
  useEffect(() => {
    if (stage !== 'exam') return;
    const syncTimer = setInterval(async () => {
      try {
        const res = await syncStudentCbtProgressApi(answersRef.current);
        setViolationCount(res.violationCount);
        setLastSyncedAt(
          new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        );
        if (res.status === 'Curang') {
          setStage('locked');
        }
      } catch {
        // silent background sync retry
      }
    }, 15000);
    return () => clearInterval(syncTimer);
  }, [stage]);

  // Anti-Cheat Listeners (tab switch / window blur / strict fullscreen exit)
  useEffect(() => {
    if (stage !== 'exam' || !exam) return;

    const triggerViolation = async (reason: string) => {
      const now = Date.now();
      if (now - lastViolationTriggerRef.current < 1500) return;
      lastViolationTriggerRef.current = now;

      try {
        const res = await logStudentCbtViolationApi(reason);
        setViolationCount(res.violationCount);
        if (res.disqualified) {
          setViolationModal(null);
          setCompletedSummary({
            totalScore: 0,
            autoScore: 0,
            status: 'Curang',
            startTime: startTimeIso,
            submitTime: new Date().toISOString(),
            violationCount: res.violationCount,
            hasEssay: false,
          });
          setStage('locked');
        } else {
          setViolationModal({
            count: res.violationCount,
            max: res.maxViolations,
            details: reason,
          });
        }
      } catch {
        // ignore network blip
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        triggerViolation('Berpindah tab atau meminimalkan browser saat ujian berlangsung');
      }
    };

    const onWindowBlur = () => {
      triggerViolation('Fokus layar keluar dari halaman ujian');
    };

    const onFullscreenChange = () => {
      const activeFs = Boolean(document.fullscreenElement);
      setIsFullscreen(activeFs);
      if (activeFs) {
        wasFullscreenRef.current = true;
      } else if (allowFullscreenStrict && wasFullscreenRef.current) {
        triggerViolation('Keluar dari mode layar penuh (Fullscreen) saat ujian');
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('fullscreenchange', onFullscreenChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, [stage, exam, allowFullscreenStrict, startTimeIso]);

  const handleToggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userInput.trim() || !password || !pin.trim()) {
      setLoginError('Lengkapi User ID / NISN, Password, dan PIN Sesi Ujian.');
      return;
    }

    setLoggingIn(true);
    setLoginError('');
    try {
      const res: CbtLoginResult = await loginStudentCbtApi({
        userInput: userInput.trim(),
        password,
        pin: pin.trim(),
      });

      setCbtStudentBearerToken(res.token);
      setStudentMeta({
        userId: res.userId,
        userNama: res.userNama,
        kelas: res.kelas,
      });
      setExam(res.exam);
      setShowExamResult(res.showExamResult);
      setAllowFullscreenStrict(res.allowFullscreenStrict);

      if (res.viewResultsOnly && res.response) {
        setCompletedSummary({
          totalScore: res.response.totalScore,
          autoScore: res.response.autoScore,
          status: res.response.status,
          startTime: res.response.startTime,
          submitTime: res.response.submitTime,
          violationCount: res.response.violationCount,
          hasEssay: res.response.hasEssay,
        });
        setStage(res.response.status === 'Curang' ? 'locked' : 'result');
        return;
      }

      const payload = await fetchStudentCbtQuestionsApi();
      setExam(payload.exam);
      setQuestions(payload.questions);
      setAnswers(payload.savedAnswers || {});
      setStartTimeIso(payload.startTime);
      setViolationCount(payload.violationCount);
      setCurrentIndex(0);
      setRunnerError('');
      setStage('exam');
    } catch (err) {
      setLoginError(
        err instanceof Error ? err.message : 'Gagal masuk ke ruang Ujian Online.'
      );
    } finally {
      setLoggingIn(false);
    }
  };

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      await syncStudentCbtProgressApi(answersRef.current);
      setLastSyncedAt(
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
      );
    } catch (err) {
      setRunnerError(err instanceof Error ? err.message : 'Gagal menyimpan progres jawaban.');
    } finally {
      setSyncing(false);
    }
  };

  const handleExitToLogin = async () => {
    try {
      await logoutStudentCbtApi();
    } catch {
      setCbtStudentBearerToken('');
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    setStage('login');
    setExam(null);
    setQuestions([]);
    setAnswers({});
    setCompletedSummary(null);
    setViolationModal(null);
    setPassword('');
    setPin('');
    loadInfo();
  };

  const answeredCount = useMemo(
    () => questions.filter((q) => isQuestionAnswered(q, answers[q.id])).length,
    [questions, answers]
  );

  const unansweredRequiredCount = useMemo(
    () => questions.filter((q) => q.isRequired && !isQuestionAnswered(q, answers[q.id])).length,
    [questions, answers]
  );

  const currentQuestion = questions[currentIndex] ?? null;

  // =========================================================================
  // STAGE 1: LOGIN CBT
  // =========================================================================
  if (stage === 'login') {
    return (
      <div className="max-w-lg mx-auto py-2 sm:py-6">
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-6 sm:p-8 space-y-6">
          <div className="space-y-2 text-center">
            <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center mx-auto">
              <MonitorCheck className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
              Masuk Ruang Ujian Online (CBT)
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Gunakan User ID / NISN dan Kata Sandi akun SISTA serta PIN Sesi dari pengawas ujian.
            </p>
          </div>

          {publicInfo && (
            <div className="grid grid-cols-2 gap-2.5 text-center bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-xs">
              <div>
                <div className="text-slate-500">Ujian Aktif</div>
                <div className="font-extrabold text-slate-900 text-base tabular-nums">
                  {publicInfo.activeExamCount}
                </div>
              </div>
              <div className="border-l border-slate-200">
                <div className="text-slate-500">Akun Peserta</div>
                <div className="font-extrabold text-slate-900 text-base tabular-nums">
                  {publicInfo.studentAccountsCount}
                </div>
              </div>
            </div>
          )}

          {loginError && (
            <div className="bg-red-50 border border-red-200 text-red-900 rounded-xl px-4 py-3 text-xs sm:text-sm flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                User ID / NISN / Username
              </label>
              <div className="relative">
                <UserCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userInput}
                  onChange={(e) => setUserInput(e.target.value)}
                  placeholder="Contoh: 0097347471 atau username SISTA"
                  autoComplete="username"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">Kata Sandi</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi akun warga belajar"
                  autoComplete="current-password"
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Lihat atau sembunyikan kata sandi"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">PIN Sesi Ujian</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.toUpperCase())}
                  placeholder="Masukkan PIN dari Tutor / Pengawas"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-mono uppercase tracking-wider text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {loggingIn ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Memverifikasi Peserta &amp; PIN...</span>
                </>
              ) : (
                <>
                  <MonitorCheck className="w-4 h-4" />
                  <span>Mulai Ujian Sekarang</span>
                </>
              )}
            </button>
          </form>

          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
            <span>Paket A (4–6) · Paket B (7–9) · Paket C (10–12)</span>
            {onBackToBooth && (
              <button
                type="button"
                onClick={onBackToBooth}
                className="font-semibold text-teal-700 hover:underline cursor-pointer"
              >
                Kembali ke Bilik E-Voting
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STAGE 3 / 4: RESULT OR LOCKED SCREEN
  // =========================================================================
  if (stage === 'result' || stage === 'locked') {
    const isLocked = stage === 'locked' || completedSummary?.status === 'Curang';
    return (
      <div className="max-w-xl mx-auto py-4">
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2.5">
            <div
              className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto border ${
                isLocked
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
              }`}
            >
              {isLocked ? <ShieldAlert className="w-7 h-7" /> : <CheckCircle2 className="w-7 h-7" />}
            </div>
            <h2 className="text-xl font-extrabold text-slate-900">
              {isLocked ? 'Akses Ujian Dikunci Pengawas' : 'Ujian Telah Diselesaikan'}
            </h2>
            <p className="text-sm text-slate-600">
              {isLocked
                ? 'Sistem mendeteksi batas pelanggaran fokus layar terlampaui. Hubungi Tutor / Admin Dashboard untuk membuka kunci.'
                : 'Jawaban Anda telah berhasil disimpan dan tercatat di server SISTA.'}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Nama Peserta</span>
              <span className="font-bold text-slate-900 text-right">{studentMeta?.userNama}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Kelas / Jenjang</span>
              <span className="font-semibold text-slate-800 text-right">
                Kelas {studentMeta?.kelas} · {getJenjangFromKelas(studentMeta?.kelas || '4')}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Mata Ujian</span>
              <span className="font-semibold text-slate-800 text-right">{exam?.subject}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Catatan Fokus Layar</span>
              <span
                className={`font-semibold ${
                  (completedSummary?.violationCount ?? 0) > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {completedSummary?.violationCount ?? 0} pelanggaran
              </span>
            </div>
          </div>

          {!isLocked && showExamResult && completedSummary && (
            <div className="bg-teal-50/70 border border-teal-200 rounded-xl p-5 text-center space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800 uppercase tracking-wide">
                <Award className="w-4 h-4" />
                <span>Skor Sementara / Akhir</span>
              </div>
              <div className="text-4xl font-extrabold text-teal-900 tabular-nums">
                {completedSummary.totalScore.toFixed(1)}
              </div>
              {completedSummary.hasEssay && (
                <div className="text-xs text-teal-800">
                  Nilai otomatis: {completedSummary.autoScore.toFixed(1)} · Soal Esai menunggu koreksi Tutor.
                </div>
              )}
            </div>
          )}

          {!isLocked && !showExamResult && (
            <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 text-center text-xs text-slate-600">
              Hasil nilai ujian akan diumumkan secara resmi oleh Tutor / Pengurus Rombel Tambora.
            </div>
          )}

          <button
            type="button"
            onClick={handleExitToLogin}
            className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Selesai &amp; Keluar Sesi</span>
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STAGE 2: EXAM RUNNER
  // =========================================================================
  return (
    <div className="space-y-4">
      {/* Top Exam Bar */}
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="text-xs font-bold text-teal-700 truncate">
            {studentMeta?.userNama} · Kelas {studentMeta?.kelas} ·{' '}
            {getJenjangFromKelas(studentMeta?.kelas || '4')}
          </div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
            {exam?.subject}
          </h2>
          <div className="text-xs text-slate-500">
            Terjawab {answeredCount} dari {questions.length} soal
            {lastSyncedAt ? ` · Tersimpan otomatis ${lastSyncedAt}` : ''}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-sm font-extrabold tabular-nums ${
              remainingSeconds <= 300
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-slate-50 border-slate-200 text-slate-900'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>{formatClockSeconds(remainingSeconds)}</span>
          </div>

          {violationCount > 0 && (
            <div className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-800">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                Fokus: {violationCount}/{exam?.maxViolations ?? 3}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'Keluar Layar Penuh' : 'Layar Penuh'}
            className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleManualSync}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <Save className={`w-3.5 h-3.5 ${syncing ? 'animate-pulse text-teal-600' : ''}`} />
            <span className="hidden sm:inline">{syncing ? 'Menyimpan...' : 'Simpan'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSubmitModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Kumpulkan</span>
          </button>
        </div>
      </div>

      {runnerError && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs text-red-900">
          {runnerError}
        </div>
      )}

      {/* Runner Body + Navigator */}
      {questions.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center space-y-3">
          <div className="text-sm font-bold text-slate-900">
            Belum ada soal pada sesi ujian ini.
          </div>
          <button
            type="button"
            onClick={handleExitToLogin}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
          >
            Kembali
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_270px] gap-4 items-start">
          {/* Question Card */}
          {currentQuestion && (
            <div className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-bold tabular-nums">
                    Soal {currentIndex + 1} / {questions.length}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold">
                    {TYPE_LABELS[currentQuestion.type]}
                  </span>
                </div>
                <span className="text-xs font-medium text-slate-500">
                  Bobot {currentQuestion.point || 1} poin
                </span>
              </div>

              {currentQuestion.imageUrl && (
                <div className="space-y-1.5">
                  <img
                    src={currentQuestion.imageUrl}
                    alt={`Gambar soal ${currentIndex + 1}`}
                    onClick={() => setLightboxImage(currentQuestion.imageUrl)}
                    className="max-h-64 rounded-xl border border-slate-200 object-contain cursor-zoom-in bg-slate-50"
                  />
                  <div className="text-[11px] text-slate-400">Ketuk gambar untuk memperbesar</div>
                </div>
              )}

              <div className="text-sm sm:text-base text-slate-900 leading-relaxed whitespace-pre-line font-medium">
                {cleanRichText(currentQuestion.content)}
              </div>

              {/* Input Type 1: PG */}
              {currentQuestion.type === 'PG' && (
                <div className="space-y-2.5">
                  {(Array.isArray(currentQuestion.options) ? currentQuestion.options : []).map(
                    (opt, idx) => {
                      const optStr = cleanRichText(String(opt));
                      const rawOpt = String(opt);
                      const selected = String(answers[currentQuestion.id] ?? '') === rawOpt;
                      const letter = String.fromCharCode(65 + idx);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() =>
                            setAnswers((prev) => ({ ...prev, [currentQuestion.id]: rawOpt }))
                          }
                          className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 cursor-pointer ${
                            selected
                              ? 'border-teal-600 bg-teal-50/70 ring-2 ring-teal-500/20'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className={`w-7 h-7 rounded-lg text-xs font-extrabold flex items-center justify-center shrink-0 ${
                              selected
                                ? 'bg-teal-700 text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {letter}
                          </span>
                          <span className="text-sm text-slate-800 pt-0.5">{optStr}</span>
                        </button>
                      );
                    }
                  )}
                </div>
              )}

              {/* Input Type 2: PG_KOMPLEKS */}
              {currentQuestion.type === 'PG_KOMPLEKS' && (
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-slate-500">
                    Pilih lebih dari satu jawaban yang benar:
                  </div>
                  {(Array.isArray(currentQuestion.options) ? currentQuestion.options : []).map(
                    (opt, idx) => {
                      const rawOpt = String(opt);
                      const currentArr = Array.isArray(answers[currentQuestion.id])
                        ? (answers[currentQuestion.id] as string[])
                        : [];
                      const checked = currentArr.includes(rawOpt);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            const next = checked
                              ? currentArr.filter((x) => x !== rawOpt)
                              : [...currentArr, rawOpt];
                            setAnswers((prev) => ({ ...prev, [currentQuestion.id]: next }));
                          }}
                          className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 cursor-pointer ${
                            checked
                              ? 'border-teal-600 bg-teal-50/70 ring-2 ring-teal-500/20'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 mt-0.5 rounded border flex items-center justify-center shrink-0 text-xs font-bold ${
                              checked
                                ? 'bg-teal-700 border-teal-700 text-white'
                                : 'border-slate-300 bg-white text-transparent'
                            }`}
                          >
                            ✓
                          </span>
                          <span className="text-sm text-slate-800">{cleanRichText(rawOpt)}</span>
                        </button>
                      );
                    }
                  )}
                </div>
              )}

              {/* Input Type 3: BS */}
              {currentQuestion.type === 'BS' && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs font-bold text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="text-left px-3.5 py-2.5">Pernyataan</th>
                        <th className="text-center px-3 py-2.5 w-40">Pilihan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(Array.isArray(currentQuestion.options) ? currentQuestion.options : []).map(
                        (stmt, idx) => {
                          const currentObj =
                            answers[currentQuestion.id] &&
                            typeof answers[currentQuestion.id] === 'object' &&
                            !Array.isArray(answers[currentQuestion.id])
                              ? (answers[currentQuestion.id] as Record<string, string>)
                              : {};
                          const chosen = currentObj[String(idx)] || '';
                          return (
                            <tr key={idx}>
                              <td className="px-3.5 py-3 text-slate-800">
                                {cleanRichText(String(stmt))}
                              </td>
                              <td className="px-3 py-3">
                                <div className="flex items-center justify-center gap-1.5">
                                  {(['Benar', 'Salah'] as const).map((choice) => (
                                    <button
                                      key={choice}
                                      type="button"
                                      onClick={() =>
                                        setAnswers((prev) => ({
                                          ...prev,
                                          [currentQuestion.id]: {
                                            ...currentObj,
                                            [String(idx)]: choice,
                                          },
                                        }))
                                      }
                                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                                        chosen === choice
                                          ? choice === 'Benar'
                                            ? 'bg-emerald-600 border-emerald-600 text-white'
                                            : 'bg-red-600 border-red-600 text-white'
                                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                      }`}
                                    >
                                      {choice}
                                    </button>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          );
                        }
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Input Type 4: JODOH */}
              {currentQuestion.type === 'JODOH' && (
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-slate-500">
                    Pasangkan setiap pernyataan sebelah kiri dengan jawaban yang sesuai:
                  </div>
                  {(currentQuestion.leftItems ?? []).map((leftText, idx) => {
                    const currentObj =
                      answers[currentQuestion.id] &&
                      typeof answers[currentQuestion.id] === 'object' &&
                      !Array.isArray(answers[currentQuestion.id])
                        ? (answers[currentQuestion.id] as Record<string, string>)
                        : {};
                    return (
                      <div
                        key={idx}
                        className="grid grid-cols-1 sm:grid-cols-[1fr_220px] gap-2.5 items-center p-3 rounded-xl border border-slate-200 bg-slate-50/70"
                      >
                        <div className="text-sm font-medium text-slate-800">{leftText}</div>
                        <select
                          value={currentObj[leftText] ?? ''}
                          onChange={(e) =>
                            setAnswers((prev) => ({
                              ...prev,
                              [currentQuestion.id]: {
                                ...currentObj,
                                [leftText]: e.target.value,
                              },
                            }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                        >
                          <option value="">-- Pilih Pasangan --</option>
                          {(currentQuestion.rightItems ?? []).map((rightText, rIdx) => (
                            <option key={rIdx} value={rightText}>
                              {rightText}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Input Type 5: Esai */}
              {currentQuestion.type === 'Esai' && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-600">
                    Ketik jawaban uraian Anda secara jelas:
                  </label>
                  <textarea
                    rows={5}
                    value={String(answers[currentQuestion.id] ?? '')}
                    onChange={(e) =>
                      setAnswers((prev) => ({
                        ...prev,
                        [currentQuestion.id]: e.target.value,
                      }))
                    }
                    placeholder="Tulis jawaban Anda di sini..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                  />
                </div>
              )}

              {/* Footer Prev / Next */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs sm:text-sm font-bold text-slate-700 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Sebelumnya</span>
                </button>

                {currentIndex < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentIndex((prev) => Math.min(questions.length - 1, prev + 1))
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold cursor-pointer"
                  >
                    <span>Berikutnya</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowSubmitModal(true)}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-bold cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>Selesai &amp; Kumpulkan</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Question Navigator Sidebar */}
          <aside className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-4 space-y-3 lg:sticky lg:top-6">
            <div className="flex items-center justify-between text-xs font-bold text-slate-700">
              <span>Navigasi Nomor Soal</span>
              <span className="tabular-nums text-teal-700">
                {answeredCount}/{questions.length}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {questions.map((q, idx) => {
                const answered = isQuestionAnswered(q, answers[q.id]);
                const active = idx === currentIndex;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    className={`h-9 rounded-lg text-xs font-bold border transition-all cursor-pointer tabular-nums ${
                      active
                        ? 'bg-slate-900 border-slate-900 text-white ring-2 ring-slate-900/20'
                        : answered
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded bg-emerald-400 inline-block" /> Terjawab
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded bg-slate-200 inline-block" /> Belum
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded bg-slate-900 inline-block" /> Aktif
              </span>
            </div>
          </aside>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-extrabold text-slate-900">Kumpulkan Jawaban Ujian?</h3>
            <p className="text-sm text-slate-600">
              Anda telah menjawab <strong className="text-slate-900">{answeredCount}</strong> dari{' '}
              <strong className="text-slate-900">{questions.length}</strong> soal.
              {unansweredRequiredCount > 0 && (
                <span className="block mt-1.5 text-amber-700 font-semibold">
                  Perhatian: masih ada {unansweredRequiredCount} soal yang belum diisi.
                </span>
              )}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Periksa Lagi
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handlePerformSubmit(true)}
                className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {submitting ? 'Mengirim...' : 'Ya, Kumpulkan Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Violation Warning Modal */}
      {violationModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-amber-300 max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center gap-2.5 text-amber-800">
              <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0" />
              <h3 className="text-base font-extrabold">Peringatan Fokus Ujian</h3>
            </div>
            <p className="text-sm text-slate-700">{violationModal.details}</p>
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs text-amber-900 font-semibold">
              Pelanggaran tercatat: {violationModal.count} dari maksimal {violationModal.max}. Jika
              mencapai batas, ujian akan dikunci otomatis.
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setViolationModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                Saya Mengerti, Lanjutkan Ujian
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/80 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white text-slate-900 cursor-pointer"
            aria-label="Tutup pratinjau gambar"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Perbesaran gambar soal"
            className="max-w-full max-h-[85vh] rounded-xl object-contain bg-white"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
