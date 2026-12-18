import assert from 'node:assert/strict';
import test from 'node:test';
import worker, {checkTrafficBackup} from './worker.mjs';

const now = Date.parse('2026-12-01T08:00:00Z');
const active = {ENABLE_TRAFFIC_BACKUP: 'true', GITHUB_TRAFFIC_BACKUP_TOKEN: 'synthetic-test-token'};
const ago = minutes => new Date(now - minutes * 60_000).toISOString();
const reply = json => ({ok: true, json: async () => json});
function fixture({incidentsAge = 31, speedsAge = 5, runs = [], dispatchStatus = 200} = {}) {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({url, options});
    if (url.includes('/data/')) return reply({
      updated_at: ago(url.includes('incidents.json') ? incidentsAge : speedsAge),
      items: [],
    });
    if (url.includes('/runs?')) return reply({workflow_runs: runs});
    assert.match(url, /\/actions\/workflows\/lta-traffic\.yml\/dispatches$/);
    return {ok: dispatchStatus >= 200 && dispatchStatus < 300, status: dispatchStatus};
  };
  return {calls, fetcher, now};
}

test('disabled backup makes no network requests', async () => {
  const f = fixture();
  assert.equal(await checkTrafficBackup({}, f), 'disabled');
  assert.equal(f.calls.length, 0);
});

test('scheduled handler checks equivalent quarter-hour triggers and logs unexpected schedules', async t => {
  const log = t.mock.method(console, 'log', () => {});
  const warn = t.mock.method(console, 'warn', () => {});
  const fetcher = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request');
  });
  const accepted = ['*/15 * * * *', '0,15,30,45 * * * *', '0-59/15  * * * *'];
  for (const cron of accepted) await worker.scheduled({cron}, {});
  assert.deepEqual(log.mock.calls.map(call => call.arguments), accepted.map(() => ['Traffic backup:', 'disabled']));
  await worker.scheduled({cron: '*/30 * * * *'}, active);
  assert.deepEqual(warn.mock.calls.map(call => call.arguments), [['Traffic backup: unexpected-cron']]);
  assert.equal(fetcher.mock.callCount(), 0);
});

test('either snapshot may trigger a refresh and exactly 30 minutes is fresh', async () => {
  let f = fixture({incidentsAge: 30});
  assert.equal(await checkTrafficBackup(active, f), 'fresh');
  assert.equal(f.calls.length, 2);

  for (const ages of [{incidentsAge: 31}, {incidentsAge: 5, speedsAge: 31}]) {
    f = fixture(ages);
    assert.equal(await checkTrafficBackup(active, f), 'dispatched');
    const dispatch = f.calls.filter(call => call.options.method === 'POST');
    assert.equal(dispatch.length, 1);
    assert.equal(JSON.parse(dispatch[0].options.body).ref, 'main');
    assert.equal(dispatch[0].options.headers['User-Agent'], 'sg-vehicle-traffic-backup');
    assert.equal(f.calls[2].options.headers['User-Agent'], 'sg-vehicle-traffic-backup');
    assert.equal(dispatch[0].options.headers.Authorization, 'Bearer synthetic-test-token');
    assert.equal(f.calls[0].options.headers.Authorization, undefined);
  }
});

test('queued, running and recently finished refreshes suppress dispatch', async () => {
  for (const status of ['queued', 'in_progress', 'waiting', 'requested', 'pending']) {
    const f = fixture({runs: [{status, updated_at: ago(2)}]});
    assert.equal(await checkTrafficBackup(active, f), 'refresh-active');
    assert.equal(f.calls.length, 3);
  }
  const f = fixture({runs: [{status: 'completed', updated_at: ago(19)}]});
  assert.equal(await checkTrafficBackup(active, f), 'recent-refresh');
  assert.equal(f.calls.length, 3);
  assert.equal(await checkTrafficBackup(active, fixture({
    runs: [{status: 'completed', updated_at: ago(21)}],
  })), 'dispatched');
});

test('missing token or malformed telemetry never triggers a write', async () => {
  let f = fixture();
  assert.equal(await checkTrafficBackup({ENABLE_TRAFFIC_BACKUP: 'true'}, f), 'missing-token');
  assert.equal(f.calls.length, 2);
  f = fixture({incidentsAge: -2});
  assert.equal(await checkTrafficBackup(active, f), 'invalid-snapshot');
  assert.equal(f.calls.length, 2);
  f = fixture({runs: [{status: 'completed'}]});
  assert.equal(await checkTrafficBackup(active, f), 'invalid-run-history');
  assert.equal(f.calls.length, 3);
});

test('dispatch errors are surfaced without reposting or leaking credentials', async () => {
  const f = fixture({dispatchStatus: 403});
  await assert.rejects(checkTrafficBackup(active, f), /dispatch failed \(HTTP 403\)/);
  assert.equal(f.calls.filter(call => call.options.method === 'POST').length, 1);
});

test('redirect responses fail closed for snapshot reads and workflow dispatch', async () => {
  const redirectedRead = async (_url, options) => {
    assert.equal(options.redirect, 'manual');
    return {ok: false, status: 302};
  };
  await assert.rejects(checkTrafficBackup(active, {now, fetcher: redirectedRead}), /HTTP 302/);

  const f = fixture({dispatchStatus: 307});
  await assert.rejects(checkTrafficBackup(active, f), /dispatch failed \(HTTP 307\)/);
  assert.equal(f.calls.filter(call => call.options.method === 'POST').length, 1);
  assert.ok(f.calls.every(call => call.options.redirect === 'manual'));
});

test('GitHub workflow history errors explain a 403 without logging its response body', async () => {
  const f = fixture();
  const fetcher = async (url, options) => {
    if (!url.includes('/runs?')) return f.fetcher(url, options);
    return {ok: false, status: 403, json: async () => ({message: 'Resource not accessible by personal access token. synthetic-private-detail'})};
  };
  await assert.rejects(checkTrafficBackup(active, {now, fetcher}), {
    message: 'GitHub workflow history unavailable (HTTP 403) · token access denied',
  });
  assert.equal(f.calls.length, 2);
});

test('a refresh queued for at least 30 minutes is reported without dispatching a duplicate', async () => {
  for (const [age, outcome] of [[29, 'refresh-active'], [30, 'refresh-queue-delayed']]) {
    const f = fixture({runs: [{status: 'queued', created_at: ago(age)}]});
    assert.equal(await checkTrafficBackup(active, f), outcome);
    assert.equal(f.calls.length, 3);
    assert.ok(f.calls.every(call => call.options.method !== 'POST'));
  }
  const f = fixture({runs: [{status: 'queued', created_at: 'invalid'}]});
  assert.equal(await checkTrafficBackup(active, f), 'refresh-active');
  assert.equal(f.calls.length, 3);
});
