import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LoopStore } from './store';
import { type TestingPhaseReport } from './testing-phase';
import type { Worker } from './types';

const roots: string[] = [];
const repository = process.cwd();
const worker = (name: string): Worker => ({ instance: name, context: name + '-context', provider: 'manual', model: 'offline-independent-contract-fixture', settings: {}, tools: ['file', 'process'] });
afterEach(async () => {
  for (const root of roots.splice(0)) {
    if (!path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep) || !path.basename(root).startsWith('testing-phase-independent-')) throw new Error('Unsafe fixture cleanup target');
    await rm(root, { recursive: true, force: true });
  }
});

async function fixture(options: {livePending?: boolean; human?: boolean; humanEnvironment?: 'live' | 'mock'; beforeTesting?: '' | 'dirty' | 'untracked'} = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'testing-phase-independent-')); roots.push(root);
  const project = path.join(root, 'project');
  await mkdir(path.join(project, 'src/tools/backlog'), {recursive:true});
  await cp(path.join(repository, 'src/tools/backlog/resolve-ts-hook.ts'), path.join(project, 'src/tools/backlog/resolve-ts-hook.ts'));
  const cli = (filename: string, args: string[], cwd = project) => spawnSync(process.execPath, ['--experimental-strip-types', '--experimental-loader', './src/tools/backlog/resolve-ts-hook.ts', path.join(repository, filename), ...args], { cwd, encoding: 'utf8', windowsHide: true, timeout: 60000 });
  const driver = 'src/tools/agnostic-loop/testing-phase-public-fixture.ts';
  const command = (operation: string, payload: Record<string, unknown>) => {
    const result = cli(driver, [operation, JSON.stringify(payload)]);
    if (result.status !== 0) throw new Error(result.stderr || result.stdout || result.error?.message || 'Independent fixture command failed');
    return JSON.parse(result.stdout);
  };
  const data = command('init', {...options, existingRoot:root});
  const store = new LoopStore(data.directory);
  const git = (...args: string[]) => {
    const result = spawnSync('git', args, { cwd: project, encoding: 'utf8', windowsHide: true, timeout: 10000 });
    if (result.status !== 0) throw new Error(result.stderr || result.error?.message || 'Fixture Git failed');
    return result.stdout.trim();
  };
  const event = async (type: string, payload: Record<string, unknown>) => command('event', {directory: store.directory, type, data: payload});
  const start = async (id: string, activity: string, role: string, author: Worker, writePaths: string[] = [], deliverables: string[] = []) => event('assignment.start', {
    id, item: 'feature', activity, role, worker: author, inputs: {}, writePaths, affectedPaths: writePaths, resources: [], allowedActions: ['read', 'write', 'review', 'run', 'import'], deadline: Date.now() + 120000, deliverables,
  });
  const normalDelivery = async (args: string[]) => {
    await mkdir(path.join(project, 'src/tools/backlog'), { recursive: true });
    await cp(path.join(repository, 'src/tools/agnostic-loop'), path.join(project, 'src/tools/agnostic-loop'), { recursive: true, filter: filename => !filename.endsWith('.test.ts') });
    await cp(path.join(repository, 'src/tools/backlog/resolve-ts-hook.ts'), path.join(project, 'src/tools/backlog/resolve-ts-hook.ts'));
    return cli('src/tools/main-delivery-check.mjs', [git('rev-parse', 'HEAD'), ...args], project);
  };
  return {...data, project, store, git, event, start, cli, normalDelivery,
    accept: async () => command('accept', {directory: store.directory, report: data.report}),
    testing: (phase = 'pre-release') => cli('src/tools/agnostic-loop/testing-check.ts', [store.directory, 'feature', '--phase', phase]),
    prepareRemote: () => { const remote = path.join(data.root, 'remote.git'); git('init', '--bare', remote); git('remote', 'add', 'origin', remote); git('push', '-u', 'origin', 'main'); },
  } as {root:string;project:string;store:LoopStore;commit:string;report:TestingPhaseReport;executed:import('./types').Evidence;git:typeof git;event:typeof event;start:typeof start;cli:typeof cli;normalDelivery:typeof normalDelivery;accept:()=>Promise<unknown>;testing:(phase?:string)=>ReturnType<typeof cli>;prepareRemote:()=>void};
}

describe('independent real testing-phase entry points', () => {
  it('rejects ordinary publication when the entire testing loop was skipped', async () => {
    const f = await fixture();
    const missingOptions = await f.normalDelivery([]);
    expect(missingOptions.status, missingOptions.stderr).toBe(1); expect(missingOptions.stderr).toContain('Mandatory testing');
    const noPhase = await f.normalDelivery(['--testing-state', f.store.directory, '--testing-item', 'feature']);
    expect(noPhase.status, noPhase.stdout + noPhase.stderr).toBe(1); expect(noPhase.stdout + noPhase.stderr).toMatch(/missing|incomplete|unproven/i);
  }, 120000);

  it('runs a real gate, imports the artifact, completes an independent review and passes the actual testing CLI and normal ancestry guard', async context => {
    const f = await fixture(); await f.accept();
    const checked = f.testing(); expect(checked.status, checked.stdout + checked.stderr).toBe(0);
    expect(JSON.parse(checked.stdout)).toMatchObject({ complete: true, productionComplete: true });
    try { f.prepareRemote(); } catch (error) { if (process.platform === 'win32' && String(error).includes('NtCreateDirectoryObject')) context.skip('Windows sandbox blocks the real local Git transport, Linux execution remains required'); throw error; }
    const published = await f.normalDelivery(['--testing-state', f.store.directory, '--testing-item', 'feature']);
    expect(published.status, published.stdout + published.stderr).toBe(0);
    expect((await f.store.load()).events.some(e => e.type === 'evidence.record')).toBe(true);
    // Publication readiness does not fabricate the rest of the loop lifecycle.
    expect(f.cli('src/tools/agnostic-loop/manual-handoff.ts', [f.store.directory, 'feature']).status).toBe(2);
  }, 120000);

  it('allows prepublication for a unique post-deploy-only criterion while refusing post-deploy completion', async context => {
    const f = await fixture({ livePending: true }); await f.accept();
    expect(f.report.cases.filter(c => c.requirement === 'live-only' && c.status === 'passed')).toEqual([]);
    const before = f.testing(); expect(before.status, before.stdout + before.stderr).toBe(0);
    expect(JSON.parse(before.stdout)).toMatchObject({ complete: true, productionComplete: false, items: [{ postDeployPending: ['production-only'] }] });
    const after = f.testing('post-deploy'); expect(after.status, after.stdout + after.stderr).toBe(2);
    expect(JSON.parse(after.stdout).productionComplete).toBe(false);
    try { f.prepareRemote(); } catch (error) { if (process.platform === 'win32' && String(error).includes('NtCreateDirectoryObject')) context.skip('Windows sandbox blocks the real local Git transport, Linux execution remains required'); throw error; }
    expect((await f.normalDelivery(['--testing-state', f.store.directory, '--testing-item', 'feature'])).status).toBe(0);
  }, 120000);

  it('refuses a valid unrelated testing store for a different actual workspace and candidate through ordinary publication', async () => {
    const tested = await fixture(); await tested.accept();
    const unrelated = await fixture(); unrelated.git('commit', '--allow-empty', '-m', 'different publication candidate');
    expect(unrelated.git('rev-parse', 'HEAD')).not.toBe(tested.report.revision.commit);
    const result = await unrelated.normalDelivery(['--testing-state', tested.store.directory, '--testing-item', 'feature']);
    expect(result.status, result.stdout + result.stderr).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/different repository checkout|workspace|testing.*commit|commit.*testing|testing.*candidate|candidate.*testing/i);
  }, 120000);

  it.each(['commit', 'diff', 'report-source'] as const)('rejects stale %s through the actual testing and publication CLIs', async change => {
    const f = await fixture(); await f.accept();
    if (change === 'commit') f.git('commit', '--allow-empty', '-m', 'later commit changes testing revision');
    if (change === 'diff') await writeFile(path.join(f.project, 'docs/feature.md'), 'changed after testing\n');
    if (change === 'report-source') await writeFile(path.join(f.project, 'artifacts/testing.json'), '{}');
    const result = f.testing(); expect(result.status, result.stdout + result.stderr).toBe(2);
    expect((await f.normalDelivery(['--testing-state', f.store.directory, '--testing-item', 'feature'])).status).toBe(1);
  }, 120000);

  it.each(['dirty', 'untracked'] as const)('refuses publication of HEAD when a valid report actually tested %s source bytes', async beforeTesting => {
    const f = await fixture({ beforeTesting }); await f.accept();
    const current = f.testing(); expect(current.status, current.stdout + current.stderr).toBe(0);
    expect(f.git('rev-parse', 'HEAD')).toBe(f.commit);
    const release = f.cli('src/tools/agnostic-loop/testing-check.ts', [f.store.directory, 'feature', '--repository', f.project, '--candidate', f.commit]);
    expect(release.status, release.stdout + release.stderr).toBe(1);
    expect(release.stdout + release.stderr).toMatch(/clean|untracked|commit|release/i);
    const ordinary = await f.normalDelivery(['--testing-state', f.store.directory, '--testing-item', 'feature']);
    expect(ordinary.status, ordinary.stdout + ordinary.stderr).toBe(1);
  }, 120000);

  it('does not let a legacy shipped marker turn absent testing into manual completion', async () => {
    const f = await fixture(); const state = await f.store.load(); state.items.feature.status = 'shipped'; await f.store.save(state);
    const before = await readFile(path.join(f.store.directory, 'state.json'));
    const result = f.cli('src/tools/agnostic-loop/manual-handoff.ts', [f.store.directory, 'feature']);
    expect(result.status, result.stdout + result.stderr).toBe(2); expect(JSON.parse(result.stdout).complete).toBe(false);
    expect(await readFile(path.join(f.store.directory, 'state.json'))).toEqual(before);
  }, 120000);

  it('refuses normal verification and final reports when the testing phase is missing', async () => {
    const f = await fixture();
    for (const final of [false, true]) {
      const kind = final ? 'final-report' : 'verification-report', id = final ? 'final' : 'verification';
      await f.event('activity.create', { id, item: 'feature', kind, requirements: ['works'], dependencies: [] });
      const author = worker(id + '-author'), filename = 'artifacts/' + id + '.json';
      await f.start(id + '-author', id, final ? 'finalizer' : 'verifier', author, [filename], [id]);
      const report = final ? { candidate: f.report.candidate, verificationArtifact: 'not-yet-verified', wholeChangeReviewArtifact: 'not-yet-reviewed', regressionEvidence: [f.executed.id], residuals: [], delivery: 'local' }
        : { candidate: f.report.candidate, worker: author, criteria: { works: [f.executed.id] }, limitations: [] };
      await writeFile(path.join(f.project, filename), JSON.stringify(report));
      const imported = f.cli('src/tools/agnostic-loop/testing-phase-public-fixture.ts', ['import', JSON.stringify({directory:f.store.directory, assignment:id+'-author', id, filename})]);
      expect(imported.status, imported.stdout + imported.stderr).toBe(0);
      const before = await f.store.load();
      await expect(f.event(final ? 'final.record' : 'verification.record', { assignment: id + '-author', artifact: id, report })).rejects.toThrow(/testing.phase/i);
      expect((await f.store.load()).revision).toBe(before.revision);
      await f.event('assignment.finish', { assignment: id + '-author' });
    }
  }, 120000);

  it('admits independently reviewed human-browser evidence without inventing a live CLI test', async () => {
    const f = await fixture({ human: true }); await f.accept();
    expect(f.report.cases.find(c => c.id === 'production-only')?.evidence).toEqual([]);
    const result = f.testing('post-deploy'); expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ complete: true, productionComplete: true });
    await writeFile(path.join(f.project, 'artifacts/human-observation.txt'), 'tampered observation source');
    expect(f.testing('post-deploy').status).toBe(2);
  }, 120000);

  it('rejects a real imported synthetic observation when the report presents it as live', async () => {
    const f = await fixture({ human: true, humanEnvironment: 'mock' }); await f.accept();
    const result = f.testing('post-deploy'); expect(result.status, result.stdout + result.stderr).toBe(2);
    expect(result.stdout).toMatch(/synthetic|substitute/i);
  }, 120000);
});
