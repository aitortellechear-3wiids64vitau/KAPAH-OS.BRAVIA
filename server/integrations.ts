import {
  db,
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
  listTasks,
  listTransitSchedules,
  logActivity,
  setSystemFlag,
} from './db.ts';
import { getTransitLiveStatus } from './transit.ts';
import { getConnectedClientCount } from './ws.ts';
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
  const hasAppleSecret = isEnvConfigured(process.env.APPLE_SHORTCUT_SECRET);

  return [
    {
      id: 'kapah-core',
      name: 'KAPAH Core & SQLite',
      category: 'Núcleo',
      status: 'FUNCIONANDO',
      summary: 'Base de datos SQLite local (kapah.db) y API REST operativas.',
      requirements: 'Activo automáticamente en el servidor.',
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
        ? 'Asistente multimodal, herramientas sobre SQLite y síntesis de voz activos.'
        : 'Falta GEMINI_API_KEY en el entorno del servidor.',
      requirements: 'Configurar GEMINI_API_KEY en Settings > Secrets o .env.',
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
      summary: 'Procesamiento local en navegador sin grabación ni subida permanente; requiere permiso de cámara.',
      requirements: 'Reconocimiento biométrico facial avanzado pendiente de agente local en Mac M1.',
    },
    {
      id: 'kapah-screen-mac',
      name: 'KAPAH Screen (MacBook Pro M1 Pro)',
      category: 'Pantalla',
      status: 'FUNCIONANDO',
      summary: 'Captura de ventana/pantalla autorizada vía getDisplayMedia + análisis multimodal.',
      requirements: 'Captura continua en segundo plano sin diálogo web requiere agente nativo macOS.',
    },
    {
      id: 'kapah-screen-ios',
      name: 'Captura de pantalla directa en iOS Safari',
      category: 'Pantalla',
      status: 'NO COMPATIBLE',
      summary: 'iOS Safari no expone getDisplayMedia para capturar otras apps en segundo plano.',
      requirements: 'Usar subida manual de capturas o Atajos de iOS.',
    },
    {
      id: 'sony-bravia-control',
      name: 'Sony Bravia KD-32W800 (Control IP)',
      category: 'Domótica',
      status: hasBravia ? 'FUNCIONANDO' : 'PENDIENTE DE CONFIGURACIÓN',
      summary: hasBravia
        ? 'Puente IP REST/JSON-RPC configurado para encendido, volumen y fuentes HDMI.'
        : 'Falta SONY_BRAVIA_IP y SONY_BRAVIA_PSK (o puente Home Assistant).',
      requirements: 'Activar Control IP en Ajustes de red de la Sony Bravia y añadir variables en .env.',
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
      id: 'xbox-stockfish',
      name: 'Xbox Series S + Capturadora HDMI + Stockfish',
      category: 'Juegos / Pantalla',
      status: 'PENDIENTE DE CONFIGURACIÓN',
      summary: 'Análisis de capturas e interfaces Xbox operativo vía imagen; motor local Stockfish requiere binario en Mac M1.',
      requirements: 'Conectar capturadora HDMI USB y ejecutar python-backend con brew install stockfish.',
    },
    {
      id: 'home-assistant',
      name: 'Home Assistant',
      category: 'Domótica',
      status: hasHA ? 'FUNCIONANDO' : 'PENDIENTE DE CONFIGURACIÓN',
      summary: hasHA
        ? 'Conectado al servidor Home Assistant configurado.'
        : 'Falta HOME_ASSISTANT_URL y HOME_ASSISTANT_TOKEN.',
      requirements: 'Crear Long-Lived Access Token en Home Assistant y añadirlo a .env.',
    },
    {
      id: 'amazon-echo-dot',
      name: 'Amazon Echo Dot 4 (Alexa)',
      category: 'Domótica',
      status: hasHA ? 'PENDIENTE DE CONFIGURACIÓN' : 'PENDIENTE DE CONFIGURACIÓN',
      summary: 'Se integra a través de Home Assistant (Alexa Media Player) o webhook de rutinas Alexa.',
      requirements: 'Vincular cuenta Alexa en Home Assistant o crear rutina con llamada webhook.',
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
      id: 'kapah-transit',
      name: 'KAPAH Transit (EMT Madrid / GTFS)',
      category: 'Transporte',
      status:
        isEnvConfigured(process.env.EMT_CLIENT_ID) && isEnvConfigured(process.env.EMT_PASS_KEY)
          ? 'FUNCIONANDO'
          : 'PENDIENTE DE CONFIGURACIÓN',
      summary:
        isEnvConfigured(process.env.EMT_CLIENT_ID) && isEnvConfigured(process.env.EMT_PASS_KEY)
          ? 'Cliente oficial EMT Madrid MobilityLabs v2 activo.'
          : 'Requiere EMT_CLIENT_ID y EMT_PASS_KEY para tiempo real (admite horarios programados locales).',
      requirements: 'Configurar parada habitual y credenciales EMT Madrid en .env.',
    },
    {
      id: 'kapah-tv-apk',
      name: 'KAPAH TV APK (Sony Bravia KD-32W800)',
      category: 'Televisión Android TV',
      status: 'PENDIENTE DE CONFIGURACIÓN',
      summary: 'Proyecto Kotlin Android TV nativo generado en /tv-display/android-tv; pendiente de compilación y prueba en KD-32W800 real.',
      requirements: 'Compilar APK con Android Studio/Gradle, instalar en KD-32W800 y verificar arranque automático.',
    },
    {
      id: 'bravia-rmf-tx520e',
      name: 'Botón Prime Video Mando RMF-TX520E',
      category: 'Televisión Android TV',
      status: 'PENDIENTE DE CONFIGURACIÓN',
      summary: 'Servicio de Accesibilidad sin root preparado para inspeccionar scancodes; pendiente de verificación física en KD-32W800.',
      requirements: 'Comprobar en el televisor real si el firmware permite distinguir el código del botón Prime Video sin intercepción previa del sistema.',
    },
    {
      id: 'alexa-official-skill',
      name: 'Alexa Oficial (Echo Dot 4 Skill & Webhook)',
      category: 'Domótica / Voz',
      status: isEnvConfigured(process.env.ALEXA_WEBHOOK_SECRET)
        ? 'FUNCIONANDO'
        : 'PENDIENTE DE CONFIGURACIÓN',
      summary: 'Conserva Alexa oficial intacta en Echo Dot 4. Endpoint ASK /api/integrations/alexa/skill operativo.',
      requirements: 'Desplegar Skill privada en Alexa Developer Console o rutina Home Assistant sin usar el micrófono del Echo como mic genérico.',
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
    : 'Requiere SONY_BRAVIA_IP y SONY_BRAVIA_PSK en .env o puente Home Assistant.';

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

export function buildSnapshot(): KapahSnapshot {
  syncDeviceStatusesWithEnv();

  const goals = listGoals();
  const tasks = listTasks();
  const calendarEvents = listCalendarEvents();
  const reminders = listReminders();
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

  return {
    goals,
    tasks,
    calendarEvents,
    reminders,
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
      `Hola ${flags.operatorName}, KAPAH está activo. Tienes ${pending} tareas pendientes. Puedes pedirme consultar tu rutina, activar modo descanso o preguntar por el próximo autobús.`,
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
    const todayEvents = listCalendarEvents().filter((e) => e.start_time.startsWith(todayPrefix));
    const taskNames = pendingTasks.map((t) => t.title).join(', ');
    return buildAskResponse(
      `Tienes ${todayEvents.length} evento en agenda hoy y ${pendingTasks.length} tareas prioritarias: ${taskNames || 'ninguna pendiente'}.`
    );
  }

  if (intentName === 'NextBusIntent') {
    const transit = await getTransitLiveStatus();
    const first = transit.departures[0];
    if (!first) {
      return buildAskResponse(
        'Tu parada habitual en KAPAH Transit aún no tiene salidas disponibles o está pendiente de configuración.'
      );
    }
    if (first.isRealtime && first.estimateMinutes !== null) {
      return buildAskResponse(
        `Tu próximo autobús, línea ${first.line} hacia ${first.destination}, sale en ${first.estimateMinutes} minutos.`
      );
    }
    return buildAskResponse(
      `Sin datos en tiempo real; según el horario programado, la línea ${first.line} sale a las ${first.scheduledTime}.`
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
    'Comando recibido en KAPAH. Puedes decir: activa modo descanso, consulta mi rutina o cuándo pasa el autobús.'
  );
}

export async function controlSonyBravia(command: {
  action: 'power_on' | 'power_off' | 'set_volume' | 'set_input';
  volume?: number;
  inputUri?: string;
}): Promise<{ ok: boolean; configured: boolean; message: string }> {
  const ip = process.env.SONY_BRAVIA_IP?.trim();
  const psk = process.env.SONY_BRAVIA_PSK?.trim();

  if (!ip || !psk) {
    return {
      ok: false,
      configured: false,
      message:
        'Sony Bravia KD-32W800 está PENDIENTE DE CONFIGURACIÓN (faltan SONY_BRAVIA_IP y SONY_BRAVIA_PSK en .env).',
    };
  }

  // Validate IP/hostname safely to prevent arbitrary URL scheme injection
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
    return {
      ok: false,
      configured: true,
      message: `No se pudo alcanzar Sony Bravia en ${cleanHost}: ${err instanceof Error ? err.message : 'Timeout'}`,
    };
  }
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
      tomorrowSummary = `Resumen para ${tomorrow}: ${events.length} evento(s) en agenda y ${pending.length} tarea(s) pendiente(s).`;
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
