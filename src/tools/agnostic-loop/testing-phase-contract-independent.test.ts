import { describe, expect, it } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { createState } from './engine';
import { assessTestingPhase, assertTestingPhase, testingCategories, type TestingPhaseReport } from './testing-phase';
import type { Assignment, Candidate, Context, Evidence, StoredArtifact, Worker } from './types';

const hash = (character: string) => character.repeat(64);
const worker = (name: string): Worker => ({ instance: name, context: name + '-context', provider: 'manual', model: 'independent-fixture', settings: {}, tools: [] });
const baseCandidate: Candidate = { digest: hash('a'), files: { 'docs/feature.md': hash('b') }, policyHash: hash('c'), environmentHash: hash('d'), toolHash: hash('e') };

function fixture() {
  const candidate = structuredClone(baseCandidate);
  const state = createState({ owner: 'operator', workspace: path.join(os.tmpdir(), 'independent-documentation-contract-no-package'), allowedActions: ['read', 'run', 'review'], candidateExclusions: [], environmentKeys: [], externalFiles: [], gates: {}, concurrency: 2, deadline: Date.now() + 60000, maxAssignments: 20, commandTimeout: 1000 });
  state.items.feature = { id: 'feature', objective: 'Verify a documentation-only delivery', owner: 'operator', affectedPaths: ['docs/feature.md'], dependencies: [], criteria: ['works'], requiredArtifacts: {}, requiredGates: [], triage: {}, status: 'shipped', needs: [], escalation: null };
  const assignment = (id: string, role: string, author: Worker): Assignment => ({ id, item: 'feature', activity: 'testing', role, worker: author, inputs: {}, writePaths: [], affectedPaths: ['docs/feature.md'], resources: [], allowedActions: ['run', 'review'], deadline: state.policy.deadline, deliverables: [], baseline: candidate, policyHash: candidate.policyHash, publicationToken: id, status: 'finished', reconciled: true, reason: null });
  const author = worker('test-author'), checker = worker('test-checker');
  state.assignments.author = assignment('author', 'tester', author);
  state.assignments.checker = assignment('checker', 'checker', checker);
  state.assignments.implementation = assignment('implementation', 'implementer', worker('implementation'));
  const artifact: StoredArtifact = { id: 'testing-report', activity: 'testing', version: 1, hash: hash('f'), path: 'artifacts/testing.json', author, inputs: [], assignment: 'author', acceptedHash: hash('f'), candidate };
  state.artifacts[artifact.id] = artifact;
  state.activities.testing = { id: 'testing', item: 'feature', kind: 'testing-phase', requirements: ['works'], dependencies: [], status: 'accepted', rounds: 1, authors: [author], reviews: [{ artifact: artifact.id, hash: artifact.hash, verdict: 'clean', findings: [] }] };
  const evidence: Evidence = { id: 'executed', assignment: 'author', worker: author, gate: 'behavior', candidate, executable: process.execPath, args: ['-e', 'process.exit(0)'], cwd: state.policy.workspace, started: 10, finished: 20, exitCode: 0, outputHash: hash('1'), outputPath: '/immutable/executed', limitations: [], kind: 'gate', execution: { platform: process.platform, environment: 'local' } };
  state.evidence.executed = evidence;
  state.events.push({ id: 'runner-observation', expectedRevision: 0, actor: 'operator', type: 'evidence.record', payload: { evidence } },
    { id: 'independent-review', expectedRevision: 1, actor: 'operator', type: 'review.record', payload: { assignment: 'checker', artifact: artifact.id, hash: artifact.hash, verdict: 'clean', findings: [] } });
  const required = new Set(['research', 'case-design', 'independent-testing', 'evidence']);
  const report: TestingPhaseReport = { schemaVersion: 1, item: 'feature', candidate, revision: { commit: '1'.repeat(40), diffDigest: hash('2') }, worker: author,
    categories: Object.fromEntries(testingCategories.map(category => [category, required.has(category)
      ? { applicability: 'required', rationale: 'Executed evidence for the documentation acceptance contract', cases: [category] }
      : { applicability: 'not-applicable', rationale: 'Documentation-only scope has no deployed interface or runtime behavior for this category', cases: [] }])) as TestingPhaseReport['categories'],
    cases: [...required].map(category => ({ id: category, category: category as TestingPhaseReport['cases'][number]['category'], requirement: 'works', environment: 'local', phase: 'pre-release', status: 'passed', evidence: ['executed'], rationale: 'Observed the independent process result against the documentation criterion', research: category === 'research' ? ['https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle/'] : [] })) };
  const context: Context = { now: 30, candidate, artifacts: { [artifact.id]: artifact }, evidence: { executed: evidence }, testingReports: { [artifact.id]: report }, testingRevision: report.revision };
  return { state, context, report, artifact, evidence, assess: () => assessTestingPhase(state, 'feature', context) };
}

describe('independent mandatory testing-phase contract', () => {
  it('accepts a complete current independently reviewed report with observed runner history', () => {
    const f = fixture(); expect(f.assess()).toMatchObject({ complete: true, productionComplete: true, postDeployPending: [] });
    expect(() => assertTestingPhase(f.state, 'feature', f.context)).not.toThrow();
  });

  it('accepts an accurate scoped file manifest while retaining full authoritative artifact and runner candidates', () => {
    const f = fixture();
    f.context.candidate.files['docs/unrelated.md'] = hash('8');
    f.report.candidate = { ...f.context.candidate, files: { 'docs/feature.md': f.context.candidate.files['docs/feature.md'] } };
    const full = structuredClone({ context: f.context.candidate, artifact: f.artifact.candidate, evidence: f.evidence.candidate });
    expect(Object.keys(f.report.candidate.files)).toEqual(['docs/feature.md']);
    expect(f.assess()).toMatchObject({ complete: true, productionComplete: true });
    expect({ context: f.context.candidate, artifact: f.artifact.candidate, evidence: f.evidence.candidate }).toEqual(full);
    expect(f.artifact.candidate.files['docs/unrelated.md']).toBe(hash('8'));
  });

  it.each(['scoped-hash', 'unknown-path', 'digest', 'policyHash', 'environmentHash', 'toolHash', 'extra-header'] as const)('refuses bounded manifest %s conflicts against unchanged full authoritative candidates', conflict => {
    const f = fixture();
    f.context.candidate.files['docs/unrelated.md'] = hash('8');
    f.report.candidate = { ...f.context.candidate, files: { 'docs/feature.md': f.context.candidate.files['docs/feature.md'] } };
    if (conflict === 'scoped-hash') f.report.candidate.files['docs/feature.md'] = hash('9');
    else if (conflict === 'unknown-path') f.report.candidate.files['docs/absent.md'] = hash('9');
    else if (conflict === 'extra-header') Object.assign(f.report.candidate, { unexpectedHeader: true });
    else f.report.candidate[conflict] = hash('9');
    const full = structuredClone({ context: f.context.candidate, artifact: f.artifact.candidate, evidence: f.evidence.candidate });
    expect(f.assess().complete).toBe(false);
    expect({ context: f.context.candidate, artifact: f.artifact.candidate, evidence: f.evidence.candidate }).toEqual(full);
  });

  it.each(['missing', 'unaccepted', 'unfinished-checker', 'same-checker', 'same-implementer', 'no-review-event', 'no-execution-event', 'unobserved-execution', 'stale-commit', 'stale-diff', 'stale-candidate'] as const)('refuses %s evidence without changing the stored state', mode => {
    const f = fixture();
    if (mode === 'missing') delete f.state.artifacts[f.artifact.id];
    if (mode === 'unaccepted') f.artifact.acceptedHash = null;
    if (mode === 'unfinished-checker') f.state.assignments.checker.status = 'running';
    if (mode === 'same-checker') f.state.assignments.checker.worker = f.artifact.author;
    if (mode === 'same-implementer') f.state.assignments.implementation.worker = f.artifact.author;
    if (mode === 'no-review-event') f.state.events = f.state.events.filter(e => e.type !== 'review.record');
    if (mode === 'no-execution-event') f.state.events = f.state.events.filter(e => e.type !== 'evidence.record');
    if (mode === 'unobserved-execution') f.context.evidence = {};
    if (mode === 'stale-commit') f.context.testingRevision = { ...f.report.revision, commit: '3'.repeat(40) };
    if (mode === 'stale-diff') f.context.testingRevision = { ...f.report.revision, diffDigest: hash('3') };
    if (mode === 'stale-candidate') f.context.candidate = { ...baseCandidate, digest: hash('3') };
    const before = structuredClone(f.state);
    expect(f.assess().complete).toBe(false);
    expect(() => assertTestingPhase(f.state, 'feature', f.context)).toThrow();
    expect(f.state).toEqual(before);
  });

  it.each(['missing-category', 'short-exemption', 'mandatory-exemption', 'missing-case', 'duplicate-case', 'missing-research', 'bare-prose', 'uncovered-criterion'] as const)('rejects %s coverage', mode => {
    const f = fixture();
    if (mode === 'missing-category') delete (f.report.categories as Partial<TestingPhaseReport['categories']>).research;
    if (mode === 'short-exemption') f.report.categories.mutation.rationale = 'N/A';
    if (mode === 'mandatory-exemption') f.report.categories.research = { applicability: 'not-applicable', rationale: 'This still cannot replace mandatory research for an affected scope', cases: [] };
    if (mode === 'missing-case') f.report.categories.research.cases = ['unknown'];
    if (mode === 'duplicate-case') f.report.cases.push(structuredClone(f.report.cases[0]));
    if (mode === 'missing-research') f.report.cases[0].research = [];
    if (mode === 'bare-prose') f.report.cases[1].evidence = ['A reviewer said this passed'];
    if (mode === 'uncovered-criterion') f.state.items.feature.criteria.push('not-covered');
    expect(f.assess().complete).toBe(false);
  });

  it('permits publication for a unique blocked post-deploy live criterion while refusing production completion', () => {
    const f = fixture(); f.state.items.feature.criteria.push('real-production-result');
    f.report.categories['live-ui'] = { applicability: 'required', rationale: 'The real signed-in deployment must be checked after release and login is currently blocked', cases: ['live-after-release'] };
    f.report.cases.push({ id: 'live-after-release', category: 'live-ui', requirement: 'real-production-result', environment: 'live', phase: 'post-deploy', status: 'pending', evidence: [], rationale: 'Production sign-in is blocked and no synthetic result is being substituted', research: ['https://www.w3.org/WAI/WCAG22/Understanding/keyboard'] });
    expect(f.assess()).toMatchObject({ complete: true, productionComplete: false, postDeployPending: ['live-after-release'] });
    expect(assessTestingPhase(f.state, 'feature', f.context, 'post-deploy').complete).toBe(false);
    expect(f.report.cases.filter(c => c.requirement === 'real-production-result' && c.status === 'passed')).toEqual([]);
  });

  it('refuses synthetic UI evidence relabeled as a successful live check', () => {
    const f = fixture(); f.report.categories['live-ui'] = { applicability: 'required', rationale: 'Rendered interface needs genuine live evidence when the case claims live', cases: ['ui'] };
    f.report.cases.push({ id: 'ui', category: 'live-ui', requirement: 'works', environment: 'live', phase: 'pre-release', status: 'passed', evidence: ['executed'], rationale: 'This local process is deliberately being mislabeled as live', research: ['https://www.w3.org/WAI/WCAG22/Understanding/keyboard'] });
    expect(f.assess().complete).toBe(false);
  });

  it.each(['src/app', 'src/components', 'tools/strayer-companion'])('does not exempt the affected UI directory %s from live interface coverage', scope => {
    const f = fixture(); f.state.items.feature.affectedPaths = [scope];
    f.context.candidate.files[scope + '/interface.' + (scope.startsWith('src/') ? 'tsx' : 'js')] = hash('9');
    f.report.categories['linux-regression'] = { applicability: 'required', rationale: 'Runtime scope independently requires Linux execution in addition to live interface review', cases: ['linux-scope'] };
    f.report.cases.push({ id: 'linux-scope', category: 'linux-regression', requirement: 'works', environment: 'local', phase: 'pre-release', status: 'passed', evidence: ['executed'], rationale: 'Separate scope planning from the deliberately omitted live interface category', research: [] });
    expect(f.assess().complete).toBe(false);
    expect(f.assess().problems.join(' ')).toMatch(/live-ui/i);
  });

  it('requires an actual retained failure followed by a later successful retest', () => {
    const f = fixture(); const failure = { ...f.evidence, id: 'failed-run', exitCode: 1, started: 1, finished: 9 };
    f.state.evidence[failure.id] = failure; f.context.evidence[failure.id] = failure;
    f.state.events.push({ id: 'failed-observation', expectedRevision: 2, actor: 'operator', type: 'evidence.record', payload: { evidence: failure } });
    f.report.categories.retest = { applicability: 'required', rationale: 'The failed first run must stay visible beside its successful retest', cases: ['first-pass', 'after-fix'] };
    f.report.cases.push({ id: 'first-pass', category: 'retest', requirement: 'works', environment: 'local', phase: 'pre-release', status: 'failed', evidence: [failure.id], rationale: 'Retain the actual failing first execution', research: [] },
      { id: 'after-fix', category: 'retest', requirement: 'works', environment: 'local', phase: 'pre-release', status: 'passed', evidence: ['executed'], rationale: 'A separately observed later execution recovered successfully', research: [], retestOf: 'first-pass' });
    expect(f.assess().complete).toBe(true);
    f.evidence.started = 8; expect(f.assess().complete).toBe(false);
    f.evidence.started = 10; delete f.state.evidence[failure.id]; expect(f.assess().complete).toBe(false);
  });

  it('refuses to omit an actual failed first run while reporting only its later passing run', () => {
    const f = fixture(), failure = { ...f.evidence, id: 'omitted-first-failure', exitCode: 1, started: 1, finished: 9 };
    f.state.evidence[failure.id] = failure; f.context.evidence[failure.id] = failure;
    f.state.events.push({ id: 'omitted-failure-event', expectedRevision: 2, actor: 'operator', type: 'evidence.record', payload: { evidence: failure } });
    const before = structuredClone(f.state);
    expect(f.assess().complete).toBe(false);
    expect(f.state).toEqual(before);
  });

  it.each([1, null])('refuses latest gate outcome %s even when a different gate supplies a later passing retest', exitCode => {
    const f = fixture(), failure = { ...f.evidence, id: 'latest-failed-behavior', exitCode, started: 21, finished: 25 };
    const otherPass = { ...f.evidence, id: 'other-gate-pass', gate: 'unrelated-check', started: 26, finished: 29 };
    for (const evidence of [failure, otherPass]) {
      f.state.evidence[evidence.id] = evidence; f.context.evidence[evidence.id] = evidence;
      f.state.events.push({ id: evidence.id + '-event', expectedRevision: 2, actor: 'operator', type: 'evidence.record', payload: { evidence } });
    }
    f.report.categories.retest = { applicability: 'required', rationale: 'Retaining a failure and passing another gate cannot conceal the current failed gate', cases: ['latest-failure', 'unrelated-retest'] };
    f.report.cases.push({ id: 'latest-failure', category: 'retest', requirement: 'works', environment: 'local', phase: 'pre-release', status: 'failed', evidence: [failure.id], rationale: 'Actual newest behavior outcome is still failed or uncertain', research: [] },
      { id: 'unrelated-retest', category: 'retest', requirement: 'works', environment: 'local', phase: 'pre-release', status: 'passed', evidence: [otherPass.id], rationale: 'This later different gate must not replace recovery of the failed behavior', research: [], retestOf: 'latest-failure' });
    expect(f.assess().complete).toBe(false);
  });
});
