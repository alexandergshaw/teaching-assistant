"use client";

import { Fragment, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Alert, Box, Button, IconButton, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TableSortLabel, TextField, Typography } from "@mui/material";
import RecordingHistoryRowActions from "./RecordingHistoryRowActions";
import RecordingHistoryViewer, { downloadOriginalRecording, historyViewLabel, type HistoryViewerTarget } from "./RecordingHistoryViewer";
import RecordingHistoryIcon from "./RecordingHistoryIcon";
import { LoadingStatus } from "../ui/AppLoading";
import type { RecordingHistoryFile, RecordingHistoryKind, RecordingHistoryRow, RecordingHistoryStore } from "./recording-history-store";
import RecordingHistoryDialog, { type HistoryEditor } from "./RecordingHistoryDialog";
import { HISTORY_OUTPUTS, historyDate, historyDuration, historyVersions } from "./recording-history-presentation";
import { readHistoryMetadata } from "./recording-history-requests";
import { requestLectureFileDownload } from "./lecture-output-downloads";

export interface RecordingHistoryTableProps {
  store: RecordingHistoryStore;
  revision: number;
  projectReady?: boolean;
  onGenerate: (id: string, kind: RecordingHistoryKind, prompt: string, previous?: RecordingHistoryFile, progress?: (status: string) => void, signal?: AbortSignal) => Promise<"archived" | "archive-pending">;
  onRename?: (id: string, title: string) => void;
  onPreview: (id: string) => Promise<void>;
}

type Work = { text: string; label: string; controller: AbortController };

const actions = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 7rem), max-content))", gap: 1 } as const;
const cell = { verticalAlign: "middle", overflowWrap: "anywhere", px: 1.5, "@media(max-width:899px)": { display: "block", border: 0, py: 0.25, px: 1.5 } } as const;
const rowStyle = { "@media(max-width:899px)": { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", "& > td:first-of-type, & > td:last-of-type": { gridColumn: "1 / -1" }, borderBottom: "1px solid", borderColor: "divider", py: 1, rowGap: 0.5 } } as const;

export default function RecordingHistoryTable({ store, revision, projectReady = true, onGenerate, onPreview, onRename }: RecordingHistoryTableProps) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [requestedSort, setSort] = useState<"name" | "date">("date");
  const [requestedAscending, setAscending] = useState(false);
  const [requestedPage, setPage] = useState(0);
  const [applied, setApplied] = useState<{
    rows: RecordingHistoryRow[]; total: number; sort: "date" | "name"; ascending: boolean; page: number; search: string;
  }>();
  const { rows = [], total = 0, sort, ascending, page = 0 } = applied ?? {};
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [files, setFiles] = useState<Record<string, RecordingHistoryFile[]>>({});
  const [fileLoading, setFileLoading] = useState<Record<string, boolean>>({});
  const [fileErrors, setFileErrors] = useState<Record<string, string>>({});
  const [earlier, setEarlier] = useState<Set<string>>(new Set());
  const [work, setWork] = useState<Record<string, Work>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<HistoryEditor>();
  const openButton = useRef<HTMLElement | null>(null);
  const returnDisclosure = useRef<HTMLElement | null>(null);
  const [viewer, setViewer] = useState<HistoryViewerTarget>();
  const pendingFocus = useRef("");
  useEffect(() => {
    const savedFocusRow = pendingFocus.current;
    if (!savedFocusRow || viewer || fileLoading[savedFocusRow]) return;
    // The former latest child can disappear after the modal has already restored focus.
    // A learner who moved to a different control while children loaded keeps that focus.
    if (document.activeElement === document.body || document.activeElement === openButton.current) {
      document.getElementById(`${id}-disclosure-${savedFocusRow}`)?.focus();
    }
    pendingFocus.current = "";
  }, [viewer, fileLoading, id]);
  const showViewer = (target: HistoryViewerTarget, trigger: HTMLElement) => {
    openButton.current = trigger;
    returnDisclosure.current = document.getElementById(`${id}-disclosure-${target.row.id}`);
    setViewer(target);
  };
  const controllers = useRef(new Map<string, AbortController>());
  const childRequests = useRef(new Map<string, number>());
  const mounted = useRef(true);
  const pageSize = 20;

  useEffect(() => {
    mounted.current = true;
    const active = controllers.current;
    const requests = childRequests.current;
    return () => { mounted.current = false; active.forEach((controller) => controller.abort()); requests.clear(); };
  }, []);
  useEffect(() => {
    if (query === search) return;
    const timer = setTimeout(() => { setSearch(query); setPage(0); }, 250);
    return () => clearTimeout(timer);
  }, [query, search]);
  useEffect(() => {
    const sort = requestedSort, ascending = requestedAscending, page = requestedPage;
    let current = true;
    void Promise.resolve().then(() => {
      if (!current) return;
      setLoading(true); setError("");
      return readHistoryMetadata(store.list({ query: search, sort, ascending, page, pageSize }));
    }).then((result) => {
      if (!current || !result) return;
      if (page > 0 && page * pageSize >= result.total) { setPage(Math.max(0, Math.ceil(result.total / pageSize) - 1)); return; }
      setApplied({ ...result, sort, ascending, page, search });
      setNotice(`${result.total} recording${result.total === 1 ? "" : "s"} found.`);
    }).catch(() => { if (current) setError("Recording history could not be loaded. Your saved recordings are unchanged."); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [store, search, requestedSort, requestedAscending, requestedPage, revision, refresh]);

  const loadChildren = async (recordingId: string) => {
    const request = (childRequests.current.get(recordingId) ?? 0) + 1;
    childRequests.current.set(recordingId, request);
    setFileLoading((value) => ({ ...value, [recordingId]: true }));
    setFileErrors((value) => ({ ...value, [recordingId]: "" }));
    try {
      const children = await readHistoryMetadata(store.children(recordingId));
      if (mounted.current && childRequests.current.get(recordingId) === request) setFiles((value) => ({ ...value, [recordingId]: children }));
    } catch {
      if (mounted.current && childRequests.current.get(recordingId) === request) setFileErrors((value) => ({ ...value, [recordingId]: "Saved files could not be loaded. Try again." }));
    } finally {
      if (mounted.current && childRequests.current.get(recordingId) === request) setFileLoading((value) => ({ ...value, [recordingId]: false }));
    }
  };
  const reloadExpanded = useEffectEvent(() => {
    for (const recordingId of expanded) void loadChildren(recordingId);
  });
  useEffect(() => {
    const timer = setTimeout(() => reloadExpanded(), 0);
    return () => clearTimeout(timer);
  }, [store, revision]);

  const toggle = (recordingId: string) => {
    const opening = !expanded.has(recordingId);
    setExpanded((value) => { const next = new Set(value); if (opening) next.add(recordingId); else next.delete(recordingId); return next; });
    if (opening) void loadChildren(recordingId);
  };
  const showEditor = (value: HistoryEditor, button: HTMLElement) => {
    openButton.current = button;
    returnDisclosure.current = document.getElementById(`${id}-disclosure-${value.row.id}`);
    setEditor(value);
  };
  const closeEditor = () => setEditor(undefined);
  const simpleAction = async (recordingId: string, action: () => Promise<void>) => {
    setActionErrors((value) => ({ ...value, [recordingId]: "" }));
    try { await action(); }
    catch { if (mounted.current) setActionErrors((value) => ({ ...value, [recordingId]: "This action could not be completed. Try again; your saved files are unchanged." })); }
  };
  const generate = async (row: RecordingHistoryRow, kinds: RecordingHistoryKind[], prompt = "", previous?: RecordingHistoryFile) => {
    if (controllers.current.has(row.id) || !kinds.length) return;
    const controller = new AbortController();
    controllers.current.set(row.id, controller);
    setExpanded((value) => new Set(value).add(row.id));
    setRowErrors((value) => ({ ...value, [row.id]: "" }));
    const label = previous ? `Regenerating ${previous.fileName}` : `Generating ${kinds.map((kind) => HISTORY_OUTPUTS.find((output) => output.kind === kind)?.label).join(", ")} for ${row.title}`;
    setWork((value) => ({ ...value, [row.id]: { text: "Starting…", label, controller } }));
    const settled = await Promise.allSettled(kinds.map(async (kind) => {
      const outcome = await onGenerate(row.id, kind, prompt, previous, (text) => {
        if (mounted.current && !controller.signal.aborted) setWork((value) => ({ ...value, [row.id]: { text, label, controller } }));
      }, controller.signal);
      if (mounted.current) await loadChildren(row.id);
      return outcome;
    }));
    controllers.current.delete(row.id);
    if (!mounted.current) return;
    setWork((value) => { const next = { ...value }; delete next[row.id]; return next; });
    const failed = settled.filter((result) => result.status === "rejected").length;
    if (failed) setRowErrors((value) => ({ ...value, [row.id]: controller.signal.aborted ? "Generation cancelled. Completed files remain available." : settled.flatMap((result, index) => result.status === "rejected" ? [`${HISTORY_OUTPUTS.find(output => output.kind === kinds[index])?.label}: ${result.reason instanceof Error ? result.reason.message : "Generation failed. Try again."}`] : []).join(" ") }));
    const archivePending = settled.filter((result) => result.status === "fulfilled" && result.value === "archive-pending").length;
    setNotice(archivePending ? "Generated files are ready. Retry saving the pending files to Recording history." : failed ? `Generation for ${row.title} finished with ${failed} unavailable output${failed === 1 ? "" : "s"}.` : `Files for ${row.title} are ready.`);
  };
  const download = (file: RecordingHistoryFile) => simpleAction(file.recordingId, async () => {
    const blob = await store.openFile(file.id);
    requestLectureFileDownload({ ...file, blob });
  });
  const sortBy = (next: "name" | "date") => {
    const currentSort = error ? sort : requestedSort;
    const currentAscending = error ? ascending : requestedAscending;
    setAscending(next === currentSort ? !currentAscending : next === "name"); setSort(next); setPage(0);
    if (error) setRefresh(value => value + 1);
  };

  return <Box component="section" aria-labelledby={`${id}-title`} sx={{
    minWidth: 0, mt: 3, border: 1, borderColor: "divider", borderRadius: 2, bgcolor: "background.paper",
    "& > .MuiAlert-root": { mx: 2, mb: 1 },
    "& .MuiButton-contained.MuiButton-colorPrimary:not(.Mui-disabled)": {
      color: "var(--text-on-accent)", backgroundColor: "var(--accent)",
      "&:hover, &.Mui-focusVisible": { backgroundColor: "var(--accent-hover)" },
    },
    "& .MuiButton-text.MuiButton-colorPrimary:not(.Mui-disabled)": {
      color: "var(--accent-ink)",
      "&:hover, &.Mui-focusVisible": { backgroundColor: "var(--surface-subtle)" },
    },
  }}>
    <Box sx={{ display: "grid", alignItems: "center", gap: 1.5, p: 2,
      gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "minmax(0, 1fr) minmax(12rem, 22rem)" } }}>
      <Typography component="h2" variant="h6" id={`${id}-title`}>Recording history</Typography>
      <TextField label="Search recordings by name" value={query} onChange={(event) => setQuery(event.target.value)} fullWidth size="small" type="search" />
    </Box>
    <Typography role="status" aria-atomic="true" variant="body2" color="text.secondary" sx={{ px: 2, pb: 1 }}>{notice}</Typography>
    {error && <Alert severity="error" action={<Button color="inherit" onClick={() => setRefresh((value) => value + 1)}>Retry</Button>}>{error} {applied && `Showing the last successful results for ${applied.search ? `“${applied.search}”` : "all recordings"}, page ${applied.page + 1}.`}</Alert>}
    {loading && <LoadingStatus>{applied ? "Updating recording history…" : "Loading recording history…"}</LoadingStatus>}
    <TableContainer aria-busy={loading} sx={{ mt: 1, maxWidth: "100%", overflowX: "auto" }}>
      <Table size="small" role="table" aria-label="Recording history" sx={{ tableLayout: "fixed", "@media(max-width:899px)": { display: "block" } }}>
        <TableHead sx={{ bgcolor: "action.hover", "& th": { fontWeight: 600 }, "@media(max-width:899px)": { display: "block", "& th:nth-of-type(n+3)": { display: "none" } } }}><TableRow role="row" sx={{ ...rowStyle, "@media(max-width:899px)": { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))" } }}>
          <TableCell role="columnheader" scope="col" aria-sort={sort === "name" ? ascending ? "ascending" : "descending" : undefined} sx={{ ...cell, width: { md: "32%" }, paddingInlineStart: { md: "calc(12px + 44px)" } }}><TableSortLabel component="button" type="button" active={sort === "name"} direction={sort === "name" && ascending ? "asc" : "desc"} onClick={() => sortBy("name")}><Box component="span" sx={{ display: { xs: "inline", md: "none" } }}>Sort by </Box>Name</TableSortLabel></TableCell>
          <TableCell role="columnheader" scope="col" aria-sort={sort === "date" ? ascending ? "ascending" : "descending" : undefined} sx={cell}><TableSortLabel component="button" type="button" active={sort === "date"} direction={sort === "date" && ascending ? "asc" : "desc"} onClick={() => sortBy("date")}><Box component="span" sx={{ display: { xs: "inline", md: "none" } }}>Sort by </Box>Date</TableSortLabel></TableCell>
          <TableCell role="columnheader" scope="col" sx={cell}>Duration / version</TableCell><TableCell role="columnheader" scope="col" sx={{ ...cell, width: { md: "42%" } }}>Generate</TableCell>
        </TableRow></TableHead>
        <TableBody sx={{ "@media(max-width:899px)": { display: "block" } }}>
          {!rows.length && !loading && !error && <TableRow role="row" sx={rowStyle}><TableCell role="cell" colSpan={4}>{applied?.search ? "No recordings match this name." : "Record or upload a video to start your history."}</TableCell></TableRow>}
          {rows.map((row) => {
            const children = files[row.id] ?? [];
            const visible = historyVersions(children, earlier.has(row.id));
            const latest = historyVersions(children, false);
            const olderCount = children.length - latest.length;
            const duplicates = rows.filter(other => other.title === row.title);
            const basis = row.dateBasis === "file-modified" ? "File modified" : row.dateBasis === "imported" ? "Imported" : "Saved";
            const timestamp = new Date(row.createdAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "medium" });
            const matchingTime = duplicates.filter(other => other.createdAt.slice(0, 19) === row.createdAt.slice(0, 19));
            const identical = matchingTime.length > 1;
            const shortId = row.id.slice(-8);
            const sourceId = matchingTime.some(other => other.id !== row.id && other.id.endsWith(shortId)) ? row.id : shortId;
            const context = duplicates.length > 1 ? `${row.title}, ${basis} ${timestamp}${identical ? `, ID ${sourceId}` : ""}` : row.title;
            return <Fragment key={row.id}>
              <TableRow role="row" hover sx={rowStyle}>
                <TableCell role="cell" sx={cell}><Box sx={{ display: "grid", gridTemplateColumns: "44px minmax(0, 1fr)", alignItems: "start" }}>
                  <IconButton id={`${id}-disclosure-${row.id}`} aria-label={`${expanded.has(row.id) ? "Hide" : "Show"} files for ${context}`} aria-expanded={expanded.has(row.id)} aria-controls={`${id}-${row.id}`} onClick={() => toggle(row.id)} sx={{ minWidth: 44, minHeight: 44 }}>{expanded.has(row.id) ? <RecordingHistoryIcon kind="collapse" /> : <RecordingHistoryIcon kind="expand" />}</IconButton>
                  <Box><Typography sx={{ fontWeight: 600 }}>{row.title}</Typography>{row.originalName !== row.title && <Typography variant="caption" color="text.secondary">{row.originalName}</Typography>}{identical && <Typography variant="caption" sx={{ display: "block" }}>ID {sourceId}</Typography>}
                    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, max-content)", justifyContent: "start" }}>
                      <Button size="small" aria-label={`Play original ${context}`} onClick={event => showViewer({ row }, event.currentTarget)}>Play</Button>
                      <Button size="small" aria-label={`Download original ${context}`} onClick={() => void simpleAction(row.id, () => downloadOriginalRecording(store, row))}>Download</Button>
                    </Box>
                  </Box>
                </Box></TableCell>
                <TableCell role="cell" sx={{ ...cell, color: "text.secondary", fontVariantNumeric: "tabular-nums", typography: "body2" }}><Box component="time" dateTime={row.createdAt} title={`${basis} ${timestamp}`}>{duplicates.length === 1 && <Box component="span" sx={{ display: { xs: "inline", md: "none" } }}>{basis} </Box>}{duplicates.length > 1 ? `${basis} ${timestamp}` : historyDate(row.createdAt)}</Box></TableCell><TableCell role="cell" sx={{ ...cell, color: "text.secondary", fontVariantNumeric: "tabular-nums" }}><Box component="span" sx={{ display: { xs: "inline", md: "none" } }}>Duration </Box>{historyDuration(row.duration)}</TableCell>
                <TableCell role="cell" sx={cell}><RecordingHistoryRowActions
                  context={context} ready={projectReady} busy={!!work[row.id]}
                  onGenerate={kinds => void generate(row, kinds)}
                  onPreview={() => void simpleAction(row.id, () => onPreview(row.id))}
                  onEdit={(mode, button) => showEditor({ row, mode }, button)}
                /></TableCell>
              </TableRow>
              {(work[row.id] || rowErrors[row.id] || actionErrors[row.id]) && <TableRow><TableCell colSpan={4}>
                {work[row.id] && <Box sx={actions}><Box><LoadingStatus>{work[row.id].label}</LoadingStatus><Typography aria-hidden="true" variant="body2">{work[row.id].text}</Typography></Box><Button onClick={() => work[row.id].controller.abort()}>Cancel generation</Button></Box>}
                {rowErrors[row.id] && <Alert severity="error">{rowErrors[row.id]}</Alert>}
                {actionErrors[row.id] && <Alert severity="error">{actionErrors[row.id]}</Alert>}
              </TableCell></TableRow>}
              {expanded.has(row.id) && <TableRow role="row" sx={rowStyle}><TableCell role="cell" colSpan={4} sx={{ p: 0 }}><Box id={`${id}-${row.id}`} role="group" aria-label={`Generated files for ${row.title}`} sx={{ bgcolor: "action.hover", borderInlineStart: "3px solid", borderColor: "primary.main", mx: { xs: 1, md: 2 }, my: 0.5, p: 1 }}>
                {fileLoading[row.id] && <LoadingStatus>Loading saved files…</LoadingStatus>}
                {fileErrors[row.id] && <Alert severity="error" action={<Button onClick={() => void loadChildren(row.id)}>Retry files</Button>}>{fileErrors[row.id]}</Alert>}
                {!fileLoading[row.id] && !fileErrors[row.id] && !children.length && <Typography sx={{ p: 2 }}>No generated files yet. Choose an output above.</Typography>}
                {visible.length > 0 && <Table size="small" role="table" aria-label={`Files for ${row.title}`} sx={{ tableLayout: "fixed", "@media(max-width:899px)": { display: "block" } }}>
                  <Box component="colgroup" sx={{ "@media(max-width:899px)": { display: "none" } }}>{["34%", "16%", "16%", "34%"].map((width, index) => <Box component="col" key={index} sx={{ width }} />)}</Box>
                  <TableHead sx={{ position: "absolute", width: "1px", height: "1px", p: 0, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" }}><TableRow role="row">
                    {["Output file", "Creation date", "Version and status", "File actions"].map((heading) => <TableCell key={heading} role="columnheader" scope="col">{heading}</TableCell>)}
                  </TableRow></TableHead>
                  <TableBody sx={{ "@media(max-width:899px)": { display: "block" } }}>
                  {visible.map((file) => <TableRow role="row" key={file.id} sx={rowStyle}>
                    <TableCell role="cell" sx={{ ...cell, width: { md: "32%" }, pl: { xs: 3, sm: 7 } }}><Typography variant="body2" sx={{ fontWeight: 600 }}>{file.fileName}</Typography><Typography variant="caption">{file.label}</Typography></TableCell>
                    <TableCell role="cell" sx={cell}>{historyDate(file.createdAt)}</TableCell>
                    <TableCell role="cell" sx={cell}>Version {file.version} · {latest.some(candidate => candidate.id === file.id) ? "Latest" : "Earlier"}</TableCell>
                    <TableCell role="cell" sx={{ ...cell, width: { md: "32%" } }}><Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 5.5rem),max-content))", justifyContent: "start", gap: 0.5 }}>
                      <Button size="small" aria-label={`${historyViewLabel(file)} ${file.fileName}, version ${file.version}`} onClick={event => showViewer({ row, file }, event.currentTarget)}>{historyViewLabel(file)}</Button>
                      {file.variant === "announcement" && <>
                        <Button size="small" aria-label={`Edit ${file.fileName}, version ${file.version}`} onClick={event => showViewer({ row, file, editing: true }, event.currentTarget)}>Edit</Button>
                        <Button size="small" aria-label={`Copy ${file.fileName}, version ${file.version}`} onClick={() => void simpleAction(row.id, async () => {
                          if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
                            const content = store.openFile(file.id).then(async blob => new Blob([await blob.text()], { type: "text/plain" }));
                            await navigator.clipboard.write([new ClipboardItem({ "text/plain": content })]);
                          } else await navigator.clipboard.writeText(await (await store.openFile(file.id)).text());
                          setNotice("Announcement Markdown copied.");
                        })}>Copy</Button>
                      </>}
                      <Button size="small" aria-label={`Download ${file.fileName}, version ${file.version}`} onClick={() => void download(file)}>Download</Button><Button disabled={!projectReady || !!work[row.id]} aria-label={`Regenerate ${file.fileName}, version ${file.version}`} onClick={(event) => showEditor({ row, file, mode: "regenerate" }, event.currentTarget)}>Regenerate</Button></Box></TableCell>
                  </TableRow>)}
                </TableBody></Table>}
                {olderCount > 0 && <Button size="small" aria-expanded={earlier.has(row.id)} onClick={() => setEarlier((value) => { const next = new Set(value); if (next.has(row.id)) next.delete(row.id); else next.add(row.id); return next; })}>{earlier.has(row.id) ? "Hide earlier versions" : `Earlier versions (${olderCount})`}</Button>}
              </Box></TableCell></TableRow>}
            </Fragment>;
          })}
        </TableBody>
      </Table>
    </TableContainer>
    <TablePagination component="div" count={total} page={page} rowsPerPage={pageSize} rowsPerPageOptions={[pageSize]} onPageChange={(_, next) => setPage(next)} sx={{ ".MuiTablePagination-toolbar": { display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", p: 0 }, ".MuiTablePagination-spacer": { display: "none" }, ".MuiTablePagination-displayedRows": { whiteSpace: "normal" } }} />
    {viewer && <RecordingHistoryViewer target={viewer} store={store} trigger={openButton} fallback={returnDisclosure} onClose={() => setViewer(undefined)} onSaved={() => { pendingFocus.current = viewer.row.id; void loadChildren(viewer.row.id); setNotice("Edited announcement saved as a new version."); }} />}
    {editor && <RecordingHistoryDialog key={`${editor.row.id}-${editor.file?.id ?? editor.mode}`} editor={editor} restoreFocusRef={openButton} fallbackFocusRefs={[returnDisclosure]} onClose={closeEditor} onSubmit={async (value) => {
      if (editor.mode === "rename") { await store.rename(editor.row.id, value.title); onRename?.(editor.row.id, value.title.trim()); setRefresh((current) => current + 1); }
      else void generate(editor.row, value.kinds, value.prompt, editor.file);
    }} />}
  </Box>;
}
