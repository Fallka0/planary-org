// /console/tintit: Tintit, the FACEIT themes extension. Anonymous daily usage counts (installs,
// active installs, themes, browsers, versions, site visits and downloads) and the theme gallery's
// size. tintit-api serves them over its /internal API (TINTIT binding, INTERNAL_KEY_TINTIT).
// Read-only and nothing in it identifies a person, so every staff role may read it.

import type { Hono } from 'hono';
import type { TintitStats } from '../contract';
import type { AppEnv, Env } from '../env';
import { ApiError } from '../lib/util';
import { need } from './guard';

const notConnected = () => new ApiError(503, "Tintit isn't connected yet.", 'not_connected');

async function tintit<T>(env: Env, path: string): Promise<T> {
  if (!env.INTERNAL_KEY_TINTIT) throw notConnected();
  const init: RequestInit = { headers: { 'x-internal-key': env.INTERNAL_KEY_TINTIT } };
  const base = (env.TINTIT_API ?? '').trim().replace(/\/+$/, '');
  const res = env.TINTIT
    ? await env.TINTIT.fetch(new Request(`https://tintit.internal/internal${path}`, init))
    : /^https?:\/\//.test(base)
      ? await fetch(`${base}/internal${path}`, { ...init, signal: AbortSignal.timeout(10_000) })
      : null;
  if (!res) throw notConnected();
  if (res.status === 401 || res.status === 503) throw notConnected();
  if (!res.ok) throw new ApiError(502, `Tintit answered ${res.status}.`, 'upstream');
  return (await res.json()) as T;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
const str = (v: unknown, max = 40) => (typeof v === 'string' ? v.slice(0, max) : '');
const list = (v: unknown) =>
  (Array.isArray(v) ? v : []).slice(0, 50).map((x: Record<string, unknown>) => ({ key: str(x?.key), n: num(x?.n) }));

/** Field by field: only what the Console shows passes. */
export function tintitStats(raw: unknown): TintitStats {
  const s = (raw ?? {}) as Record<string, unknown>;
  const g = (s.gallery ?? {}) as Record<string, unknown>;
  return {
    days: (Array.isArray(s.days) ? s.days : []).slice(-90).map((d: Record<string, unknown>) => ({
      day: str(d?.day, 10), installs: num(d?.install), updates: num(d?.update), active: num(d?.active),
      siteViews: num(d?.site_view), downloads: num(d?.download), tries: num(d?.try),
    })),
    themes: list(s.themes),
    browsers: list(s.browsers),
    versions: list(s.versions),
    tries: list(s.tries),
    gallery: { approved: num(g.approved), pending: num(g.pending), installs: num(g.installs) },
  };
}

export function registerTintit(app: Hono<AppEnv>) {
  app.get('/tintit/stats', need('tintit'), async (c) => {
    const days = Math.min(90, Math.max(7, Number(c.req.query('days')) || 30));
    return c.json(tintitStats(await tintit(c.env, `/stats?days=${days}`)));
  });
}
