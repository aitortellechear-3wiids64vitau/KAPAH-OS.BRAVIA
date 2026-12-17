import React, { useState } from 'react';
import { Bell, Calendar, Check, Plus, Smartphone, Target, Trash2, Upload } from 'lucide-react';
import type { KapahSnapshot } from '../types/kapah';

interface LifeViewProps {
  snapshot: KapahSnapshot;
  onRefresh: () => Promise<void>;
}

export const LifeView: React.FC<LifeViewProps> = ({ snapshot, onRefresh }) => {
  const [goalTitle, setGoalTitle] = useState('');
  const [goalCategory, setGoalCategory] = useState('Personal');
  const [goalDate, setGoalDate] = useState('');

  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [taskDue, setTaskDue] = useState('');

  const [evTitle, setEvTitle] = useState('');
  const [evStart, setEvStart] = useState('');
  const [evLocation, setEvLocation] = useState('');

  const [remTitle, setRemTitle] = useState('');
  const [remType, setRemType] = useState<'time' | 'presence'>('time');

  const [icsStatus, setIcsStatus] = useState<string | null>(null);

  const createGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    await fetch('/api/goals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: goalTitle.trim(),
        category: goalCategory,
        target_date: goalDate || null,
      }),
    });
    setGoalTitle('');
    setGoalDate('');
    await onRefresh();
  };

  const updateGoalProgress = async (id: number, progress: number) => {
    await fetch(`/api/goals/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ progress }),
    });
    await onRefresh();
  };

  const deleteGoal = async (id: number) => {
    await fetch(`/api/goals/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const createTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    await fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: taskTitle.trim(),
        priority: taskPriority,
        due_date: taskDue || null,
      }),
    });
    setTaskTitle('');
    setTaskDue('');
    await onRefresh();
  };

  const toggleTask = async (id: number, status: string) => {
    await fetch(`/api/tasks/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: status === 'completed' ? 'pending' : 'completed' }),
    });
    await onRefresh();
  };

  const deleteTask = async (id: number) => {
    await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const createEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim() || !evStart) return;
    await fetch('/api/calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: evTitle.trim(),
        start_time: evStart,
        end_time: evStart,
        location: evLocation.trim(),
      }),
    });
    setEvTitle('');
    setEvStart('');
    setEvLocation('');
    await onRefresh();
  };

  const deleteEvent = async (id: number) => {
    await fetch(`/api/calendar/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const createReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    await fetch('/api/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: remTitle.trim(), trigger_type: remType }),
    });
    setRemTitle('');
    await onRefresh();
  };

  const toggleReminder = async (id: number, isDone: number) => {
    await fetch(`/api/reminders/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_done: isDone === 0 }),
    });
    await onRefresh();
  };

  const handleIcsUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const icsContent = String(reader.result || '');
      const res = await fetch('/api/integrations/apple/import-ics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ icsContent }),
      });
      const data = (await res.json()) as { imported: number; skippedDuplicates: number };
      setIcsStatus(
        `Importación Apple Calendar completada: ${data.imported} evento(s) añadido(s), ${data.skippedDuplicates} duplicado(s) evitado(s).`
      );
      await onRefresh();
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Objetivos */}
        <section className="hud-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-sky-400/15 pb-3">
            <Target className="w-4 h-4 text-cyan-400" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Objetivos Personales
            </h2>
          </div>

          <form onSubmit={createGoal} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              placeholder="Nuevo objetivo..."
              className="sm:col-span-6 rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <select
              value={goalCategory}
              onChange={(e) => setGoalCategory(e.target.value)}
              className="sm:col-span-3 rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
            >
              <option value="Personal">Personal</option>
              <option value="Tecnología">Tecnología</option>
              <option value="Salud">Salud</option>
              <option value="Trabajo">Trabajo</option>
            </select>
            <input
              type="date"
              value={goalDate}
              onChange={(e) => setGoalDate(e.target.value)}
              className="sm:col-span-3 rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200"
            />
            <button
              type="submit"
              className="sm:col-span-12 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Añadir objetivo
            </button>
          </form>

          <div className="divide-y divide-sky-400/10">
            {snapshot.goals.map((g) => (
              <div key={g.id} className="py-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-100">{g.title}</p>
                    <p className="text-xs text-slate-400">
                      {g.category}
                      {g.target_date ? ` · Fecha límite ${g.target_date}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteGoal(g.id)}
                    className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={g.progress}
                    onChange={(e) => void updateGoalProgress(g.id, Number(e.target.value))}
                    className="flex-1 accent-cyan-400 cursor-pointer"
                  />
                  <span className="font-mono text-xs text-cyan-300 tabular-nums w-10 text-right">
                    {g.progress}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Tareas */}
        <section className="hud-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-sky-400/15 pb-3">
            <Check className="w-4 h-4 text-cyan-400" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Gestión de Tareas
            </h2>
          </div>

          <form onSubmit={createTask} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Nueva tarea..."
              className="sm:col-span-6 rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as 'low' | 'medium' | 'high')}
              className="sm:col-span-3 rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200"
            >
              <option value="high">Alta</option>
              <option value="medium">Media</option>
              <option value="low">Baja</option>
            </select>
            <input
              type="date"
              value={taskDue}
              onChange={(e) => setTaskDue(e.target.value)}
              className="sm:col-span-3 rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200"
            />
            <button
              type="submit"
              className="sm:col-span-12 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Añadir tarea
            </button>
          </form>

          <ul className="divide-y divide-sky-400/10 max-h-96 overflow-y-auto">
            {snapshot.tasks.map((t) => {
              const done = t.status === 'completed';
              return (
                <li key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => void toggleTask(t.id, t.status)}
                    className="flex items-center gap-3 text-left cursor-pointer min-w-0"
                  >
                    <span
                      className={`h-5 w-5 shrink-0 rounded border flex items-center justify-center ${
                        done
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
                          : 'border-slate-600'
                      }`}
                    >
                      {done && <Check className="w-3.5 h-3.5" />}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-sm truncate ${
                          done ? 'line-through text-slate-500' : 'text-slate-100'
                        }`}
                      >
                        {t.title}
                      </p>
                      <p className="text-xs text-slate-400">
                        Prioridad {t.priority}
                        {t.due_date ? ` · ${t.due_date}` : ''} · {t.source}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteTask(t.id)}
                    className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* Calendar + Reminders + Apple Sync */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 hud-panel rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/15 pb-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-cyan-400" />
              <h2 className="font-display text-base font-semibold text-slate-100">
                Calendario (Demostración e Importación Apple .ics)
              </h2>
            </div>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Importar .ics Apple
              <input type="file" accept=".ics,text/calendar" onChange={handleIcsUpload} className="hidden" />
            </label>
          </div>

          {icsStatus && (
            <p className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">
              {icsStatus}
            </p>
          )}

          <form onSubmit={createEvent} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={evTitle}
              onChange={(e) => setEvTitle(e.target.value)}
              placeholder="Título del evento..."
              className="sm:col-span-5 rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-sm text-slate-100"
            />
            <input
              type="datetime-local"
              value={evStart}
              onChange={(e) => setEvStart(e.target.value)}
              className="sm:col-span-4 rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200"
            />
            <input
              type="text"
              value={evLocation}
              onChange={(e) => setEvLocation(e.target.value)}
              placeholder="Lugar"
              className="sm:col-span-3 rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200"
            />
            <button
              type="submit"
              className="sm:col-span-12 rounded-lg bg-blue-600 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              Añadir evento al calendario
            </button>
          </form>

          <ul className="divide-y divide-sky-400/10 max-h-72 overflow-y-auto">
            {snapshot.calendarEvents.map((ev) => (
              <li key={ev.id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-100">
                    {ev.title}{' '}
                    {ev.is_demo === 1 && (
                      <span className="text-xs font-mono text-amber-300">· Demo</span>
                    )}
                  </p>
                  <p className="text-xs text-slate-400 font-mono">
                    {ev.start_time.replace('T', ' ').slice(0, 16)} · {ev.source}
                    {ev.location ? ` · ${ev.location}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteEvent(ev.id)}
                  className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* Reminders + Apple Shortcuts */}
        <section className="lg:col-span-5 hud-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-sky-400/15 pb-3">
            <Bell className="w-4 h-4 text-cyan-400" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Recordatorios y Atajos iOS
            </h2>
          </div>

          <form onSubmit={createReminder} className="flex gap-2">
            <input
              type="text"
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="Nuevo recordatorio..."
              className="flex-1 rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
            />
            <select
              value={remType}
              onChange={(e) => setRemType(e.target.value as 'time' | 'presence')}
              className="rounded-lg border border-sky-400/20 bg-slate-950/70 px-2 py-2 text-xs text-slate-200"
            >
              <option value="time">Hora</option>
              <option value="presence">Presencia</option>
            </select>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              Crear
            </button>
          </form>

          <ul className="divide-y divide-sky-400/10 max-h-48 overflow-y-auto">
            {snapshot.reminders.map((rem) => (
              <li key={rem.id} className="py-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void toggleReminder(rem.id, rem.is_done)}
                  className="flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <span
                    className={`h-4 w-4 rounded border flex items-center justify-center ${
                      rem.is_done
                        ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
                        : 'border-slate-600'
                    }`}
                  >
                    {rem.is_done === 1 && <Check className="w-3 h-3" />}
                  </span>
                  <span
                    className={`text-xs ${
                      rem.is_done ? 'line-through text-slate-500' : 'text-slate-200'
                    }`}
                  >
                    {rem.title}
                  </span>
                </button>
                <span className="text-[11px] text-slate-400">{rem.trigger_type}</span>
              </li>
            ))}
          </ul>

          <div className="border-t border-sky-400/15 pt-3 space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-cyan-300">
              <Smartphone className="w-3.5 h-3.5" />
              Webhook para Atajos de iOS (iPhone 16 Plus / Mac)
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Sincroniza Modos de Concentración y Recordatorios de Apple sin duplicar eventos enviando un POST JSON a:
            </p>
            <pre className="rounded-lg bg-slate-950/90 border border-sky-400/15 p-2.5 text-[11px] font-mono text-cyan-200 overflow-x-auto">
{`POST /api/webhooks/apple-shortcut
Header: x-kapah-secret: <APPLE_SHORTCUT_SECRET>
Body: { "type": "focus_mode", "focus_mode": "Descanso" }`}
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
};
