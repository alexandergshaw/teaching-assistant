import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realpath } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { digest } from './json';
import { LoopStore } from './store';
import { assessTestingPhase } from './testing-phase';

export async function checkTestingHandoff(args:string[]) {
  const positional:string[]=[],options:Record<string,string>={};
  for(let i=0;i<args.length;i++){if(args[i].startsWith('--')){
    if(!['--phase','--repository','--candidate'].includes(args[i]) || options[args[i]] || !args[i+1] || args[i+1].startsWith('--'))throw new Error('Unknown, duplicate or missing testing option');
    options[args[i]]=args[++i];
  }else positional.push(args[i]);}
  const phase=options['--phase']??'pre-release',[directory,...items]=positional;
  if(!directory || !items.length || !['pre-release','post-deploy'].includes(phase))throw new Error('Usage: testing-check.ts STORE ITEM [ITEM...] [--phase pre-release|post-deploy] [--repository PATH --candidate SHA]');
  const store=new LoopStore(directory),state=await store.load(),context=await store.context(state);
  if(options['--repository'] || options['--candidate']){
    if(!options['--repository'] || !/^[a-f0-9]{40,64}$/i.test(options['--candidate']??''))throw new Error('Release testing requires both exact repository and candidate SHA');
    const normalize=(value:string)=>process.platform==='win32'?value.toLowerCase():value;
    if(normalize(await realpath(state.policy.workspace))!==normalize(await realpath(options['--repository'])))throw new Error('Testing store belongs to a different repository checkout');
    if(context.testingRevision?.commit!==options['--candidate'].toLowerCase())throw new Error('Testing evidence does not bind the exact published candidate commit');
    if(context.testingRevision.diffDigest!==digest(Buffer.alloc(0)))throw new Error('Release testing requires the tested tracked source to equal the clean candidate commit');
    const tracked=spawnSync('git',['ls-files','--cached','-z'],{cwd:state.policy.workspace,encoding:'utf8',windowsHide:true,env:{...process.env,GIT_NO_REPLACE_OBJECTS:'1'}});
    if(tracked.status!==0 || tracked.error)throw new Error('Cannot prove release candidate source inventory');
    const names=new Set(tracked.stdout.split('\0'));
    if(Object.keys(context.candidate.files).some(name=>!name.startsWith('@external/') && !names.has(name)))throw new Error('Release testing includes untracked candidate files absent from the published commit; exclude generated artifacts or commit runtime source before retesting');
  }
  const results=[...new Set(items)].map(id=>({id,...assessTestingPhase(state,id,context,phase as 'pre-release'|'post-deploy')}));
  return {complete:results.every(r=>r.complete),productionComplete:results.every(r=>r.productionComplete),phase,repository:state.policy.workspace,revision:context.testingRevision,items:results};
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  checkTestingHandoff(process.argv.slice(2)).then(result=>{process.stdout.write(`${JSON.stringify(result)}\n`);process.exitCode=result.complete?0:2;})
    .catch(error=>{process.stderr.write(`${error instanceof Error?error.message:String(error)}\n`);process.exitCode=1;});
}
