import { afterEach, describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { LoopStore } from './store';
import { drive, dispatchStatus, controlDispatch, recoverDispatch } from './supervisor';
import { supervisorFixture, cleanupSupervisorFixtures } from './supervisor-fixtures';
afterEach(cleanupSupervisorFixtures);
describe('automatic supervisor',()=>{
 it('drives real subprocess roles from unscoped selection to independently checked local delivery',async()=>{
  const f=await supervisorFixture();const result=await drive(f.store,f.config,f.selection);const state=await f.store.load();
  expect(result.status.checkpoints).toEqual({});expect(state.items['fixture-item'].status).toBe('shipped');expect(await readFile(path.join(f.workspace,'output.txt'),'utf8')).toBe('done');
  const roles=result.status.jobs.map(j=>j.task.role);expect(roles).toEqual(['specialist','checker','criteria','checker','architect','checker','planner','checker','test-designer','checker','implementer','checker','implementer','checker','verifier','checker','verifier','checker','specialist','checker','finalizer','checker']);
  expect(new Set(result.status.jobs.map(j=>j.worker.context)).size).toBe(22);expect(Object.values(state.evidence).every(e=>e.exitCode===0)).toBe(true);
  const card = 'docs/loop/change-stress-testing.md';
  const cases = [
    ['design', 'author', 'representative inputs'],
    ['test-design', 'author', 'expected results'],
    ['test-design', 'review', 'proposed cases'],
    ['verification', 'author', 'first attempts and recovery separately'],
    ['verification', 'review', 'inspect the source and output evidence'],
    ['whole-change-review', 'author', 'coverage against the diff'],
    ['final-report', 'author', 'unverified cases'],
  ] as const;
  for (const [kind, purpose, instruction] of cases) {
    const job = result.status.jobs.find(({ task }) => task.kind === kind && task.purpose === purpose)!;
    const { task } = JSON.parse(await readFile(job.packetPath, 'utf8'));
    expect(task.instructions, `${kind} ${purpose}`).toContain(instruction);
    expect(task.instructions).toContain('For every code change');
    expect(task.instructions).toContain(card);
    expect(task.instructions).toContain('existing authorization');
    expect(task.gateNames).toEqual(['verification', 'final-report'].includes(kind) && purpose === 'author' ? ['verify'] : []);
  }
  const relevantPackets = result.status.jobs.filter(({ task }) =>
    ['design', 'test-design', 'verification', 'whole-change-review'].includes(task.kind)
    || (task.kind.startsWith('implementation-wave:') && task.purpose === 'review'));
  for (const job of result.status.jobs.filter(({ task }) =>
    ['plan', 'test-design', 'verification', 'whole-change-review'].includes(task.kind))) {
    const { task } = JSON.parse(await readFile(job.packetPath, 'utf8'));
    expect(task.instructions).toContain('web-positioning.md#plan-and-test-alignment');
    expect(task.instructions).toContain('element pairs');
    for (const requirement of ['logical inline-start', 'shared reading edge', 'justified exceptions', 'wrapped text and RTL']) {
      expect(task.instructions).toContain(requirement);
    }
    expect(task.instructions).toContain('change-stress-testing.md#edge-case-research-and-execution');
    expect(task.instructions).toContain(['plan', 'test-design'].includes(task.kind) ? 'independent oracle' : 'first outcome, recovery and evidence');
    expect(task.instructions).toContain(task.kind === 'plan' ? 'alignment after wrapping' : 'measured offsets');
  }
  for (const job of relevantPackets) {
    const { task } = JSON.parse(await readFile(job.packetPath, 'utf8'));
    for (const caseGroup of [
      'For rendered workflows', 'user-task research', 'conditional states',
      'screenshot identity and loaded content', 'responsive layout', 'theme contrast',
      'keyboard focus and selection', 'independent jobs', 'progress semantics',
      'reduced motion', 'measured timing boundaries', 'For authentication or shared request dependencies',
      'access decisions and count repeated no-op reads', 'synthetic cases', 'gaps and post-fix retests',
    ]) expect(task.instructions, `${task.kind} ${task.purpose}`).toContain(caseGroup);
  }
  for (const { task } of result.status.jobs.filter(({ task }) =>
    ['scope', 'criteria', 'plan', 'final-report'].includes(task.kind)
    || (task.kind.startsWith('implementation-wave:') && task.purpose === 'author'))) {
    expect(task.instructions).not.toContain('screenshot identity');
  }
  expect(result.status.jobs.find(({ task }) => task.kind === 'scope')!.task.instructions).not.toContain(card);
 },180_000);
 it('preserves two-round owner-needed checkpoint without a third checker after restart',async()=>{
  const f=await supervisorFixture(true);await drive(f.store,f.config,f.selection);const first=await dispatchStatus(f.store,f.config,f.selection);
  expect(first.actions[0].kind).toBe('owner-needed');expect(first.jobs.filter(j=>j.task.role==='checker')).toHaveLength(2);
  await drive(new LoopStore(f.store.directory),f.config,f.selection);expect((await dispatchStatus(f.store,f.config,f.selection)).jobs).toHaveLength(first.jobs.length);
 },120_000);
 it('honors pause before admission and reconstructs uncertainty without blind relaunch',async()=>{
  const f=await supervisorFixture();await controlDispatch(f.store,f.config,'pause','owner pause');expect((await drive(f.store,f.config,f.selection)).steps).toBe(0);
  expect((await dispatchStatus(f.store,f.config)).jobs).toHaveLength(0);await controlDispatch(f.store,f.config,'resume','owner resumes');
  await expect(recoverDispatch(f.store,f.config,{acknowledgement:'invalid'})).rejects.toThrow('acknowledgement');
 });
});
