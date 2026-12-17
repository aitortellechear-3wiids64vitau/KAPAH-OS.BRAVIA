import { getSystemFlags } from './db.ts';
import type { WeatherSummary } from '../src/types/kapah.ts';

let cachedWeather: { key: string; expiresAt: number; value: WeatherSummary } | null = null;

function mapWmoWeatherCode(code: number | undefined): string {
  if (code === undefined) return 'Sin datos';
  if (code === 0) return 'Despejado';
  if (code === 1 || code === 2) return 'Poco nuboso';
  if (code === 3) return 'Nublado';
  if (code === 45 || code === 48) return 'Niebla';
  if (code >= 51 && code <= 57) return 'Llovizna';
  if (code >= 61 && code <= 67) return 'Lluvia';
  if (code >= 71 && code <= 77) return 'Nieve';
  if (code >= 80 && code <= 82) return 'Chubascos';
  if (code >= 95) return 'Tormenta';
  return `Código WMO ${code}`;
}

export async function getLiveWeather(): Promise<WeatherSummary> {
  const flags = getSystemFlags();
  const lat = Number.isFinite(flags.weatherLat) ? flags.weatherLat : 40.4168;
  const lon = Number.isFinite(flags.weatherLon) ? flags.weatherLon : -3.7038;
  const city = flags.weatherCity || 'Madrid';
  const cacheKey = `${city}:${lat}:${lon}`;

  if (cachedWeather && cachedWeather.key === cacheKey && cachedWeather.expiresAt > Date.now()) {
    return cachedWeather.value;
  }

  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(lat))}&longitude=${encodeURIComponent(String(lon))}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`;

  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} desde Open-Meteo`);
    }
    const json = (await resp.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        relative_humidity_2m?: number;
        wind_speed_10m?: number;
        weather_code?: number;
      };
    };

    const current = json.current;
    if (!current || typeof current.temperature_2m !== 'number') {
      throw new Error('Respuesta incompleta de Open-Meteo.');
    }

    const result: WeatherSummary = {
      online: true,
      city,
      temperatureC: Math.round(current.temperature_2m * 10) / 10,
      apparentTempC:
        typeof current.apparent_temperature === 'number'
          ? Math.round(current.apparent_temperature * 10) / 10
          : null,
      humidityPct:
        typeof current.relative_humidity_2m === 'number'
          ? Math.round(current.relative_humidity_2m)
          : null,
      windKmh:
        typeof current.wind_speed_10m === 'number'
          ? Math.round(current.wind_speed_10m)
          : null,
      conditionLabel: mapWmoWeatherCode(current.weather_code),
      updatedAt: new Date().toISOString(),
      source: 'Open-Meteo (Tiempo real)',
    };

    cachedWeather = {
      key: cacheKey,
      expiresAt: Date.now() + 10 * 60 * 1000,
      value: result,
    };

    return result;
  } catch (err) {
    return {
      online: false,
      city,
      temperatureC: null,
      apparentTempC: null,
      humidityPct: null,
      windKmh: null,
      conditionLabel: 'Sin conexión meteorológica',
      updatedAt: new Date().toISOString(),
      source: 'Open-Meteo (No disponible)',
      error: err instanceof Error ? err.message : 'No se pudo consultar Open-Meteo.',
    };
  }
}
