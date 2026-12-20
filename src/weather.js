import * as THREE from 'three';

// Live weather for Riverwood from Open-Meteo (free, no key, CORS-enabled).
// The last good reading is kept in localStorage so an offline visit still
// shows recent conditions; with nothing cached the village keeps its classic
// light-snow look.

const LAT = 35.6906, LON = -78.4298;
const URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}` +
  '&current=temperature_2m,weather_code,cloud_cover,precipitation,snowfall,wind_speed_10m,wind_direction_10m,visibility,is_day' +
  '&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FNew_York';
const STORE = 'riverwood-weather-v1';
const MAX_CACHE_AGE_H = 72;

const CODES = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Rain showers', 81: 'Rain showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm', 99: 'Thunderstorm',
};

// How hard it snows in the village for each weather code. The village is always
// in winter, so real rain arrives as wet snow.
const SNOW_BY_CODE = {
  51: 0.2, 53: 0.3, 55: 0.4, 56: 0.3, 57: 0.4, 61: 0.45, 63: 0.6, 65: 0.8, 66: 0.5, 67: 0.7,
  71: 0.45, 73: 0.7, 75: 1.0, 77: 0.35, 80: 0.5, 81: 0.65, 82: 0.85, 85: 0.7, 86: 1.0, 95: 0.8, 96: 0.9, 99: 1.0,
};

export async function getWeather({ timeoutMs = 5000 } = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return fromCache();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res = await fetch(URL, { signal: ctrl.signal, cache: 'no-store' });
    // Visibility is the least-supported field; ask again without it if refused.
    if (res.status === 400) res = await fetch(URL.replace(',visibility', ''), { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`weather ${res.status}`);
    const json = await res.json();
    const cur = json.current;
    if (!cur || cur.cloud_cover === undefined) throw new Error('no current conditions');
    try { localStorage.setItem(STORE, JSON.stringify({ at: Date.now(), cur })); } catch { /* private mode */ }
    return interpret(cur, 'live');
  } catch {
    return fromCache();
  } finally {
    clearTimeout(timer);
  }
}

function fromCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (raw && Date.now() - raw.at < MAX_CACHE_AGE_H * 3600e3) return interpret(raw.cur, 'cached', raw.at);
  } catch { /* ignore */ }
  return null;
}

export function interpret(cur, source, at = Date.now()) {
  const code = cur.weather_code ?? 3;
  const clouds = THREE.MathUtils.clamp((cur.cloud_cover ?? 60) / 100, 0, 1);
  let snow = SNOW_BY_CODE[code];
  if (snow === undefined) snow = clouds > 0.7 ? 0.08 : 0; // a few stray flakes under heavy cloud
  if (cur.snowfall > 0) snow = Math.max(snow, Math.min(1, 0.35 + cur.snowfall * 0.4));
  let fog = 0;
  if (code === 45 || code === 48) fog = 0.009;
  if (cur.visibility !== undefined && cur.visibility < 8000) fog = Math.max(fog, ((8000 - cur.visibility) / 8000) * 0.009);
  // Open-Meteo gives the direction the wind comes FROM, in degrees from north.
  const toward = (((cur.wind_direction_10m ?? 250) + 180) * Math.PI) / 180;
  const windDir = new THREE.Vector2(Math.sin(toward), -Math.cos(toward)); // scene X = east, Z = south
  const windSpeed = cur.wind_speed_10m ?? 8; // mph
  const label = CODES[code] || 'Cloudy';
  const temp = cur.temperature_2m !== undefined ? `${Math.round(cur.temperature_2m)}°F` : '';
  return { source, at, code, label, temp, clouds, snow, fog, windDir, windSpeed };
}

export function describe(w) {
  if (!w) return 'No weather report, so the village keeps its usual light snow';
  const when = w.source === 'live' ? 'Live weather in Clayton' : `Last known weather (${ago(w.at)})`;
  return `${when}: ${w.label}${w.temp ? `, ${w.temp}` : ''}`;
}

function ago(t) {
  const h = Math.round((Date.now() - t) / 3600e3);
  if (h < 1) return 'under an hour ago';
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return `${Math.round(h / 24)} days ago`;
}
