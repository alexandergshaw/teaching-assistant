import path from "node:path";
import fs from "node:fs";
import {defineConfig} from "../vitest/node_modules/vite/dist/node/index.js";
const project=process.cwd(), dir=path.join(project,"node_modules/.gradebook-qa");
export default defineConfig({root:dir,resolve:{alias:{"@":path.join(project,"src")},dedupe:["react","react-dom"]},esbuild:{jsx:"automatic"},server:{host:"127.0.0.1",port:4167,fs:{allow:[project]}},plugins:[{name:"isolate-network-actions",enforce:"pre",transform(code,id){if(id.includes("/src/")&&(/^["']use server["']/.test(code.trim())||id.endsWith("/SupabaseProvider.tsx"))){const names=[...code.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(\w+)/g)].map(m=>m[1]);return [...new Set(names)].map(n=>"export const "+n+"=()=>"+(n==="useSupabase"?"({user:null})":"null")+";").join("\n")+"\nexport default ()=>null;"}}}]});
