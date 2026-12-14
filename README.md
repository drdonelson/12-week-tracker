# Execution Tracker

A single-user extension of the original daily checklist. The new workspace adds Today, Week, Plan, Projects, and Records. On the [live GitHub Pages tracker](https://drdonelson.github.io/12-week-tracker/), the original checklist is available from **Open original tracker**. On a private Node installation it is at `/legacy.html`.

## Audit and implementation plan

The original repository shipped three static files. The configured GitHub Pages site builds the root of `main` and is public. The original app has no sign-in, server database, or device sync. Its daily checks and win/friction notes are stored in `execution-tracker-v1`. Custom checklist labels are stored in `execution-tracker-items-v1`. Daily and weekly scores, recent entries, streaks, perfect days, and completion rates are calculated in the browser. There were no structured goals or execution cycles.

The original app restored a synthetic check-in in the same browser profile after a full close and reopen. An independent profile showed an empty checklist. The original app sorts history and redraws the scoreboard while notes are typed, and a browser storage write failure can interrupt a save without a recovery prompt. Local data is tied to the browser profile and site origin. The app does not have stored historical label revisions.

The upgrade keeps the original checklist and keys and adds dated commitments and strategic planning. The live Pages version uses an encrypted browser vault. A separate private Node installation can provide authenticated device sync. The personal plan lives in the excluded `private/strategic-plan.json` file and is delivered separately from the public source and deployed assets.

## Use the live tracker

Open the existing tracker URL on the browser where you already use it. Choose **Create vault**, set a passphrase, then choose **Import private plan** and select the private plan JSON supplied separately. You can move the file to your phone with a private transfer method of your choice. The page reads the selected file in the browser without uploading it. Keep your passphrase and a private backup. The upgraded records are encrypted at rest in that browser, and unlocking requires the passphrase after a reload or fresh browser session.

The live site uses browser-local storage. The original daily entries and settings remain in their original keys and are copied into the vault after it opens. The original checklist stays available while the vault is locked. To move the upgraded plan and records to another browser, use **Records → Export full backup**, then **Import backup** in a fresh vault on the other device. Backup files are readable JSON. For automatic sync, use the private server installation below.

## Run locally

Use Node.js 22 or newer. The server uses only Node built-ins.

```sh
umask 077
mkdir -p private
test -s private/local-password || openssl rand -hex 24 > private/local-password
TRACKER_PASSWORD="$(cat private/local-password)" node server.mjs
```

Open [the local tracker](http://127.0.0.1:8787). Sign in as `tracker` with the password in `private/local-password`. The first start reads `private/strategic-plan.json` and creates `private/state.json`. Subsequent starts use the saved state. Restarting or changing the seed does not reset live data. Keep the seed when transferring a fresh install. To transfer a populated install, use its current state file or restore a full backup.

## Private phone access and deployment

1. Run one tracker process on a trusted, always-on host with a persistent, access-controlled data directory. Copy the app and the private seed to that host through your private file transfer process. Use the host’s service manager to restart the process after reboot. Keep private files outside public document roots.
2. Set `TRACKER_PASSWORD` to a strong unique password through the service manager's secret or environment configuration. `TRACKER_USER` defaults to `tracker`. Set `TRACKER_DATA` to the persistent state file path and `TRACKER_SEED` if the seed is stored separately. The defaults are under `private/`. The process binds to `127.0.0.1` and uses port `8787` unless `TRACKER_PORT` is set.
3. Use an HTTPS reverse proxy on the same host. Set `TRACKER_ORIGIN` to the exact HTTPS origin, without a trailing slash. For example, use your domain in place of the hostname below. Point its DNS at the host as required by your proxy and forward both the app and API to the Node process. [Caddy reverse-proxy configuration](https://caddyserver.com/docs/quick-starts/reverse-proxy), [Caddy HTTPS prerequisites](https://caddyserver.com/docs/automatic-https).
4. Open the HTTPS URL on both devices. A change should show **Saved to private server** and appear after refreshing or revisiting the other device. Confirm that opening the URL signed out asks for credentials and that `/private/strategic-plan.json` returns 404 after sign-in.

```caddyfile
tracker.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

This is an alternate deployment for automatic cross-device sync. The private server serves app assets, APIs, and seed-derived content from one authenticated origin. Both deployments load assets from the app's own origin. Backups and cached drafts contain private data. Use a trusted device and keep copies in private storage.

## Migrate existing history

**Same origin and browser profile.** Open the upgraded tracker. It takes an exact snapshot of both legacy storage values when present and saves it in the browser vault or the private sync server, depending on the deployment. The original keys remain available to the original tracker. Distinct historical entries from multiple imported copies can coexist, including different versions of the same date.

**Different origin or device.** The private app cannot read storage owned by the public legacy site. Export from every browser profile that has genuine legacy history, while on its original tracker URL. Paste the contents of [the local export script](tools/legacy-browser-export.js) into that page’s browser developer console and run it. The script reads the two tracker keys on that origin and downloads a JSON file. It makes no network calls or storage changes. On an iPhone, use Web Inspector linked to a trusted Mac, or use a Safari bookmarklet with the same script on the original site. To prepare the bookmarklet on the Mac, run the following from this directory, save any bookmark on the phone, and edit its address to this single line.

```sh
{ printf 'javascript:'; tr '\n' ' ' < tools/legacy-browser-export.js; } | pbcopy
```

Open **Records → Import legacy archive** on the private tracker and select the downloaded file. Check a known historical date, its notes, and its daily score before putting aside the legacy site. The original checklist counted five items with a Sunday-start weekly view. Legacy daily scores and raw records are exported together. New execution scores use Monday-start weeks and dated commitments.

## How scoring and scheduling work

- The closeout is an 18-day sprint with three separate weekly reviews. Cycle 1 has detailed tactics. Cycles 2–4 are dated shells, with open review weeks between cycles. Seed due dates, effort estimates, capacity blocks, and shared commitments are editable. January’s First Friday falls before Cycle 1, so its provisional in-cycle meeting is January 8.
- A scored lead tactic produces one occurrence per scheduled date. Monthly and alternate-week tactics count only on their dates. Unscheduled habits, captured tasks, project work sessions, supporting initiatives, and lag measures stay outside the weekly denominator. A scheduled lead work-session tactic can still count independently of its child sessions.
- The weekly score is completed divided by scheduled, with an 85% target. A documented exception excludes that occurrence. Moving, carrying, delegating, or deferring an already-missed occurrence retains the original miss. The change history records the disposition and reason. Use the occurrence editor for personal completion criteria, time, evidence, external outcomes, and follow-up.
- The tracker saves snapshots of dated commitments. Use **Details** to update an existing commitment, and **Edit tactic** to change the future schedule. Projects hold milestones and work sessions with separate saved notes, links, estimated and actual time, and next actions.
- The capacity view shows editable recurring and one-time time blocks. Add all-day protection for vacation or other dates with a 00:00 to 24:00 protected block. Dated tactic suggestions do not create calendar events or time-of-day appointments. Scenario B requires explicit confirmation of funding approval and the practice’s financial capacity.

## Persistence, backup, and rollback

On the Node deployment, the version 2 JSON state file holds the strategy, dated commitments, completion records, schedules, and imported legacy snapshots. The server checks write revisions and replaces the state file atomically. It keeps the preceding confirmed revision at `state.json.previous`. In server mode, the browser holds a local confirmed copy and a draft while sending edits. Independent record edits merge. If two devices change the same field or otherwise conflict, the tracker offers a choice and lets you export the local copy before resolving it.

**Records → Export full backup** produces JSON with the plan, reviews, raw historical data, and scores. **Export score CSV** produces the new weekly score history. **Plan → Export cycle** produces that cycle’s goals, tactic occurrences, sessions, scores, and reviews. Keep dated private backups outside the application directory.

To restore a complete backup or prior server snapshot, first export any pending browser drafts for safekeeping and stop the tracker process. Run the following with the same `TRACKER_DATA` used by your service. The restore validates the schema, preserves a pre-restore file beside the live state and writes a fresh revision. Then restart the process and verify the restore in a fresh browser profile before reconnecting profiles with pending drafts.

```sh
node tools/restore.mjs --server-is-stopped /private/path/execution-tracker-backup.json
```

For an application rollback, redeploy the prior code release separately from the version 2 data directory. The original static release consists of `index.html`, `styles.css` and `app.js` at commit `a0da221`. Use its original origin for access to browser-local history. Save the version 2 data directory and exports to resume later. Opening `/legacy.html` on the upgraded app is also available for same-origin legacy check-ins.

## Verification and limits

Run `node --test` for the scheduling, score history, carry-forward, capacity, and merge tests. The browser vault and Node deployment were exercised in iPhone-sized Playwright WebKit sessions. The Node mode is designed for one account and one server process. Both modes require a reachable host for a cold page load. An open Node-mode page can keep a local draft while disconnected. An open browser-mode page can keep saving locally. Physical-iPhone Safari and a human-timed review still need verification.
