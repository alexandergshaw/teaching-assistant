"use client";

import { useEffect, useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { parseRecordingRecipe, type RecordingRecipe } from "@/lib/recording-workflow";
import RecordingWorkflowEditor from "./RecordingWorkflowEditor";
import RecordedWorkflowManager from "./recording-workflows/RecordedWorkflowManager";
import { LECTURE_VIDEO_ACCEPT } from "./lecture-videos/lectureMedia";

type Frame = { timeSec: number; base64: string; included: boolean };
type AuthoringDraft = { frames: Frame[]; fileName: string; sourceFile: File | null; sourceReference: { id: string; name: string | null } | null;
  url: string | null; goal: string; reviewed: boolean; recipe: RecordingRecipe | null };
type TargetTab = { id: number; key: string; title: string };
type Reply = { tabs?: TargetTab[]; status?: string; error?: string; resumeToken?: string; uncertain?: boolean };
type Runtime = { lastError?: { message?: string }; sendMessage: (id: string, message: object, callback: (reply?: Reply) => void) => void };
const extensionId = "faemikklcnkaoaopggpgelpdlgkdbkpf";
const grid = { display: "grid", gap: 2 };
const buttons = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,12rem),1fr))", gap: 1 };
const describeError = (error: unknown) => error instanceof Error ? error.message : "The operation could not be completed.";

export default function RecordingWorkflowCompanion() {
  const [frames, setFrames] = useState<Frame[]>([]);
  const [fileName, setFileName] = useState("");
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceReference, setSourceReference] = useState<{ id: string; name: string | null } | null>(null);
  const [draft, setDraft] = useState<{ version: number; url: string | null }>({ version: 0, url: null });
  const [goal, setGoal] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [preview, setPreview] = useState<Frame | null>(null);
  const [recipe, setRecipe] = useState<RecordingRecipe | null>(null);
  const [tabs, setTabs] = useState<TargetTab[]>([]);
  const [selected, setSelected] = useState("");
  const [resumeToken, setResumeToken] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [previousDraft, setPreviousDraft] = useState<AuthoringDraft | null>(null);
  const [reviewingWorkflow, setReviewingWorkflow] = useState("");
  const [replayOpen, setReplayOpen] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const editorContainer = useRef<HTMLDivElement | null>(null);
  const focusReview = useRef(false);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (recipe && focusReview.current) { editorContainer.current?.querySelector("input")?.focus(); focusReview.current = false; }
  }, [recipe]);
  function resetReplay() { setResumeToken(""); setUncertain(false); }
  function editRecipe(value: RecordingRecipe) { resetReplay(); setRecipe(value); }

  async function prepare(file: File) {
    setPreviousDraft(null); setReviewingWorkflow("");
    setBusy(true); setError(""); setStatus("Sampling frames locally. No recording has been uploaded.");
    setFrames([]); setRecipe(null); resetReplay(); setReviewed(false); setFileName(file.name);
    setSourceFile(file); setSourceReference(null);
    setDraft(previous => ({ version: previous.version + 1, url: null }));
    const url = URL.createObjectURL(file);
    const abort = new AbortController(); controller.current = abort;
    try {
      const { extractVideoFrames } = await import("@/lib/narrate-video");
      const result = await extractVideoFrames(url, 24, { timestampNotes: "", signal: abort.signal });
      setFrames(result.frames.map(frame => ({ timeSec: frame.timeSec, base64: frame.base64, included: false })));
      setStatus(result.frames.length ? "Frames are ready. Preview and select the screens you want to share." : "No frames found. Try another recording.");
    } catch (error) { if (!abort.signal.aborted) setError(describeError(error)); }
    finally { URL.revokeObjectURL(url); setBusy(false); }
  }

  async function teach() {
    resetReplay();
    setBusy(true); setError(""); setStatus("Creating a workflow from the selected frames...");
    const abort = new AbortController(); controller.current = abort;
    try {
      const response = await fetch("/api/recording-workflow", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: abort.signal,
        body: JSON.stringify({ goal, frames: frames.filter(frame => frame.included).map(({ timeSec, base64 }) => ({ timeSec, base64 })) }),
      });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || "The recording could not be analyzed.");
      setRecipe(parseRecordingRecipe(result.recipe));
      setDraft(previous => ({ version: previous.version + 1, url: null }));
      setStatus("Workflow created. Review and edit its steps, then save or replay it.");
    } catch (error) { if (!abort.signal.aborted) setError(describeError(error)); }
    finally { setBusy(false); }
  }

  async function load(file: File) {
    setError(""); setBusy(true); resetReplay();
    try {
      if (file.size > 1024 * 1024) throw new Error("Choose a workflow JSON file smaller than 1 MB.");
      setRecipe(parseRecordingRecipe(JSON.parse(await file.text())));
      setPreviousDraft(null); setReviewingWorkflow("");
      setSourceFile(null); setSourceReference(null); setFileName(""); setFrames([]);
      setDraft(previous => ({ version: previous.version + 1, url: null }));
      setStatus(`Loaded ${file.name}. Review its steps before replay.`);
    } catch (error) { setError(describeError(error)); }
    finally { setBusy(false); }
  }

  function save() {
    setError("");
    try {
      const validated = parseRecordingRecipe(recipe);
      const url = URL.createObjectURL(new Blob([JSON.stringify(validated, null, 2)], { type: "application/json" }));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = "recording-workflow.json"; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus("Workflow JSON downloaded. It contains steps only, without recording frames or tab credentials.");
    } catch (error) { setError(describeError(error)); }
  }

  async function send(replay = false, resolveGeneration = false) {
    setBusy(true); setError(""); setStatus(replay ? "Replaying in the selected tab. Waiting for the companion result..." : "Looking for connected tabs...");
    try {
      const runtime = (window as Window & { chrome?: { runtime?: Runtime } }).chrome?.runtime;
      if (!runtime?.sendMessage) throw new Error("Install and enable the companion in Chrome, then open this app in that Chrome profile.");
      const tab = tabs.find(tab => String(tab.id) === selected);
      if (replay && !tab) throw new Error("Refresh tabs and choose the target tab first.");
      const message = resolveGeneration && tab ? { action: "resolveGeneration", id: tab.id, key: tab.key }
        : replay && tab ? { action: "replay", id: tab.id, key: tab.key, recipe: parseRecordingRecipe(recipe), ...(resumeToken ? { resumeToken } : {}) } : { action: "list" };
      const reply = await new Promise<Reply>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("The companion has not returned a result. Check the target tab before retrying; replay may still be running.")), 120000);
        try {
          runtime.sendMessage(extensionId, message, value => {
            clearTimeout(timer);
            if (runtime.lastError || !value) reject(new Error(runtime.lastError?.message || "The companion did not respond. Check that it is enabled."));
            else resolve(value);
          });
        } catch (error) { clearTimeout(timer); reject(error); }
      });
      if (reply.uncertain) setUncertain(true);
      if (reply.error) { setResumeToken(""); throw new Error(reply.error); }
      if (resolveGeneration) {
        if (!reply.status) throw new Error("The companion returned no resolution result. Check the selected tab.");
        resetReplay(); setStatus(reply.status);
      } else if (!replay) {
        const found = reply.tabs ?? []; setTabs(found);
        if (!found.some(tab => String(tab.id) === selected)) resetReplay();
        setSelected(previous => found.some(tab => String(tab.id) === previous) ? previous : found.length === 1 ? String(found[0].id) : "");
        setStatus(found.length ? "Choose the tab where this workflow should run." : "No connected tabs. Open Strayer or bind another tab using the companion toolbar icon, then refresh.");
      } else {
        setResumeToken(reply.resumeToken || "");
        if (!reply.status) throw new Error("The companion returned no outcome. Check the target tab before trying again.");
        setStatus(reply.status);
      }
    } catch (error) { setError(describeError(error)); }
    finally { setBusy(false); }
  }

  const included = frames.filter(frame => frame.included).length;
  const authoring = <Box component="section" aria-label="Teach a workflow from a recording" sx={grid}>
    <Typography component="h2" variant="h6">Teach a workflow from a recording</Typography>
      <Typography variant="body2">Choose a recording or import JSON. Review screens before sharing; keep sign-in and private content unchecked.</Typography>
      {reviewingWorkflow && <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 1, alignItems: "center" }}>
        <Typography variant="body2">Reviewing {reviewingWorkflow}</Typography>
        {previousDraft && <Button disabled={busy} onClick={() => {
          focusReview.current = true; resetReplay(); setFrames(previousDraft.frames); setFileName(previousDraft.fileName);
          setSourceFile(previousDraft.sourceFile); setSourceReference(previousDraft.sourceReference); setGoal(previousDraft.goal); setReviewed(previousDraft.reviewed); setRecipe(previousDraft.recipe);
          setDraft(current => ({ version: current.version + 1, url: previousDraft.url })); setPreviousDraft(null); setReviewingWorkflow("");
          setStatus("Your previous draft and local recording are restored.");
        }}>Return to draft</Button>}
      </Box>}
      <Box sx={buttons}>
        <Button component="label" variant="outlined" disabled={busy}>Choose recording<input hidden type="file" accept={LECTURE_VIDEO_ACCEPT} onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void prepare(file); }} /></Button>
        <Button component="label" disabled={busy}>Load workflow JSON<input hidden type="file" accept="application/json,.json" onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void load(file); }} /></Button>
      </Box>
      {fileName && <Typography variant="body2">Recording: {fileName}</Typography>}
      {frames.length > 0 && <Box sx={grid}>
        <Typography component="h3" variant="subtitle1">Review frames ({included} of {frames.length} selected)</Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,15rem),1fr))", gap: 2 }}>
          {frames.map((frame, index) => <Box key={index} sx={{ display: "grid", gap: 1, border: 1, borderColor: "divider", p: 1, borderRadius: 1, ...(preview === frame ? { gridColumn: "1 / -1" } : {}) }}>
            <Button aria-label={`Preview frame at ${frame.timeSec.toFixed(1)} seconds`} aria-expanded={preview === frame} aria-controls={`recording-frame-preview-${index}`} onClick={() => setPreview(preview === frame ? null : frame)} sx={{ p: 0 }}>
              {/* Local sampled frames use data URLs and are deliberately previewed before upload. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt={`Recording screen at ${frame.timeSec.toFixed(1)} seconds`} src={`data:image/jpeg;base64,${frame.base64}`} style={{ width: "100%", height: "auto", maxHeight: "180px", objectFit: "contain" }} />
            </Button>
            {preview === frame && <Box component="figure" id={`recording-frame-preview-${index}`} sx={{ display: "grid", gap: 1, m: 0 }}>
              <Box component="img" alt={`Full recording screen at ${frame.timeSec.toFixed(1)} seconds`} src={`data:image/jpeg;base64,${frame.base64}`} sx={{ width: "100%", height: "auto" }} />
              <Typography component="figcaption" variant="body2">Frame at {frame.timeSec.toFixed(1)} seconds</Typography>
              <Button onClick={() => setPreview(null)}>Close preview</Button>
            </Box>}
            <FormControlLabel label={`Share ${frame.timeSec.toFixed(1)}s frame`} control={<Checkbox checked={frame.included} disabled={busy} onChange={(_, checked) => { setFrames(previous => previous.map((item, i) => i === index ? { ...item, included: checked } : item)); setReviewed(false); }} />} />
          </Box>)}
        </Box>
        <TextField label="Task goal (optional)" value={goal} disabled={busy} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} onChange={e => setGoal(e.target.value)} helperText="Describe the result you want to repeat. Do not include passwords or secrets." />
        <FormControlLabel label="I reviewed the selected screens and excluded sign-in and sensitive content." control={<Checkbox checked={reviewed} disabled={busy} onChange={(_, checked) => setReviewed(checked)} />} />
        <Button variant="contained" disabled={busy || !included || !reviewed} onClick={() => void teach()}>Create workflow from {included} selected frames</Button>
      </Box>}
      {recipe && <Box sx={grid} ref={editorContainer}>
        <RecordingWorkflowEditor recipe={recipe} onChange={editRecipe} disabled={busy} />
        <Button variant="outlined" disabled={busy} onClick={save}>Save portable workflow JSON</Button>
        <Button sx={{ justifySelf: "start" }} aria-expanded={replayOpen} aria-controls="workflow-test-in-chrome" onClick={() => setReplayOpen(value => !value)}>Test in Chrome</Button>
        <Box id="workflow-test-in-chrome" hidden={!replayOpen} sx={{ ...grid, "&[hidden]": { display: "none" } }}>
        <Typography component="h3" variant="subtitle1">Replay in Chrome</Typography>
        <Typography variant="body2">Connect the companion using Connection &amp; help, then choose the exact live tab to test.</Typography>
        <Box sx={buttons}>
          <Button disabled={busy} onClick={() => void send()}>Refresh tabs</Button>
        </Box>
        <TextField select label="Target browser tab" value={selected} disabled={busy || !tabs.length} onChange={e => { resetReplay(); setSelected(e.target.value); }}>
          <MenuItem value="">Choose a connected tab</MenuItem>
          {tabs.map(tab => <MenuItem key={tab.id} value={String(tab.id)}>{tab.title} · tab {tab.id}</MenuItem>)}
        </TextField>
        <Typography variant="body2">Replay acts on the selected live page. Keep that tab open and follow any manual step prompts. Review generated feedback in the page before submitting.</Typography>
        {resumeToken && <Alert severity="info">Complete the manual action in the selected tab, then continue. Earlier steps will not run again.</Alert>}
        <Button variant="contained" disabled={busy || !selected || !recipe.steps.length || uncertain} onClick={() => void send(true)}>{resumeToken ? "I completed this step - continue" : "Replay reviewed workflow in selected tab"}</Button>
        {uncertain && <Box sx={grid}>
          <Alert severity="warning">The companion could not verify a fresh feedback draft. Inspect the selected page before allowing another attempt.</Alert>
          <Button disabled={busy || !selected} onClick={() => void send(true, true)}>I checked the draft - allow another attempt</Button>
        </Box>}
        </Box>
      </Box>}
      <Box aria-live="polite" aria-atomic="true">{error ? <Alert severity="error">{error}</Alert> : status ? <Alert severity="info">{status}</Alert> : null}</Box>
  </Box>;
  return <RecordedWorkflowManager recipe={recipe} sourceFile={sourceFile} sourceReference={sourceReference} draftBusy={busy} draftVersion={draft.version} initialUrl={draft.url} onReview={workflow => {
      if (recipe || sourceFile || frames.length || goal) setPreviousDraft(previous => previous || { recipe, sourceFile, sourceReference, frames, fileName, url: draft.url, goal, reviewed });
      setReviewingWorkflow(workflow.title);
      focusReview.current = true; setRecipe({ ...workflow.recipe }); setSourceFile(null); setSourceReference(workflow.sourceRecordingId ? { id: workflow.sourceRecordingId, name: workflow.sourceRecordingName } : null);
      setFileName(workflow.sourceRecordingName || ""); setFrames([]); resetReplay();
      setDraft(previous => ({ version: previous.version + 1, url: workflow.url ?? null }));
    }}>{authoring}</RecordedWorkflowManager>;
}
