import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Landmark,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import {
  fetchFinanceOverview,
  postBillingPayment,
  postExpenseTransaction,
  postNewBilling,
  postSavingsTransaction,
} from '../../lib/api.ts';
import {
  ALL_CLASS_NUMBERS,
  type BillingRecord,
  type FinanceOverviewPayload,
  type StudentFinanceSummary,
} from '../../shared/types.ts';
import { StudentAvatar } from '../StudentAvatar.tsx';

type FinanceSubTab = 'rekap_siswa' | 'tagihan' | 'tabungan' | 'kas_pengeluaran';

function formatRp(amount: number): string {
  return `Rp ${Math.round(amount || 0).toLocaleString('id-ID')}`;
}

export function FinanceManager() {
  const [data, setData] = useState<FinanceOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [subTab, setSubTab] = useState<FinanceSubTab>('rekap_siswa');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [billingStatusFilter, setBillingStatusFilter] = useState<'ALL' | 'UNPAID' | 'LUNAS'>('ALL');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');

  // Modals
  const [savingsModal, setSavingsModal] = useState<{
    student: StudentFinanceSummary;
    jenis: 'SETOR' | 'TARIK';
  } | null>(null);
  const [savingsNominal, setSavingsNominal] = useState('');
  const [savingsNote, setSavingsNote] = useState('');

  const [payModal, setPayModal] = useState<BillingRecord | null>(null);
  const [payNominal, setPayNominal] = useState('');
  const [payMethod, setPayMethod] = useState<'TUNAI' | 'TRANSFER' | 'TABUNGAN'>('TUNAI');
  const [payNote, setPayNote] = useState('');

  const [newBillOpen, setNewBillOpen] = useState(false);
  const [billSiswaId, setBillSiswaId] = useState('');
  const [billFeeCode, setBillFeeCode] = useState('');
  const [billNama, setBillNama] = useState('');
  const [billNominal, setBillNominal] = useState('');
  const [billDiskon, setBillDiskon] = useState('0');
  const [billKet, setBillKet] = useState('');

  const [expenseOpen, setExpenseOpen] = useState(false);
  const [expKategori, setExpKategori] = useState('Operasional');
  const [expNama, setExpNama] = useState('');
  const [expNominal, setExpNominal] = useState('');
  const [expPenerima, setExpPenerima] = useState('');
  const [expMetode, setExpMetode] = useState('TUNAI');
  const [expKet, setExpKet] = useState('');

  const [submitting, setSubmitting] = useState(false);

  const loadFinance = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await fetchFinanceOverview();
      setData(payload);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data keuangan & tabungan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFinance();
  }, [loadFinance]);

  const term = search.trim().toLowerCase();

  const filteredStudents = useMemo(() => {
    if (!data) return [];
    return data.studentSummaries
      .filter((s) => (classFilter === 'ALL' ? true : s.kelas === classFilter))
      .filter((s) =>
        term
          ? s.nama.toLowerCase().includes(term) ||
            s.nisn.toLowerCase().includes(term) ||
            s.noPdkt.toLowerCase().includes(term)
          : true
      );
  }, [data, classFilter, term]);

  const filteredBillings = useMemo(() => {
    if (!data) return [];
    return data.billings
      .filter((b) => (classFilter === 'ALL' ? true : b.kelas === classFilter))
      .filter((b) => {
        if (billingStatusFilter === 'UNPAID') return b.sisaTagihan > 0;
        if (billingStatusFilter === 'LUNAS') return b.sisaTagihan <= 0;
        return true;
      })
      .filter((b) =>
        term
          ? b.namaSiswa.toLowerCase().includes(term) ||
            b.namaBiaya.toLowerCase().includes(term) ||
            b.id.toLowerCase().includes(term)
          : true
      );
  }, [data, classFilter, billingStatusFilter, term]);

  const filteredSavings = useMemo(() => {
    if (!data) return [];
    return data.savings
      .filter((tx) => (classFilter === 'ALL' ? true : tx.kelas === classFilter))
      .filter((tx) =>
        term
          ? tx.namaSiswa.toLowerCase().includes(term) ||
            tx.keterangan.toLowerCase().includes(term) ||
            tx.id.toLowerCase().includes(term)
          : true
      );
  }, [data, classFilter, term]);

  const filteredCash = useMemo(() => {
    if (!data) return [];
    return data.cashLedger.filter((c) =>
      term
        ? c.keterangan.toLowerCase().includes(term) ||
          c.kategori.toLowerCase().includes(term) ||
          c.id.toLowerCase().includes(term)
        : true
    );
  }, [data, term]);

  const handleSavingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!savingsModal) return;
    setSubmitting(true);
    try {
      const res = await postSavingsTransaction({
        siswaId: savingsModal.student.siswaId,
        jenis: savingsModal.jenis,
        nominal: Number(savingsNominal),
        keterangan: savingsNote,
      });
      setNotice(
        `Transaksi ${res.tx.jenis} tabungan ${res.tx.namaSiswa} sebesar ${formatRp(
          res.tx.jenis === 'SETOR' ? res.tx.debit : res.tx.kredit
        )} berhasil dicatat.`
      );
      setSavingsModal(null);
      setSavingsNominal('');
      setSavingsNote('');
      await loadFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan transaksi tabungan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModal) return;
    setSubmitting(true);
    try {
      const res = await postBillingPayment({
        tagihanId: payModal.id,
        nominal: Number(payNominal),
        metodePembayaran: payMethod,
        catatan: payNote,
      });
      setNotice(
        `Pembayaran ${formatRp(res.payment.nominal)} untuk ${payModal.namaSiswa} berhasil dicatat (${payMethod}).`
      );
      setPayModal(null);
      setPayNominal('');
      setPayNote('');
      await loadFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencatat pembayaran.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleNewBillSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await postNewBilling({
        siswaId: billSiswaId,
        kodeBiaya: billFeeCode || 'CUSTOM',
        namaBiaya: billNama,
        nominal: Number(billNominal),
        diskon: Number(billDiskon || 0),
        keterangan: billKet,
      });
      setNotice(`Tagihan "${res.billing.namaBiaya}" untuk ${res.billing.namaSiswa} berhasil dibuat.`);
      setNewBillOpen(false);
      setBillNama('');
      setBillNominal('');
      setBillDiskon('0');
      setBillKet('');
      await loadFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat tagihan baru.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExpenseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await postExpenseTransaction({
        kategori: expKategori,
        namaPengeluaran: expNama,
        nominal: Number(expNominal),
        penerima: expPenerima,
        metodePembayaran: expMetode,
        keterangan: expKet,
      });
      setNotice(`Pengeluaran "${res.expense.namaPengeluaran}" (${formatRp(res.expense.nominal)}) tercatat.`);
      setExpenseOpen(false);
      setExpNama('');
      setExpNominal('');
      setExpPenerima('');
      setExpKet('');
      await loadFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencatat pengeluaran.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportExcel = () => {
    if (!data) return;
    const wb = XLSX.utils.book_new();
    const sRows = data.studentSummaries.map((s) => ({
      NoPDKT: s.noPdkt || s.siswaId,
      NISN: s.nisn,
      NamaSiswa: s.nama,
      Kelas: s.kelas,
      Jenjang: s.jenjang,
      SaldoTabungan: s.saldoTabungan,
      TotalTagihan: s.totalTagihan,
      TotalTerbayar: s.totalTerbayar,
      SisaTunggakan: s.totalTunggakan,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sRows), 'Rekap_Siswa');

    const bRows = data.billings.map((b) => ({
      TagihanID: b.id,
      NamaSiswa: b.namaSiswa,
      Kelas: b.kelas,
      NamaBiaya: b.namaBiaya,
      Nominal: b.nominal,
      Diskon: b.diskon,
      TotalBayar: b.totalBayar,
      SisaTagihan: b.sisaTagihan,
      Status: b.status,
      TanggalTagihan: b.tanggalTagihan,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(bRows), 'Tagihan');
    XLSX.writeFile(wb, `Keuangan_Tabungan_SISTA_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
        <RefreshCw className="w-6 h-6 text-teal-700 animate-spin mx-auto" />
        <div className="text-sm font-semibold text-slate-800">
          Memuat data Keuangan, Tagihan &amp; Tabungan dari Spreadsheet...
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">
            Keuangan, Tagihan &amp; Tabungan Warga Belajar
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Bersumber langsung dari tab <code className="font-mono bg-slate-100 px-1 rounded">TABUNGAN</code>, <code className="font-mono bg-slate-100 px-1 rounded">TAGIHAN</code>, <code className="font-mono bg-slate-100 px-1 rounded">PEMBAYARAN</code>, dan <code className="font-mono bg-slate-100 px-1 rounded">KAS</code> Google Spreadsheet SISTA.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (!billSiswaId && data?.studentSummaries[0]) {
                setBillSiswaId(data.studentSummaries[0].siswaId);
              }
              setNewBillOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Tagihan</span>
          </button>

          <button
            type="button"
            onClick={() => setExpenseOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            <ArrowUpRight className="w-4 h-4 text-rose-600" />
            <span>Catat Pengeluaran</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-4 h-4 text-emerald-700" />
            <span>Export Excel</span>
          </button>

          <button
            type="button"
            onClick={loadFinance}
            title="Muat ulang data keuangan"
            className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </section>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-900 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="text-red-700 font-bold cursor-pointer">
            Tutup
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="text-emerald-700 font-bold cursor-pointer">
            Tutup
          </button>
        </div>
      )}

      {/* KPI Cards */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Total Saldo Tabungan</span>
              <Wallet className="w-4 h-4 text-teal-700" />
            </div>
            <div className="text-xl font-extrabold text-slate-900 font-mono">
              {formatRp(data.summary.totalSaldoTabungan)}
            </div>
            <div className="text-[11px] text-slate-500">
              {data.summary.totalPenabungAktif} warga belajar memiliki saldo
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Tagihan Terbayar</span>
              <ArrowDownLeft className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="text-xl font-extrabold text-emerald-800 font-mono">
              {formatRp(data.summary.totalTerbayarNominal)}
            </div>
            <div className="text-[11px] text-slate-500">
              Dari total tagihan {formatRp(data.summary.totalTagihanNominal)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Sisa Tunggakan</span>
              <Receipt className="w-4 h-4 text-amber-600" />
            </div>
            <div className="text-xl font-extrabold text-amber-700 font-mono">
              {formatRp(data.summary.totalTunggakanNominal)}
            </div>
            <div className="text-[11px] text-slate-500">
              {data.summary.jumlahTagihanBelumLunas} item tagihan belum lunas
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Arus Kas SISTA</span>
              <Landmark className="w-4 h-4 text-slate-700" />
            </div>
            <div className="text-xl font-extrabold text-slate-900 font-mono">
              {formatRp(data.summary.saldoKasBersih)}
            </div>
            <div className="text-[11px] text-slate-500">
              Masuk {formatRp(data.summary.totalKasMasuk)} · Keluar {formatRp(data.summary.totalKasKeluar)}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tabs & Filters */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['rekap_siswa', 'Saldo & Tagihan Siswa'],
                ['tagihan', 'Daftar Tagihan'],
                ['tabungan', 'Mutasi Tabungan'],
                ['kas_pengeluaran', 'Buku Kas & Pengeluaran'],
              ] as Array<[FinanceSubTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  subTab === id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, NISN, biaya..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm"
            />
          </div>
        </div>

        {/* Numeric Class Filter */}
        {subTab !== 'kas_pengeluaran' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setClassFilter('ALL')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  classFilter === 'ALL'
                    ? 'bg-teal-700 text-white'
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
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono font-semibold cursor-pointer ${
                    classFilter === cls
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cls}
                </button>
              ))}
            </div>

            {subTab === 'tagihan' && (
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ['ALL', 'Semua Status'],
                    ['UNPAID', 'Belum Lunas'],
                    ['LUNAS', 'Lunas'],
                  ] as const
                ).map(([st, lbl]) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setBillingStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      billingStatusFilter === st
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 1: Student Finance & Savings Summary */}
        {subTab === 'rekap_siswa' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-4 font-semibold">Warga Belajar</th>
                  <th className="py-2.5 pr-4 font-semibold">Kelas</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Saldo Tabungan</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Total Tagihan</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Sisa Tunggakan</th>
                  <th className="py-2.5 font-semibold text-right">Aksi Cepat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.slice(0, 120).map((s) => (
                  <tr key={s.siswaId} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4">
                      <div className="flex items-center gap-2.5">
                        <StudentAvatar
                          name={s.nama}
                          photoUrl={s.pasFoto}
                          sizeClass="w-8 h-8"
                          textClass="text-[10px]"
                        />
                        <div>
                          <div className="font-semibold text-slate-900">{s.nama}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {s.nisn || s.noPdkt || s.siswaId}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 font-mono font-bold text-slate-800">
                      {s.kelas} <span className="text-[11px] font-sans font-normal text-slate-500">({s.jenjang})</span>
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono font-bold text-teal-800">
                      {formatRp(s.saldoTabungan)}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-slate-700">
                      {formatRp(s.totalTagihan)}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono font-semibold">
                      <span className={s.totalTunggakan > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                        {s.totalTunggakan > 0 ? formatRp(s.totalTunggakan) : 'Lunas'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => setSavingsModal({ student: s, jenis: 'SETOR' })}
                        className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 text-xs font-semibold hover:bg-teal-100 cursor-pointer"
                      >
                        + Setor
                      </button>
                      <button
                        type="button"
                        disabled={s.saldoTabungan <= 0}
                        onClick={() => setSavingsModal({ student: s, jenis: 'TARIK' })}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold hover:bg-slate-200 disabled:opacity-40 cursor-pointer"
                      >
                        Tarik
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 2: Billings */}
        {subTab === 'tagihan' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">Siswa / Kelas</th>
                  <th className="py-2.5 pr-3 font-semibold">Nama Biaya</th>
                  <th className="py-2.5 pr-3 font-semibold text-right">Nominal</th>
                  <th className="py-2.5 pr-3 font-semibold text-right">Terbayar</th>
                  <th className="py-2.5 pr-3 font-semibold text-right">Sisa</th>
                  <th className="py-2.5 pr-3 font-semibold">Status</th>
                  <th className="py-2.5 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBillings.slice(0, 120).map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-900">{b.namaSiswa}</div>
                      <div className="text-[11px] text-slate-500">
                        Kelas {b.kelas} · <span className="font-mono">{b.id}</span>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="text-slate-900">{b.namaBiaya}</div>
                      <div className="text-[11px] text-slate-500">
                        {b.tahunAjaran} {b.semester}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">{formatRp(b.nominal - b.diskon)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-emerald-700">{formatRp(b.totalBayar)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-amber-700">
                      {formatRp(b.sisaTagihan)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${
                          b.sisaTagihan <= 0
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      {b.sisaTagihan > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setPayModal(b);
                            setPayNominal(String(b.sisaTagihan));
                          }}
                          className="px-3 py-1 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                        >
                          Bayar
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Selesai</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 3: Savings Ledger */}
        {subTab === 'tabungan' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">Tanggal</th>
                  <th className="py-2.5 pr-3 font-semibold">Siswa</th>
                  <th className="py-2.5 pr-3 font-semibold">Jenis</th>
                  <th className="py-2.5 pr-3 font-semibold text-right">Nominal</th>
                  <th className="py-2.5 pr-3 font-semibold text-right">Saldo Akhir</th>
                  <th className="py-2.5 font-semibold">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSavings.slice(0, 120).map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 font-mono text-xs text-slate-600">{tx.tanggal}</td>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-900">{tx.namaSiswa}</div>
                      <div className="text-[11px] text-slate-500">Kelas {tx.kelas}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${
                          tx.jenis === 'SETOR'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-rose-50 text-rose-800 border border-rose-200'
                        }`}
                      >
                        {tx.jenis}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold">
                      {formatRp(tx.jenis === 'SETOR' ? tx.debit : tx.kredit)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-teal-800">
                      {formatRp(tx.saldoAkhir)}
                    </td>
                    <td className="py-2.5 text-xs text-slate-600">{tx.keterangan || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 4: Cash & Expenses */}
        {subTab === 'kas_pengeluaran' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">Tanggal</th>
                  <th className="py-2.5 pr-3 font-semibold">Kategori</th>
                  <th className="py-2.5 pr-3 font-semibold">Jenis</th>
                  <th className="py-2.5 pr-3 font-semibold text-right">Nominal</th>
                  <th className="py-2.5 pr-3 font-semibold">Keterangan</th>
                  <th className="py-2.5 font-semibold">Petugas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCash.slice(0, 120).map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 font-mono text-xs text-slate-600">{c.tanggal}</td>
                    <td className="py-2.5 pr-3 font-semibold text-slate-800">{c.kategori || '-'}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${
                          c.jenis === 'MASUK'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-rose-50 text-rose-800 border border-rose-200'
                        }`}
                      >
                        {c.jenis}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold">
                      {formatRp(c.nominal)}
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-700">{c.keterangan}</td>
                    <td className="py-2.5 text-xs text-slate-500">{c.petugas || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal: Setor / Tarik Tabungan */}
      {savingsModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavingsSubmit}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {savingsModal.jenis === 'SETOR' ? 'Setor Tabungan Siswa' : 'Tarik Tabungan Siswa'}
              </h3>
              <button
                type="button"
                onClick={() => setSavingsModal(null)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="font-bold text-slate-900">{savingsModal.student.nama}</div>
              <div className="text-slate-600">
                Kelas {savingsModal.student.kelas} · Saldo saat ini:{' '}
                <strong className="font-mono text-teal-800">
                  {formatRp(savingsModal.student.saldoTabungan)}
                </strong>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal (Rp)</label>
              <input
                type="number"
                min={500}
                step={500}
                required
                value={savingsNominal}
                onChange={(e) => setSavingsNominal(e.target.value)}
                placeholder="Contoh: 20000"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan</label>
              <input
                type="text"
                value={savingsNote}
                onChange={(e) => setSavingsNote(e.target.value)}
                placeholder={savingsModal.jenis === 'SETOR' ? 'Nabung harian' : 'Penarikan tabungan'}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSavingsModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Menyimpan...' : 'Simpan Transaksi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Bayar Tagihan */}
      {payModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handlePaymentSubmit}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Pembayaran Tagihan</h3>
              <button type="button" onClick={() => setPayModal(null)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="font-bold text-slate-900">
                {payModal.namaSiswa} (Kelas {payModal.kelas})
              </div>
              <div className="text-slate-600">{payModal.namaBiaya}</div>
              <div className="text-amber-800 font-semibold font-mono">
                Sisa Tagihan: {formatRp(payModal.sisaTagihan)}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal Bayar</label>
              <input
                type="number"
                min={1000}
                max={payModal.sisaTagihan}
                required
                value={payNominal}
                onChange={(e) => setPayNominal(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Metode Pembayaran</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as 'TUNAI' | 'TRANSFER' | 'TABUNGAN')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="TUNAI">Tunai</option>
                <option value="TRANSFER">Transfer Bank / QRIS</option>
                <option value="TABUNGAN">Potong Saldo Tabungan Siswa</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="Catatan pembayaran..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Memproses...' : 'Catat Pembayaran'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Buat Tagihan Baru */}
      {newBillOpen && data && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleNewBillSubmit}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Buat Tagihan Siswa Baru</h3>
              <button type="button" onClick={() => setNewBillOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Pilih Warga Belajar</label>
              <select
                required
                value={billSiswaId}
                onChange={(e) => setBillSiswaId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">-- Pilih Siswa --</option>
                {data.studentSummaries.map((s) => (
                  <option key={s.siswaId} value={s.siswaId}>
                    Kelas {s.kelas} - {s.nama}
                  </option>
                ))}
              </select>
            </div>
            {data.feeItems.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pilih Master Biaya (Opsional)
                </label>
                <select
                  value={billFeeCode}
                  onChange={(e) => {
                    const code = e.target.value;
                    setBillFeeCode(code);
                    const found = data.feeItems.find((f) => f.kodeBiaya === code);
                    if (found) {
                      setBillNama(found.namaBiaya);
                      setBillNominal(String(found.nominal));
                    }
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">-- Input Manual --</option>
                  {data.feeItems.map((f) => (
                    <option key={f.id} value={f.kodeBiaya}>
                      {f.namaBiaya} ({formatRp(f.nominal)})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Biaya / Tagihan</label>
              <input
                type="text"
                required
                value={billNama}
                onChange={(e) => setBillNama(e.target.value)}
                placeholder="Contoh: Buku Modul Kelas 8"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal (Rp)</label>
                <input
                  type="number"
                  min={1000}
                  required
                  value={billNominal}
                  onChange={(e) => setBillNominal(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Diskon (Rp)</label>
                <input
                  type="number"
                  min={0}
                  value={billDiskon}
                  onChange={(e) => setBillDiskon(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan</label>
              <input
                type="text"
                value={billKet}
                onChange={(e) => setBillKet(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setNewBillOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={submitting} className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer">
                {submitting ? 'Menyimpan...' : 'Simpan Tagihan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Pengeluaran Kas */}
      {expenseOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleExpenseSubmit}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Catat Pengeluaran Kas Rombel</h3>
              <button type="button" onClick={() => setExpenseOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori</label>
                <select
                  value={expKategori}
                  onChange={(e) => setExpKategori(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="Operasional">Operasional</option>
                  <option value="ATK & Modul">ATK &amp; Modul</option>
                  <option value="Konsumsi Kegiatan">Konsumsi Kegiatan</option>
                  <option value="Honor Tutor">Honor Tutor</option>
                  <option value="Sarpras">Sarpras</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Metode</label>
                <select
                  value={expMetode}
                  onChange={(e) => setExpMetode(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="TUNAI">Tunai</option>
                  <option value="TRANSFER">Transfer</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Pengeluaran</label>
              <input
                type="text"
                required
                value={expNama}
                onChange={(e) => setExpNama(e.target.value)}
                placeholder="Contoh: Cetak Soal Ujian"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal (Rp)</label>
                <input
                  type="number"
                  min={500}
                  required
                  value={expNominal}
                  onChange={(e) => setExpNominal(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Penerima</label>
                <input
                  type="text"
                  value={expPenerima}
                  onChange={(e) => setExpPenerima(e.target.value)}
                  placeholder="Nama toko / penerima"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan</label>
              <input
                type="text"
                value={expKet}
                onChange={(e) => setExpKet(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setExpenseOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={submitting} className="px-4 py-2 rounded-xl bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 cursor-pointer">
                {submitting ? 'Menyimpan...' : 'Catat Pengeluaran'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
