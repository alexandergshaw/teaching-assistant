"use client";

import { lazy, Suspense, useEffect, useRef, useState, type RefObject } from "react";
import { Alert, Box, Button, DialogActions, DialogContent, DialogTitle, TextField, Typography } from "@mui/material";
import { ModalShell } from "../ui/ModalShell";
import { LoadingStatus } from "../ui/AppLoading";
import { markdownLiteToHtml } from "@/lib/markdown-lite";
import type { RecordingHistoryFile, RecordingHistoryRow, RecordingHistoryStore } from "./recording-history-store";
import { requestLectureFileDownload } from "./lecture-output-downloads";

const Slides = lazy(() => import("./RecordingHistorySlides"));
export type HistoryViewerTarget = { row: RecordingHistoryRow; file?: RecordingHistoryFile; editing?: boolean };

export async function downloadOriginalRecording(store: RecordingHistoryStore, row: RecordingHistoryRow) {
  const { source } = await store.loadPart(row.id);
  requestLectureFileDownload({ id: row.id, kind: "original", label: row.title, fileName: source.name, blob: source });
}

export function historyViewLabel(file: RecordingHistoryFile) {
  if (file.variant === "narration") return "Listen";
  if (["narrated", "captioned-original", "captioned-narrated"].includes(file.variant)) return "Play";
  return "View";
}

export default function RecordingHistoryViewer({ target, store, trigger, fallback, onClose, onSaved }: {
  target: HistoryViewerTarget; store: RecordingHistoryStore; trigger: RefObject<HTMLElement | null>;
  fallback: RefObject<HTMLElement | null>; onClose: () => void; onSaved: () => void;
}) {
  const { row, file } = target;
  const name = file?.fileName ?? row.originalName;
  const mode = !file ? "Play" : historyViewLabel(file);
  const [media, setMedia] = useState<{ blob: Blob; url: string; text: string }>();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(Boolean(target.editing));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [discard, setDiscard] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const saveRequest = useRef({ text: "", id: "" });
  useEffect(() => {
    let active = true;
    let url = "";
    async function load() {
      const blob = file ? await store.openFile(file.id) : (await store.loadPart(row.id)).source;
      const content = mode === "View" && file?.variant !== "slides" ? await blob.text() : "";
      if (!active) return;
      url = URL.createObjectURL(blob);
      setText(content);
      setMedia({ blob, url, text: content });
    }
    void load().catch(() => { if (active) setError("Could not open this saved file."); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [store, file, row.id, mode, attempt]);
  const close = () => {
    if (busy) return;
    if (editing && media && text !== media.text) setDiscard(true);
    else onClose();
  };
  async function save() {
    if (!file || busy || !text.trim()) return;
    setBusy(true);
    setError("");
    if (saveRequest.current.text !== text) saveRequest.current = { text, id: crypto.randomUUID() };
    try {
      await store.saveAnnouncementEdit(file, text, saveRequest.current.id);
      onSaved();
      onClose();
    } catch { setError("Could not save your edit. Your draft is still here."); }
    finally { setBusy(false); }
  }
  return <ModalShell label={name} onDismiss={close} restoreFocusRef={trigger} fallbackFocusRefs={[fallback]}
    contentStyle={{ display: "grid", gridTemplateRows: "auto minmax(0, 1fr) auto", width: "min(100%, 900px)", height: "auto", maxHeight: "92dvh", padding: 0, gap: 0 }}>
    <DialogTitle sx={{ overflowWrap: "anywhere" }}>{name}{file && <Typography component="span" variant="caption"> · Version {file.version}</Typography>}</DialogTitle>
    <DialogContent sx={{ minWidth: 0, display: "grid", gap: 1 }}>
      {error && <Alert severity="error" action={!media && <Button onClick={() => { setError(""); setAttempt(n => n + 1); }}>Retry</Button>}>{error}</Alert>}
      {!media && !error && <LoadingStatus>Opening file…</LoadingStatus>}
      {media && (mode === "Play" ? <Box component="video" controls playsInline preload="metadata" aria-label={name} src={media.url} sx={{ width: "100%", maxHeight: "62dvh" }} />
        : mode === "Listen" ? <Box component="audio" controls preload="metadata" aria-label={name} src={media.url} sx={{ width: "100%" }} />
        : file?.variant === "slides" ? <Suspense fallback={<LoadingStatus>Opening slides…</LoadingStatus>}><Slides blob={media.blob} /></Suspense>
        : editing ? <TextField autoFocus label="Announcement Markdown" fullWidth multiline minRows={6} value={text} disabled={busy} onChange={event => setText(event.target.value)} />
        : file?.variant === "announcement" ? <Box component="article" sx={{ overflowWrap: "anywhere" }} dangerouslySetInnerHTML={{ __html: markdownLiteToHtml(text) }} />
        : <Typography component="pre" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}</Typography>)}
      {notice && <Typography role="status">{notice}</Typography>}
      {discard && <Alert severity="warning" action={<Button onClick={onClose}>Discard edits</Button>}>Close without saving? <Button onClick={() => setDiscard(false)}>Keep editing</Button></Alert>}
    </DialogContent>
    <DialogActions sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 6rem),max-content))", justifyContent: "start" }}>
      {media && file?.variant === "announcement" && <>
        {editing ? <Button variant="contained" disabled={busy || !text.trim() || text === media.text} onClick={() => void save()}>Save version</Button> : <Button onClick={() => setEditing(true)}>Edit</Button>}
        <Button onClick={() => void navigator.clipboard.writeText(text).then(() => setNotice("Markdown copied."), () => { setEditing(true); setError("Select and copy the Markdown in the editor."); })}>Copy</Button>
      </>}
      {media && <Button disabled={editing && text !== media.text} onClick={() => requestLectureFileDownload({ id: file?.id ?? row.id, label: name, fileName: name, kind: file?.kind ?? "original", blob: media.blob })}>Download</Button>}
      <Button disabled={busy} onClick={close}>Close</Button>
    </DialogActions>
  </ModalShell>;
}
