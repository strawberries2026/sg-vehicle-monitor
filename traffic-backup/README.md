# Traffic refresh backup

This standalone Worker is ready for review. The checked-in configuration has no public URL, no cron and dispatch disabled. The GitHub schedule and app deployment are independent of this Worker.

For an approved deployment, confirm one free Cloudflare Cron Trigger is available. Store a dedicated fine-grained GitHub token as the Worker secret `GITHUB_TRAFFIC_BACKUP_TOKEN`. Scope it to `strawberries2026/sg-vehicle-monitor` with Actions read/write. The dispatch permission applies across that repository's Actions workflows. The code targets only `lta-traffic.yml` on `main`. Keep the LTA key in the existing GitHub workflow.

After approval, set `ENABLE_TRAFFIC_BACKUP` to `true` and add `*/15 * * * *` in the deployed Worker's trigger configuration. It checks both public snapshots on `main`. It dispatches only when an accepted timestamp is over 30 minutes old, run history shows no active refresh among the latest 20 runs, and no refresh finished in the last 20 minutes. The existing GitHub workflow concurrency group still serializes running refreshes if a native run arrives between the check and dispatch. The Worker makes at most one dispatch POST per check and logs outcomes without tokens.

Run `node --test traffic-backup/worker.test.mjs` from the repository root with Node 22 or newer. The tests use simulated snapshots and workflow runs. After an approved activation, verify a fresh check skips dispatch and a stale check leads to a new successful refresh with both timestamps advancing. To disable the backup, set its flag to `false` or remove its cron trigger.
