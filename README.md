# Execution Tracker

Execution Tracker keeps Today, Week, Plan, Projects, Tasks and Records in one workspace. Each invited account gets its own workspace. The guest vault and the original checklist can still run locally.

See [Strategic accountability and integration](docs/strategic-accountability.md) for the deployment audit, task transfers, external API and ChatGPT connection path.

## Architecture and privacy audit

The current public GitHub Pages site builds the root of `main`. The original checklist stores daily checks, notes and custom labels in `execution-tracker-v1` and `execution-tracker-items-v1`. The upgraded browser vault stores an AES-GCM encrypted workspace under `execution-tracker-v2-encrypted-vault`. Both use localStorage. The application has no IndexedDB database. The separate Node server uses one Basic Auth account and a local state file. The new deployment keeps its same-origin API available for old installations.

The local checkout contains ignored private plan and state files. The legacy JavaScript published by GitHub Pages included a personal relationship reference, also present in the public Git history. This release removes it from the current asset. Previously published commits, downloads and caches may retain it. The audited public branches did not include the private plan or state files. The new GitHub Actions build publishes an explicit allowlist of app assets.

The existing Hallmark12wkyr Supabase project serves an operations application with existing tables and accounts. Use a dedicated tracker project. The tracker needs separate authentication settings, and deleting a tracker account should have no effect on accounts in another app.

An account's UUID owns one Postgres workspace row. This preserves the existing planning, scoring, link and backup formats in an atomic revision. Row Level Security allows users to select their own row. A database function limits writes to the calling account and rejects stale revisions. Auth user deletion cascades to the workspace. Profile display names live in Supabase Auth. Group access can later use separate membership and explicit sharing records with their own policies.

The browser checks the cloud revision when refreshed, focused, reconnected and every 20 seconds while visible. It journals edits locally, merges independent changes, and asks which copy to use when records conflict. The service worker caches the app shell for subsequent offline launches. Private cloud drafts and cached data use account-scoped browser storage. They are readable on that browser. Supabase handles cloud data and authentication. The guest vault encrypts its state with a passphrase. The original guest checklist and downloaded backups are readable locally. A disconnected browser requires an existing session and cached workspace for offline access.

## Configure Supabase

1. Create or select a dedicated Supabase project. Check the organization’s project quota before creating it. Record its project reference, API URL and **publishable** key. Keep privileged keys in Supabase.
2. From this repository, preview and apply the migration to that dedicated project.

   ```sh
   supabase login
   supabase link --project-ref YOUR_TRACKER_PROJECT_REF
   supabase db push --dry-run
   supabase db push
   ```

3. In **Authentication → Providers → Email**, enable Email and Confirm email. Set minimum password length to 12. In **Authentication → Settings**, disable new user signups for invitation-only access. Leave anonymous users disabled.
4. Set **Authentication → URL Configuration → Site URL** to the final HTTPS app URL including its path and trailing slash. Example URLs are `https://drdonelson.github.io/12-week-tracker/` and `https://tracker.example.com/`. Use exact URLs for any additional authorized redirects. For a custom domain, Cloudflare can manage DNS and GitHub Pages can serve the frontend. A dedicated hostname gives browser storage and session tokens a separate origin from other sites hosted at sibling GitHub Pages paths.
5. In **Authentication → Email Templates**, copy [the invitation template](supabase/templates/invite.html) into Invite user and [the recovery template](supabase/templates/recovery.html) into Reset password. These emails direct people to enter a short-lived code in the app. Set Email OTP expiry to 1,800 seconds. Keep Auth rate limits enabled. Configure an existing SMTP sender in **Authentication → Email → SMTP Settings**, verify the sender domain, and disable link tracking. Supabase’s built-in sender restricts delivery to team addresses and rate-limits testing. Cabinet members can remain ordinary app users. [Supabase SMTP configuration](https://supabase.com/docs/guides/auth/auth-smtp)
6. Deploy account deletion. Set `TRACKER_APP_ORIGIN` to the frontend origin with no path and no trailing slash. For the current Pages URL it is `https://drdonelson.github.io`. The function verifies the session with Auth, checks the user's password and deletes the caller's own Auth account. Hosted Supabase provides the function's service credential.

   ```sh
   supabase secrets set TRACKER_APP_ORIGIN=https://drdonelson.github.io
   supabase functions deploy delete-tracker-account --no-verify-jwt
   ```

7. After the Pages build is live, go to **Authentication → Users → Invite user**. The recipient opens the tracker, chooses **Accept invitation**, enters their email and code, and sets a password. For recovery, choose **Request a reset code**, enter the code, then choose a new password.
8. To enable future public signup, first configure the Confirm signup email with `{{ .Token }}` and the site URL, review SMTP, rate limits and bot protection for public traffic, then enable new user signups and set `TRACKER_PUBLIC_SIGNUP=true` in the GitHub build variables. The signed-out screen then offers signup and email verification.

[Supabase authentication configuration](https://supabase.com/docs/guides/auth/general-configuration) · [Email templates](https://supabase.com/docs/guides/auth/auth-email-templates) · [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)

## Deploy to GitHub Pages

1. Under **Settings → Secrets and variables → Actions → Variables**, set `TRACKER_SUPABASE_URL` (for example `https://YOUR_PROJECT_REF.supabase.co`) and `TRACKER_SUPABASE_KEY` (the `sb_publishable_…` key). Leave `TRACKER_PUBLIC_SIGNUP` unset for the initial release.
2. Under **Settings → Pages → Build and deployment → Source**, select **GitHub Actions**. Merge the release to `main` and check the **Deploy Execution Tracker** workflow. Run it manually after changing variables. If using a custom hostname, configure it in Pages and enable HTTPS after DNS verifies.
3. In a fresh browser profile, verify the signin screen and guest tracker, confirm `private/strategic-plan.json` and `private/state.json` return 404, and confirm the sign-in screen still offers invitation and recovery. Keep the same origin through the migration or export from the old origin before switching domains.

For a guest-only rollout, set `TRACKER_GUEST_ONLY=true` and leave both Supabase variables empty. To activate cloud access, remove that flag, set both Supabase variables and rerun the workflow. The same Pages origin preserves access to the browser vault and checklist.

[GitHub Pages publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Migrate existing records

1. Sign into your own private cloud workspace on the Mac. Export any existing cloud records under **Records → Export full backup** before importing.
2. On every Safari, Mac browser profile or other device with local records, use **Records → Back up browser records** on the same site origin. Enter the existing guest vault passphrase when prompted. The download combines the vault state and original checklist archive. On a different origin, open the old tracker and use its full backup export after unlocking. For a standalone original checklist with no vault, use its raw [legacy export script](tools/legacy-browser-export.js) on the old origin. Open it locally first to inspect its behavior. The script reads the two legacy keys, downloads JSON, and does not send or delete data.
3. Store the downloaded JSON privately. In your cloud account choose **Records → Import backup**, select it, and confirm the account email in the preview. If a record differs across copies, the preview asks which version to use. Identical records are skipped and identical raw legacy snapshots share a fingerprint. Distinct raw snapshots preserve different versions of the same historical day. Plans with incompatible cycle dates or record links require manual reconciliation using the source backups.
4. A full local Node state snapshot (`private/state.json` or a configured state path) and a private plan JSON can also be imported. Start with the most complete source that includes your December 2026 sprint, long-term vision, annual plan and first 2027 cycle. Review additional copies individually. Seed files describe a plan but may predate completions and reviews stored by the app. Export all current sources before choosing between overlapping records.
5. Look for **Import verified against your cloud workspace**. On a second browser signed into the same account, check the vision and annual plan, sprint and first-cycle dates, a known daily completion, historical notes and weekly score. Export a fresh cloud backup and keep the original files, vault and legacy keys. Migration never removes the source records.

## Install and verify on iPhone

In Safari, open the final tracker URL and use **Share → Add to Home Screen → Open as Web App → Add**. Launch the icon and sign in there. Complete a tactic and wait for **Synced to private workspace**. On the Mac, focus the tracker or use **Records → Sync now** and confirm the completion. Close and reopen the app from the Home Screen and confirm that Today loads with the same account. Test offline after a successful online load. Reconnect and verify the edit on the Mac. [Apple iPhone guide](https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios)

Invite a second test account. Confirm it starts blank, can add its own plan, and neither account shows the other's records. Test recovery on both a browser and the installed app before inviting the group. Use **Account** to set a display name, sign out or delete the account. Export from Records before deleting an account if you want to keep its data. Deletion removes the live cloud account and its workspace. Guest vaults, downloaded backups, and copies on disconnected devices may still exist.

## Cost and scale

Monthly estimates assume 250 KB of workspace data per user, 10 edits on each of 22 active days, and one additional device reading each revision. Actual egress also includes initial loads and revision checks. Figures exclude SMTP and any optional domain cost.

| Active users | Workspace JSON | Estimated monthly workspace egress | Supabase estimate |
| ---: | ---: | ---: | --- |
| 1 | 0.25 MB | 0.055 GB | $0 Free |
| 10 | 2.5 MB | 0.55 GB | $0 Free |
| 50 | 12.5 MB | 2.75 GB | $0 Free at this usage |
| 100 | 25 MB | 5.5 GB | Pro from $25/month at this usage |
| 500 | 125 MB | 27.5 GB | Pro from $25/month at this usage |

Free includes 50,000 monthly active users, 500 MB database, 5 GB uncached monthly egress and a two-active-project limit. Free projects can pause after inactivity. Pro starts at $25/month and includes 8 GB database disk and 250 GB egress. Database totals include indexes, Auth data and PostgreSQL overhead. The app caps each workspace write at 4 MB, and device storage quotas can constrain offline history further. At higher usage, measure egress and document growth. Record-level reads and writes would allow devices to download only changed records. [Supabase pricing](https://supabase.com/pricing)

## Local development and existing Node installations

Use Node 24 for cloud builds. Run `npm ci` and `npm test`. For a local cloud build, run `supabase start` with Docker available, then `supabase functions serve delete-tracker-account` in a separate terminal. Set `TRACKER_SUPABASE_URL` and `TRACKER_SUPABASE_KEY` from the CLI status output (API URL and publishable key) and run `npm run build`. Serve `dist` at `http://127.0.0.1:8788/`, for example with `python3 -m http.server 8788 --bind 127.0.0.1 --directory dist`. Use the local Mailpit URL in CLI status to read codes for synthetic accounts. With both build variables unset, the build opens the local guest vault.

Existing private Node installations can continue running `TRACKER_PASSWORD=... node server.mjs` against their existing `TRACKER_DATA` and `TRACKER_SEED`. `TRACKER_USER` defaults to `tracker` and `TRACKER_PORT` to `8787`. Keep the Node process behind its same-origin HTTPS proxy for access outside loopback. [The Node restore tool](tools/restore.mjs) accepts a full backup or server snapshot when the server is stopped. It keeps the prior state file.
