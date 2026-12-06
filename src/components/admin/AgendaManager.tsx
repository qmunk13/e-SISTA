import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  Vote,
  X,
} from 'lucide-react';
import { removeAgenda, saveAgenda, toggleAgendaStatus } from '../../lib/api.ts';
import { buildDefaultQuestionsForAgenda } from '../../shared/rubric.ts';
import {
  AGENDA_JENIS_LABELS,
  ALL_CLASS_NUMBERS,
  type AgendaJenis,
  type AgendaOption,
  type AssessmentQuestion,
  type SheetCandidateRecord,
  type VotingAgenda,
} from '../../shared/types.ts';
import { normalizeSafePhotoUrl } from '../StudentAvatar.tsx';

interface AgendaManagerProps {
  agendas: VotingAgenda[];
  sheetCandidates?: SheetCandidateRecord[];
  onRefresh: () => Promise<void>;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File gambar tidak valid.'));
      img.onload = () => {
        const maxSide = 600;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const ALL_AGENDA_TYPES: AgendaJenis[] = [
  'non_akademik',
  'pemilihan_kandidat',
  'pemilihan_opsi',
  'voting_kebijakan',
  'custom_voting',
];

export function AgendaManager({
  agendas,
  sheetCandidates = [],
  onRefresh,
}: AgendaManagerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [judul, setJudul] = useState('');
  const [deskripsi, setDeskripsi] = useState('');
  const [jenis, setJenis] = useState<AgendaJenis>('pemilihan_kandidat');
  const [periode, setPeriode] = useState('2026/2027');
  const [isOpen, setIsOpen] = useState(true);
  const [targetKelas, setTargetKelas] = useState<string[]>([...ALL_CLASS_NUMBERS]);
  const [options, setOptions] = useState<AgendaOption[]>([]);
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [showQuestionsEditor, setShowQuestionsEditor] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const openNewForm = (presetJenis: AgendaJenis = 'pemilihan_kandidat') => {
    setEditingId(null);
    setJudul('');
    setDeskripsi('');
    setJenis(presetJenis);
    setPeriode('2026/2027');
    setIsOpen(true);
    setTargetKelas([...ALL_CLASS_NUMBERS]);
    setOptions(
      presetJenis === 'non_akademik' || presetJenis === 'voting_kebijakan'
        ? []
        : [
            {
              id: `opt-${Date.now()}-1`,
              agendaId: '',
              urutan: 1,
              judul: '',
              subjudul: '',
              deskripsi: '',
              visi: '',
              misi: '',
              fotoUrl: '',
            },
            {
              id: `opt-${Date.now()}-2`,
              agendaId: '',
              urutan: 2,
              judul: '',
              subjudul: '',
              deskripsi: '',
              visi: '',
              misi: '',
              fotoUrl: '',
            },
          ]
    );
    setQuestions(presetJenis === 'non_akademik' ? buildDefaultQuestionsForAgenda('new') : []);
    setShowQuestionsEditor(false);
    setShowForm(true);
    setErrorMsg('');
  };

  const openEditForm = (agenda: VotingAgenda) => {
    setEditingId(agenda.id);
    setJudul(agenda.judul);
    setDeskripsi(agenda.deskripsi);
    setJenis(agenda.jenis);
    setPeriode(agenda.periode);
    setIsOpen(agenda.isOpen);
    setTargetKelas([...agenda.targetKelas]);
    setOptions(agenda.options.map((o) => ({ ...o })));
    setQuestions(
      agenda.jenis === 'non_akademik'
        ? agenda.questions.length > 0
          ? agenda.questions.map((q) => ({ ...q }))
          : buildDefaultQuestionsForAgenda(agenda.id)
        : []
    );
    setShowQuestionsEditor(false);
    setShowForm(true);
    setErrorMsg('');
  };

  const handleJenisChange = (nextJenis: AgendaJenis) => {
    setJenis(nextJenis);
    if (nextJenis === 'non_akademik' && questions.length === 0) {
      setQuestions(buildDefaultQuestionsForAgenda(editingId || 'new'));
    }
    if (
      (nextJenis === 'pemilihan_kandidat' ||
        nextJenis === 'pemilihan_opsi' ||
        nextJenis === 'custom_voting') &&
      options.length === 0
    ) {
      setOptions([
        {
          id: `opt-${Date.now()}-1`,
          agendaId: editingId || '',
          urutan: 1,
          judul: '',
          subjudul: '',
          deskripsi: '',
          visi: '',
          misi: '',
          fotoUrl: '',
        },
      ]);
    }
  };

  const toggleClass = (cls: string) => {
    setTargetKelas((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  };

  const addOption = () => {
    setOptions((prev) => [
      ...prev,
      {
        id: `opt-${Date.now()}-${prev.length + 1}`,
        agendaId: editingId || '',
        urutan: prev.length + 1,
        judul: '',
        subjudul: '',
        deskripsi: '',
        visi: '',
        misi: '',
        fotoUrl: '',
      },
    ]);
  };

  const updateOption = (index: number, patch: Partial<AgendaOption>) => {
    setOptions((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  };

  const removeOptionAt = (index: number) => {
    setOptions((prev) =>
      prev
        .filter((_, idx) => idx !== index)
        .map((item, idx) => ({ ...item, urutan: idx + 1 }))
    );
  };

  const updateQuestion = (index: number, patch: Partial<AssessmentQuestion>) => {
    setQuestions((prev) =>
      prev.map((q, idx) => (idx === index ? { ...q, ...patch } : q))
    );
  };

  const handleSave = async () => {
    if (!judul.trim()) {
      setErrorMsg('Judul agenda wajib diisi.');
      return;
    }
    if (targetKelas.length === 0) {
      setErrorMsg('Pilih minimal 1 kelas target.');
      return;
    }

    const cleanOptions =
      jenis === 'non_akademik' || jenis === 'voting_kebijakan'
        ? []
        : options.filter((o) => o.judul.trim().length > 0);

    if (
      (jenis === 'pemilihan_kandidat' ||
        jenis === 'pemilihan_opsi' ||
        jenis === 'custom_voting') &&
      cleanOptions.length < 2
    ) {
      setErrorMsg('Agenda pemilihan membutuhkan minimal 2 kandidat atau opsi.');
      return;
    }

    setErrorMsg('');
    setSaving(true);
    try {
      await saveAgenda({
        id: editingId ?? undefined,
        judul: judul.trim(),
        deskripsi: deskripsi.trim(),
        jenis,
        periode: periode.trim() || '2026/2027',
        isOpen,
        targetKelas,
        requireStudentTarget: jenis === 'non_akademik',
        options: cleanOptions,
        questions: jenis === 'non_akademik' ? questions : [],
      });
      await onRefresh();
      setShowForm(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan agenda.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleOpen = async (agenda: VotingAgenda) => {
    await toggleAgendaStatus(agenda.id, !agenda.isOpen);
    await onRefresh();
  };

  const handleDelete = async (agenda: VotingAgenda) => {
    await removeAgenda(agenda.id);
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Daftar Agenda E-Voting &amp; Penilaian</h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Atur agenda aktif, buka atau tutup bilik, kelola kandidat/opsi beserta foto, serta sunting 30 pertanyaan penilaian non-akademik.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openNewForm('pemilihan_kandidat')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Vote className="w-4 h-4" />
            <span>Buat E-Voting Kandidat</span>
          </button>

          <button
            type="button"
            onClick={() => openNewForm('pemilihan_opsi')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Agenda Lain</span>
          </button>
        </div>
      </div>

      {/* Add/Edit Form */}
      {showForm && (
        <section className="bg-white border border-slate-300 rounded-xl p-4 sm:p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h3 className="text-base font-bold text-slate-900">
              {editingId ? 'Edit Agenda' : 'Buat Agenda Baru'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Judul Agenda
              </label>
              <input
                type="text"
                value={judul}
                onChange={(e) => setJudul(e.target.value)}
                placeholder="Contoh: Pemilihan Ketua OSIS / Pengurus Warga Belajar 2026"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jenis Agenda
              </label>
              <select
                value={jenis}
                onChange={(e) => handleJenisChange(e.target.value as AgendaJenis)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 bg-white focus:border-teal-600 focus:outline-none"
              >
                {ALL_AGENDA_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {AGENDA_JENIS_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Periode / Tahun Ajaran
              </label>
              <input
                type="text"
                value={periode}
                onChange={(e) => setPeriode(e.target.value)}
                placeholder="2026/2027"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Deskripsi / Naskah Kebijakan / Petunjuk
              </label>
              <textarea
                rows={3}
                value={deskripsi}
                onChange={(e) => setDeskripsi(e.target.value)}
                placeholder="Jelaskan konteks agenda, aturan yang divoting, atau petunjuk pengisian..."
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Target Numeric Classes */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Kelas Target (Angka Polos: Paket A 4–6, Paket B 7–9, Paket C 10–12)
              </span>
              <button
                type="button"
                onClick={() => setTargetKelas([...ALL_CLASS_NUMBERS])}
                className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
              >
                Pilih Semua Kelas
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {ALL_CLASS_NUMBERS.map((cls) => {
                const checked = targetKelas.includes(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => toggleClass(cls)}
                    className={`min-w-[44px] px-3 py-1.5 rounded-lg border text-xs font-mono font-bold transition-colors cursor-pointer ${
                      checked
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {cls}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Options Editor for Candidate / Place / Custom */}
          {(jenis === 'pemilihan_kandidat' ||
            jenis === 'pemilihan_opsi' ||
            jenis === 'custom_voting') && (
            <div className="space-y-3 pt-3 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  {jenis === 'pemilihan_kandidat'
                    ? 'Daftar Kandidat'
                    : 'Daftar Opsi / Tempat / Pilihan'}
                </h4>
                <div className="flex flex-wrap items-center gap-2">
                  {jenis === 'pemilihan_kandidat' && sheetCandidates.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setOptions(
                          sheetCandidates.map((c, idx) => ({
                            id: c.id || `opt-sheet-${idx + 1}-${Date.now()}`,
                            agendaId: editingId || '',
                            urutan: c.urutan || idx + 1,
                            judul: c.judul,
                            subjudul: c.subjudul,
                            deskripsi: c.deskripsi,
                            visi: c.visi,
                            misi: c.misi,
                            fotoUrl: c.fotoUrl,
                          }))
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-300 bg-teal-50 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Muat {sheetCandidates.length} Kandidat dari Spreadsheet</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={addOption}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Opsi</span>
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {options.map((opt, idx) => (
                  <div
                    key={opt.id}
                    className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono font-bold text-teal-700">
                        Pilihan #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeOptionAt(idx)}
                        className="text-xs text-red-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={opt.judul}
                        onChange={(e) => updateOption(idx, { judul: e.target.value })}
                        placeholder={
                          jenis === 'pemilihan_kandidat'
                            ? 'Nama Kandidat / Ketua'
                            : 'Nama Tempat Wisata / Opsi'
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      />
                      <input
                        type="text"
                        value={opt.subjudul}
                        onChange={(e) => updateOption(idx, { subjudul: e.target.value })}
                        placeholder={
                          jenis === 'pemilihan_kandidat'
                            ? 'Nama Wakil / Kelas'
                            : 'Lokasi / Estimasi Biaya'
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      />
                      <input
                        type="text"
                        value={opt.deskripsi}
                        onChange={(e) => updateOption(idx, { deskripsi: e.target.value })}
                        placeholder="Deskripsi singkat"
                        className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      />
                      {jenis === 'pemilihan_kandidat' && (
                        <>
                          <input
                            type="text"
                            value={opt.visi}
                            onChange={(e) => updateOption(idx, { visi: e.target.value })}
                            placeholder="Visi kandidat"
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                          />
                          <input
                            type="text"
                            value={opt.misi}
                            onChange={(e) => updateOption(idx, { misi: e.target.value })}
                            placeholder="Misi kandidat"
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                          />
                        </>
                      )}
                      <div className="sm:col-span-2 flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                        {normalizeSafePhotoUrl(opt.fotoUrl) ? (
                          <img
                            src={normalizeSafePhotoUrl(opt.fotoUrl)}
                            alt={opt.judul || `Foto pilihan ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
                          />
                        ) : null}

                        <div className="flex-1 flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={opt.fotoUrl}
                            onChange={(e) => updateOption(idx, { fotoUrl: e.target.value })}
                            placeholder="Tempel URL Foto atau unggah gambar ->"
                            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                          />
                          <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 shrink-0 cursor-pointer">
                            <Upload className="w-3.5 h-3.5 text-teal-700" />
                            <span>Upload Foto</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                try {
                                  const dataUrl = await compressImageToDataUrl(file);
                                  updateOption(idx, { fotoUrl: dataUrl });
                                } catch (err) {
                                  setErrorMsg(
                                    err instanceof Error ? err.message : 'Gagal memproses foto.'
                                  );
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 30 Questions Editor for Non-Academic */}
          {jenis === 'non_akademik' && (
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuestionsEditor((v) => !v)}
                  className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 cursor-pointer"
                >
                  <span>Kelola 30 Pertanyaan Penilaian ({questions.length} butir)</span>
                  {showQuestionsEditor ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setQuestions(buildDefaultQuestionsForAgenda(editingId || 'new'))
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset 30 Pertanyaan Standar</span>
                </button>
              </div>

              {showQuestionsEditor && (
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {questions.map((q, idx) => (
                    <div
                      key={q.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 items-center"
                    >
                      <span className="sm:col-span-1 text-xs font-mono font-bold text-slate-500">
                        #{q.nomor}
                      </span>
                      <input
                        type="text"
                        value={q.aspek}
                        onChange={(e) => updateQuestion(idx, { aspek: e.target.value })}
                        className="sm:col-span-3 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
                      />
                      <input
                        type="text"
                        value={q.pertanyaan}
                        onChange={(e) => updateQuestion(idx, { pertanyaan: e.target.value })}
                        className="sm:col-span-7 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      />
                      <label className="sm:col-span-1 flex items-center gap-1.5 text-xs text-slate-700 justify-end">
                        <input
                          type="checkbox"
                          checked={q.aktif}
                          onChange={(e) => updateQuestion(idx, { aktif: e.target.checked })}
                        />
                        <span>Aktif</span>
                      </label>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Agenda'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Agenda List */}
      <div className="space-y-3">
        {agendas.map((agenda) => (
          <div
            key={agenda.id}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                <span className="font-semibold text-teal-700">
                  {AGENDA_JENIS_LABELS[agenda.jenis]}
                </span>
                <span aria-hidden="true">·</span>
                <span>Periode {agenda.periode}</span>
                <span aria-hidden="true">·</span>
                <span>Kelas {agenda.targetKelas.join(', ')}</span>
                <span aria-hidden="true">·</span>
                <span className={agenda.isOpen ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                  {agenda.isOpen ? 'Bilik Terbuka' : 'Bilik Ditutup'}
                </span>
              </div>
              <h3 className="text-base font-bold text-slate-900">{agenda.judul}</h3>
              {agenda.deskripsi && (
                <p className="text-xs sm:text-sm text-slate-600 max-w-3xl">{agenda.deskripsi}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleToggleOpen(agenda)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  agenda.isOpen
                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                }`}
              >
                {agenda.isOpen ? (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>Tutup Bilik</span>
                  </>
                ) : (
                  <>
                    <LockOpen className="w-3.5 h-3.5" />
                    <span>Buka Bilik</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => openEditForm(agenda)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>

              {agenda.id !== 'agenda-non-akademik-default' && (
                <button
                  type="button"
                  onClick={() => handleDelete(agenda)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus</span>
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
