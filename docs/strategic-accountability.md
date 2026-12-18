# Strategic accountability and integration

## Existing implementation audit

The public [GitHub Pages deployment](https://drdonelson.github.io/12-week-tracker/) was serving the cloud build from `main` at `397f622` when audited on December 18, 2026. GitHub Actions builds an allowlist of static assets, and the deployed configuration uses the dedicated Execution Tracker Supabase project with public signup disabled. The linked project reported the original workspace migration and the active account-deletion function. This audit used deployment metadata and repository code. It did not read live private task or clinical records.

| Capability | Before this change |
| --- | --- |
| Persistent tasks and IDs | Cycle goals, projects, tactic templates, dated occurrences and work sessions have stable IDs. The daily inbox also has IDs, scoped to its day. |
| Annual planning and cycles | Annual theme, annual objectives, commitments and cycle goals exist. Standard cycles have 84 days and cannot overlap. |
| Milestones and recurring tactics | Projects grouped tactic templates as milestones. One-time lead tactics were scored. Recurrence supports weekly, daily, biweekly, monthly and custom dates. Work sessions and lag measures are unscored. |
| Completions and scores | Occurrences stored a completion date, status and saved schedule. Weekly scores are recalculated from occurrences and scheduled forecast, including historical exclusion rules. Existing scores are reproducible from saved inputs and may change when historical occurrences are corrected. |
| Dependencies and delegation | Tactics supported one dependency, while project dependencies were free text. Occurrences supported delegation with reason and follow-up. Owner names were labels within a private account. |
| History | Occurrences captured selected status and reason changes. Field edits and standalone work did not have a general change log. |
| Auth and persistence | Confirmed Supabase Auth sessions use one schema-2 JSONB workspace per user. Owner RLS governs reads and a revision-checked RPC governs writes. Browser drafts sync on focus, reconnect and a visible-page poll. Guest storage remains an encrypted vault, and older Node installations use Basic Auth and a local JSON file. |
| External access | The app's session API and the Node whole-state endpoint were designed for the app. A task-scoped external credential and synchronization format were absent. |

## Data and score behavior

`Tasks` is the home for one-time strategic work. Each record has an ID, title, optional cycle goal, annual objective and project, workstream, owner, priority, due date, effort in minutes, completion criteria, status, UTC completion timestamp, notes, blocker, dependency IDs and external reference. A task can exist outside a cycle. Project milestones created through **Add milestone** use the same records and appear in Projects. Add an intentional, scored commitment through **Add scored tactic** or the existing tactic editor. Keep using the dated occurrence for each recurrence.

New task states are **Not started**, **In progress**, **Waiting on others**, **Blocked**, **Complete** and **Deferred**. Blocked requires a description. Dependencies between strategic tasks must exist and form an acyclic graph. Complete dependencies before recording completion. An owner field records responsibility. Account ownership still governs access. Use an opaque source identifier such as `planning:2026-closeout` when linking another system. A nonempty external reference is unique among strategic tasks.

The task record lives in the existing `tactics` map with `measure: "task"`. Only existing scored occurrences and lead-measure forecasts feed the score. Existing one-time scored tactics, saved schedules, exclusions and legacy dates are preserved. New completion events carry UTC timestamps. The application cannot infer a timestamp for an old date-only completion. For a clinical review commitment, schedule one 30-minute weekly lead tactic and record the session against its dated occurrence. Keep clinical review units and approvals in Hallmark OS.

The migration extends the existing compare-and-swap RPC to the platform's server-side service role. It makes no changes to existing rows. Task history and retry receipts live with their records in a single atomic workspace commit, alongside the existing occurrence history. Browser edits, imports and API writes use a shared validation path. The workspace's 4 MB limit includes history. This history supports accountability and retry detection. A full backup restore or explicit conflict resolution can replace a record and its history. It is not a compliance-grade, separately retained audit ledger.

## Interim file workflow

1. In **Tasks**, choose **Export task snapshot**. The export includes outstanding tasks with IDs and versions, goal and project IDs, priorities and the weekly score. It contains private notes and ownership data, so share only what you intend to send to an assistant.
2. Give ChatGPT that snapshot and your progress notes. Ask it to return a JSON file in the change format below. Keep existing task IDs and copy their `version` into `expectedVersion`. Ask the assistant to use `note` to append progress and to propose `action: "complete"` only when you explicitly report completion.
3. Select **Preview task updates**, upload the file and review the field changes, due dates and scored-tactic labels. Cancel or apply the batch. For cloud workspaces, confirm the app shows **Synced to private workspace**. A stale task requires a new export and a newly reviewed proposal. An identical successfully applied operation can be retried using the same operation ID.
4. The task snapshot is for assistant handoff. Continue using **Records → Export full backup** for archival or migration.

A change file has one to 50 operations and at most one operation per task. Files are limited to 128 KB. One invalid operation rejects the entire batch. The examples show independent operations against two records. Replace the sample occurrence ID and version with values from your export.

```json
{
  "format": "execution-tracker-task-changes",
  "version": 1,
  "operations": [
    {
      "operationId": "create-2026-closeout-v1",
      "taskId": "2026-closeout",
      "action": "create",
      "fields": {
        "title": "File year-end closeout memo",
        "kind": "milestone",
        "workstream": "Annual closeout",
        "owner": "Me",
        "priority": "must",
        "dueDate": "2026-12-31",
        "minutes": 45,
        "criteria": "Memo filed and next-year carryovers listed",
        "external": "planning:2026-closeout"
      }
    },
    {
      "operationId": "record-clinical-session-2026-12-17",
      "taskId": "example-tactic@2026-12-17",
      "expectedVersion": "initial",
      "action": "complete",
      "reason": "I completed the scheduled 30-minute review session."
    }
  ]
}
```

| Operation | Contract |
| --- | --- |
| `create` | Supply a new `taskId`, unique `operationId` and `fields.title`. New tasks are unscored. Supply `kind: "milestone"` for a milestone. |
| `update` | Supply exact `expectedVersion` and a `fields` patch or a top-level `note`. Unscored task fields include `title`, `kind`, `goalId`, `objectiveId`, `projectId`, `workstream`, `owner`, `priority`, `dueDate`, `minutes`, `criteria`, `status`, `notes`, `blocker`, `dependencies` and `external`. An empty string clears optional string values. `notes` replaces the notes body, and `note` appends to it. |
| `complete` | Supply exact `expectedVersion` and a top-level `reason` with completion evidence. An optional top-level `note` appends context. Completion assigns server or browser time and cannot be set through a generic patch. |

Status values are `not_started`, `in_progress`, `waiting`, `blocked`, `complete` and `deferred`. Priorities are `must`, `should` and `defer`. Dates are `YYYY-MM-DD`. Dependency IDs reference strategic tasks. Stable IDs for new tasks and operations use letters, digits, underscores and hyphens, with a leading letter or digit. Use a new operation ID for each different request. Scored occurrences support status, owner, priority, effort, criteria, blocker, notes, completion and rescheduling. Send their due-date change by itself with a reason. The original occurrence and replacement stay linked and the established scoring rules apply. The API and file importer require the scored occurrence to be due or past due before completing it.

## External API

The Supabase Edge Function is the HTTPS boundary. Its base URL after deployment is `https://PROJECT_REF.supabase.co/functions/v1/tracker-integration/v1`. Supply the owner-scoped tracker credential as `Authorization: Bearer ...`. Keep the token in the trusted client or MCP bridge's secret store. The API stores only its SHA-256 digest, label, expiry, scopes and bound owner UUID in Edge secrets. The Supabase service role stays in the Edge Function. The request cannot select an owner. The same revision check used by the browser rejects concurrent writes.

| Request | Scope | Result |
| --- | --- | --- |
| `GET /priorities` | `read` | Today's explicit priorities or suggested due tasks, using the configured time zone. |
| `GET /tasks?offset=0&limit=25` | `read` | Open strategic tasks, unresolved saved past scored occurrences, and open scored occurrences in the current week. |
| `GET /tasks/{id}` | `read` | Latest record and version, including completed records by ID. |
| `GET /tasks/{id}/history?offset=0&limit=25` | `read` | Change events, actors, dates, field deltas and structured operation details. |
| `GET /weekly-score?date=YYYY-MM-DD` | `read` | Score for the Monday–Sunday week containing that date. Defaults to the current week. |
| `POST /preview` | `write` | Change file JSON in the request body. Validates and returns before/after data without saving. |
| `POST /changes` | `write` | JSON body `{"approved":true,"changeSet":{...}}`. Applies atomically. |
| `GET /clinical-summary` | `clinical-summary:read` | Aggregate data from Hallmark OS when configured for this owner. |

Paginated responses contain `items` and `nextOffset`; limit is 1–100. A write client previews, presents the exact changes to the owner, obtains approval and then sends the same change set with `approved: true`. The approval flag expresses the trusted client's confirmation. Possession of a write token authorizes writes, so give untrusted assistants the file workflow or a read-only bridge. On `409`, retrieve the affected task and review the new state. On an ambiguous timeout, retry the same document and IDs. A successful replay adds no new event. Invalid or expired credentials return `401`, missing scopes return `403`, and invalid changes usually return `400`.

### Enable the API

1. On the dedicated tracker project, confirm the intended tracker account's UUID in Supabase Auth. Use a distinct credential per external client. Generate a 32-byte random hex value, prefix it with `etr_`, and hash the full prefixed value with SHA-256. Keep the raw credential in the integration client secret store.
2. Put the following values in a private environment file outside the checkout. Upload with `supabase secrets set --env-file /private/path/tracker-integration.env --project-ref PROJECT_REF`. Start with a credential that has only `read`. Add a separate `write` credential for an approved workflow. To revoke a credential, remove its entry from the secret and verify it returns `401`.
3. Apply `supabase db push` from the checkout linked to the tracker project. Deploy `supabase functions deploy tracker-integration --project-ref PROJECT_REF`. The function requires its own authentication because these tracker credentials aren't Supabase JWTs. Release the Pages frontend using the existing workflow.
4. Verify the priorities and score with the read credential. Test preview, apply, resubmit the same operation and read history using a test account. Confirm a read-only credential receives `403` for writes and test a stale version. Consult the platform configuration guide for Edge authentication behavior. [Supabase Edge Function authentication](https://supabase.com/docs/guides/functions/auth-headers)

```dotenv
TRACKER_INTEGRATION_TIME_ZONE=America/Chicago
TRACKER_INTEGRATION_CREDENTIALS=[{"name":"assistant-read","owner":"OWNER_UUID","sha256":"FULL_TOKEN_SHA256_HEX","expiresAt":"2027-01-18T00:00:00Z","scopes":["read"]}]
```

### Connect ChatGPT when an MCP bridge is available

Use a private, OAuth-authenticated MCP server as a thin adapter to this API. Map the OAuth subject to the intended tracker account on the server. Keep the tracker bearer credential behind the adapter. Publish OAuth discovery and protected-resource metadata and verify access token signature, issuer, audience, expiry and tool-level scopes on every request. Expose priorities, task search, weekly score, history and preview first. Add a consequential apply tool only with an owner approval flow that binds the approval to the exact preview. A public HTTPS MCP endpoint or supported Secure MCP Tunnel is required. ChatGPT does not accept this tracker's raw bearer credential as custom MCP authentication. [OpenAI MCP authentication](https://developers.openai.com/plugins/build/auth)

On ChatGPT web, in a workspace that supports full custom MCP, go to **Plugins → + → Add custom MCP server**. Enter the bridge's HTTPS MCP URL or select its tunnel, select OAuth, authorize your tracker identity and review the discovered tools. Test read and preview tools before enabling writes. Once the workspace approves the connection, select the plugin in a chat and verify that it can retrieve the intended priorities and score. Custom MCP access depends on plan and workspace permissions. OpenAI's current Help Center lists Business and Enterprise/Edu for full custom MCP and the standard custom GPT retirement date has passed. [Connect a custom MCP server](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) · [Custom GPT retirement](https://help.openai.com/en/articles/20001519-custom-gpt-retirement-and-migration-faq)

### Hallmark OS

The optional adapter makes a server-side GET to one configured HTTPS summary endpoint for one tracker account. Configure `TRACKER_HALLMARK_OWNER`, `TRACKER_HALLMARK_SUMMARY_URL` and `TRACKER_HALLMARK_READ_TOKEN` together when Hallmark OS publishes a contract. The adapter expects JSON with `asOf` (YYYY-MM-DD), `total`, `reviewed` and `approved` (nonnegative aggregate counts, with approved ≤ reviewed ≤ total). It returns those fields and the source name. Upstream detail fields are dropped. The integration exposes no clinical mutation or approval operation, and the summary does not contribute to scoring.

## Verification and remaining rollout

- Run `npm test` and `npm run build`. The tests cover historical score preservation, unscored isolation, version checks, explicit completion, dependency validation, atomic batches, replay, owner scopes and the aggregate-only Hallmark adapter.
- A local browser smoke test exercised task creation, export, preview, apply, replay, completion and reload. A local HTTP smoke test exercised the Edge entrypoint with PostgREST and PostgreSQL. SQL checks covered anonymous access, owner isolation and failed stale writes.
- The transfer workflow is available in the built tracker for guest, cloud and older Node installations. The external API targets cloud workspaces.
- The audit did not confirm a Hallmark OS summary endpoint or credentials. Its adapter remains opt-in. The OAuth MCP bridge and ChatGPT workspace connection are pending. Use the file transfer until they are available.
- Existing quick captures, work sessions, strategic plan records and lag measures retain their own workflows. The task API handles strategic task records and dated scored occurrences. It does not provision accounts or edit recurrence templates or plan structure.
- The production rollout requires deployment of the migration and Edge Function and issuance of a scoped credential for the intended tracker account. The production data and configuration were not modified as part of this implementation.
- Before creating strategic tasks after rollout, let open tracker tabs finish syncing, then close and reopen them so the service worker activates the updated app. Older app builds predate the strategic task record type.
