import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import type {
  ActivityLog,
  BraviaScheduleConfig,
  CalendarEvent,
  ChatMessage,
  DeviceRecord,
  FreeAiProviderId,
  Goal,
  MemoryItem,
  Reminder,
  Routine,
  RoutineAction,
  StudyDifficulty,
  StudyExam,
  StudySession,
  StudyTopic,
  StudyUnavailableDay,
  SystemStateFlags,
  Task,
  TimerItem,
  TransitConfig,
  TransitSchedule,
} from '../src/types/kapah.ts';

const DB_PATH = process.env.KAPAH_DB_PATH?.trim()
  ? path.resolve(process.env.KAPAH_DB_PATH.trim())
  : path.resolve(process.cwd(), 'kapah.db');

function openDatabaseWithRecovery(dbPath: string): DatabaseSync {
  const tryOpen = () => {
    const conn = new DatabaseSync(dbPath);
    conn.exec('PRAGMA busy_timeout = 5000;');
    conn.exec('PRAGMA journal_mode = WAL;');
    conn.exec('PRAGMA foreign_keys = ON;');
    return conn;
  };

  try {
    return tryOpen();
  } catch (err) {
    console.warn('KAPAH SQLite recovery triggered for', dbPath, err);
    const stamp = Date.now();
    for (const suffix of ['', '-wal', '-shm']) {
      const target = `${dbPath}${suffix}`;
      if (fs.existsSync(target)) {
        try {
          fs.renameSync(target, `${target}.corrupt.${stamp}`);
        } catch {
          fs.rmSync(target, { force: true });
        }
      }
    }
    return tryOpen();
  }
}

export const db = openDatabaseWithRecovery(DB_PATH);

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

  CREATE TABLE IF NOT EXISTS timers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    duration_seconds INTEGER NOT NULL,
    target_epoch_ms INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'running',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS study_exams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject TEXT NOT NULL,
    exam_date TEXT NOT NULL,
    difficulty TEXT NOT NULL DEFAULT 'media',
    topics_json TEXT NOT NULL DEFAULT '[]',
    total_recommended_hours REAL NOT NULL DEFAULT 4,
    explanation TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS study_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_id INTEGER NOT NULL REFERENCES study_exams(id) ON DELETE CASCADE,
    session_date TEXT NOT NULL,
    topic TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL DEFAULT 45,
    is_review INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS study_unavailable_days (
    day_date TEXT PRIMARY KEY,
    reason TEXT NOT NULL DEFAULT 'Día marcado como no disponible'
  );

  CREATE TABLE IF NOT EXISTS bravia_schedule (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER NOT NULL DEFAULT 1,
    power_on_time TEXT NOT NULL DEFAULT '07:15',
    power_off_time TEXT NOT NULL DEFAULT '08:00',
    weekdays_only INTEGER NOT NULL DEFAULT 1,
    mac_address TEXT NOT NULL DEFAULT '',
    last_run_summary TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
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
    level TEXT NOT NULL DEFAULT 'info',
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
    stop_id TEXT NOT NULL DEFAULT '5255',
    stop_name TEXT NOT NULL DEFAULT 'Parada 5255 · Línea 174',
    favorite_lines TEXT NOT NULL DEFAULT '174',
    destination TEXT NOT NULL DEFAULT '',
    morning_departure_time TEXT NOT NULL DEFAULT '07:45',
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

  CREATE TABLE IF NOT EXISTS chat_summaries (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    summary_text TEXT NOT NULL DEFAULT '',
    last_message_id INTEGER NOT NULL DEFAULT 0,
    summarized_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ai_provider_state (
    provider TEXT PRIMARY KEY,
    cooldown_until_ms INTEGER NOT NULL DEFAULT 0,
    requests_today INTEGER NOT NULL DEFAULT 0,
    last_reset_date TEXT NOT NULL DEFAULT '',
    last_error TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Schema migration for existing DBs that lacked activity_logs.level
try {
  db.exec("ALTER TABLE activity_logs ADD COLUMN level TEXT NOT NULL DEFAULT 'info';");
} catch {
  // Column already exists
}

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
    insertKv.run('aiProvider', 'groq');
    insertKv.run('aiModel', 'openai/gpt-oss-20b');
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
    ensureKv.run('aiProvider', 'groq');
    ensureKv.run('aiModel', 'openai/gpt-oss-20b');
    ensureKv.run('briefTvReplies', 'true');
    ensureKv.run('rememberPreferences', 'true');
    ensureKv.run('weatherCity', process.env.KAPAH_WEATHER_CITY || 'Madrid');
    ensureKv.run('weatherLat', process.env.KAPAH_WEATHER_LAT || '40.4168');
    ensureKv.run('weatherLon', process.env.KAPAH_WEATHER_LON || '-3.7038');
  }

  // Upgrade deprecated/retired Groq or OpenRouter model IDs cleanly
  db.prepare(
    "UPDATE system_kv SET value = 'openai/gpt-oss-20b' WHERE key = 'aiModel' AND value IN ('llama-3.3-70b-versatile', 'llama-3.1-8b-instant')"
  ).run();
  db.prepare(
    "UPDATE system_kv SET value = 'openrouter/free' WHERE key = 'aiModel' AND value IN ('meta-llama/llama-3.3-70b-instruct:free', 'google/gemma-3-27b-it:free')"
  ).run();
  db.prepare("INSERT OR IGNORE INTO chat_summaries (id, summary_text, last_message_id, summarized_count) VALUES (1, '', 0, 0)").run();

  db.prepare(
    `INSERT OR IGNORE INTO transit_config (id, city, provider, stop_id, stop_name, favorite_lines, destination, morning_departure_time, gtfs_url)
     VALUES (1, 'Madrid', 'emt_madrid', '5255', 'Parada 5255 · Línea 174', '174', '', '07:45', '')`
  ).run();

  // Upgrade legacy blank transit config automatically to Madrid 5255 / 174
  const existingTransit = db
    .prepare('SELECT stop_id, favorite_lines FROM transit_config WHERE id = 1')
    .get() as { stop_id: string; favorite_lines: string } | undefined;
  if (existingTransit && !existingTransit.stop_id.trim()) {
    db.prepare(
      `UPDATE transit_config
       SET city = 'Madrid',
           provider = 'emt_madrid',
           stop_id = '5255',
           stop_name = 'Parada 5255 · Línea 174',
           favorite_lines = CASE WHEN trim(favorite_lines) = '' THEN '174' ELSE favorite_lines END,
           updated_at = datetime('now')
       WHERE id = 1`
    ).run();
  }

  db.prepare(
    `INSERT OR IGNORE INTO bravia_schedule (id, enabled, power_on_time, power_off_time, weekdays_only, mac_address, last_run_summary)
     VALUES (1, 1, '07:15', '08:00', 1, ?, 'Programación L-V lista (07:15 encendido / 08:00 apagado).')`
  ).run(process.env.SONY_BRAVIA_MAC?.trim() || '');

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
      'Centro de administración web. La Sony Bravia funciona de forma autónoma aunque el Mac esté apagado.',
      'on',
      null,
      'Admin Web',
      nowIso
    );
    insertDevice.run(
      'sony-bravia-kd32w800',
      'Sony Bravia KD-32W800',
      'bravia_tv',
      'Salón',
      'PENDIENTE DE CONFIGURACIÓN',
      'Requiere SONY_BRAVIA_IP y SONY_BRAVIA_PSK en servidor (y WoL/Inicio remoto para encendido a las 07:15).',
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
      'Skill oficial ASK y rutinas vía Home Assistant / webhook sin alterar firmware Alexa.',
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
      'Procesamiento local bajo consentimiento sin almacenar grabaciones.',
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
        'Automatizar KAPAH OS en Sony Bravia KD-32W800',
        'Operar la TV de forma independiente al MacBook con voz continua, bus 174 (parada 5255) y planificador de estudio.',
        'Tecnología',
        45,
        nextMonth,
        'active'
      );

    const goalId = Number(info.lastInsertRowid);
    const todayStr = today.toISOString().slice(0, 10);
    const insertTask = db.prepare(
      'INSERT INTO tasks (title, notes, priority, status, due_date, goal_id, source) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    insertTask.run(
      'Activar Inicio remoto y Control IP en Sony Bravia KD-32W800',
      'Ajustes > Red > Red doméstica > Control IP e Inicio remoto para encendido programado 07:15 L-V.',
      'high',
      'pending',
      todayStr,
      goalId,
      'manual'
    );
    insertTask.run(
      'Configurar credenciales EMT_CLIENT_ID y EMT_PASS_KEY en servidor cloud',
      'Permite tiempos reales oficiales del bus 174 en parada 5255.',
      'high',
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
      'Bloque de estudio matinal (Demostración)',
      `${todayStr}T07:20:00`,
      `${todayStr}T07:55:00`,
      'Salón · KAPAH Bravia',
      'Estudio',
      'demo',
      `demo-${todayStr}-1`,
      1
    );
  }

  const remCount = db.prepare('SELECT COUNT(*) as c FROM reminders').get() as { c: number };
  if (remCount.c === 0) {
    db.prepare(
      'INSERT INTO reminders (title, trigger_time, trigger_type, is_done, source) VALUES (?, ?, ?, ?, ?)'
    ).run(
      'Revisar llegada del bus 174 en parada 5255 antes de salir',
      null,
      'time',
      0,
      'manual'
    );
  }

  const actCount = db.prepare('SELECT COUNT(*) as c FROM activity_logs').get() as { c: number };
  if (actCount.c === 0) {
    logActivity(
      'KAPAH CORE',
      'Sistema cloud-first inicializado',
      'Base SQLite operativa; parada 5255 (L174) y horario Bravia L-V 07:15/08:00 listos.'
    );
  }
}

export function logActivity(
  module: string,
  action: string,
  detail = '',
  level: 'info' | 'warn' | 'error' = 'info'
): ActivityLog {
  const res = db
    .prepare('INSERT INTO activity_logs (module, action, detail, level) VALUES (?, ?, ?, ?)')
    .run(module, action, detail, level);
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
  const aiProvider: FreeAiProviderId =
    rawProvider === 'gemini' ||
    rawProvider === 'openrouter' ||
    rawProvider === 'mistral' ||
    rawProvider === 'groq'
      ? rawProvider
      : 'groq';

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
    aiModel: map.get('aiModel') || 'openai/gpt-oss-20b',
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

export function listTimers(): TimerItem[] {
  return db
    .prepare("SELECT * FROM timers WHERE status != 'cancelled' ORDER BY target_epoch_ms ASC, id DESC LIMIT 20")
    .all() as unknown as TimerItem[];
}

export function listStudyExams(): StudyExam[] {
  const rows = db.prepare('SELECT * FROM study_exams ORDER BY exam_date ASC, id DESC').all() as Array<{
    id: number;
    subject: string;
    exam_date: string;
    difficulty: StudyDifficulty;
    topics_json: string;
    total_recommended_hours: number;
    explanation: string;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    subject: r.subject,
    exam_date: r.exam_date,
    difficulty: r.difficulty,
    topics: JSON.parse(r.topics_json || '[]') as StudyTopic[],
    total_recommended_hours: r.total_recommended_hours,
    explanation: r.explanation,
    created_at: r.created_at,
  }));
}

export function listStudySessions(): StudySession[] {
  return db
    .prepare(
      `SELECT s.*, e.subject
       FROM study_sessions s
       JOIN study_exams e ON e.id = s.exam_id
       ORDER BY s.session_date ASC, s.is_review ASC, s.id ASC`
    )
    .all() as unknown as StudySession[];
}

export function listUnavailableDays(): StudyUnavailableDay[] {
  return db
    .prepare('SELECT * FROM study_unavailable_days ORDER BY day_date ASC')
    .all() as unknown as StudyUnavailableDay[];
}

export function getBraviaSchedule(): BraviaScheduleConfig {
  return db.prepare('SELECT * FROM bravia_schedule WHERE id = 1').get() as unknown as BraviaScheduleConfig;
}

export function updateBraviaSchedule(
  patch: Partial<{
    enabled: boolean;
    power_on_time: string;
    power_off_time: string;
    weekdays_only: boolean;
    mac_address: string;
    last_run_summary: string;
  }>
): BraviaScheduleConfig {
  const current = getBraviaSchedule();
  db.prepare(
    `UPDATE bravia_schedule
     SET enabled = ?, power_on_time = ?, power_off_time = ?, weekdays_only = ?, mac_address = ?, last_run_summary = ?, updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : current.enabled,
    patch.power_on_time ?? current.power_on_time,
    patch.power_off_time ?? current.power_off_time,
    patch.weekdays_only !== undefined ? (patch.weekdays_only ? 1 : 0) : current.weekdays_only,
    patch.mac_address !== undefined ? patch.mac_address.trim() : current.mac_address,
    patch.last_run_summary ?? current.last_run_summary
  );
  return getBraviaSchedule();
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

export function listActivities(limit = 30, levelFilter?: string): ActivityLog[] {
  if (levelFilter && ['info', 'warn', 'error'].includes(levelFilter)) {
    return db
      .prepare('SELECT * FROM activity_logs WHERE level = ? ORDER BY id DESC LIMIT ?')
      .all(levelFilter, limit) as unknown as ActivityLog[];
  }
  return db
    .prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as ActivityLog[];
}

export function listChatMessages(limit = 40): ChatMessage[] {
  return db
    .prepare('SELECT * FROM (SELECT * FROM chat_messages ORDER BY id DESC LIMIT ?) ORDER BY id ASC')
    .all(limit) as unknown as ChatMessage[];
}

export interface ChatSummaryState {
  summary_text: string;
  last_message_id: number;
  summarized_count: number;
  updated_at: string;
}

export function getChatSummaryState(): ChatSummaryState {
  const row = db
    .prepare('SELECT summary_text, last_message_id, summarized_count, updated_at FROM chat_summaries WHERE id = 1')
    .get() as unknown as ChatSummaryState | undefined;
  return (
    row ?? {
      summary_text: '',
      last_message_id: 0,
      summarized_count: 0,
      updated_at: new Date().toISOString(),
    }
  );
}

export function upsertChatSummaryState(
  summaryText: string,
  lastMessageId: number,
  summarizedCount: number
): void {
  db.prepare(
    `INSERT INTO chat_summaries (id, summary_text, last_message_id, summarized_count, updated_at)
     VALUES (1, ?, ?, ?, datetime('now'))
     ON CONFLICT(id) DO UPDATE SET
       summary_text = excluded.summary_text,
       last_message_id = excluded.last_message_id,
       summarized_count = excluded.summarized_count,
       updated_at = datetime('now')`
  ).run(summaryText, lastMessageId, summarizedCount);
}

export function clearChatHistoryAndSummary(): void {
  db.prepare('DELETE FROM chat_messages').run();
  db.prepare(
    "UPDATE chat_summaries SET summary_text = '', last_message_id = 0, summarized_count = 0, updated_at = datetime('now') WHERE id = 1"
  ).run();
}

export interface AiProviderStateRow {
  provider: string;
  cooldown_until_ms: number;
  requests_today: number;
  last_reset_date: string;
  last_error: string;
  updated_at: string;
}

export function getAiProviderStates(): Map<string, AiProviderStateRow> {
  const todayUtc = new Date().toISOString().slice(0, 10);
  const rows = db.prepare('SELECT * FROM ai_provider_state').all() as unknown as AiProviderStateRow[];
  const map = new Map<string, AiProviderStateRow>();
  for (const r of rows) {
    const normalized =
      r.last_reset_date !== todayUtc ? { ...r, requests_today: 0, last_reset_date: todayUtc } : r;
    map.set(r.provider, normalized);
  }
  return map;
}

export function recordAiProviderResult(
  provider: FreeAiProviderId,
  result: { ok: boolean; cooldownMs?: number; error?: string }
): void {
  const todayUtc = new Date().toISOString().slice(0, 10);
  const existing = db
    .prepare('SELECT * FROM ai_provider_state WHERE provider = ?')
    .get(provider) as unknown as AiProviderStateRow | undefined;

  const baseReqCount =
    existing && existing.last_reset_date === todayUtc ? existing.requests_today : 0;
  const nextReqCount = baseReqCount + 1;
  const nextCooldown = result.ok
    ? 0
    : Math.max(Date.now() + (result.cooldownMs ?? 60_000), existing?.cooldown_until_ms ?? 0);
  const nextError = result.ok ? '' : (result.error ?? '').slice(0, 240);

  db.prepare(
    `INSERT INTO ai_provider_state (provider, cooldown_until_ms, requests_today, last_reset_date, last_error, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(provider) DO UPDATE SET
       cooldown_until_ms = excluded.cooldown_until_ms,
       requests_today = excluded.requests_today,
       last_reset_date = excluded.last_reset_date,
       last_error = excluded.last_error,
       updated_at = datetime('now')`
  ).run(provider, nextCooldown, nextReqCount, todayUtc, nextError);
}

export function getTransitConfig(): TransitConfig {
  return db.prepare('SELECT * FROM transit_config WHERE id = 1').get() as unknown as TransitConfig;
}

export function updateTransitConfig(
  patch: Partial<Omit<TransitConfig, 'id' | 'updated_at'>>
): TransitConfig {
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
