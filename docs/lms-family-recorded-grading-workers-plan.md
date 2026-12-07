# LMS-family recorded grading workflows and institution workers

Status: implementation plan, independently reviewed without findings by
`recheck_recorded_workers` on 2026-12-06. The live Strayer prerequisite passed
and independent test-contract authoring and first-slice scoping started on
2026-12-06. No institution monitor, recording upload or database change is
created by this document. Owner: main coordinator. Backlog item:
`LMS-FAMILY-RECORDED-GRADING-WORKERS`.

## Outcome and first-follow-up order

Leverage claim: an instructor teaches a grading loop once in Workflows and
reuses that reference across their institutions on the same LMS. One logical
worker per connected institution watches for new attempts, prepares an
evidence-backed grading draft, and waits when there is no work. Today the
instructor must reopen the LMS, find each attempt and replay the workflow.
Removing the saved reference, institution binding or durable attempt ledger
would restore that repeated work; a chat alone does not supply those controls.

Keep recording, original playback/download, workflow editing, institution
availability, worker controls and run history in the existing Workflows view.
Saving a family workflow makes it available automatically to every currently
owned institution with the same canonical LMS type and to future matching
institutions. Availability does not grant browser access or start grading.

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
not establish family inheritance, original recording retention, monitoring,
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

The first bounded slice is library matching in
`src/lib/recorded-grading-library.test.ts`: owner isolation, stable institution
identity, canonical LMS matching and selection of the latest reviewed version.
Matching-test work has started on the separate prototype branch
`feat/institution-grading-workflow-library`, owning that test and
`src/lib/recorded-grading-library.ts`. This slice is separate from the verified
Strayer release and does not establish a live institution worker.
Its proposed instrument is
`npx vitest run src/lib/recorded-grading-library.test.ts`. This is the independent
test author's active seam, not a reported passing test and not closure of the
larger feature. It does not cover original storage, monitoring or browser work.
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

| Existing seam | Reuse and required change |
|---|---|
| `src/app/components/WorkflowsTab.tsx`, `RecordingWorkflowCompanion.tsx`, `RecordingWorkflowEditor.tsx` | Keep the current Workflows placement and editor. The companion currently samples local frames and downloads recipe JSON; it does not persist the original recording or family association. Add save/restore and workers here. |
| `src/lib/recording-workflow.ts`, `src/app/api/recording-workflow/route.ts` | Reuse validated recipe steps and the report-backed rubric/final Generate Feedback boundary. Add a versioned envelope outside the existing strict recipe parser. |
| `src/lib/recording-files.ts` | Existing private recording metadata/object persistence and workflow references are the starting point. Prove owner access, upload compensation and deletion semantics before reuse; current best-effort object removal is insufficient for durable cleanup. |
| `src/lib/workflow-defs.ts`, `src/lib/workflows/types.ts` | Existing owner-scoped custom definitions provide library integration. Recorded browser recipes need an explicit supported type/version rather than being coerced into unrelated step types. |
| `src/lib/institution-directory.ts`, `institution-directory-storage.ts`, `institutions.ts`, `institution-removal.ts` | Use owner-scoped directory LMS metadata, reconciled with legacy institutions. Canonical families already include Canvas, Blackboard and Brightspace. Acronyms are mutable/display identities, not safe global worker IDs. Existing removal hides legacy data; preserve that behavior. |
| `tools/strayer-companion/worker.js`, `manifest.json`, `tools/strayer-companion.test.mjs` | Reuse verified tab/frame/document and recipe guards. Current permissions target Strayer Canvas and its report origin, and no alarm permission is declared. General monitoring requires reviewed opt-in origins and a durable scheduler; widening permissions alone is not an implementation. |
| `src/lib/workflow-schedules.ts`, `workflow-triggers.ts`, `workflow-trigger-runner.ts`, `workflow-runs.ts` | Reuse status/history, claim concepts and diagnostics where compatible. Headless server execution cannot access the user's browser login. Do not label this browser worker headless-safe or route it through an API-backed trigger by accident. |

This is source inspection, not proof of live institution inventory, saved
recordings, LMS access, storage policy or production scheduling.

## Data, ownership and lifecycle

Persist one owner-scoped family workflow, with immutable version records:
workflow ID, owner ID, canonical LMS family, supported adapter/UI variants,
title, validated recipe, schema version, recipe digest, original recording ID
and digest, reviewed frame/time references, creation time and review status.
Editing creates a new version. Original bytes remain retrievable; deriving
frames, redacting a copy or changing steps never overwrites them. Recordings
may contain student information: store privately, do not put them in recipe
JSON or ordinary logs, and preserve the existing frame-selection/review step
before sending frames to a model. Saving alone sends no recording to a model.

The family workflow is resolved against current owner institutions at read
time, not copied into each institution. Newly added matching institutions
therefore inherit availability without duplicate media. Unknown LMS values and
unsupported variants show a useful unavailable reason. Multiple eligible
workflows require a visible default selection; never silently switch an active
worker to a different recipe. Runs pin a version and digest. Adopt a reviewed
update only between attempts, preserving older run provenance.

Persist separate institution binding, worker desired/observed state, attempt
ledger and per-course discovery cursor. Use a stable owner-scoped institution
identity with an explicit mapping for legacy acronyms; validate uniqueness and
rename/re-add behavior before migration. A binding includes owner, institution,
LMS family/variant, exact LMS origin, permitted course IDs, LMS account identity,
browser installation/profile identity and binding revision. Tab/frame/document
IDs are expiring runtime evidence, not permanent identity. Credentials, cookies,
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
Institution removal stops its worker and invalidates binding but preserves
family references and legacy course data. Re-adding requires fresh binding.
Account deletion/revocation stops dispatch and uses the same durable cleanup
path. A storage outage cannot fall back to unscoped local persistence.

## Browser binding and authority

Start monitoring is an explicit user action in Workflows, with the eligible
logged-in institutions, selected courses, recipe version and draft-only outcome
shown together. A Start all action can create one logical worker for each
verified institution; existing login alone is not a start instruction. Future
matching institutions show the workflow immediately but wait for login binding
and inclusion in the user's monitoring selection. Each row exposes Start,
Pause, Resume and Stop; also provide Pause all and Stop all.

Verify the binding at discovery, before opening an attempt, before filling a
rubric, before Generate Feedback and before settling the result. Require the
current owner, LMS account, origin, course, assignment, submission/attempt,
document and allowed report frame to match. Same-host institutions, multiple
tabs and account switching are supported only with explicit distinct binding.
SSO redirects, logout, changed account, unknown course, cross-origin preview,
missing attempt identity or a reused tab move the worker to Needs attention.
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

## One worker, durable work and recovery

Model one logical worker per `(owner, institution)`, with a single fenced lease
in the authoritative durable store across tabs, processes and installations.
Claim and renew atomically with a monotonic fencing token and expiry. Every
dispatch, browser mutation and settlement checks desired state, binding
revision, current lease and token. Expired workers cannot act after a successor
claims. A per-browser/tab mutex additionally prevents two institutions using
the same active document at once. Serialize attempts within an institution;
cap total active institutions and use fair scheduling.

Attempt identity includes owner, institution, LMS origin, course, assignment,
student/submission ID, native attempt ID and revision. Display names, counts,
row order and timestamps alone are insufficient. If an LMS lacks a reliable
revision, use a verified submission fingerprint and mark ambiguous identity
for review. Same attempt/revision is deduplicated across restart and retries.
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
result and continuation cursor. Maintain durable cursors per bound course and
queue, advancing only after discovered items are committed. Reconcile an
overlapping window and periodically perform bounded full scans so out-of-order
arrivals, edits and pagination changes do not disappear. Report truncation and
incomplete course inventory; an inaccessible or partially scanned queue is
not empty. No-work is a successful check followed by waiting without model
calls. Grade only authoritative pending/ungraded attempts, preserving existing
published grades and instructor work; uncertain eligibility needs review.

Use browser alarms plus persisted next-check time; no persistent busy loop or
long model request to keep a worker alive. Start with a configurable bounded
poll cadence (proposed default five minutes), jitter across institutions, and
exponential error backoff capped at one hour. Respect Retry-After and pause on
authentication or repeated structural errors. Revalidate overdue alarms and
leases after service-worker suspension, browser restart, offline recovery and
clock changes. Do not replay a missed interval once per elapsed tick.

Closing the Workflows page may leave extension monitoring active only when the
verified runner can still reach the required app generation surface. If that
surface is required, report App required and wait. Closing the browser or
sleeping the machine stops browser work; persist Waiting for browser and catch
up after reopening. Server cron cannot substitute for browser presence. Test
this runtime dependency before advertising unattended operation.

Pause prevents new attempt claims and cancels future steps, while preserving
the cursor and any draft. Stop also revokes the lease, invalidates queued
continuations and cancels alarms for that worker. Neither can undo an already
dispatched Generate Feedback request; show and reconcile its actual outcome.
Account changes and removal perform the same fencing checks. Resume is explicit
after Stop or uncertain binding, and safely continues after an ordinary restart
only for a still-enabled, fully revalidated worker.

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
   reviewed plan; no further user approval is a dependency. Independently
   author and check failing acceptance tests with stable fixtures.
   Reconcile actual owned institutions, legacy keys, supported LMS variants,
   recording storage limits and browser/app generation dependencies. Establish
   the executable feature closure command and exact write sets before build.
2. **Saved family library, workers off.** Add immutable source/version storage,
   derived institution availability and controls in Workflows. Prove original
   byte/digest round-trip, reload/account isolation, future institution matching,
   rename/removal, concurrent edits, failed upload compensation and cleanup.
   Use MUI and CSS Grid; browser-check keyboard, focus and narrow layouts.
3. **Observe-only worker.** Implement binding, leases, alarms, cursors and Canvas
   discovery without rubric or generation writes. With two institutions and
   duplicate tabs, prove one active lease per institution, zero cross-account
   actions, idle waiting, fair progress, partial inventory disclosure and restart
   recovery. Test stale workers, races at Pause/Stop, denied origins, logout,
   network loss, expired leases, clock changes and mid-pagination new work.
4. **Canvas draft preparation.** Enable one institution/course behind default-off
   controls. Reuse the verified Strayer replay boundary; exercise a real new
   attempt and a resubmission, duplicate wakeups, lost generation response,
   evidence changes, existing instructor edits and manual uncertainty. Prove no
   posting, no Strayer API use, a fresh evidence-backed draft and durable history.
   Expand to two logged-in institutions only after independent verification.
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
compatibility. Include removal tests for family inheritance, original retention,
fencing, attempt deduplication and no-post guards so the instruments fail when
the protected behavior is removed. Run the repository's required source size,
type, lint, focused regression, stress and build gates for implementation waves.

Diagnostics and an owner-only export cover the authoritative institution/course
inventory, matching workflow/version, last complete scan, next check, active
lease, attempt counts/outcomes, safe failure reasons, partial discovery and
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
