import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Database,
  FileSpreadsheet,
  RefreshCw,
  Search,
  Server,
} from 'lucide-react';
import {
  fetchConnectionConfig,
  saveConnectionConfig,
  syncSpreadsheetNow,
  testSupabaseCredentials,
} from '../../lib/api.ts';
import { generateGoogleAppsScript } from '../../shared/googleAppsScript.ts';
import {
  ALL_CLASS_NUMBERS,
  type AssessorRecord,
  type ConnectionConfig,
  type StudentRecord,
} from '../../shared/types.ts';
import { StudentAvatar } from '../StudentAvatar.tsx';

interface DirectoryTabProps {
  students: StudentRecord[];
  assessors: AssessorRecord[];
  config: ConnectionConfig;
  onRefresh: () => Promise<void>;
}

export function SpreadsheetDirectory({
  students,
  assessors,
  config,
  onRefresh,
}: DirectoryTabProps) {
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');

  const filteredStudents = useMemo(() => {
    const term = search.trim().toLowerCase();
    return students
      .filter((s) => (classFilter === 'ALL' ? true : s.kelas === classFilter))
      .filter((s) =>
        term ? s.nama.toLowerCase().includes(term) || s.nisn.includes(term) : true
      );
  }, [students, classFilter, search]);

  const handleSync = async () => {
    setSyncing(true);
    setSyncNotice('');
    try {
      const res = await syncSpreadsheetNow();
      await onRefresh();
      setSyncNotice(
        `Sinkronisasi selesai: ${res.summary.studentsCount} siswa aktif, ${res.summary.assessorsCount} penilai/tutor, dan ${res.summary.historicalCount} arsip non-akademik dimuat dari Google Spreadsheet.`
      );
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : 'Gagal menyinkronkan data.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sync Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900">
            Data Siswa &amp; Penilai (Google Spreadsheet ↔ Supabase)
          </h2>
          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2">
            <span>Spreadsheet ID:</span>
            <code className="font-mono text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">
              {config.spreadsheetId}
            </code>
            <span aria-hidden="true">·</span>
            <span>
              {students.length} siswa aktif · {assessors.length} penilai/tutor
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={syncing}
          onClick={handleSync}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'Menyinkronkan...' : 'Sinkronkan Spreadsheet Sekarang'}</span>
        </button>
      </section>

      {config.sheetError && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900">
          <strong>Perhatian Akses Spreadsheet:</strong> {config.sheetError}
        </div>
      )}

      {syncNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900">
          {syncNotice}
        </div>
      )}

      {/* Assessors List */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-3">
        <h3 className="text-base font-bold text-slate-900">
          Daftar Penilai / Tutor Aktif ({assessors.length})
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {assessors.map((a) => (
            <div
              key={a.id}
              className="p-3 rounded-lg border border-slate-200 bg-slate-50/70"
            >
              <div className="text-sm font-semibold text-slate-900">{a.nama}</div>
              <div className="text-xs text-slate-500 mt-0.5">
                {a.peran} · <span className="font-mono">{a.id}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Active Students Table */}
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
              Semua ({students.length})
            </button>
            {ALL_CLASS_NUMBERS.map((cls) => {
              const count = students.filter((s) => s.kelas === cls).length;
              return (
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
                  {cls} ({count})
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari siswa atau NISN..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2.5 pr-4 font-semibold">No. PDKT / NISN</th>
                <th className="py-2.5 pr-4 font-semibold">Nama Lengkap</th>
                <th className="py-2.5 pr-4 font-semibold">Kelas</th>
                <th className="py-2.5 pr-4 font-semibold">Jenjang</th>
                <th className="py-2.5 pr-4 font-semibold">L/P</th>
                <th className="py-2.5 font-semibold">Kelurahan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStudents.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="py-2.5 pr-4 font-mono text-xs text-slate-600">
                    {s.nisn || s.noPdkt || s.id}
                  </td>
                  <td className="py-2.5 pr-4 font-semibold text-slate-900">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <StudentAvatar
                        name={s.nama}
                        photoUrl={s.pasFoto}
                        sizeClass="w-9 h-9"
                        textClass="text-[11px]"
                      />
                      <span className="truncate">{s.nama}</span>
                    </div>
                  </td>
                  <td className="py-2.5 pr-4 font-mono font-bold text-slate-900">{s.kelas}</td>
                  <td className="py-2.5 pr-4 text-xs text-slate-700">{s.jenjang}</td>
                  <td className="py-2.5 pr-4 text-xs text-slate-600">{s.jenisKelamin || '-'}</td>
                  <td className="py-2.5 text-xs text-slate-600">{s.kelurahan || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

interface ConnectionSettingsProps {
  config: ConnectionConfig;
  onRefresh: () => Promise<void>;
}

export function ConnectionSettings({ config, onRefresh }: ConnectionSettingsProps) {
  const [spreadsheetId, setSpreadsheetId] = useState(config.spreadsheetId);
  const [supabaseUrl, setSupabaseUrl] = useState(config.supabaseUrl);
  const [supabaseAnonKey, setSupabaseAnonKey] = useState(config.supabaseAnonKey);
  const [sqlScript, setSqlScript] = useState('');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedGas, setCopiedGas] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);


  useEffect(() => {
    fetchConnectionConfig()
      .then((res) => {
        setSqlScript(res.sqlScript);
      })
      .catch(() => {});
  }, [config.spreadsheetId]);

  const handleTestSupabase = async () => {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await testSupabaseCredentials({ supabaseUrl, supabaseAnonKey });
      setStatusMsg({
        ok: res.ok,
        text: res.ok
          ? 'Koneksi Supabase dan seluruh tabel SISTA terverifikasi aktif!'
          : res.error || 'Koneksi gagal.',
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal menguji koneksi.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const updated = await saveConnectionConfig({
        spreadsheetId,
        supabaseUrl,
        supabaseAnonKey,
      });
      setSqlScript(updated.sqlScript);
      await onRefresh();
      setStatusMsg({
        ok: !updated.supabaseError,
        text: updated.supabaseConnected
          ? 'Pengaturan Spreadsheet & Supabase tersimpan dan data berhasil disinkronkan!'
          : updated.supabaseError || 'ID Spreadsheet diperbarui & disinkronkan.',
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCopySql = async () => {
    if (!sqlScript) return;
    await navigator.clipboard.writeText(sqlScript);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  const gasScript = useMemo(
    () => generateGoogleAppsScript(spreadsheetId || config.spreadsheetId),
    [spreadsheetId, config.spreadsheetId]
  );

  const handleCopyGas = async () => {
    await navigator.clipboard.writeText(gasScript);
    setCopiedGas(true);
    setTimeout(() => setCopiedGas(false), 2000);
  };

  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const iframeSnippet = `<iframe src="${originUrl}/?view=bilik" title="Bilik E-Voting SISTA" style="width:100%;min-height:860px;border:0;border-radius:12px;"></iframe>`;

  const handleCopyEmbed = async () => {
    await navigator.clipboard.writeText(iframeSnippet);
    setCopiedEmbed(true);
    setTimeout(() => setCopiedEmbed(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Spreadsheet & Supabase Form */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Pengaturan Koneksi Google Spreadsheet &amp; Supabase
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              Seluruh data warga belajar, tutor, agenda, suara E-Voting, dan penilaian non-akademik bersumber langsung dari koneksi ini.
            </p>
          </div>
          <span
            className={`text-xs font-semibold px-3 py-1.5 rounded-lg border whitespace-nowrap shrink-0 ${
              config.supabaseConnected
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            {config.supabaseConnected
              ? 'Supabase Terhubung'
              : 'Mode Spreadsheet Aktif · Supabase Belum Terhubung'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <div>
            <label
              htmlFor="setting-spreadsheet-id"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1"
            >
              <FileSpreadsheet className="w-4 h-4 text-teal-700" />
              <span>ID Google Spreadsheet Aktif</span>
            </label>
            <input
              id="setting-spreadsheet-id"
              type="text"
              value={spreadsheetId}
              onChange={(e) => setSpreadsheetId(e.target.value)}
              placeholder="1hnVXY-ZoD__91QJD9257nKMpTefeq-n4MMCDNAaza7E"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 focus:border-teal-600 focus:outline-none"
            />
            <p className="text-xs text-slate-500 mt-1">
              Default aktif SISTA: <span className="font-mono">1hnVXY-ZoD__91QJD9257nKMpTefeq-n4MMCDNAaza7E</span>. Pastikan akses berbagi Google Spreadsheet disetel ke "Siapa saja yang memiliki link dapat melihat".
            </p>
            {config.sheetError && (
              <div className="mt-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                {config.sheetError}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div>
              <label
                htmlFor="setting-supabase-url"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1"
              >
                <Database className="w-4 h-4 text-teal-700" />
                <span>Supabase Project URL</span>
              </label>
              <input
                id="setting-supabase-url"
                type="url"
                value={supabaseUrl}
                onChange={(e) => setSupabaseUrl(e.target.value)}
                placeholder="https://xxxxx.supabase.co"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="setting-supabase-key"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1"
              >
                <Server className="w-4 h-4 text-teal-700" />
                <span>Supabase Anon Key</span>
              </label>
              <input
                id="setting-supabase-key"
                type="password"
                value={supabaseAnonKey}
                onChange={(e) => setSupabaseAnonKey(e.target.value)}
                placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {statusMsg && (
          <div
            className={`p-3.5 rounded-lg border text-xs sm:text-sm ${
              statusMsg.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            disabled={testing || !supabaseUrl || !supabaseAnonKey}
            onClick={handleTestSupabase}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
          >
            {testing ? 'Menguji...' : 'Uji Koneksi Supabase'}
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{saving ? 'Menyimpan & Sinkron...' : 'Simpan Pengaturan & Sinkronkan'}</span>
          </button>
        </div>
      </section>


      {/* Google Apps Script (.gs) Auto-Setup Sheet & Header + Web App */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Code2 className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Google Apps Script (.gs) — Buat Sheet &amp; Header Otomatis</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Buka Google Spreadsheet Anda → menu <strong>Ekstensi</strong> → <strong>Apps Script</strong>, tempel kode di bawah, lalu jalankan fungsi <code className="font-mono bg-slate-100 px-1 rounded">setupSheetDanHeaderSISTA</code>. Seluruh tab (<code>SISWA</code>, <code>GURU</code>, <code>KELAS</code>, <code>E_VOTING</code>, <code>HASIL_VOTING_SISTA</code>, <code>Penilaian_Non_Dapodik</code>) &amp; header baris 1 akan dibuat otomatis.
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopyGas}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 shrink-0 cursor-pointer"
          >
            {copiedGas ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            <span>{copiedGas ? 'Apps Script Tersalin' : 'Salin Google Apps Script (.gs)'}</span>
          </button>
        </div>

        <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto max-h-96 overflow-y-auto leading-relaxed">
          {gasScript}
        </pre>
      </section>

      {/* Embed SISTA Helper */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Integrasi ke Aplikasi Utama SISTA (Embed / Iframe)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Gunakan parameter <code className="font-mono bg-slate-100 px-1 rounded">?view=bilik</code> untuk langsung menanamkan Bilik E-Voting tanpa menu admin ke dalam portal SISTA.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyEmbed}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 shrink-0 cursor-pointer"
          >
            {copiedEmbed ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedEmbed ? 'Tersalin' : 'Salin Kode Iframe'}</span>
          </button>
        </div>
        <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto">
          {iframeSnippet}
        </pre>
      </section>

      {/* Supabase SQL Script */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Skrip SQL Pembuatan Tabel Supabase
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Salin skrip SQL di bawah ini, buka <strong>SQL Editor</strong> di proyek Supabase Anda, lalu jalankan (Run) sekali sebelum menghubungkan URL &amp; Anon Key.
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopySql}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 shrink-0 cursor-pointer"
          >
            {copiedSql ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copiedSql ? 'Skrip SQL Tersalin' : 'Salin Skrip SQL'}</span>
          </button>
        </div>

        <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto max-h-96 overflow-y-auto leading-relaxed">
          {sqlScript || 'Memuat skrip SQL...'}
        </pre>
      </section>
    </div>
  );
}
