import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import type {
  ActivityLog,
  CalendarEvent,
  ChatMessage,
  DeviceRecord,
  Goal,
  MemoryItem,
  Reminder,
  Routine,
  RoutineAction,
  SystemStateFlags,
  Task,
  TransitConfig,
  TransitSchedule,
} from '../src/types/kapah.ts';

const DB_PATH = path.resolve(process.cwd(), 'kapah.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Personal',
    progress INTEGER NOT NULL DEFAULT 0,
    target_date TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'medium',
    status TEXT NOT NULL DEFAULT 'pending',
    due_date TEXT,
    goal_id INTEGER REFERENCES goals(id) ON DELETE SET NULL,
    source TEXT NOT NULL DEFAULT 'manual',
    external_id TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS calendar_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Agenda',
    source TEXT NOT NULL DEFAULT 'manual',
    external_id TEXT UNIQUE,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    trigger_time TEXT,
    trigger_type TEXT NOT NULL DEFAULT 'time',
    is_done INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'manual',
    external_id TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Preferencia',
    authorized_by_user INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS routines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    trigger_type TEXT NOT NULL DEFAULT 'manual',
    trigger_label TEXT NOT NULL DEFAULT '',
    actions_json TEXT NOT NULL DEFAULT '[]',
    is_enabled INTEGER NOT NULL DEFAULT 1,
    last_triggered_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS devices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    device_type TEXT NOT NULL,
    room TEXT NOT NULL DEFAULT 'Estudio',
    integration_status TEXT NOT NULL DEFAULT 'PENDIENTE DE CONFIGURACIÓN',
    status_reason TEXT NOT NULL DEFAULT '',
    power_state TEXT NOT NULL DEFAULT 'unknown',
    volume INTEGER,
    active_source TEXT,
    last_seen_at TEXT
  );

  CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    module TEXT NOT NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    has_image INTEGER NOT NULL DEFAULT 0,
    tools_used TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS system_kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS transit_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    city TEXT NOT NULL DEFAULT 'Madrid',
    provider TEXT NOT NULL DEFAULT 'emt_madrid',
    stop_id TEXT NOT NULL DEFAULT '',
    stop_name TEXT NOT NULL DEFAULT '',
    favorite_lines TEXT NOT NULL DEFAULT '',
    destination TEXT NOT NULL DEFAULT '',
    morning_departure_time TEXT NOT NULL DEFAULT '08:15',
    gtfs_url TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS transit_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stop_id TEXT NOT NULL,
    line TEXT NOT NULL,
    destination TEXT NOT NULL,
    scheduled_time TEXT NOT NULL,
    days_of_week TEXT NOT NULL DEFAULT 'L-V'
  );
`);

export function seedInitialData(): void {
  const operatorName = process.env.KAPAH_OPERATOR_NAME || 'Aitor';

  const kvCount = db.prepare('SELECT COUNT(*) as c FROM system_kv').get() as { c: number };
  if (kvCount.c === 0) {
    const insertKv = db.prepare('INSERT OR IGNORE INTO system_kv (key, value) VALUES (?, ?)');
    insertKv.run('notificationsMuted', 'false');
    insertKv.run('focusMode', 'Estándar');
    insertKv.run('lastPresenceCheck', '');
    insertKv.run('presenceDetected', 'false');
    insertKv.run('operatorName', operatorName);
    insertKv.run('wakeWord', process.env.KAPAH_WAKE_WORD || 'Kapah');
    insertKv.run('voiceFirstEnabled', 'true');
    insertKv.run('voicePrivacyPaused', 'false');
    insertKv.run('aiProvider', 'gemini');
    insertKv.run('aiModel', 'gemini-4-hydrogen');
    insertKv.run('briefTvReplies', 'true');
    insertKv.run('rememberPreferences', 'true');
    insertKv.run('weatherCity', process.env.KAPAH_WEATHER_CITY || 'Madrid');
    insertKv.run('weatherLat', process.env.KAPAH_WEATHER_LAT || '40.4168');
    insertKv.run('weatherLon', process.env.KAPAH_WEATHER_LON || '-3.7038');
  } else {
    const ensureKv = db.prepare('INSERT OR IGNORE INTO system_kv (key, value) VALUES (?, ?)');
    ensureKv.run('wakeWord', process.env.KAPAH_WAKE_WORD || 'Kapah');
    ensureKv.run('voiceFirstEnabled', 'true');
    ensureKv.run('voicePrivacyPaused', 'false');
    ensureKv.run('aiProvider', 'gemini');
    ensureKv.run('aiModel', 'gemini-4-hydrogen');
    ensureKv.run('briefTvReplies', 'true');
    ensureKv.run('rememberPreferences', 'true');
    ensureKv.run('weatherCity', process.env.KAPAH_WEATHER_CITY || 'Madrid');
    ensureKv.run('weatherLat', process.env.KAPAH_WEATHER_LAT || '40.4168');
    ensureKv.run('weatherLon', process.env.KAPAH_WEATHER_LON || '-3.7038');
  }

  db.prepare(
    `INSERT OR IGNORE INTO transit_config (id, city, provider, stop_id, stop_name, favorite_lines, destination, morning_departure_time, gtfs_url)
     VALUES (1, 'Madrid', 'emt_madrid', '', '', '', '', '08:15', '')`
  ).run();

  const deviceCount = db.prepare('SELECT COUNT(*) as c FROM devices').get() as { c: number };
  if (deviceCount.c === 0) {
    const insertDevice = db.prepare(`
      INSERT INTO devices (slug, name, device_type, room, integration_status, status_reason, power_state, volume, active_source, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const nowIso = new Date().toISOString();
    insertDevice.run(
      'macbook-m1-pro',
      'MacBook Pro M1 Pro',
      'macbook',
      'Escritorio',
      'FUNCIONANDO',
      'Cliente web y captura de pantalla del navegador activos (agente nativo macOS disponible en /python-backend).',
      'on',
      null,
      'macOS',
      nowIso
    );
    insertDevice.run(
      'sony-bravia-kd32w800',
      'Sony Bravia KD-32W800',
      'bravia_tv',
      'Salón',
      'PENDIENTE DE CONFIGURACIÓN',
      'Requiere SONY_BRAVIA_IP y SONY_BRAVIA_PSK en .env o puente Home Assistant en red local.',
      'unknown',
      24,
      'HDMI 1',
      null
    );
    insertDevice.run(
      'iphone-16-plus',
      'iPhone 16 Plus',
      'iphone',
      'Móvil',
      'FUNCIONANDO',
      'PWA instalable desde Safari + sincronización WebSocket en tiempo real; Atajos iOS listos vía webhook.',
      'on',
      null,
      'Safari PWA',
      nowIso
    );
    insertDevice.run(
      'xbox-series-s',
      'Xbox Series S',
      'xbox',
      'Salón',
      'PENDIENTE DE CONFIGURACIÓN',
      'Requiere capturadora HDMI conectada al Mac para análisis en vivo (admite capturas manuales desde ahora).',
      'unknown',
      null,
      'HDMI 2',
      null
    );
    insertDevice.run(
      'echo-dot-4',
      'Amazon Echo Dot 4',
      'echo_dot',
      'Salón',
      'PENDIENTE DE CONFIGURACIÓN',
      'Requiere Home Assistant (Alexa Media Player) o Skill webhook configurada.',
      'unknown',
      null,
      null,
      null
    );
    insertDevice.run(
      'usb-webcam',
      'Webcam USB Local',
      'webcam',
      'Escritorio',
      'FUNCIONANDO',
      'Lista para procesamiento 100% local en navegador mediante permiso explícito del usuario.',
      'off',
      null,
      'Local MediaStream',
      null
    );
    insertDevice.run(
      'hdmi-capture',
      'Capturadora HDMI (Xbox / TV)',
      'hdmi_capture',
      'Escritorio',
      'PENDIENTE DE CONFIGURACIÓN',
      'Selecciona el dispositivo UVC/HDMI en KAPAH Screen cuando esté conectado por USB.',
      'off',
      null,
      null,
      null
    );
  }

  const routineCount = db.prepare('SELECT COUNT(*) as c FROM routines').get() as { c: number };
  if (routineCount.c === 0) {
    const insertRoutine = db.prepare(`
      INSERT INTO routines (name, description, trigger_type, trigger_label, actions_json, is_enabled)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertRoutine.run(
      'Modo Descanso',
      'Apaga la Sony Bravia, silencia notificaciones de KAPAH y prepara el resumen del día siguiente.',
      'focus_rest',
      'Al activar Modo Descanso (iOS / Manual)',
      JSON.stringify([
        { type: 'bravia_power_off', label: 'Apagar Sony Bravia KD-32W800' },
        { type: 'mute_kapah', label: 'Silenciar notificaciones de KAPAH' },
        { type: 'prepare_tomorrow_summary', label: 'Preparar resumen del día siguiente' },
      ] satisfies RoutineAction[]),
      1
    );
    insertRoutine.run(
      'Llegada a Casa',
      'Consulta detección de presencia, enciende la televisión si está autorizada, muestra el dashboard y tareas pendientes.',
      'presence_arrival',
      'Al detectar llegada / presencia',
      JSON.stringify([
        { type: 'check_presence', label: 'Consultar presencia local' },
        { type: 'bravia_power_on', label: 'Encender Sony Bravia (si autorizada)' },
        { type: 'show_dashboard_tasks', label: 'Mostrar dashboard y tareas pendientes' },
      ] satisfies RoutineAction[]),
      1
    );
  }

  const goalCount = db.prepare('SELECT COUNT(*) as c FROM goals').get() as { c: number };
  if (goalCount.c === 0) {
    const today = new Date();
    const nextMonth = new Date(today.getTime() + 30 * 86400000).toISOString().slice(0, 10);
    const info = db
      .prepare(
        'INSERT INTO goals (title, description, category, progress, target_date, status) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(
        'Desplegar ecosistema KAPAH OS en MacBook Pro M1 Pro',
        'Configurar entorno local, conectar Sony Bravia KD-32W800, Home Assistant y PWA en iPhone 16 Plus.',
        'Tecnología',
        35,
        nextMonth,
        'active'
      );

    const goalId = Number(info.lastInsertRowid);
    const todayStr = today.toISOString().slice(0, 10);
    const insertTask = db.prepare(
      'INSERT INTO tasks (title, notes, priority, status, due_date, goal_id, source) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    insertTask.run(
      'Configurar IP fija y PSK en Sony Bravia KD-32W800',
      'Ajustes > Red > Red doméstica > Control IP en la TV para habilitar encendido y volumen.',
      'high',
      'pending',
      todayStr,
      goalId,
      'manual'
    );
    insertTask.run(
      'Instalar KAPAH Mobile PWA en iPhone 16 Plus',
      'Abrir desde Safari y pulsar Compartir > Añadir a pantalla de inicio.',
      'medium',
      'pending',
      todayStr,
      goalId,
      'manual'
    );
  }

  const calCount = db.prepare('SELECT COUNT(*) as c FROM calendar_events').get() as { c: number };
  if (calCount.c === 0) {
    const todayStr = new Date().toISOString().slice(0, 10);
    const insertCal = db.prepare(`
      INSERT INTO calendar_events (title, start_time, end_time, location, category, source, external_id, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertCal.run(
      'Bloque de enfoque técnico (Demostración)',
      `${todayStr}T10:00:00`,
      `${todayStr}T11:30:00`,
      'MacBook Pro M1 Pro',
      'Enfoque',
      'demo',
      `demo-${todayStr}-1`,
      1
    );
    insertCal.run(
      'Revisión diaria de objetivos y rutinas (Demostración)',
      `${todayStr}T19:30:00`,
      `${todayStr}T20:00:00`,
      'Salón · Bravia HUD',
      'Organización',
      'demo',
      `demo-${todayStr}-2`,
      1
    );
  }

  const remCount = db.prepare('SELECT COUNT(*) as c FROM reminders').get() as { c: number };
  if (remCount.c === 0) {
    db.prepare(
      'INSERT INTO reminders (title, trigger_time, trigger_type, is_done, source) VALUES (?, ?, ?, ?, ?)'
    ).run(
      'Revisar tareas pendientes al llegar al escritorio',
      null,
      'presence',
      0,
      'manual'
    );
  }

  const actCount = db.prepare('SELECT COUNT(*) as c FROM activity_logs').get() as { c: number };
  if (actCount.c === 0) {
    logActivity('KAPAH CORE', 'Sistema inicializado', 'Base de datos SQLite y sincronización WebSocket activas.');
  }
}

export function logActivity(module: string, action: string, detail = ''): ActivityLog {
  const res = db
    .prepare('INSERT INTO activity_logs (module, action, detail) VALUES (?, ?, ?)')
    .run(module, action, detail);
  return db
    .prepare('SELECT * FROM activity_logs WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as unknown as ActivityLog;
}

export function getSystemFlags(): SystemStateFlags {
  const rows = db.prepare('SELECT key, value FROM system_kv').all() as Array<{
    key: string;
    value: string;
  }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawProvider = map.get('aiProvider');
  const aiProvider: 'gemini' | 'groq' | 'openrouter' =
    rawProvider === 'groq' || rawProvider === 'openrouter' ? rawProvider : 'gemini';

  return {
    notificationsMuted: map.get('notificationsMuted') === 'true',
    focusMode: map.get('focusMode') || 'Estándar',
    lastPresenceCheck: map.get('lastPresenceCheck') || null,
    presenceDetected: map.get('presenceDetected') === 'true',
    operatorName: map.get('operatorName') || process.env.KAPAH_OPERATOR_NAME || 'Aitor',
    wakeWord: map.get('wakeWord') || process.env.KAPAH_WAKE_WORD || 'Kapah',
    voiceFirstEnabled: map.get('voiceFirstEnabled') !== 'false',
    voicePrivacyPaused: map.get('voicePrivacyPaused') === 'true',
    aiProvider,
    aiModel: map.get('aiModel') || 'gemini-4-hydrogen',
    briefTvReplies: map.get('briefTvReplies') !== 'false',
    rememberPreferences: map.get('rememberPreferences') !== 'false',
    weatherCity: map.get('weatherCity') || process.env.KAPAH_WEATHER_CITY || 'Madrid',
    weatherLat: Number(map.get('weatherLat') || process.env.KAPAH_WEATHER_LAT || '40.4168'),
    weatherLon: Number(map.get('weatherLon') || process.env.KAPAH_WEATHER_LON || '-3.7038'),
  };
}

export function setSystemFlag(key: string, value: string): void {
  db.prepare(
    'INSERT INTO system_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function listGoals(): Goal[] {
  return db.prepare('SELECT * FROM goals ORDER BY status ASC, id DESC').all() as unknown as Goal[];
}

export function listTasks(): Task[] {
  return db
    .prepare(
      "SELECT * FROM tasks ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, id DESC"
    )
    .all() as unknown as Task[];
}

export function listCalendarEvents(): CalendarEvent[] {
  return db
    .prepare('SELECT * FROM calendar_events ORDER BY start_time ASC')
    .all() as unknown as CalendarEvent[];
}

export function listReminders(): Reminder[] {
  return db
    .prepare('SELECT * FROM reminders ORDER BY is_done ASC, id DESC')
    .all() as unknown as Reminder[];
}

export function listMemories(): MemoryItem[] {
  return db.prepare('SELECT * FROM memories ORDER BY id DESC').all() as unknown as MemoryItem[];
}

export function listRoutines(): Routine[] {
  const rows = db.prepare('SELECT * FROM routines ORDER BY id ASC').all() as Array<{
    id: number;
    name: string;
    description: string;
    trigger_type: 'focus_rest' | 'presence_arrival' | 'manual';
    trigger_label: string;
    actions_json: string;
    is_enabled: number;
    last_triggered_at: string | null;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    trigger_type: r.trigger_type,
    trigger_label: r.trigger_label,
    actions: JSON.parse(r.actions_json || '[]') as RoutineAction[],
    is_enabled: r.is_enabled,
    last_triggered_at: r.last_triggered_at,
    created_at: r.created_at,
  }));
}

export function listDevices(): DeviceRecord[] {
  return db.prepare('SELECT * FROM devices ORDER BY id ASC').all() as unknown as DeviceRecord[];
}

export function listActivities(limit = 25): ActivityLog[] {
  return db
    .prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as ActivityLog[];
}

export function listChatMessages(limit = 40): ChatMessage[] {
  return db
    .prepare('SELECT * FROM (SELECT * FROM chat_messages ORDER BY id DESC LIMIT ?) ORDER BY id ASC')
    .all(limit) as unknown as ChatMessage[];
}

export function getTransitConfig(): TransitConfig {
  return db.prepare('SELECT * FROM transit_config WHERE id = 1').get() as unknown as TransitConfig;
}

export function updateTransitConfig(patch: Partial<Omit<TransitConfig, 'id' | 'updated_at'>>): TransitConfig {
  const current = getTransitConfig();
  db.prepare(
    `UPDATE transit_config
     SET city = ?, provider = ?, stop_id = ?, stop_name = ?, favorite_lines = ?, destination = ?, morning_departure_time = ?, gtfs_url = ?, updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    patch.city ?? current.city,
    patch.provider ?? current.provider,
    patch.stop_id ?? current.stop_id,
    patch.stop_name ?? current.stop_name,
    patch.favorite_lines ?? current.favorite_lines,
    patch.destination ?? current.destination,
    patch.morning_departure_time ?? current.morning_departure_time,
    patch.gtfs_url ?? current.gtfs_url
  );
  return getTransitConfig();
}

export function listTransitSchedules(): TransitSchedule[] {
  return db
    .prepare('SELECT * FROM transit_schedules ORDER BY scheduled_time ASC')
    .all() as unknown as TransitSchedule[];
}

seedInitialData();
