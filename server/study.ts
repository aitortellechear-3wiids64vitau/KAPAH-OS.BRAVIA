import {
  db,
  listStudyExams,
  listStudySessions,
  listUnavailableDays,
  logActivity,
} from './db.ts';
import type { StudyDifficulty, StudyExam, StudySession, StudyTopic } from '../src/types/kapah.ts';

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function diffDays(startStr: string, endStr: string): number {
  const s = Date.parse(`${startStr}T00:00:00Z`);
  const e = Date.parse(`${endStr}T00:00:00Z`);
  return Math.round((e - s) / 86400000);
}

function difficultyWeight(diff: StudyDifficulty): number {
  if (diff === 'alta') return 3.0;
  if (diff === 'baja') return 1.25;
  return 2.0;
}

function examMultiplier(diff: StudyDifficulty): number {
  if (diff === 'alta') return 1.25;
  if (diff === 'baja') return 0.85;
  return 1.0;
}

export function computeRecommendedHours(difficulty: StudyDifficulty, topics: StudyTopic[]): number {
  const base =
    topics.length > 0
      ? topics.reduce((acc, t) => acc + difficultyWeight(t.difficulty), 0)
      : difficultyWeight(difficulty) * 2;
  const raw = Math.max(1.5, base * examMultiplier(difficulty));
  // Round to nearest 0.5h
  return Math.round(raw * 2) / 2;
}

function collectAvailableDates(
  startDate: string,
  examDate: string,
  unavailableSet: Set<string>
): string[] {
  const totalSpan = diffDays(startDate, examDate);
  const dates: string[] = [];
  if (totalSpan <= 0) {
    if (!unavailableSet.has(startDate)) dates.push(startDate);
    return dates;
  }
  // Study up to the day BEFORE examDate to avoid last-minute exam-morning panic
  for (let offset = 0; offset < totalSpan; offset += 1) {
    const candidate = addDays(startDate, offset);
    if (!unavailableSet.has(candidate)) {
      dates.push(candidate);
    }
  }
  // Fallback if all prior days were blocked
  if (dates.length === 0 && !unavailableSet.has(examDate)) {
    dates.push(examDate);
  }
  return dates;
}

interface PlannedSessionDraft {
  session_date: string;
  topic: string;
  duration_minutes: number;
  is_review: number;
  notes: string;
}

function buildDistributedSessions(params: {
  subject: string;
  examDate: string;
  difficulty: StudyDifficulty;
  topics: StudyTopic[];
  totalHours: number;
  completedMinutes: number;
  completedTopics: Set<string>;
  unavailableDates: string[];
  startDate: string;
}): { sessions: PlannedSessionDraft[]; explanation: string } {
  const unavailableSet = new Set(params.unavailableDates);
  const availableDays = collectAvailableDates(params.startDate, params.examDate, unavailableSet);

  const totalMinutesNeeded = Math.max(
    45,
    Math.round(params.totalHours * 60) - params.completedMinutes
  );

  if (availableDays.length === 0) {
    return {
      sessions: [],
      explanation: `No quedan días disponibles antes del examen de ${params.subject} (${params.examDate}). Libera al menos un día para reprogramar.`,
    };
  }

  const remainingTopics =
    params.topics.length > 0
      ? params.topics.filter((t) => !params.completedTopics.has(t.name.toLowerCase()))
      : [{ name: `${params.subject} · Bloque principal`, difficulty: params.difficulty }];

  const effectiveTopics =
    remainingTopics.length > 0
      ? remainingTopics
      : [{ name: `${params.subject} · Consolidación`, difficulty: params.difficulty }];

  // Reserve ~20% (min 30m) on final available day(s) for review, keeping new material earlier
  const reviewMinutes = availableDays.length >= 2 ? Math.max(30, Math.round(totalMinutesNeeded * 0.2)) : 0;
  const studyMinutes = Math.max(30, totalMinutesNeeded - reviewMinutes);

  const studyDayPool =
    availableDays.length >= 2 ? availableDays.slice(0, availableDays.length - 1) : availableDays;
  const reviewDay = availableDays[availableDays.length - 1];

  const totalWeight = effectiveTopics.reduce((acc, t) => acc + difficultyWeight(t.difficulty), 0);

  const rawChunks: Array<{ topic: string; minutes: number; diff: StudyDifficulty }> = [];
  for (const t of effectiveTopics) {
    const share = Math.max(
      30,
      Math.round((studyMinutes * difficultyWeight(t.difficulty)) / Math.max(1, totalWeight) / 5) * 5
    );
    // Split blocks > 75m into focused 45-60m sessions with implied breaks
    if (share > 75) {
      const blocks = Math.ceil(share / 55);
      const each = Math.round(share / blocks / 5) * 5;
      for (let b = 0; b < blocks; b += 1) {
        rawChunks.push({
          topic: blocks > 1 ? `${t.name} (parte ${b + 1}/${blocks})` : t.name,
          minutes: each,
          diff: t.difficulty,
        });
      }
    } else {
      rawChunks.push({ topic: t.name, minutes: share, diff: t.difficulty });
    }
  }

  // Spread chunks evenly across studyDayPool (round-robin, high difficulty spaced earlier)
  rawChunks.sort((a, b) => difficultyWeight(b.diff) - difficultyWeight(a.diff));
  const drafts: PlannedSessionDraft[] = rawChunks.map((chunk, idx) => {
    const assignedDay = studyDayPool[idx % studyDayPool.length];
    return {
      session_date: assignedDay,
      topic: chunk.topic,
      duration_minutes: chunk.minutes,
      is_review: 0,
      notes:
        chunk.diff === 'alta'
          ? 'Tema de dificultad alta: sesión prioritaria con pausa de 10 min al terminar.'
          : 'Sesión enfocada con repaso activo al cierre.',
    };
  });

  if (reviewMinutes > 0) {
    drafts.push({
      session_date: reviewDay,
      topic: `Repaso general y simulacro (${params.subject})`,
      duration_minutes: reviewMinutes,
      is_review: 1,
      notes: 'Consolidación previa al examen sin introducir temario nuevo el último día.',
    });
  }

  const maxDayLoad = drafts.reduce<Record<string, number>>((acc, s) => {
    acc[s.session_date] = (acc[s.session_date] || 0) + s.duration_minutes;
    return acc;
  }, {});
  const peakMinutes = Math.max(...Object.values(maxDayLoad), 0);

  const explanation = [
    `Carga estimada: ${params.totalHours} h para ${params.subject} (dificultad ${params.difficulty}, ${params.topics.length || 1} tema(s)).`,
    `Reparto equilibrado en ${availableDays.length} día(s) hábiles hasta ${params.examDate} (máximo ${Math.round((peakMinutes / 60) * 10) / 10} h/día para evitar atracones).`,
    reviewMinutes > 0
      ? `Se reservan ${reviewMinutes} min en ${reviewDay} exclusivamente para repaso general.`
      : 'Al quedar un único día disponible, las sesiones se concentran en bloques cortos con descansos.',
    params.unavailableDates.length > 0
      ? `Excluidos ${params.unavailableDates.length} día(s) no disponibles.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return { sessions: drafts, explanation };
}

export function createExamAndPlan(input: {
  subject: string;
  examDate: string;
  difficulty: StudyDifficulty;
  topics: StudyTopic[];
}): { exam: StudyExam; sessions: StudySession[] } {
  const subject = input.subject.trim();
  const examDate = input.examDate.trim();
  const difficulty: StudyDifficulty = ['baja', 'media', 'alta'].includes(input.difficulty)
    ? input.difficulty
    : 'media';
  const topics = input.topics
    .filter((t) => t.name.trim().length > 0)
    .map((t) => ({
      name: t.name.trim(),
      difficulty: (['baja', 'media', 'alta'].includes(t.difficulty) ? t.difficulty : difficulty) as StudyDifficulty,
    }));

  const totalHours = computeRecommendedHours(difficulty, topics);
  const unavailableDates = listUnavailableDays().map((u) => u.day_date);
  const todayStr = toLocalDateStr(new Date());

  const { sessions, explanation } = buildDistributedSessions({
    subject,
    examDate,
    difficulty,
    topics,
    totalHours,
    completedMinutes: 0,
    completedTopics: new Set<string>(),
    unavailableDates,
    startDate: todayStr,
  });

  const info = db
    .prepare(
      `INSERT INTO study_exams (subject, exam_date, difficulty, topics_json, total_recommended_hours, explanation)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(subject, examDate, difficulty, JSON.stringify(topics), totalHours, explanation);

  const examId = Number(info.lastInsertRowid);
  const insertSession = db.prepare(
    `INSERT INTO study_sessions (exam_id, session_date, topic, duration_minutes, is_review, status, notes)
     VALUES (?, ?, ?, ?, ?, 'pending', ?)`
  );
  for (const s of sessions) {
    insertSession.run(examId, s.session_date, s.topic, s.duration_minutes, s.is_review, s.notes);
  }

  logActivity(
    'PLANIFICADOR ESTUDIO',
    `Plan creado: ${subject}`,
    `${totalHours}h en ${sessions.length} sesiones hasta ${examDate}`
  );

  const exam = listStudyExams().find((e) => e.id === examId)!;
  const createdSessions = listStudySessions().filter((s) => s.exam_id === examId);
  return { exam, sessions: createdSessions };
}

export function rebalanceStudyPlans(targetExamId?: number): void {
  const exams = listStudyExams().filter((e) =>
    targetExamId !== undefined ? e.id === targetExamId : true
  );
  const unavailableDates = listUnavailableDays().map((u) => u.day_date);
  const todayStr = toLocalDateStr(new Date());

  for (const exam of exams) {
    const existing = listStudySessions().filter((s) => s.exam_id === exam.id);
    const completed = existing.filter((s) => s.status === 'completed');
    const completedMinutes = completed.reduce((acc, s) => acc + s.duration_minutes, 0);
    const completedTopics = new Set(
      completed.map((s) => s.topic.replace(/\s*\(parte \d+\/\d+\)$/, '').trim().toLowerCase())
    );

    // If everything is already completed, preserve and skip
    if (existing.length > 0 && completed.length === existing.length) {
      continue;
    }

    const { sessions, explanation } = buildDistributedSessions({
      subject: exam.subject,
      examDate: exam.exam_date,
      difficulty: exam.difficulty,
      topics: exam.topics,
      totalHours: exam.total_recommended_hours,
      completedMinutes,
      completedTopics,
      unavailableDates,
      startDate: todayStr,
    });

    db.prepare("DELETE FROM study_sessions WHERE exam_id = ? AND status != 'completed'").run(exam.id);
    const insertSession = db.prepare(
      `INSERT INTO study_sessions (exam_id, session_date, topic, duration_minutes, is_review, status, notes)
       VALUES (?, ?, ?, ?, ?, 'pending', ?)`
    );
    for (const s of sessions) {
      insertSession.run(exam.id, s.session_date, s.topic, s.duration_minutes, s.is_review, s.notes);
    }

    db.prepare('UPDATE study_exams SET explanation = ? WHERE id = ?').run(explanation, exam.id);
  }
}

export function updateStudySession(
  id: number,
  patch: Partial<{ status: 'pending' | 'completed' | 'skipped'; session_date: string; duration_minutes: number; topic: string; notes: string }>
): StudySession | null {
  const existing = db.prepare('SELECT * FROM study_sessions WHERE id = ?').get(id) as
    | {
        id: number;
        exam_id: number;
        session_date: string;
        topic: string;
        duration_minutes: number;
        is_review: number;
        status: 'pending' | 'completed' | 'skipped';
        notes: string;
      }
    | undefined;
  if (!existing) return null;

  const nextStatus = patch.status ?? existing.status;
  db.prepare(
    `UPDATE study_sessions
     SET status = ?, session_date = ?, duration_minutes = ?, topic = ?, notes = ?
     WHERE id = ?`
  ).run(
    nextStatus,
    patch.session_date ?? existing.session_date,
    patch.duration_minutes ?? existing.duration_minutes,
    patch.topic ?? existing.topic,
    patch.notes ?? existing.notes,
    id
  );

  // If skipped, rebalance remaining pending sessions for this exam
  if (nextStatus === 'skipped' && existing.status !== 'skipped') {
    rebalanceStudyPlans(existing.exam_id);
  }

  logActivity('PLANIFICADOR ESTUDIO', `Sesión ${nextStatus}`, `${existing.topic} (${existing.session_date})`);
  return listStudySessions().find((s) => s.id === id) ?? null;
}

export function getTodayStudyPromptSummary(): string {
  const todayStr = toLocalDateStr(new Date());
  const pendingToday = listStudySessions().filter(
    (s) => s.session_date === todayStr && s.status === 'pending'
  );
  if (pendingToday.length === 0) {
    return 'Hoy no tienes sesiones de estudio pendientes.';
  }
  const first = pendingToday[0];
  return `Recuerda estudiar ${first.subject}: hoy tienes programada tu sesión de ${first.topic} (${first.duration_minutes} minutos).`;
}
