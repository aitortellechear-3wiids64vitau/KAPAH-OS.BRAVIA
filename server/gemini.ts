import { GoogleGenAI } from '@google/genai';
import {
  db,
  getSystemFlags,
  listCalendarEvents,
  listChatMessages,
  listDevices,
  listGoals,
  listMemories,
  listReminders,
  listRoutines,
  listTasks,
  logActivity,
} from './db.ts';
import { controlSonyBravia, executeRoutine } from './integrations.ts';
import { getTransitLiveStatus } from './transit.ts';
import { broadcastEvent } from './ws.ts';
import type { AiCapabilitiesStatus } from '../src/types/kapah.ts';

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

export function getAiCapabilitiesStatus(): AiCapabilitiesStatus {
  const flags = getSystemFlags();
  return {
    activeProvider: flags.aiProvider,
    activeModel: flags.aiModel,
    briefTvReplies: flags.briefTvReplies,
    rememberPreferences: flags.rememberPreferences,
    providers: [
      {
        id: 'gemini',
        name: 'Google Gemini API (Nivel gratuito AI Studio)',
        configured: Boolean(getApiKey()),
        freeTierInfo:
          'Nivel gratuito disponible en Google AI Studio con límites por minuto/día; gemini-4-hydrogen recomendado para respuestas rápidas y herramientas.',
        models: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
      },
      {
        id: 'groq',
        name: 'Groq Cloud (Capa gratuita)',
        configured: Boolean(getGroqKey()),
        freeTierInfo:
          'Capa gratuita sujeta a cuotas de tokens por minuto; requiere GROQ_API_KEY en el servidor.',
        models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
      },
      {
        id: 'openrouter',
        name: 'OpenRouter (:free models)',
        configured: Boolean(getOpenRouterKey()),
        freeTierInfo:
          'Modelos comunitarios :free sujetos a disponibilidad y límites; requiere OPENROUTER_API_KEY en el servidor.',
        models: ['meta-llama/llama-3.3-70b-instruct:free', 'google/gemma-3-27b-it:free'],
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
      'GEMINI_API_KEY no está configurada en Settings > Secrets o en el archivo .env del servidor.'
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
      'GEMINI_API_KEY no está configurada en Settings > Secrets o en el archivo .env del servidor.'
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
    description: 'Crea una nueva tarea personal en la base de datos SQLite de KAPAH OS.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título breve de la tarea.' },
        priority: {
          type: 'string',
          description: 'Prioridad: low, medium o high.',
        },
        due_date: {
          type: 'string',
          description: 'Fecha límite opcional en formato YYYY-MM-DD.',
        },
        notes: { type: 'string', description: 'Notas adicionales.' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'complete_task',
    description: 'Marca una tarea existente como completada usando su ID numérico.',
    parameters: {
      type: 'object',
      properties: {
        task_id: { type: 'number', description: 'ID de la tarea en SQLite.' },
      },
      required: ['task_id'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_goal',
    description: 'Crea un nuevo objetivo personal en KAPAH OS.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título del objetivo.' },
        category: { type: 'string', description: 'Categoría (ej. Salud, Tecnología, Finanzas).' },
        description: { type: 'string', description: 'Descripción del objetivo.' },
        target_date: { type: 'string', description: 'Fecha objetivo YYYY-MM-DD.' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_reminder',
    description: 'Crea un recordatorio por hora o por presencia local.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Texto del recordatorio.' },
        trigger_type: {
          type: 'string',
          description: 'Tipo de disparador: time o presence.',
        },
        trigger_time: {
          type: 'string',
          description: 'Fecha/hora ISO opcional si trigger_type es time.',
        },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'save_authorized_memory',
    description:
      'Guarda un dato en memoria persistente SOLO cuando el usuario autorice o pida explícitamente recordarlo.',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Información autorizada a recordar.' },
        category: { type: 'string', description: 'Categoría: Preferencia, Rutina, Dato o Proyecto.' },
      },
      required: ['content'],
    },
  },
  {
    type: 'function' as const,
    name: 'trigger_routine',
    description: 'Ejecuta una rutina configurada por su nombre o ID (ej. Modo Descanso, Llegada a Casa).',
    parameters: {
      type: 'object',
      properties: {
        routine_name: { type: 'string', description: 'Nombre de la rutina a ejecutar.' },
      },
      required: ['routine_name'],
    },
  },
  {
    type: 'function' as const,
    name: 'control_bravia_tv',
    description: 'Envía comando de encendido, apagado o volumen a la Sony Bravia KD-32W800.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: 'power_on, power_off o set_volume.',
        },
        volume: { type: 'number', description: 'Volumen de 0 a 100 si action es set_volume.' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function' as const,
    name: 'get_next_bus',
    description:
      'Consulta los horarios reales (EMT Madrid) o programados de autobuses en KAPAH Transit para responder cuándo pasa el siguiente autobús.',
    parameters: {
      type: 'object',
      properties: {
        line_filter: {
          type: 'string',
          description: 'Número de línea opcional si el usuario pregunta por una concreta.',
        },
      },
    },
  },
];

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
    logActivity('KAPAH BRAIN', 'Recordatorio creado', title);
    broadcastEvent('state:changed', { entity: 'reminders' });
    return { ok: true, id: Number(res.lastInsertRowid), title };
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
    const transit = await getTransitLiveStatus();
    const lineFilter = args.line_filter ? String(args.line_filter).trim().toLowerCase() : '';
    const departures = lineFilter
      ? transit.departures.filter((d) => d.line.toLowerCase() === lineFilter)
      : transit.departures;
    return {
      dataMode: transit.dataMode,
      statusMessage: transit.statusMessage,
      stopId: transit.config.stop_id,
      stopName: transit.config.stop_name,
      city: transit.config.city,
      departures: departures.slice(0, 4),
      incidents: transit.incidents,
    };
  }

  return { ok: false, error: `Herramienta desconocida: ${name}` };
}

function buildContextPrompt(): string {
  const flags = getSystemFlags();
  const goals = listGoals();
  const tasks = listTasks();
  const events = listCalendarEvents();
  const reminders = listReminders();
  const memories = listMemories();
  const devices = listDevices();
  const routines = listRoutines();

  const recentHistory = listChatMessages(8).map((m) => ({
    role: m.role,
    content: m.content.slice(0, 350),
  }));

  return [
    `Fecha y hora actual del servidor: ${new Date().toISOString()}`,
    `Operador: ${flags.operatorName}`,
    `Modo de concentración actual: ${flags.focusMode} | Notificaciones silenciadas: ${flags.notificationsMuted}`,
    `Memoria de preferencias activa: ${flags.rememberPreferences}`,
    `Objetivos activos (${goals.length}): ${JSON.stringify(goals.map((g) => ({ id: g.id, title: g.title, progress: g.progress, status: g.status, category: g.category })))}`,
    `Tareas (${tasks.length}): ${JSON.stringify(tasks.map((t) => ({ id: t.id, title: t.title, priority: t.priority, status: t.status, due_date: t.due_date })))}`,
    `Eventos de calendario (${events.length}): ${JSON.stringify(events.map((e) => ({ id: e.id, title: e.title, start_time: e.start_time, location: e.location, is_demo: Boolean(e.is_demo) })))}`,
    `Recordatorios (${reminders.length}): ${JSON.stringify(reminders.map((r) => ({ id: r.id, title: r.title, trigger_type: r.trigger_type, is_done: Boolean(r.is_done) })))}`,
    flags.rememberPreferences
      ? `Memorias autorizadas (${memories.length}): ${JSON.stringify(memories.map((m) => ({ id: m.id, category: m.category, content: m.content })))}`
      : 'Memorias autorizadas: ocultas porque el usuario desactivó recordar preferencias.',
    `Dispositivos registrados: ${JSON.stringify(devices.map((d) => ({ name: d.name, status: d.integration_status, power: d.power_state, volume: d.volume })))}`,
    `Rutinas disponibles: ${JSON.stringify(routines.map((r) => ({ id: r.id, name: r.name, enabled: Boolean(r.is_enabled) })))}`,
    `Últimos turnos de conversación (${recentHistory.length}): ${JSON.stringify(recentHistory)}`,
  ].join('\n');
}

async function runOpenAiCompatibleChat(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  message: string;
  providerLabel: string;
}): Promise<string> {
  const resp = await fetch(params.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: params.model,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.message },
      ],
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`${params.providerLabel} respondió HTTP ${resp.status}: ${errText.slice(0, 180)}`);
  }
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const reply = data.choices?.[0]?.message?.content?.trim();
  if (!reply) {
    throw new Error(`${params.providerLabel} no devolvió texto de respuesta.`);
  }
  return reply;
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
}> {
  const flags = getSystemFlags();
  const contextBlock = buildContextPrompt();
  const shouldBeBrief =
    Boolean(params.briefMode) || (params.platform === 'tv' && flags.briefTvReplies);

  const systemInstruction = `Eres KAPAH OS (KAPAH BRAIN), el asistente personal multimodal de ${flags.operatorName}.
Responde siempre en español con claridad, precisión y tono de sistema personal avanzado, sin jerga teatral exagerada.
${shouldBeBrief ? 'MODO TELEVISIÓN (RESPUESTA BREVE): Responde de forma directa en un máximo de 2 a 3 frases claras aptas para leer en pantalla de TV o escuchar por altavoz.' : ''}
REGLAS ESTRICTAS DE HONESTIDAD:
1. Consulta ÚNICAMENTE los datos reales proporcionados en el contexto SQLite adjunto.
2. NUNCA inventes eventos, tareas, lecturas de sensores, estado de la Sony Bravia o contenido de pantallas que no estén en el contexto o en la imagen adjunta.
3. Si no tienes datos suficientes para responder algo, dilo explícitamente e indica qué integración o dato falta.
4. Si un evento tiene is_demo: true, aclara que pertenece al calendario de demostración.
5. Usa la herramienta save_authorized_memory SOLO si el usuario pide o autoriza explícitamente recordar un dato y la memoria de preferencias está activa.
6. Propón mejoras de organización concretas cuando veas tareas acumuladas o prioridades altas.

ESTADO REAL EN TIEMPO REAL DEL SISTEMA:
${contextBlock}`;

  // Persist user message (never storing raw image bytes to respect privacy)
  db.prepare(
    'INSERT INTO chat_messages (role, content, has_image, tools_used) VALUES (?, ?, ?, ?)'
  ).run('user', params.message, params.imageBase64 ? 1 : 0, null);

  const toolsUsed: string[] = [];
  let finalText = '';
  const providerUsed = flags.aiProvider;
  let modelUsed = flags.aiModel || 'gemini-4-hydrogen';

  if (providerUsed === 'groq') {
    const key = getGroqKey();
    if (!key) {
      throw new Error(
        'GROQ_API_KEY no está configurada en el servidor (.env). Configúrala o cambia al proveedor Gemini.'
      );
    }
    if (params.imageBase64) {
      throw new Error('El proveedor Groq configurado aquí es solo texto; cambia a Gemini para analizar imágenes.');
    }
    modelUsed = modelUsed.startsWith('gemini-') ? 'llama-3.3-70b-versatile' : modelUsed;
    finalText = await runOpenAiCompatibleChat({
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: key,
      model: modelUsed,
      systemInstruction,
      message: params.message,
      providerLabel: 'Groq',
    });
  } else if (providerUsed === 'openrouter') {
    const key = getOpenRouterKey();
    if (!key) {
      throw new Error(
        'OPENROUTER_API_KEY no está configurada en el servidor (.env). Configúrala o cambia al proveedor Gemini.'
      );
    }
    if (params.imageBase64) {
      throw new Error('Cambia a Gemini en preferencias para adjuntar imágenes.');
    }
    modelUsed = modelUsed.startsWith('gemini-') ? 'meta-llama/llama-3.3-70b-instruct:free' : modelUsed;
    finalText = await runOpenAiCompatibleChat({
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: key,
      model: modelUsed,
      systemInstruction,
      message: params.message,
      providerLabel: 'OpenRouter',
    });
  } else {
    const ai = getAiClient();
    const safeGeminiModels = new Set(['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
    modelUsed = safeGeminiModels.has(modelUsed) ? modelUsed : 'gemini-4-hydrogen';

    const inputBlocks: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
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
      text: params.message,
    });

    const turn1 = await withAiTimeout(
      ai.interactions.create({
        model: modelUsed,
        input: inputBlocks,
        system_instruction: systemInstruction,
        tools: kapahTools,
        store: false,
      }),
      modelUsed
    );

    const functionCalls = (turn1.steps ?? []).filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> =>
        step.type === 'function_call'
    );

    finalText = turn1.output_text ?? '';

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
          model: modelUsed,
          input: [
            { type: 'user_input' as const, content: inputBlocks },
            ...(turn1.steps ?? []),
            ...resultSteps,
          ],
          system_instruction: systemInstruction,
          tools: kapahTools,
          store: false,
        }),
        modelUsed
      );

      finalText = turn2.output_text ?? finalText;
    }
  }

  if (!finalText.trim()) {
    throw new Error('El modelo de IA no devolvió respuesta.');
  }

  db.prepare(
    'INSERT INTO chat_messages (role, content, has_image, tools_used) VALUES (?, ?, ?, ?)'
  ).run(
    'assistant',
    finalText,
    0,
    toolsUsed.length > 0 ? JSON.stringify(toolsUsed) : null
  );

  broadcastEvent('state:changed', { entity: 'chat' });
  return { reply: finalText, toolsUsed, providerUsed, modelUsed };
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
      model: 'gemini-4-hydrogen',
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
    model: 'gemini-4-hydrogen',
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
