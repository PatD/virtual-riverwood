import { afterEach, describe, expect, it, vi } from 'vitest';
import { describe as describeWeather, interpret, watchWeather } from '../src/weather.js';

describe('interpret', () => {
  it('turns heavy cloud and snow into a snowy sky', () => {
    const w = interpret({ weather_code: 75, cloud_cover: 100, temperature_2m: 28.4, snowfall: 1.2 }, 'live');
    expect(w.label).toBe('Heavy snow');
    expect(w.clouds).toBe(1);
    expect(w.snow).toBe(1);
    expect(w.temp).toBe('28°F');
  });

  it('keeps a clear day clear', () => {
    const w = interpret({ weather_code: 0, cloud_cover: 5 }, 'live');
    expect(w.snow).toBe(0);
    expect(w.clouds).toBeCloseTo(0.05);
    expect(w.fog).toBe(0);
  });

  it('snows for every kind of rain, more than the usual light flurry', () => {
    for (const code of [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]) {
      const w = interpret({ weather_code: code, cloud_cover: 90 }, 'live');
      expect(w.raining).toBe(true);
      expect(w.snow).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('snows harder for harder rain', () => {
    const snow = (code) => interpret({ weather_code: code, cloud_cover: 90 }, 'live').snow;
    for (const [light, mid, heavy] of [[51, 53, 55], [61, 63, 65], [80, 81, 82]]) {
      expect(snow(light)).toBeLessThan(snow(mid));
      expect(snow(mid)).toBeLessThan(snow(heavy));
    }
    // 2.5 mm in a 15-minute reading is a 10 mm/h downpour, whatever the code says.
    expect(interpret({ weather_code: 61, cloud_cover: 90, precipitation: 2.5, interval: 900 }, 'live').snow).toBe(1);
  });

  it('snows when the gauge is wet but the code says overcast', () => {
    const w = interpret({ weather_code: 3, cloud_cover: 30, precipitation: 0.1, interval: 900 }, 'live');
    expect(w.label).toBe('Light rain');
    expect(w.snow).toBeGreaterThanOrEqual(0.5);
    expect(w.clouds).toBeGreaterThanOrEqual(0.6);
  });

  it('does not call real snow rain', () => {
    expect(interpret({ weather_code: 73, cloud_cover: 90, precipitation: 0.5, snowfall: 0.3 }, 'live').raining).toBe(false);
  });

  it('thickens the fog when visibility drops', () => {
    expect(interpret({ weather_code: 3, cloud_cover: 90, visibility: 1000 }, 'live').fog).toBeGreaterThan(0.007);
  });

  it('blows snow away from where the wind comes from', () => {
    // A north wind blows toward the south, which is scene +Z.
    const w = interpret({ weather_code: 3, cloud_cover: 50, wind_direction_10m: 0 }, 'live');
    expect(w.windDir.x).toBeCloseTo(0);
    expect(w.windDir.y).toBeCloseTo(1);
  });
});

describe('describe', () => {
  it('explains the fallback with no report', () => {
    expect(describeWeather(null)).toMatch(/usual light snow/);
  });

  it('says how old a cached report is', () => {
    const w = interpret({ weather_code: 2, cloud_cover: 40 }, 'cached', Date.now() - 5 * 3600e3);
    expect(describeWeather(w)).toBe('Last known weather (5 hours ago): Partly cloudy');
  });
});

describe('watchWeather', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('notices rain that starts during a visit, and ignores failed checks', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal('navigator', { onLine: true });
    const fetch = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({ current: { weather_code: 65, cloud_cover: 100 } }) });
    vi.stubGlobal('fetch', fetch);
    const seen = [];
    const stop = watchWeather((w) => seen.push(w));
    await vi.advanceTimersByTimeAsync(10 * 60e3);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(10 * 60e3);
    expect(seen).toHaveLength(1);
    expect(seen[0].raining).toBe(true);
    stop();
    await vi.advanceTimersByTimeAsync(60 * 60e3);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
