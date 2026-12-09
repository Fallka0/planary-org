// The Console's Tintit page: anonymous usage counts over tintit-api's /internal/stats.

import { beforeEach, describe, expect, it } from 'vitest';
import { addAllStaff, get, json, reset, VIEWER } from './helpers';

function fakeTintit() {
  return {
    fetch: async (req: Request) => {
      if (req.headers.get('x-internal-key') !== 'tintit-key') return Response.json({ message: 'unauthorized' }, { status: 401 });
      const url = new URL(req.url);
      if (url.pathname !== '/internal/stats') return new Response('nope', { status: 404 });
      return Response.json({
        days: [{ day: '2026-12-09', install: 3, update: 1, active: 12, site_view: 40, download: 5, try: 2, extra: 'x' }],
        themes: [{ key: 'arctic', n: 30, secret: 1 }, { key: 'custom', n: 4 }],
        browsers: [{ key: 'chrome', n: 34 }],
        versions: [{ key: '0.2.0', n: 34 }],
        tries: [{ key: 'neon', n: 2 }],
        gallery: { approved: 1, pending: 2, installs: 7 },
        asked: url.search,
      });
    },
  } as unknown as Fetcher;
}

describe('tintit', () => {
  beforeEach(reset);
  beforeEach(addAllStaff);

  it('is off without the key', async () => {
    const off = await get('/console/tintit/stats', { who: VIEWER });
    expect(off.status).toBe(503);
    expect((await json(off)).code).toBe('not_connected');
  });

  it('shows anonymous counts to every role, passing only known fields', async () => {
    const env = { INTERNAL_KEY_TINTIT: 'tintit-key', TINTIT: fakeTintit() };
    const s = await json(get('/console/tintit/stats', { who: VIEWER, env }));
    expect(s.days).toEqual([{ day: '2026-12-09', installs: 3, updates: 1, active: 12, siteViews: 40, downloads: 5, tries: 2 }]);
    expect(s.themes).toEqual([{ key: 'arctic', n: 30 }, { key: 'custom', n: 4 }]);
    expect(s.gallery).toEqual({ approved: 1, pending: 2, installs: 7 });
    expect(s.asked).toBeUndefined();
  });

  it('says not connected when the key is wrong', async () => {
    const env = { INTERNAL_KEY_TINTIT: 'wrong', TINTIT: fakeTintit() };
    expect((await json(get('/console/tintit/stats', { who: VIEWER, env }))).code).toBe('not_connected');
  });
});
