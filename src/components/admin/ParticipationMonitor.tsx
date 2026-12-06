import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Download, Printer } from 'lucide-react';
import { exportParticipationCsv } from '../../lib/exportUtils.ts';
import {
  AGENDA_JENIS_LABELS,
  ALL_CLASS_NUMBERS,
  getJenjangFromKelas,
  type AssessmentRecord,
  type StudentRecord,
  type VoteRecord,
  type VotingAgenda,
} from '../../shared/types.ts';

interface ParticipationMonitorProps {
  agendas: VotingAgenda[];
  students: StudentRecord[];
  votes: VoteRecord[];
  assessments: AssessmentRecord[];
}

export function ParticipationMonitor({
  agendas,
  students,
  votes,
  assessments,
}: ParticipationMonitorProps) {
  const [selectedAgendaId, setSelectedAgendaId] = useState<string>(agendas[0]?.id ?? '');
  const [selectedClass, setSelectedClass] = useState<string>('4');

  const activeAgenda = useMemo(
    () => agendas.find((a) => a.id === selectedAgendaId) ?? agendas[0] ?? null,
    [agendas, selectedAgendaId]
  );

  const participatedStudentIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeAgenda) return set;

    if (activeAgenda.jenis === 'non_akademik') {
      for (const rec of assessments) {
        if (rec.agendaId === activeAgenda.id && rec.siswaId) {
          set.add(rec.siswaId);
        }
      }
      return set;
    }

    const nameToStudent = new Map<string, string>();
    for (const s of students) {
      nameToStudent.set(`${s.kelas}::${s.nama.toLowerCase()}`, s.id);
    }

    for (const v of votes) {
      if (v.agendaId !== activeAgenda.id) continue;
      if (v.siswaId) {
        set.add(v.siswaId);
      } else if (v.kelas && v.pemilihNama) {
        const matched = nameToStudent.get(`${v.kelas}::${v.pemilihNama.trim().toLowerCase()}`);
        if (matched) set.add(matched);
      }
    }
    return set;
  }, [activeAgenda, assessments, votes, students]);

  const targetStudents = useMemo(() => {
    if (!activeAgenda) return [];
    return students.filter((s) => activeAgenda.targetKelas.includes(s.kelas));
  }, [activeAgenda, students]);

  const totalTarget = targetStudents.length;
  const totalDone = targetStudents.filter((s) => participatedStudentIds.has(s.id)).length;
  const totalPct = totalTarget > 0 ? Number(((totalDone / totalTarget) * 100).toFixed(1)) : 0;

  const classStats = useMemo(() => {
    return ALL_CLASS_NUMBERS.map((cls) => {
      const list = students.filter((s) => s.kelas === cls);
      const done = list.filter((s) => participatedStudentIds.has(s.id)).length;
      const pct = list.length > 0 ? Number(((done / list.length) * 100).toFixed(1)) : 0;
      const inTarget = activeAgenda ? activeAgenda.targetKelas.includes(cls) : true;
      return {
        kelas: cls,
        jenjang: getJenjangFromKelas(cls),
        total: list.length,
        done,
        pending: list.length - done,
        pct,
        inTarget,
      };
    });
  }, [students, participatedStudentIds, activeAgenda]);

  const studentsInFocusedClass = useMemo(
    () => students.filter((s) => s.kelas === selectedClass),
    [students, selectedClass]
  );

  const doneStudents = studentsInFocusedClass.filter((s) => participatedStudentIds.has(s.id));
  const pendingStudents = studentsInFocusedClass.filter((s) => !participatedStudentIds.has(s.id));

  if (!activeAgenda) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Belum ada agenda tersedia untuk dipantau.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 flex-1">
          <label htmlFor="part-agenda-select" className="block text-xs font-medium text-slate-500">
            Pemantauan Partisipasi Real-Time per Kelas
          </label>
          <select
            id="part-agenda-select"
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
          <button
            type="button"
            onClick={() =>
              exportParticipationCsv(activeAgenda, students, participatedStudentIds)
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Ekspor Partisipasi CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak</span>
          </button>
        </div>
      </div>

      {/* Overall Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Total Siswa Target Aktif</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {totalTarget}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            {activeAgenda.jenis === 'non_akademik' ? 'Siswa Sudah Dinilai' : 'Siswa Sudah Memilih'}
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {totalDone}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Persentase Partisipasi</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-teal-700 mt-1">
            {totalPct}%
          </div>
        </div>
      </div>

      {/* Matrix 9 Classes (4..12) */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
        <h3 className="text-base font-bold text-slate-900">
          Rincian Partisipasi per Kelas (Klik kelas untuk melihat daftar siswa)
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {(['Paket A', 'Paket B', 'Paket C'] as const).map((jenjang) => (
            <div key={jenjang} className="space-y-2.5">
              <div className="text-xs font-bold text-slate-600">{jenjang}</div>
              {classStats
                .filter((c) => c.jenjang === jenjang)
                .map((c) => {
                  const isFocused = selectedClass === c.kelas;
                  return (
                    <button
                      key={c.kelas}
                      type="button"
                      onClick={() => setSelectedClass(c.kelas)}
                      className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                        isFocused
                          ? 'border-teal-700 bg-teal-50/50 ring-1 ring-teal-700'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-bold text-slate-900">
                          Kelas <span className="font-mono">{c.kelas}</span>
                        </span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-700">
                          {c.done}/{c.total} ({c.pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden mt-2">
                        <div
                          className="h-full bg-teal-700 transition-all duration-300"
                          style={{ width: `${Math.min(100, c.pct)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
            </div>
          ))}
        </div>
      </section>

      {/* Drill-down for Selected Class */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <h3 className="text-base font-bold text-slate-900">
            Status Siswa Kelas {selectedClass} ({getJenjangFromKelas(selectedClass)})
          </h3>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            Sudah: {doneStudents.length} · Belum: {pendingStudents.length}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-700" />
              <span>Sudah ({doneStudents.length})</span>
            </div>
            {doneStudents.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                Belum ada siswa di Kelas {selectedClass} yang tercatat.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {doneStudents.map((s) => (
                  <div key={s.id} className="px-3.5 py-2.5 bg-emerald-50/40 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">{s.nama}</span>
                    <span className="font-mono text-slate-500">{s.nisn || s.id}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800">
              <Clock className="w-4 h-4 text-amber-700" />
              <span>Belum ({pendingStudents.length})</span>
            </div>
            {pendingStudents.length === 0 ? (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
                Seluruh siswa di Kelas {selectedClass} sudah lengkap!
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {pendingStudents.map((s) => (
                  <div key={s.id} className="px-3.5 py-2.5 bg-white flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-900">{s.nama}</span>
                    <span className="font-mono text-slate-500">{s.nisn || s.id}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
