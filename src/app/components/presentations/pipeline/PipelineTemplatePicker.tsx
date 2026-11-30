"use client";

import Box from "@mui/material/Box";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, MenuItem, TextField, Typography } from "@mui/material";
import {
  getPowerPointTemplateLibraryAction,
  listPowerPointTemplateLibrariesAction,
  reusePowerPointTemplateLibraryAction,
} from "@/app/actions/powerpoint-template-library";
import { listDeckTemplateFilesAction, type DeckTemplateFileMeta } from "@/app/actions/deck-template-files";
import { recordSessionDiagnosticEntry } from "@/lib/session-diagnostic-log";
import DeckTemplatePicker from "../DeckTemplatePicker";
import {
  chooseRawTemplate,
  createTemplateChoiceGate,
  initialTemplateChoiceState,
  pipelineLibraryLabel,
  reduceTemplateChoice,
  resolveLibraryChoiceIfCurrent,
  type PipelineLibraryActions,
  type PipelineTemplateChoice,
  type TemplateChoiceState,
} from "./template-choice";
import type { LibraryMeta } from "@/lib/powerpoint-template-library/types";
import { LoadingStatus } from "@/app/components/ui/AppLoading";

type Props = {
  effectiveChoice: PipelineTemplateChoice;
  rawTemplateFileId: string;
  onRawTemplateFileIdChange: (id: string) => void;
  onChoiceChange: (choice: PipelineTemplateChoice) => void;
  onResolutionPendingChange: (pending: boolean) => void;
  disabled: boolean;
};

const libraryActions: PipelineLibraryActions = {
  getLibrary: getPowerPointTemplateLibraryAction,
  reuseLibrary: reusePowerPointTemplateLibraryAction,
};

function diagnostic(operation: string, outcome: "success" | "failure", code = ""): void {
  recordSessionDiagnosticEntry({
    at: new Date().toISOString(),
    surface: "templates",
    operation,
    label: operation === "pipeline_template_library_select" ? "Select saved PowerPoint library" : "Select pipeline PowerPoint template",
    institution: "",
    course: "",
    outcome,
    durationMs: 0,
    ...(code ? { error: code, code } : {}),
  });
}

function currentChoiceFromRaw(id: string, templates: DeckTemplateFileMeta[]): PipelineTemplateChoice {
  if (!id) return { kind: "own" };
  const match = templates.find((template) => template.id === id);
  return chooseRawTemplate(id, match?.name ?? "Uploaded PowerPoint");
}

export default function PipelineTemplatePicker({ effectiveChoice, rawTemplateFileId, onRawTemplateFileIdChange, onChoiceChange, onResolutionPendingChange, disabled }: Props) {
  const gate = useRef(createTemplateChoiceGate());
  const observedRawId = useRef(rawTemplateFileId);
  const [rawTemplates, setRawTemplates] = useState<DeckTemplateFileMeta[]>([]);
  const [libraries, setLibraries] = useState<LibraryMeta[]>([]);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [librariesTruncated, setLibrariesTruncated] = useState(false);
  const [librariesSnapshotUncertain, setLibrariesSnapshotUncertain] = useState(false);
  const [libraryListLoading, setLibraryListLoading] = useState(true);
  const [libraryListError, setLibraryListError] = useState<string | null>(null);
  const [choiceState, setChoiceState] = useState<TemplateChoiceState>(() => initialTemplateChoiceState(effectiveChoice));
  const choiceStateRef = useRef(choiceState);
  useEffect(() => { choiceStateRef.current = choiceState; }, [choiceState]);

  const dispatch = useCallback((event: Parameters<typeof reduceTemplateChoice>[1]) => {
    setChoiceState((previous) => reduceTemplateChoice(previous, event));
  }, []);

  useEffect(() => () => {
    gate.current.invalidate();
    onResolutionPendingChange(false);
  }, [onResolutionPendingChange]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([listPowerPointTemplateLibrariesAction(), listDeckTemplateFilesAction()]).then(([libraryResult, rawResult]) => {
      if (cancelled) return;
      if ("error" in libraryResult) {
        setLibraryListError(libraryResult.error);
      } else {
        setLibraries(libraryResult.libraries);
        setLibrariesTruncated(libraryResult.truncated);
        setLibrariesSnapshotUncertain(libraryResult.snapshotUncertain);
        setLibraryListError(null);
      }
      if (!("error" in rawResult)) {
        setRawTemplates(rawResult.templates);
        const current = currentChoiceFromRaw(rawTemplateFileId, rawResult.templates);
        const active = choiceStateRef.current.choice;
        if (current.kind === "raw" && active.kind === "raw" && current.sourceFileId === active.sourceFileId && gate.current.current(choiceStateRef.current.generation)) {
          const generation = choiceStateRef.current.generation;
          dispatch({ type: "raw-selected", generation, sourceFileId: current.sourceFileId, name: current.name });
          onChoiceChange(current);
        }
      }
      setLibraryListLoading(false);
    }).catch(() => {
      if (!cancelled) {
        setLibraryListError("Could not load saved PowerPoint libraries. Retry or keep using the current template choice.");
        setLibraryListLoading(false);
      }
    });
    return () => { cancelled = true; };
  // Selection callbacks are intentionally omitted so a later choice does not restart the load.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshVersion]);

  useEffect(() => {
    if (rawTemplateFileId === observedRawId.current) return;
    observedRawId.current = rawTemplateFileId;
    const generation = gate.current.next();
    const choice = currentChoiceFromRaw(rawTemplateFileId, rawTemplates);
    dispatch({ type: "external-raw-changed", generation, sourceFileId: choice.kind === "raw" ? choice.sourceFileId : "", name: choice.kind === "raw" ? choice.name : "" });
    onChoiceChange(choice);
  }, [rawTemplateFileId, rawTemplates, dispatch, onChoiceChange]);

  async function selectLibrary(libraryId: string) {
    if (disabled || choiceState.libraryLoading) return;
    if (!libraryId) { clearChoice(); return; }
    const generation = gate.current.next();
    onResolutionPendingChange(true);
    dispatch({ type: "begin-library-resolution", generation });
    try {
      await resolveLibraryChoiceIfCurrent(libraryId, libraryActions, gate.current, generation, (result) => {
        if ("error" in result) {
          dispatch({ type: "library-failed", generation, error: result.error });
          diagnostic("pipeline_template_library_select", "failure", result.error.code ?? "PPT_SELECTION");
          return;
        }
        observedRawId.current = "";
        onRawTemplateFileIdChange("");
        dispatch({ type: "library-resolved", generation, choice: result.choice });
        onChoiceChange(result.choice);
        diagnostic("pipeline_template_library_select", "success");
      }, libraries);
    } finally {
      if (gate.current.current(generation)) onResolutionPendingChange(false);
    }
  }

  function selectRaw(id: string) {
    const generation = gate.current.next();
    observedRawId.current = id;
    onRawTemplateFileIdChange(id);
    const choice = currentChoiceFromRaw(id, rawTemplates);
    dispatch({ type: "raw-selected", generation, sourceFileId: choice.kind === "raw" ? choice.sourceFileId : "", name: choice.kind === "raw" ? choice.name : "" });
    onResolutionPendingChange(false);
    onChoiceChange(choice);
    diagnostic("pipeline_template_raw_select", "success");
  }

  function clearChoice() {
    const generation = gate.current.invalidate();
    observedRawId.current = "";
    onRawTemplateFileIdChange("");
    dispatch({ type: "cleared", generation });
    onResolutionPendingChange(false);
    onChoiceChange({ kind: "own" });
  }

  // PipelineTab owns the effective selection across stage unmounts. The raw
  // file id alone cannot represent a saved-library choice because that choice
  // deliberately clears the raw id.
  const currentChoice = effectiveChoice;
  const selectedLibraryId = currentChoice.kind === "library" ? currentChoice.libraryId : "";
  const selectedLibrary = libraries.find((library) => library.id === selectedLibraryId);
  const sourceFile = selectedLibrary ? rawTemplates.find((item) => item.id === selectedLibrary.sourceFileId) : undefined;
  const effectiveLabel = currentChoice.kind === "own"
    ? "Generated deck design"
    : currentChoice.kind === "raw"
      ? `Uploaded PowerPoint: ${currentChoice.name}`
      : `Saved library: ${selectedLibrary ? pipelineLibraryLabel(selectedLibrary, libraries) : currentChoice.name}${sourceFile ? ` — ${sourceFile.fileName}` : ""}`;

  return (
    <Box component="fieldset" disabled={disabled} style={{ border: 0, margin: 0, minWidth: 0, padding: 0 }}>
      <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      <Typography variant="subtitle2">Effective PowerPoint template</Typography>
      <Typography variant="body2" color="text.secondary" aria-live="polite">{effectiveLabel}</Typography>
      <DeckTemplatePicker selectedId={rawTemplateFileId} onSelectId={selectRaw} />
      <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
        <TextField select size="small" id="pipeline-saved-library" label="Saved PowerPoint library" value={selectedLibraryId} disabled={disabled || choiceState.libraryLoading} onChange={(event) => void selectLibrary(event.target.value)} sx={{ minWidth: 240 }}>
          <MenuItem value="">Use no saved library</MenuItem>
          {currentChoice.kind === "library" && !selectedLibrary && <MenuItem value={currentChoice.libraryId}>{currentChoice.name} ({currentChoice.libraryId}) - not in loaded list</MenuItem>}
          {libraries.map((library) => {
            const source = rawTemplates.find((item) => item.id === library.sourceFileId);
            return <MenuItem key={library.id} value={library.id}>{pipelineLibraryLabel(library, libraries)}{source ? ` — ${source.fileName}` : ""}</MenuItem>;
          })}
        </TextField>
        {choiceState.libraryLoading && <LoadingStatus component="p">Checking saved library…</LoadingStatus>}
        {currentChoice.kind !== "own" && <Button size="small" onClick={clearChoice} sx={{ textTransform: "none" }}>Clear effective template</Button>}
      </Box>
      {choiceState.libraryError && <Alert severity="error">{choiceState.libraryError.error}</Alert>}
      {libraryListError && <Alert severity="error">{libraryListError}</Alert>}
      {librariesTruncated && <Alert severity="warning">Only the most recently updated 5,000 library records are loaded. Older libraries may be missing.</Alert>}
      {librariesSnapshotUncertain && <Alert severity="info">Libraries were loaded in batches. Changes made while loading may not appear; reload if a library is missing.</Alert>}
      <Button size="small" onClick={() => { setLibraryListLoading(true); setLibraryListError(null); setRefreshVersion((version) => version + 1); }} disabled={libraryListLoading}>Reload saved libraries</Button>
      {!libraryListLoading && !libraryListError && libraries.length === 0 && <Typography variant="body2" color="text.secondary">No saved libraries are available. Create one in PowerPoint Templates.</Typography>}
      </Box>
    </Box>
  );
}
