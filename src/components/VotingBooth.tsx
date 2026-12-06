import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MapPin,
  Scale,
  Search,
  Send,
  ThumbsDown,
  ThumbsUp,
  UserCheck,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { castVote, submitNonAcademicAssessment } from '../lib/api.ts';
import {
  AGENDA_JENIS_LABELS,
  ALL_CLASS_NUMBERS,
  getJenjangFromKelas,
  type AssessmentRecord,
  type AssessorRecord,
  type PolicyStance,
  type StudentRecord,
  type VoteRecord,
  type VotingAgenda,
} from '../shared/types.ts';
import { NonAcademicForm } from './NonAcademicForm.tsx';
import { normalizeSafePhotoUrl, StudentAvatar } from './StudentAvatar.tsx';

interface VotingBoothProps {
  agendas: VotingAgenda[];
  students: StudentRecord[];
  assessors: AssessorRecord[];
  votes: VoteRecord[];
  assessments: AssessmentRecord[];
  onRefresh: () => Promise<void>;
}

const PAKET_GROUPS: Array<{ jenjang: string; classes: string[] }> = [
  { jenjang: 'Paket A', classes: ['4', '5', '6'] },
  { jenjang: 'Paket B', classes: ['7', '8', '9'] },
  { jenjang: 'Paket C', classes: ['10', '11', '12'] },
];

export function VotingBooth({
  agendas,
  students,
  assessors,
  votes,
  assessments,
  onRefresh,
}: VotingBoothProps) {
  const openAgendas = useMemo(() => agendas.filter((a) => a.isOpen), [agendas]);

  const [selectedAgendaId, setSelectedAgendaId] = useState<string>(
    () => openAgendas[0]?.id ?? ''
  );
  const [voterName, setVoterName] = useState('');
  const [showAssessorChips, setShowAssessorChips] = useState(false);
  const [selectedClass, setSelectedClass] = useState<string>('4');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState('');

  const [selectedOptionId, setSelectedOptionId] = useState('');
  const [policyStance, setPolicyStance] = useState<PolicyStance | ''>('');
  const [voteNote, setVoteNote] = useState('');
  const [submittingVote, setSubmittingVote] = useState(false);
  const [confirmVoteOpen, setConfirmVoteOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successReceipt, setSuccessReceipt] = useState<{
    title: string;
    detail: string;
  } | null>(null);

  const activeAgenda = useMemo(() => {
    const found = openAgendas.find((a) => a.id === selectedAgendaId);
    return found ?? openAgendas[0] ?? null;
  }, [openAgendas, selectedAgendaId]);

  const effectiveClass = useMemo(() => {
    if (!activeAgenda) return selectedClass;
    if (activeAgenda.targetKelas.includes(selectedClass)) return selectedClass;
    return activeAgenda.targetKelas[0] ?? ALL_CLASS_NUMBERS[0];
  }, [activeAgenda, selectedClass]);

  const studentsInClass = useMemo(() => {
    const term = studentSearch.trim().toLowerCase();
    return students
      .filter((s) => s.kelas === effectiveClass)
      .filter((s) =>
        term ? s.nama.toLowerCase().includes(term) || s.nisn.includes(term) : true
      );
  }, [students, effectiveClass, studentSearch]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) ?? null,
    [students, selectedStudentId]
  );

  const assessedMapForCurrentAssessor = useMemo(() => {
    const map = new Map<string, AssessmentRecord>();
    if (!activeAgenda || !voterName.trim()) return map;
    const cleanAssessor = voterName.trim().toLowerCase();
    for (const rec of assessments) {
      if (
        rec.agendaId === activeAgenda.id &&
        rec.penilaiNama.trim().toLowerCase() === cleanAssessor
      ) {
        map.set(rec.siswaId, rec);
      }
    }
    return map;
  }, [assessments, activeAgenda, voterName]);

  const votedStudentIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeAgenda) return set;
    for (const v of votes) {
      if (v.agendaId === activeAgenda.id && v.siswaId) {
        set.add(v.siswaId);
      }
    }
    return set;
  }, [votes, activeAgenda]);

  const hasCurrentVoterVoted = useMemo(() => {
    if (!activeAgenda || activeAgenda.jenis === 'non_akademik') return false;
    const cleanVoter = voterName.trim().toLowerCase();
    if (!cleanVoter && !selectedStudentId) return false;
    return votes.some((v) => {
      if (v.agendaId !== activeAgenda.id) return false;
      if (selectedStudentId && v.siswaId && v.siswaId === selectedStudentId) return true;
      return Boolean(cleanVoter) && v.pemilihNama.toLowerCase() === cleanVoter && v.kelas === effectiveClass;
    });
  }, [votes, activeAgenda, voterName, selectedStudentId, effectiveClass]);

  const handleSelectAgenda = (agendaId: string) => {
    setSelectedAgendaId(agendaId);
    setSelectedStudentId('');
    setSelectedOptionId('');
    setPolicyStance('');
    setVoteNote('');
    setErrorMsg('');
    setSuccessReceipt(null);
  };

  const handleSelectClass = (kelas: string) => {
    setSelectedClass(kelas);
    setSelectedStudentId('');
    setErrorMsg('');
    setSuccessReceipt(null);
  };

  const handlePickVoterFromStudent = (student: StudentRecord) => {
    setVoterName(student.nama);
    setSelectedStudentId(student.id);
    setSelectedClass(student.kelas);
    setErrorMsg('');
  };

  const handleSubmitNonAcademic = async (payload: {
    scores: Record<string, number>;
    catatanPembinaan: string;
  }) => {
    if (!activeAgenda || !selectedStudent) return;
    const res = await submitNonAcademicAssessment({
      agendaId: activeAgenda.id,
      penilaiNama: voterName.trim(),
      kelas: effectiveClass,
      siswaId: selectedStudent.id,
      siswaNama: selectedStudent.nama,
      scores: payload.scores,
      catatanPembinaan: payload.catatanPembinaan,
    });
    await onRefresh();
    setSelectedStudentId('');
    setSuccessReceipt({
      title: `Penilaian ${res.assessment.siswaNama} berhasil dikirim`,
      detail: `Kelas ${res.assessment.kelas} (${getJenjangFromKelas(res.assessment.kelas)}) · Rata-rata ${res.assessment.nilaiRataRata} · ${res.assessment.predikatLabel}`,
    });
  };

  const validateVoteDraft = (): { optionId: string; optionLabel: string } | null => {
    if (!activeAgenda) return null;
    const cleanVoter = voterName.trim();
    if (!cleanVoter) {
      setErrorMsg('Silakan isi atau pilih nama pemilih terlebih dahulu.');
      return null;
    }
    if (hasCurrentVoterVoted) {
      setErrorMsg('Pemilih ini sudah tercatat memberikan suara pada agenda ini.');
      return null;
    }

    if (activeAgenda.jenis === 'voting_kebijakan') {
      if (!policyStance) {
        setErrorMsg('Silakan pilih sikap Anda: Setuju, Tidak Setuju, atau Netral.');
        return null;
      }
      return {
        optionId: policyStance.toLowerCase().replace(/\s+/g, '_'),
        optionLabel: policyStance,
      };
    }

    const opt = activeAgenda.options.find((o) => o.id === selectedOptionId);
    if (!opt) {
      setErrorMsg('Silakan pilih salah satu kandidat atau opsi yang tersedia.');
      return null;
    }
    return { optionId: opt.id, optionLabel: opt.judul };
  };

  const handleRequestVoteConfirm = () => {
    const draft = validateVoteDraft();
    if (!draft) return;
    setErrorMsg('');
    setConfirmVoteOpen(true);
  };

  const handleSubmitVote = async () => {
    if (!activeAgenda) return;
    const draft = validateVoteDraft();
    if (!draft) {
      setConfirmVoteOpen(false);
      return;
    }

    const cleanVoter = voterName.trim();
    setErrorMsg('');
    setSubmittingVote(true);
    try {
      const linkedStudent = students.find(
        (s) =>
          s.id === selectedStudentId ||
          (s.kelas === effectiveClass && s.nama.toLowerCase() === cleanVoter.toLowerCase())
      );
      await castVote({
        agendaId: activeAgenda.id,
        pemilihNama: cleanVoter,
        pemilihPeran: linkedStudent ? 'Warga Belajar' : 'Pemilih Rombel',
        kelas: effectiveClass,
        siswaId: linkedStudent?.id ?? '',
        siswaNama: linkedStudent?.nama ?? '',
        optionId: draft.optionId,
        optionLabel: draft.optionLabel,
        sikap: activeAgenda.jenis === 'voting_kebijakan' ? policyStance : '',
        alasan: voteNote.trim(),
      });
      await onRefresh();
      setConfirmVoteOpen(false);
      setSelectedOptionId('');
      setPolicyStance('');
      setVoteNote('');
      setSelectedStudentId('');
      setVoterName('');
      setSuccessReceipt({
        title: `Suara atas nama ${cleanVoter} berhasil direkam`,
        detail: `${activeAgenda.judul} · Pilihan: ${draft.optionLabel} · Kelas ${effectiveClass}`,
      });
    } catch (err) {
      setConfirmVoteOpen(false);
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim suara.');
    } finally {
      setSubmittingVote(false);
    }
  };

  if (openAgendas.length === 0) {
    return (
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-10 text-center space-y-2.5">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <Vote className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-extrabold text-slate-900">Belum Ada Bilik Agenda yang Dibuka</h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Semua agenda E-Voting dan Penilaian Non-Akademik sedang ditutup oleh Admin. Silakan hubungi pengelola rombel.
        </p>
      </div>
    );
  }

  if (activeAgenda?.jenis === 'non_akademik' && selectedStudent && voterName.trim()) {
    return (
      <NonAcademicForm
        agenda={activeAgenda}
        student={selectedStudent}
        penilaiNama={voterName.trim()}
        onBack={() => setSelectedStudentId('')}
        onSubmit={handleSubmitNonAcademic}
      />
    );
  }

  return (
    <div className="space-y-6">
      {successReceipt && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-emerald-950">{successReceipt.title}</div>
              <div className="text-xs sm:text-sm text-emerald-800 mt-0.5">{successReceipt.detail}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSuccessReceipt(null)}
            className="px-3.5 py-1.5 rounded-xl bg-white border border-emerald-300 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 self-start sm:self-center cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Clean Agenda Selector */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-700">
            1. Pilih Agenda Aktif ({openAgendas.length})
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {openAgendas.map((agenda) => {
            const isActive = activeAgenda?.id === agenda.id;
            return (
              <button
                key={agenda.id}
                type="button"
                onClick={() => handleSelectAgenda(agenda.id)}
                className={`text-left p-4 sm:p-5 rounded-2xl border transition-all cursor-pointer ${
                  isActive
                    ? 'border-teal-700 bg-white shadow-[0_2px_10px_rgba(15,118,110,0.08)] ring-1 ring-teal-700'
                    : 'border-slate-200/90 bg-white/80 hover:bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-teal-700">
                      {AGENDA_JENIS_LABELS[agenda.jenis]} · {agenda.periode}
                    </div>
                    <div className="text-base font-bold text-slate-900 leading-snug">
                      {agenda.judul}
                    </div>
                    {agenda.deskripsi && (
                      <p className="text-xs text-slate-600 line-clamp-2 pt-0.5">
                        {agenda.deskripsi}
                      </p>
                    )}
                  </div>
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                      isActive
                        ? 'bg-teal-700 border-teal-700 text-white'
                        : 'border-slate-300 bg-slate-50 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {activeAgenda && (
        <>
          {/* Step 2 & 3 Combined Clean Setup Panel */}
          <section className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-5 sm:p-6 space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Name Input */}
              <div className="lg:col-span-5 space-y-3">
                <div>
                  <div className="text-xs font-semibold text-teal-700">Langkah 2</div>
                  <label
                    htmlFor="voter-name-input"
                    className="block text-base font-bold text-slate-900 mt-0.5"
                  >
                    {activeAgenda.jenis === 'non_akademik'
                      ? 'Nama Penilai / Tutor'
                      : 'Nama Pemilih'}
                  </label>
                </div>

                <input
                  id="voter-name-input"
                  type="text"
                  list="sista-assessor-suggestions"
                  value={voterName}
                  onChange={(e) => {
                    setVoterName(e.target.value);
                    setErrorMsg('');
                  }}
                  placeholder={
                    activeAgenda.jenis === 'non_akademik'
                      ? 'Ketik atau pilih nama tutor...'
                      : 'Ketik nama Anda atau pilih siswa...'
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />

                <datalist id="sista-assessor-suggestions">
                  {assessors.map((a) => (
                    <option key={a.id} value={a.nama}>
                      {a.peran}
                    </option>
                  ))}
                </datalist>

                {activeAgenda.jenis === 'non_akademik' && assessors.length > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowAssessorChips((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
                    >
                      <span>
                        {showAssessorChips
                          ? 'Sembunyikan daftar cepat tutor'
                          : `Pilih cepat dari ${assessors.length} nama tutor`}
                      </span>
                      {showAssessorChips ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {showAssessorChips && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                        {assessors.map((a) => {
                          const selected =
                            voterName.trim().toLowerCase() === a.nama.toLowerCase();
                          return (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => {
                                setVoterName(a.nama);
                                setErrorMsg('');
                              }}
                              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-teal-700 text-white border-teal-700'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {a.nama}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Numeric Class Selector */}
              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-teal-700">Langkah 3</div>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">
                      Pilih Kelas (Angka)
                    </h3>
                  </div>
                  <span className="text-xs font-medium text-slate-500">
                    Kelas {effectiveClass} · {getJenjangFromKelas(effectiveClass)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {PAKET_GROUPS.map((group) => (
                    <div
                      key={group.jenjang}
                      className="p-2.5 rounded-xl bg-slate-50/90 border border-slate-200/80 space-y-2"
                    >
                      <div className="text-[11px] font-bold text-slate-600 px-0.5">
                        {group.jenjang}
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {group.classes.map((cls) => {
                          const allowed = activeAgenda.targetKelas.includes(cls);
                          const active = effectiveClass === cls;
                          const count = students.filter((s) => s.kelas === cls).length;
                          return (
                            <button
                              key={cls}
                              type="button"
                              disabled={!allowed}
                              onClick={() => handleSelectClass(cls)}
                              className={`py-2 px-1 rounded-xl border text-center transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                                active
                                  ? 'bg-teal-700 text-white border-teal-700 shadow-xs'
                                  : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <div className="text-sm font-extrabold font-mono tabular-nums leading-none">
                                {cls}
                              </div>
                              <div
                                className={`text-[10px] font-mono tabular-nums mt-1 ${
                                  active ? 'text-teal-100' : 'text-slate-400'
                                }`}
                              >
                                {count}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Step 4: Target Students or Voting Options */}
          {activeAgenda.jenis === 'non_akademik' ? (
            <section className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-teal-700">Langkah 4</div>
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                    Pilih Kartu Siswa — Kelas {effectiveClass} ({getJenjangFromKelas(effectiveClass)})
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {voterName.trim()
                      ? `Ketuk kartu siswa untuk memulai penilaian 7 aspek (30 pertanyaan). Siswa yang sudah dinilai ${voterName.trim()} otomatis ditandai.`
                      : 'Isi Nama Penilai di Langkah 2 terlebih dahulu untuk mengaktifkan kartu siswa.'}
                  </p>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Cari nama atau NISN..."
                    className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              {studentsInClass.length === 0 ? (
                <div className="p-8 text-center rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-600">
                  Belum ada data siswa aktif di Kelas {effectiveClass}. Periksa sinkronisasi Spreadsheet di Dashboard Admin.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {studentsInClass.map((student) => {
                    const existing = assessedMapForCurrentAssessor.get(student.id);
                    const isDone = Boolean(existing);
                    const canStart = Boolean(voterName.trim()) && !isDone;

                    return (
                      <button
                        key={student.id}
                        type="button"
                        disabled={!canStart}
                        onClick={() => {
                          setSelectedStudentId(student.id);
                          setSuccessReceipt(null);
                        }}
                        className={`group text-left p-4 rounded-2xl border transition-all ${
                          isDone
                            ? 'bg-emerald-50/60 border-emerald-200 cursor-default'
                            : canStart
                            ? 'bg-white border-slate-200 hover:border-teal-600 hover:shadow-sm cursor-pointer'
                            : 'bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <StudentAvatar
                            name={student.nama}
                            photoUrl={student.pasFoto}
                            sizeClass="w-12 h-12"
                            textClass="text-sm"
                          />

                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-bold text-slate-900 truncate">
                              {student.nama}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                              <span className="font-mono">{student.nisn || student.id}</span>
                              {student.kelurahan && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{student.kelurahan}</span>
                                </>
                              )}
                            </div>
                          </div>

                          {isDone ? (
                            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                          ) : canStart ? (
                            <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-teal-700 transition-colors shrink-0" />
                          ) : null}
                        </div>

                        {isDone && existing && (
                          <div className="mt-3 pt-2.5 border-t border-emerald-200/70 flex items-center justify-between text-xs text-emerald-900 font-semibold">
                            <span>Sudah Dinilai</span>
                            <span className="font-mono tabular-nums">
                              {existing.nilaiRataRata} · {existing.predikatLabel}
                            </span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          ) : (
            <section className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-5 sm:p-6 space-y-5">
              {studentsInClass.length > 0 && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-teal-700" />
                      <span>Opsional: Pilih Nama Anda dari Siswa Kelas {effectiveClass}</span>
                    </span>
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Filter nama siswa..."
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 sm:w-52"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                    {studentsInClass.map((s) => {
                      const alreadyVoted = votedStudentIds.has(s.id);
                      const isPicked = selectedStudentId === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          disabled={alreadyVoted}
                          onClick={() => handlePickVoterFromStudent(s)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed max-w-full ${
                            alreadyVoted
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : isPicked
                              ? 'bg-teal-700 border-teal-700 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <StudentAvatar
                            name={s.nama}
                            photoUrl={s.pasFoto}
                            sizeClass="w-5 h-5"
                            textClass="text-[9px]"
                          />
                          <span className="truncate">
                            {s.nama} {alreadyVoted ? '(Sudah)' : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {hasCurrentVoterVoted && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-bold text-emerald-950">
                      Pemilih atas nama {voterName} sudah memberikan suara!
                    </div>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      Setiap pemilih hanya dapat melakukan voting satu kali untuk menjaga keabsahan pemilihan.
                    </p>
                  </div>
                </div>
              )}

              <div>
                <div className="text-xs font-semibold text-teal-700">Langkah 4</div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                  {activeAgenda.jenis === 'pemilihan_kandidat' && 'Pilih 1 Kandidat'}
                  {activeAgenda.jenis === 'pemilihan_opsi' && 'Pilih 1 Tempat / Opsi Kegiatan'}
                  {activeAgenda.jenis === 'voting_kebijakan' && 'Tentukan Sikap atas Kebijakan'}
                  {activeAgenda.jenis === 'custom_voting' && 'Pilih Opsi Voting'}
                </h3>
              </div>

              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
                  {errorMsg}
                </div>
              )}

              {activeAgenda.jenis === 'voting_kebijakan' ? (
                <div className="space-y-4">
                  {activeAgenda.deskripsi && (
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700 leading-relaxed">
                      {activeAgenda.deskripsi}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {(
                      [
                        {
                          value: 'Setuju' as PolicyStance,
                          label: 'Setuju',
                          desc: 'Mendukung aturan / kebijakan ini diterapkan',
                          icon: ThumbsUp,
                          activeClass:
                            'border-emerald-700 bg-emerald-50 ring-1 ring-emerald-700 text-emerald-950',
                        },
                        {
                          value: 'Tidak Setuju' as PolicyStance,
                          label: 'Tidak Setuju',
                          desc: 'Menolak atau memerlukan peninjauan ulang',
                          icon: ThumbsDown,
                          activeClass:
                            'border-red-700 bg-red-50 ring-1 ring-red-700 text-red-950',
                        },
                        {
                          value: 'Netral' as PolicyStance,
                          label: 'Netral',
                          desc: 'Abstain atau menyerahkan ke musyawarah rombel',
                          icon: Scale,
                          activeClass:
                            'border-slate-800 bg-slate-100 ring-1 ring-slate-800 text-slate-950',
                        },
                      ] as const
                    ).map((item) => {
                      const Icon = item.icon;
                      const active = policyStance === item.value;
                      return (
                        <button
                          key={item.value}
                          type="button"
                          onClick={() => {
                            setPolicyStance(item.value);
                            setErrorMsg('');
                          }}
                          className={`text-left p-5 rounded-2xl border transition-all cursor-pointer ${
                            active
                              ? item.activeClass
                              : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <Icon className="w-5 h-5" />
                            {active && <CheckCircle2 className="w-5 h-5" />}
                          </div>
                          <div className="text-base font-bold mt-3">{item.label}</div>
                          <div className="text-xs text-slate-600 mt-1">{item.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : activeAgenda.options.length === 0 ? (
                <div className="p-6 rounded-xl bg-amber-50/70 border border-amber-200 text-xs sm:text-sm text-amber-950 space-y-1.5">
                  <div className="font-bold">Daftar kandidat pada agenda ini masih kosong.</div>
                  <p className="text-amber-900">
                    Silakan masuk ke <strong>Dashboard Admin → Kelola Agenda → Edit</strong> pada agenda ini untuk menambahkan kandidat beserta fotonya, atau isi data kandidat pada tab <code>E_VOTING</code> / <code>Kandidat</code> di Google Spreadsheet lalu sinkronkan.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {activeAgenda.options.map((opt) => {
                    const active = selectedOptionId === opt.id;
                    const photoSrc = normalizeSafePhotoUrl(opt.fotoUrl);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={hasCurrentVoterVoted}
                        onClick={() => {
                          setSelectedOptionId(opt.id);
                          setErrorMsg('');
                          if (voterName.trim() && !hasCurrentVoterVoted) {
                            setConfirmVoteOpen(true);
                          } else if (!voterName.trim()) {
                            setErrorMsg('Silakan isi atau pilih Nama Pemilih pada Langkah 2 terlebih dahulu.');
                          }
                        }}
                        className={`group text-left rounded-2xl border transition-all flex flex-col justify-between overflow-hidden cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                          active
                            ? 'border-teal-700 bg-teal-50/40 ring-2 ring-teal-700 shadow-sm'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="w-full">
                          <div className="relative aspect-[4/3] w-full bg-slate-100 border-b border-slate-200 overflow-hidden">
                            {photoSrc ? (
                              <img
                                src={photoSrc}
                                alt={opt.judul}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-teal-50 text-teal-800">
                                <StudentAvatar
                                  name={opt.judul}
                                  sizeClass="w-16 h-16"
                                  textClass="text-lg"
                                />
                              </div>
                            )}

                            <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-white/95 border border-slate-200 text-xs font-mono font-bold text-slate-900 shadow-xs">
                              #{String(opt.urutan).padStart(2, '0')}
                            </span>

                            {active && (
                              <span className="absolute top-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-700 text-white text-xs font-bold shadow-xs">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Dipilih</span>
                              </span>
                            )}
                          </div>

                          <div className="p-4 sm:p-5 space-y-2.5">
                            <div>
                              <div className="text-base font-extrabold text-slate-900">
                                {opt.judul}
                              </div>
                              {opt.subjudul && (
                                <div className="text-xs font-medium text-slate-600 mt-0.5 flex items-center gap-1">
                                  {activeAgenda.jenis === 'pemilihan_opsi' ? (
                                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  ) : (
                                    <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  )}
                                  <span>{opt.subjudul}</span>
                                </div>
                              )}
                            </div>

                            {opt.deskripsi && (
                              <p className="text-xs text-slate-600 leading-relaxed">
                                {opt.deskripsi}
                              </p>
                            )}

                            {opt.visi && (
                              <div className="pt-2 border-t border-slate-100 text-xs text-slate-700">
                                <span className="font-semibold text-slate-900">Visi:</span> {opt.visi}
                              </div>
                            )}

                            {opt.misi && (
                              <div className="text-xs text-slate-700">
                                <span className="font-semibold text-slate-900">Misi:</span> {opt.misi}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="px-4 sm:px-5 pb-4 pt-1 w-full">
                          <div
                            className={`w-full py-2.5 rounded-xl text-center text-xs font-bold border transition-colors ${
                              active
                                ? 'bg-teal-700 border-teal-700 text-white'
                                : 'bg-slate-50 border-slate-200 text-slate-700 group-hover:bg-slate-100'
                            }`}
                          >
                            {hasCurrentVoterVoted
                              ? 'Sudah Memilih'
                              : active
                              ? 'Terpilih — Siap Dikirim'
                              : 'Pilih Kandidat Ini'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {(activeAgenda.jenis === 'voting_kebijakan' || activeAgenda.options.length > 0) && (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="vote-note" className="block text-xs font-semibold text-slate-700">
                      Alasan / Masukan Tambahan (Opsional)
                    </label>
                    <input
                      id="vote-note"
                      type="text"
                      value={voteNote}
                      onChange={(e) => setVoteNote(e.target.value)}
                      placeholder="Tuliskan catatan singkat bila perlu..."
                      className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      disabled={submittingVote || hasCurrentVoterVoted}
                      onClick={handleRequestVoteConfirm}
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      <span>
                        {submittingVote
                          ? 'Mengirim...'
                          : hasCurrentVoterVoted
                          ? 'Sudah Memilih'
                          : 'Kirim Suara'}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
        </>
      )}

      {/* Permanent Vote Confirmation Modal */}
      {confirmVoteOpen && activeAgenda && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-md w-full p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  Konfirmasi Pilihan Anda
                </h4>
                <p className="text-xs text-slate-600 mt-1">
                  Pilihan Anda akan direkam secara permanen dan <strong>tidak dapat diubah</strong> setelah dikirim.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmVoteOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="text-slate-500">Pemilih:</div>
              <div className="font-bold text-slate-900">
                {voterName} (Kelas {effectiveClass} · {getJenjangFromKelas(effectiveClass)})
              </div>
              <div className="text-slate-500 pt-1">Pilihan Anda:</div>
              <div className="font-bold text-teal-800 text-sm">
                {activeAgenda.jenis === 'voting_kebijakan'
                  ? policyStance
                  : activeAgenda.options.find((o) => o.id === selectedOptionId)?.judul ?? '-'}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="modal-vote-note" className="block text-xs font-semibold text-slate-700">
                Alasan / Masukan Tambahan (Opsional)
              </label>
              <input
                id="modal-vote-note"
                type="text"
                value={voteNote}
                onChange={(e) => setVoteNote(e.target.value)}
                placeholder="Tuliskan catatan singkat bila perlu..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmVoteOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={submittingVote}
                onClick={handleSubmitVote}
                className="px-4 py-2.5 rounded-xl bg-teal-700 text-white text-xs font-bold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {submittingVote ? 'Mengirim...' : 'Ya, Saya Yakin!'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
