import dgram from 'node:dgram';
import {
  db,
  getBraviaSchedule,
  getSystemFlags,
  getTransitConfig,
  listActivities,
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
  listTransitSchedules,
  listUnavailableDays,
  logActivity,
  setSystemFlag,
  updateBraviaSchedule,
} from './db.ts';
import { getTransitLiveStatus } from './transit.ts';
import { broadcastEvent, getConnectedClientCount } from './ws.ts';
import type {
  IntegrationModuleInfo,
  IntegrationStatus,
  KapahSnapshot,
  Routine,
} from '../src/types/kapah.ts';

function isEnvConfigured(val: string | undefined, placeholder?: string): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (placeholder && trimmed === placeholder) return false;
  return true;
}

export function getIntegrationStatuses(): IntegrationModuleInfo[] {
  const hasGemini = isEnvConfigured(process.env.GEMINI_API_KEY, 'MY_GEMINI_API_KEY');
  const hasHA =
    isEnvConfigured(process.env.HOME_ASSISTANT_URL) &&
    isEnvConfigured(process.env.HOME_ASSISTANT_TOKEN);
  const hasBravia =
    isEnvConfigured(process.env.SONY_BRAVIA_IP) &&
    isEnvConfigured(process.env.SONY_BRAVIA_PSK);
  const hasBraviaMac =
    isEnvConfigured(process.env.SONY_BRAVIA_MAC) || Boolean(getBraviaSchedule().mac_address.trim());
  const hasAppleSecret = isEnvConfigured(process.env.APPLE_SHORTCUT_SECRET);

  return [
    {
      id: 'kapah-core',
      name: 'KAPAH Core & SQLite (Cloud-First)',
      category: 'Núcleo',
      status: 'FUNCIONANDO',
      summary: 'Servidor remoto independiente del MacBook, SQLite persistente y API REST operativas.',
      requirements: 'La Sony Bravia se conecta directamente al backend cloud sin depender del Mac.',
    },
    {
      id: 'kapah-ws',
      name: 'Sincronización WebSocket',
      category: 'Tiempo Real',
      status: 'FUNCIONANDO',
      summary: `Servidor WebSocket activo (${getConnectedClientCount()} cliente(s) conectado(s)).`,
      requirements: 'Activo en /ws.',
    },
    {
      id: 'kapah-brain',
      name: 'KAPAH Brain (Gemini Multimodal + Voz)',
      category: 'Inteligencia Artificial',
      status: hasGemini ? 'FUNCIONANDO' : 'PENDIENTE DE CONFIGURACIÓN',
      summary: hasGemini
        ? 'Asistente multimodal, temporizadores, estudio, EMT Madrid y TTS activos.'
        : 'Falta GEMINI_API_KEY en el entorno del servidor.',
      requirements: 'Configurar GEMINI_API_KEY en Settings > Secrets o .env del servidor.',
    },
    {
      id: 'kapah-transit',
      name: 'KAPAH Transit (EMT Madrid · Parada 5255 / L174)',
      category: 'Transporte',
      status:
        isEnvConfigured(process.env.EMT_CLIENT_ID) && isEnvConfigured(process.env.EMT_PASS_KEY)
          ? 'FUNCIONANDO'
          : 'PENDIENTE DE CONFIGURACIÓN',
      summary:
        isEnvConfigured(process.env.EMT_CLIENT_ID) && isEnvConfigured(process.env.EMT_PASS_KEY)
          ? 'Cliente oficial EMT Madrid MobilityLabs v2 activo para parada 5255 (Línea 174).'
          : 'Parada 5255 (L174) preconfigurada; faltan EMT_CLIENT_ID y EMT_PASS_KEY para tiempo real.',
      requirements: 'Configurar EMT_CLIENT_ID y EMT_PASS_KEY en el servidor remoto.',
    },
    {
      id: 'sony-bravia-control',
      name: 'Sony Bravia KD-32W800 (Control IP + Horario L-V 07:15/08:00)',
      category: 'Domótica',
      status: hasBravia ? 'FUNCIONANDO' : 'PENDIENTE DE CONFIGURACIÓN',
      summary: hasBravia
        ? `Control IP activo${hasBraviaMac ? ' + MAC Wake-on-LAN lista' : ' (añade MAC para Wake-on-LAN)'}.`
        : 'Requiere SONY_BRAVIA_IP, SONY_BRAVIA_PSK y MAC/Inicio remoto para encendido 07:15 L-V.',
      requirements: 'Activar Control IP e Inicio remoto en la KD-32W800 (o puente Home Assistant/CEC).',
    },
    {
      id: 'sony-bravia-video',
      name: 'Sony Bravia API (Captura directa de imagen)',
      category: 'Pantalla',
      status: 'NO COMPATIBLE',
      summary: 'La API oficial de Sony Bravia no transmite fotogramas de vídeo ni imagen de pantalla.',
      requirements: 'Usar capturadora HDMI externa conectada al Mac para analizar fuentes HDMI.',
    },
    {
      id: 'kapah-study',
      name: 'Planificador Inteligente de Estudio',
      category: 'Organización',
      status: 'FUNCIONANDO',
      summary: 'Cálculo automático de horas por dificultad, reparto equilibrado y reajuste dinámico.',
      requirements: 'Sincronizado automáticamente entre el Centro Web y la Sony Bravia.',
    },
    {
      id: 'home-assistant',
      name: 'Home Assistant',
      category: 'Domótica',
      status: hasHA ? 'FUNCIONANDO' : 'PENDIENTE DE CONFIGURACIÓN',
      summary: hasHA
        ? 'Conectado al servidor Home Assistant configurado.'
        : 'Falta HOME_ASSISTANT_URL y HOME_ASSISTANT_TOKEN.',
      requirements: 'Crear Long-Lived Access Token en Home Assistant y añadirlo al servidor.',
    },
    {
      id: 'amazon-echo-dot',
      name: 'Amazon Echo Dot 4 (Alexa Oficial)',
      category: 'Domótica / Voz',
      status: isEnvConfigured(process.env.ALEXA_WEBHOOK_SECRET)
        ? 'FUNCIONANDO'
        : 'PENDIENTE DE CONFIGURACIÓN',
      summary: 'Conserva firmware oficial Alexa intacto. Skill ASK (/api/integrations/alexa/skill) lista para rutinas, bus 174 y estudio.',
      requirements: 'Vincular Skill privada en Alexa Developer Console o rutina Home Assistant.',
    },
    {
      id: 'apple-ecosystem',
      name: 'Apple Calendar, Reminders y Modos de Concentración',
      category: 'Ecosistema Apple',
      status: hasAppleSecret ? 'FUNCIONANDO' : 'PENDIENTE DE CONFIGURACIÓN',
      summary: 'Importación .ics con deduplicación operativa; webhook de Atajos iOS/macOS listo.',
      requirements: 'Definir APPLE_SHORTCUT_SECRET y crear Atajo en iPhone 16 Plus / Mac.',
    },
    {
      id: 'kapah-mobile',
      name: 'KAPAH Mobile (PWA iPhone 16 Plus)',
      category: 'Móvil',
      status: 'FUNCIONANDO',
      summary: 'Manifiesto Web App, iconos PNG iOS y Service Worker configurados.',
      requirements: 'Abrir en Safari iOS y seleccionar Añadir a pantalla de inicio.',
    },
    {
      id: 'kapah-vision',
      name: 'KAPAH Vision (Webcam USB Local)',
      category: 'Visión',
      status: 'FUNCIONANDO',
      summary: 'Procesamiento local sin grabación ni subida permanente; requiere cámara USB conectada y permiso explícito.',
      requirements: 'La Sony Bravia KD-32W800 no integra cámara propia; requiere webcam USB UVC.',
    },
  ];
}

export function syncDeviceStatusesWithEnv(): void {
  const hasHA =
    isEnvConfigured(process.env.HOME_ASSISTANT_URL) &&
    isEnvConfigured(process.env.HOME_ASSISTANT_TOKEN);
  const hasBravia =
    isEnvConfigured(process.env.SONY_BRAVIA_IP) &&
    isEnvConfigured(process.env.SONY_BRAVIA_PSK);

  const braviaStatus: IntegrationStatus = hasBravia
    ? 'FUNCIONANDO'
    : 'PENDIENTE DE CONFIGURACIÓN';
  const braviaReason = hasBravia
    ? 'Control IP directo configurado hacia Sony Bravia KD-32W800.'
    : 'Requiere SONY_BRAVIA_IP y SONY_BRAVIA_PSK (y Wake-on-LAN/Inicio remoto para encendido 07:15 L-V).';

  db.prepare(
    'UPDATE devices SET integration_status = ?, status_reason = ? WHERE slug = ?'
  ).run(braviaStatus, braviaReason, 'sony-bravia-kd32w800');

  if (hasHA) {
    db.prepare(
      'UPDATE devices SET integration_status = ?, status_reason = ? WHERE slug = ?'
    ).run(
      'PENDIENTE DE CONFIGURACIÓN',
      'Home Assistant conectado; vincula entidad media_player del Echo Dot 4 para control directo.',
      'echo-dot-4'
    );
  }
}

export async function sendWakeOnLan(macAddress: string): Promise<{ ok: boolean; detail: string }> {
  const cleanHex = macAddress.trim().replace(/[^a-fA-F0-9]/g, '');
  if (cleanHex.length !== 12) {
    return { ok: false, detail: 'Dirección MAC inválida para Wake-on-LAN (ej. AA:BB:CC:DD:EE:FF).' };
  }
  const macBytes = Buffer.from(cleanHex, 'hex');
  const packet = Buffer.alloc(6 + 16 * 6, 0xff);
  for (let i = 0; i < 16; i += 1) {
    macBytes.copy(packet, 6 + i * 6);
  }

  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', (err) => {
      socket.close();
      resolve({ ok: false, detail: `Error enviando Wake-on-LAN: ${err.message}` });
    });
    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(packet, 0, packet.length, 9, '255.255.255.255', (err) => {
        socket.close();
        if (err) {
          resolve({ ok: false, detail: `Error broadcast Wake-on-LAN: ${err.message}` });
        } else {
          resolve({ ok: true, detail: `Paquete mágico Wake-on-LAN enviado a ${macAddress}.` });
        }
      });
    });
  });
}

export function buildSnapshot(): KapahSnapshot {
  syncDeviceStatusesWithEnv();

  const goals = listGoals();
  const tasks = listTasks();
  const calendarEvents = listCalendarEvents();
  const reminders = listReminders();
  const timers = listTimers();
  const studyExams = listStudyExams();
  const studySessions = listStudySessions();
  const studyUnavailableDays = listUnavailableDays();
  const braviaSchedule = getBraviaSchedule();
  const memories = listMemories();
  const routines = listRoutines();
  const devices = listDevices();
  const activities = listActivities(30);
  const chatMessages = listChatMessages(40);
  const systemFlags = getSystemFlags();
  const integrations = getIntegrationStatuses();

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const completedTasks = tasks.filter((t) => t.status === 'completed').length;
  const pendingTasks = tasks.filter((t) => t.status !== 'completed').length;
  const activeGoals = goals.filter((g) => g.status === 'active');
  const avgGoalProgress =
    activeGoals.length > 0
      ? Math.round(activeGoals.reduce((acc, g) => acc + g.progress, 0) / activeGoals.length)
      : 0;
  const upcomingEventsToday = calendarEvents.filter((e) =>
    e.start_time.startsWith(todayPrefix)
  ).length;
  const pendingReminders = reminders.filter((r) => r.is_done === 0).length;
  const runningTimers = timers.filter(
    (t) => t.status === 'running' && t.target_epoch_ms > Date.now()
  ).length;
  const pendingStudyToday = studySessions.filter(
    (s) => s.session_date === todayPrefix && s.status === 'pending'
  ).length;

  return {
    goals,
    tasks,
    calendarEvents,
    reminders,
    timers,
    studyExams,
    studySessions,
    studyUnavailableDays,
    braviaSchedule,
    memories,
    routines,
    devices,
    activities,
    chatMessages,
    systemFlags,
    integrations,
    transitConfig: getTransitConfig(),
    transitSchedules: listTransitSchedules(),
    stats: {
      totalTasks: tasks.length,
      completedTasks,
      pendingTasks,
      activeGoals: activeGoals.length,
      avgGoalProgress,
      upcomingEventsToday,
      pendingReminders,
      runningTimers,
      pendingStudyToday,
      connectedClients: getConnectedClientCount(),
    },
  };
}

export async function handleAlexaSkillRequest(body: {
  request?: {
    type?: string;
    intent?: { name?: string; slots?: Record<string, { value?: string }> };
  };
}): Promise<Record<string, unknown>> {
  const reqType = body.request?.type || 'LaunchRequest';
  const intentName = body.request?.intent?.name || '';
  const flags = getSystemFlags();

  const buildAskResponse = (speech: string, endSession = true) => ({
    version: '1.0',
    response: {
      outputSpeech: {
        type: 'PlainText',
        text: speech,
      },
      shouldEndSession: endSession,
    },
  });

  if (reqType === 'LaunchRequest' || intentName === 'ActivateKapahIntent') {
    const pending = listTasks().filter((t) => t.status !== 'completed').length;
    logActivity('ALEXA SKILL', 'Alexa activó KAPAH', `${pending} tareas pendientes`);
    return buildAskResponse(
      `Hola ${flags.operatorName}, KAPAH está activo. Tienes ${pending} tareas pendientes. Puedes pedirme consultar tu rutina, tu estudio de hoy, activar modo descanso o preguntar por el bus 174.`,
      false
    );
  }

  if (intentName === 'RestModeIntent') {
    const restRoutine = listRoutines().find((r) => r.trigger_type === 'focus_rest');
    if (restRoutine) {
      await executeRoutine(restRoutine);
      return buildAskResponse(
        'He activado el modo descanso en KAPAH: notificaciones silenciadas, resumen de mañana preparado y orden de apagado enviada a Sony Bravia si está configurada.'
      );
    }
    return buildAskResponse('No encontré la rutina de modo descanso en KAPAH.');
  }

  if (intentName === 'RoutineQueryIntent') {
    const pendingTasks = listTasks().filter((t) => t.status !== 'completed').slice(0, 3);
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const todayStudy = listStudySessions().filter(
      (s) => s.session_date === todayPrefix && s.status === 'pending'
    );
    const taskNames = pendingTasks.map((t) => t.title).join(', ');
    const studyPart =
      todayStudy.length > 0
        ? ` En estudio tienes ${todayStudy[0].subject}: ${todayStudy[0].topic}.`
        : '';
    return buildAskResponse(
      `Tienes ${pendingTasks.length} tareas prioritarias: ${taskNames || 'ninguna pendiente'}.${studyPart}`
    );
  }

  if (intentName === 'NextBusIntent') {
    const transit = await getTransitLiveStatus({ stopId: '5255', lineFilter: '174' });
    const first = transit.departures[0];
    if (!first) {
      return buildAskResponse(
        'La parada 5255 para la línea 174 no tiene llegadas disponibles ahora o faltan las credenciales de EMT Madrid en el servidor.'
      );
    }
    if (first.isRealtime && first.estimateMinutes !== null) {
      return buildAskResponse(
        `Tu próximo autobús 174 en la parada 5255 hacia ${first.destination} sale en ${first.estimateMinutes} minutos.`
      );
    }
    return buildAskResponse(
      `Sin tiempo real de EMT; según horario programado, la línea ${first.line} sale a las ${first.scheduledTime}.`
    );
  }

  if (intentName === 'AddTaskIntent') {
    const taskText = body.request?.intent?.slots?.TaskText?.value?.trim();
    if (!taskText) {
      return buildAskResponse('Dime qué tarea quieres añadir a KAPAH.', false);
    }
    db.prepare(
      'INSERT INTO tasks (title, priority, status, source) VALUES (?, ?, ?, ?)'
    ).run(taskText, 'medium', 'pending', 'alexa_skill');
    logActivity('ALEXA SKILL', 'Tarea dictada desde Alexa', taskText);
    return buildAskResponse(`He añadido la tarea "${taskText}" a KAPAH.`);
  }

  return buildAskResponse(
    'Comando recibido en KAPAH. Puedes decir: activa modo descanso, consulta mi rutina o cuánto le falta al bus 174.'
  );
}

export async function controlSonyBravia(command: {
  action: 'power_on' | 'power_off' | 'set_volume' | 'set_input';
  volume?: number;
  inputUri?: string;
}): Promise<{ ok: boolean; configured: boolean; message: string }> {
  const ip = process.env.SONY_BRAVIA_IP?.trim();
  const psk = process.env.SONY_BRAVIA_PSK?.trim();
  const mac = process.env.SONY_BRAVIA_MAC?.trim() || getBraviaSchedule().mac_address.trim();

  if (command.action === 'power_on' && mac) {
    const wol = await sendWakeOnLan(mac);
    logActivity('KAPAH HOME', 'Bravia Wake-on-LAN', wol.detail, wol.ok ? 'info' : 'warn');
  }

  if (!ip || !psk) {
    return {
      ok: false,
      configured: false,
      message:
        'Sony Bravia KD-32W800 está PENDIENTE DE CONFIGURACIÓN (faltan SONY_BRAVIA_IP y SONY_BRAVIA_PSK en el servidor). Si el televisor está en red doméstica distinta al servidor cloud, usa Home Assistant o Wake-on-LAN local desde la app TV.',
    };
  }

  const cleanHost = ip.replace(/^https?:\/\//, '').split('/')[0];
  if (!/^[a-zA-Z0-9.-]+(:\d+)?$/.test(cleanHost)) {
    return { ok: false, configured: false, message: 'SONY_BRAVIA_IP no tiene un formato de host válido.' };
  }

  let endpoint = '/sony/system';
  let body: Record<string, unknown> = {};

  if (command.action === 'power_on' || command.action === 'power_off') {
    endpoint = '/sony/system';
    body = {
      method: 'setPowerStatus',
      id: 55,
      params: [{ status: command.action === 'power_on' }],
      version: '1.0',
    };
  } else if (command.action === 'set_volume') {
    const vol = Math.max(0, Math.min(100, Math.round(command.volume ?? 20)));
    endpoint = '/sony/audio';
    body = {
      method: 'setAudioVolume',
      id: 601,
      params: [{ volume: String(vol), target: 'speaker' }],
      version: '1.0',
    };
  } else if (command.action === 'set_input') {
    endpoint = '/sony/avContent';
    body = {
      method: 'setPlayContent',
      id: 101,
      params: [{ uri: command.inputUri || 'extInput:hdmi?port=1' }],
      version: '1.0',
    };
  }

  try {
    const resp = await fetch(`http://${cleanHost}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Auth-PSK': psk,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4500),
    });

    if (!resp.ok) {
      logActivity('KAPAH HOME', 'Error Sony Bravia HTTP', `HTTP ${resp.status} en ${command.action}`, 'error');
      return {
        ok: false,
        configured: true,
        message: `Sony Bravia respondió HTTP ${resp.status}`,
      };
    }

    if (command.action === 'power_on' || command.action === 'power_off') {
      db.prepare('UPDATE devices SET power_state = ?, last_seen_at = ? WHERE slug = ?').run(
        command.action === 'power_on' ? 'on' : 'off',
        new Date().toISOString(),
        'sony-bravia-kd32w800'
      );
    } else if (command.action === 'set_volume' && command.volume !== undefined) {
      db.prepare('UPDATE devices SET volume = ?, last_seen_at = ? WHERE slug = ?').run(
        Math.max(0, Math.min(100, Math.round(command.volume))),
        new Date().toISOString(),
        'sony-bravia-kd32w800'
      );
    } else if (command.action === 'set_input' && command.inputUri) {
      db.prepare('UPDATE devices SET active_source = ?, last_seen_at = ? WHERE slug = ?').run(
        command.inputUri,
        new Date().toISOString(),
        'sony-bravia-kd32w800'
      );
    }

    logActivity('KAPAH HOME', `Bravia: ${command.action}`, 'Comando enviado correctamente a KD-32W800.');
    return { ok: true, configured: true, message: 'Comando ejecutado en Sony Bravia KD-32W800.' };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Timeout';
    logActivity('KAPAH HOME', 'Error alcanzando Sony Bravia', `${cleanHost}: ${errMsg}`, 'error');
    return {
      ok: false,
      configured: true,
      message: `No se pudo alcanzar Sony Bravia en ${cleanHost}: ${errMsg}`,
    };
  }
}

let lastOnRunDate = '';
let lastOffRunDate = '';
let braviaSchedulerTimer: ReturnType<typeof setInterval> | null = null;

export async function runBraviaScheduleTick(forceTestAction?: 'power_on' | 'power_off'): Promise<{
  evaluatedAt: string;
  actionTaken: string;
  detail: string;
}> {
  const sched = getBraviaSchedule();
  const now = new Date();
  const madridParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const partMap = Object.fromEntries(madridParts.map((p) => [p.type, p.value]));
  const dateKey = `${partMap.year}-${partMap.month}-${partMap.day}`;
  const timeKey = `${partMap.hour}:${partMap.minute}`;
  const weekday = (partMap.weekday || '').toLowerCase();
  const isWeekend = weekday.startsWith('sat') || weekday.startsWith('sun');

  if (!forceTestAction) {
    if (!sched.enabled) {
      return { evaluatedAt: now.toISOString(), actionTaken: 'none', detail: 'Programación desactivada.' };
    }
    if (sched.weekdays_only && isWeekend) {
      return { evaluatedAt: now.toISOString(), actionTaken: 'skipped_weekend', detail: 'Fin de semana omitido (solo L-V).' };
    }
  }

  let triggered: 'power_on' | 'power_off' | null = forceTestAction ?? null;
  if (!triggered) {
    if (timeKey === sched.power_on_time && lastOnRunDate !== dateKey) {
      triggered = 'power_on';
      lastOnRunDate = dateKey;
    } else if (timeKey === sched.power_off_time && lastOffRunDate !== dateKey) {
      triggered = 'power_off';
      lastOffRunDate = dateKey;
    }
  }

  if (!triggered) {
    return { evaluatedAt: now.toISOString(), actionTaken: 'none', detail: `En espera (${timeKey} Madrid).` };
  }

  const outcome = await controlSonyBravia({ action: triggered });
  const summary = `${dateKey} ${timeKey} · ${triggered}: ${outcome.message}`;
  updateBraviaSchedule({ last_run_summary: summary });
  logActivity('AUTOMATIZACIÓN TV', `Programación ${triggered}`, summary, outcome.ok ? 'info' : 'warn');
  broadcastEvent('state:changed', { entity: 'bravia_schedule' });

  return {
    evaluatedAt: now.toISOString(),
    actionTaken: triggered,
    detail: outcome.message,
  };
}

export function startBraviaScheduler(): void {
  if (braviaSchedulerTimer) return;
  braviaSchedulerTimer = setInterval(() => {
    void runBraviaScheduleTick().catch((err) => {
      console.error('Bravia scheduler error:', err);
    });
  }, 45_000);
}

export async function queryHomeAssistantStates(): Promise<{
  configured: boolean;
  entities: Array<{ entity_id: string; state: string; friendly_name?: string }>;
  error?: string;
}> {
  const baseUrl = process.env.HOME_ASSISTANT_URL?.trim();
  const token = process.env.HOME_ASSISTANT_TOKEN?.trim();
  if (!baseUrl || !token) {
    return {
      configured: false,
      entities: [],
      error: 'PENDIENTE DE CONFIGURACIÓN: define HOME_ASSISTANT_URL y HOME_ASSISTANT_TOKEN.',
    };
  }

  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { configured: false, entities: [], error: 'URL de Home Assistant inválida.' };
    }
    const resp = await fetch(`${parsed.origin}/api/states`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) {
      return { configured: true, entities: [], error: `HTTP ${resp.status} desde Home Assistant.` };
    }
    const data = (await resp.json()) as Array<{
      entity_id: string;
      state: string;
      attributes?: { friendly_name?: string };
    }>;
    return {
      configured: true,
      entities: data.slice(0, 30).map((item) => ({
        entity_id: item.entity_id,
        state: item.state,
        friendly_name: item.attributes?.friendly_name,
      })),
    };
  } catch (err) {
    return {
      configured: true,
      entities: [],
      error: err instanceof Error ? err.message : 'Error de conexión con Home Assistant.',
    };
  }
}

export async function executeRoutine(routine: Routine): Promise<{
  routineName: string;
  results: Array<{ label: string; status: 'ejecutado' | 'pendiente_configuracion'; detail: string }>;
  tomorrowSummary?: string;
}> {
  const results: Array<{ label: string; status: 'ejecutado' | 'pendiente_configuracion'; detail: string }> = [];
  let tomorrowSummary: string | undefined;

  for (const action of routine.actions) {
    if (action.type === 'bravia_power_off') {
      const res = await controlSonyBravia({ action: 'power_off' });
      results.push({
        label: action.label,
        status: res.ok ? 'ejecutado' : 'pendiente_configuracion',
        detail: res.message,
      });
    } else if (action.type === 'bravia_power_on') {
      const res = await controlSonyBravia({ action: 'power_on' });
      results.push({
        label: action.label,
        status: res.ok ? 'ejecutado' : 'pendiente_configuracion',
        detail: res.message,
      });
    } else if (action.type === 'mute_kapah') {
      setSystemFlag('notificationsMuted', 'true');
      setSystemFlag('focusMode', 'Descanso');
      results.push({
        label: action.label,
        status: 'ejecutado',
        detail: 'Notificaciones de KAPAH silenciadas y modo Descanso activado.',
      });
    } else if (action.type === 'unmute_kapah') {
      setSystemFlag('notificationsMuted', 'false');
      setSystemFlag('focusMode', 'Estándar');
      results.push({
        label: action.label,
        status: 'ejecutado',
        detail: 'Notificaciones de KAPAH reactivadas.',
      });
    } else if (action.type === 'prepare_tomorrow_summary') {
      const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      const events = listCalendarEvents().filter((e) => e.start_time.startsWith(tomorrow));
      const pending = listTasks().filter((t) => t.status !== 'completed');
      const studyTomorrow = listStudySessions().filter(
        (s) => s.session_date === tomorrow && s.status === 'pending'
      );
      tomorrowSummary = `Resumen para ${tomorrow}: ${events.length} evento(s), ${pending.length} tarea(s) y ${studyTomorrow.length} sesión(es) de estudio.`;
      results.push({
        label: action.label,
        status: 'ejecutado',
        detail: tomorrowSummary,
      });
    } else if (action.type === 'check_presence') {
      const flags = getSystemFlags();
      setSystemFlag('lastPresenceCheck', new Date().toISOString());
      results.push({
        label: action.label,
        status: 'ejecutado',
        detail: flags.presenceDetected
          ? 'Presencia local detectada en estación.'
          : 'Sin señal de webcam activa; ejecutado bajo confirmación manual.',
      });
    } else if (action.type === 'show_dashboard_tasks') {
      const pending = listTasks().filter((t) => t.status !== 'completed').length;
      results.push({
        label: action.label,
        status: 'ejecutado',
        detail: `Dashboard sincronizado con ${pending} tarea(s) pendiente(s).`,
      });
    }
  }

  db.prepare('UPDATE routines SET last_triggered_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    routine.id
  );

  logActivity(
    'RUTINAS',
    `Rutina ejecutada: ${routine.name}`,
    results.map((r) => `${r.label}: ${r.status}`).join(' | ')
  );

  return { routineName: routine.name, results, tomorrowSummary };
}

export function parseAndImportIcs(icsText: string): { imported: number; skippedDuplicates: number } {
  const lines = icsText.replace(/\r\n /g, '').split(/\r?\n/);
  let inEvent = false;
  let uid = '';
  let summary = '';
  let dtStart = '';
  let dtEnd = '';
  let location = '';
  let imported = 0;
  let skippedDuplicates = 0;

  const normalizeIcsDate = (raw: string): string => {
    const clean = raw.replace(/^.*:/, '').trim();
    const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2}))?/);
    if (!m) return new Date().toISOString();
    const [, y, mo, d, h = '09', mi = '00', s = '00'] = m;
    return `${y}-${mo}-${d}T${h}:${mi}:${s}`;
  };

  const stmt = db.prepare(`
    INSERT INTO calendar_events (title, start_time, end_time, location, category, source, external_id, is_demo)
    VALUES (?, ?, ?, ?, 'Apple Calendar', 'apple_calendar', ?, 0)
    ON CONFLICT(external_id) DO NOTHING
  `);

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      uid = '';
      summary = '';
      dtStart = '';
      dtEnd = '';
      location = '';
    } else if (line === 'END:VEVENT' && inEvent) {
      inEvent = false;
      if (summary && dtStart) {
        const startIso = normalizeIcsDate(dtStart);
        const endIso = dtEnd ? normalizeIcsDate(dtEnd) : startIso;
        const extId = uid || `ics-${summary}-${startIso}`;
        const info = stmt.run(summary, startIso, endIso, location, extId);
        if (info.changes > 0) imported += 1;
        else skippedDuplicates += 1;
      }
    } else if (inEvent) {
      if (line.startsWith('UID:')) uid = line.slice(4).trim();
      else if (line.startsWith('SUMMARY:')) summary = line.slice(8).trim();
      else if (line.startsWith('DTSTART')) dtStart = line;
      else if (line.startsWith('DTEND')) dtEnd = line;
      else if (line.startsWith('LOCATION:')) location = line.slice(9).trim();
    }
  }

  logActivity('KAPAH LIFE', 'Importación Apple Calendar (.ics)', `${imported} nuevos, ${skippedDuplicates} duplicados omitidos.`);
  return { imported, skippedDuplicates };
}
