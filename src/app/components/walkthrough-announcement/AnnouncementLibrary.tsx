"use client";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, useState } from "react";
import { Button, TextField, Dialog, DialogTitle, DialogContent, DialogActions } from "@mui/material";
import styles from "../../page.module.css";
import controls from "../recording/RecordingControls.module.css";
import { type AnnouncementLibraryController, type LibraryState, importAnnouncementLibraryFiles } from "./announcement-library-controller";
import { useAnnouncementLibraryDeparture } from "./useAnnouncementLibrary";
import PreviousAnnouncementEditor from "./PreviousAnnouncementEditor";
import type { TemplateChoice } from "./announcement-draft-slots";
export default function AnnouncementLibrary({ controller, state, enabled, canAddDraft, showAddDraft = true, addDraft, onUseTemplate, onUseBoth, weeklyTemplateId, midweekTemplateId, onRemoved }: {
  controller: AnnouncementLibraryController; state: LibraryState; enabled: boolean; canAddDraft: boolean; showAddDraft?: boolean;
  addDraft: (choice: TemplateChoice) => void; onUseTemplate?: (choice: TemplateChoice, role: "weekly" | "midweek") => void; onUseBoth?: (choice: TemplateChoice) => void; weeklyTemplateId?: string; midweekTemplateId?: string; onRemoved: (id: string) => void;
}) {
  const departure = useAnnouncementLibraryDeparture(controller);
  const addButton = useRef<HTMLButtonElement>(null);
  const bodyInputs = useRef(new Map<string, HTMLDivElement>());
  const [armed, setArmed] = useState<string | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  function add() { const id = controller.add(); requestAnimationFrame(() => { if (id) bodyInputs.current.get(id)?.focus(); }); }
  useEffect(() => {
    if (enabled) controller.ensureBlank();
  }, [controller, enabled, state.cards, state.load]);
  async function importFiles(files: FileList | null) {
    const result = await importAnnouncementLibraryFiles(controller, Array.from(files ?? []));
    if (!controller.isDisposed()) setImportErrors(result.errors);
  }

  async function remove(id: string) {
    if (await controller.remove(id)) { onRemoved(id); setArmed(null); addButton.current?.focus(); }
  }
  return <Box component="fieldset" className={controls.section}>
    <Box component="legend" className={controls.sectionLegend}>Previous announcements</Box>
    <Dialog open={departure.confirming} onClose={departure.stay} aria-labelledby="announcement-library-departure-title">
      <DialogTitle id="announcement-library-departure-title">Leave unsaved announcements?</DialogTitle>
      <DialogContent>Unsaved or unconfirmed changes may be lost. Stay to save or retry, or discard your local changes.</DialogContent>
      <DialogActions><Button onClick={departure.stay}>Stay</Button><Button onClick={departure.discard}>Discard changes</Button></DialogActions>
    </Dialog>
    <Typography component="p" variant="inherit">Paste a previous announcement below. Once it says Saved, choose Use for weekly overview or Use for midweek reminder. Use for both is available when neither announcement has a chosen format or draft. Existing draft text stays in place; regenerate to apply a new format.</Typography>
    <Typography component="p" variant="inherit">Each announcement: at most 16,000 characters and 32 KiB of text. Labels: at most 120 characters.</Typography>
    {!enabled ? <Typography component="p" variant="inherit">Select a course and sign in to edit its library.</Typography> : <>
      <Box role="status" aria-live="polite">
        {state.load === "loading" && "Loading announcements..."}
        {state.load === "loaded" && state.cards.length === 0 && "Preparing a field for your announcement."}
        {state.load === "failed" && "Could not load announcements."}
        {state.load === "timedout" && "Loading is taking longer than expected."}
      </Box>
      {(state.load === "failed" || state.load === "timedout") && <Button size="small" variant="outlined" type="button" onClick={() => void controller.load()}>Retry loading announcements</Button>}
      <Button size="small" variant="outlined" type="button" ref={addButton} onClick={add}>Add previous announcement</Button>
      <Button component="label" size="small" variant="outlined">Import TXT or MD files<input hidden type="file" accept=".txt,.md,text/plain,text/markdown" multiple onChange={e => { void importFiles(e.target.files); e.target.value = ""; }} /></Button>
      {importErrors.map((error, index) => <Typography component="p" variant="inherit" role="alert" key={index}>{error}</Typography>)}
      {[...state.cards].sort((a, b) => Number(!!b.local) - Number(!!a.local)).map((card, index) => <Box component="section" className={`${styles.card} ${styles.form}`} key={card.id} aria-label={`Announcement ${index + 1}`}>
        <Typography component="p" variant="inherit" className={styles.fieldHint}>Paste previous announcement {index + 1}</Typography>
        <PreviousAnnouncementEditor label={`Paste previous announcement ${index + 1}`} value={card.exemplarText} disabled={card.deleting}
          inputRef={node => { if (node) bodyInputs.current.set(card.id, node); else bodyInputs.current.delete(card.id); }}
          onChange={value => controller.edit(card.id, "exemplarText", value)} />
        <TextField fullWidth size="small" id={`library-label-${card.id}`} label={`Previous announcement ${index + 1} label (optional)`}
          value={card.label} disabled={card.deleting} onChange={e => controller.edit(card.id, "label", e.target.value)} />
        <Typography component="p" variant="inherit" role="status" aria-live="polite">{card.deleting ? "Removing..." : card.status}</Typography>
        {card.error && <Typography component="p" variant="inherit" role="alert">{card.error}</Typography>}
        {card.status === "Could not save" && <Button size="small" variant="outlined" type="button" disabled={card.deleting} onClick={() => void controller.retry(card.id)}>Retry saving announcement {index + 1}</Button>}
        {onUseTemplate && card.acknowledged && <Box className={styles.ghActions}>
          {onUseBoth && <Button size="small" variant="contained" type="button" aria-label={`Use announcement ${index + 1} for available announcements`} disabled={card.status !== "Saved" || card.deleting} onClick={() => {
            const entry = card.acknowledged; if (entry) onUseBoth({ kind: "saved", exemplarId: entry.id, label: entry.label || "Untitled announcement", outline: entry.outline });
          }}>Use for both announcements</Button>}
          <Button size="small" variant="outlined" type="button" aria-label={`Use announcement ${index + 1} for weekly overview`} disabled={card.status !== "Saved" || card.deleting} onClick={() => {
            const entry = card.acknowledged; if (entry) onUseTemplate({ kind: "saved", exemplarId: entry.id, label: entry.label || "Untitled announcement", outline: entry.outline }, "weekly");
          }}>{weeklyTemplateId === card.id ? "Selected for weekly overview" : "Use for weekly overview"}</Button>
          <Button size="small" variant="outlined" type="button" aria-label={`Use announcement ${index + 1} for midweek reminder`} disabled={card.status !== "Saved" || card.deleting} onClick={() => {
            const entry = card.acknowledged; if (entry) onUseTemplate({ kind: "saved", exemplarId: entry.id, label: entry.label || "Untitled announcement", outline: entry.outline }, "midweek");
          }}>{midweekTemplateId === card.id ? "Selected for midweek reminder" : "Use for midweek reminder"}</Button>
        </Box>}
        {showAddDraft && <Button size="small" variant="outlined" type="button" aria-label={`Add a draft from this announcement ${index + 1}`} disabled={!canAddDraft || card.status !== "Saved" || card.deleting} onClick={() => {
          const entry = card.acknowledged; if (entry) addDraft({ kind: "saved", exemplarId: entry.id, label: entry.label || "Untitled announcement", outline: entry.outline });
        }}>Add a draft from this</Button>}
        {armed === card.id ? <>
          <Typography component="p" variant="inherit">Remove this announcement from your saved library?</Typography>
          <Button size="small" variant="outlined" type="button" disabled={card.deleting} onClick={() => void remove(card.id)}>Confirm remove announcement {index + 1}</Button>
          <Button size="small" variant="outlined" type="button" disabled={card.deleting} onClick={() => setArmed(null)}>Cancel removal</Button>
        </> : <Button size="small" variant="outlined" type="button" disabled={card.deleting} onClick={() => setArmed(card.id)}>Remove announcement {index + 1}</Button>}
      </Box>)}
    </>}
  </Box>;
}
