import { getTransitConfig, listTransitSchedules, logActivity } from './db.ts';
import type { TransitDeparture, TransitLiveStatus } from '../src/types/kapah.ts';

let cachedEmtToken: { token: string; expiresAt: number } | null = null;

function isConfigured(val: string | undefined): boolean {
  return Boolean(val && val.trim().length > 0);
}

async function loginEmtMadrid(): Promise<string> {
  const clientId = process.env.EMT_CLIENT_ID?.trim();
  const passKey = process.env.EMT_PASS_KEY?.trim();
  if (!clientId || !passKey) {
    throw new Error('Faltan EMT_CLIENT_ID y EMT_PASS_KEY en el servidor.');
  }

  if (cachedEmtToken && Date.now() < cachedEmtToken.expiresAt) {
    return cachedEmtToken.token;
  }

  const resp = await fetch('https://openapi.emtmadrid.es/v2/mobilitylabs/user/login/', {
    method: 'GET',
    headers: {
      'X-ClientId': clientId,
      passKey,
    },
    signal: AbortSignal.timeout(6000),
  });

  if (!resp.ok) {
    throw new Error(`EMT Madrid login respondió HTTP ${resp.status}`);
  }

  const json = (await resp.json()) as {
    code?: string;
    description?: string;
    data?: Array<{ accessToken?: string; tokenSecExpiration?: number }>;
  };

  const token = json.data?.[0]?.accessToken;
  const ttlSec = json.data?.[0]?.tokenSecExpiration ?? 3600;
  if (!token) {
    throw new Error(json.description || 'EMT Madrid no devolvió accessToken.');
  }

  cachedEmtToken = {
    token,
    expiresAt: Date.now() + Math.max(60, ttlSec - 120) * 1000,
  };
  return token;
}

function computeScheduledDepartures(): TransitDeparture[] {
  const config = getTransitConfig();
  const schedules = listTransitSchedules();
  const favLines = config.favorite_lines
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const filtered = schedules.filter((s) => {
    if (config.stop_id && s.stop_id && s.stop_id !== config.stop_id) return false;
    if (favLines.length > 0 && !favLines.includes(s.line.toLowerCase())) return false;
    return true;
  });

  return filtered
    .map((item) => {
      const [hh, mm] = item.scheduled_time.split(':').map(Number);
      const targetMinutes = (hh || 0) * 60 + (mm || 0);
      let diff = targetMinutes - nowMinutes;
      if (diff < -10) diff += 24 * 60;
      return {
        line: item.line,
        destination: item.destination,
        estimateMinutes: diff >= 0 ? diff : null,
        scheduledTime: item.scheduled_time,
        distanceMeters: null,
        isRealtime: false,
        sourceLabel: 'Horario programado (sin tiempo real)',
      };
    })
    .sort((a, b) => (a.estimateMinutes ?? 9999) - (b.estimateMinutes ?? 9999));
}

export async function getTransitLiveStatus(): Promise<TransitLiveStatus> {
  const config = getTransitConfig();
  const schedules = listTransitSchedules();
  const nowIso = new Date().toISOString();

  const hasEmtCreds =
    isConfigured(process.env.EMT_CLIENT_ID) && isConfigured(process.env.EMT_PASS_KEY);

  // Case 1: Official EMT Madrid live API configured + stop_id present
  if (config.provider === 'emt_madrid' && config.stop_id.trim() && hasEmtCreds) {
    try {
      const token = await loginEmtMadrid();
      const stopId = encodeURIComponent(config.stop_id.trim());
      const resp = await fetch(
        `https://openapi.emtmadrid.es/v2/transport/busemtmad/stops/${stopId}/arrives/`,
        {
          method: 'POST',
          headers: {
            accessToken: token,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            cultureInfo: 'ES',
            Text_StopRequired_YN: 'Y',
            Text_EstimationsRequired_YN: 'Y',
            Text_IncidencesRequired_YN: 'Y',
            DateTime_Referenced_Incidences_YYYYMMDD: nowIso.slice(0, 10).replace(/-/g, ''),
          }),
          signal: AbortSignal.timeout(7000),
        }
      );

      if (!resp.ok) {
        throw new Error(`EMT Madrid arrives HTTP ${resp.status}`);
      }

      const json = (await resp.json()) as {
        code?: string;
        description?: string;
        data?: Array<{
          Arrive?: Array<{
            line?: string;
            destination?: string;
            estimateArrive?: number;
            DistanceBus?: number;
          }>;
          Incident?: {
            ListaIncident?: Array<{
              title?: string;
              description?: string;
              cause?: string;
            }>;
          };
        }>;
      };

      const arriveList = json.data?.[0]?.Arrive ?? [];
      const favLines = config.favorite_lines
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

      const departures: TransitDeparture[] = arriveList
        .filter((a) => {
          if (favLines.length === 0) return true;
          return a.line ? favLines.includes(a.line.toLowerCase()) : true;
        })
        .map((a) => {
          const secs = typeof a.estimateArrive === 'number' ? a.estimateArrive : null;
          const mins = secs !== null ? Math.max(0, Math.round(secs / 60)) : null;
          return {
            line: a.line || '?',
            destination: a.destination || config.destination || 'Destino EMT',
            estimateMinutes: mins,
            scheduledTime: null,
            distanceMeters: typeof a.DistanceBus === 'number' ? a.DistanceBus : null,
            isRealtime: true,
            sourceLabel: 'EMT Madrid (tiempo real oficial)',
          };
        })
        .sort((a, b) => (a.estimateMinutes ?? 9999) - (b.estimateMinutes ?? 9999));

      const incidents = (json.data?.[0]?.Incident?.ListaIncident ?? [])
        .map((inc) => [inc.title, inc.description, inc.cause].filter(Boolean).join(' — '))
        .filter(Boolean);

      logActivity('KAPAH TRANSIT', 'Consulta EMT Madrid', `Parada ${config.stop_id}: ${departures.length} llegadas.`);

      return {
        config,
        schedules,
        status: 'FUNCIONANDO',
        dataMode: 'realtime_official',
        statusMessage: `Datos oficiales en tiempo real de EMT Madrid (parada ${config.stop_id}).`,
        departures,
        incidents,
        lastCheckedAt: nowIso,
      };
    } catch (err) {
      const scheduled = computeScheduledDepartures();
      return {
        config,
        schedules,
        status: 'PENDIENTE DE CONFIGURACIÓN',
        dataMode: scheduled.length > 0 ? 'scheduled_only' : 'unconfigured',
        statusMessage: `No se pudo consultar EMT Madrid en tiempo real (${err instanceof Error ? err.message : 'error'}). ${
          scheduled.length > 0
            ? 'Mostrando únicamente horarios programados guardados.'
            : 'Sin horarios programados.'
        }`,
        departures: scheduled,
        incidents: [],
        lastCheckedAt: nowIso,
      };
    }
  }

  // Case 2: Scheduled local timetable fallback (explicitly labeled as non-realtime)
  const scheduled = computeScheduledDepartures();
  if (scheduled.length > 0) {
    return {
      config,
      schedules,
      status: hasEmtCreds ? 'FUNCIONANDO' : 'PENDIENTE DE CONFIGURACIÓN',
      dataMode: 'scheduled_only',
      statusMessage:
        'Sin API oficial de tiempo real configurada: mostrando exclusivamente horarios programados (no son tiempos reales).',
      departures: scheduled,
      incidents: [],
      lastCheckedAt: nowIso,
    };
  }

  // Case 3: Unconfigured
  return {
    config,
    schedules,
    status: 'PENDIENTE DE CONFIGURACIÓN',
    dataMode: 'unconfigured',
    statusMessage: !config.stop_id.trim()
      ? 'Configura tu ciudad, parada habitual y líneas favoritas (y EMT_CLIENT_ID / EMT_PASS_KEY para tiempo real en Madrid).'
      : 'Añade EMT_CLIENT_ID y EMT_PASS_KEY en .env para tiempos reales de Madrid, o carga horarios programados de tu parada.',
    departures: [],
    incidents: [],
    lastCheckedAt: nowIso,
  };
}
