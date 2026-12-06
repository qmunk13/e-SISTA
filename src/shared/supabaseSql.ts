import { DEFAULT_30_QUESTIONS } from './rubric.ts';

export function generateSupabaseSqlScript(defaultSpreadsheetId: string): string {
  const escapedSheetId = defaultSpreadsheetId.replace(/'/g, "''");
  const questionInserts = DEFAULT_30_QUESTIONS.map(
    (q) =>
      `('agenda-non-akademik-default-q-${q.nomor}', 'agenda-non-akademik-default', ${q.nomor}, '${q.aspek.replace(/'/g, "''")}', '${q.pertanyaan.replace(/'/g, "''")}', true)`
  ).join(',\n  ');

  return `-- ============================================================================
-- SKRIP SQL SUPABASE — MODUL SISTA E-VOTING & PENILAIAN NON-AKADEMIK
-- Rombongan Belajar Karang Taruna Kecamatan Tambora (Paket A, Paket B, Paket C)
-- Jalankan skrip ini di Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. Tabel Pengaturan Koneksi
CREATE TABLE IF NOT EXISTS public.sista_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  spreadsheet_id TEXT NOT NULL,
  organization_name TEXT NOT NULL DEFAULT 'Rombongan Belajar Karang Taruna Kecamatan Tambora',
  admin_password_hash TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.sista_settings ADD COLUMN IF NOT EXISTS admin_password_hash TEXT DEFAULT '';

-- 2. Tabel Sinkronisasi Siswa (Kelas angka polos: 4..12)
CREATE TABLE IF NOT EXISTS public.sista_students (
  id TEXT PRIMARY KEY,
  no_pdkt TEXT DEFAULT '',
  nisn TEXT DEFAULT '',
  nama TEXT NOT NULL,
  kelas TEXT NOT NULL,
  jenjang TEXT NOT NULL,
  jenis_kelamin TEXT DEFAULT '',
  kelompok_belajar TEXT DEFAULT '',
  kelurahan TEXT DEFAULT '',
  pas_foto TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Aktif',
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Tabel Sinkronisasi Penilai / Tutor
CREATE TABLE IF NOT EXISTS public.sista_assessors (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  peran TEXT DEFAULT 'Tutor / Pengurus',
  jabatan TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Aktif',
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Tabel Daftar Agenda E-Voting & Penilaian Non-Akademik
CREATE TABLE IF NOT EXISTS public.sista_agendas (
  id TEXT PRIMARY KEY,
  judul TEXT NOT NULL,
  deskripsi TEXT DEFAULT '',
  jenis TEXT NOT NULL CHECK (jenis IN ('non_akademik', 'pemilihan_kandidat', 'pemilihan_opsi', 'voting_kebijakan', 'custom_voting')),
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  target_kelas TEXT[] NOT NULL DEFAULT ARRAY['4','5','6','7','8','9','10','11','12'],
  require_student_target BOOLEAN NOT NULL DEFAULT FALSE,
  allow_custom_voter BOOLEAN NOT NULL DEFAULT TRUE,
  periode TEXT DEFAULT '2026/2027',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Tabel Kandidat / Opsi Voting per Agenda
CREATE TABLE IF NOT EXISTS public.sista_agenda_options (
  id TEXT PRIMARY KEY,
  agenda_id TEXT NOT NULL REFERENCES public.sista_agendas(id) ON DELETE CASCADE,
  urutan INTEGER NOT NULL DEFAULT 1,
  judul TEXT NOT NULL,
  subjudul TEXT DEFAULT '',
  deskripsi TEXT DEFAULT '',
  visi TEXT DEFAULT '',
  misi TEXT DEFAULT '',
  foto_url TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Tabel 30 Pertanyaan Penilaian Non-Akademik per Agenda
CREATE TABLE IF NOT EXISTS public.sista_assessment_questions (
  id TEXT PRIMARY KEY,
  agenda_id TEXT NOT NULL REFERENCES public.sista_agendas(id) ON DELETE CASCADE,
  nomor INTEGER NOT NULL,
  aspek TEXT NOT NULL,
  pertanyaan TEXT NOT NULL,
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (agenda_id, nomor)
);

-- 7. Tabel Suara Masuk E-Voting (Kandidat, Opsi Kegiatan/Wisata, Kebijakan, Kustom)
CREATE TABLE IF NOT EXISTS public.sista_votes (
  id TEXT PRIMARY KEY,
  agenda_id TEXT NOT NULL REFERENCES public.sista_agendas(id) ON DELETE CASCADE,
  pemilih_nama TEXT NOT NULL,
  pemilih_peran TEXT DEFAULT 'Warga Belajar',
  kelas TEXT DEFAULT '',
  siswa_id TEXT DEFAULT '',
  siswa_nama TEXT DEFAULT '',
  option_id TEXT DEFAULT '',
  option_label TEXT DEFAULT '',
  sikap TEXT DEFAULT '',
  alasan TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indeks untuk mencegah suara ganda pemilih yang sama pada agenda yang sama
CREATE INDEX IF NOT EXISTS idx_sista_votes_agenda ON public.sista_votes(agenda_id);
CREATE INDEX IF NOT EXISTS idx_sista_votes_kelas ON public.sista_votes(agenda_id, kelas);

-- 8. Tabel Hasil Penilaian Non-Akademik (Skala 0-100 kelipatan 5 + Catatan Pembinaan terpisah)
CREATE TABLE IF NOT EXISTS public.sista_assessments (
  id TEXT PRIMARY KEY,
  agenda_id TEXT NOT NULL REFERENCES public.sista_agendas(id) ON DELETE CASCADE,
  penilai_nama TEXT NOT NULL,
  kelas TEXT NOT NULL,
  siswa_id TEXT NOT NULL,
  siswa_nama TEXT NOT NULL,
  scores_json JSONB NOT NULL,
  jumlah_pertanyaan INTEGER NOT NULL,
  nilai_rata_rata NUMERIC(5,2) NOT NULL,
  nilai_predikat_angka INTEGER NOT NULL,
  predikat_label TEXT NOT NULL,
  catatan_pembinaan TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (agenda_id, penilai_nama, siswa_id)
);

CREATE INDEX IF NOT EXISTS idx_sista_assessments_agenda ON public.sista_assessments(agenda_id);
CREATE INDEX IF NOT EXISTS idx_sista_assessments_penilai ON public.sista_assessments(agenda_id, penilai_nama);

-- 9. Aktifkan Row Level Security (RLS) dengan akses Bilik tanpa login & Admin SISTA
ALTER TABLE public.sista_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sista_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sista_assessors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sista_agendas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sista_agenda_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sista_assessment_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sista_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sista_assessments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_all_settings" ON public.sista_settings;
CREATE POLICY "public_all_settings" ON public.sista_settings FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_all_students" ON public.sista_students;
CREATE POLICY "public_all_students" ON public.sista_students FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_all_assessors" ON public.sista_assessors;
CREATE POLICY "public_all_assessors" ON public.sista_assessors FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_all_agendas" ON public.sista_agendas;
CREATE POLICY "public_all_agendas" ON public.sista_agendas FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_all_options" ON public.sista_agenda_options;
CREATE POLICY "public_all_options" ON public.sista_agenda_options FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_all_questions" ON public.sista_assessment_questions;
CREATE POLICY "public_all_questions" ON public.sista_assessment_questions FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_all_votes" ON public.sista_votes;
CREATE POLICY "public_all_votes" ON public.sista_votes FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_all_assessments" ON public.sista_assessments;
CREATE POLICY "public_all_assessments" ON public.sista_assessments FOR ALL USING (true) WITH CHECK (true);

-- 10. Aktifkan Realtime untuk Live Count & Pemantauan Partisipasi
ALTER PUBLICATION supabase_realtime ADD TABLE public.sista_agendas;
ALTER PUBLICATION supabase_realtime ADD TABLE public.sista_votes;
ALTER PUBLICATION supabase_realtime ADD TABLE public.sista_assessments;

-- 11. Pengaturan Awal & Agenda Penilaian Non-Akademik (30 Pertanyaan Standar)
INSERT INTO public.sista_settings (id, spreadsheet_id)
VALUES ('default', '${escapedSheetId}')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.sista_agendas (id, judul, deskripsi, jenis, is_open, target_kelas, require_student_target, periode)
VALUES (
  'agenda-non-akademik-default',
  'Penilaian Non-Akademik Warga Belajar Semester Ganjil',
  'Penilaian sikap, kedisiplinan, partisipasi, komitmen, kemandirian, interaksi sosial, dan potensi warga belajar Paket A, Paket B, dan Paket C.',
  'non_akademik',
  TRUE,
  ARRAY['4','5','6','7','8','9','10','11','12'],
  TRUE,
  '2026/2027'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.sista_assessment_questions (id, agenda_id, nomor, aspek, pertanyaan, aktif)
VALUES
  ${questionInserts}
ON CONFLICT (agenda_id, nomor) DO NOTHING;

-- ============================================================================
-- MODUL KEUANGAN & TABUNGAN SISTA
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.sista_finance_transactions (
  id TEXT PRIMARY KEY,
  tx_type TEXT NOT NULL CHECK (tx_type IN ('SAVINGS', 'PAYMENT', 'BILLING', 'EXPENSE')),
  payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sista_finance_type ON public.sista_finance_transactions(tx_type, created_at DESC);

ALTER TABLE public.sista_finance_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public_all_finance_tx" ON public.sista_finance_transactions;
CREATE POLICY "public_all_finance_tx" ON public.sista_finance_transactions FOR ALL USING (true) WITH CHECK (true);

-- ============================================================================
-- MODUL UJIAN ONLINE (CBT) SISTA
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.sista_cbt_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  cbt_spreadsheet_id TEXT DEFAULT '',
  show_exam_result BOOLEAN NOT NULL DEFAULT TRUE,
  allow_fullscreen_strict BOOLEAN NOT NULL DEFAULT TRUE,
  max_violations_default INTEGER NOT NULL DEFAULT 3,
  subjects_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sista_cbt_exams (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  mapel TEXT NOT NULL,
  target_kelas TEXT[] NOT NULL DEFAULT ARRAY['4','5','6','7','8','9','10','11','12'],
  jenis_ujian TEXT DEFAULT 'Penilaian Harian',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 60,
  pin TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Aktif',
  shuffle_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  kkm INTEGER NOT NULL DEFAULT 75,
  tahun_ajaran TEXT DEFAULT '2026/2027',
  semester TEXT DEFAULT 'Ganjil',
  max_violations INTEGER NOT NULL DEFAULT 3,
  source TEXT DEFAULT 'local',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sista_cbt_questions (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES public.sista_cbt_exams(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('PG', 'PG_KOMPLEKS', 'BS', 'JODOH', 'Esai')),
  content TEXT NOT NULL,
  image_url TEXT DEFAULT '',
  options_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  correct_answer_json JSONB NOT NULL DEFAULT '""'::jsonb,
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  point NUMERIC(6,2) NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_sista_cbt_questions_exam ON public.sista_cbt_questions(exam_id, sort_order);

CREATE TABLE IF NOT EXISTS public.sista_cbt_responses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_nama TEXT NOT NULL,
  kelas TEXT NOT NULL,
  exam_id TEXT NOT NULL REFERENCES public.sista_cbt_exams(id) ON DELETE CASCADE,
  exam_subject TEXT NOT NULL,
  answers_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  essay_grades_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  auto_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  total_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  start_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submit_time TIMESTAMPTZ DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'In Progress',
  violation_count INTEGER NOT NULL DEFAULT 0,
  violation_logs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (user_id, exam_id)
);

CREATE INDEX IF NOT EXISTS idx_sista_cbt_responses_exam ON public.sista_cbt_responses(exam_id);

ALTER TABLE public.sista_cbt_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sista_cbt_exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sista_cbt_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sista_cbt_responses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_all_cbt_settings" ON public.sista_cbt_settings;
CREATE POLICY "public_all_cbt_settings" ON public.sista_cbt_settings FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_all_cbt_exams" ON public.sista_cbt_exams;
CREATE POLICY "public_all_cbt_exams" ON public.sista_cbt_exams FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_all_cbt_questions" ON public.sista_cbt_questions;
CREATE POLICY "public_all_cbt_questions" ON public.sista_cbt_questions FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_all_cbt_responses" ON public.sista_cbt_responses;
CREATE POLICY "public_all_cbt_responses" ON public.sista_cbt_responses FOR ALL USING (true) WITH CHECK (true);

ALTER PUBLICATION supabase_realtime ADD TABLE public.sista_cbt_responses;
`;
}
