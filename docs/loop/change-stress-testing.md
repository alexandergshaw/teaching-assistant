# Stress testing every code change

Apply this rule to every code change, including internal libraries, infrastructure, schemas, test tooling, background jobs and UI changes. Scale the number and depth of cases to the consequences of failure. Use existing tests as evidence when they exercise the relevant condition and assert the required outcome.

## Design before implementation

Trace the change from its real entry points through affected callers, dependencies and stored state. Identify who or what depends on its behavior. For user-facing changes, derive cases from research on how people perform the task. For internal changes, use caller contracts, operational limits, incident history and representative workloads.

Enumerate plausible scenarios, prioritize them by impact, likelihood and reach, and select cases that distinguish correct behavior from a plausible defect. Consider the normal path, boundaries, empty or malformed inputs, scale, timing, concurrency, interrupted work, dependency failures, retries, permissions and compatibility with existing data or clients. Combine conditions when the interaction creates a distinct risk. Explain material exclusions.

For each selected case record the entry point, initial conditions, input or fault, expected observable outcome, and how to measure it independently of the changed implementation.

| Change | Example stress case | Observable outcome |
|---|---|---|
| UI filter | Switch terms quickly while the first request is delayed | Only the last selected term's classes are visible |
| API or library | Call with an empty collection and at the documented limit | Return values and errors match the published contract |
| Background job | Interrupt after the first write, then redeliver the job | Exactly one completed result, with no duplicate side effects |
| Schema or migration | Upgrade a representative pre-change database and repeat the supported deployment operation | Existing records retain their meaning and expected constraints hold |
| Tooling or CI | Run a known failing fixture through the real command | The process exits unsuccessfully and identifies the failed check |
| Recording generator | Upload a silent clip with known visual transitions | Inspect fresh downloads for delivery, timing and source fidelity using the [recording protocol](recording-stress-testing.md) |

## Rendered workflows

For changes that affect a rendered workflow, inventory its reachable views, nested tabs and conditional states. Include role, data and feature prerequisites, dialogs, and generated previews when relevant. For a shared shell or component, trace its consumers across routes. Pair each selected view with a user task and a finding from applicable research, accessibility guidance or observed use. Choose cases where a failure would prevent understanding or completing that task.

- Capture the actual selected route or tab and a distinctive heading or content marker. Wait for the expected loaded content, empty result or error before capturing that state. Record pending states separately. A screenshot filename alone cannot establish which view loaded.
- Check heading and action hierarchy, text measure, and control and label bounds in a desktop and a narrow viewport. Resize back across layout breakpoints. Exercise long labels, populated tables, cards and overflowing content. Check sticky offsets, page versus local scrolling, and access to the last row, column or action. Use the [positioning checklist](web-positioning.md) for affected layouts.
- Check the supported themes, computed text and control contrast, selected and unselected appearance, focus visibility, keyboard activation, disabled controls and accessible selection state. Exercise framework-injected styles and portal content where the workflow uses them.
- Exercise realistic upper-bound lists in both grouped and flat views. Verify bounded rendering, access to later results, filter changes, selections across pages and recovery when results shrink. Start a row action and verify that only the affected row indicates progress. For multi-step forms and dialogs, check focus at each transition and again on dismissal.
- When work is asynchronous, test the relevant route fallback, inline status, field, button, skeleton, preview, overlay and progress bar. Inspect the first render and the transition from pending to success, empty, error, retry or cancel. Exercise unknown, zero, intermediate and complete progress with actual measurements. Check accessible names, status announcements, busy and progress values, preserved focus, and reduced motion. For overlapping jobs, finish one while another remains pending and verify each control reflects its own job. Measure actual reveal delays, timeout boundaries and rapid completion with elapsed time or a controlled clock. Capture both sides of a meaningful threshold.

Use production only within existing authorization and with safe data. Use a synthetic account, isolated browser, controlled clock or synthetic network responses for private, destructive, costly or timing-sensitive cases. Mark which claims the substitute establishes, which live or conditional views remain unverified and how to retest them. Share redacted or synthetic evidence.

## Authentication and request volume

When authentication, request-time initialization or a shared dependency changes, trace calls for an established account, a missing or incomplete account, and a repeated or concurrent request. Count reads, writes and privileged lookups at each dependency boundary using an instrumented local route or controlled client. Compare before and after for the same input. A successful login alone cannot establish whether a no-op path amplifies reads. Exercise the relevant timeout, unavailable dependency, retry and denied-access cases. Verify redirects and access decisions alongside request counts. A production count can motivate a case without establishing its cause.

## Execute and review

Run the cases through the normal UI, API, command, worker, library caller or deployment path as applicable. Exercise user workflows directly in the live app within existing authorization. Use isolated representative environments for destructive, fault-injection or load cases. Capture the tested revision, environment, fixture, observed result and evidence for each case. Inspect both returned results and downstream state.

Keep the first outcome, retries and post-fix retests distinguishable. Record missing prerequisites and unexecuted cases explicitly. An independent reviewer checks coverage against the actual diff and challenges unsupported pass claims. Fix in-scope defects and rerun the relevant cases. Summarize outstanding risks at delivery and retain the ordinary regression and release gates.

## Edge-case research and execution

For every change, trace each entry point to its consumers, dependencies and observable side effects. Consult primary sources for the affected contracts, domain and interaction patterns, plus relevant past defects. Record which finding motivates each case. Apply this to services, migrations, libraries and automation as well as screens.

1. List the dimensions that can change the outcome. Include data shape and size, identity and scope, earlier versions, ordering, simultaneous operations, partial success, interrupted writes, retries and dependency responses. For an interface include input method, focus, reflow, content length, feedback and recovery. Explain material exclusions.
2. Partition each dimension into meaningful values. Exercise values immediately below, at and above a limit. Enumerate the full product for manageable bounded sets. For a larger space, specify the interaction strength, constraints, selected combinations and uncovered combinations. Include higher-order combinations with material consequences. Record the seed for randomized cases. [NIST Practical Combinatorial Testing](https://www.nist.gov/publications/practical-combinatorial-testing)
3. Give each case an ID, source, fixture, steps and an independently derived expected result. Check identity, counts, ordering, side effects and downstream state where applicable. For dependencies, derive expectations from their published contract. For user workflows, include what the person can see, hear or do next.
4. Execute through the real entry point. Use live representative tasks for usable workflows and isolated fixtures for repeatable faults, load or consequential writes. Capture revision, environment, command or interaction, observed result and evidence. Preserve the first failure, then run the same input after a fix. Count pass, fail, blocked and unexecuted separately.
5. During independent review reconcile every planned ID with its evidence and every changed path with the matrix. Report the denominator, excluded states and remaining risks. A fixture-backed result supports only the components and dependencies exercised there.
