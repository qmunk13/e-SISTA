import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Info,
  Minus,
  Plus,
  Send,
} from 'lucide-react';
import {
  PREDIKAT_SCALE,
  calculateAssessmentSummary,
  getNearestPredikat,
} from '../shared/rubric.ts';
import type { AssessmentQuestion, StudentRecord, VotingAgenda } from '../shared/types.ts';
import { StudentAvatar } from './StudentAvatar.tsx';

interface NonAcademicFormProps {
  agenda: VotingAgenda;
  student: StudentRecord;
  penilaiNama: string;
  onBack: () => void;
  onSubmit: (payload: {
    scores: Record<string, number>;
    catatanPembinaan: string;
  }) => Promise<void>;
}

const QUICK_SCORES = [50, 60, 70, 75, 80, 85, 90, 100] as const;

function predikatBadgeClass(score: number): string {
  const level = getNearestPredikat(score);
  switch (level.tone) {
    case 'critical':
      return 'text-red-800 bg-red-50 border-red-200';
    case 'warning':
      return 'text-amber-800 bg-amber-50 border-amber-200';
    case 'neutral':
      return 'text-slate-700 bg-slate-100 border-slate-300';
    case 'positive':
      return 'text-teal-800 bg-teal-50 border-teal-200';
    case 'excellent':
      return 'text-emerald-800 bg-emerald-50 border-emerald-200';
  }
}

export function NonAcademicForm({
  agenda,
  student,
  penilaiNama,
  onBack,
  onSubmit,
}: NonAcademicFormProps) {
  const activeQuestions = useMemo(
    () => agenda.questions.filter((q) => q.aktif).sort((a, b) => a.nomor - b.nomor),
    [agenda.questions]
  );

  const groupedByAspect = useMemo(() => {
    const map = new Map<string, AssessmentQuestion[]>();
    for (const q of activeQuestions) {
      const list = map.get(q.aspek) ?? [];
      list.push(q);
      map.set(q.aspek, list);
    }
    return Array.from(map.entries());
  }, [activeQuestions]);

  const [stepIndex, setStepIndex] = useState(0);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [catatanPembinaan, setCatatanPembinaan] = useState('');
  const [showScaleGuide, setShowScaleGuide] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const summary = useMemo(
    () => calculateAssessmentSummary(scores, activeQuestions),
    [scores, activeQuestions]
  );

  const totalSteps = groupedByAspect.length + 1;
  const isFinalStep = stepIndex === groupedByAspect.length;
  const currentGroup = !isFinalStep ? groupedByAspect[stepIndex] : null;

  const setQuestionScore = (nomor: number, value: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(value / 5) * 5));
    setScores((prev) => ({ ...prev, [String(nomor)]: clamped }));
    setErrorMsg('');
  };

  const nudgeQuestionScore = (nomor: number, delta: number) => {
    const current = scores[String(nomor)];
    const base = typeof current === 'number' ? current : 75;
    setQuestionScore(nomor, base + delta);
  };

  const fillAspectBaseline = (questions: AssessmentQuestion[], value: number) => {
    setScores((prev) => {
      const next = { ...prev };
      for (const q of questions) {
        next[String(q.nomor)] = value;
      }
      return next;
    });
    setErrorMsg('');
  };

  const handleSubmitForm = async () => {
    if (summary.answeredCount === 0) {
      setErrorMsg('Silakan isi minimal 1 nilai pertanyaan sebelum mengirim.');
      return;
    }
    setErrorMsg('');
    setSubmitting(true);
    try {
      await onSubmit({ scores, catatanPembinaan });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim penilaian.');
    } finally {
      setSubmitting(false);
    }
  };

  const goStep = (nextIdx: number) => {
    setStepIndex(nextIdx);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="space-y-4">
      {/* Pinned Sticky Student Banner so assessor NEVER forgets who is being assessed */}
      <div className="sticky top-2 z-30 bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl shadow-[0_4px_16px_rgba(15,23,42,0.08)] px-3.5 py-2.5 sm:px-5 sm:py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              title="Ganti Siswa"
              aria-label="Kembali ke daftar siswa"
              className="p-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <StudentAvatar
              name={student.nama}
              photoUrl={student.pasFoto}
              sizeClass="w-10 h-10 sm:w-11 sm:h-11"
              roundedClass="rounded-full"
            />

            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                {student.nama}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                Kelas {student.kelas} · {student.jenjang} · Penilai: {penilaiNama}
              </div>
            </div>
          </div>

          <div className="text-right shrink-0 pl-2">
            <div className="text-xs sm:text-sm font-mono font-extrabold tabular-nums text-teal-800">
              {summary.answeredCount > 0 ? summary.average : '-'}
            </div>
            <div className="text-[10px] sm:text-[11px] font-medium text-slate-500 font-mono tabular-nums">
              {summary.answeredCount}/{summary.totalQuestions} terisi
            </div>
          </div>
        </div>
      </div>

      {/* Zero-horizontal-scroll Aspect Grid */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-2.5 sm:p-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {groupedByAspect.map(([aspek, qs], idx) => {
            const doneCount = qs.filter((q) => typeof scores[String(q.nomor)] === 'number').length;
            const isComplete = doneCount === qs.length;
            const isCurrent = stepIndex === idx;
            return (
              <button
                key={aspek}
                type="button"
                onClick={() => goStep(idx)}
                className={`flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl text-left text-xs font-semibold transition-all cursor-pointer min-w-0 ${
                  isCurrent
                    ? 'bg-slate-900 text-white'
                    : isComplete
                    ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                    : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="truncate">
                  {idx + 1}. {aspek}
                </span>
                <span
                  className={`font-mono text-[10px] tabular-nums shrink-0 ${
                    isCurrent ? 'text-slate-300' : 'text-slate-400'
                  }`}
                >
                  {isComplete && !isCurrent ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700 inline" />
                  ) : (
                    `${doneCount}/${qs.length}`
                  )}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => goStep(groupedByAspect.length)}
            className={`flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl text-left text-xs font-semibold transition-all cursor-pointer min-w-0 ${
              isFinalStep
                ? 'bg-teal-700 text-white'
                : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span className="truncate">{totalSteps}. Kirim &amp; Catatan</span>
          </button>
        </div>
      </div>

      {/* Active Step Content */}
      {!isFinalStep && currentGroup ? (
        <section className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-4 sm:p-6 space-y-5">
          {/* Aspect Header + Quick Baseline Setter */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <div className="text-xs font-semibold text-teal-700">
                Aspek {stepIndex + 1} dari {groupedByAspect.length} · {currentGroup[1].length} Pertanyaan
              </div>
              <h4 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight mt-0.5">
                {currentGroup[0]}
              </h4>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500">
                Set nilai awal seluruh aspek ini:
              </div>
              <div className="grid grid-cols-6 gap-1">
                {[60, 70, 75, 80, 85, 90].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => fillAspectBaseline(currentGroup[1], val)}
                    className="py-1.5 px-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono font-bold text-slate-700 hover:bg-teal-50 hover:border-teal-300 hover:text-teal-800 transition-colors cursor-pointer"
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 4-5 Clean Question Cards */}
          <div className="space-y-4">
            {currentGroup[1].map((q) => {
              const selectedScore = scores[String(q.nomor)];
              const hasValue = typeof selectedScore === 'number';
              const displayValue = hasValue ? selectedScore : 75;
              const predikat = hasValue ? getNearestPredikat(selectedScore) : null;

              return (
                <div
                  key={q.id}
                  className={`p-3.5 sm:p-5 rounded-2xl border transition-colors space-y-3.5 ${
                    hasValue
                      ? 'bg-white border-slate-200'
                      : 'bg-slate-50/70 border-slate-200/80'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="text-sm sm:text-base font-semibold text-slate-900 leading-snug">
                      <span className="font-mono text-teal-700 mr-1.5">
                        {String(q.nomor).padStart(2, '0')}.
                      </span>
                      {q.pertanyaan}
                    </div>

                    <div>
                      {hasValue && predikat ? (
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${predikatBadgeClass(
                            selectedScore
                          )}`}
                        >
                          <span className="font-mono tabular-nums">{selectedScore}</span>
                          <span>·</span>
                          <span>{predikat.label}</span>
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-slate-400">
                          Belum dinilai — geser atau pilih angka di bawah
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Slider + -5 / +5 Steppers */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => nudgeQuestionScore(q.nomor, -5)}
                      aria-label="Kurangi 5"
                      className="w-10 h-10 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>

                    <div className="flex-1 min-w-0 space-y-1">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={displayValue}
                        onChange={(e) => setQuestionScore(q.nomor, Number(e.target.value))}
                        aria-label={`Nilai pertanyaan ${q.nomor}`}
                        className="w-full accent-teal-700 h-2 bg-slate-200 rounded-lg cursor-pointer"
                      />
                      <div className="flex justify-between text-[10px] font-mono text-slate-400 px-0.5">
                        <span>0</span>
                        <span>25</span>
                        <span>50</span>
                        <span>75</span>
                        <span>100</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => nudgeQuestionScore(q.nomor, 5)}
                      aria-label="Tambah 5"
                      className="w-10 h-10 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Neat 4x2 Quick-Tap Grid + Exact Scale Select */}
                  <div className="space-y-2">
                    <div className="grid grid-cols-4 gap-1.5">
                      {QUICK_SCORES.map((val) => {
                        const active = selectedScore === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setQuestionScore(q.nomor, val)}
                            className={`py-2 rounded-xl border text-xs font-mono font-bold transition-colors cursor-pointer ${
                              active
                                ? 'bg-teal-700 text-white border-teal-700'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            {val}
                          </button>
                        );
                      })}
                    </div>

                    <select
                      aria-label={`Pilih nilai pasti pertanyaan ${q.nomor}`}
                      value={hasValue ? String(selectedScore) : ''}
                      onChange={(e) => {
                        if (e.target.value !== '') {
                          setQuestionScore(q.nomor, Number(e.target.value));
                        }
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="">Atau pilih skala lengkap 0–100...</option>
                      {PREDIKAT_SCALE.map((p) => (
                        <option key={p.score} value={p.score}>
                          {p.score} — {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Clean Single-Line Navigation Footer */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
            <button
              type="button"
              disabled={stepIndex === 0}
              onClick={() => goStep(Math.max(0, stepIndex - 1))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Sebelumnya</span>
            </button>

            <button
              type="button"
              onClick={() => goStep(Math.min(groupedByAspect.length, stepIndex + 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>
                {stepIndex === groupedByAspect.length - 1
                  ? 'Catatan & Kirim'
                  : 'Aspek Berikutnya'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      ) : (
        <section className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-4 sm:p-6 space-y-5">
          <div className="pb-3 border-b border-slate-100">
            <div className="text-xs font-semibold text-teal-700">Langkah Terakhir</div>
            <h4 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight mt-0.5">
              Ringkasan &amp; Catatan Pembinaan — {student.nama}
            </h4>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {summary.aspectAverages.map((item, idx) => (
              <button
                key={item.aspek}
                type="button"
                onClick={() => goStep(idx)}
                className="text-left p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-teal-400 transition-colors cursor-pointer"
              >
                <div className="text-xs font-semibold text-slate-600">{item.aspek}</div>
                <div className="flex items-baseline justify-between mt-1.5">
                  <span className="text-lg font-extrabold font-mono tabular-nums text-slate-900">
                    {item.count > 0 ? item.average : '-'}
                  </span>
                  <span className="text-xs font-medium text-teal-700">
                    {item.count > 0 ? item.predikat.label : 'Belum diisi'}
                  </span>
                </div>
              </button>
            ))}

            <div className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200">
              <div className="text-xs font-semibold text-teal-800">Nilai Akhir Keseluruhan</div>
              <div className="flex items-baseline justify-between mt-1.5">
                <span className="text-lg font-extrabold font-mono tabular-nums text-teal-950">
                  {summary.answeredCount > 0 ? summary.average : '-'}
                </span>
                <span className="text-xs font-bold text-teal-900">
                  {summary.answeredCount > 0
                    ? `${summary.predikat.label} (${summary.predikat.score})`
                    : '-'}
                </span>
              </div>
            </div>
          </div>

          {summary.answeredCount < summary.totalQuestions && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900">
              Baru <strong>{summary.answeredCount} dari {summary.totalQuestions}</strong> pertanyaan yang diisi. Anda dapat mengetuk kartu aspek di atas untuk melengkapi, atau langsung mengirim rata-rata nilai yang terisi.
            </div>
          )}

          <div className="space-y-2">
            <label
              htmlFor="catatan-pembinaan"
              className="block text-sm font-bold text-slate-900"
            >
              Catatan Pembinaan untuk {student.nama}
            </label>
            <textarea
              id="catatan-pembinaan"
              rows={4}
              value={catatanPembinaan}
              onChange={(e) => setCatatanPembinaan(e.target.value)}
              placeholder="Tuliskan apresiasi, perkembangan sikap, atau saran pendampingan bagi warga belajar ini..."
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => goStep(groupedByAspect.length - 1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Sebelumnya</span>
            </button>

            <button
              type="button"
              disabled={submitting || summary.answeredCount === 0}
              onClick={handleSubmitForm}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-bold hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Mengirim...' : 'Kirim Penilaian'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Optional Collapsible Scale Legend */}
      <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowScaleGuide((v) => !v)}
          className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700">
            <Info className="w-4 h-4 text-teal-700 shrink-0" />
            <span>Daftar Lengkap 21 Predikat (0–100 Kelipatan 5)</span>
          </span>
          {showScaleGuide ? (
            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          )}
        </button>

        {showScaleGuide && (
          <div className="px-4 pb-4 pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {PREDIKAT_SCALE.map((item) => (
              <div
                key={item.score}
                className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs"
              >
                <span className="font-mono font-bold text-slate-900">{item.score}</span>
                <span className="text-slate-700">{item.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
