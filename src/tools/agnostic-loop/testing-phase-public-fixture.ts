import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LoopStore } from './store';
import { importArtifact, observeEvent } from './observed';
import { runGate } from './runner';
import { captureTestingRevision, testingCategories, type TestingObservation, type TestingPhaseReport } from './testing-phase';
import { digest } from './json';
import type { Worker } from './types';

const worker = (name: string): Worker => ({ instance: name, context: name + '-context', provider: 'manual', model: 'offline-independent-contract-fixture', settings: {}, tools: ['file', 'process'] });
async function createFixture({ livePending = false, human = false, humanEnvironment = 'live' as 'live' | 'mock', beforeTesting = '' as '' | 'dirty' | 'untracked', existingRoot = '' } = {}) {
  const root = existingRoot || await mkdtemp(path.join(os.tmpdir(), 'testing-phase-independent-'));
  const project = path.join(root, 'project'), remote = path.join(root, 'remote.git');
  await mkdir(path.join(project, 'docs'), { recursive: true }); await mkdir(path.join(project, 'artifacts'));
  await writeFile(path.join(project, 'docs/feature.md'), 'verified\n'); await writeFile(path.join(project, '.gitignore'), 'artifacts/\n');
  const git = (...args: string[]) => {
    const result = spawnSync('git', args, { cwd: project, encoding: 'utf8', windowsHide: true, timeout: 10000 });
    if (result.status !== 0) throw new Error(result.stderr || result.error?.message || 'Fixture git failed');
    return result.stdout.trim();
  };
  git('init', '--initial-branch=main'); git('config', 'user.email', 'independent-test@example.invalid'); git('config', 'user.name', 'Independent contract test');
  git('add', '.gitignore', 'docs/feature.md', 'src'); git('commit', '-m', 'fixture baseline');
  const commit = git('rev-parse', 'HEAD');
  if (beforeTesting === 'dirty') await writeFile(path.join(project, 'docs/feature.md'), 'verified\n\n');
  if (beforeTesting === 'untracked') await writeFile(path.join(project, 'docs/untracked.md'), 'Candidate bytes absent from the publication commit\n');
  void remote;
  const store = new LoopStore(path.join(root, 'state'));
  await store.init({ owner: 'operator', workspace: project, allowedActions: ['read', 'write', 'review', 'run', 'import'], candidateExclusions: ['.git', 'artifacts'], environmentKeys: [], externalFiles: [],
    gates: { behavior: { executable: process.execPath, args: ['-e', "require('node:assert/strict').equal(require('node:fs').readFileSync('docs/feature.md','utf8').trim(),'verified')"], resources: ['qa'], testingEnvironment: 'local' } },
    concurrency: 2, deadline: Date.now() + 300000, maxAssignments: 30, commandTimeout: 10000 });
  const event = async (type: string, payload: Record<string, unknown>) => {
    const state = await store.load();
    const envelope = { id: randomUUID(), expectedRevision: state.revision, actor: 'operator', type, payload };
    return store.transact(envelope, await observeEvent(store, envelope));
  };
  const criteria = ['works', ...(livePending || human ? ['live-only'] : [])];
  await event('item.create', { id: 'feature', objective: 'Exercise mandatory testing through real local delivery entry points', owner: 'operator', affectedPaths: ['docs/feature.md', 'artifacts/testing.json', 'artifacts/browser.json', 'artifacts/verification.json', 'artifacts/final.json'], dependencies: [], criteria, requiredArtifacts: {}, requiredGates: [], triage: {} });
  const start = async (id: string, activity: string, role: string, author: Worker, writePaths: string[] = [], deliverables: string[] = [], resources: string[] = [], inputs: Record<string, string> = {}) => event('assignment.start', {
    id, item: 'feature', activity, role, worker: author, inputs, writePaths, affectedPaths: writePaths, resources, allowedActions: ['read', 'write', 'review', 'run', 'import'], deadline: Date.now() + 120000, deliverables,
  });
  await event('activity.create', { id: 'execution', item: 'feature', kind: 'test-execution', requirements: ['works'], dependencies: [] });
  await start('runner', 'execution', 'verifier', worker('runner'), [], [], ['qa']);
  const executed = await runGate(store, 'runner', 'behavior', 'operator');
  await event('assignment.finish', { assignment: 'runner' });
  const publish = async (kind: string, id: string, author: Worker, body: unknown) => {
    await event('activity.create', { id: kind, item: 'feature', kind, requirements: criteria, dependencies: [] });
    const filename = 'artifacts/' + (kind === 'testing-phase' ? 'testing' : 'browser') + '.json';
    await start(id + '-author', kind, 'verifier', author, [filename], [id]);
    await writeFile(path.join(project, filename), JSON.stringify(body));
    const artifact = await importArtifact(store, id + '-author', id, path.join(project, filename), 'operator');
    await event('assignment.finish', { assignment: id + '-author' });
    // The artifact under review is not an accepted dependency. Its exact hash
    // is pinned by review.record, which requires finalized author ownership.
    await start(id + '-checker', kind, 'checker', worker(id + '-checker'));
    await event('review.record', { assignment: id + '-checker', artifact: id, hash: artifact.hash, verdict: 'clean', findings: [] });
    await event('assignment.finish', { assignment: id + '-checker' });
    return artifact;
  };
  const current = await store.context(await store.load()), revision = captureTestingRevision(project);
  if (human) {
    // This is a synthetic contract fixture of an operator-attested human
    // observation, never a claim that this test contacted a live deployment.
    const bytes = Buffer.from('CONTRACT FIXTURE attachment for independently reviewed human observation\n');
    await writeFile(path.join(project, 'artifacts/human-observation.txt'), bytes);
    const observation: TestingObservation = { schemaVersion: 1, item: 'feature', candidate: current.candidate, revision, observer: worker('human-observer'), environment: humanEnvironment, status: 'passed', observedAt: Date.now(),
      provenance: { kind: 'human', target: 'https://example.invalid/contract-fixture', method: 'Recorded keyboard and pointer inspection attached for independent review' }, attachments: [{ path: 'artifacts/human-observation.txt', hash: digest(bytes) }] };
    await publish('testing-observation', 'human-observation', observation.observer, observation);
  }
  const required = new Set(['research', 'case-design', 'independent-testing', 'evidence']);
  const report: TestingPhaseReport = { schemaVersion: 1, item: 'feature', candidate: current.candidate, revision, worker: worker('testing-author'), implementationAuthors: [worker('fixture-implementation-author')],
    categories: Object.fromEntries(testingCategories.map(category => [category, required.has(category)
      ? { applicability: 'required', rationale: 'Executed independent process and documented acceptance contract', cases: [category] }
      : { applicability: 'not-applicable', rationale: 'Documentation-only fixture has no changed executable or deployed interface for this category', cases: [] }])) as TestingPhaseReport['categories'],
    cases: [...required].map(category => ({ id: category, category: category as TestingPhaseReport['cases'][number]['category'], requirement: 'works', environment: 'local', phase: 'pre-release', status: 'passed', evidence: [executed.id], rationale: 'Actual admitted runner command checked the documentation bytes', research: category === 'research' ? ['https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle/'] : [] })) };
  if (livePending || human) {
    report.categories['live-ui'] = { applicability: 'required', rationale: 'The distinct production-only criterion cannot be replaced by a local process', cases: ['production-only'] };
    report.cases.push({ id: 'production-only', category: 'live-ui', requirement: 'live-only', environment: 'live', phase: 'post-deploy', status: human ? 'passed' : 'pending', evidence: [], observations: human ? ['human-observation'] : [], rationale: human ? 'An independently reviewed operator-attested browser record supplies the evidence' : 'Production login is blocked and publication is requested only to enable subsequent verification', research: ['https://www.w3.org/WAI/WCAG22/Understanding/keyboard'] });
  }
  return { root, project, directory: store.directory, commit, report, executed };
}

export async function independentFixtureCommand(operation: string, payload: Record<string, unknown>) {
  if (operation === 'init') return createFixture(payload);
  const store = new LoopStore(String(payload.directory));
  if (operation === 'import') return importArtifact(store, String(payload.assignment), String(payload.id), path.join((await store.load()).policy.workspace, String(payload.filename)), 'operator');
  const event = async (type: string, data: Record<string, unknown>) => {
    const state = await store.load();
    const envelope = { id: randomUUID(), expectedRevision: state.revision, actor: 'operator', type, payload: data };
    return store.transact(envelope, await observeEvent(store, envelope));
  };
  if (operation === 'event') return event(String(payload.type), payload.data as Record<string, unknown>);
  if (operation !== 'accept') throw new Error('Unknown independent fixture operation');
  const report = payload.report as TestingPhaseReport, state = await store.load(), project = state.policy.workspace;
  const kind = 'testing-phase', id = 'testing-report', author = report.worker, filename = 'artifacts/testing.json';
  await event('activity.create', { id: kind, item: 'feature', kind, requirements: state.items.feature.criteria, dependencies: [] });
  const start = (assignment: string, role: string, executor: Worker, paths: string[], deliverables: string[]) => event('assignment.start', {
    id: assignment, item: 'feature', activity: kind, role, worker: executor, inputs: {}, writePaths: paths, affectedPaths: paths, resources: [], allowedActions: ['read', 'write', 'review', 'run', 'import'], deadline: Date.now() + 120000, deliverables,
  });
  await start(id + '-author', 'verifier', author, [filename], [id]);
  await writeFile(path.join(project, filename), JSON.stringify(report));
  const artifact = await importArtifact(store, id + '-author', id, path.join(project, filename), 'operator');
  await event('assignment.finish', { assignment: id + '-author' });
  await start(id + '-checker', 'checker', worker(id + '-checker'), [], []);
  await event('review.record', { assignment: id + '-checker', artifact: id, hash: artifact.hash, verdict: 'clean', findings: [] });
  await event('assignment.finish', { assignment: id + '-checker' });
  return artifact;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  independentFixtureCommand(process.argv[2], JSON.parse(process.argv[3])).then(value => process.stdout.write(JSON.stringify(value) + '\n')).catch(error => { process.stderr.write(error instanceof Error ? error.stack ?? error.message : String(error)); process.exitCode = 1; });
}
