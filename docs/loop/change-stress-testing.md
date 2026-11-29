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

## Execute and review

Run the cases through the normal UI, API, command, worker, library caller or deployment path as applicable. Exercise user workflows directly in the live app within existing authorization. Use isolated representative environments for destructive, fault-injection or load cases. Capture the tested revision, environment, fixture, observed result and evidence for each case. Inspect both returned results and downstream state.

Keep the first outcome, retries and post-fix retests distinguishable. Record missing prerequisites and unexecuted cases explicitly. An independent reviewer checks coverage against the actual diff and challenges unsupported pass claims. Fix in-scope defects and rerun the relevant cases. Summarize outstanding risks at delivery and retain the ordinary regression and release gates.
