// The Console's Apex pages: Pro keys, riders and devices, the app's remote config, over apex-sync's /internal.

import { beforeEach, describe, expect, it } from 'vitest';
import { addAllStaff, auditRows, get, json, MANAGER, OWNER, post, reset, SUPPORT, VIEWER } from './helpers';

/** A tiny apex-sync: keys, one rider with a device, the config, answering like its /internal. */
function fakeApex() {
  const keys: Record<string, Record<string, unknown>> = {};
  const rider = {
    id: 'r1', name: 'Anna Rider', email: 'anna@rider.test', firstSeen: 1, lastSeen: 2, pro: true, until: null, source: 'key', secret: 'x',
    grants: [{ id: 1, source: 'key', keyCode: 'APEX-AAAA-BBBB', until: null, createdAt: 3, revokedAt: null, revokedBy: null }],
    devices: [{ id: 'd1', model: 'iPhone19,4', os: 'iOS 27.3', appVersion: '0.1.0', firstSeen: 1, lastSeen: 2, signedOutAt: null }],
    ridesBackedUp: 4, crews: 1,
  };
  let config: Record<string, unknown> = { freeRidesPerDay: 3, minVersion: '0.1.0', latestVersion: '0.1.0', banner: null, features: { groups: true, crews: true, weather: true, rideCheck: true, passStatus: true }, groupsRequirePro: false };
  const calls: string[] = [];
  const reports = [
    { id: 'rep1', kind: 'slippery', lat: 46.95, lon: 7.45, createdAt: 1, expiresAt: 99, confirms: 2, goneVotes: 0, removedAt: null as number | null, removedBy: null as string | null, by: { id: 'r1', name: 'Anna Rider', email: 'anna@rider.test' }, secret: 'x' },
  ];
  const APEX = {
    fetch: async (req: Request) => {
      if (req.headers.get('x-internal-key') !== 'apex-key') return Response.json({ code: 'unauthorized' }, { status: 401 });
      const path = new URL(req.url).pathname.replace('/internal', '');
      calls.push(`${req.method} ${path}`);
      const body = req.method === 'GET' ? {} : ((await req.json()) as Record<string, unknown>);
      if (path === '/stats') return Response.json({ riders: 1, activeRiders7d: 1, proRiders: 1, keysMade: Object.keys(keys).length, keysRedeemed: 0, ridesBackedUp: 4, ridesLast7d: 1, crews: 1, crewRides: 0, devices: 1, appVersions: [{ version: '0.1.0', devices: 1 }] });
      if (path === '/keys' && req.method === 'GET') return Response.json({ keys: Object.values(keys) });
      if (path === '/keys') {
        const made = Array.from({ length: Number(body.count) }, (_, i) => ({ code: `APEX-TEST-000${i}`, days: body.days, maxUses: body.maxUses, uses: 0, note: body.note, redeemBy: null, createdBy: body.createdBy, createdAt: 5, revokedAt: null }));
        for (const k of made) keys[k.code] = k;
        return Response.json({ keys: made });
      }
      const revoke = /^\/keys\/(.+)\/revoke$/.exec(path)?.[1];
      if (revoke) {
        if (!keys[decodeURIComponent(revoke)]) return Response.json({ message: 'No such key.' }, { status: 404 });
        keys[decodeURIComponent(revoke)]!.revokedAt = 9;
        return Response.json({ ok: true });
      }
      if (path === '/riders') return Response.json({ riders: [{ ...rider, devices: 1 }] });
      if (path === '/riders/r1') return Response.json(rider);
      if (path === '/riders/r1/revoke-pro') return Response.json({ revoked: 1 });
      if (path.startsWith('/riders/')) return Response.json({ message: 'No such rider.' }, { status: 404 });
      if (path === '/devices/d1/sign-out') return Response.json({ ok: true });
      if (path === '/diagnostics') return Response.json({ days: 14, groups: [{ kind: 'crash', signature: 'EXC_BAD_ACCESS · SIGSEGV · iosApp+1234', count: 3, last: 9, latestId: 7, versions: '0.2.0 (12),0.2.0 (13)', systems: 'iPhone OS 26.1' }] });
      if (path === '/diagnostics/7') return Response.json({ id: 7, at: 9, kind: 'crash', signature: 'EXC_BAD_ACCESS · SIGSEGV · iosApp+1234', app_version: '0.2.0 (13)', os: 'iPhone OS 26.1', model: 'iPhone17,1', payload: '{"callStackTree":{}}' });
      if (path === '/reports') return Response.json({ reports: reports.map((r) => ({ ...r, active: r.removedAt === null })) });
      const remove = /^\/reports\/(.+)\/remove$/.exec(path)?.[1];
      if (remove) {
        const r = reports.find((x) => x.id === remove && x.removedAt === null);
        if (!r) return Response.json({ message: 'No such active report.' }, { status: 404 });
        r.removedAt = 10;
        r.removedBy = String(body.by);
        return Response.json({ ok: true });
      }
      if (path === '/config' && req.method === 'GET') return Response.json(config);
      if (path === '/config') {
        config = { ...config, ...(body.config as Record<string, unknown>) };
        return Response.json(config);
      }
      return new Response('nope', { status: 404 });
    },
  } as unknown as Fetcher;
  return { APEX, calls };
}

const ENV = { INTERNAL_KEY_APEX: 'apex-key' };

describe('apex', () => {
  beforeEach(reset);
  beforeEach(addAllStaff);

  it('is off without the key, read-only for support, hidden from viewers', async () => {
    const off = await get('/console/apex/stats', { who: SUPPORT });
    expect(off.status).toBe(503);
    expect((await json(off)).code).toBe('not_connected');
    const { APEX } = fakeApex();
    const env = { ...ENV, APEX };
    expect((await get('/console/apex/riders', { who: VIEWER, env })).status).toBe(403);
    const riders = await json(get('/console/apex/riders', { who: SUPPORT, env }));
    expect(riders.riders).toEqual([{ id: 'r1', name: 'Anna Rider', email: 'anna@rider.test', firstSeen: 1, lastSeen: 2, devices: 1, pro: true, until: null, source: 'key' }]);
    expect((await post('/console/apex/keys', { count: 1, days: null, maxUses: 1 }, { who: SUPPORT, env })).status).toBe(403);
    expect((await json(get('/console/apex/stats', { who: SUPPORT, env }))).appVersions).toEqual([{ version: '0.1.0', devices: 1 }]);
  });

  it('makes unlimited keys for friends and revokes one, all in the audit log', async () => {
    const { APEX } = fakeApex();
    const env = { ...ENV, APEX };
    const made = await post('/console/apex/keys', { count: 2, days: null, maxUses: 1, note: 'friends' }, { who: OWNER, env });
    expect(made.status).toBe(201);
    const keys = (await json(made)).keys;
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatchObject({ days: null, maxUses: 1, note: 'friends', createdBy: OWNER.email });
    expect((await post(`/console/apex/keys/${keys[0].code}/revoke`, {}, { who: MANAGER, env })).status).toBe(200);
    const rows = (await auditRows()).filter((r) => r.area === 'apex');
    expect(rows.map((r) => [r.action, r.sentence])).toEqual([
      ['apex.keys_create', 'Made 2 Apex keys for unlimited Pro'],
      ['apex.key_revoke', `Revoked Apex key ${keys[0].code}`],
    ]);
  });

  it('checks what keys may be', async () => {
    const { APEX } = fakeApex();
    const env = { ...ENV, APEX };
    expect((await post('/console/apex/keys', { count: 0, days: 30, maxUses: 1 }, { who: OWNER, env })).status).toBe(400);
    expect((await post('/console/apex/keys', { count: 1, days: 0, maxUses: 1 }, { who: OWNER, env })).status).toBe(400);
    expect((await post('/console/apex/keys', { count: 1, days: 30, maxUses: 20_000 }, { who: OWNER, env })).status).toBe(400);
    expect((await post('/console/apex/keys/APEX-NOPE-NOPE/revoke', {}, { who: OWNER, env })).status).toBe(404);
    expect((await auditRows()).filter((r) => r.area === 'apex')).toEqual([]);
  });

  it('takes away Pro and signs out a device of that rider only', async () => {
    const { APEX } = fakeApex();
    const env = { ...ENV, APEX };
    const detail = await json(get('/console/apex/riders/r1', { who: SUPPORT, env }));
    expect(detail.secret).toBeUndefined();
    expect(detail.devices[0]).toMatchObject({ id: 'd1', model: 'iPhone19,4' });
    expect((await post('/console/apex/riders/r1/revoke-pro', {}, { who: MANAGER, env })).status).toBe(200);
    expect((await post('/console/apex/devices/d9/sign-out', { riderId: 'r1' }, { who: MANAGER, env })).status).toBe(404);
    expect((await post('/console/apex/devices/d1/sign-out', { riderId: 'r1' }, { who: MANAGER, env })).status).toBe(200);
    const rows = (await auditRows()).filter((r) => r.area === 'apex');
    expect(rows.map((r) => [r.action, r.target])).toEqual([
      ['apex.pro_revoke', 'anna@rider.test'],
      ['apex.device_sign_out', 'anna@rider.test'],
    ]);
  });

  it('changes the config and writes what changed', async () => {
    const { APEX } = fakeApex();
    const env = { ...ENV, APEX };
    const after = await json(post('/console/apex/config', { freeRidesPerDay: 5, banner: { text: 'Passes open from June', tone: 'info' }, features: { groups: false } }, { who: MANAGER, env }));
    expect(after).toMatchObject({ freeRidesPerDay: 5, banner: { text: 'Passes open from June', tone: 'info' } });
    expect(after.features.groups).toBe(false);
    const row = (await auditRows()).find((r) => r.action === 'apex.config');
    expect(row?.details).toBe('free rides a day 3 → 5, banner "Passes open from June", groups off');
  });

  it('lists reports and removes one, with the audit log', async () => {
    const { APEX } = fakeApex();
    const env = { ...ENV, APEX };
    const list = await json(get('/console/apex/reports', { who: SUPPORT, env }));
    expect(list.reports[0]).toMatchObject({ id: 'rep1', kind: 'slippery', active: true, confirms: 2, by: { email: 'anna@rider.test' } });
    expect(list.reports[0].secret).toBeUndefined();
    expect((await post('/console/apex/reports/rep1/remove', {}, { who: SUPPORT, env })).status).toBe(403);
    expect((await post('/console/apex/reports/rep1/remove', {}, { who: MANAGER, env })).status).toBe(200);
    expect((await post('/console/apex/reports/nope/remove', {}, { who: MANAGER, env })).status).toBe(404);
    const row = (await auditRows()).find((r) => r.action === 'apex.report_remove');
    expect(row).toMatchObject({ target: 'anna@rider.test', details: '46.9500, 7.4500' });
  });

  it('lists crash groups and opens one report', async () => {
    const { APEX } = fakeApex();
    const env = { ...ENV, APEX };
    const list = await json(get('/console/apex/crashes', { who: SUPPORT, env }));
    expect(list.groups[0]).toMatchObject({ kind: 'crash', count: 3, latestId: 7, versions: ['0.2.0 (12)', '0.2.0 (13)'] });
    const one = await json(get('/console/apex/crashes/7', { who: SUPPORT, env }));
    expect(one).toMatchObject({ id: 7, appVersion: '0.2.0 (13)', model: 'iPhone17,1' });
    expect((await get('/console/apex/crashes/nope', { who: SUPPORT, env })).status).toBe(404);
  });
});
