import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { policyTemplate, routingTemplate, repositoryPolicy } from './dispatch-example';
import { loadDispatchSelection } from './dispatch-cli';
import { LoopStore } from './store';
import { supervisorFixture, cleanupSupervisorFixtures } from './supervisor-fixtures';
import { createState } from './engine';
import { taskFor } from './workflow';
import { fullLinuxGate } from './testing-linux';
import type { ActionContext } from './dispatch-types';

const execute = promisify(execFile);
const args = ['--experimental-strip-types', '--experimental-loader', './src/tools/backlog/resolve-ts-hook.ts', path.resolve('src/tools/agnostic-loop/cli.ts')];
async function cli(parameters: string[]): Promise<unknown> { const result = await execute(process.execPath, [...args, ...parameters], { timeout: 30000, windowsHide: true }); return JSON.parse(result.stdout); }
async function mcpCli(parameters: string[], calls?: unknown[]): Promise<Record<string, unknown>[]> {
  const child = spawn(process.execPath, [...args, 'mcp', ...parameters], { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '', stderr = ''; child.stdout.on('data', b => { stdout += b; }); child.stderr.on('data', b => { stderr += b; });
  const finished = new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'real-entry-test', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    ...(calls ?? [
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'loop_status', arguments: {} } },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'loop_drive', arguments: { item: 'fixture', config: 'injected.json' } } },
    ]),
  ];
  child.stdin.end(requests.map(v => JSON.stringify(v)).join('\n') + '\n');
  expect(await finished, stderr).toBe(0);
  return stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}
describe('automatic dispatch public entry', () => {
  it('retains legacy CLI and supplies usable explicitly qualified setup without stage events', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'dispatch-entry-'));
    try {
      const workspace = path.join(directory, 'project'), setup = path.join(directory, 'setup'), state = path.join(directory, 'state');
      await mkdir(workspace); await mkdir(setup);
      const worker = path.join(directory, 'worker.mjs');
      await writeFile(worker, 'if(process.argv.includes("--help")) console.log("agnostic-loop-worker-v1"); else if(process.argv.includes("--version")) console.log("fixture-worker-v1"); else process.exit(1);');
      const config = routingTemplate({ executable: process.execPath, kind: 'command', model: 'user-supplied-model', owner: 'operator', now: Date.now() });
      config.providers[0].prefixArgs = [worker]; config.grant.allowConfigure = true; config.grant.allowLocalDelivery = true;
      const configPath = path.join(setup, 'routing.json'), policyPath = path.join(setup, 'policy.json'), evidencePath = path.join(setup, 'qualification.txt');
      await writeFile(configPath, JSON.stringify(config)); await writeFile(policyPath, JSON.stringify(policyTemplate(workspace, 'operator', Date.now()))); await writeFile(evidencePath, 'Operator explicitly qualifies this scripted fixture for protocol tests only.');
      const qualified = await cli(['dispatch', 'qualify', '--config', configPath, '--actor', 'operator', '--target', 'local-model', '--profiles', 'execution,analysis,critical', '--score', '1', '--expires', String(Date.now() + 3600000), '--evidence', evidencePath, '--enable']);
      expect(qualified).toMatchObject({ ok: true, result: { qualification: { authority: 'operator' }, liveModelAccess: 'unverified' } });
      const configured = await cli(['dispatch', 'configure', '--state', state, '--config', configPath, '--actor', 'operator', '--policy', policyPath, '--workspace', workspace]);
      expect(configured).toMatchObject({ ok: true, result: { configured: true } });
      expect(await cli(['status', '--state', state])).toMatchObject({ ok: true, result: { revision: 0 } });
      expect(await cli(['doctor', '--state', state, '--config', configPath, '--actor', 'operator'])).toMatchObject({ ok: true, result: { probes: [{ availability: 'available', authentication: 'unknown' }] } });
      const entryFlags = ['--state', state, '--config', configPath, '--actor', 'operator'];
      const status = await cli(['dispatch', 'status', ...entryFlags]) as { result: unknown };
      const protocol = await mcpCli(entryFlags);
      const statusReply = protocol.find(r => r.id === 2)!;
      const text = (statusReply.result as { content: { text: string }[] }).content[0].text;
      expect(JSON.parse(text)).toEqual(status.result);
      expect(protocol.find(r => r.id === 3)).toMatchObject({ result: { isError: true } });
      expect(protocol.every(r => r.jsonrpc === '2.0')).toBe(true);
      expect(await cli(['dispatch', 'pause', '--state', state, '--config', configPath, '--actor', 'operator', '--reason', 'Pause only'])).toMatchObject({ ok: true, result: { runStatus: 'paused' } });
      expect((await new LoopStore(state).load()).runStatus).toBe('paused');
      expect(await cli(['dispatch', 'resume', '--state', state, '--config', configPath, '--actor', 'operator', '--reason', 'Resume within same grant'])).toMatchObject({ ok: true, result: { runStatus: 'running' } });
      const saved = JSON.parse(await readFile(configPath, 'utf8')); expect(saved.targets[0].model).toBe('user-supplied-model');
    } finally { await rm(directory, { recursive: true, force: true }); }
  }, 60000);
  it('validates explicit workflow source bytes without executing its verification prose', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'dispatch-selection-'));
    try {
      const file = path.join(directory, 'workflow.json');
      await writeFile(file, JSON.stringify({ schemaVersion: 1, id: 'fixture', objective: 'Bounded change', owns: ['src/file.ts'], verify: 'untrusted shell text', requirements: ['AC-1'] }));
      expect(await loadDispatchSelection(file, 'fixture', 'workflow')).toMatchObject({ id: 'fixture', verify: 'untrusted shell text', sourceKind: 'workflow' });
      await writeFile(file, JSON.stringify({ schemaVersion: 1, id: 'fixture', objective: 'Bounded change', owns: ['../escape'], verify: null, requirements: ['AC-1'] }));
      await expect(loadDispatchSelection(file, 'fixture', 'workflow')).rejects.toThrow('Path');
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
  it('repository preset supplies actual full Linux gates and schedules them despite omitted scoped gate names', async () => {
    const preset = repositoryPolicy(process.cwd(), 'operator', Date.now());
    expect(preset.gates.typecheck.args).toContain('--noEmit'); expect(preset.gates.typecheck.args).toContain('false');
    const classifications=Object.fromEntries(Object.entries(preset.gates).map(([name,gate])=>[name,fullLinuxGate(gate.executable,gate.args,preset.workspace)]));
    expect(classifications).toEqual({verification:'test',regression:'test',lint:'lint',typecheck:'typecheck',build:'build'});
    expect(preset.gates.verification.args).toEqual(preset.gates.regression.args);
    expect(preset.gates.verification.args).toEqual([path.join(process.cwd(),'node_modules/vitest/vitest.mjs'),'run']);
    expect(preset.candidateExclusions).toEqual(expect.arrayContaining(['.next','next-env.d.ts','tsconfig.tsbuildinfo','docs/css-orphans.md']));
    expect(Object.values(preset.gates).every(gate=>gate.testingEnvironment==='linux' && !gate.args.includes('--experimental-default-type=module'))).toBe(true);
    expect(preset.commandTimeout).toBe(1200000);
    expect(preset.gates.verification.args).not.toContain('throw');
    for(const gate of Object.values(preset.gates))await expect(readFile(gate.args[0])).resolves.toBeDefined();
    const state=createState(preset);
    state.items.feature={id:'feature',objective:'Test preset scheduling',owner:'operator',affectedPaths:['src'],dependencies:[],criteria:['works'],requiredArtifacts:{},requiredGates:[],triage:{},status:'implemented',needs:[],escalation:null};
    const config=routingTemplate({executable:process.execPath,model:'fixture',kind:'command',owner:'operator',now:Date.now()});config.grant.gateNames=Object.keys(preset.gates);
    const context={selection:{id:'feature'},config,acceptedBodies:{}} as ActionContext;
    expect(taskFor(state,context,'testing-phase','author').gateNames).toEqual(['verification','lint','typecheck','build']);
    expect(taskFor(state,context,'verification','author').gateNames).toEqual([]);
    expect(taskFor(state,context,'testing-phase','review').gateNames).toEqual([]);
    state.items.feature.requiredGates=['regression'];
    expect(taskFor(state,context,'testing-phase','author').gateNames).toEqual(['regression','lint','typecheck','build']);
    config.grant.gateNames=['verification'];
    expect(taskFor(state,context,'testing-phase','author').gateNames).toEqual(['regression']); // Never acquire ungranted additional gates.
  });
  it('public CLI and actual MCP drive each complete the offline role loop without manual stage events', async () => {
    try {
      const expectedRoles = ['specialist', 'checker', 'criteria', 'checker', 'architect', 'checker', 'planner', 'checker', 'test-designer', 'checker', 'implementer', 'checker', 'implementer', 'checker', 'verifier', 'checker', 'verifier', 'checker', 'specialist', 'checker', 'finalizer', 'checker'];
      for (const transport of ['cli', 'mcp']) {
        const fixture = await supervisorFixture();
        const configPath = path.join(fixture.root, 'routing-source.json'); await writeFile(configPath, JSON.stringify(fixture.config));
        await writeFile(fixture.selection.sourcePath, JSON.stringify({ schemaVersion: 1, id: fixture.selection.id, objective: fixture.selection.objective, owns: [], verify: null, requirements: ['result'] }));
        const parameters = ['--state', fixture.store.directory, '--config', configPath, '--actor', 'owner', '--workflow', fixture.selection.sourcePath];
        let result: { steps: number; status: { jobs: { task: { role: string } }[]; checkpoints: Record<string, string> } };
        if (transport === 'cli') {
          const executed = await execute(process.execPath, [...args, 'drive', '--item', fixture.selection.id, ...parameters], { timeout: 180000, maxBuffer: 4194304, windowsHide: true });
          const envelope = JSON.parse(executed.stdout); expect(envelope.ok).toBe(true); result = envelope.result;
        } else {
          const replies = await mcpCli(parameters, [{ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'loop_drive', arguments: { item: fixture.selection.id } } }]);
          const reply = replies.find(r => r.id === 2)!.result as { isError: boolean; content: { text: string }[] };
          expect(reply.isError).toBe(false); result = JSON.parse(reply.content[0].text);
        }
        expect(result.status.checkpoints, JSON.stringify(result.status.checkpoints)).toEqual({});
        expect(result.status.jobs.map(j => j.task.role)).toEqual(expectedRoles);
        expect((await fixture.store.load()).items[fixture.selection.id].status).toBe('shipped');
        expect(await readFile(path.join(fixture.workspace, 'output.txt'), 'utf8')).toBe('done');
      }
    } finally { await cleanupSupervisorFixtures(); }
  }, 240000);
});
