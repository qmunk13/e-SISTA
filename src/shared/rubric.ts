import type { AssessmentQuestion } from './types.ts';

export interface PredikatLevel {
  score: number;
  label: string;
  tone: 'critical' | 'warning' | 'neutral' | 'positive' | 'excellent';
}

export const PREDIKAT_SCALE: readonly PredikatLevel[] = [
  { score: 0, label: 'Sangat Perlu Belajar', tone: 'critical' },
  { score: 5, label: 'Perlu Banyak Belajar', tone: 'critical' },
  { score: 10, label: 'Perlu Belajar', tone: 'critical' },
  { score: 15, label: 'Sangat Perlu Bimbingan', tone: 'critical' },
  { score: 20, label: 'Perlu Banyak Bimbingan', tone: 'critical' },
  { score: 25, label: 'Perlu Bimbingan', tone: 'critical' },
  { score: 30, label: 'Sangat Kurang Sekali', tone: 'warning' },
  { score: 35, label: 'Kurang Sekali', tone: 'warning' },
  { score: 40, label: 'Kurang', tone: 'warning' },
  { score: 45, label: 'Agak Kurang', tone: 'warning' },
  { score: 50, label: 'Hampir Cukup', tone: 'warning' },
  { score: 55, label: 'Cukup Minimal', tone: 'neutral' },
  { score: 60, label: 'Cukup', tone: 'neutral' },
  { score: 65, label: 'Cukup Baik', tone: 'neutral' },
  { score: 70, label: 'Baik', tone: 'positive' },
  { score: 75, label: 'Sangat Baik', tone: 'positive' },
  { score: 80, label: 'Memuaskan', tone: 'positive' },
  { score: 85, label: 'Sangat Memuaskan', tone: 'excellent' },
  { score: 90, label: 'Istimewa', tone: 'excellent' },
  { score: 95, label: 'Sempurna', tone: 'excellent' },
  { score: 100, label: 'Sangat Sempurna', tone: 'excellent' },
] as const;

export const SCORE_STEPS: readonly number[] = PREDIKAT_SCALE.map((item) => item.score);

export function getNearestPredikat(rawScore: number): PredikatLevel {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(rawScore) ? rawScore : 0));
  const nearestStep = Math.round(clamped / 5) * 5;
  const found = PREDIKAT_SCALE.find((item) => item.score === nearestStep);
  return found ?? PREDIKAT_SCALE[0];
}

export function calculateAssessmentSummary(
  scores: Record<string, number>,
  activeQuestions: AssessmentQuestion[]
): {
  answeredCount: number;
  totalQuestions: number;
  average: number;
  predikat: PredikatLevel;
  aspectAverages: Array<{ aspek: string; average: number; predikat: PredikatLevel; count: number }>;
} {
  const activeList = activeQuestions.filter((q) => q.aktif);
  const values: number[] = [];
  const aspectBuckets = new Map<string, number[]>();

  for (const q of activeList) {
    const val = scores[String(q.nomor)] ?? scores[q.id];
    if (typeof val === 'number' && Number.isFinite(val)) {
      values.push(val);
      const list = aspectBuckets.get(q.aspek) ?? [];
      list.push(val);
      aspectBuckets.set(q.aspek, list);
    }
  }

  const average =
    values.length > 0
      ? Number((values.reduce((acc, v) => acc + v, 0) / values.length).toFixed(2))
      : 0;
  const predikat = getNearestPredikat(average);

  const aspectAverages: Array<{ aspek: string; average: number; predikat: PredikatLevel; count: number }> = [];
  const orderedAspects = Array.from(new Set(activeList.map((q) => q.aspek)));
  for (const aspek of orderedAspects) {
    const bucket = aspectBuckets.get(aspek) ?? [];
    const avg =
      bucket.length > 0
        ? Number((bucket.reduce((acc, v) => acc + v, 0) / bucket.length).toFixed(2))
        : 0;
    aspectAverages.push({
      aspek,
      average: avg,
      predikat: getNearestPredikat(avg),
      count: bucket.length,
    });
  }

  return {
    answeredCount: values.length,
    totalQuestions: activeList.length,
    average,
    predikat,
    aspectAverages,
  };
}

export const ASSESSMENT_ASPECTS = [
  'Kedisiplinan',
  'Sikap & Perilaku',
  'Partisipasi',
  'Komitmen',
  'Kemandirian',
  'Interaksi Sosial',
  'Perkembangan & Potensi',
] as const;

export const DEFAULT_30_QUESTIONS: ReadonlyArray<{
  nomor: number;
  aspek: string;
  pertanyaan: string;
}> = [
  // 1. Kedisiplinan (1-4)
  { nomor: 1, aspek: 'Kedisiplinan', pertanyaan: 'Kehadiran dan ketepatan waktu mengikuti kegiatan belajar di rombel' },
  { nomor: 2, aspek: 'Kedisiplinan', pertanyaan: 'Kepatuhan terhadap tata tertib dan kesepakatan bersama' },
  { nomor: 3, aspek: 'Kedisiplinan', pertanyaan: 'Kerapian berpakaian serta kesiapan membawa perlengkapan belajar' },
  { nomor: 4, aspek: 'Kedisiplinan', pertanyaan: 'Konsistensi menyelesaikan dan mengumpulkan tugas tepat waktu' },

  // 2. Sikap & Perilaku (5-9)
  { nomor: 5, aspek: 'Sikap & Perilaku', pertanyaan: 'Kesantunan bertutur kata kepada tutor, pengurus, dan sesama warga belajar' },
  { nomor: 6, aspek: 'Sikap & Perilaku', pertanyaan: 'Sikap hormat serta menghargai perbedaan pendapat dan latar belakang' },
  { nomor: 7, aspek: 'Sikap & Perilaku', pertanyaan: 'Kejujuran dalam belajar, berkarya, dan menyampaikan informasi' },
  { nomor: 8, aspek: 'Sikap & Perilaku', pertanyaan: 'Pengendalian emosi dan ketenangan saat menghadapi persoalan' },
  { nomor: 9, aspek: 'Sikap & Perilaku', pertanyaan: 'Kepedulian menjaga kebersihan, ketertiban, dan fasilitas belajar' },

  // 3. Partisipasi (10-13)
  { nomor: 10, aspek: 'Partisipasi', pertanyaan: 'Keaktifan bertanya, menyampaikan pendapat, dan berdiskusi' },
  { nomor: 11, aspek: 'Partisipasi', pertanyaan: 'Keterlibatan aktif dalam kegiatan praktik, proyek, dan kerja kelompok' },
  { nomor: 12, aspek: 'Partisipasi', pertanyaan: 'Partisipasi dalam kegiatan sosial atau agenda Karang Taruna Kecamatan Tambora' },
  { nomor: 13, aspek: 'Partisipasi', pertanyaan: 'Antusiasme mengikuti pembinaan karakter, literasi, atau pelatihan keterampilan' },

  // 4. Komitmen (14-17)
  { nomor: 14, aspek: 'Komitmen', pertanyaan: 'Kesungguhan dan ketekunan mengikuti proses belajar hingga tuntas' },
  { nomor: 15, aspek: 'Komitmen', pertanyaan: 'Tanggung jawab terhadap peran atau amanah yang diberikan di rombel' },
  { nomor: 16, aspek: 'Komitmen', pertanyaan: 'Kesediaan memperbaiki kekurangan setelah menerima masukan tutor' },
  { nomor: 17, aspek: 'Komitmen', pertanyaan: 'Daya juang dan ketahanan menghadapi tantangan belajar maupun kesibukan pribadi' },

  // 5. Kemandirian (18-21)
  { nomor: 18, aspek: 'Kemandirian', pertanyaan: 'Inisiatif belajar mandiri tanpa harus selalu diingatkan' },
  { nomor: 19, aspek: 'Kemandirian', pertanyaan: 'Kemampuan mengatur waktu antara belajar, bekerja, dan keluarga' },
  { nomor: 20, aspek: 'Kemandirian', pertanyaan: 'Keberanian mengambil keputusan positif dan bertanggung jawab atas pilihan' },
  { nomor: 21, aspek: 'Kemandirian', pertanyaan: 'Kecakapan memanfaatkan sumber belajar dan informasi secara produktif' },

  // 6. Interaksi Sosial (22-25)
  { nomor: 22, aspek: 'Interaksi Sosial', pertanyaan: 'Kemampuan bekerja sama dan berbagi peran secara harmonis dengan teman' },
  { nomor: 23, aspek: 'Interaksi Sosial', pertanyaan: 'Empati dan kesediaan membantu rekan belajar yang mengalami kesulitan' },
  { nomor: 24, aspek: 'Interaksi Sosial', pertanyaan: 'Kemampuan berkomunikasi secara jelas, terbuka, dan konstruktif' },
  { nomor: 25, aspek: 'Interaksi Sosial', pertanyaan: 'Kontribusi menciptakan suasana rombel yang aman, inklusif, dan saling mendukung' },

  // 7. Perkembangan & Potensi (26-30)
  { nomor: 26, aspek: 'Perkembangan & Potensi', pertanyaan: 'Kemajuan sikap dan kesiapan belajar dibanding awal mengikuti program' },
  { nomor: 27, aspek: 'Perkembangan & Potensi', pertanyaan: 'Keingintahuan dan keterbukaan mempelajari keterampilan atau wawasan baru' },
  { nomor: 28, aspek: 'Perkembangan & Potensi', pertanyaan: 'Kreativitas dalam memecahkan masalah atau menghasilkan karya' },
  { nomor: 29, aspek: 'Perkembangan & Potensi', pertanyaan: 'Potensi kepemimpinan, keteladanan, dan peran penggerak di komunitas' },
  { nomor: 30, aspek: 'Perkembangan & Potensi', pertanyaan: 'Kesiapan mengembangkan bakat serta rencana masa depan setelah lulus paket' },
];

export function buildDefaultQuestionsForAgenda(agendaId: string): AssessmentQuestion[] {
  return DEFAULT_30_QUESTIONS.map((item) => ({
    id: `${agendaId}-q-${item.nomor}`,
    agendaId,
    nomor: item.nomor,
    aspek: item.aspek,
    pertanyaan: item.pertanyaan,
    aktif: true,
  }));
}
