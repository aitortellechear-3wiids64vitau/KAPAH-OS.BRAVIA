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
    throw new Error('Faltan EMT_CLIENT_ID y EMT_PASS_KEY en las variables del servidor.');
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
    signal: AbortSignal.timeout(6500),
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

function computeScheduledDepartures(stopOverride?: string, lineOverride?: string): TransitDeparture[] {
  const config = getTransitConfig();
  const targetStop = stopOverride?.trim() || config.stop_id.trim();
  const schedules = listTransitSchedules();
  const favLines = (lineOverride?.trim() || config.favorite_lines || '174')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const filtered = schedules.filter((s) => {
    if (targetStop && s.stop_id && s.stop_id !== targetStop) return false;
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

export async function getTransitLiveStatus(options?: {
  stopId?: string;
  lineFilter?: string;
}): Promise<TransitLiveStatus> {
  const rawConfig = getTransitConfig();
  const targetStop = options?.stopId?.trim() || rawConfig.stop_id.trim() || '5255';
  const targetFavLines = options?.lineFilter?.trim() || rawConfig.favorite_lines.trim() || '174';
  const config = {
    ...rawConfig,
    stop_id: targetStop,
    favorite_lines: targetFavLines,
  };

  const schedules = listTransitSchedules();
  const nowIso = new Date().toISOString();

  const hasEmtCreds =
    isConfigured(process.env.EMT_CLIENT_ID) && isConfigured(process.env.EMT_PASS_KEY);

  // Case 1: Official EMT Madrid live API configured + stop_id present
  if (config.provider === 'emt_madrid' && targetStop && hasEmtCreds) {
    try {
      const token = await loginEmtMadrid();
      const encodedStop = encodeURIComponent(targetStop);
      const resp = await fetch(
        `https://openapi.emtmadrid.es/v2/transport/busemtmad/stops/${encodedStop}/arrives/`,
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
          signal: AbortSignal.timeout(7500),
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
      const favLines = targetFavLines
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

      logActivity(
        'KAPAH TRANSIT',
        'Consulta EMT Madrid',
        `Parada ${targetStop} (${targetFavLines}): ${departures.length} llegadas.`
      );

      return {
        config,
        schedules,
        status: 'FUNCIONANDO',
        dataMode: 'realtime_official',
        statusMessage:
          departures.length > 0
            ? `EMT Madrid tiempo real · Parada ${targetStop} (Línea ${targetFavLines})`
            : `EMT Madrid conectado en parada ${targetStop}, pero sin autobuses activos ahora para línea ${targetFavLines}.`,
        departures,
        incidents,
        lastCheckedAt: nowIso,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Error de red';
      logActivity(
        'KAPAH TRANSIT',
        'Error consultando EMT Madrid',
        `Parada ${targetStop}: ${errMsg}`,
        'error'
      );
      const scheduled = computeScheduledDepartures(targetStop, targetFavLines);
      return {
        config,
        schedules,
        status: 'PENDIENTE DE CONFIGURACIÓN',
        dataMode: scheduled.length > 0 ? 'scheduled_only' : 'unconfigured',
        statusMessage: `No se pudo consultar EMT Madrid en tiempo real para parada ${targetStop} (${errMsg}). ${
          scheduled.length > 0
            ? 'Mostrando únicamente horarios programados guardados.'
            : 'No se inventan tiempos estimados sin conexión oficial.'
        }`,
        departures: scheduled,
        incidents: [],
        lastCheckedAt: nowIso,
      };
    }
  }

  // Case 2: Scheduled local timetable fallback (explicitly labeled as non-realtime)
  const scheduled = computeScheduledDepartures(targetStop, targetFavLines);
  if (scheduled.length > 0) {
    return {
      config,
      schedules,
      status: hasEmtCreds ? 'FUNCIONANDO' : 'PENDIENTE DE CONFIGURACIÓN',
      dataMode: 'scheduled_only',
      statusMessage: `Parada ${targetStop} · Línea ${targetFavLines}: faltan credenciales EMT en servidor; mostrando solo horarios programados locales.`,
      departures: scheduled,
      incidents: [],
      lastCheckedAt: nowIso,
    };
  }

  // Case 3: Unconfigured EMT credentials (stop 5255 / line 174 ready, never fakes times)
  return {
    config,
    schedules,
    status: 'PENDIENTE DE CONFIGURACIÓN',
    dataMode: 'unconfigured',
    statusMessage: `Parada ${targetStop} (Línea ${targetFavLines}) configurada. Añade EMT_CLIENT_ID y EMT_PASS_KEY en las variables de entorno del servidor para consultar llegadas reales de EMT Madrid.`,
    departures: [],
    incidents: [],
    lastCheckedAt: nowIso,
  };
}
