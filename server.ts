import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import {
  db,
  getSystemFlags,
  listActivities,
  listCalendarEvents,
  listGoals,
  listReminders,
  listRoutines,
  listTasks,
  logActivity,
  setSystemFlag,
  updateTransitConfig,
} from './server/db.ts';
import {
  analyzeTransientFrame,
  getAiCapabilitiesStatus,
  runKapahBrainChat,
  synthesizeKapahSpeech,
  transcribeKapahAudio,
} from './server/gemini.ts';
import {
  buildSnapshot,
  controlSonyBravia,
  executeRoutine,
  handleAlexaSkillRequest,
  parseAndImportIcs,
  queryHomeAssistantStates,
} from './server/integrations.ts';
import { getTransitLiveStatus } from './server/transit.ts';
import { getLiveWeather } from './server/weather.ts';
import { broadcastEvent, initWebSocketServer } from './server/ws.ts';
import type { RoutineAction } from './src/types/kapah.ts';

async function startServer(): Promise<void> {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '15mb' }));

  // Full state snapshot
  app.get('/api/snapshot', (_req, res) => {
    res.json(buildSnapshot());
  });

  // Live weather (Open-Meteo real API, no API key required)
  app.get('/api/weather', async (_req, res) => {
    const weather = await getLiveWeather();
    res.json(weather);
  });

  // AI provider & free-tier status (never leaks API keys)
  app.get('/api/ai/status', (_req, res) => {
    res.json(getAiCapabilitiesStatus());
  });

  // Compact shared sync feed for KAPAH INFO CRT & KAPAH TV native clients
  app.get('/api/crt/sync', async (_req, res) => {
    const [weather, transit] = await Promise.all([getLiveWeather(), getTransitLiveStatus()]);
    const flags = getSystemFlags();
    res.json({
      serverTimeIso: new Date().toISOString(),
      operatorName: flags.operatorName,
      focusMode: flags.focusMode,
      weather,
      tasks: listTasks(),
      goals: listGoals(),
      calendarEvents: listCalendarEvents(),
      reminders: listReminders(),
      activities: listActivities(12),
      transit,
    });
  });

  // Goals CRUD
  app.post('/api/goals', (req, res) => {
    const { title, description = '', category = 'Personal', progress = 0, target_date = null } =
      req.body ?? {};
    if (!title || typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'El título del objetivo es obligatorio.' });
      return;
    }
    const cleanProgress = Math.max(0, Math.min(100, Number(progress) || 0));
    const status = cleanProgress >= 100 ? 'completed' : 'active';
    const info = db
      .prepare(
        'INSERT INTO goals (title, description, category, progress, target_date, status) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(title.trim(), String(description), String(category), cleanProgress, target_date, status);
    logActivity('KAPAH LIFE', 'Objetivo creado', title.trim());
    broadcastEvent('state:changed', { entity: 'goals' });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.patch('/api/goals/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const { progress, status, title, description } = req.body ?? {};
    const existing = db.prepare('SELECT * FROM goals WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Objetivo no encontrado.' });
      return;
    }
    const nextProgress =
      progress !== undefined ? Math.max(0, Math.min(100, Number(progress))) : Number(existing.progress);
    const nextStatus =
      status !== undefined
        ? String(status)
        : nextProgress >= 100
          ? 'completed'
          : String(existing.status);
    db.prepare(
      "UPDATE goals SET title = ?, description = ?, progress = ?, status = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(
      title !== undefined ? String(title).trim() : String(existing.title),
      description !== undefined ? String(description) : String(existing.description),
      nextProgress,
      nextStatus,
      id
    );
    logActivity('KAPAH LIFE', 'Objetivo actualizado', `${String(existing.title)} (${nextProgress}%)`);
    broadcastEvent('state:changed', { entity: 'goals' });
    res.json({ ok: true });
  });

  app.delete('/api/goals/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM goals WHERE id = ?').run(id);
    logActivity('KAPAH LIFE', 'Objetivo eliminado', `ID #${id}`);
    broadcastEvent('state:changed', { entity: 'goals' });
    res.json({ ok: true });
  });

  // Tasks CRUD
  app.post('/api/tasks', (req, res) => {
    const {
      title,
      notes = '',
      priority = 'medium',
      due_date = null,
      goal_id = null,
    } = req.body ?? {};
    if (!title || typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'El título de la tarea es obligatorio.' });
      return;
    }
    const cleanPriority = ['low', 'medium', 'high'].includes(String(priority))
      ? String(priority)
      : 'medium';
    const info = db
      .prepare(
        'INSERT INTO tasks (title, notes, priority, status, due_date, goal_id, source) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        title.trim(),
        String(notes),
        cleanPriority,
        'pending',
        due_date || null,
        goal_id ? Number(goal_id) : null,
        'manual'
      );
    logActivity('KAPAH LIFE', 'Tarea añadida', title.trim());
    broadcastEvent('state:changed', { entity: 'tasks' });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.patch('/api/tasks/:id', (req, res) => {
    const id = Number(req.params.id);
    const { status, priority, title, notes } = req.body ?? {};
    const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Tarea no encontrada.' });
      return;
    }
    const nextStatus = status !== undefined ? String(status) : String(existing.status);
    db.prepare(
      "UPDATE tasks SET title = ?, notes = ?, priority = ?, status = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(
      title !== undefined ? String(title).trim() : String(existing.title),
      notes !== undefined ? String(notes) : String(existing.notes),
      priority !== undefined ? String(priority) : String(existing.priority),
      nextStatus,
      id
    );
    logActivity('KAPAH LIFE', `Tarea ${nextStatus}`, String(existing.title));
    broadcastEvent('state:changed', { entity: 'tasks' });
    res.json({ ok: true });
  });

  app.delete('/api/tasks/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    logActivity('KAPAH LIFE', 'Tarea eliminada', `ID #${id}`);
    broadcastEvent('state:changed', { entity: 'tasks' });
    res.json({ ok: true });
  });

  // Calendar CRUD
  app.post('/api/calendar', (req, res) => {
    const { title, start_time, end_time, location = '', category = 'Agenda' } = req.body ?? {};
    if (!title || !start_time) {
      res.status(400).json({ error: 'Título y hora de inicio son obligatorios.' });
      return;
    }
    const info = db
      .prepare(
        'INSERT INTO calendar_events (title, start_time, end_time, location, category, source, is_demo) VALUES (?, ?, ?, ?, ?, ?, 0)'
      )
      .run(
        String(title).trim(),
        String(start_time),
        String(end_time || start_time),
        String(location),
        String(category),
        'manual'
      );
    logActivity('CALENDARIO', 'Evento creado', String(title).trim());
    broadcastEvent('state:changed', { entity: 'calendar' });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.delete('/api/calendar/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM calendar_events WHERE id = ?').run(id);
    logActivity('CALENDARIO', 'Evento eliminado', `ID #${id}`);
    broadcastEvent('state:changed', { entity: 'calendar' });
    res.json({ ok: true });
  });

  // Reminders CRUD
  app.post('/api/reminders', (req, res) => {
    const { title, trigger_type = 'time', trigger_time = null } = req.body ?? {};
    if (!title || !String(title).trim()) {
      res.status(400).json({ error: 'El texto del recordatorio es obligatorio.' });
      return;
    }
    const info = db
      .prepare(
        'INSERT INTO reminders (title, trigger_time, trigger_type, is_done, source) VALUES (?, ?, ?, 0, ?)'
      )
      .run(
        String(title).trim(),
        trigger_time || null,
        trigger_type === 'presence' ? 'presence' : 'time',
        'manual'
      );
    logActivity('RECORDATORIOS', 'Recordatorio creado', String(title).trim());
    broadcastEvent('state:changed', { entity: 'reminders' });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.patch('/api/reminders/:id', (req, res) => {
    const id = Number(req.params.id);
    const { is_done } = req.body ?? {};
    db.prepare('UPDATE reminders SET is_done = ? WHERE id = ?').run(is_done ? 1 : 0, id);
    broadcastEvent('state:changed', { entity: 'reminders' });
    res.json({ ok: true });
  });

  app.delete('/api/reminders/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM reminders WHERE id = ?').run(id);
    broadcastEvent('state:changed', { entity: 'reminders' });
    res.json({ ok: true });
  });

  // Authorized Memories CRUD
  app.post('/api/memories', (req, res) => {
    const { content, category = 'Autorizado' } = req.body ?? {};
    if (!content || !String(content).trim()) {
      res.status(400).json({ error: 'Contenido requerido.' });
      return;
    }
    const info = db
      .prepare('INSERT INTO memories (content, category, authorized_by_user) VALUES (?, ?, 1)')
      .run(String(content).trim(), String(category));
    logActivity('MEMORIA', 'Dato autorizado guardado', String(content).trim());
    broadcastEvent('state:changed', { entity: 'memories' });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.delete('/api/memories/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM memories WHERE id = ?').run(id);
    logActivity('MEMORIA', 'Memoria revocada por usuario', `ID #${id}`);
    broadcastEvent('state:changed', { entity: 'memories' });
    res.json({ ok: true });
  });

  // Routines CRUD & Execution
  app.post('/api/routines', (req, res) => {
    const { name, description = '', trigger_type = 'manual', trigger_label = 'Manual', actions = [] } =
      req.body ?? {};
    if (!name || !String(name).trim()) {
      res.status(400).json({ error: 'Nombre de rutina obligatorio.' });
      return;
    }
    const info = db
      .prepare(
        'INSERT INTO routines (name, description, trigger_type, trigger_label, actions_json, is_enabled) VALUES (?, ?, ?, ?, ?, 1)'
      )
      .run(
        String(name).trim(),
        String(description),
        String(trigger_type),
        String(trigger_label),
        JSON.stringify(actions as RoutineAction[])
      );
    logActivity('RUTINAS', 'Rutina creada', String(name).trim());
    broadcastEvent('state:changed', { entity: 'routines' });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.patch('/api/routines/:id', (req, res) => {
    const id = Number(req.params.id);
    const { is_enabled } = req.body ?? {};
    db.prepare('UPDATE routines SET is_enabled = ? WHERE id = ?').run(is_enabled ? 1 : 0, id);
    broadcastEvent('state:changed', { entity: 'routines' });
    res.json({ ok: true });
  });

  app.post('/api/routines/:id/trigger', async (req, res) => {
    const id = Number(req.params.id);
    const routine = listRoutines().find((r) => r.id === id);
    if (!routine) {
      res.status(404).json({ error: 'Rutina no encontrada.' });
      return;
    }
    const outcome = await executeRoutine(routine);
    broadcastEvent('routine:executed', outcome);
    broadcastEvent('state:changed', { entity: 'routines' });
    res.json(outcome);
  });

  // System flags (mute, focusMode, presence, voice-first, AI preferences, weather city)
  app.post('/api/system/flags', (req, res) => {
    const {
      notificationsMuted,
      focusMode,
      presenceDetected,
      wakeWord,
      voiceFirstEnabled,
      voicePrivacyPaused,
      aiProvider,
      aiModel,
      briefTvReplies,
      rememberPreferences,
      weatherCity,
      weatherLat,
      weatherLon,
    } = req.body ?? {};
    if (typeof notificationsMuted === 'boolean') {
      setSystemFlag('notificationsMuted', String(notificationsMuted));
    }
    if (typeof focusMode === 'string' && focusMode.trim()) {
      setSystemFlag('focusMode', focusMode.trim());
    }
    if (typeof presenceDetected === 'boolean') {
      setSystemFlag('presenceDetected', String(presenceDetected));
      setSystemFlag('lastPresenceCheck', new Date().toISOString());
    }
    if (typeof wakeWord === 'string' && wakeWord.trim()) {
      setSystemFlag('wakeWord', wakeWord.trim());
    }
    if (typeof voiceFirstEnabled === 'boolean') {
      setSystemFlag('voiceFirstEnabled', String(voiceFirstEnabled));
    }
    if (typeof voicePrivacyPaused === 'boolean') {
      setSystemFlag('voicePrivacyPaused', String(voicePrivacyPaused));
    }
    if (aiProvider === 'gemini' || aiProvider === 'groq' || aiProvider === 'openrouter') {
      setSystemFlag('aiProvider', aiProvider);
    }
    if (typeof aiModel === 'string' && aiModel.trim()) {
      setSystemFlag('aiModel', aiModel.trim());
    }
    if (typeof briefTvReplies === 'boolean') {
      setSystemFlag('briefTvReplies', String(briefTvReplies));
    }
    if (typeof rememberPreferences === 'boolean') {
      setSystemFlag('rememberPreferences', String(rememberPreferences));
    }
    if (typeof weatherCity === 'string' && weatherCity.trim()) {
      setSystemFlag('weatherCity', weatherCity.trim());
    }
    if (typeof weatherLat === 'number' && Number.isFinite(weatherLat)) {
      setSystemFlag('weatherLat', String(weatherLat));
    }
    if (typeof weatherLon === 'number' && Number.isFinite(weatherLon)) {
      setSystemFlag('weatherLon', String(weatherLon));
    }
    broadcastEvent('state:changed', { entity: 'system' });
    res.json({ ok: true, systemFlags: getSystemFlags() });
  });

  // KAPAH TRANSIT endpoints
  app.get('/api/transit/status', async (_req, res) => {
    const status = await getTransitLiveStatus();
    res.json(status);
  });

  app.post('/api/transit/config', (req, res) => {
    const {
      city,
      provider,
      stop_id,
      stop_name,
      favorite_lines,
      destination,
      morning_departure_time,
      gtfs_url,
    } = req.body ?? {};
    const updated = updateTransitConfig({
      city: typeof city === 'string' ? city.trim() : undefined,
      provider:
        provider === 'emt_madrid' || provider === 'gtfs_feed' || provider === 'manual_schedule'
          ? provider
          : undefined,
      stop_id: typeof stop_id === 'string' ? stop_id.trim() : undefined,
      stop_name: typeof stop_name === 'string' ? stop_name.trim() : undefined,
      favorite_lines: typeof favorite_lines === 'string' ? favorite_lines.trim() : undefined,
      destination: typeof destination === 'string' ? destination.trim() : undefined,
      morning_departure_time:
        typeof morning_departure_time === 'string' ? morning_departure_time.trim() : undefined,
      gtfs_url: typeof gtfs_url === 'string' ? gtfs_url.trim() : undefined,
    });
    logActivity('KAPAH TRANSIT', 'Configuración de parada actualizada', `${updated.city} · Parada ${updated.stop_id || 'sin definir'}`);
    broadcastEvent('state:changed', { entity: 'transit' });
    res.json(updated);
  });

  app.post('/api/transit/schedules', (req, res) => {
    const { stop_id = '', line, destination = '', scheduled_time, days_of_week = 'L-V' } =
      req.body ?? {};
    if (!line || !scheduled_time) {
      res.status(400).json({ error: 'Línea y hora programada (HH:MM) son obligatorias.' });
      return;
    }
    const info = db
      .prepare(
        'INSERT INTO transit_schedules (stop_id, line, destination, scheduled_time, days_of_week) VALUES (?, ?, ?, ?, ?)'
      )
      .run(
        String(stop_id).trim(),
        String(line).trim(),
        String(destination).trim(),
        String(scheduled_time).trim(),
        String(days_of_week).trim()
      );
    logActivity('KAPAH TRANSIT', 'Horario programado añadido', `Línea ${line} · ${scheduled_time}`);
    broadcastEvent('state:changed', { entity: 'transit' });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.delete('/api/transit/schedules/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM transit_schedules WHERE id = ?').run(id);
    broadcastEvent('state:changed', { entity: 'transit' });
    res.json({ ok: true });
  });

  // KAPAH Brain (Gemini Multimodal + Tool Calling + Multi-provider)
  app.post('/api/brain/chat', async (req, res) => {
    try {
      const { message, imageBase64, imageMimeType, briefMode, platform } = req.body ?? {};
      if (!message || typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ error: 'El mensaje es obligatorio.' });
        return;
      }
      const safePlatform =
        platform === 'tv' || platform === 'web' || platform === 'macos' || platform === 'ios'
          ? platform
          : undefined;
      const result = await runKapahBrainChat({
        message: message.trim(),
        imageBase64: typeof imageBase64 === 'string' ? imageBase64 : undefined,
        imageMimeType: typeof imageMimeType === 'string' ? imageMimeType : undefined,
        briefMode: typeof briefMode === 'boolean' ? briefMode : undefined,
        platform: safePlatform,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error en KAPAH Brain.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/brain/tts', async (req, res) => {
    try {
      const { text } = req.body ?? {};
      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Texto requerido para TTS.' });
        return;
      }
      const result = await synthesizeKapahSpeech(text.trim());
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error generando voz.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/brain/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType } = req.body ?? {};
      if (!audioBase64 || !mimeType) {
        res.status(400).json({ error: 'Audio requerido.' });
        return;
      }
      const transcript = await transcribeKapahAudio(String(audioBase64), String(mimeType));
      res.json({ transcript });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error transcribiendo audio.';
      res.status(500).json({ error: msg });
    }
  });

  // KAPAH Vision & Screen transient analysis (zero disk persistence)
  app.post('/api/vision/analyze', async (req, res) => {
    try {
      const { mode, imageBase64, imageMimeType, question } = req.body ?? {};
      if (!imageBase64 || !imageMimeType) {
        res.status(400).json({ error: 'Fotograma requerido.' });
        return;
      }
      const validModes = ['mac_screen', 'xbox_hdmi', 'chess_board', 'tv_hdmi', 'usb_webcam'] as const;
      const safeMode = validModes.includes(mode) ? mode : 'mac_screen';
      const result = await analyzeTransientFrame({
        mode: safeMode,
        imageBase64: String(imageBase64),
        imageMimeType: String(imageMimeType),
        question: typeof question === 'string' ? question : undefined,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error analizando imagen.';
      res.status(500).json({ error: msg });
    }
  });

  // Sony Bravia KD-32W800 control
  app.post('/api/devices/bravia/command', async (req, res) => {
    const { action, volume, inputUri } = req.body ?? {};
    if (!['power_on', 'power_off', 'set_volume', 'set_input'].includes(String(action))) {
      res.status(400).json({ error: 'Acción inválida para Bravia.' });
      return;
    }
    const result = await controlSonyBravia({
      action,
      volume: typeof volume === 'number' ? volume : undefined,
      inputUri: typeof inputUri === 'string' ? inputUri : undefined,
    });
    broadcastEvent('state:changed', { entity: 'devices' });
    res.json(result);
  });

  // Home Assistant query
  app.get('/api/integrations/home-assistant/states', async (_req, res) => {
    const result = await queryHomeAssistantStates();
    res.json(result);
  });

  // Apple Calendar .ics import with deduplication
  app.post('/api/integrations/apple/import-ics', (req, res) => {
    const { icsContent } = req.body ?? {};
    if (!icsContent || typeof icsContent !== 'string') {
      res.status(400).json({ error: 'Contenido .ics requerido.' });
      return;
    }
    const result = parseAndImportIcs(icsContent);
    broadcastEvent('state:changed', { entity: 'calendar' });
    res.json(result);
  });

  // Apple Shortcuts / iOS Focus Mode Webhook (deduplicated)
  app.post('/api/webhooks/apple-shortcut', async (req, res) => {
    const configuredSecret = process.env.APPLE_SHORTCUT_SECRET?.trim();
    if (configuredSecret) {
      const authHeader = req.header('x-kapah-secret') || req.header('authorization')?.replace(/^Bearer\s+/i, '');
      if (authHeader !== configuredSecret) {
        res.status(401).json({ error: 'Secreto de Apple Shortcut no válido.' });
        return;
      }
    }

    const { type, title, start_time, end_time, external_id, focus_mode } = req.body ?? {};
    if (type === 'focus_mode' && focus_mode) {
      setSystemFlag('focusMode', String(focus_mode));
      logActivity('APPLE iOS', 'Modo de concentración sincronizado', String(focus_mode));
      if (String(focus_mode).toLowerCase().includes('descanso')) {
        const restRoutine = listRoutines().find((r) => r.trigger_type === 'focus_rest');
        if (restRoutine && restRoutine.is_enabled) {
          await executeRoutine(restRoutine);
        }
      }
      broadcastEvent('state:changed', { entity: 'system' });
      res.json({ ok: true, focus_mode });
      return;
    }

    if (type === 'reminder' && title) {
      const extId = external_id ? String(external_id) : `apple-rem-${String(title).trim()}`;
      const info = db
        .prepare(
          'INSERT INTO reminders (title, trigger_type, is_done, source, external_id) VALUES (?, ?, 0, ?, ?) ON CONFLICT(external_id) DO NOTHING'
        )
        .run(String(title).trim(), 'time', 'apple_reminders', extId);
      broadcastEvent('state:changed', { entity: 'reminders' });
      res.json({ ok: true, deduplicated: info.changes === 0 });
      return;
    }

    if (type === 'calendar_event' && title && start_time) {
      const extId = external_id ? String(external_id) : `apple-cal-${String(title).trim()}-${String(start_time)}`;
      const info = db
        .prepare(
          'INSERT INTO calendar_events (title, start_time, end_time, category, source, external_id, is_demo) VALUES (?, ?, ?, ?, ?, ?, 0) ON CONFLICT(external_id) DO NOTHING'
        )
        .run(
          String(title).trim(),
          String(start_time),
          String(end_time || start_time),
          'Apple Calendar',
          'apple_calendar',
          extId
        );
      broadcastEvent('state:changed', { entity: 'calendar' });
      res.json({ ok: true, deduplicated: info.changes === 0 });
      return;
    }

    res.status(400).json({ error: 'Payload de Apple Shortcut no reconocido.' });
  });

  // Alexa Official Custom Skill & Routine Webhook (Echo Dot 4 remains 100% official Alexa)
  app.post('/api/integrations/alexa/skill', async (req, res) => {
    const secret = process.env.ALEXA_WEBHOOK_SECRET?.trim();
    if (secret) {
      const provided =
        req.header('x-kapah-secret') || req.header('authorization')?.replace(/^Bearer\s+/i, '');
      if (provided !== secret) {
        res.status(401).json({ error: 'Secreto de Alexa no válido.' });
        return;
      }
    }
    const askResponse = await handleAlexaSkillRequest(req.body ?? {});
    broadcastEvent('state:changed', { entity: 'alexa' });
    res.json(askResponse);
  });

  app.post('/api/integrations/alexa/webhook', async (req, res) => {
    const secret = process.env.ALEXA_WEBHOOK_SECRET?.trim();
    if (secret) {
      const provided =
        req.header('x-kapah-secret') || req.header('authorization')?.replace(/^Bearer\s+/i, '');
      if (provided !== secret) {
        res.status(401).json({ error: 'Secreto de Alexa no válido.' });
        return;
      }
    }
    const { command } = req.body ?? {};
    const cmdText = String(command || '').toLowerCase();
    if (cmdText.includes('descanso')) {
      const rest = listRoutines().find((r) => r.trigger_type === 'focus_rest');
      if (rest) {
        const outcome = await executeRoutine(rest);
        broadcastEvent('routine:executed', outcome);
        res.json({ ok: true, outcome });
        return;
      }
    }
    logActivity('ALEXA', 'Comando recibido desde rutina Alexa', String(command || 'activación'));
    broadcastEvent('state:changed', { entity: 'alexa' });
    res.json({ ok: true, message: 'Acción procesada en KAPAH OS.' });
  });

  // Reset chat history
  app.delete('/api/brain/history', (_req, res) => {
    db.prepare('DELETE FROM chat_messages').run();
    broadcastEvent('state:changed', { entity: 'chat' });
    res.json({ ok: true });
  });

  const server = http.createServer(app);
  initWebSocketServer(server);

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distDir)) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`KAPAH OS Core Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KAPAH OS server:', err);
  process.exit(1);
});
