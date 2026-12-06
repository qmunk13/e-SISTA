import {
  getJenjangFromKelas,
  normalizeKelasAngka,
  type BillingRecord,
  type CashLedgerRecord,
  type ExpenseRecord,
  type FeeItemRecord,
  type FinanceOverviewPayload,
  type PaymentRecord,
  type SavingsTxRecord,
  type StudentFinanceSummary,
  type StudentRecord,
} from '../src/shared/types.ts';

export interface FinanceStateOverlay {
  addedSavings: SavingsTxRecord[];
  addedPayments: PaymentRecord[];
  addedBillings: BillingRecord[];
  addedExpenses: ExpenseRecord[];
  addedCash: CashLedgerRecord[];
}

function normKey(v: string | undefined): string {
  return String(v ?? '').trim().toLowerCase();
}

function stripLeadingZeros(v: string | undefined): string {
  return String(v ?? '').trim().replace(/^0+/, '');
}

export function buildFinanceOverview(params: {
  students: StudentRecord[];
  feeItems: FeeItemRecord[];
  sheetBillings: BillingRecord[];
  sheetPayments: PaymentRecord[];
  sheetSavings: SavingsTxRecord[];
  sheetCash: CashLedgerRecord[];
  sheetExpenses: ExpenseRecord[];
  overlay: FinanceStateOverlay;
}): FinanceOverviewPayload {
  const {
    students,
    feeItems,
    sheetBillings,
    sheetPayments,
    sheetSavings,
    sheetCash,
    sheetExpenses,
    overlay,
  } = params;

  // Combine payments (sheet + added)
  const allPayments: PaymentRecord[] = [
    ...overlay.addedPayments.map((p) => ({ ...p, source: 'local' as const })),
    ...sheetPayments,
  ];

  // Sum added payments per tagihanId so existing sheet billings update their paid/sisa amounts
  const extraPaidByTagihan = new Map<string, { amount: number; lastDate: string }>();
  for (const p of overlay.addedPayments) {
    if (!p.tagihanId) continue;
    const prev = extraPaidByTagihan.get(p.tagihanId) ?? { amount: 0, lastDate: '' };
    extraPaidByTagihan.set(p.tagihanId, {
      amount: prev.amount + p.nominal,
      lastDate: p.tanggal || prev.lastDate,
    });
  }

  const allBillings: BillingRecord[] = [
    ...overlay.addedBillings.map((b) => {
      const extra = extraPaidByTagihan.get(b.id);
      if (!extra) return { ...b, source: 'local' as const };
      const totalBayar = b.totalBayar + extra.amount;
      const net = Math.max(0, b.nominal - b.diskon);
      const sisaTagihan = Math.max(0, net - totalBayar);
      return {
        ...b,
        totalBayar,
        sisaTagihan,
        status: sisaTagihan <= 0 ? 'LUNAS' : totalBayar > 0 ? 'DICICIL' : 'BELUM LUNAS',
        source: 'local' as const,
      };
    }),
    ...sheetBillings.map((b) => {
      const extra = extraPaidByTagihan.get(b.id);
      if (!extra) return b;
      const totalBayar = b.totalBayar + extra.amount;
      const net = Math.max(0, b.nominal - b.diskon);
      const sisaTagihan = Math.max(0, net - totalBayar);
      return {
        ...b,
        totalBayar,
        sisaTagihan,
        status: sisaTagihan <= 0 ? 'LUNAS' : totalBayar > 0 ? 'DICICIL' : 'BELUM LUNAS',
      };
    }),
  ];

  const allSavings: SavingsTxRecord[] = [
    ...overlay.addedSavings.map((s) => ({ ...s, source: 'local' as const })),
    ...sheetSavings,
  ];

  const allCash: CashLedgerRecord[] = [
    ...overlay.addedCash.map((c) => ({ ...c, source: 'local' as const })),
    ...sheetCash,
  ];

  const allExpenses: ExpenseRecord[] = [
    ...overlay.addedExpenses.map((e) => ({ ...e, source: 'local' as const })),
    ...sheetExpenses,
  ];

  // Index students cleanly for lookup by noPdkt, nisn, id, and name
  const studentMap = new Map<string, StudentFinanceSummary>();
  const keyToStudentId = new Map<string, string>();

  const registerKey = (key: string, canonicalId: string) => {
    const k = normKey(key);
    if (k) keyToStudentId.set(k, canonicalId);
    const noZero = normKey(stripLeadingZeros(key));
    if (noZero) keyToStudentId.set(noZero, canonicalId);
  };

  for (const s of students) {
    const canonicalId = s.noPdkt || s.nisn || s.id;
    studentMap.set(canonicalId, {
      siswaId: canonicalId,
      noPdkt: s.noPdkt,
      nisn: s.nisn,
      nama: s.nama,
      kelas: normalizeKelasAngka(s.kelas) || s.kelas,
      jenjang: s.jenjang,
      pasFoto: s.pasFoto,
      saldoTabungan: 0,
      totalSetor: 0,
      totalTarik: 0,
      lastTabunganDate: '',
      totalTagihan: 0,
      totalTerbayar: 0,
      totalTunggakan: 0,
      jumlahTagihanBelumLunas: 0,
    });
    registerKey(canonicalId, canonicalId);
    registerKey(s.id, canonicalId);
    registerKey(s.noPdkt, canonicalId);
    registerKey(s.nisn, canonicalId);
    registerKey(s.nama, canonicalId);
  }

  const ensureStudentSummary = (
    rawId: string,
    nisn: string,
    nama: string,
    kelas: string
  ): StudentFinanceSummary => {
    const foundId =
      keyToStudentId.get(normKey(rawId)) ||
      keyToStudentId.get(normKey(stripLeadingZeros(rawId))) ||
      keyToStudentId.get(normKey(nisn)) ||
      keyToStudentId.get(normKey(nama));

    if (foundId && studentMap.has(foundId)) {
      return studentMap.get(foundId)!;
    }

    const canonicalId = rawId || nisn || nama || `EXT-${studentMap.size + 1}`;
    const cleanKelas = normalizeKelasAngka(kelas) || kelas || '-';
    const created: StudentFinanceSummary = {
      siswaId: canonicalId,
      noPdkt: rawId,
      nisn,
      nama: nama || canonicalId,
      kelas: cleanKelas,
      jenjang: getJenjangFromKelas(cleanKelas),
      pasFoto: '',
      saldoTabungan: 0,
      totalSetor: 0,
      totalTarik: 0,
      lastTabunganDate: '',
      totalTagihan: 0,
      totalTerbayar: 0,
      totalTunggakan: 0,
      jumlahTagihanBelumLunas: 0,
    };
    studentMap.set(canonicalId, created);
    registerKey(canonicalId, canonicalId);
    if (nama) registerKey(nama, canonicalId);
    return created;
  };

  // Aggregate savings (sheet + local). Keep running Setor/Tarik & latest Saldo
  // First process sheet savings in chronological order, then local overlay chronologically
  const sheetSavingsChrono = [...sheetSavings];
  const localSavingsChrono = [...overlay.addedSavings].reverse();

  for (const tx of [...sheetSavingsChrono, ...localSavingsChrono]) {
    if (tx.status && tx.status.toUpperCase() === 'BATAL') continue;
    const summary = ensureStudentSummary(tx.siswaId, tx.nisn, tx.namaSiswa, tx.kelas);
    if (tx.jenis === 'SETOR') {
      const amt = tx.debit || tx.kredit;
      summary.totalSetor += amt;
      summary.saldoTabungan = tx.saldoAkhir > 0 || tx.source === 'sheet'
        ? (tx.saldoAkhir || summary.saldoTabungan + amt)
        : summary.saldoTabungan + amt;
    } else {
      const amt = tx.kredit || tx.debit;
      summary.totalTarik += amt;
      summary.saldoTabungan = tx.source === 'sheet' && tx.saldoAkhir >= 0
        ? tx.saldoAkhir
        : Math.max(0, summary.saldoTabungan - amt);
    }
    if (tx.tanggal && tx.tanggal > summary.lastTabunganDate) {
      summary.lastTabunganDate = tx.tanggal;
    }
  }

  // Re-adjust local savings accurately on top of sheet latest balance
  // Because some sheets have mixed chronological order, compute saldoTabungan cleanly from Setor - Tarik if saldoAkhir wasn't monotonic, OR trust Setor - Tarik:
  for (const summary of studentMap.values()) {
    const computed = Math.max(0, summary.totalSetor - summary.totalTarik);
    // Use Setor - Tarik when both totals exist cleanly
    if (summary.totalSetor > 0 || summary.totalTarik > 0) {
      summary.saldoTabungan = computed;
    }
  }

  // Aggregate billings per student
  for (const b of allBillings) {
    const summary = ensureStudentSummary(b.noPdkt, '', b.namaSiswa, b.kelas);
    const net = Math.max(0, b.nominal - b.diskon);
    summary.totalTagihan += net;
    summary.totalTerbayar += b.totalBayar;
    summary.totalTunggakan += b.sisaTagihan;
    if (b.sisaTagihan > 0 && b.status.toUpperCase() !== 'LUNAS') {
      summary.jumlahTagihanBelumLunas += 1;
    }
  }

  // Only include active SISTA students OR those with non-zero balances/billings
  const activeStudentKeys = new Set(students.map((s) => s.noPdkt || s.nisn || s.id));
  const studentSummaries = Array.from(studentMap.values())
    .filter(
      (s) =>
        activeStudentKeys.has(s.siswaId) ||
        s.saldoTabungan > 0 ||
        s.totalTunggakan > 0
    )
    .sort((a, b) => {
      const ka = Number.parseInt(a.kelas, 10) || 99;
      const kb = Number.parseInt(b.kelas, 10) || 99;
      if (ka !== kb) return ka - kb;
      return a.nama.localeCompare(b.nama, 'id');
    });

  let totalSaldoTabungan = 0;
  let totalSetorTabungan = 0;
  let totalTarikTabungan = 0;
  let totalPenabungAktif = 0;
  for (const s of studentSummaries) {
    totalSaldoTabungan += s.saldoTabungan;
    totalSetorTabungan += s.totalSetor;
    totalTarikTabungan += s.totalTarik;
    if (s.saldoTabungan > 0) totalPenabungAktif += 1;
  }

  let totalTagihanNominal = 0;
  let totalTerbayarNominal = 0;
  let totalTunggakanNominal = 0;
  let jumlahTagihanBelumLunas = 0;
  for (const b of allBillings) {
    totalTagihanNominal += Math.max(0, b.nominal - b.diskon);
    totalTerbayarNominal += b.totalBayar;
    totalTunggakanNominal += b.sisaTagihan;
    if (b.sisaTagihan > 0 && b.status.toUpperCase() !== 'LUNAS') {
      jumlahTagihanBelumLunas += 1;
    }
  }

  let totalKasMasuk = 0;
  let totalKasKeluar = 0;
  for (const c of allCash) {
    if (c.jenis === 'MASUK') totalKasMasuk += c.masuk || c.nominal;
    else totalKasKeluar += c.keluar || c.nominal;
  }

  let totalPengeluaran = 0;
  for (const e of allExpenses) {
    totalPengeluaran += e.nominal;
  }

  return {
    summary: {
      totalSaldoTabungan,
      totalSetorTabungan,
      totalTarikTabungan,
      totalPenabungAktif,
      totalTagihanNominal,
      totalTerbayarNominal,
      totalTunggakanNominal,
      jumlahTagihanBelumLunas,
      totalKasMasuk,
      totalKasKeluar,
      saldoKasBersih: totalKasMasuk - totalKasKeluar,
      totalPengeluaran,
    },
    studentSummaries,
    feeItems,
    billings: allBillings.slice(0, 600),
    payments: allPayments.slice(0, 600),
    savings: allSavings.slice(0, 600),
    cashLedger: allCash.slice(0, 600),
    expenses: allExpenses.slice(0, 300),
  };
}
