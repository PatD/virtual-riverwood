import { describe, expect, it } from 'vitest';
import { describe as describeWeather, interpret } from '../src/weather.js';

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

  it('turns rain into wet snow, since it is always winter here', () => {
    expect(interpret({ weather_code: 63, cloud_cover: 90 }, 'live').snow).toBeGreaterThan(0.4);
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
