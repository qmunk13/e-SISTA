import { calculateAssessmentSummary } from '../shared/rubric.ts';
import {
  getJenjangFromKelas,
  type AssessmentRecord,
  type StudentRecord,
  type VoteRecord,
  type VotingAgenda,
} from '../shared/types.ts';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]): void {
  const bom = '\uFEFF';
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportAssessmentsCsv(agenda: VotingAgenda, records: AssessmentRecord[]): void {
  const questions = agenda.questions;
  const aspects = Array.from(new Set(questions.map((q) => q.aspek)));
  const headers = [
    'Waktu',
    'Agenda',
    'Kelas',
    'Jenjang',
    'ID Siswa',
    'Nama Siswa',
    'Nama Penilai',
    'Jumlah Pertanyaan Dinilai',
    'Nilai Rata-Rata',
    'Skala Terdekat (0-100)',
    'Predikat',
    ...aspects.map((a) => `Rata-Rata ${a}`),
    'Catatan Pembinaan',
  ];

  const rows = records.map((rec) => {
    const summary = calculateAssessmentSummary(rec.scores, questions);
    const aspectValues = aspects.map((aspek) => {
      const found = summary.aspectAverages.find((item) => item.aspek === aspek);
      return found ? found.average : '';
    });
    return [
      new Date(rec.createdAt).toLocaleString('id-ID'),
      agenda.judul,
      rec.kelas,
      getJenjangFromKelas(rec.kelas),
      rec.siswaId,
      rec.siswaNama,
      rec.penilaiNama,
      rec.jumlahPertanyaan,
      rec.nilaiRataRata,
      rec.nilaiPredikatAngka,
      rec.predikatLabel,
      ...aspectValues,
      rec.catatanPembinaan,
    ];
  });

  const slug = agenda.judul.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
  downloadCsvFile(`rekap-penilaian-${slug}.csv`, headers, rows);
}

export function exportVotesCsv(agenda: VotingAgenda, votes: VoteRecord[]): void {
  const headers = [
    'Waktu',
    'Agenda',
    'Pemilih',
    'Peran',
    'Kelas',
    'Jenjang',
    'ID Siswa',
    'Pilihan / Opsi',
    'Sikap Kebijakan',
    'Alasan / Masukan',
  ];

  const rows = votes.map((v) => [
    new Date(v.createdAt).toLocaleString('id-ID'),
    agenda.judul,
    v.pemilihNama,
    v.pemilihPeran,
    v.kelas || '-',
    v.kelas ? getJenjangFromKelas(v.kelas) : '-',
    v.siswaId || '-',
    v.optionLabel || '-',
    v.sikap || '-',
    v.alasan || '-',
  ]);

  const slug = agenda.judul.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
  downloadCsvFile(`rekap-evoting-${slug}.csv`, headers, rows);
}

export function exportParticipationCsv(
  agenda: VotingAgenda,
  students: StudentRecord[],
  participatedIds: Set<string>
): void {
  const headers = [
    'Agenda',
    'Kelas',
    'Jenjang',
    'NISN / ID',
    'Nama Siswa',
    'Jenis Kelamin',
    'Kelurahan',
    'Status Partisipasi',
  ];

  const rows = students
    .filter((s) => agenda.targetKelas.includes(s.kelas))
    .map((s) => [
      agenda.judul,
      s.kelas,
      s.jenjang,
      s.nisn || s.id,
      s.nama,
      s.jenisKelamin || '-',
      s.kelurahan || '-',
      participatedIds.has(s.id) ? 'Sudah' : 'Belum',
    ]);

  const slug = agenda.judul.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
  downloadCsvFile(`partisipasi-${slug}.csv`, headers, rows);
}
