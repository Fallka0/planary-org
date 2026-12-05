// /console/apex: Apex, the motorcycle app. Pro keys (for friends, testers, promotions), riders with
// their Pro and devices, and the app's remote config (feature switches, free limit, banner, versions).
// apex-sync does the work over its /internal API (APEX binding, INTERNAL_KEY_APEX); this checks the
// Console role and writes the audit log (target: the rider's email, the key, or "config").

import type { Hono } from 'hono';
import type { ApexConfig, ApexCrash, ApexCrashGroup, ApexKey, ApexReport, ApexRider, ApexRiderDetail, ApexStats } from '../contract';
import type { AppEnv, Env } from '../env';
import { auditStmt } from '../lib/audit';
import { ApiError, bad, clean, notFound, readJson } from '../lib/util';
import { actorOf, need } from './guard';
import type { CC } from './console';

const notConnected = () => new ApiError(503, "Apex isn't connected yet.", 'not_connected');

/** apex-sync's /internal…, over the APEX binding (or APEX_API locally). */
async function apex<T>(env: Env, path: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<T> {
  if (!env.INTERNAL_KEY_APEX) throw notConnected();
  const init: RequestInit = {
    method,
    headers: { 'x-internal-key': env.INTERNAL_KEY_APEX, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
  const base = (env.APEX_API ?? '').trim().replace(/\/+$/, '');
  const res = env.APEX
    ? await env.APEX.fetch(new Request(`https://apex.internal/internal${path}`, init))
    : /^https?:\/\//.test(base)
      ? await fetch(`${base}/internal${path}`, { ...init, signal: AbortSignal.timeout(10_000) })
      : null;
  if (!res) throw notConnected();
  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (res.status === 404) throw notFound(data.message || 'Not found in Apex.');
  if (res.status === 400) throw bad(data.message || 'That was refused.');
  if (res.status === 401 || res.status === 503) throw notConnected();
  if (!res.ok) throw new ApiError(502, `Apex answered ${res.status}.`, 'upstream');
  return data;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const numOrNull = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const strOrNull = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : null);
const source = (v: unknown): ApexRider['source'] => (v === 'key' || v === 'appstore' || v === 'staff' ? v : null);

// Field by field: only what the Console shows passes.
export function apexKey(raw: unknown): ApexKey {
  const k = (raw ?? {}) as Record<string, unknown>;
  return {
    code: str(k.code, 20), days: numOrNull(k.days), maxUses: num(k.maxUses), uses: num(k.uses), note: strOrNull(k.note),
    redeemBy: numOrNull(k.redeemBy), createdBy: str(k.createdBy, 120), createdAt: num(k.createdAt), revokedAt: numOrNull(k.revokedAt),
  };
}

export function apexRider(raw: unknown): ApexRider {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    id: str(r.id, 80), name: str(r.name), email: str(r.email), firstSeen: num(r.firstSeen), lastSeen: num(r.lastSeen),
    devices: num(r.devices), pro: r.pro === true, until: numOrNull(r.until), source: source(r.source),
  };
}

function apexRiderDetail(raw: unknown): ApexRiderDetail {
  const r = (raw ?? {}) as Record<string, unknown>;
  const { devices: _, ...base } = apexRider(raw);
  const list = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
  return {
    ...base,
    grants: list(r.grants).map((g) => ({
      id: num(g.id), source: str(g.source, 20), keyCode: strOrNull(g.keyCode, 20), until: numOrNull(g.until), createdAt: num(g.createdAt),
      revokedAt: numOrNull(g.revokedAt), revokedBy: strOrNull(g.revokedBy, 120),
    })),
    devices: list(r.devices).map((d) => ({
      id: str(d.id, 64), model: strOrNull(d.model, 60), os: strOrNull(d.os, 60), appVersion: strOrNull(d.appVersion, 20),
      firstSeen: num(d.firstSeen), lastSeen: num(d.lastSeen), signedOutAt: numOrNull(d.signedOutAt),
    })),
    ridesBackedUp: num(r.ridesBackedUp),
    crews: num(r.crews),
  };
}

function apexConfig(raw: unknown): ApexConfig {
  const c = (raw ?? {}) as Record<string, unknown>;
  const f = (c.features ?? {}) as Record<string, unknown>;
  const b = c.banner as Record<string, unknown> | null;
  return {
    freeRidesPerDay: num(c.freeRidesPerDay),
    minVersion: str(c.minVersion, 20),
    latestVersion: str(c.latestVersion, 20),
    banner: b && typeof b.text === 'string' ? { text: str(b.text, 240), tone: b.tone === 'warning' ? 'warning' : 'info' } : null,
    features: {
      groups: f.groups !== false, crews: f.crews !== false, weather: f.weather !== false, rideCheck: f.rideCheck !== false,
      passStatus: f.passStatus !== false, reports: f.reports !== false,
    },
    groupsRequirePro: c.groupsRequirePro === true,
  };
}

const KINDS: ApexReport['kind'][] = ['slippery', 'accident', 'roadworks', 'closed', 'animal', 'ice'];
const KIND_TITLE: Record<ApexReport['kind'], string> = {
  slippery: 'gravel or oil', accident: 'accident', roadworks: 'roadworks', closed: 'road closed', animal: 'animal', ice: 'snow or ice',
};

export function apexReport(raw: unknown): ApexReport {
  const r = (raw ?? {}) as Record<string, unknown>;
  const by = (r.by ?? {}) as Record<string, unknown>;
  const kind = KINDS.includes(r.kind as ApexReport['kind']) ? (r.kind as ApexReport['kind']) : 'slippery';
  return {
    id: str(r.id, 64), kind, lat: num(r.lat), lon: num(r.lon), createdAt: num(r.createdAt), expiresAt: num(r.expiresAt),
    confirms: num(r.confirms), goneVotes: num(r.goneVotes), active: r.active === true, removedAt: numOrNull(r.removedAt),
    removedBy: strOrNull(r.removedBy, 120), by: { id: str(by.id, 80), name: str(by.name), email: str(by.email) },
  };
}

const duration = (days: number | null) => (days === null ? 'unlimited Pro' : days % 365 === 0 ? `${days / 365} year${days === 365 ? '' : 's'} of Pro` : `${days} days of Pro`);

const CRASH_KINDS: ApexCrashGroup['kind'][] = ['crash', 'hang', 'cpu', 'disk', 'launch'];
const crashKind = (v: unknown) => (CRASH_KINDS.includes(v as ApexCrashGroup['kind']) ? (v as ApexCrashGroup['kind']) : 'crash');
const list = (v: unknown) => (typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12) : []);

export function apexCrashGroup(raw: unknown): ApexCrashGroup {
  const r = (raw ?? {}) as Record<string, unknown>;
  return { kind: crashKind(r.kind), signature: str(r.signature, 300), count: num(r.count), last: num(r.last), latestId: num(r.latestId), versions: list(r.versions), systems: list(r.systems) };
}

function apexCrash(raw: unknown): ApexCrash {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    id: num(r.id), at: num(r.at), kind: crashKind(r.kind), signature: str(r.signature, 300),
    appVersion: strOrNull(r.app_version, 30), os: strOrNull(r.os, 40), model: strOrNull(r.model, 40), payload: str(r.payload, 49_152),
  };
}

export function registerApex(app: Hono<AppEnv>) {
  const audit = (c: CC, action: string, sentence: string, target: string, details?: string) =>
    auditStmt(c.env, { area: 'apex', actor: actorOf(c.get('staff')), action, sentence, target, details }).run();

  app.get('/apex/stats', need('apex'), async (c) => {
    const s = await apex<Record<string, unknown>>(c.env, '/stats');
    const stats: ApexStats = {
      riders: num(s.riders), activeRiders7d: num(s.activeRiders7d), proRiders: num(s.proRiders), keysMade: num(s.keysMade),
      keysRedeemed: num(s.keysRedeemed), ridesBackedUp: num(s.ridesBackedUp), ridesLast7d: num(s.ridesLast7d), crews: num(s.crews),
      crewRides: num(s.crewRides), devices: num(s.devices),
      appVersions: (Array.isArray(s.appVersions) ? s.appVersions : []).map((v: Record<string, unknown>) => ({ version: str(v.version, 20), devices: num(v.devices) })),
    };
    return c.json(stats);
  });

  app.get('/apex/keys', need('apex'), async (c) => {
    const data = await apex<{ keys?: unknown[] }>(c.env, '/keys');
    return c.json({ keys: (data.keys ?? []).map(apexKey) });
  });

  app.post('/apex/keys', need('apex'), async (c) => {
    const b = await readJson(c);
    const count = Math.floor(num(b.count));
    if (count < 1 || count > 200) throw bad('Make 1 to 200 keys at a time.');
    const days = b.days === null ? null : Math.floor(num(b.days));
    if (days !== null && (days < 1 || days > 3650)) throw bad('Pro lasts 1 to 3650 days, or is unlimited.');
    const maxUses = Math.floor(num(b.maxUses)) || 1;
    if (maxUses < 1 || maxUses > 10_000) throw bad('A key can be used 1 to 10,000 times.');
    const note = b.note == null ? null : clean(b.note, 200) || null;
    const redeemBy = numOrNull(b.redeemBy);
    const staff = c.get('staff');
    const data = await apex<{ keys?: unknown[] }>(c.env, '/keys', 'POST', { count, days, maxUses, note, redeemBy, createdBy: staff.email });
    const keys = (data.keys ?? []).map(apexKey);
    await audit(c, 'apex.keys_create', `Made ${count} Apex key${count === 1 ? '' : 's'} for ${duration(days)}${maxUses > 1 ? `, ${maxUses} uses each` : ''}`,
      keys.length === 1 ? keys[0]!.code : `${keys.length} keys`, note ?? undefined);
    return c.json({ keys }, 201);
  });

  app.post('/apex/keys/:code/revoke', need('apex'), async (c) => {
    const code = clean(c.req.param('code'), 20);
    await apex(c.env, `/keys/${encodeURIComponent(code)}/revoke`, 'POST', {});
    await audit(c, 'apex.key_revoke', `Revoked Apex key ${code}`, code);
    return c.json({ ok: true });
  });

  app.get('/apex/riders', need('apex'), async (c) => {
    const q = clean(c.req.query('q'), 80);
    const data = await apex<{ riders?: unknown[] }>(c.env, `/riders${q ? `?q=${encodeURIComponent(q)}` : ''}`);
    return c.json({ riders: (data.riders ?? []).map(apexRider) });
  });

  app.get('/apex/riders/:id', need('apex'), async (c) => c.json(apexRiderDetail(await apex(c.env, `/riders/${encodeURIComponent(c.req.param('id'))}`))));

  app.post('/apex/riders/:id/revoke-pro', need('apex'), async (c) => {
    const id = c.req.param('id');
    const rider = apexRiderDetail(await apex(c.env, `/riders/${encodeURIComponent(id)}`));
    const staff = c.get('staff');
    const result = await apex<{ revoked?: number }>(c.env, `/riders/${encodeURIComponent(id)}/revoke-pro`, 'POST', { by: staff.email });
    await audit(c, 'apex.pro_revoke', `Took away ${rider.name}'s Apex Pro`, rider.email);
    return c.json({ revoked: num(result.revoked) });
  });

  app.post('/apex/devices/:id/sign-out', need('apex'), async (c) => {
    const b = await readJson(c);
    const riderId = clean(b.riderId, 80);
    if (!riderId) throw bad('Which rider is this device of?');
    const rider = apexRiderDetail(await apex(c.env, `/riders/${encodeURIComponent(riderId)}`));
    const device = rider.devices.find((d) => d.id === c.req.param('id'));
    if (!device) throw notFound("That device isn't this rider's.");
    await apex(c.env, `/devices/${encodeURIComponent(device.id)}/sign-out`, 'POST', {});
    await audit(c, 'apex.device_sign_out', `Signed ${rider.name} out of Apex on ${device.model ?? 'a device'}`, rider.email, device.appVersion ? `app ${device.appVersion}` : undefined);
    return c.json({ ok: true });
  });

  app.get('/apex/crashes', need('apex'), async (c) => {
    const days = Math.min(Math.max(Number(c.req.query('days') ?? '14') || 14, 1), 90);
    const data = await apex<{ days?: number; groups?: unknown[] }>(c.env, `/diagnostics?days=${days}`);
    return c.json({ days, groups: (data.groups ?? []).map(apexCrashGroup) });
  });

  app.get('/apex/crashes/:id', need('apex'), async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: { code: 'not_found', message: 'No such report.' } }, 404);
    return c.json(apexCrash(await apex(c.env, `/diagnostics/${id}`)));
  });

  app.get('/apex/reports', need('apex'), async (c) => {
    const data = await apex<{ reports?: unknown[] }>(c.env, '/reports');
    return c.json({ reports: (data.reports ?? []).map(apexReport) });
  });

  app.post('/apex/reports/:id/remove', need('apex'), async (c) => {
    const id = clean(c.req.param('id'), 64);
    const list = await apex<{ reports?: unknown[] }>(c.env, '/reports');
    const report = (list.reports ?? []).map(apexReport).find((r) => r.id === id);
    if (!report) throw notFound('That report is gone.');
    const staff = c.get('staff');
    await apex(c.env, `/reports/${encodeURIComponent(id)}/remove`, 'POST', { by: staff.email });
    await audit(c, 'apex.report_remove', `Removed an Apex report (${KIND_TITLE[report.kind]})`, report.by.email || report.by.id,
      `${report.lat.toFixed(4)}, ${report.lon.toFixed(4)}`);
    return c.json({ ok: true });
  });

  app.get('/apex/config', need('apex'), async (c) => c.json(apexConfig(await apex(c.env, '/config'))));

  app.post('/apex/config', need('apex'), async (c) => {
    const b = await readJson(c);
    const before = apexConfig(await apex(c.env, '/config'));
    const staff = c.get('staff');
    const after = apexConfig(await apex(c.env, '/config', 'POST', { config: b, by: staff.email }));
    const changes: string[] = [];
    if (before.freeRidesPerDay !== after.freeRidesPerDay) changes.push(`free rides a day ${before.freeRidesPerDay} → ${after.freeRidesPerDay}`);
    if (before.minVersion !== after.minVersion) changes.push(`minimum version ${before.minVersion} → ${after.minVersion}`);
    if (before.latestVersion !== after.latestVersion) changes.push(`latest version ${before.latestVersion} → ${after.latestVersion}`);
    if (JSON.stringify(before.banner) !== JSON.stringify(after.banner)) changes.push(after.banner ? `banner "${after.banner.text}"` : 'banner removed');
    for (const k of Object.keys(after.features) as (keyof ApexConfig['features'])[]) {
      if (before.features[k] !== after.features[k]) changes.push(`${k} ${after.features[k] ? 'on' : 'off'}`);
    }
    if (before.groupsRequirePro !== after.groupsRequirePro) changes.push(after.groupsRequirePro ? 'group rides need Pro' : 'group rides free');
    if (changes.length) await audit(c, 'apex.config', `Changed the Apex app config`, 'config', changes.join(', '));
    return c.json(after);
  });
}
