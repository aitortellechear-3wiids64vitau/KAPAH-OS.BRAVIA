import { GoogleGenAI } from '@google/genai';
import {
  db,
  getAiProviderStates,
  getBraviaSchedule,
  getChatSummaryState,
  getSystemFlags,
  listCalendarEvents,
  listChatMessages,
  listDevices,
  listGoals,
  listMemories,
  listReminders,
  listRoutines,
  listStudyExams,
  listStudySessions,
  listTasks,
  listTimers,
  logActivity,
  recordAiProviderResult,
  setSystemFlag,
  upsertChatSummaryState,
} from './db.ts';
import { controlSonyBravia, executeRoutine } from './integrations.ts';
import { getTodayStudyPromptSummary, rebalanceStudyPlans, updateStudySession } from './study.ts';
import { getTransitLiveStatus } from './transit.ts';
import { broadcastEvent } from './ws.ts';
import type { AiCapabilitiesStatus, FreeAiProviderId } from '../src/types/kapah.ts';

const FAILOVER_SEQUENCE: FreeAiProviderId[] = ['groq', 'gemini', 'openrouter', 'mistral'];

const PROVIDER_MODELS: Record<FreeAiProviderId, string[]> = {
  groq: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'],
  gemini: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
  openrouter: ['openrouter/free', 'google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free'],
  mistral: ['mistral-small-latest', 'open-mistral-nemo'],
};

const EXTRA_FREE_ALLOWLIST: Record<FreeAiProviderId, string[]> = {
  groq: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3-32b'],
  gemini: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
  openrouter: ['openrouter/free', 'google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free'],
  mistral: ['mistral-small-latest', 'open-mistral-nemo'],
};

export function getDefaultModelForProvider(provider: FreeAiProviderId): string {
  return PROVIDER_MODELS[provider][0];
}

export function isFreeModelAllowed(provider: FreeAiProviderId, model: string): boolean {
  const clean = model.trim();
  if (!clean) return false;
  if (provider === 'openrouter') {
    return clean === 'openrouter/free' || clean.endsWith(':free');
  }
  return EXTRA_FREE_ALLOWLIST[provider].includes(clean);
}

export function assertFreeModelAllowed(provider: FreeAiProviderId, model: string): string {
  const clean = model.trim();
  if (!isFreeModelAllowed(provider, clean)) {
    throw new Error(
      `Bloqueo económico KAPAH: el modelo "${clean}" no pertenece a la lista gratuita permanente sin tarjeta de ${provider}. Permitidos: ${PROVIDER_MODELS[provider].join(', ')}.`
    );
  }
  return clean;
}

function getApiKey(): string | undefined {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return undefined;
  return key;
}

function getGroqKey(): string | undefined {
  const key = process.env.GROQ_API_KEY?.trim();
  return key || undefined;
}

function getOpenRouterKey(): string | undefined {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  return key || undefined;
}

function getMistralKey(): string | undefined {
  const key = process.env.MISTRAL_API_KEY?.trim();
  return key || undefined;
}

function getProviderKey(provider: FreeAiProviderId): string | undefined {
  if (provider === 'groq') return getGroqKey();
  if (provider === 'gemini') return getApiKey();
  if (provider === 'openrouter') return getOpenRouterKey();
  return getMistralKey();
}

function getProviderDisplayName(provider: FreeAiProviderId): string {
  switch (provider) {
    case 'groq':
      return 'Groq Cloud Free Tier';
    case 'gemini':
      return 'Google Gemini API (AI Studio gratuito)';
    case 'openrouter':
      return 'OpenRouter (:free sin tarjeta)';
    case 'mistral':
      return 'Mistral Studio Free Mode';
  }
}

export function getAiCapabilitiesStatus(): AiCapabilitiesStatus {
  const flags = getSystemFlags();
  const states = getAiProviderStates();
  const summaryState = getChatSummaryState();
  const now = Date.now();

  const stateFor = (id: FreeAiProviderId) => {
    const row = states.get(id);
    const activeCooldown =
      row && row.cooldown_until_ms > now ? new Date(row.cooldown_until_ms).toISOString() : null;
    return {
      cooldownUntil: activeCooldown,
      requestsToday: row?.requests_today ?? 0,
      lastError: row?.last_error ? row.last_error : null,
    };
  };

  return {
    activeProvider: flags.aiProvider,
    activeModel: flags.aiModel,
    briefTvReplies: flags.briefTvReplies,
    rememberPreferences: flags.rememberPreferences,
    economicGuardActive: true,
    economicGuardNote:
      'Bloqueo económico estricto activo (0 €): solo modelos gratuitos permanentes sin tarjeta ni facturación automática.',
    failoverOrder: [
      flags.aiProvider,
      ...FAILOVER_SEQUENCE.filter((p) => p !== flags.aiProvider),
    ],
    summaryInfo: {
      hasSummary: Boolean(summaryState.summary_text),
      summarizedCount: summaryState.summarized_count,
      updatedAt: summaryState.updated_at || null,
    },
    providers: [
      {
        id: 'groq',
        name: getProviderDisplayName('groq'),
        configured: Boolean(getGroqKey()),
        freeTierInfo:
          'Proveedor principal gratuito permanente sin tarjeta. Modelos activos openai/gpt-oss-20b y 120b compatibles con herramientas.',
        rateLimits: '10 RPM · 100 RPD · 8.000 TPM · 200.000 TPD',
        requiresCard: false,
        ...stateFor('groq'),
        models: PROVIDER_MODELS.groq,
      },
      {
        id: 'gemini',
        name: getProviderDisplayName('gemini'),
        configured: Boolean(getApiKey()),
        freeTierInfo:
          'Respaldo multimodal permanente en AI Studio sin facturación activada (modelos de pago bloqueados).',
        rateLimits: 'Nivel gratuito AI Studio (RPM/RPD dinámicos sin coste)',
        requiresCard: false,
        ...stateFor('gemini'),
        models: PROVIDER_MODELS.gemini,
      },
      {
        id: 'openrouter',
        name: getProviderDisplayName('openrouter'),
        configured: Boolean(getOpenRouterKey()),
        freeTierInfo:
          'Enrutador oficial openrouter/free y modelos comunitarios :free sin saldo ni tarjeta.',
        rateLimits: '20 RPM · 50 RPD (reinicio diario 00:00 UTC)',
        requiresCard: false,
        ...stateFor('openrouter'),
        models: PROVIDER_MODELS.openrouter,
      },
      {
        id: 'mistral',
        name: getProviderDisplayName('mistral'),
        configured: Boolean(getMistralKey()),
        freeTierInfo:
          'Modo Free Prototyping de Mistral AI sin tarjeta de crédito para respaldo adicional en texto.',
        rateLimits: 'Modo gratuito con límite estricto de RPS/TPM',
        requiresCard: false,
        ...stateFor('mistral'),
        models: PROVIDER_MODELS.mistral,
      },
    ],
  };
}

let sharedAi: GoogleGenAI | null = null;
let sharedAudioAi: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const key = getApiKey();
  if (!key) {
    throw new Error(
      'GEMINI_API_KEY no está configurada en el servidor (.env / Secrets).'
    );
  }
  if (!sharedAi) {
    sharedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' }, timeout: 22000 },
    });
  }
  return sharedAi;
}

function getAudioAiClient(): GoogleGenAI {
  const key = getApiKey();
  if (!key) {
    throw new Error(
      'GEMINI_API_KEY no está configurada en el servidor (.env / Secrets).'
    );
  }
  if (!sharedAudioAi) {
    sharedAudioAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' }, timeout: 22000 },
    });
  }
  return sharedAudioAi;
}

async function withAiTimeout<T>(promise: Promise<T>, label: string, ms = 22000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Tiempo de espera agotado (${Math.round(ms / 1000)}s) al consultar ${label}.`));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const kapahTools = [
  {
    type: 'function' as const,
    name: 'create_task',
    description: 'Crea una tarea en SQLite.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título breve.' },
        priority: { type: 'string', description: 'low, medium o high.' },
        due_date: { type: 'string', description: 'Fecha YYYY-MM-DD opcional.' },
        notes: { type: 'string', description: 'Notas.' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'complete_task',
    description: 'Completa tarea por ID.',
    parameters: {
      type: 'object',
      properties: {
        task_id: { type: 'number', description: 'ID numérico.' },
      },
      required: ['task_id'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_goal',
    description: 'Crea un objetivo personal.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título.' },
        category: { type: 'string', description: 'Categoría.' },
        target_date: { type: 'string', description: 'YYYY-MM-DD.' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_reminder',
    description: 'Crea recordatorio por fecha/hora o presencia.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Texto.' },
        trigger_type: { type: 'string', description: 'time o presence.' },
        trigger_time: { type: 'string', description: 'ISO YYYY-MM-DDTHH:MM:00.' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_timer',
    description: 'Inicia un temporizador persistente.',
    parameters: {
      type: 'object',
      properties: {
        minutes: { type: 'number', description: 'Minutos.' },
        seconds: { type: 'number', description: 'Segundos.' },
        label: { type: 'string', description: 'Etiqueta.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'list_timers',
    description: 'Lista temporizadores activos.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function' as const,
    name: 'get_study_plan',
    description: 'Consulta exámenes y sesiones de estudio.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function' as const,
    name: 'mark_study_session_completed',
    description: 'Completa sesión de estudio por ID.',
    parameters: {
      type: 'object',
      properties: {
        session_id: { type: 'number', description: 'ID de sesión.' },
      },
      required: ['session_id'],
    },
  },
  {
    type: 'function' as const,
    name: 'mark_study_day_unavailable',
    description: 'Marca día no disponible y reajusta plan de estudio.',
    parameters: {
      type: 'object',
      properties: {
        day_date: { type: 'string', description: 'YYYY-MM-DD.' },
        reason: { type: 'string', description: 'Motivo.' },
      },
      required: ['day_date'],
    },
  },
  {
    type: 'function' as const,
    name: 'save_authorized_memory',
    description: 'Guarda memoria autorizada por el usuario.',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Dato autorizado.' },
        category: { type: 'string', description: 'Categoría.' },
      },
      required: ['content'],
    },
  },
  {
    type: 'function' as const,
    name: 'trigger_routine',
    description: 'Ejecuta una rutina (Modo Descanso, Llegada a Casa).',
    parameters: {
      type: 'object',
      properties: {
        routine_name: { type: 'string', description: 'Nombre.' },
      },
      required: ['routine_name'],
    },
  },
  {
    type: 'function' as const,
    name: 'control_bravia_tv',
    description: 'Controla Sony Bravia KD-32W800 (power_on, power_off, set_volume).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', description: 'power_on, power_off o set_volume.' },
        volume: { type: 'number', description: 'Volumen 0..100.' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function' as const,
    name: 'get_next_bus',
    description: 'Consulta bus EMT Madrid (por defecto parada 5255, línea 174).',
    parameters: {
      type: 'object',
      properties: {
        stop_id: { type: 'string', description: 'Parada (defecto 5255).' },
        line_filter: { type: 'string', description: 'Línea (defecto 174).' },
      },
    },
  },
];

function toOpenAiTools() {
  return kapahTools.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));
}

async function executeKapahTool(
  name: string,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (name === 'create_task') {
    const title = String(args.title || '').trim();
    if (!title) return { ok: false, error: 'Título vacío.' };
    const priority = ['low', 'medium', 'high'].includes(String(args.priority))
      ? String(args.priority)
      : 'medium';
    const dueDate = args.due_date ? String(args.due_date) : null;
    const notes = args.notes ? String(args.notes) : '';
    const res = db
      .prepare(
        'INSERT INTO tasks (title, notes, priority, status, due_date, source) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(title, notes, priority, 'pending', dueDate, 'kapah_brain');
    logActivity('KAPAH BRAIN', 'Tarea creada por asistente', title);
    broadcastEvent('state:changed', { entity: 'tasks' });
    return { ok: true, id: Number(res.lastInsertRowid), title };
  }

  if (name === 'complete_task') {
    const id = Number(args.task_id);
    if (!Number.isFinite(id)) return { ok: false, error: 'ID inválido.' };
    const res = db
      .prepare("UPDATE tasks SET status = 'completed', updated_at = datetime('now') WHERE id = ?")
      .run(id);
    if (res.changes === 0) return { ok: false, error: 'Tarea no encontrada.' };
    logActivity('KAPAH BRAIN', 'Tarea completada por asistente', `ID #${id}`);
    broadcastEvent('state:changed', { entity: 'tasks' });
    return { ok: true, completed_id: id };
  }

  if (name === 'create_goal') {
    const title = String(args.title || '').trim();
    if (!title) return { ok: false, error: 'Título vacío.' };
    const category = args.category ? String(args.category) : 'Personal';
    const description = args.description ? String(args.description) : '';
    const targetDate = args.target_date ? String(args.target_date) : null;
    const res = db
      .prepare(
        'INSERT INTO goals (title, description, category, progress, target_date, status) VALUES (?, ?, ?, 0, ?, ?)'
      )
      .run(title, description, category, targetDate, 'active');
    logActivity('KAPAH BRAIN', 'Objetivo creado por asistente', title);
    broadcastEvent('state:changed', { entity: 'goals' });
    return { ok: true, id: Number(res.lastInsertRowid), title };
  }

  if (name === 'create_reminder') {
    const title = String(args.title || '').trim();
    if (!title) return { ok: false, error: 'Título vacío.' };
    const triggerType = args.trigger_type === 'presence' ? 'presence' : 'time';
    const triggerTime = args.trigger_time ? String(args.trigger_time) : null;
    const res = db
      .prepare(
        'INSERT INTO reminders (title, trigger_time, trigger_type, is_done, source) VALUES (?, ?, ?, 0, ?)'
      )
      .run(title, triggerTime, triggerType, 'kapah_brain');
    logActivity('KAPAH BRAIN', 'Recordatorio creado', `${title}${triggerTime ? ` (${triggerTime})` : ''}`);
    broadcastEvent('state:changed', { entity: 'reminders' });
    return { ok: true, id: Number(res.lastInsertRowid), title, triggerTime };
  }

  if (name === 'create_timer') {
    const mins = Number(args.minutes || 0);
    const secs = Number(args.seconds || 0);
    const totalSeconds = Math.max(5, Math.round(mins * 60 + secs));
    const label = String(args.label || '').trim() || `Temporizador ${Math.round(totalSeconds / 60)} min`;
    const targetEpochMs = Date.now() + totalSeconds * 1000;
    const res = db
      .prepare(
        "INSERT INTO timers (label, duration_seconds, target_epoch_ms, status) VALUES (?, ?, ?, 'running')"
      )
      .run(label, totalSeconds, targetEpochMs);
    const id = Number(res.lastInsertRowid);
    logActivity('TEMPORIZADOR', 'Temporizador iniciado por voz', `${label} (${totalSeconds}s)`);
    broadcastEvent('timer:created', { id, label, duration_seconds: totalSeconds, target_epoch_ms: targetEpochMs });
    broadcastEvent('state:changed', { entity: 'timers' });
    return { ok: true, id, label, duration_seconds: totalSeconds, target_epoch_ms: targetEpochMs };
  }

  if (name === 'list_timers') {
    const now = Date.now();
    const timers = listTimers()
      .filter((t) => t.status === 'running')
      .map((t) => ({
        id: t.id,
        label: t.label,
        remainingSeconds: Math.max(0, Math.round((t.target_epoch_ms - now) / 1000)),
      }));
    return { ok: true, timers };
  }

  if (name === 'get_study_plan') {
    const exams = listStudyExams();
    const sessions = listStudySessions();
    const todayPrompt = getTodayStudyPromptSummary();
    return {
      ok: true,
      todayPrompt,
      exams: exams.map((e) => ({
        id: e.id,
        subject: e.subject,
        exam_date: e.exam_date,
        difficulty: e.difficulty,
        total_recommended_hours: e.total_recommended_hours,
        explanation: e.explanation,
      })),
      upcomingSessions: sessions.filter((s) => s.status === 'pending').slice(0, 8),
    };
  }

  if (name === 'mark_study_session_completed') {
    const id = Number(args.session_id);
    if (!Number.isFinite(id)) return { ok: false, error: 'ID de sesión inválido.' };
    const updated = updateStudySession(id, { status: 'completed' });
    if (!updated) return { ok: false, error: 'Sesión no encontrada.' };
    broadcastEvent('state:changed', { entity: 'study' });
    return { ok: true, session: updated };
  }

  if (name === 'mark_study_day_unavailable') {
    const dayDate = String(args.day_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const reason = String(args.reason || 'Día no disponible según usuario');
    db.prepare(
      'INSERT INTO study_unavailable_days (day_date, reason) VALUES (?, ?) ON CONFLICT(day_date) DO UPDATE SET reason = excluded.reason'
    ).run(dayDate, reason);
    rebalanceStudyPlans();
    logActivity('PLANIFICADOR ESTUDIO', 'Día marcado no disponible y plan reajustado', dayDate);
    broadcastEvent('state:changed', { entity: 'study' });
    return { ok: true, dayDate, rebalanced: true };
  }

  if (name === 'save_authorized_memory') {
    if (!getSystemFlags().rememberPreferences) {
      return {
        ok: false,
        error: 'El guardado de memoria y preferencias está desactivado en Configuración de privacidad.',
      };
    }
    const content = String(args.content || '').trim();
    if (!content) return { ok: false, error: 'Contenido vacío.' };
    const category = args.category ? String(args.category) : 'Autorizado';
    const res = db
      .prepare('INSERT INTO memories (content, category, authorized_by_user) VALUES (?, ?, 1)')
      .run(content, category);
    logActivity('KAPAH BRAIN', 'Memoria autorizada guardada', content);
    broadcastEvent('state:changed', { entity: 'memories' });
    return { ok: true, id: Number(res.lastInsertRowid), saved: content };
  }

  if (name === 'trigger_routine') {
    const nameQuery = String(args.routine_name || '').toLowerCase();
    const routine = listRoutines().find((r) => r.name.toLowerCase().includes(nameQuery));
    if (!routine) return { ok: false, error: 'Rutina no encontrada.' };
    const outcome = await executeRoutine(routine);
    broadcastEvent('state:changed', { entity: 'routines' });
    return { ok: true, outcome };
  }

  if (name === 'control_bravia_tv') {
    const action = String(args.action);
    if (action !== 'power_on' && action !== 'power_off' && action !== 'set_volume') {
      return { ok: false, error: 'Acción no válida.' };
    }
    const res = await controlSonyBravia({
      action,
      volume: typeof args.volume === 'number' ? args.volume : undefined,
    });
    broadcastEvent('state:changed', { entity: 'devices' });
    return res;
  }

  if (name === 'get_next_bus') {
    const stopId = args.stop_id ? String(args.stop_id).trim() : undefined;
    const lineFilter = args.line_filter ? String(args.line_filter).trim() : undefined;
    const transit = await getTransitLiveStatus({ stopId, lineFilter });
    return {
      dataMode: transit.dataMode,
      statusMessage: transit.statusMessage,
      stopId: transit.config.stop_id,
      stopName: transit.config.stop_name,
      city: transit.config.city,
      lastCheckedAt: transit.lastCheckedAt,
      departures: transit.departures.slice(0, 4),
      incidents: transit.incidents,
    };
  }

  return { ok: false, error: `Herramienta desconocida: ${name}` };
}

/**
 * Compacts older chat turns into `chat_summaries` without spending LLM tokens,
 * keeping the most recent turns verbatim so 50+ turn conversations stay coherent
 * while staying safely under Groq's 8,000 TPM free limit.
 */
export function compactChatHistoryIfNeeded(keepRecent = 6): {
  summaryText: string;
  summarizedCount: number;
} {
  const allRows = db
    .prepare('SELECT id, role, content, tools_used FROM chat_messages ORDER BY id ASC')
    .all() as Array<{ id: number; role: string; content: string; tools_used: string | null }>;

  const currentSummary = getChatSummaryState();
  if (allRows.length <= keepRecent) {
    return {
      summaryText: currentSummary.summary_text,
      summarizedCount: currentSummary.summarized_count,
    };
  }

  const cutoffIdx = allRows.length - keepRecent;
  const olderSlice = allRows.slice(0, cutoffIdx);
  const unsummarized = olderSlice.filter((m) => m.id > currentSummary.last_message_id);

  if (unsummarized.length === 0) {
    return {
      summaryText: currentSummary.summary_text,
      summarizedCount: currentSummary.summarized_count,
    };
  }

  const snippets = unsummarized.map((m) => {
    const clean = m.content.replace(/\s+/g, ' ').trim().slice(0, 95);
    const toolsNote = m.tools_used ? ` [acciones:${m.tools_used}]` : '';
    return `${m.role === 'user' ? 'U' : 'K'}: ${clean}${toolsNote}`;
  });

  const combinedLines = [
    ...(currentSummary.summary_text ? [currentSummary.summary_text] : []),
    ...snippets,
  ];
  let compacted = combinedLines.join(' | ');
  if (compacted.length > 680) {
    compacted = `… ${compacted.slice(compacted.length - 660)}`;
  }

  const lastId = unsummarized[unsummarized.length - 1].id;
  const totalCount = currentSummary.summarized_count + unsummarized.length;
  upsertChatSummaryState(compacted, lastId, totalCount);

  return {
    summaryText: compacted,
    summarizedCount: totalCount,
  };
}

function buildCompactContextPrompt(): {
  contextBlock: string;
  recentTurns: Array<{ role: 'user' | 'assistant'; content: string }>;
} {
  const flags = getSystemFlags();
  const goals = listGoals().filter((g) => g.status === 'active').slice(0, 5);
  const tasks = listTasks().filter((t) => t.status !== 'completed').slice(0, 8);
  const events = listCalendarEvents().slice(0, 5);
  const reminders = listReminders().filter((r) => !r.is_done).slice(0, 6);
  const now = Date.now();
  const timers = listTimers().filter((t) => t.status === 'running' && t.target_epoch_ms > now);
  const studyExams = listStudyExams().slice(0, 4);
  const studySessions = listStudySessions().filter((s) => s.status === 'pending').slice(0, 5);
  const braviaSchedule = getBraviaSchedule();
  const memories = flags.rememberPreferences ? listMemories().slice(0, 8) : [];
  const devices = listDevices();
  const routines = listRoutines();

  const { summaryText } = compactChatHistoryIfNeeded(6);
  const recentTurns = listChatMessages(6).map((m) => ({
    role: m.role,
    content: m.content.slice(0, 260),
  }));

  const contextLines = [
    `Hora servidor: ${new Date().toISOString()} | Operador: ${flags.operatorName} | Foco: ${flags.focusMode} | Silencio: ${flags.notificationsMuted}`,
    timers.length > 0
      ? `Timers activos: ${timers.map((t) => `#${t.id} ${t.label} (${Math.max(0, Math.round((t.target_epoch_ms - now) / 1000))}s)`).join('; ')}`
      : 'Timers activos: ninguno',
    studyExams.length > 0
      ? `Exámenes: ${studyExams.map((e) => `${e.subject} (${e.exam_date}, ${e.difficulty})`).join('; ')}`
      : 'Exámenes: ninguno',
    studySessions.length > 0
      ? `Sesiones pendientes: ${studySessions.map((s) => `#${s.id} ${s.session_date} ${s.subject}:${s.topic} (${s.duration_minutes}m)`).join('; ')}`
      : 'Sesiones estudio pendientes: ninguna',
    `Bravia L-V=${Boolean(braviaSchedule.weekdays_only)} ON=${braviaSchedule.power_on_time} OFF=${braviaSchedule.power_off_time}`,
    goals.length > 0
      ? `Objetivos: ${goals.map((g) => `#${g.id} ${g.title} (${g.progress}%)`).join('; ')}`
      : 'Objetivos: ninguno activo',
    tasks.length > 0
      ? `Tareas pendientes: ${tasks.map((t) => `#${t.id} [${t.priority}] ${t.title}`).join('; ')}`
      : 'Tareas pendientes: ninguna',
    events.length > 0
      ? `Calendario: ${events.map((e) => `${e.start_time.slice(0, 16)} ${e.title}`).join('; ')}`
      : 'Calendario: sin eventos',
    reminders.length > 0
      ? `Recordatorios: ${reminders.map((r) => `${r.title}${r.trigger_time ? ` (${r.trigger_time.slice(0, 16)})` : ''}`).join('; ')}`
      : 'Recordatorios: ninguno pendiente',
    flags.rememberPreferences
      ? `Memorias autorizadas: ${memories.length > 0 ? memories.map((m) => `${m.category}: ${m.content}`).join('; ') : 'ninguna'}`
      : 'Memorias autorizadas: ocultas por privacidad',
    `Dispositivos: ${devices.map((d) => `${d.name}=${d.power_state}`).join(', ')}`,
    `Rutinas: ${routines.map((r) => r.name).join(', ')}`,
  ];

  if (summaryText) {
    contextLines.push(`Resumen automático conversación previa: ${summaryText}`);
  }

  return {
    contextBlock: contextLines.join('\n'),
    recentTurns,
  };
}

/**
 * Resolves simple deterministic commands (timers, Bus 174 @ Stop 5255, clock/date, mute)
 * completely locally without calling any LLM API or consuming token quotas.
 */
export async function tryHandleZeroLlmIntent(message: string): Promise<{
  handled: boolean;
  reply?: string;
  toolsUsed?: string[];
}> {
  const clean = message.trim();
  const lower = clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^[¿¡\s]+|[?!.\s]+$/g, '');

  // Ignore if asking for long explanations, advice, or general chat
  if (lower.length > 90 && !lower.includes('temporizador') && !lower.includes('174')) {
    return { handled: false };
  }

  // 1. Timer creation without LLM
  const timerMatch = lower.match(
    /(?:pon|inicia|crea|añade|anade|activa)?\s*(?:un\s+)?(?:temporizador|timer|cuenta\s+atras)\s+(?:de\s+)?(\d+(?:[.,]\d+)?)\s*(segundos?|seg|s\b|minutos?|min|m\b|horas?|h\b)(?:\s+(?:para|de)\s+([a-z0-9\s]+))?/
  );
  if (timerMatch) {
    const qty = Number(timerMatch[1].replace(',', '.'));
    const unit = timerMatch[2];
    let totalSeconds = Math.round(qty * 60);
    let unitText = `${qty} min`;
    if (unit.startsWith('s')) {
      totalSeconds = Math.round(qty);
      unitText = `${qty} s`;
    } else if (unit.startsWith('h')) {
      totalSeconds = Math.round(qty * 3600);
      unitText = `${qty} h`;
    }
    if (Number.isFinite(qty) && qty > 0 && totalSeconds >= 5) {
      const labelSuffix = timerMatch[3]?.trim();
      const label = labelSuffix
        ? `${labelSuffix.charAt(0).toUpperCase()}${labelSuffix.slice(1)}`
        : `Temporizador ${unitText}`;
      await executeKapahTool('create_timer', { seconds: totalSeconds, label });
      return {
        handled: true,
        reply: `Temporizador "${label}" iniciado durante ${unitText}.`,
        toolsUsed: ['create_timer'],
      };
    }
  }

  // 2. Bus 174 / Stop 5255 direct EMT lookup without LLM
  const asksBus174 =
    /\b174\b/.test(lower) ||
    /\b5255\b/.test(lower) ||
    (/(?:autobus|bus)/.test(lower) &&
      /(?:cuando|cuanto|llega|pasa|falta|proximo|siguiente|horario)/.test(lower));
  if (asksBus174 && !/(?:por que|historia|ruta completa|explica)/.test(lower)) {
    const transit = await getTransitLiveStatus({ stopId: '5255', lineFilter: '174' });
    if (transit.departures.length > 0) {
      const next = transit.departures[0];
      const eta =
        next.estimateMinutes !== null
          ? next.estimateMinutes <= 0
            ? 'llegando ahora mismo'
            : `en ${next.estimateMinutes} minutos`
          : `programado a las ${next.scheduledTime ?? 'hora habitual'}`;
      const second = transit.departures[1];
      const secondTxt =
        second && second.estimateMinutes !== null
          ? ` El siguiente pasa en ${second.estimateMinutes} minutos.`
          : '';
      return {
        handled: true,
        reply: `Bus ${next.line} (parada ${transit.config.stop_id}): ${eta} (${next.sourceLabel}).${secondTxt}`,
        toolsUsed: ['get_next_bus'],
      };
    }
    return {
      handled: true,
      reply: `${transit.statusMessage} (Consulta directa sin consumo de IA).`,
      toolsUsed: ['get_next_bus'],
    };
  }

  // 3. Current time / date without LLM
  if (/^(?:que hora es|dime la hora|hora actual)[?.!\s]*$/.test(lower)) {
    const timeStr = new Date().toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
    });
    return {
      handled: true,
      reply: `Son las ${timeStr}.`,
      toolsUsed: ['local_clock'],
    };
  }

  // 4. Mute / Unmute notifications without LLM
  if (/^(?:silencia|calla|desactiva)\s+(?:las\s+)?notificaciones[?.!\s]*$/.test(lower)) {
    setSystemFlag('notificationsMuted', 'true');
    broadcastEvent('state:changed', { entity: 'system' });
    return {
      handled: true,
      reply: 'Notificaciones de KAPAH silenciadas.',
      toolsUsed: ['mute_notifications'],
    };
  }
  if (/^(?:activa|reactiva)\s+(?:las\s+)?notificaciones[?.!\s]*$/.test(lower)) {
    setSystemFlag('notificationsMuted', 'false');
    broadcastEvent('state:changed', { entity: 'system' });
    return {
      handled: true,
      reply: 'Notificaciones de KAPAH activadas.',
      toolsUsed: ['unmute_notifications'],
    };
  }

  return { handled: false };
}

interface ProviderErrorMeta {
  message: string;
  isQuotaOrRate: boolean;
  isAuthError: boolean;
  isTransient: boolean;
  cooldownMs: number;
}

function classifyProviderError(err: unknown, status?: number, retryAfterHeader?: string | null): ProviderErrorMeta {
  const raw = err instanceof Error ? err.message : String(err || 'Error de proveedor');
  const lower = raw.toLowerCase();

  const isDaily =
    lower.includes('requests per day') ||
    lower.includes('tokens per day') ||
    lower.includes('rpd') ||
    lower.includes('tpd') ||
    lower.includes('daily');
  const isQuotaOrRate =
    status === 429 ||
    status === 413 ||
    status === 402 ||
    lower.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('too many requests') ||
    lower.includes('tokens per minute');

  const isAuthError = status === 401 || status === 403 || lower.includes('invalid api key') || lower.includes('unauthorized');
  const isTransient =
    (status !== undefined && status >= 500) ||
    lower.includes('timeout') ||
    lower.includes('tiempo de espera') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed') ||
    lower.includes('network');

  let cooldownMs = 65_000;
  if (retryAfterHeader) {
    const secs = Number(retryAfterHeader);
    if (Number.isFinite(secs) && secs > 0) {
      cooldownMs = Math.min(30 * 60_000, Math.max(15_000, secs * 1000));
    }
  } else if (isDaily) {
    cooldownMs = 15 * 60_000;
  } else if (isAuthError) {
    cooldownMs = 10 * 60_000;
  } else if (isTransient && !isQuotaOrRate) {
    cooldownMs = 25_000;
  }

  return {
    message: raw,
    isQuotaOrRate,
    isAuthError,
    isTransient,
    cooldownMs,
  };
}

class HttpProviderError extends Error {
  status: number;
  retryAfter: string | null;
  constructor(status: number, message: string, retryAfter: string | null = null) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

interface OpenAiChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

async function runOpenAiCompatibleChat(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  providerLabel: string;
  systemInstruction: string;
  recentTurns: Array<{ role: 'user' | 'assistant'; content: string }>;
  userMessage: string;
  extraHeaders?: Record<string, string>;
}): Promise<{ reply: string; toolsUsed: string[]; finishReason?: string }> {
  const toolsUsed: string[] = [];
  const toolsPayload = toOpenAiTools();

  const messages: OpenAiChatMessage[] = [
    { role: 'system', content: params.systemInstruction },
    ...params.recentTurns.map((t) => ({
      role: t.role,
      content: t.content,
    })),
    { role: 'user', content: params.userMessage },
  ];

  const callEndpoint = async (includeTools: boolean) => {
    const bodyObj: Record<string, unknown> = {
      model: params.model,
      messages,
      temperature: 0.4,
      max_tokens: 900,
    };
    if (includeTools) {
      bodyObj.tools = toolsPayload;
      bodyObj.tool_choice = 'auto';
    }

    const resp = await fetch(params.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
        ...(params.extraHeaders ?? {}),
      },
      body: JSON.stringify(bodyObj),
      signal: AbortSignal.timeout(18000),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new HttpProviderError(
        resp.status,
        `${params.providerLabel} respondió HTTP ${resp.status}: ${errText.slice(0, 220)}`,
        resp.headers.get('retry-after')
      );
    }

    return (await resp.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            type: 'function';
            function: { name: string; arguments: string };
          }>;
        };
      }>;
    };
  };

  let useTools = true;
  let data: Awaited<ReturnType<typeof callEndpoint>>;
  try {
    data = await callEndpoint(true);
  } catch (err) {
    // Graceful downgrade inside the same provider if a free community model rejects tools
    if (
      err instanceof HttpProviderError &&
      (err.status === 400 || err.status === 404 || err.status === 422) &&
      err.message.toLowerCase().includes('tool')
    ) {
      useTools = false;
      data = await callEndpoint(false);
    } else {
      throw err;
    }
  }

  let choice = data.choices?.[0];
  let rounds = 0;

  while (
    useTools &&
    choice?.message?.tool_calls &&
    choice.message.tool_calls.length > 0 &&
    rounds < 2
  ) {
    rounds += 1;
    messages.push({
      role: 'assistant',
      content: choice.message.content ?? null,
      tool_calls: choice.message.tool_calls,
    });

    const toolResults = await Promise.all(
      choice.message.tool_calls.map(async (tc) => {
        const fnName = tc.function.name;
        toolsUsed.push(fnName);
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
        } catch {
          parsedArgs = {};
        }
        const output = await executeKapahTool(fnName, parsedArgs);
        return {
          role: 'tool' as const,
          tool_call_id: tc.id,
          content: JSON.stringify(output),
        };
      })
    );

    messages.push(...toolResults);
    data = await callEndpoint(true);
    choice = data.choices?.[0];
  }

  const reply = choice?.message?.content?.trim();
  if (!reply) {
    throw new Error(`${params.providerLabel} no devolvió texto de respuesta.`);
  }

  return {
    reply,
    toolsUsed,
    finishReason: choice?.finish_reason,
  };
}

async function runGeminiFreeChat(params: {
  model: string;
  systemInstruction: string;
  recentTurns: Array<{ role: 'user' | 'assistant'; content: string }>;
  userMessage: string;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<{ reply: string; toolsUsed: string[] }> {
  const ai = getAiClient();
  const safeModel = assertFreeModelAllowed('gemini', params.model);
  const toolsUsed: string[] = [];

  const historyText =
    params.recentTurns.length > 0
      ? `HISTORIAL RECIENTE:\n${params.recentTurns.map((t) => `${t.role === 'user' ? 'Usuario' : 'KAPAH'}: ${t.content}`).join('\n')}\n\n`
      : '';

  const inputBlocks: Array<
    { type: 'text'; text: string } | { type: 'image'; mime_type: string; data: string }
  > = [];

  if (params.imageBase64 && params.imageMimeType) {
    inputBlocks.push({
      type: 'image',
      mime_type: params.imageMimeType,
      data: params.imageBase64,
    });
  }

  inputBlocks.push({
    type: 'text',
    text: `${historyText}Usuario actual: ${params.userMessage}`,
  });

  const turn1 = await withAiTimeout(
    ai.interactions.create({
      model: safeModel,
      input: inputBlocks,
      system_instruction: params.systemInstruction,
      tools: kapahTools,
      store: false,
    }),
    safeModel
  );

  const functionCalls = (turn1.steps ?? []).filter(
    (step): step is Extract<typeof step, { type: 'function_call' }> =>
      step.type === 'function_call'
  );

  let finalText = turn1.output_text ?? '';

  if (functionCalls.length > 0) {
    const resultSteps = await Promise.all(
      functionCalls.map(async (call) => {
        toolsUsed.push(call.name);
        const argsObj =
          typeof call.arguments === 'object' && call.arguments !== null
            ? (call.arguments as Record<string, unknown>)
            : {};
        const result = await executeKapahTool(call.name, argsObj);
        return {
          type: 'function_result' as const,
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(result),
        };
      })
    );

    const turn2 = await withAiTimeout(
      ai.interactions.create({
        model: safeModel,
        input: [
          { type: 'user_input' as const, content: inputBlocks },
          ...(turn1.steps ?? []),
          ...resultSteps,
        ],
        system_instruction: params.systemInstruction,
        tools: kapahTools,
        store: false,
      }),
      safeModel
    );

    finalText = turn2.output_text ?? finalText;
  }

  if (!finalText.trim()) {
    throw new Error('Gemini Free no devolvió texto de respuesta.');
  }

  return { reply: finalText.trim(), toolsUsed };
}

export async function runKapahBrainChat(params: {
  message: string;
  imageBase64?: string;
  imageMimeType?: string;
  briefMode?: boolean;
  platform?: 'tv' | 'web' | 'macos' | 'ios';
}): Promise<{
  reply: string;
  toolsUsed: string[];
  providerUsed: string;
  modelUsed: string;
  failoverNote?: string;
  mode: 'llm' | 'local_zero_llm';
  canContinue: boolean;
}> {
  const cleanMsg = params.message.trim();

  // Fast Zero-LLM Intent Path (no token cost for timers, Bus 174, time, mute)
  if (!params.imageBase64) {
    const localResult = await tryHandleZeroLlmIntent(cleanMsg);
    if (localResult.handled && localResult.reply) {
      db.prepare(
        'INSERT INTO chat_messages (role, content, has_image, tools_used) VALUES (?, ?, ?, ?)'
      ).run('user', cleanMsg, 0, null);
      db.prepare(
        'INSERT INTO chat_messages (role, content, has_image, tools_used) VALUES (?, ?, ?, ?)'
      ).run(
        'assistant',
        localResult.reply,
        0,
        localResult.toolsUsed ? JSON.stringify(localResult.toolsUsed) : null
      );
      compactChatHistoryIfNeeded(6);
      broadcastEvent('state:changed', { entity: 'chat' });
      return {
        reply: localResult.reply,
        toolsUsed: localResult.toolsUsed ?? [],
        providerUsed: 'local_zero_llm',
        modelUsed: 'intent-parser-0tok',
        mode: 'local_zero_llm',
        canContinue: false,
      };
    }
  }

  const flags = getSystemFlags();
  const { contextBlock, recentTurns } = buildCompactContextPrompt();
  const shouldBeBrief =
    Boolean(params.briefMode) || (params.platform === 'tv' && flags.briefTvReplies);

  const systemInstruction = `Eres KAPAH OS, el asistente personal gratuito y autónomo de ${flags.operatorName}.
Responde siempre en español con claridad y precisión.
${
  shouldBeBrief
    ? 'MODO TELEVISIÓN (RESPUESTA BREVE): Responde de forma directa en máximo 2-3 frases aptas para leer en TV o escuchar por voz.'
    : 'Si una explicación es extensa, estructura una primera parte clara e indica al final que puedes continuar si el usuario pulsa "Continuar respuesta".'
}
REGLAS ESTRICTAS:
1. Usa SOLO datos reales del contexto SQLite o de tus herramientas.
2. Nunca inventes llegadas del bus 174 ni lecturas de dispositivos; si faltan credenciales EMT, indícalo.
3. Usa create_timer para temporizadores, get_next_bus (5255/174) para autobús, get_study_plan / mark_study_day_unavailable para estudio y create_reminder para recordatorios.

ESTADO REAL:
${contextBlock}`;

  // Persist user message before attempting providers so conversation is preserved even on failover
  db.prepare(
    'INSERT INTO chat_messages (role, content, has_image, tools_used) VALUES (?, ?, ?, ?)'
  ).run('user', cleanMsg, params.imageBase64 ? 1 : 0, null);

  const preferredOrder: FreeAiProviderId[] = params.imageBase64
    ? ['gemini']
    : [flags.aiProvider, ...FAILOVER_SEQUENCE.filter((p) => p !== flags.aiProvider)];

  const providerStates = getAiProviderStates();
  const now = Date.now();
  const failureNotes: string[] = [];

  let finalText = '';
  let toolsUsed: string[] = [];
  let usedProvider: FreeAiProviderId | null = null;
  let usedModel = '';
  let canContinue = false;

  // Max 1 bounded slot per free provider (zero infinite loops, zero paid upgrades)
  for (const provider of preferredOrder) {
    const key = getProviderKey(provider);
    if (!key) {
      failureNotes.push(`${getProviderDisplayName(provider)}: sin clave en servidor`);
      continue;
    }

    const st = providerStates.get(provider);
    if (st && st.cooldown_until_ms > now) {
      const waitSecs = Math.max(1, Math.ceil((st.cooldown_until_ms - now) / 1000));
      failureNotes.push(`${getProviderDisplayName(provider)}: en pausa gratuita (${waitSecs}s)`);
      continue;
    }

    const rawCandidateModel =
      provider === flags.aiProvider && isFreeModelAllowed(provider, flags.aiModel)
        ? flags.aiModel
        : getDefaultModelForProvider(provider);
    const model = assertFreeModelAllowed(provider, rawCandidateModel);

    const runAttempt = async () => {
      if (provider === 'groq') {
        return runOpenAiCompatibleChat({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: key,
          model,
          providerLabel: 'Groq Free',
          systemInstruction,
          recentTurns,
          userMessage: cleanMsg,
        });
      }
      if (provider === 'openrouter') {
        return runOpenAiCompatibleChat({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: key,
          model,
          providerLabel: 'OpenRouter Free',
          systemInstruction,
          recentTurns,
          userMessage: cleanMsg,
          extraHeaders: {
            'HTTP-Referer': process.env.APP_URL?.trim() || 'https://kapah-os.local',
            'X-Title': 'KAPAH OS Personal AI',
          },
        });
      }
      if (provider === 'mistral') {
        return runOpenAiCompatibleChat({
          endpoint: 'https://api.mistral.ai/v1/chat/completions',
          apiKey: key,
          model,
          providerLabel: 'Mistral Free',
          systemInstruction,
          recentTurns,
          userMessage: cleanMsg,
        });
      }
      return runGeminiFreeChat({
        model,
        systemInstruction,
        recentTurns,
        userMessage: cleanMsg,
        imageBase64: params.imageBase64,
        imageMimeType: params.imageMimeType,
      });
    };

    try {
      let result: { reply: string; toolsUsed: string[]; finishReason?: string };
      try {
        result = await runAttempt();
      } catch (firstErr) {
        const status = firstErr instanceof HttpProviderError ? firstErr.status : undefined;
        const retryHdr = firstErr instanceof HttpProviderError ? firstErr.retryAfter : null;
        const meta = classifyProviderError(firstErr, status, retryHdr);
        if (meta.isTransient && !meta.isQuotaOrRate && !meta.isAuthError) {
          // Single bounded 450ms reconnect retry on transient network glitch
          await new Promise((r) => setTimeout(r, 450));
          result = await runAttempt();
        } else {
          throw firstErr;
        }
      }

      finalText = result.reply;
      toolsUsed = result.toolsUsed;
      usedProvider = provider;
      usedModel = model;
      canContinue = result.finishReason === 'length' || finalText.length >= 650;
      recordAiProviderResult(provider, { ok: true });
      break;
    } catch (err) {
      const status = err instanceof HttpProviderError ? err.status : undefined;
      const retryHdr = err instanceof HttpProviderError ? err.retryAfter : null;
      const meta = classifyProviderError(err, status, retryHdr);
      recordAiProviderResult(provider, {
        ok: false,
        cooldownMs: meta.cooldownMs,
        error: meta.message,
      });
      failureNotes.push(`${getProviderDisplayName(provider)}: ${meta.message.slice(0, 120)}`);
      logActivity('KAPAH BRAIN', `Fallo/cuota en ${provider}`, meta.message.slice(0, 200), 'warn');
    }
  }

  if (!usedProvider || !finalText.trim()) {
    const summaryMsg =
      failureNotes.length > 0
        ? `IA gratuita temporalmente no disponible (0 € protegidos, sin cargos). Estado de proveedores: ${failureNotes.join(' | ')}`
        : 'No hay claves de IA gratuita configuradas en el servidor (GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY o MISTRAL_API_KEY).';
    logActivity('KAPAH BRAIN', 'Sin proveedor gratuito disponible', summaryMsg, 'error');
    throw new Error(summaryMsg);
  }

  const failoverNote =
    usedProvider !== flags.aiProvider
      ? `Respaldo gratuito activo: ${getProviderDisplayName(flags.aiProvider)} no disponible o en límite; respondido con ${getProviderDisplayName(usedProvider)} (${usedModel}).`
      : undefined;

  if (failoverNote) {
    logActivity('KAPAH BRAIN', 'Cambio automático a proveedor gratuito', failoverNote, 'warn');
  }

  db.prepare(
    'INSERT INTO chat_messages (role, content, has_image, tools_used) VALUES (?, ?, ?, ?)'
  ).run(
    'assistant',
    finalText,
    0,
    toolsUsed.length > 0 ? JSON.stringify(toolsUsed) : null
  );

  compactChatHistoryIfNeeded(6);
  broadcastEvent('state:changed', { entity: 'chat' });

  return {
    reply: finalText,
    toolsUsed,
    providerUsed: usedProvider,
    modelUsed: usedModel,
    failoverNote,
    mode: 'llm',
    canContinue,
  };
}

export async function analyzeTransientFrame(params: {
  mode: 'mac_screen' | 'xbox_hdmi' | 'chess_board' | 'tv_hdmi' | 'usb_webcam';
  imageBase64: string;
  imageMimeType: string;
  question?: string;
}): Promise<{
  analysis: string;
  detectedFen?: string;
  chessSuggestion?: string;
}> {
  const ai = getAiClient();
  const safeVisionModel = assertFreeModelAllowed('gemini', 'gemini-4-hydrogen');

  let prompt = params.question?.trim() || '';
  if (params.mode === 'mac_screen') {
    prompt =
      prompt ||
      'Analiza esta captura autorizada de pantalla de macOS. Identifica qué aplicaciones o ventanas se ven, resume el contenido o texto visible y responde con precisión sin inventar nada que no sea legible.';
  } else if (params.mode === 'xbox_hdmi' || params.mode === 'tv_hdmi') {
    prompt =
      prompt ||
      'Analiza este fotograma de captura HDMI (Xbox Series S / TV). Describe interfaces, minimapas, marcadores o elementos relevantes visibles. No inventes información fuera de la imagen.';
  } else if (params.mode === 'chess_board') {
    const chessInteraction = await ai.interactions.create({
      model: safeVisionModel,
      input: [
        {
          type: 'image',
          mime_type: params.imageMimeType,
          data: params.imageBase64,
        },
        {
          type: 'text',
          text: `Analiza esta imagen de un tablero de ajedrez. Si es un tablero legible, extrae la posición FEN aproximada, indica a quién parece corresponder el turno o el equilibrio material, y sugiere una línea táctica razonable. Si no hay un tablero claro, indícalo sin inventar piezas. ${prompt}`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            analysis: { type: 'string' },
            detectedFen: { type: 'string' },
            chessSuggestion: { type: 'string' },
          },
          required: ['analysis'],
        },
      },
      store: false,
    });
    const parsed = JSON.parse(chessInteraction.output_text?.trim() || '{}') as {
      analysis?: string;
      detectedFen?: string;
      chessSuggestion?: string;
    };
    logActivity('KAPAH SCREEN', 'Análisis de tablero de ajedrez', 'Imagen procesada en memoria y descartada.');
    return {
      analysis: parsed.analysis || 'No se pudo interpretar la imagen.',
      detectedFen: parsed.detectedFen,
      chessSuggestion: parsed.chessSuggestion,
    };
  } else if (params.mode === 'usb_webcam') {
    prompt =
      prompt ||
      'Analiza este fotograma local autorizado. Indica únicamente si hay presencia humana delante de la cámara y condiciones de iluminación del escritorio. PROHIBIDO identificar a otras personas o describir rasgos biométricos de terceros.';
  }

  const interaction = await ai.interactions.create({
    model: safeVisionModel,
    input: [
      {
        type: 'image',
        mime_type: params.imageMimeType,
        data: params.imageBase64,
      },
      { type: 'text', text: prompt },
    ],
    system_instruction:
      'Eres el módulo KAPAH Vision/Screen. Procesas fotogramas temporales en memoria y respondes en español de forma objetiva. Nunca inventes texto ilegible ni identifiques a terceras personas.',
    store: false,
  });

  logActivity(
    params.mode === 'usb_webcam' ? 'KAPAH VISION' : 'KAPAH SCREEN',
    `Análisis multimodal (${params.mode})`,
    'Fotograma procesado en memoria y eliminado.'
  );

  return {
    analysis: interaction.output_text?.trim() || 'Sin respuesta del analizador multimodal.',
  };
}

export async function synthesizeKapahSpeech(text: string): Promise<{
  audioBase64: string;
  mimeType: string;
}> {
  const audioAi = getAudioAiClient();
  const cleanText = text.slice(0, 1200);
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: cleanText,
        annotations: [
          {
            type: 'speech_metadata',
            style: 'Voz de asistente de IA claro, sereno y preciso en español',
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'es-ES',
          voice: 'Kore',
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('No se recibió audio desde gemini-3.8-flash-lite-tts.');
  }

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
  };
}

export async function transcribeKapahAudio(
  audioBase64: string,
  mimeType: string
): Promise<string> {
  // Prefer Groq free Whisper STT first so voice stays decoupled from Gemini quota
  const groqKey = getGroqKey();
  if (groqKey) {
    try {
      const bytes = Buffer.from(audioBase64, 'base64');
      const ext = mimeType.includes('wav') ? 'wav' : mimeType.includes('mp4') ? 'm4a' : 'webm';
      const form = new FormData();
      form.append('file', new Blob([bytes], { type: mimeType }), `voice.${ext}`);
      form.append('model', 'whisper-large-v3-turbo');
      form.append('language', 'es');
      form.append('response_format', 'json');

      const resp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${groqKey}`,
        },
        body: form,
        signal: AbortSignal.timeout(15000),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { text?: string };
        if (json.text?.trim()) {
          return json.text.trim();
        }
      }
    } catch {
      // Fall back cleanly to Gemini free transcription if configured
    }
  }

  const audioAi = getAudioAiClient();
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: audioBase64,
        mime_type: mimeType,
      },
      {
        type: 'text',
        text: 'Transcribe exactamente lo que dice el usuario en español.',
      },
    ],
    store: false,
  });
  return interaction.output_text?.trim() || '';
}
