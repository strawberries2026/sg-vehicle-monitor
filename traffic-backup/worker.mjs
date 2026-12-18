const repository = 'strawberries2026/sg-vehicle-monitor';
const workflow = 'https://api.github.com/repos/' + repository + '/actions/workflows/lta-traffic.yml';
const snapshots = 'https://raw.githubusercontent.com/' + repository + '/main/data/';
const minute = 60_000;
const staleAfter = 30 * minute;
const cooldown = 20 * minute;
const queueWarningAfter = 30 * minute;
const checkCrons = new Set(['*/15 * * * *', '0,15,30,45 * * * *', '0-59/15 * * * *']);

async function getJson(fetcher, url, headers = {}) {
  const response = await fetcher(url, {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    const endpoint = headers.Authorization ? 'GitHub workflow history' : 'Traffic snapshot';
    let reason = '';
    if (headers.Authorization && (response.status === 403 || response.status === 429)) {
      const {message} = (await response.json().catch(() => null)) ?? {};
      if (typeof message === 'string') {
        if (/rate limit/i.test(message)) reason = ' · rate limited';
        else if (/user.agent/i.test(message)) reason = ' · user agent rejected';
        else if (/resource not accessible/i.test(message)) reason = ' · token access denied';
      }
    }
    throw new Error(endpoint + ' unavailable (HTTP ' + response.status + ')' + reason);
  }
  return response.json();
}

function validTimestamp(value, now) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) && time <= now + minute;
}

export async function checkTrafficBackup(env, {fetcher = fetch, now = Date.now()} = {}) {
  if (env.ENABLE_TRAFFIC_BACKUP !== 'true') return 'disabled';

  const files = ['incidents.json', 'speed-bands.json'];
  const data = await Promise.all(files.map(file => getJson(fetcher, snapshots + file + '?check=' + now)));
  if (data.some(snapshot => !validTimestamp(snapshot?.updated_at, now) || !Array.isArray(snapshot.items))) {
    return 'invalid-snapshot';
  }
  const olderTime = Math.min(...data.map(snapshot => Date.parse(snapshot.updated_at)));
  if (now - olderTime <= staleAfter) return 'fresh';

  const token = env.GITHUB_TRAFFIC_BACKUP_TOKEN;
  if (typeof token !== 'string' || !token.trim()) return 'missing-token';

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'sg-vehicle-traffic-backup',
    Authorization: 'Bearer ' + token,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const listing = await getJson(fetcher, workflow + '/runs?branch=main&per_page=20', headers);
  if (!Array.isArray(listing?.workflow_runs)) return 'invalid-run-history';
  const queuedTooLong = listing.workflow_runs.some(run =>
    run?.status === 'queued' && validTimestamp(run.created_at, now)
    && now - Date.parse(run.created_at) >= queueWarningAfter);
  if (queuedTooLong) return 'refresh-queue-delayed';
  if (listing.workflow_runs.some(run => run?.status !== 'completed')) return 'refresh-active';
  if (listing.workflow_runs.some(run => !validTimestamp(run?.updated_at, now))) return 'invalid-run-history';
  if (listing.workflow_runs.some(run => now - Date.parse(run.updated_at) < cooldown)) return 'recent-refresh';

  const response = await fetcher(workflow + '/dispatches', {
    method: 'POST',
    headers: {...headers, 'Content-Type': 'application/json'},
    body: JSON.stringify({ref: 'main'}),
    redirect: 'manual',
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error('Workflow dispatch failed (HTTP ' + response.status + ')');
  return 'dispatched';
}

export default {
  async scheduled(controller, env) {
    const cron = typeof controller.cron === 'string' ? controller.cron.trim().replace(/\s+/g, ' ') : '';
    if (!checkCrons.has(cron)) {
      console.warn('Traffic backup: unexpected-cron');
      return;
    }
    const result = await checkTrafficBackup(env);
    if (result === 'refresh-queue-delayed') {
      console.warn('Traffic backup:', result);
      return;
    }
    console.log('Traffic backup:', result);
  },
};
