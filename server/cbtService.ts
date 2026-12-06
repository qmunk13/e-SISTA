import crypto from 'crypto';
import * as XLSX from 'xlsx';
import {
  ALL_CLASS_NUMBERS,
  normalizeKelasAngka,
  type CbtAttemptStatus,
  type CbtExam,
  type CbtJodohPair,
  type CbtQuestion,
  type CbtQuestionType,
  type CbtResponse,
  type CbtSanitizedQuestion,
  type CbtShuffleConfig,
  type CbtViolationLog,
  type StudentRecord,
} from '../src/shared/types.ts';
import type { SheetStudentCredential } from './sheetsService.ts';

export interface CbtStudentSession {
  token: string;
  userId: string;
  userNama: string;
  kelas: string;
  examId: string;
  createdAt: number;
  expiresAt: number;
}

const CBT_SESSION_TTL_MS = 1000 * 60 * 60 * 8; // 8 hours
const cbtSessions = new Map<string, CbtStudentSession>();

function timingSafeMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createCbtStudentSession(payload: {
  userId: string;
  userNama: string;
  kelas: string;
  examId: string;
}): string {
  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  cbtSessions.set(token, {
    token,
    userId: payload.userId,
    userNama: payload.userNama,
    kelas: payload.kelas,
    examId: payload.examId,
    createdAt: now,
    expiresAt: now + CBT_SESSION_TTL_MS,
  });
  return token;
}

export function verifyCbtStudentToken(authHeader?: string): CbtStudentSession | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const sess = cbtSessions.get(token);
  if (!sess) return null;
  if (Date.now() > sess.expiresAt) {
    cbtSessions.delete(token);
    return null;
  }
  return sess;
}

export function revokeCbtStudentToken(authHeader?: string): void {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return;
  const token = authHeader.slice(7).trim();
  cbtSessions.delete(token);
}

export function authenticateCbtStudent(params: {
  userInput: string;
  password: string;
  pin: string;
  studentCredentials: SheetStudentCredential[];
  students: StudentRecord[];
  exams: CbtExam[];
}): {
  userId: string;
  userNama: string;
  kelas: string;
  exam: CbtExam;
} {
  const cleanUser = params.userInput.trim();
  const cleanPass = params.password.trim();
  const cleanPin = params.pin.trim();

  if (!cleanUser || !cleanPass || !cleanPin) {
    throw new Error('User ID / NISN, Password, dan PIN Sesi Ujian wajib diisi.');
  }

  const normInput = cleanUser.toLowerCase();
  const cred = params.studentCredentials.find(
    (c) =>
      c.userId.toLowerCase() === normInput ||
      c.username.toLowerCase() === normInput ||
      c.nama.toLowerCase() === normInput
  );

  if (!cred || !timingSafeMatch(cred.password, cleanPass)) {
    throw new Error('User ID / NISN atau Password siswa tidak cocok.');
  }

  const matchedStudent = params.students.find(
    (s) =>
      (cred.username && (s.nisn === cred.username || s.noPdkt === cred.username)) ||
      (cred.userId && (s.nisn === cred.userId || s.noPdkt === cred.userId)) ||
      s.nama.toLowerCase() === cred.nama.toLowerCase()
  );

  const studentClass =
    normalizeKelasAngka(matchedStudent?.kelas || cred.kelas || '') ||
    matchedStudent?.kelas ||
    cred.kelas ||
    '';

  const matchingPinExams = params.exams.filter(
    (e) => e.pin.trim().toLowerCase() === cleanPin.toLowerCase()
  );
  if (matchingPinExams.length === 0) {
    throw new Error('PIN Sesi Ujian tidak ditemukan.');
  }

  // Match exam by class (if student class is known and exam specifies classes)
  const exam =
    matchingPinExams.find(
      (e) =>
        e.targetKelas.length === 0 ||
        !studentClass ||
        e.targetKelas.includes(studentClass)
    ) ?? null;

  if (!exam) {
    throw new Error(
      `PIN valid, tetapi ujian ini tidak ditujukan untuk Kelas ${studentClass || '-'}.`
    );
  }

  if (exam.status === 'Non-Aktif') {
    throw new Error('Ujian dengan PIN tersebut sedang dinonaktifkan oleh Pengawas/Admin.');
  }

  if (exam.status === 'Aktif') {
    const now = Date.now();
    const startMs = Date.parse(exam.startDate);
    const endMs = Date.parse(exam.endDate);
    if (Number.isFinite(startMs) && now < startMs) {
      throw new Error('Jadwal ujian belum dimulai. Harap tunggu sesuai waktu mulai.');
    }
    if (Number.isFinite(endMs) && now > endMs) {
      throw new Error('Waktu jadwal ujian sudah berakhir.');
    }
  }

  return {
    userId: matchedStudent?.nisn || matchedStudent?.noPdkt || cred.username || cred.userId,
    userNama: matchedStudent?.nama || cred.nama,
    kelas: studentClass || '4',
    exam,
  };
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildSanitizedQuestionsForStudent(
  questions: CbtQuestion[],
  shuffleConfig: CbtShuffleConfig
): CbtSanitizedQuestion[] {
  const byType: Record<CbtQuestionType, CbtQuestion[]> = {
    PG: [],
    PG_KOMPLEKS: [],
    BS: [],
    JODOH: [],
    Esai: [],
  };

  for (const q of [...questions].sort((a, b) => a.order - b.order)) {
    byType[q.type].push(q);
  }

  const ordered: CbtQuestion[] = [];
  (['PG', 'PG_KOMPLEKS', 'BS', 'JODOH', 'Esai'] as CbtQuestionType[]).forEach((type) => {
    const group = byType[type];
    ordered.push(...(shuffleConfig[type] ? shuffleArray(group) : group));
  });

  return ordered.map((q) => {
    if (q.type === 'JODOH') {
      const rawOpts = q.options as
        | { pairs?: CbtJodohPair[]; distractors?: string[] }
        | CbtJodohPair[];
      const pairs = Array.isArray(rawOpts)
        ? rawOpts
        : Array.isArray(rawOpts?.pairs)
        ? rawOpts.pairs
        : [];
      const distractors = !Array.isArray(rawOpts) && Array.isArray(rawOpts?.distractors)
        ? rawOpts.distractors
        : [];
      const leftItems = pairs.map((p) => p.q);
      const rightItems = shuffleArray([
        ...pairs.map((p) => p.a),
        ...distractors.filter(Boolean),
      ]);
      return {
        id: q.id,
        examId: q.examId,
        type: q.type,
        content: q.content,
        imageUrl: q.imageUrl,
        options: [],
        leftItems,
        rightItems,
        isRequired: q.isRequired,
        point: q.point,
      };
    }

    const optsList = Array.isArray(q.options) ? q.options : [];
    const shouldShuffleOpts = q.type === 'PG' && shuffleConfig.PG;
    return {
      id: q.id,
      examId: q.examId,
      type: q.type,
      content: q.content,
      imageUrl: q.imageUrl,
      options: shouldShuffleOpts ? shuffleArray(optsList) : optsList,
      isRequired: q.isRequired,
      point: q.point,
    };
  });
}

export function gradeCbtSubmission(
  questions: CbtQuestion[],
  answers: Record<string, unknown>,
  essayGrades: Record<string, number> = {}
): { autoScore: number; totalScore: number } {
  if (questions.length === 0) return { autoScore: 0, totalScore: 0 };

  let totalWeight = 0;
  let earnedAuto = 0;
  let earnedWithEssay = 0;

  for (const q of questions) {
    const weight = q.point > 0 ? q.point : 1;
    totalWeight += weight;
    const ans = answers[q.id];

    if (q.type === 'Esai') {
      const manualFrac = essayGrades[q.id];
      if (typeof manualFrac === 'number' && Number.isFinite(manualFrac)) {
        // essayGrades[q.id] stores points earned out of weight (0..weight)
        earnedWithEssay += Math.max(0, Math.min(weight, manualFrac));
      }
      continue;
    }

    let ratio = 0;

    if (q.type === 'PG') {
      const given = String(ans ?? '').trim();
      const key = String(q.correctAnswer ?? '').trim();
      if (given && key && given.toLowerCase() === key.toLowerCase()) {
        ratio = 1;
      }
    } else if (q.type === 'PG_KOMPLEKS') {
      const givenArr = Array.isArray(ans)
        ? ans.map((x) => String(x).trim().toLowerCase()).filter(Boolean)
        : [];
      const keyArr = Array.isArray(q.correctAnswer)
        ? q.correctAnswer.map((x) => String(x).trim().toLowerCase()).filter(Boolean)
        : String(q.correctAnswer ?? '')
            .split(',')
            .map((x) => x.trim().toLowerCase())
            .filter(Boolean);

      if (keyArr.length > 0 && givenArr.length > 0) {
        const keySet = new Set(keyArr);
        let correctCount = 0;
        let wrongCount = 0;
        for (const item of new Set(givenArr)) {
          if (keySet.has(item)) correctCount++;
          else wrongCount++;
        }
        ratio = Math.max(0, (correctCount - wrongCount) / keySet.size);
      }
    } else if (q.type === 'BS') {
      const givenObj =
        ans && typeof ans === 'object' && !Array.isArray(ans)
          ? (ans as Record<string, string>)
          : {};
      const keyObj =
        q.correctAnswer && typeof q.correctAnswer === 'object' && !Array.isArray(q.correctAnswer)
          ? (q.correctAnswer as Record<string, string>)
          : {};
      const keys = Object.keys(keyObj);
      if (keys.length > 0) {
        let matchCount = 0;
        for (const k of keys) {
          const g = String(givenObj[k] ?? '').trim().toLowerCase();
          const expected = String(keyObj[k] ?? '').trim().toLowerCase();
          if (g && expected && g === expected) matchCount++;
        }
        ratio = matchCount / keys.length;
      }
    } else if (q.type === 'JODOH') {
      const givenObj =
        ans && typeof ans === 'object' && !Array.isArray(ans)
          ? (ans as Record<string, string>)
          : {};
      const rawOpts = q.options as
        | { pairs?: CbtJodohPair[] }
        | CbtJodohPair[];
      const pairs = Array.isArray(rawOpts)
        ? rawOpts
        : Array.isArray(rawOpts?.pairs)
        ? rawOpts.pairs
        : [];
      if (pairs.length > 0) {
        let matchCount = 0;
        for (const pair of pairs) {
          const g = String(givenObj[pair.q] ?? '').trim().toLowerCase();
          const expected = pair.a.trim().toLowerCase();
          if (g && expected && g === expected) matchCount++;
        }
        ratio = matchCount / pairs.length;
      }
    }

    earnedAuto += weight * ratio;
    earnedWithEssay += weight * ratio;
  }

  const autoScore = totalWeight > 0 ? Math.round((earnedAuto / totalWeight) * 10000) / 100 : 0;
  const totalScore = totalWeight > 0 ? Math.round((earnedWithEssay / totalWeight) * 10000) / 100 : 0;
  return { autoScore, totalScore };
}

export function parseBatchQuestionsText(rawText: string, examId: string): CbtQuestion[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const results: CbtQuestion[] = [];
  let current: {
    content: string;
    options: string[];
    answer: string;
  } | null = null;

  const flush = () => {
    if (!current || !current.content.trim()) return;
    const isEsai = current.options.length === 0;
    let correctAnswer: unknown = current.answer;
    if (!isEsai && /^[A-E]$/i.test(current.answer.trim())) {
      const idx = current.answer.trim().toUpperCase().charCodeAt(0) - 65;
      if (current.options[idx]) {
        correctAnswer = current.options[idx];
      }
    }
    results.push({
      id: `Q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      examId,
      type: isEsai ? 'Esai' : 'PG',
      content: current.content.trim(),
      imageUrl: '',
      options: current.options,
      correctAnswer: isEsai ? current.answer : correctAnswer,
      isRequired: true,
      point: 1,
      order: results.length + 1,
    });
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const qMatch = line.match(/^(?:SOAL\s*)?\d+[.)]\s+(.+)$/i);
    const optMatch = line.match(/^[A-E][.)]\s+(.+)$/i);
    const ansMatch = line.match(/^(?:KUNCI|JAWABAN|ANS)\s*[:=]\s*(.+)$/i);

    if (qMatch && !optMatch) {
      flush();
      current = {
        content: qMatch[1].trim(),
        options: [],
        answer: '',
      };
    } else if (current && optMatch) {
      current.options.push(optMatch[1].trim());
    } else if (current && ansMatch) {
      current.answer = ansMatch[1].trim();
    } else if (current) {
      if (current.options.length === 0) {
        current.content += '\n' + line;
      } else {
        const lastIdx = current.options.length - 1;
        current.options[lastIdx] += ' ' + line;
      }
    }
  }
  flush();
  return results;
}

function excelSerialToIso(val: unknown): string {
  if (typeof val === 'number' && Number.isFinite(val) && val > 20000) {
    const utcDays = Math.floor(val - 25569);
    const fracDay = val - Math.floor(val);
    const ms = utcDays * 86400 * 1000 + Math.round(fracDay * 86400 * 1000);
    return new Date(ms).toISOString();
  }
  const s = String(val ?? '').trim();
  const parsed = Date.parse(s);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  return new Date().toISOString();
}

export interface CbtRawLogRow {
  id: string;
  userId: string;
  examId: string;
  violationCount: number;
  details: string;
  timestamp: string;
}

export function importCbtExcelBuffer(params: {
  buffer: Buffer;
  targetExamId?: string;
}): {
  exams: CbtExam[];
  questions: CbtQuestion[];
  responses: CbtResponse[];
  logs: CbtRawLogRow[];
  subjects: string[];
} {
  const wb = XLSX.read(params.buffer, { type: 'buffer' });

  const importedExams: CbtExam[] = [];
  const importedQuestions: CbtQuestion[] = [];
  const importedResponses: CbtResponse[] = [];
  const importedLogs: CbtRawLogRow[] = [];
  const subjectsSet = new Set<string>();

  // 0. Master_Data subjects
  const masterSheet = wb.SheetNames.find((n) => n.toLowerCase() === 'master_data');
  if (masterSheet) {
    const mRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[masterSheet], {
      defval: '',
    });
    for (const r of mRows) {
      const m = String(r.List_Mapel ?? r.Mapel ?? r.NamaMapel ?? '').trim();
      if (m) subjectsSet.add(m);
    }
  }

  // Case 1: Full GAS CBT Workbook (Exams + Questions sheets, like ASAS GANJIL 2026 ok.xlsx)
  const examsSheet = wb.SheetNames.find((n) => n.toLowerCase() === 'exams');
  const questionsSheet = wb.SheetNames.find((n) => n.toLowerCase() === 'questions');

  if (examsSheet && !params.targetExamId) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[examsSheet], {
      defval: '',
    });
    for (const r of rows) {
      const id = String(r.ExamID ?? r.examId ?? '').trim();
      const subject = String(r.Subject ?? r.NamaUjian ?? '').trim();
      if (!id || !subject) continue;
      const mapel = String(r.Mapel ?? subject).trim();
      subjectsSet.add(mapel);
      const rawStatus = String(r.Status ?? 'Aktif').trim().toLowerCase();
      const status: CbtExam['status'] =
        rawStatus === 'completed' || rawStatus === 'selesai'
          ? 'Completed'
          : rawStatus === 'non-aktif' || rawStatus === 'nonaktif'
          ? 'Non-Aktif'
          : 'Aktif';

      const targetKelas = String(r.Class ?? '')
        .split(/[,;|]+/)
        .map((c) => normalizeKelasAngka(c))
        .filter(Boolean);

      let shuffleConfig: CbtShuffleConfig = {
        PG: false,
        PG_KOMPLEKS: false,
        BS: false,
        JODOH: false,
        Esai: false,
      };
      try {
        if (r.ShuffleConfig) {
          shuffleConfig = { ...shuffleConfig, ...JSON.parse(String(r.ShuffleConfig)) };
        }
      } catch {
        // ignore invalid shuffle JSON
      }

      importedExams.push({
        id,
        subject,
        mapel,
        targetKelas: targetKelas.length > 0 ? Array.from(new Set(targetKelas)) : [...ALL_CLASS_NUMBERS],
        jenisUjian: String(r.JenisUjian ?? 'Ujian CBT').trim(),
        startDate: excelSerialToIso(r.Date),
        endDate: excelSerialToIso(r.EndDate || Date.now() + 7 * 86400000),
        durationMinutes: Math.max(5, Number(r.Duration) || 60),
        pin: String(r.PIN ?? '12345').trim(),
        status,
        shuffleConfig,
        kkm: Number(r.KKM) || 75,
        tahunAjaran: String(r.TahunAjaran ?? '2026/2027').trim(),
        semester: String(r.Semester ?? 'Ganjil').trim(),
        maxViolations: Math.max(1, Number(r.BatasPelanggaran) || 3),
        source: 'import',
      });
    }
  }

  const targetSheetName = questionsSheet || wb.SheetNames[0];
  if (targetSheetName) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[targetSheetName], {
      defval: '',
    });
    rows.forEach((r, idx) => {
      const content = String(r.Content ?? r.Pertanyaan ?? r.Soal ?? '').trim();
      if (!content) return;

      const rawType = String(r.Type ?? r.Tipe ?? r.TipeSoal ?? 'PG').trim().toUpperCase();
      const type: CbtQuestionType =
        rawType === 'PG_KOMPLEKS' || rawType === 'PG KOMPLEKS'
          ? 'PG_KOMPLEKS'
          : rawType === 'BS' || rawType === 'BENAR_SALAH'
          ? 'BS'
          : rawType === 'JODOH' || rawType === 'MENJODOHKAN'
          ? 'JODOH'
          : rawType === 'ESAI' || rawType === 'ESSAY'
          ? 'Esai'
          : 'PG';

      const examId =
        params.targetExamId ||
        String(r.ExamID ?? r.examId ?? r.UjianID ?? '').trim();
      if (!examId) return;

      let options: unknown = [];
      if (r.Options || r.OptionsJSON) {
        const rawOpt = String(r.Options ?? r.OptionsJSON).trim();
        try {
          options = JSON.parse(rawOpt);
        } catch {
          options = rawOpt.split(/[|;\n]+/).map((s) => s.trim()).filter(Boolean);
        }
      } else {
        const letterOpts = [r.PilihanA ?? r.A, r.PilihanB ?? r.B, r.PilihanC ?? r.C, r.PilihanD ?? r.D, r.PilihanE ?? r.E]
          .map((x) => String(x ?? '').trim())
          .filter(Boolean);
        if (letterOpts.length > 0) options = letterOpts;
      }

      const rawKey = String(r.CorrectAnswer ?? r.KunciJawaban ?? r.Kunci ?? '').trim();
      let correctAnswer: unknown = rawKey;
      if (type === 'PG_KOMPLEKS' || type === 'BS') {
        try {
          correctAnswer = JSON.parse(rawKey);
        } catch {
          correctAnswer =
            type === 'PG_KOMPLEKS'
              ? rawKey.split(',').map((s) => s.trim()).filter(Boolean)
              : {};
        }
      }

      importedQuestions.push({
        id: String(r.QuestionID ?? r.DetailSoalID ?? '').trim() || `Q-IMP-${Date.now()}-${idx}`,
        examId,
        type,
        content,
        imageUrl: String(r.ImageURL ?? r.LinkGambar ?? '').trim(),
        options,
        correctAnswer,
        isRequired: String(r.IsRequired ?? 'TRUE').toUpperCase() !== 'FALSE',
        point: Number(r.Point ?? r.Bobot) || 1,
        order: idx + 1,
      });
    });
  }

  // Logs sheet (if present)
  const logsSheet = wb.SheetNames.find((n) => n.toLowerCase() === 'logs');
  const logsByUserExam = new Map<string, CbtViolationLog[]>();
  if (logsSheet && !params.targetExamId) {
    const logRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[logsSheet], {
      defval: '',
    });
    logRows.forEach((r, idx) => {
      const id = String(r.LogID ?? '').trim() || `LOG-IMP-${idx}`;
      const userId = String(r.UserID ?? '').trim();
      const examId = String(r.ExamID ?? '').trim();
      const ts = excelSerialToIso(r.Timestamp);
      const details = String(r.Details ?? '').trim();
      const violationCount = Number(r.ViolationCount) || 1;
      importedLogs.push({ id, userId, examId, violationCount, details, timestamp: ts });
      const key = `${userId.replace(/^0+/, '')}::${examId}`;
      const list = logsByUserExam.get(key) ?? [];
      list.push({ timestamp: ts, details });
      logsByUserExam.set(key, list);
    });
  }

  // Responses sheet (if present)
  const respSheet = wb.SheetNames.find((n) => n.toLowerCase() === 'responses');
  if (respSheet && !params.targetExamId) {
    const respRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[respSheet], {
      defval: '',
    });
    const examSubjectMap = new Map(importedExams.map((e) => [e.id, e.subject]));
    respRows.forEach((r, idx) => {
      const id = String(r.ResponseID ?? '').trim() || `HSL-IMP-${idx}`;
      const userId = String(r.UserID ?? '').trim();
      const examId = String(r.ExamID ?? '').trim();
      if (!userId || !examId) return;
      const kelas = normalizeKelasAngka(String(r.Kelas ?? '')) || '4';
      const rawAnswers = String(r.AnswersJSON ?? '').trim();
      let parsedAnswers: Record<string, unknown> = {};
      try {
        if (rawAnswers) parsedAnswers = JSON.parse(rawAnswers);
      } catch {
        parsedAnswers = {};
      }
      const score = Number(r.Score) || 0;
      const rawStatus = String(r.Status ?? 'Completed').trim().toLowerCase();
      const status: CbtAttemptStatus =
        rawStatus === 'curang'
          ? 'Curang'
          : rawStatus === 'in progress' || rawStatus === 'sedang mengerjakan'
          ? 'In Progress'
          : 'Completed';
      const matchingLogs = logsByUserExam.get(`${userId.replace(/^0+/, '')}::${examId}`) ?? [];
      const violationCount = Number(r.ViolationCount) || matchingLogs.length;

      importedResponses.push({
        id,
        userId,
        userNama: String(r['Nama Lengkap'] ?? r.Nama ?? userId).trim(),
        kelas,
        examId,
        examSubject: String(r.MAPEL ?? examSubjectMap.get(examId) ?? examId).trim(),
        answers: parsedAnswers,
        essayGrades: {},
        autoScore: score,
        totalScore: score,
        startTime: excelSerialToIso(r.StartTime),
        submitTime: r.SubmitTime ? excelSerialToIso(r.SubmitTime) : '',
        status,
        violationCount,
        violationLogs: matchingLogs,
      });
    });
  }

  return {
    exams: importedExams,
    questions: importedQuestions,
    responses: importedResponses,
    logs: importedLogs,
    subjects: Array.from(subjectsSet),
  };
}

export function importCbtExcelBase64(params: {
  base64: string;
  targetExamId?: string;
}) {
  const cleanBase64 = params.base64.includes(',')
    ? params.base64.split(',').pop() || ''
    : params.base64;
  const buffer = Buffer.from(cleanBase64, 'base64');
  return importCbtExcelBuffer({ buffer, targetExamId: params.targetExamId });
}

export function sanitizeCbtResponseForExport(resp: CbtResponse) {
  return {
    UserID: resp.userId,
    NamaSiswa: resp.userNama,
    Kelas: resp.kelas,
    Ujian: resp.examSubject,
    Status: resp.status,
    NilaiOtomatis: resp.autoScore,
    NilaiAkhir: resp.totalScore,
    Pelanggaran: resp.violationCount,
    Mulai: resp.startTime,
    Selesai: resp.submitTime || '-',
  };
}
