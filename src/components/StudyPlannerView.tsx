import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarOff,
  Check,
  Edit3,
  GraduationCap,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { KapahSnapshot, StudyDifficulty, StudySession, StudyTopic } from '../types/kapah';

interface StudyPlannerViewProps {
  snapshot: KapahSnapshot;
  onRefresh: () => Promise<void>;
}

type SessionFilter = 'all' | 'today' | 'pending' | 'completed' | 'skipped';

function defaultExamDate(): string {
  const d = new Date(Date.now() + 7 * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const StudyPlannerView: React.FC<StudyPlannerViewProps> = ({ snapshot, onRefresh }) => {
  const [subject, setSubject] = useState('');
  const [examDate, setExamDate] = useState(defaultExamDate);
  const [difficulty, setDifficulty] = useState<StudyDifficulty>('media');
  const [topics, setTopics] = useState<StudyTopic[]>([
    { name: '', difficulty: 'media' },
  ]);
  const [submittingExam, setSubmittingExam] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [unavailDate, setUnavailDate] = useState(todayIso);
  const [unavailReason, setUnavailReason] = useState('Sin disponibilidad');
  const [rebalancing, setRebalancing] = useState(false);

  const [filter, setFilter] = useState<SessionFilter>('all');
  const [editingSessionId, setEditingSessionId] = useState<number | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editMinutes, setEditMinutes] = useState(60);

  const today = todayIso();

  const todayPendingMinutes = useMemo(
    () =>
      snapshot.studySessions
        .filter((s) => s.session_date === today && s.status === 'pending')
        .reduce((acc, s) => acc + s.duration_minutes, 0),
    [snapshot.studySessions, today]
  );

  const filteredSessions = useMemo(() => {
    return snapshot.studySessions.filter((s) => {
      if (filter === 'today') return s.session_date === today;
      if (filter === 'pending') return s.status === 'pending';
      if (filter === 'completed') return s.status === 'completed';
      if (filter === 'skipped') return s.status === 'skipped';
      return true;
    });
  }, [snapshot.studySessions, filter, today]);

  const addTopicRow = () => {
    setTopics((prev) => [...prev, { name: '', difficulty }]);
  };

  const updateTopic = (idx: number, patch: Partial<StudyTopic>) => {
    setTopics((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  };

  const removeTopicRow = (idx: number) => {
    setTopics((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !examDate) return;
    setSubmittingExam(true);
    setFeedback(null);
    try {
      const cleanTopics = topics
        .map((t) => ({ name: t.name.trim(), difficulty: t.difficulty }))
        .filter((t) => t.name.length > 0);

      const res = await fetch('/api/study/exams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: subject.trim(),
          exam_date: examDate,
          difficulty,
          topics: cleanTopics,
        }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const created = (await res.json()) as {
        exam: { total_recommended_hours: number; subject: string };
        sessions: StudySession[];
      };
      setSubject('');
      setTopics([{ name: '', difficulty: 'media' }]);
      setFeedback(
        `Plan creado para ${created.exam.subject}: ${created.exam.total_recommended_hours} h recomendadas repartidas en ${created.sessions.length} sesiones.`
      );
      await onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudo crear el examen.');
    } finally {
      setSubmittingExam(false);
    }
  };

  const deleteExam = async (id: number) => {
    await fetch(`/api/study/exams/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const updateSessionStatus = async (
    session: StudySession,
    status: 'pending' | 'completed' | 'skipped'
  ) => {
    await fetch(`/api/study/sessions/${session.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    await onRefresh();
  };

  const startEditSession = (session: StudySession) => {
    setEditingSessionId(session.id);
    setEditDate(session.session_date);
    setEditMinutes(session.duration_minutes);
  };

  const saveEditSession = async (id: number) => {
    await fetch(`/api/study/sessions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_date: editDate,
        duration_minutes: Math.max(15, Number(editMinutes) || 45),
      }),
    });
    setEditingSessionId(null);
    await onRefresh();
  };

  const blockUnavailableDay = async (dayDate: string, reasonText: string) => {
    if (!dayDate) return;
    setFeedback(null);
    const res = await fetch('/api/study/unavailable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        day_date: dayDate,
        reason: reasonText.trim() || 'Día bloqueado por el usuario',
      }),
    });
    if (res.ok) {
      setFeedback(`Día ${dayDate} bloqueado y sesiones pendientes rebalanceadas automáticamente.`);
      await onRefresh();
    }
  };

  const unblockDay = async (dayDate: string) => {
    await fetch(`/api/study/unavailable/${dayDate}`, { method: 'DELETE' });
    await onRefresh();
  };

  const handleRebalanceAll = async () => {
    setRebalancing(true);
    try {
      await fetch('/api/study/rebalance', { method: 'POST' });
      setFeedback('Calendario de estudio recalculado y sincronizado con Android TV.');
      await onRefresh();
    } finally {
      setRebalancing(false);
    }
  };

  const difficultyLabel = (d: StudyDifficulty) =>
    d === 'alta' ? 'Dificultad alta' : d === 'baja' ? 'Dificultad baja' : 'Dificultad media';

  const statusText = (s: StudySession['status']) =>
    s === 'completed' ? 'Completada' : s === 'skipped' ? 'Omitida' : 'Pendiente';

  return (
    <div className="space-y-6">
      {/* Header Summary Bar */}
      <section className="hud-panel rounded-2xl p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-sky-400/15 pb-4">
          <div className="flex items-start gap-3">
            <GraduationCap className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
            <div>
              <h1 className="font-display text-lg font-semibold text-slate-100">
                Planificador Inteligente de Estudio
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Calcula horas recomendadas por tema y dificultad, evita atracones el día previo, reserva repaso final y rebalancea días libres.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleRebalanceAll()}
            disabled={rebalancing}
            className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-4 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${rebalancing ? 'animate-spin' : ''}`} />
            Rebalancear plan
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <p className="text-xs text-slate-400">Exámenes activos</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {snapshot.studyExams.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Sesiones hoy pendientes</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-cyan-300 tabular-nums">
              {snapshot.stats.pendingStudyToday}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Carga pendiente hoy</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {todayPendingMinutes} min
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Días bloqueados</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-amber-300 tabular-nums">
              {snapshot.studyUnavailableDays.length}
            </p>
          </div>
        </div>

        {feedback && (
          <p className="mt-4 text-xs text-cyan-200 border-t border-sky-400/15 pt-3">
            {feedback}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Create Exam + Topics Form */}
        <section className="lg:col-span-7 hud-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-sky-400/15 pb-3">
            <BookOpen className="w-4 h-4 text-cyan-400" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Añadir Examen y Temario
            </h2>
          </div>

          <form onSubmit={handleCreateExam} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <label className="sm:col-span-6 space-y-1">
                <span className="text-slate-400">Asignatura / Examen</span>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ej: Matemáticas II"
                  className="w-full rounded-lg border border-sky-400/20 bg-slate-950/75 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </label>
              <label className="sm:col-span-3 space-y-1">
                <span className="text-slate-400">Fecha del examen</span>
                <input
                  type="date"
                  required
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="w-full rounded-lg border border-sky-400/20 bg-slate-950/75 px-2.5 py-2 text-xs font-mono text-slate-100"
                />
              </label>
              <label className="sm:col-span-3 space-y-1">
                <span className="text-slate-400">Dificultad global</span>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as StudyDifficulty)}
                  className="w-full rounded-lg border border-sky-400/20 bg-slate-950/75 px-2.5 py-2 text-xs text-slate-100"
                >
                  <option value="baja">Baja</option>
                  <option value="media">Media</option>
                  <option value="alta">Alta</option>
                </select>
              </label>
            </div>

            <div className="space-y-2 border-t border-sky-400/15 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-slate-300 font-medium">Temas del examen</span>
                <button
                  type="button"
                  onClick={addTopicRow}
                  className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" /> Añadir tema
                </button>
              </div>

              <div className="space-y-2">
                {topics.map((topic, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={topic.name}
                      onChange={(e) => updateTopic(idx, { name: e.target.value })}
                      placeholder={`Tema ${idx + 1} (ej: Integrales definidas)`}
                      className="col-span-7 rounded-lg border border-sky-400/20 bg-slate-950/75 px-3 py-2 text-xs text-slate-100"
                    />
                    <select
                      value={topic.difficulty}
                      onChange={(e) =>
                        updateTopic(idx, { difficulty: e.target.value as StudyDifficulty })
                      }
                      className="col-span-4 rounded-lg border border-sky-400/20 bg-slate-950/75 px-2 py-2 text-xs text-slate-200"
                    >
                      <option value="baja">Baja</option>
                      <option value="media">Media</option>
                      <option value="alta">Alta</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => removeTopicRow(idx)}
                      className="col-span-1 flex items-center justify-center p-2 text-slate-500 hover:text-rose-400 cursor-pointer"
                      aria-label="Quitar tema"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={submittingExam || !subject.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                {submittingExam ? 'Calculando plan...' : 'Generar plan de estudio'}
              </button>
            </div>
          </form>
        </section>

        {/* Unavailable Days Panel */}
        <section className="lg:col-span-5 hud-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-sky-400/15 pb-3">
            <div className="flex items-center gap-2">
              <CalendarOff className="w-4 h-4 text-cyan-400" />
              <h2 className="font-display text-base font-semibold text-slate-100">
                Días no disponibles
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void blockUnavailableDay(today, 'Día libre / sin estudio hoy')}
              className="text-xs font-medium text-amber-300 hover:text-amber-200 cursor-pointer whitespace-nowrap"
            >
              No puedo estudiar hoy
            </button>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Bloquea cualquier fecha ocupada y KAPAH repartirá automáticamente las sesiones pendientes en los días restantes previos al examen.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void blockUnavailableDay(unavailDate, unavailReason);
            }}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs"
          >
            <input
              type="date"
              value={unavailDate}
              onChange={(e) => setUnavailDate(e.target.value)}
              className="sm:col-span-5 rounded-lg border border-sky-400/20 bg-slate-950/75 px-2.5 py-2 font-mono text-slate-100"
            />
            <input
              type="text"
              value={unavailReason}
              onChange={(e) => setUnavailReason(e.target.value)}
              placeholder="Motivo"
              className="sm:col-span-7 rounded-lg border border-sky-400/20 bg-slate-950/75 px-3 py-2 text-slate-100"
            />
            <button
              type="submit"
              className="sm:col-span-12 rounded-lg border border-sky-400/25 bg-slate-900/70 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50 cursor-pointer"
            >
              Bloquear fecha y reajustar
            </button>
          </form>

          {snapshot.studyUnavailableDays.length === 0 ? (
            <p className="text-xs text-slate-500 pt-2">No hay días bloqueados actualmente.</p>
          ) : (
            <ul className="divide-y divide-sky-400/10 max-h-48 overflow-y-auto text-xs">
              {snapshot.studyUnavailableDays.map((d) => (
                <li key={d.day_date} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-amber-300 mr-2">{d.day_date}</span>
                    <span className="text-slate-300">{d.reason}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void unblockDay(d.day_date)}
                    className="p-1 text-slate-500 hover:text-cyan-300 cursor-pointer"
                    aria-label={`Desbloquear ${d.day_date}`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Configured Exams & Rationale */}
      <section className="hud-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
          <h2 className="font-display text-base font-semibold text-slate-100">
            Exámenes Planificados y Justificación de Carga
          </h2>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {snapshot.studyExams.length} examen(es)
          </span>
        </div>

        {snapshot.studyExams.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-400">
            Todavía no hay exámenes planificados. Añade tu primer examen arriba para generar un horario diario equilibrado.
          </div>
        ) : (
          <div className="divide-y divide-sky-400/10">
            {snapshot.studyExams.map((exam) => (
              <article key={exam.id} className="py-4 first:pt-1 last:pb-1 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-100">
                      {exam.subject}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono text-cyan-300">Examen {exam.exam_date}</span>
                      <span aria-hidden="true">·</span>
                      <span>{difficultyLabel(exam.difficulty)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-slate-200 tabular-nums">
                        {exam.total_recommended_hours} h totales
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{exam.topics.length} tema(s)</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void deleteExam(exam.id)}
                    className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                    aria-label={`Eliminar examen ${exam.subject}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">{exam.explanation}</p>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Session Calendar & Editor */}
      <section className="hud-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/15 pb-3">
          <h2 className="font-display text-base font-semibold text-slate-100">
            Calendario de Sesiones Diarias
          </h2>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-sky-400/20 bg-slate-950/70 p-1 text-xs">
            {(
              [
                { id: 'all', label: 'Todas' },
                { id: 'today', label: 'Hoy' },
                { id: 'pending', label: 'Pendientes' },
                { id: 'completed', label: 'Completadas' },
                { id: 'skipped', label: 'Omitidas' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-3 py-1 font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  filter === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredSessions.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">
            No hay sesiones de estudio en este filtro.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-sky-400/15 text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Fecha</th>
                  <th className="py-2.5 pr-4 font-medium">Asignatura y tema</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Duración</th>
                  <th className="py-2.5 pr-4 font-medium">Estado</th>
                  <th className="py-2.5 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-400/10">
                {filteredSessions.map((session) => {
                  const isEditing = editingSessionId === session.id;
                  const isToday = session.session_date === today;
                  return (
                    <tr key={session.id} className="hover:bg-slate-900/40">
                      <td className="py-3 pr-4 font-mono tabular-nums whitespace-nowrap text-slate-200">
                        {isEditing ? (
                          <input
                            type="date"
                            value={editDate}
                            onChange={(e) => setEditDate(e.target.value)}
                            className="rounded border border-sky-400/30 bg-slate-950 px-2 py-1 text-xs font-mono text-slate-100"
                          />
                        ) : (
                          <>
                            <span className={isToday ? 'text-cyan-300 font-semibold' : ''}>
                              {session.session_date}
                            </span>
                            {isToday && <span className="text-slate-400"> · Hoy</span>}
                          </>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <p className="text-sm font-medium text-slate-100">
                          {session.topic}
                        </p>
                        <p className="text-slate-400">
                          {session.subject}
                          {session.is_review === 1 ? ' · Repaso previo al examen' : ''}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums text-cyan-300 whitespace-nowrap">
                        {isEditing ? (
                          <input
                            type="number"
                            min={15}
                            max={360}
                            step={5}
                            value={editMinutes}
                            onChange={(e) => setEditMinutes(Number(e.target.value))}
                            className="w-20 rounded border border-sky-400/30 bg-slate-950 px-2 py-1 text-xs font-mono text-slate-100 text-right"
                          />
                        ) : (
                          `${session.duration_minutes} min`
                        )}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <span
                          className={
                            session.status === 'completed'
                              ? 'text-emerald-400 font-medium'
                              : session.status === 'skipped'
                                ? 'text-amber-300'
                                : 'text-slate-300'
                          }
                        >
                          {statusText(session.status)}
                        </span>
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void saveEditSession(session.id)}
                                className="rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
                              >
                                Guardar
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingSessionId(null)}
                                className="rounded border border-sky-400/20 px-2 py-1 text-xs text-slate-300 cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </>
                          ) : (
                            <>
                              {session.status !== 'completed' && (
                                <button
                                  type="button"
                                  onClick={() => void updateSessionStatus(session, 'completed')}
                                  className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                                >
                                  <Check className="w-3 h-3" /> Completar
                                </button>
                              )}
                              {session.status === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => void updateSessionStatus(session, 'skipped')}
                                  className="rounded border border-amber-500/30 px-2.5 py-1 text-xs text-amber-300 hover:bg-amber-500/10 cursor-pointer"
                                >
                                  Omitir
                                </button>
                              )}
                              {session.status !== 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => void updateSessionStatus(session, 'pending')}
                                  className="rounded border border-sky-400/20 px-2.5 py-1 text-xs text-slate-300 hover:border-cyan-400/40 cursor-pointer"
                                >
                                  Reabrir
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => startEditSession(session)}
                                className="p-1.5 text-slate-400 hover:text-cyan-300 cursor-pointer"
                                aria-label="Editar sesión"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
