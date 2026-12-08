"use client";

import { useEffect, useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useSupabase } from "@/context/SupabaseProvider";
import { draftPromptAnnouncementAction } from "@/app/actions/prompt-announcement-draft";
import { PROMPT_ANNOUNCEMENT_MAX_CHARS } from "@/lib/prompt-announcement-prompt";
import { recordSessionDiagnosticEntry } from "@/lib/session-diagnostic-log";
import TabShell from "../TabShell";
import { ANNOUNCEMENT_EXAMPLE_MAX_CHARS, readAnnouncementExample, standaloneAnnouncementRequest } from "./prompt-announcement-input";

export default function PromptAnnouncementPanel() {
  const { user } = useSupabase();
  return <PromptAnnouncementComposer key={user?.id ?? "signed-out"} signedIn={!!user} />;
}

export function PromptAnnouncementComposer({ signedIn, generate = draftPromptAnnouncementAction }: { signedIn: boolean; generate?: typeof draftPromptAnnouncementAction }) {
  const [prompt, setPrompt] = useState("");
  const [courseLabel, setCourseLabel] = useState("");
  const [example, setExample] = useState({ name: "", text: "" });
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [hasDraft, setHasDraft] = useState(false);
  const [busy, setBusy] = useState<"reading" | "generating" | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const sequence = useRef(0);
  const pending = useRef(false);
  const mounted = useRef(true);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = (token: number) => mounted.current && token === sequence.current;
  async function upload(file: File) {
    if (pending.current) return;
    pending.current = true; const token = ++sequence.current;
    setBusy("reading"); setError(""); setStatus("");
    try {
      const text = await readAnnouncementExample(file);
      if (current(token)) { setExample({ name: file.name, text }); setStatus("Example loaded. Its style and structure will guide the draft; put the new facts in your prompt."); }
    } catch (error) { if (current(token)) setError(error instanceof Error ? error.message : "The example could not be read."); }
    finally { pending.current = false; if (current(token)) setBusy(null); }
  }
  async function draft() {
    if (pending.current || !signedIn) return;
    pending.current = true; const token = ++sequence.current;
    setBusy("generating"); setError(""); setStatus("");
    const began = Date.now(); let success = false;
    try {
      const result = await generate(standaloneAnnouncementRequest(prompt, courseLabel, example.text));
      if (!current(token)) return;
      if (!result.ok) throw new Error(result.error);
      setSubject(result.title); setMessage(result.message); setHasDraft(true); success = true;
      setStatus("Draft ready. Review and edit it, then copy it where you need it.");
      requestAnimationFrame(() => { if (current(token)) resultHeading.current?.focus(); });
    } catch (error) { if (current(token)) setError(`${error instanceof Error ? error.message : "The announcement could not be generated."} ${hasDraft ? "Your previous draft is unchanged." : "Your inputs are kept."}`); }
    finally {
      pending.current = false;
      if (current(token)) {
        setBusy(null);
        recordSessionDiagnosticEntry({ at: new Date().toISOString(), surface: "messaging", operation: "announcement_prompt_draft", label: "Announcement from a prompt", outcome: success ? "success" : "failure", durationMs: Date.now() - began });
      }
    }
  }
  async function copy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); if (mounted.current) { setError(""); setStatus(`${label} copied.`); } }
    catch { if (mounted.current) setError("Copy is unavailable. Select the editable subject or message and copy it manually."); }
  }
  return <TabShell eyebrow="Announcements" title="From a prompt" subtitle="Draft, edit and copy an announcement. No Canvas connection or course selection is required.">
    <Box component="section" aria-label="Announcement from a prompt" sx={{ display: "grid", gap: 2 }}>
      {!signedIn && <Alert severity="info">Sign in to generate an announcement. You can prepare your prompt and example here first.</Alert>}
      <TextField label="What should the announcement say?" value={prompt} multiline minRows={4} disabled={!!busy}
        slotProps={{ htmlInput: { maxLength: PROMPT_ANNOUNCEMENT_MAX_CHARS } }} onChange={event => setPrompt(event.target.value)}
        helperText={`Include the new facts, audience and tone. ${prompt.length}/${PROMPT_ANNOUNCEMENT_MAX_CHARS} characters.`} />
      <TextField label="Course or audience label (optional)" value={courseLabel} disabled={!!busy} onChange={event => setCourseLabel(event.target.value)} slotProps={{ htmlInput: { maxLength: 160 } }} helperText="A label for the draft, not a Canvas course selection." />
      <Box sx={{ display: "grid", gap: 1 }}>
        <Typography component="h3" variant="subtitle2">Announcement example (optional)</Typography>
        <Typography variant="body2">Upload a TXT, Markdown or DOCX example to match its style and structure. Its old facts, dates and links are not instructions for the new announcement.</Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(10rem,max-content))", gap: 1 }}>
          <Button component="label" variant="outlined" disabled={!!busy}>{busy === "reading" ? "Reading example…" : "Upload example"}<input hidden type="file" accept=".txt,.md,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} /></Button>
          {(example.name || example.text) && <Button disabled={!!busy} onClick={() => { setExample({ name: "", text: "" }); setStatus(""); }}>Remove example</Button>}
        </Box>
        {(example.name || example.text) && <TextField label={example.name ? `Example text: ${example.name}` : "Example text"} value={example.text} multiline minRows={3} maxRows={8} disabled={!!busy}
          slotProps={{ htmlInput: { maxLength: ANNOUNCEMENT_EXAMPLE_MAX_CHARS } }} onChange={event => setExample({ ...example, text: event.target.value })} helperText={`Review or edit the extracted example. ${example.text.length}/${ANNOUNCEMENT_EXAMPLE_MAX_CHARS} characters.`} />}
      </Box>
      <Button variant="contained" disabled={!!busy || !signedIn || !prompt.trim()} onClick={() => void draft()} sx={{ justifySelf: "start" }}>{busy === "generating" ? "Generating announcement…" : "Generate announcement"}</Button>
      {error && <Alert severity="error">{error}</Alert>}
      {status && <Typography role="status" variant="body2">{status}</Typography>}
      {hasDraft && <Box component="section" aria-label="Editable announcement draft" sx={{ display: "grid", gap: 1.5, borderTop: 1, borderColor: "divider", pt: 2 }}>
        <Typography ref={resultHeading} tabIndex={-1} component="h3" variant="subtitle1">Review your announcement</Typography>
        <TextField label="Subject" value={subject} disabled={!!busy} onChange={event => setSubject(event.target.value)} />
        <TextField label="Message (Markdown)" value={message} multiline minRows={8} disabled={!!busy} onChange={event => setMessage(event.target.value)} />
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(9rem,max-content))", gap: 1 }}>
          <Button disabled={!!busy || !subject.trim()} onClick={() => void copy(subject, "Subject")}>Copy subject</Button>
          <Button disabled={!!busy || !message.trim()} onClick={() => void copy(message, "Message")}>Copy message</Button>
          <Button variant="outlined" disabled={!!busy || !subject.trim() || !message.trim()} onClick={() => void copy(`${subject}\n\n${message}`, "Announcement")}>Copy announcement</Button>
        </Box>
      </Box>}
    </Box>
  </TabShell>;
}
