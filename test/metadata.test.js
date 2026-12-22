import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8');
const meta = (name) => html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`))?.[1];
const SITE = html.match(/<link rel="canonical" href="([^"]+)"/)[1];

/** Width and height from a JPEG's frame header. */
function jpegSize(buf) {
  for (let i = 2; i < buf.length;) {
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

describe('link previews and icons', () => {
  it('points previews at a picture that exists, at the size it claims', () => {
    const image = meta('og:image');
    expect(image.startsWith(`${SITE}share/`)).toBe(true);
    const file = `public/${image.slice(SITE.length)}`;
    expect(jpegSize(readFileSync(file))).toEqual([Number(meta('og:image:width')), Number(meta('og:image:height'))]);
    expect(statSync(file).size).toBeLessThan(300 * 1024); // some apps skip heavier previews
  });

  it('links only to icons that exist', () => {
    const icons = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="([^"]+)"/g)].map((m) => m[1]);
    expect(icons.length).toBe(3);
    for (const i of icons) expect(existsSync(`public/${i}`), i).toBe(true);
  });

  it('carries valid structured data for the same address', () => {
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    expect(ld.url).toBe(SITE);
    expect(ld.image).toBe(meta('og:image'));
  });
});
