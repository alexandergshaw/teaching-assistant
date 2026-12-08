import { readFileSync } from 'node:fs';
import path from 'node:path';

export type FullLinuxGate='lint'|'typecheck'|'test'|'build';
export function testingProject(workspace:string):{fullLinuxRequired:boolean} {
  try{const p=JSON.parse(readFileSync(path.join(workspace,'package.json'),'utf8'));return {fullLinuxRequired:p.name==='teaching-assistant' || typeof p.dependencies?.next==='string'};}
  catch{return {fullLinuxRequired:false};}
}
/** Recognizes actual unfiltered repository entry points, never gate names. */
export function fullLinuxGate(executable:string,args:string[],workspace:string,environment:Readonly<Record<string,string|undefined>>={}):FullLinuxGate|undefined {
  // These alter which checks execute or preload arbitrary process behavior.
  // Values need not be retained in evidence (they may contain private data).
  if(Object.entries(environment).some(([key,value])=>value && /^(?:COMPANION_CHECK|VITEST_.*(?:FILTER|ONLY|EXCLUDE|INCLUDE|SHARD)|TEST(?:_NAME)?_FILTER|NODE_OPTIONS|NODE_PATH|npm_config_(?:argv|test.*|.*filter.*|dry_run|workspaces?|include_workspace_root|ignore_scripts))$/i.test(key)))return;
  let pkg: {scripts?:Record<string,string>};try{pkg=JSON.parse(readFileSync(path.join(workspace,'package.json'),'utf8'));}catch{return;}
  const binary=path.basename(executable).toLowerCase(),values=[...args];
  let npm=binary==='npm'||binary==='npm.cmd';
  if(/^node(?:\.exe)?$/.test(binary) && values[0]?.replace(/\\/g,'/').endsWith('/npm-cli.js')){values.shift();npm=true;}
  if(npm){
    const script=values.length===1?values[0]:values.length===2&&values[0]==='run'?values[1]:null;
    if(script==='lint' && pkg.scripts?.lint==='eslint')return 'lint';
    if(script==='test' && pkg.scripts?.test==='vitest run')return 'test';
    if(script==='build' && pkg.scripts?.build==='next build')return 'build';
    return;
  }
  if(!/^node(?:\.exe)?$/.test(binary) || !values.length)return;
  const script=path.resolve(workspace,values.shift()!),expected=(file:string)=>path.resolve(workspace,'node_modules',file)===script;
  if(expected('eslint/bin/eslint.js') && !values.length)return 'lint';
  if(expected('vitest/vitest.mjs') && values.length===1 && values[0]==='run')return 'test';
  if(expected('next/dist/bin/next') && values.length===1 && values[0]==='build')return 'build';
  if(expected('typescript/bin/tsc')){
    let noEmit=false;
    for(let i=0;i<values.length;i++){
      if(values[i]==='--noEmit' && !noEmit){noEmit=true;continue;}
      if(['--incremental','--pretty'].includes(values[i]) && values[i+1]==='false'){i++;continue;}
      return;
    }
    if(noEmit)return 'typecheck';
  }
}
