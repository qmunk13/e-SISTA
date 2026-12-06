import { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  ChevronDown,
  ChevronUp,
  Download,
  PieChart,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { removeAssessment, removeVote, resetAgendaVotesApi } from '../../lib/api.ts';
import { exportAssessmentsCsv, exportVotesCsv } from '../../lib/exportUtils.ts';
import { calculateAssessmentSummary, getNearestPredikat } from '../../shared/rubric.ts';
import {
  AGENDA_JENIS_LABELS,
  ALL_CLASS_NUMBERS,
  getJenjangFromKelas,
  type AssessmentRecord,
  type HistoricalSheetAssessment,
  type VoteRecord,
  type VotingAgenda,
} from '../../shared/types.ts';

interface RecapAndLiveCountProps {
  agendas: VotingAgenda[];
  votes: VoteRecord[];
  assessments: AssessmentRecord[];
  historicalAssessments: HistoricalSheetAssessment[];
  totalEligibleVoters?: number;
  onRefresh: () => Promise<void>;
}

const CHART_COLORS = [
  '#0f766e', // teal-700
  '#2563eb', // blue-600
  '#d97706', // amber-600
  '#7c3aed', // violet-600
  '#e11d48', // rose-600
  '#475569', // slate-600
] as const;

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Baru saja';
  if (mins < 60) return `${mins} menit lalu`;
  const hrs = Math.floor(diffMs / 3600000);
  if (hrs < 24) return `${hrs} jam lalu`;
  return `${Math.floor(diffMs / 86400000)} hari lalu`;
}

export function RecapAndLiveCount({
  agendas,
  votes,
  assessments,
  historicalAssessments,
  totalEligibleVoters = 0,
  onRefresh,
}: RecapAndLiveCountProps) {
  const [selectedAgendaId, setSelectedAgendaId] = useState<string>(agendas[0]?.id ?? '');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [showHistorical, setShowHistorical] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');

  const activeAgenda = useMemo(
    () => agendas.find((a) => a.id === selectedAgendaId) ?? agendas[0] ?? null,
    [agendas, selectedAgendaId]
  );

  const agendaVotes = useMemo(() => {
    if (!activeAgenda) return [];
    const term = searchTerm.trim().toLowerCase();
    return votes
      .filter((v) => v.agendaId === activeAgenda.id)
      .filter((v) => (classFilter === 'ALL' ? true : v.kelas === classFilter))
      .filter((v) =>
        term
          ? v.pemilihNama.toLowerCase().includes(term) ||
            v.optionLabel.toLowerCase().includes(term) ||
            v.alasan.toLowerCase().includes(term)
          : true
      );
  }, [votes, activeAgenda, classFilter, searchTerm]);

  const agendaAssessments = useMemo(() => {
    if (!activeAgenda) return [];
    const term = searchTerm.trim().toLowerCase();
    return assessments
      .filter((a) => a.agendaId === activeAgenda.id)
      .filter((a) => (classFilter === 'ALL' ? true : a.kelas === classFilter))
      .filter((a) =>
        term
          ? a.siswaNama.toLowerCase().includes(term) ||
            a.penilaiNama.toLowerCase().includes(term) ||
            a.catatanPembinaan.toLowerCase().includes(term)
          : true
      );
  }, [assessments, activeAgenda, classFilter, searchTerm]);

  // Live Count Tally for voting agendas
  const voteAnalytics = useMemo(() => {
    if (!activeAgenda || activeAgenda.jenis === 'non_akademik') {
      return {
        totalVotes: 0,
        optionCount: 0,
        participationPct: 0,
        tally: [] as Array<{ id: string; label: string; sublabel: string; count: number; pct: number }>,
        recentVotes: [] as VoteRecord[],
        conicBackground: '#e2e8f0',
      };
    }

    const allForAgenda = votes.filter((v) => v.agendaId === activeAgenda.id);
    const totalVotes = allForAgenda.length;

    let tally: Array<{ id: string; label: string; sublabel: string; count: number; pct: number }>;
    if (activeAgenda.jenis === 'voting_kebijakan') {
      const stances = ['Setuju', 'Tidak Setuju', 'Netral'] as const;
      tally = stances.map((label) => {
        const count = allForAgenda.filter((v) => v.sikap === label || v.optionLabel === label).length;
        const pct = totalVotes > 0 ? Number(((count / totalVotes) * 100).toFixed(1)) : 0;
        return { id: label, label, sublabel: '', count, pct };
      });
    } else {
      tally = activeAgenda.options
        .map((o) => {
          const count = allForAgenda.filter((v) => v.optionId === o.id || v.optionLabel === o.judul).length;
          const pct = totalVotes > 0 ? Number(((count / totalVotes) * 100).toFixed(1)) : 0;
          return { id: o.id, label: o.judul, sublabel: o.subjudul, count, pct };
        })
        .sort((a, b) => b.count - a.count);
    }

    let conicBackground = '#e2e8f0';
    if (totalVotes > 0 && tally.length > 0) {
      let acc = 0;
      const stops = tally.map((item, idx) => {
        const start = acc;
        acc += item.pct;
        const end = idx === tally.length - 1 ? 100 : acc;
        return `${CHART_COLORS[idx % CHART_COLORS.length]} ${start}% ${end}%`;
      });
      conicBackground = `conic-gradient(${stops.join(', ')})`;
    }

    const participationPct =
      totalEligibleVoters > 0
        ? Math.min(100, Math.round((totalVotes / totalEligibleVoters) * 100))
        : 0;

    return {
      totalVotes,
      optionCount: tally.length,
      participationPct,
      tally,
      recentVotes: allForAgenda.slice(0, 8),
      conicBackground,
    };
  }, [activeAgenda, votes, totalEligibleVoters]);

  const handleConfirmResetVotes = async () => {
    if (!activeAgenda) return;
    if (resetConfirmText.trim().toUpperCase() !== 'RESET') {
      setResetError('Ketik kata RESET dengan benar untuk mengonfirmasi.');
      return;
    }
    setResetting(true);
    setResetError('');
    try {
      await resetAgendaVotesApi(activeAgenda.id);
      await onRefresh();
      setShowResetModal(false);
      setResetConfirmText('');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Gagal mereset suara.');
    } finally {
      setResetting(false);
    }
  };

  // Aggregate statistics for Non-Academic Assessment
  const nonAcademicStats = useMemo(() => {
    if (!activeAgenda || activeAgenda.jenis !== 'non_akademik') return null;
    const allForAgenda = assessments.filter((a) => a.agendaId === activeAgenda.id);
    const uniqueStudents = new Set(allForAgenda.map((a) => a.siswaId)).size;
    const avgAll =
      allForAgenda.length > 0
        ? Number(
            (
              allForAgenda.reduce((acc, item) => acc + item.nilaiRataRata, 0) /
              allForAgenda.length
            ).toFixed(2)
          )
        : 0;
    const predikatAll = getNearestPredikat(avgAll);

    // Aspect averages across all assessments
    const questions = activeAgenda.questions;
    const aspectTotals = new Map<string, number[]>();
    for (const rec of allForAgenda) {
      const s = calculateAssessmentSummary(rec.scores, questions);
      for (const asp of s.aspectAverages) {
        if (asp.count > 0) {
          const list = aspectTotals.get(asp.aspek) ?? [];
          list.push(asp.average);
          aspectTotals.set(asp.aspek, list);
        }
      }
    }

    const aspectSummary = Array.from(aspectTotals.entries()).map(([aspek, list]) => {
      const avg = Number((list.reduce((a, b) => a + b, 0) / list.length).toFixed(2));
      return { aspek, average: avg, predikat: getNearestPredikat(avg) };
    });

    return {
      totalAssessments: allForAgenda.length,
      uniqueStudents,
      avgAll,
      predikatAll,
      aspectSummary,
    };
  }, [activeAgenda, assessments]);

  if (!activeAgenda) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Belum ada agenda tersedia.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Agenda Selector & Export Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 flex-1">
          <label htmlFor="recap-agenda-select" className="block text-xs font-medium text-slate-500">
            Pilih Agenda untuk Rekap &amp; Live Count
          </label>
          <select
            id="recap-agenda-select"
            value={activeAgenda.id}
            onChange={(e) => setSelectedAgendaId(e.target.value)}
            className="w-full max-w-2xl rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
          >
            {agendas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.judul} ({AGENDA_JENIS_LABELS[a.jenis]})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
          {activeAgenda.jenis !== 'non_akademik' && voteAnalytics.totalVotes > 0 && (
            <button
              type="button"
              onClick={() => {
                setResetConfirmText('');
                setResetError('');
                setShowResetModal(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 text-xs sm:text-sm font-semibold text-red-800 hover:bg-red-100 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset Suara</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              activeAgenda.jenis === 'non_akademik'
                ? exportAssessmentsCsv(activeAgenda, agendaAssessments)
                : exportVotesCsv(activeAgenda, agendaVotes)
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Ekspor CSV</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak / PDF</span>
          </button>
        </div>
      </div>

      {/* Live Count / Summary KPI */}
      {activeAgenda.jenis === 'non_akademik' && nonAcademicStats ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-slate-500">Total Penilaian Masuk</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {nonAcademicStats.totalAssessments}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-slate-500">Siswa Dinilai</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {nonAcademicStats.uniqueStudents}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-slate-500">Rata-Rata Keseluruhan</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-teal-700 mt-1">
                {nonAcademicStats.totalAssessments > 0 ? nonAcademicStats.avgAll : '-'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-slate-500">Predikat Rata-Rata</div>
              <div className="text-lg font-bold text-slate-900 mt-1">
                {nonAcademicStats.totalAssessments > 0
                  ? `${nonAcademicStats.predikatAll.label} (${nonAcademicStats.predikatAll.score})`
                  : 'Belum ada data'}
              </div>
            </div>
          </div>

          {nonAcademicStats.aspectSummary.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900">
                Rata-Rata per Aspek Penilaian (Skala 0–100)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {nonAcademicStats.aspectSummary.map((asp) => (
                  <div
                    key={asp.aspek}
                    className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                  >
                    <div className="text-xs font-semibold text-slate-700">{asp.aspek}</div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
                        {asp.average}
                      </span>
                      <span className="text-xs font-medium text-teal-700">{asp.predikat.label}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* 4 E-Voting Analytics KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Kandidat / Pilihan</span>
                <Users className="w-4 h-4 text-teal-700" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {voteAnalytics.optionCount}
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full bg-teal-700 w-full" />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Total Suara Masuk</span>
                <Vote className="w-4 h-4 text-blue-600" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {voteAnalytics.totalVotes}
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all"
                  style={{ width: `${Math.max(voteAnalytics.totalVotes > 0 ? 15 : 0, voteAnalytics.participationPct)}%` }}
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Partisipasi vs Siswa</span>
                <PieChart className="w-4 h-4 text-violet-600" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {voteAnalytics.participationPct}%
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-violet-600 transition-all"
                  style={{ width: `${voteAnalytics.participationPct}%` }}
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Pemimpin Sementara</span>
                <Award className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-base font-bold text-slate-900 truncate">
                {voteAnalytics.tally[0] && voteAnalytics.totalVotes > 0
                  ? voteAnalytics.tally[0].label
                  : 'Belum Ada'}
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all"
                  style={{ width: `${voteAnalytics.tally[0]?.pct ?? 0}%` }}
                />
              </div>
            </div>
          </div>

          {/* Ranking Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Peringkat &amp; Live Count Perolehan Suara
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                Total Suara: {voteAnalytics.totalVotes}
              </span>
            </div>

            {voteAnalytics.tally.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Belum ada opsi atau suara masuk.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-3 px-4 font-semibold">Peringkat</th>
                      <th className="py-3 px-4 font-semibold">Kandidat / Pilihan</th>
                      <th className="py-3 px-4 font-semibold text-right">Suara</th>
                      <th className="py-3 px-4 font-semibold text-right">Persentase</th>
                      <th className="py-3 px-4 font-semibold w-48">Progress</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {voteAnalytics.tally.map((item, idx) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center justify-center w-8 h-8 rounded-lg font-mono text-xs font-bold ${
                              idx === 0 && item.count > 0
                                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                : idx === 1 && item.count > 0
                                ? 'bg-slate-200 text-slate-800'
                                : idx === 2 && item.count > 0
                                ? 'bg-orange-100 text-orange-900'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            #{idx + 1}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{item.label}</span>
                            {idx === 0 && item.count > 0 && (
                              <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                                Teratas
                              </span>
                            )}
                          </div>
                          {item.sublabel && (
                            <div className="text-xs text-slate-500 mt-0.5">{item.sublabel}</div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-slate-900">
                          {item.count}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-teal-800">
                          {item.pct}%
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="w-full h-2.5 rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className="h-full transition-all duration-500"
                              style={{
                                width: `${Math.min(100, item.pct)}%`,
                                backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Bar Chart + Donut Chart + Live Activity */}
          {voteAnalytics.tally.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Grafik Batang */}
              <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
                <h3 className="text-sm font-bold text-slate-900">Grafik Batang Suara</h3>
                <div className="space-y-3">
                  {voteAnalytics.tally.map((item, idx) => (
                    <div key={item.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 truncate pr-2">
                          {item.label}
                        </span>
                        <span className="font-mono font-bold text-slate-700 shrink-0">
                          {item.count} ({item.pct}%)
                        </span>
                      </div>
                      <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.min(100, item.pct)}%`,
                            backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Grafik Lingkaran (Conic Donut) */}
              <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
                <h3 className="text-sm font-bold text-slate-900">Grafik Lingkaran Persentase</h3>
                <div className="flex flex-col items-center gap-4">
                  <div className="relative w-40 h-40 shrink-0">
                    <div
                      className="w-full h-full rounded-full"
                      style={{ background: voteAnalytics.conicBackground }}
                    />
                    <div className="absolute inset-4 rounded-full bg-white flex flex-col items-center justify-center shadow-inner">
                      <span className="text-xl font-extrabold font-mono text-slate-900">
                        {voteAnalytics.totalVotes}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">Suara</span>
                    </div>
                  </div>
                  <div className="w-full space-y-1.5">
                    {voteAnalytics.tally.map((item, idx) => (
                      <div key={item.id} className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                          />
                          <span className="text-slate-700 truncate">{item.label}</span>
                        </div>
                        <span className="font-mono font-bold text-slate-900 shrink-0">
                          {item.pct}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              {/* Aktivitas Terkini */}
              <section className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-teal-700" />
                  <span>Aktivitas Terkini</span>
                </h3>
                {voteAnalytics.recentVotes.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    Belum ada aktivitas suara masuk.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {voteAnalytics.recentVotes.map((v) => (
                      <div
                        key={v.id}
                        className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
                      >
                        <div className="font-semibold text-slate-900 truncate">
                          {v.pemilihNama}
                        </div>
                        <div className="text-slate-600 truncate mt-0.5">
                          Memilih {v.sikap || v.optionLabel}
                          {v.kelas ? ` · Kls ${v.kelas}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {formatRelativeTime(v.createdAt)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {/* Filter Bar + Detailed Table */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setClassFilter('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                classFilter === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Semua Kelas
            </button>
            {ALL_CLASS_NUMBERS.map((cls) => (
              <button
                key={cls}
                type="button"
                onClick={() => setClassFilter(cls)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold cursor-pointer ${
                  classFilter === cls
                    ? 'bg-teal-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {cls}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-64 no-print">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari nama atau catatan..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm text-slate-900"
            />
          </div>
        </div>

        {activeAgenda.jenis === 'non_akademik' ? (
          agendaAssessments.length === 0 ? (
            <div className="p-8 text-center rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-600">
              Belum ada data penilaian non-akademik yang masuk untuk filter ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2.5 pr-4 font-semibold">Siswa</th>
                    <th className="py-2.5 pr-4 font-semibold">Kelas</th>
                    <th className="py-2.5 pr-4 font-semibold">Penilai</th>
                    <th className="py-2.5 pr-4 font-semibold text-right">Rata-Rata</th>
                    <th className="py-2.5 pr-4 font-semibold">Predikat</th>
                    <th className="py-2.5 pr-4 font-semibold">Catatan Pembinaan</th>
                    <th className="py-2.5 font-semibold text-right no-print">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {agendaAssessments.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-slate-900">{rec.siswaNama}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {new Date(rec.createdAt).toLocaleString('id-ID')}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-700 whitespace-nowrap">
                        <span className="font-mono font-bold">{rec.kelas}</span> ·{' '}
                        {getJenjangFromKelas(rec.kelas)}
                      </td>
                      <td className="py-3 pr-4 text-xs sm:text-sm text-slate-700">
                        {rec.penilaiNama}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono font-bold tabular-nums text-slate-900">
                        {rec.nilaiRataRata}
                      </td>
                      <td className="py-3 pr-4 text-xs font-semibold text-teal-800 whitespace-nowrap">
                        {rec.predikatLabel} ({rec.nilaiPredikatAngka})
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-700 max-w-xs">
                        {rec.catatanPembinaan || <span className="text-slate-400">-</span>}
                      </td>
                      <td className="py-3 text-right no-print">
                        <button
                          type="button"
                          onClick={async () => {
                            await removeAssessment(rec.id);
                            await onRefresh();
                          }}
                          title="Hapus penilaian ini"
                          className="p-1.5 rounded-lg text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : agendaVotes.length === 0 ? (
          <div className="p-8 text-center rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-600">
            Belum ada suara masuk untuk filter ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-4 font-semibold">Pemilih</th>
                  <th className="py-2.5 pr-4 font-semibold">Kelas</th>
                  <th className="py-2.5 pr-4 font-semibold">Pilihan / Sikap</th>
                  <th className="py-2.5 pr-4 font-semibold">Alasan / Catatan</th>
                  <th className="py-2.5 pr-4 font-semibold">Waktu</th>
                  <th className="py-2.5 font-semibold text-right no-print">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agendaVotes.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-4 font-semibold text-slate-900">{v.pemilihNama}</td>
                    <td className="py-3 pr-4 text-xs text-slate-700 whitespace-nowrap">
                      {v.kelas ? `${v.kelas} · ${getJenjangFromKelas(v.kelas)}` : '-'}
                    </td>
                    <td className="py-3 pr-4 font-semibold text-teal-800">
                      {v.sikap || v.optionLabel}
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-600">{v.alasan || '-'}</td>
                    <td className="py-3 pr-4 text-xs font-mono text-slate-500 whitespace-nowrap">
                      {new Date(v.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="py-3 text-right no-print">
                      <button
                        type="button"
                        onClick={async () => {
                          await removeVote(v.id);
                          await onRefresh();
                        }}
                        title="Hapus suara ini"
                        className="p-1.5 rounded-lg text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Historical Spreadsheet Tab (Penilaian_Non_Dapodik) */}
      {historicalAssessments.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <button
            type="button"
            onClick={() => setShowHistorical((v) => !v)}
            className="w-full px-4 sm:px-6 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 cursor-pointer"
          >
            <span className="text-sm font-bold text-slate-900">
              Arsip Tab Penilaian_Non_Dapodik dari Google Spreadsheet ({historicalAssessments.length} baris)
            </span>
            {showHistorical ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showHistorical && (
            <div className="px-4 sm:px-6 pb-4 pt-2 border-t border-slate-100 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Waktu</th>
                    <th className="py-2 pr-3">Penilai</th>
                    <th className="py-2 pr-3">Kelas</th>
                    <th className="py-2 pr-3">Nama Siswa</th>
                    <th className="py-2 pr-3">Skor Arsip</th>
                    <th className="py-2">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historicalAssessments.map((h, i) => (
                    <tr key={`${h.timestamp}-${i}`}>
                      <td className="py-2 pr-3 font-mono text-slate-500 whitespace-nowrap">{h.timestamp}</td>
                      <td className="py-2 pr-3 text-slate-700">{h.penilai}</td>
                      <td className="py-2 pr-3 font-mono">{h.kelas}</td>
                      <td className="py-2 pr-3 font-semibold text-slate-900">{h.namaSiswa}</td>
                      <td className="py-2 pr-3 font-mono">{h.totalSkorLama}</td>
                      <td className="py-2 text-slate-600">{h.catatan || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Typed RESET Confirmation Modal */}
      {showResetModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-md w-full p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  Reset Semua Suara Agenda Ini?
                </h4>
                <p className="text-xs text-slate-600 mt-1">
                  Tindakan ini permanen dan menghapus seluruh suara pada{' '}
                  <strong>{activeAgenda.judul}</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reset-confirm-input" className="block text-xs font-semibold text-slate-700">
                Ketik <strong>RESET</strong> untuk melanjutkan:
              </label>
              <input
                id="reset-confirm-input"
                type="text"
                value={resetConfirmText}
                onChange={(e) => {
                  setResetConfirmText(e.target.value);
                  setResetError('');
                }}
                placeholder="RESET"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono uppercase text-slate-900 focus:border-red-600 focus:outline-none"
              />
            </div>

            {resetError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                {resetError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batalkan
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={handleConfirmResetVotes}
                className="px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-bold hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                {resetting ? 'Mereset...' : 'Ya, Reset Semua Suara'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
