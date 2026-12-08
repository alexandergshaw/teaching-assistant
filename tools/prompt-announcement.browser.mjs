// Real MUI controls in Chromium; generation and clipboard are synthetic, with all external requests blocked.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const { build } = require("esbuild");
const { chromium } = require("playwright-core");
const entry = `
import {createRoot} from 'react-dom/client';
import {ThemeProvider} from '@mui/material/styles';
import theme from './src/app/theme';
import {PromptAnnouncementComposer} from './src/app/components/announcements/PromptAnnouncementPanel';
window.requests=[];window.copied=[];
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copied.push(text);}}});
const generate=async request=>{window.requests.push(structuredClone(request));await new Promise(resolve=>setTimeout(resolve,40));
  if(request.promptText.includes('SYNTHETIC_FAILURE'))return {ok:false,error:'Synthetic generation failed'};
  return {ok:true,title:'Office hours update',message:'Hello class,\\n\\n**Office hours:** Thursday at 3 pm.\\n\\nThank you.',templateApplied:!!request.exemplarText,resolvedTemplate:request.resolvedTemplate};};
document.documentElement.dataset.theme='light';
createRoot(document.getElementById('root')).render(<ThemeProvider theme={theme} colorSchemeNode={null}><main style={{maxWidth:960,margin:'0 auto',padding:16,minWidth:0}}><PromptAnnouncementComposer signedIn={!new URLSearchParams(location.search).has('signedout')} generate={generate}/></main></ThemeProvider>);
`;
const compiled = await build({ stdin: { contents: entry, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, jsx: "automatic",
  define: { "process.env.NODE_ENV": JSON.stringify("production") }, plugins: [{ name: "offline-prompt-fixture", setup(builder) {
    builder.onResolve({ filter: /prompt-announcement-draft$/ }, () => ({ path: "draft", namespace: "fixture" }));
    builder.onResolve({ filter: /\/actions\/deck-source$/ }, () => ({ path: "extract", namespace: "fixture" }));
    builder.onResolve({ filter: /SupabaseProvider$/ }, () => ({ path: "auth", namespace: "fixture" }));
    builder.onResolve({ filter: /\.module\.css$/ }, () => ({ path: "styles", namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path: name }) => ({ loader: "js", contents: name === "draft" ? "export async function draftPromptAnnouncementAction(){throw Error('External generation is forbidden in this fixture');}"
      : name === "extract" ? "export async function extractDeckSourceFileAction(){throw Error('This fixture exercises local Markdown upload only');}"
      : name === "auth" ? "export function useSupabase(){return {user:null};}" : "export default {};" }));
  } }] });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"] });
let page;
try {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => route.request().url().startsWith("https://prompt-fixture.test/")
    ? route.fulfill({ contentType: "text/html", body: '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>' }) : route.abort());
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("https://prompt-fixture.test/?tab=manual&manualView=announcements&announcementsView=prompt");
    await page.addStyleTag({ content: readFileSync("src/app/globals.css", "utf8") });
    await page.addScriptTag({ content: compiled.outputFiles[0].text });
    await page.getByRole("region", { name: "Announcement from a prompt", exact: true }).waitFor();
    const generate = page.getByRole("button", { name: "Generate announcement", exact: true });
    assert.ok(await generate.isDisabled());
    assert.equal(await page.getByRole("combobox").count(), 0);
    assert.equal(await page.getByLabel("Course or audience label (optional)", { exact: true }).inputValue(), "");
    const example = "Hello class,\n\n**Review:** Please read the old weekly notes.\n\nThank you.";
    await page.locator('input[type="file"]').setInputFiles({ name: "announcement.md", mimeType: "text/markdown", buffer: Buffer.from(example) });
    await page.getByLabel("Example text: announcement.md", { exact: true }).waitFor();
    assert.equal(await page.getByLabel("Example text: announcement.md", { exact: true }).inputValue(), example);
    await page.locator('input[type="file"]').setInputFiles({ name: "too-long.md", mimeType: "text/markdown", buffer: Buffer.from("x".repeat(16001)) });
    await page.getByRole("alert").filter({ hasText: "Nothing was truncated" }).waitFor();
    assert.equal(await page.getByLabel("Example text: announcement.md", { exact: true }).inputValue(), example);
    await page.getByLabel("What should the announcement say?", { exact: true }).fill("Tell students office hours are Thursday at 3 pm.");
    await generate.focus(); await generate.press("Enter");
    await page.getByLabel("Subject", { exact: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent === "Review your announcement");
    await page.waitForFunction(() => window.requests.length === 1);
    const first = await page.evaluate(() => window.requests[0]);
    assert.equal(first.courseLabel, ""); assert.equal(first.resolvedTemplate.kind, "pasted"); assert.equal(first.exemplarText, example);
    assert.equal(first.promptText, "Tell students office hours are Thursday at 3 pm.");
    const subject = page.getByLabel("Subject", { exact: true });
    const message = page.getByLabel("Message (Markdown)", { exact: true });
    await subject.fill(""); await message.fill("");
    await subject.fill("Edited office hours"); await message.fill("**Thursday:** Bring your questions.");
    await page.getByRole("button", { name: "Copy subject", exact: true }).click();
    await page.getByRole("button", { name: "Copy message", exact: true }).click();
    await page.getByRole("button", { name: "Copy announcement", exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.copied), ["Edited office hours", "**Thursday:** Bring your questions.", "Edited office hours\n\n**Thursday:** Bring your questions."]);
    await page.getByRole("button", { name: "Remove example", exact: true }).click();
    assert.equal(await page.getByLabel("Example text: announcement.md", { exact: true }).count(), 0);
    await page.getByLabel("What should the announcement say?", { exact: true }).fill("Draft a brief reminder without an example.");
    await generate.focus(); await generate.press("Enter");
    await page.waitForFunction(() => window.requests.length === 2);
    await page.waitForFunction(() => document.querySelector('input')?.value !== undefined && [...document.querySelectorAll('button')].some(button => button.textContent === 'Generate announcement' && !button.disabled));
    const second = await page.evaluate(() => window.requests[1]);
    assert.equal(second.resolvedTemplate.kind, "none"); assert.equal(Object.hasOwn(second, "exemplarText"), false);
    await subject.fill("Keep this edited subject"); await message.fill("**Keep these manual edits.**");
    await page.getByLabel("What should the announcement say?", { exact: true }).fill("SYNTHETIC_FAILURE");
    await generate.focus(); await generate.press("Enter");
    await page.getByRole("alert").filter({ hasText: "Synthetic generation failed" }).waitFor();
    assert.equal(await subject.inputValue(), "Keep this edited subject");
    assert.equal(await message.inputValue(), "**Keep these manual edits.**");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.BROWSER_ARTIFACT_DIR) {
      mkdirSync(process.env.BROWSER_ARTIFACT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(process.env.BROWSER_ARTIFACT_DIR, `prompt-announcement-${width}.png`), fullPage: true });
    }
  }
  await page.goto("https://prompt-fixture.test/?tab=manual&manualView=announcements&announcementsView=prompt&signedout=1");
  await page.addStyleTag({ content: readFileSync("src/app/globals.css", "utf8") }); await page.addScriptTag({ content: compiled.outputFiles[0].text });
  await page.getByText(/Sign in to generate an announcement/).waitFor();
  await page.getByLabel("What should the announcement say?", { exact: true }).fill("Ready when I sign in.");
  assert.ok(await page.getByRole("button", { name: "Generate announcement", exact: true }).isDisabled());
  assert.deepEqual(await page.evaluate(() => window.requests), []);
  assert.deepEqual(errors, []);
  console.log("PASS: standalone no-course prompt route, Markdown upload/clear, keyboard generation, editable/copyable draft, failure preservation and 390px overflow");
} finally { await page?.close(); await browser.close(); }
