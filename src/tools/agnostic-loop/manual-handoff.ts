import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LoopStore } from './store';
import type { LoopState } from './types';
import type { Context } from './types';
import { assessTestingPhase } from './testing-phase';

/** Delivery assertion for a host-owned manual run; never schedules or mutates. */
export function assessManualHandoff(state: LoopState, requested: string[], context?:Context) {
  if (!requested.length || requested.some(id => !Object.hasOwn(state.items, id))) {
    throw new Error('Name every requested item explicitly; empty or unknown selections cannot prove delivery');
  }
  const items = [...new Set(requested)].map(id => {
    const item = state.items[id];
    const assignments = Object.values(state.assignments).filter(a => a.item === id);
    const retained = assignments.filter(a => a.status !== 'finished' && !a.reconciled);
    const operations = Object.values(state.operations).filter(o => assignments.some(a => a.id === o.assignment) && (o.status !== 'terminated' || !o.reconciled));
    const ownerNeeded = Object.values(state.activities).filter(a => a.item === id && a.status === 'owner-needed').map(a => a.id);
    const testing=context?assessTestingPhase(state,id,context):{complete:false,productionComplete:false,postDeployPending:[],problems:['Testing evidence requires a current candidate/commit observation; a legacy shipped marker is insufficient.']};
    const pending = item.status !== 'shipped' || retained.length > 0 || operations.length > 0 || item.needs.length > 0 || ownerNeeded.length > 0 || !testing.complete;
    return {
      id, status: item.status, pending,testing,
      retainedAssignments: retained.map(a => ({ id: a.id, role: a.role, status: a.status })),
      outstandingOperations: operations.map(o => ({ id: o.id, status: o.status })),
      ownerNeeded, needs: item.needs,
      action: !pending ? 'Local delivery recorded' : operations.length
        ? 'Observe termination and reconcile uncertainty before any retry; do not remove locks'
        : ownerNeeded.length ? 'Obtain a terminating owner disposition; no third substantive round'
        : retained.length ? 'Wait for actual host worker completion, inspect owned files, import output and result, then admit the independent next role'
        : 'Continue independent role admission and required gates through local delivery; surface unavailable instruments explicitly',
    };
  });
  return { revision: state.revision, complete: items.every(item => !item.pending),productionComplete:items.every(item=>!item.pending && item.testing.productionComplete), items,
    limitation: 'A snapshot assertion cannot wake a chat, observe host workers, or supply a completion callback. A launch or worker report is not delivery.' };
}

export async function checkManualHandoff(args: string[]) {
  const [directory, ...items] = args;
  if (!directory || !items.length || args.some(value => value.startsWith('--'))) {
    throw new Error('Usage: manual-handoff.ts STORE ITEM [ITEM ...]');
  }
  const store=new LoopStore(directory),state=await store.load();
  const hasTesting=Object.values(state.artifacts).some(a=>items.includes(state.activities[a.activity]?.item) && state.activities[a.activity]?.kind==='testing-phase');
  return assessManualHandoff(state,items,hasTesting?await store.context(state):undefined);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkManualHandoff(process.argv.slice(2)).then(report => {
    process.stdout.write(`${JSON.stringify(report)}\n`);
    process.exitCode = report.complete ? 0 : 2;
  }).catch(() => {
    process.stderr.write('Manual handoff unproven: inspect the store and explicit item selection. No transition or recovery was performed.\n');
    process.exitCode = 1;
  });
}
