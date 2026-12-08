import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { fullLinuxGate } from './testing-linux';

it('classifies only unfiltered full commands and refuses environment filters or process injection',()=>{
  const workspace=mkdtempSync(path.join(os.tmpdir(),'testing-linux-'));
  try{
    writeFileSync(path.join(workspace,'package.json'),JSON.stringify({scripts:{lint:'eslint',test:'vitest run',build:'next build'}}));
    const args=['node_modules/vitest/vitest.mjs','run'];
    expect(fullLinuxGate(process.execPath,args,workspace)).toBe('test');
    for(const environment of [{COMPANION_CHECK:'one case'},{VITEST_TEST_FILTER:'one case'},{NODE_OPTIONS:'--require ./skip.cjs'},...['dry_run','workspace','workspaces','ignore_scripts'].map(key=>({['npm_config_'+key]:'true'}))])expect(fullLinuxGate(process.execPath,args,workspace,environment)).toBeUndefined();
    expect(fullLinuxGate(process.execPath,[...args,'one.test.ts'],workspace)).toBeUndefined();
    expect(fullLinuxGate(process.execPath,['-e','console.log("all passed")'],workspace)).toBeUndefined();
    expect(fullLinuxGate(process.execPath,['node_modules/typescript/bin/tsc','--noEmit'],workspace)).toBe('typecheck');
    expect(fullLinuxGate(process.execPath,['node_modules/typescript/bin/tsc','--noEmit','src/one.ts'],workspace)).toBeUndefined();
  }finally{rmSync(workspace,{recursive:true,force:true});}
});
