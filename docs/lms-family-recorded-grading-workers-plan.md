# Assigned grading workflows and named Chrome-window workers

The owner revised the plan on 2026-12-06 to require explicit assignments and
named instances. Independent review checked this revision against the table,
the Chrome companion and the limits of its open-attempt watcher.
The live Strayer prerequisite passed
and independent test-contract authoring and first-slice scoping started on
2026-12-06. No institution monitor, recording upload or database change is
created by this document. Owner: main coordinator. Backlog item:
`LMS-FAMILY-RECORDED-GRADING-WORKERS`. The durable ID and document path are
retained for continuity; their historical family wording does not define the
current behavior.

## Outcome and first-follow-up order

Leverage claim: an instructor teaches a grading loop once in Workflow from a Recording and
explicitly assigns that reference to compatible institutions individually or
in bulk. They create arbitrary named worker instances for each assigned
workflow/institution, each bound to a Chrome window they select. Concurrent
instances watch their selected scopes for new attempts, prepare evidence-backed
grading drafts, and wait when there is no work. Today the
instructor must reopen the LMS, find each attempt and replay the workflow.
Removing the saved reference, institution binding or durable attempt ledger
would restore that repeated work; a chat alone does not supply those controls.

Keep recording, original playback/download, workflow editing, institution
availability, worker controls and run history in the Workflow from a Recording
tab under Automate. The December 6 navigation refinement gives this workflow
its own `automateView=recording` destination; existing Workflows bookmarks
continue to open the workflow builder.
Saving a workflow adds it to the owner's library. Individual assignment and
bulk assignment apply only to the institutions explicitly selected. Matching
LMS metadata establishes compatibility, never an assignment. New institutions
remain unassigned until selected by the user. Assignment does not create or
start an instance. There is no one-worker-per-institution or per-workflow cap.

Manage these objects in a table similar to recording history in the recording
workflow tab. Parent workflow rows show title/version, original recording,
explicit institution assignments and assignment actions. Expand a parent to
its child named-instance rows, with institution, course/queue scope, selected
Chrome window, current status/reason, last/next check and scoped action columns.
Workflow actions and instance actions operate only on their labeled row; bulk
assignment selects institutions, while bulk instance controls select instances.
Preserve table headers, keyboard navigation, clear expanded state, focus after
creation/deletion and readable narrow layouts. An empty parent exposes Assign
or Add instance rather than inventing a running child. Match the established
recording-history table's visual and interaction patterns using MUI and Grid
for surrounding layout, retaining native table semantics.

The December 6 refinement adds a By workflow / By institution table toggle
and an institution selector on each child. Both views address the same child
ID, controls and thumbnail; grouping must not duplicate an instance or mix its
window with another child. The selector offers only explicitly assigned,
currently owned institutions. Uploaded institution logos are bounded raster
icons stored on the owner's directory profile and shown beside institution
labels; absent or invalid icons fall back to text. Logo replacement uses its
own profile revision and must not modify other owners or other institutions.
An idle child may change schools, including
after opening a dedicated preview. The atomic change checks the previous
institution, window, dedicated session and institution revision, then clears
the window association and increments the revision. The real Chrome window
stays open. A child with an execution binding retains its original school;
the instructor creates another instance for a different school.

An explicit Disconnect preview action recovers an idle dedicated association
after a closed window or browser restart. It checks the same institution,
window, dedicated session and revision, clears only the saved association and
advances the scope revision. Existing Chrome browsing stays open; Open then
creates a new dedicated window. Manual windows and execution bindings cannot
be disconnected through this preview action. Nothing is silently adopted or
disconnected when numeric Chrome window IDs are reused.

A saved workflow URL opens an actual dedicated normal Chrome window for the
selected child. Two children using the same URL and school still get distinct
windows. Current thumbnails belong only to child rows and remain ephemeral;
clicking one focuses that child's window without running grading. School
changes invalidate old previews and delayed window claims, including A to B
to A changes. Same-origin navigation may update the thumbnail to the current
page; another active tab, a moved tab, cross-origin navigation, account changes
or an asynchronous scope change must discard pixels and show a blocked or
permission-required state. Optional Chrome capture consent is explicit.
Acceptance checks the school selector and both grouping modes preserve the
correct child, plus two actual windows, current-frame refresh, focus, denied
consent, stale-account races and zero grade/post actions in isolated Chromium.
The temporary external smoke fixture is validation support, not evidence that
this candidate has passed production or signed-in browser gates.

This is the **first follow-up after the live Strayer verification**, before
unrelated backlog work. The coordinator reported that prerequisite
`STRAYER-RECORDED-GRADING-LIVE-VERIFICATION` passed on 2026-12-06 with companion
1.1.2, using a different real Week 8 attempt. The authorized live browser
inspection found five correct answers and initially empty rubric and draft;
the replay selected Exemplary for five points from that report evidence. The
existing Generate Feedback control then populated fresh feedback, and the
operator stopped before posting. The coordinator reported 82 words in the
fresh draft; this document preserves that operator observation and does not
claim an independently rerun word-count command. No student text or identifiers
are copied into this plan. The earlier identity-check halt remains a failed
first attempt, resolved by remediation and the subsequent successful live run.

This evidence closes only the existing Strayer replay prerequisite. It does
not establish explicit assignments, named instances, original retention, monitoring,
cross-institution isolation, restart recovery or other LMS compatibility. The
closed prerequisite row was removed from the backlog under its existing
no-done-row convention. Its full live evidence remains the coordinator's
browser activity; the facts above are the durable scoped handoff.

The first follow-up activity started immediately: the coordinator dispatched
independent acceptance/test-contract authoring while this seat reconciled the
queue and first implementation slice. Proceed with that activity without
another user approval dependency. Integrate the accepted test contract and
exact feature closure command when available; do not invent a green command
from the documentation checks.

The active slice replaced the earlier matching-only prototype with
`src/lib/recorded-workflow-manager.ts`, its storage module, the authenticated
`src/app/api/recorded-grading-workflows/route.ts` and management components in
`src/app/components/recording-workflows/`. Independent executable tests sit beside
the domain, storage and route. They exercise explicit assignment, instance
independence, owner/source isolation and revision conflicts, not live browser
behavior or hosted storage policies. The matching-only files are superseded.
Work is on `feat/institution-grading-workflow-library`, separate from the
verified Strayer release.
Keep the parent backlog item's `verify: null` until whole-feature acceptance
has a real executable contract.

The durable queue is `docs/backlog.yml`; `docs/BACKLOG.md` is its generated
view. The fulfilled prerequisite is removed from `blocked_by`. The selector in
`src/tools/backlog/next.ts` sorts scoped actionable IDs lexically, so moving a
YAML row does not enforce this priority. The coordinator continues this exact
item explicitly, carrying this plan and the live evidence into the configured
native loop when available, before automatic unrelated
selection. No native supervisor store or routing grant was identified for this
activity; this document does not claim one was created or that a worker is
already scheduled. The row remains unscoped until an independent test author
supplies an executable, failure-sensitive feature closure command. Do not use
the documentation gate as a substitute for feature verification.

## Existing seams and limits

### Current candidate versus the target plan

Source inspection of the active candidate finds an authenticated saved workflow
manager, explicit individual/bulk assignments, multiple named instances with
selected Chrome windows, original-recording linkage and parent/child table
controls. Its companion adds a narrowly scoped **Watch open attempts** mode for
Strayer: browser alarms inspect already open supported tabs in the explicitly
selected window, course and assignment, require ungraded evidence, skip prior
observed revisions and prepare unposted rubric/feedback. This is automatic
observation of open attempts, not LMS queue discovery or navigation. Ordinary
Run remains an explicitly selected single-attempt action.

This is implementation-source evidence only. The current companion persists
watch state in Chrome session storage; it does not establish durable recovery
across a full browser restart or cross-installation leases/deduplication. Wider
pending-work discovery, complete course inventories/cursors, Blackboard and
Brightspace adapters, robust revision identity, cross-installation fencing,
full recording cleanup/version lifecycle and the complete diagnostics/export
contract below remain acceptance work. The target plan also calls for explicit
LMS compatibility metadata and account binding beyond merely matching an origin;
those claims require their own implemented guards and evidence.

No new authenticated production manager or watch result is recorded here.
Production delivery remains pending the coordinator's required tests,
independent review, exact-source publication/deployment checks and authorized
browser verification. The prior live companion 1.1.2 replay proves only the
prerequisite described above. Do not report the newer candidate as live merely
because its source, manifest or packaged ZIP exists.

The reuse survey below records the pre-change baseline unless a row explicitly
describes the 1.2.0 candidate. Current candidate behavior is summarized above.

| Existing seam | Reuse and required change |
|---|---|
| `src/app/components/RecordingWorkflowTab.tsx`, `RecordingWorkflowCompanion.tsx`, `RecordingWorkflowEditor.tsx` | The pre-change companion sampled local frames and downloaded recipe JSON without original-recording persistence or explicit assignments. The candidate uses a dedicated owner-keyed tab under Automate, retains the editor and adds the manager's save/restore, assignment and named-instance controls described above. |
| `src/lib/recording-workflow.ts`, `src/app/api/recording-workflow/route.ts` | Reuse validated recipe steps and the report-backed rubric/final Generate Feedback boundary. Add a versioned envelope outside the existing strict recipe parser. |
| `src/lib/recording-files.ts` | Existing private recording metadata/object persistence and workflow references are the starting point. Prove owner access, upload compensation and deletion semantics before reuse; current best-effort object removal is insufficient for durable cleanup. |
| `src/lib/workflow-defs.ts`, `src/lib/workflows/types.ts` | Existing owner-scoped custom definitions provide library integration. Recorded browser recipes need an explicit supported type/version rather than being coerced into unrelated step types. |
| `src/lib/institution-directory.ts`, `institution-directory-storage.ts`, `institutions.ts`, `institution-removal.ts` | Use owner-scoped directory LMS metadata, reconciled with legacy institutions. Canonical families already include Canvas, Blackboard and Brightspace. Acronyms are mutable/display identities, not safe global worker IDs. Existing removal hides legacy data; preserve that behavior. |
| `tools/strayer-companion/worker.js`, `manifest.json`, `tools/strayer-companion.test.mjs` | The pre-change extension allowed Strayer Canvas and its report origin. The 1.2.0 candidate retains those hosts and adds `https://teaching-assistant-pi.vercel.app/*` for authenticated scope probes, plus alarm permission and open-attempt watching. These permissions are confirmed in the candidate manifest, not evidence of live deployment. General queue monitoring still requires verified adapters and durable scheduling. |
| `src/lib/workflow-schedules.ts`, `workflow-triggers.ts`, `workflow-trigger-runner.ts`, `workflow-runs.ts` | Reuse status/history, claim concepts and diagnostics where compatible. Headless server execution cannot access the user's browser login. Do not label this browser worker headless-safe or route it through an API-backed trigger by accident. |

This is source inspection, not proof of live institution inventory, saved
recordings, LMS access, storage policy or production scheduling.

## Data, ownership and lifecycle

Persist one owner-scoped reusable workflow, with immutable version records:
workflow ID, owner ID, canonical LMS family, supported adapter/UI variants,
title, validated recipe, schema version, recipe digest, original recording ID
and digest, reviewed frame/time references, creation time and review status.
Editing creates a new version. Original bytes remain retrievable; deriving
frames, redacting a copy or changing steps never overwrites them. Recordings
may contain student information: store privately, do not put them in recipe
JSON or ordinary logs, and preserve the existing frame-selection/review step
before sending frames to a model. Saving alone sends no recording to a model.

Persist an explicit owner-scoped assignment edge from workflow to stable
institution ID. Individual and bulk actions use the same authorization and
compatibility validation. Bulk selection is a finite snapshot, not a rule for
future institutions. Report success, already assigned and specific refusal for
each selected target; retain failed selections for correction/retry. Repeated
assignment is idempotent and never duplicates media. Unknown LMS values,
incompatible families and unsupported variants cannot be assigned for execution.
Changes to institution LMS metadata revalidate and suspend incompatible existing
assignments rather than changing the workflow. Removing an assignment stops its
dependent instances and preserves sources, historical runs and instructor drafts.

Instances reference assignment ID, workflow version and digest explicitly.
There may be any number of named instances for the same workflow/institution;
each has a unique stable instance ID independent of its editable name. Renaming
does not recreate work or affect identity. Duplicating an instance creates a new
stopped instance requiring its own explicit Chrome window selection and scope
review. Runs pin a version and digest. Reviewed updates may be adopted only
between attempts with visible version selection, preserving older provenance.
Never silently switch an instance's workflow, institution, account or window.

Persist separate assignment, instance binding, instance desired/observed state,
shared attempt ledger and per-instance/course discovery cursor. Use a stable owner-scoped institution
identity with an explicit mapping for legacy acronyms; validate uniqueness and
rename/re-add behavior before migration. A binding includes owner, institution,
LMS family/variant, exact LMS origin, permitted course and assignment/queue scope,
LMS account identity, selected Chrome window ID, browser installation/profile
identity and binding revision. Window/tab/frame/document IDs are expiring runtime
evidence, not permanent identity. Credentials, cookies,
MFA values and authentication tokens stay in the browser, never these records.

Use private owner-prefixed object keys and owner-checked metadata references.
Upload to a pending object, verify content type/size/digest and complete the
metadata/version linkage before exposing Saved. Failed uploads or metadata
writes remain recoverable and enter a durable orphan-cleanup queue. Retention:
keep originals and recipe versions until explicit deletion; keep durable attempt
identity/outcome records while monitoring can revisit those attempts. Bound
temporary frames and operational logs by a documented retention policy, and
expose retained storage and cleanup failures to the owner.

Deleting a workflow first disables dependent workers and revokes leases, then
offers archive or explicit permanent deletion with affected versions/runs shown.
Never delete a shared original still referenced by another retained version.
Deletion is retryable and reports pending object cleanup; revoked signed links
and inaccessible metadata cannot be reported as proof of physical deletion.
Institution removal stops all its instances and invalidates bindings but
preserves library sources, historical assignments and legacy course data.
Re-adding requires explicit assignment and fresh window/account binding.
Account deletion/revocation stops dispatch and uses the same durable cleanup
path. A storage outage cannot fall back to unscoped local persistence.

## Browser binding and authority

The recording workflow tab exposes explicit Assign and Bulk assign controls, followed by Add
instance on an assigned workflow/institution. Each instance has a user-visible
name, selected Chrome window, verified LMS account/origin, course/queue scope,
recipe version and draft-only outcome. Select the exact window from the current
Chrome inventory; do not infer one from the focused tab, title or institution
alone. Show the selected window and the verified account/scope before Start.
Permit concurrent named instances for the same workflow/institution and across
multiple windows. Start selected, Pause selected and Stop selected operate on
existing explicitly selected instances; they do not create implicit instances.
Each instance exposes Start, Pause, Resume, Stop, Rename and Delete. Deletion
stops and fences that instance before removing its configuration; history stays.

Verify the binding at discovery, before opening an attempt, before filling a
rubric, before Generate Feedback and before settling the result. Require the
current owner, explicit assignment, instance ID, Chrome installation/profile and
selected window, LMS account, origin, course/queue scope, assignment,
submission/attempt, document and allowed report frame to match. Require the
controlled tab to remain in the selected window, including after navigation or
a tab move. Same-host institutions, multiple windows, multiple tabs and account
switching are supported only with verified binding. Chrome windows in one
profile may share cookies: a different window does not prove a different account.
SSO redirects, logout, changed account, unknown course, cross-origin preview,
missing attempt identity or a reused/moved tab moves the instance to Needs
attention. A closed or unavailable selected window produces Waiting for window;
never substitute another window. A restarted Chrome window with a reused ID is
not the old binding: require explicit rebinding when continuity cannot be proven.
Login and MFA remain manual. Resume revalidates everything; it never reuses an
old continuation token after navigation or a binding revision.

The recording is reference material, not authority to run arbitrary clicks.
Use allowlisted semantic operations and the current attempt's actual rubric,
report, submission and assignment instructions. Ignore instructions embedded
in student work or recorded page content. Missing, contradictory or unreadable
evidence holds that attempt for instructor review without inventing a score.
Manual recipe steps pause the affected attempt with an actionable reason.

Initial scope ends at an unposted draft. On Strayer, use the existing Generate
Feedback control and prove a newly produced draft for the current attempt.
Do not call a Strayer API, use hidden endpoints, intercept authentication or
build an alternative grading service. No posting, submission, publication or
student message action is included. Future posting would require a separate
authorized scope and cannot inherit permission from this monitoring plan.

## Concurrent instances, shared attempt claims and recovery

Each named instance has one fenced runtime lease keyed by `(owner, instanceId)`
across processes and installations, not by institution or workflow. Any number
of distinct instances may be active concurrently. Claim and renew atomically
with a monotonic fencing token and expiry. A separate atomic attempt claim in
the authoritative shared ledger prevents two instances from grading the same
attempt/revision, even when their scopes, recipes or Chrome windows differ.
Every dispatch, browser mutation and settlement checks desired state, assignment,
binding revision, instance lease and attempt-claim fencing tokens. Expired
workers cannot act after a successor claims either lease.

Use an execution mutex for shared Chrome window/tab/document resources so
instances assigned the same window cannot navigate or mutate over each other.
Show Waiting for window resource while another instance holds it. Multiple
separate windows may advance different attempts concurrently. Use fair scheduling
and bounded operational resource budgets without imposing a product-level
one-instance cap or silently discarding user-created instances. Resource pressure
is a visible waiting state, with the configured operational limit disclosed.

Attempt identity includes owner, institution, LMS origin, course, assignment,
student/submission ID, native attempt ID and revision. Display names, counts,
row order and timestamps alone are insufficient. If an LMS lacks a reliable
revision, use a verified submission fingerprint and mark ambiguous identity
for review. The deduplication key excludes instance ID, window ID, workflow ID
and recipe version: overlapping instances must not create duplicate feedback
for the same attempt. Deduplicate across workers, windows, restart and retries.
A genuine resubmission/revision creates new work; a recipe update alone does
not regrade completed attempts. Explicit regrade creates a linked generation
with its own idempotency key and preserves instructor edits and history.

Persist discovery before dispatch, the claimed attempt before browser action,
and dispatch intent before Generate Feedback. Store the pinned recipe, current
rubric/evidence digest, generation operation ID and settlement evidence.
Represent pending, claimed, preparing, generating, draft-ready, manual-review,
uncertain, failed and stopped outcomes. A lost response after generation is
uncertain: inspect the current draft and operation evidence before retrying.
If it cannot be reconciled, ask for manual resolution; never blindly generate
again or claim exactly-once browser effects. Refresh source revision before
settlement; a changed attempt invalidates the prepared result.

Each adapter returns items plus an explicit complete/partial/error discovery
result and continuation cursor. Maintain durable cursors per instance, binding
revision, course and
queue, advancing only after discovered items are committed. Reconcile an
overlapping window and periodically perform bounded full scans so out-of-order
arrivals, edits and pagination changes do not disappear. Report truncation and
incomplete course inventory; an inaccessible or partially scanned queue is
not empty. No-work is a successful check followed by waiting without model
calls. Grade only authoritative pending/ungraded attempts, preserving existing
published grades and instructor work; uncertain eligibility needs review.

Use browser alarms plus persisted next-check time; no persistent busy loop or
long model request to keep a worker alive. Start with a configurable bounded
poll cadence (proposed default five minutes), jitter across instances, and
exponential error backoff capped at one hour. Respect Retry-After and pause on
authentication or repeated structural errors. Revalidate overdue alarms and
leases after service-worker suspension, browser restart, offline recovery and
clock changes. Do not replay a missed interval once per elapsed tick.

Closing the recording workflow tab may leave extension monitoring active only when the
verified runner can still reach the required app generation surface. If that
surface is required, report App required and wait. Closing the browser or
sleeping the machine stops browser work; persist Waiting for browser and catch
up after reopening only after checking the explicitly assigned windows. Server
cron cannot substitute for browser presence. Test
this runtime dependency before advertising unattended operation.

Pause prevents new attempt claims and cancels future steps, while preserving
the cursor and any draft. Stop also revokes the lease, invalidates queued
continuations and cancels alarms for that instance. Stop one leaves other
instances enabled, but uncertain attempt claims remain fenced until reconciled
so another instance cannot immediately duplicate an in-flight generation.
Neither can undo an already
dispatched Generate Feedback request; show and reconcile its actual outcome.
Account changes and removal perform the same fencing checks. Resume is explicit
after Stop or uncertain binding, and safely continues after an ordinary restart
only for a still-enabled, fully revalidated instance and its selected window.

Expose instance states separately from per-attempt outcomes: Not configured,
Ready, Starting, Monitoring, Waiting for work, Waiting for window, Waiting for
window resource, Waiting for browser, App required, Backoff, Paused, Needs
attention, Stopping, Stopped and Failed. A state includes an actionable reason,
last check and next check where applicable. No closed window or failed discovery
may appear as healthy idle monitoring. Display each concurrent instance and its
own name/window/scope, even when several target the same institution/workflow.

## LMS-specific discovery adapters

Share orchestration and the ledger, not selectors or grading assumptions.
Define a browser adapter contract for binding verification, course inventory,
pending-attempt discovery, pagination, attempt/revision identity, current rubric
and submission evidence, draft inspection and supported semantic operations.
Adapters declare UI variants and capabilities; unsupported variants cannot run.

| Adapter | Required fixture and live cases before enablement |
|---|---|
| Canvas, including Strayer | Needs-grading queue and SpeedGrader selection; multiple submissions/attempts, report frames, draft versus posted state, changed student/assignment, same-origin account switch, pagination and duplicate appearances. Strayer remains browser-only. |
| Blackboard | Explicitly supported Original/Ultra variant; Needs Grading/gradebook queue, multiple attempts and group work, statuses, rubric/report differences, pagination and stale row selection. Do not claim both variants from one fixture. |
| Brightspace | Assignments and discussions only when individually supported; evaluation queues, draft/published distinctions, multiple submissions and timestamps, rubric expansion, group attempts, pagination and changed enrollment. Unsupported queue types remain visible as unavailable. |

Do not guess deployed LMS versions or selectors from this plan. Implementation
must gather authorized current UI evidence and validate fixtures against it.
Canvas acceptance does not establish Blackboard or Brightspace support.

## Acceptance and staged implementation

1. **Scope and instruments.** Immediately after the Strayer prerequisite,
   start the test-contract and first implementation-slice activity under this
   revised plan; no further user approval is a dependency. Independently
   author and check failing acceptance tests with stable fixtures.
   Reconcile actual owned institutions, legacy keys, supported LMS variants,
   recording storage limits and browser/app generation dependencies. Establish
   the executable feature closure command and exact write sets before build.
2. **Saved library and explicit assignments, workers off.** Add immutable
   source/version storage, individual/bulk assignment and named-instance controls
   in the recording workflow tab. Prove original byte/digest round-trip, reload/account isolation,
   no assignment of future institutions, compatibility refusals, partial bulk
   outcomes, duplicate assignment, name changes, removal, concurrent edits,
   failed upload compensation and cleanup. Revise prototype tests that encoded
   automatic inheritance; do not migrate those assumptions into saved settings.
   Use MUI and CSS Grid; browser-check keyboard, focus and narrow layouts.
   Verify the recording-history-style table: workflow parent rows, explicit
   assignments and child instance rows; window/scope/status/action columns;
   collapse/expand; individual/bulk selection; row-scoped actions; original
   recording access; empty/loading/error states; keyboard/focus and narrow
   layouts. Same-named workflows or instances must remain distinguishable by
   institution, scope and stable identity without misrouting an action.
3. **Observe-only instances.** Implement explicit window binding, instance and
   attempt leases, alarms, cursors and Canvas discovery without rubric or
   generation writes. Exercise multiple named instances of the same workflow
   at the same institution, multiple workflows, multiple institutions, separate
   windows and a shared window. Prove independent controls, exact selected-window
   use, one active runtime per instance, one claim per attempt, zero cross-account
   actions, idle waiting, fair progress, partial inventory disclosure and restart
   recovery. Test stale workers, races at Pause/Stop/unassign, closed/moved windows
   and tabs, reused window IDs, shared-profile account changes, denied origins,
   logout, network loss, expired leases, clock changes and mid-pagination new work.
4. **Canvas draft preparation.** Enable one institution/course behind default-off
   controls. Reuse the verified Strayer replay boundary; exercise a real new
   attempt and a resubmission, duplicate wakeups, lost generation response,
   evidence changes, existing instructor edits and manual uncertainty. Prove no
   posting, no Strayer API use, a fresh evidence-backed draft and durable history.
   Expand to concurrent named instances and multiple explicitly selected windows
   only after independent verification, including overlapping attempt scopes.
5. **Other LMS families.** Implement Blackboard and Brightspace adapters in
   separate reviewed waves with the contract cases above and their own live
   evidence. Record unsupported variants and queue types explicitly. Enable
   each only after its own observation and draft trials pass.
6. **Release and operations.** Test actual private storage/owner policy and
   atomic lease fencing in an isolated authorized environment, then browser
   restart/suspension, enable/disable and cleanup with actual persisted state.
   Release one family at a time. Rollback disables monitoring and revokes leases
   without deleting sources, drafts or history. Retain manual replay throughout.

Tests must exercise real state transitions and adverse interleavings, including
duplicate wakeups across installations, lease loss between identity check and
mutation, account A to B to A, revision changes during generation and partial
save followed by retry. A mocked single-thread lease test cannot establish
database concurrency; source tests cannot establish browser behavior or LMS
compatibility. Include removal tests for explicit assignment boundaries, no
future auto-assignment, window binding, independent instance controls, original
retention, fencing, cross-instance attempt deduplication and no-post guards so
the instruments fail when
the protected behavior is removed. Run the repository's required source size,
type, lint, focused regression, stress and build gates for implementation waves.

Diagnostics and an owner-only export cover the authoritative institution/course
inventory, explicit assignment, instance ID/name, selected Chrome window and
scope, pinned workflow/version, last complete scan, next check, active instance
and attempt leases, attempt counts/outcomes, safe failure reasons, partial discovery and
cleanup state. Ordinary logs exclude names, submissions, rubric prose, feedback,
recording frames, credentials and signed URLs. Explicit authorized exports may
include scoped opaque identities and canonical target links, never credentials
or student content. Verify downloaded JSON/CSV across waiting, active, failed,
stopped, uncertain and undiscovered targets, including owner/account transitions.
Supply the six evidence fields required by `docs/DEV_LOOP.md` and run
`npm.cmd run diagnostics:evidence -- <evidence-file>` before independent review.

Delivery requires separately recorded fixture, persisted-storage, real-browser,
live-LMS and deployed-source evidence. Missing instruments remain open gates;
the plan and queue entry alone are not runtime delivery.
