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
// in winter, so real rain falls as snow: harder rain, heavier snow. Even light
// rain snows more than the village's usual light flurry (0.45).
const SNOW_BY_CODE = {
  51: 0.5, 53: 0.55, 55: 0.6, 56: 0.5, 57: 0.6, 61: 0.6, 63: 0.75, 65: 0.95, 66: 0.6, 67: 0.9,
  71: 0.45, 73: 0.7, 75: 1.0, 77: 0.35, 80: 0.6, 81: 0.75, 82: 0.95, 85: 0.7, 86: 1.0, 95: 0.85, 96: 0.9, 99: 1.0,
};

const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);
const REFRESH_MS = 10 * 60e3;

/**
 * Keep asking for the weather during a visit, so rain that starts while someone
 * is walking about brings snow. Only fresh live reports reach onReport; a failed
 * check leaves the sky alone. Hidden tabs don't ask, but catch up when shown.
 */
export function watchWeather(onReport, everyMs = REFRESH_MS) {
  let last = Date.now();
  const check = async () => {
    if (document.hidden || Date.now() - last < everyMs) return;
    last = Date.now();
    const w = await getWeather();
    if (w?.source === 'live') onReport(w);
  };
  const timer = setInterval(check, Math.min(everyMs, 60e3));
  document.addEventListener('visibilitychange', check);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
}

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
  let clouds = THREE.MathUtils.clamp((cur.cloud_cover ?? 60) / 100, 0, 1);
  const snowing = cur.snowfall > 0 || [71, 73, 75, 77, 85, 86].includes(code);
  // The rain gauge can be wet while the weather code still says "Overcast".
  const raining = !snowing && (RAIN_CODES.has(code) || cur.precipitation > 0);
  let snow = SNOW_BY_CODE[code];
  if (snow === undefined) snow = clouds > 0.7 ? 0.08 : 0; // a few stray flakes under heavy cloud
  if (cur.snowfall > 0) snow = Math.max(snow, Math.min(1, 0.35 + cur.snowfall * 0.4));
  if (raining) {
    // Precipitation is the total over the report's interval (15 minutes); as mm
    // per hour, light rain is under 2.5 and heavy rain over 7.6.
    const rate = ((cur.precipitation ?? 0) * 3600) / (cur.interval || 900);
    snow = Math.min(1, Math.max(snow, 0.5 + rate * 0.06));
    clouds = Math.max(clouds, 0.6); // snow needs a cloud to fall from
  }
  let fog = 0;
  if (code === 45 || code === 48) fog = 0.009;
  if (cur.visibility !== undefined && cur.visibility < 8000) fog = Math.max(fog, ((8000 - cur.visibility) / 8000) * 0.009);
  // Open-Meteo gives the direction the wind comes FROM, in degrees from north.
  const toward = (((cur.wind_direction_10m ?? 250) + 180) * Math.PI) / 180;
  const windDir = new THREE.Vector2(Math.sin(toward), -Math.cos(toward)); // scene X = east, Z = south
  const windSpeed = cur.wind_speed_10m ?? 8; // mph
  const label = raining && !RAIN_CODES.has(code) ? 'Light rain' : CODES[code] || 'Cloudy';
  const temp = cur.temperature_2m !== undefined ? `${Math.round(cur.temperature_2m)}°F` : '';
  return { source, at, code, label, temp, clouds, snow, raining, fog, windDir, windSpeed };
}

export function describe(w) {
  if (!w) return 'No weather report, so the village keeps its usual light snow';
  const when = w.source === 'live' ? 'Live weather in Clayton' : `Last known weather (${ago(w.at)})`;
  return `${when}: ${w.label}${w.temp ? `, ${w.temp}` : ''}${w.raining ? '. In Riverwood it falls as snow' : ''}`;
}

function ago(t) {
  const h = Math.round((Date.now() - t) / 3600e3);
  if (h < 1) return 'under an hour ago';
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return `${Math.round(h / 24)} days ago`;
}
