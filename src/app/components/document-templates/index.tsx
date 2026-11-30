"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import Button from "@mui/material/Button";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { useEffect, useRef, useState } from "react";
import { abstractDocumentTemplateAction, downloadDocumentTemplateAction, getDocumentTemplateAction, listDocumentTemplatesAction, saveDocumentTemplateAction } from "@/app/actions/document-template-files";
import { PDF_DISCLOSURE, type DocumentDefinition, type DocumentTemplateMeta, type DocumentTemplateReview, type DocumentReviewParagraph, type DocumentUpload } from "@/lib/document-templates/types";
import { createDocumentRequestGate, documentOperation, downloadDocument, previewReviewedDocument, readDocumentFile, reviewDocumentProposal } from "./panel-logic";
import TabHeader from "../TabHeader";
import styles from "../template-tools.module.css";
import AppDisclosure from "@/app/components/ui/AppDisclosure";
import { AppInput, AppTextarea } from "@/app/components/ui/AppFormField";

type Props = { onUseInSlideDeckCreation?: () => void };
type OpenTemplate = DocumentTemplateReview;
export default function DocumentTemplates(props: Props) {
  void props;
  const [templates, setTemplates] = useState<DocumentTemplateMeta[]>([]);
  const [upload, setUpload] = useState<DocumentUpload | null>(null);
  const [opened, setOpened] = useState<OpenTemplate | null>(null);
  const [name, setName] = useState("");
  const [proposal, setProposal] = useState("");
  const [definition, setDefinition] = useState<DocumentDefinition | null>(null);
  const [review, setReview] = useState<DocumentReviewParagraph[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const gate = useRef(createDocumentRequestGate());
  const busyRef = useRef(false);
  useEffect(() => {
    const requests = gate.current;
    const token = requests.next();
    void documentOperation("load", listDocumentTemplatesAction).then((result) => { if (!requests.current(token)) return; if ("error" in result) setError(result.error); else setTemplates(result.templates); });
    return () => requests.invalidate();
  }, []);
  async function run(task: (token: number) => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    const token = gate.current.next();
    try { await task(token); } catch { if (gate.current.current(token)) setError("The request failed. Try again."); }
    finally { if (gate.current.current(token)) setBusy(false); busyRef.current = false; }
  }
  async function choose(file: File) {
    await run(async (token) => {
      const result = await documentOperation<{ base64: string }>("upload", async () => {
        try { return { base64: await readDocumentFile(file) }; } catch (e) { return { error: e instanceof Error ? e.message : "Could not read that file.", code: "upload_failed" }; }
      });
      if (!gate.current.current(token)) return;
      if ("error" in result) { setError(result.error); return; }
      setUpload({ fileName: file.name, base64: result.base64 }); setOpened(null); setName(file.name.replace(/\.(docx|pdf)$/i, "")); setProposal(""); setDefinition(null); setReview([]); setValues({}); setStatus("File ready. Select Abstract to propose reusable fields.");
    });
  }
  function parseProposal(): unknown { try { return JSON.parse(proposal); } catch { throw new Error("Enter valid proposal JSON."); } }
  async function open(id: string) {
    await run(async (token) => {
      const result = await documentOperation("reuse", () => getDocumentTemplateAction(id));
      if (!gate.current.current(token)) return;
      if ("error" in result) { setError(result.error); return; }
      setReview(result.template.review); setOpened(result.template); setUpload(null); setName(result.template.name); setDefinition(result.template.definition); setProposal(JSON.stringify(result.template.definition, null, 2)); setValues({}); setStatus("Saved template reopened. Enter values or edit its proposal.");
    });
  }
  async function save() {
    await run(async (token) => {
      let edited: unknown;
      try { edited = parseProposal(); } catch { setError("Enter valid proposal JSON before saving."); return; }
      const result = await documentOperation("save", () => saveDocumentTemplateAction(name, upload ?? { fileName: "", base64: "" }, edited, opened?.id));
      if (!gate.current.current(token)) return;
      if ("error" in result) { setError(result.error); return; }
      setStatus("Template saved. Reopen it from your library to fill it.");
      setTemplates((previous) => [result.template, ...previous.filter((t) => t.id !== result.template.id)]);
      // Reopen through persistence rather than promoting component state to saved authority.
      const recovered = await documentOperation("reuse", () => getDocumentTemplateAction(result.template.id));
      if (!gate.current.current(token)) return;
      if ("error" in recovered) { setError(recovered.error); return; }
      setReview(recovered.template.review); setOpened(recovered.template); setUpload(null); setDefinition(recovered.template.definition); setProposal(JSON.stringify(recovered.template.definition, null, 2)); setValues({});
    });
  }
  async function download(kind: "original" | "template" | "filled") {
    await run(async (token) => {
      const result = await documentOperation("download", () => downloadDocumentTemplateAction(opened!.id, kind, values));
      if (!gate.current.current(token)) return;
      if ("error" in result) setError(result.error); else { downloadDocument(result.base64, result.fileName); setStatus("Document downloaded."); }
    });
  }
  async function downloadReviewed() {
    await run(async (token) => {
      const result = await documentOperation("download", () => previewReviewedDocument(upload, opened?.id, proposal));
      if (!gate.current.current(token)) return;
      if ("error" in result) setError(result.error); else { downloadDocument(result.base64, result.fileName); setStatus("Reviewed proposal downloaded. Saved template unchanged."); }
    });
  }
  const mergedReview = reviewDocumentProposal(review, proposal);
  return <Box className={styles.page}>
    <TabHeader eyebrow="Presentations" title="Document Templates" subtitle="Upload a document, abstract its variable details into fields, review and save it, then fill it again without another model call." />
    <Box className={styles.documentWorkspace}>
      <Box className={styles.workflowColumn}>
        <Box component="section" className={styles.panel} aria-labelledby="document-source-heading">
          <Box component="header" className={styles.panelHeader}><Box><Typography component="h2" variant="h5" id="document-source-heading" className={styles.panelTitle}>Create from a document</Typography><Typography component="p" variant="inherit" className={styles.panelDescription}>Upload a source, then abstract reusable fields from its content.</Typography></Box></Box>
          <Typography component="p" variant="inherit" className={styles.notice}>{PDF_DISCLOSURE}</Typography>
          <Box className={styles.formStack}>
            <FormLabel className={styles.field}>Source document (DOCX or text-based PDF)<AppInput className={styles.input} type="file" accept=".docx,.pdf" disabled={busy} aria-describedby={busy ? "document-template-status" : undefined} onChange={(event) => { const file = event.target.files?.[0]; if (file) void choose(file); event.target.value = ""; }} /></FormLabel>
            {upload && <Box className={styles.selectedFile}><Typography component="p" variant="inherit">Selected: {upload.fileName}</Typography><Button className={proposal ? styles.secondaryButton : styles.primaryButton} type="button" disabled={busy} aria-describedby={busy ? "document-template-status" : undefined} onClick={() => void run(async (token) => {
              const result = await documentOperation("analyze", () => abstractDocumentTemplateAction(upload));
              if (!gate.current.current(token)) return;
              if ("error" in result) setError(result.error); else { setReview(result.proposal.review); setDefinition(result.proposal.definition); setProposal(JSON.stringify(result.proposal.definition, null, 2)); setStatus("Review the proposed fields and complete paragraph replacements before saving."); }
            })}>Abstract document</Button></Box>}
          </Box>
        </Box>

        {proposal && <Box component="section" className={styles.panel} aria-labelledby="document-review-heading">
          <Box component="header" className={styles.panelHeader}><Box><Typography component="h2" variant="h5" id="document-review-heading" className={styles.panelTitle}>Review reusable template</Typography><Typography component="p" variant="inherit" className={styles.panelDescription}>Adjust the proposed fields and paragraph replacements before saving.</Typography></Box></Box>
          <Box className={styles.formStack}>
            <FormLabel className={styles.field}>Template name<AppInput className={styles.input} maxLength={180} value={name} disabled={busy} aria-describedby={busy ? "document-template-status" : undefined} onChange={(e) => setName(e.target.value)} /></FormLabel>
            <Typography component="p" variant="inherit" className={styles.helperText}>Edit field labels, keys and complete replacement paragraphs below. Keep paragraph IDs unchanged. Omitted paragraphs remain untouched. Use {'{{field_key}}'} for declared fields. Save validates your edits.</Typography>
            <Box component="section" className={styles.paragraphReview} aria-labelledby="document-paragraphs-heading">
              <Box component="header" className={styles.panelHeader}><Box><Typography component="h3" variant="h6" id="document-paragraphs-heading" className={styles.subheading}>Document text and placeholders</Typography><Typography component="p" variant="inherit" className={styles.helperText}>Preview of current edits in source order. Save and proposal downloads validate edits.</Typography></Box></Box>
              <List component="ol" disablePadding sx={{ listStyle: "revert" }} className={styles.paragraphList}>{mergedReview.map((paragraph) => <ListItem disablePadding sx={{ display: "list-item" }} key={paragraph.id} className={styles.paragraphCard}>
                <Typography component="p" variant="inherit" className={styles.paragraphLabel}>{paragraph.id}: {paragraph.replaced ? "Proposed replacement" : "Retained text"}</Typography>
                <Typography component="p" variant="inherit" className={styles.paragraphText}>{paragraph.templateText}</Typography>
                {paragraph.replaced && <AppDisclosure className={styles.originalText} summary={<>Original paragraph</>}><Typography component="p" variant="inherit">{paragraph.sourceText}</Typography></AppDisclosure>}
              </ListItem>)}</List>
            </Box>
            <FormLabel className={styles.field}>Template proposal (JSON)<AppTextarea className={`${styles.input} ${styles.proposalInput}`} value={proposal} disabled={busy} onChange={(e) => setProposal(e.target.value)} /></FormLabel>
            <Box className={styles.actionRow}><Button className={styles.primaryButton} type="button" disabled={busy || !name.trim()} aria-describedby={busy ? "document-template-status" : !name.trim() ? "document-save-reason" : undefined} onClick={() => void save()}>Save template</Button><Button className={styles.secondaryButton} type="button" disabled={busy} aria-describedby={busy ? "document-template-status" : "document-download-note"} onClick={() => void downloadReviewed()}>Download reviewed proposal DOCX</Button></Box>
            <Typography component="p" variant="inherit" id="document-download-note" className={styles.helperText}>Save stores this template in your library. Download reviewed proposal creates a DOCX preview without saving it.</Typography>
            {!name.trim() && <Typography component="p" variant="inherit" id="document-save-reason" className={styles.helperText}>Enter a template name before saving.</Typography>}
          </Box>
        </Box>}

        {opened && definition && <Box component="section" className={styles.panel} aria-labelledby="document-fill-heading">
          <Box component="header" className={styles.panelHeader}><Box><Typography component="h2" variant="h5" id="document-fill-heading" className={styles.panelTitle}>Fill saved template: {opened.name}</Typography><Typography component="p" variant="inherit" className={styles.panelDescription}>Downloads use the saved definition. Save any proposal edits first.</Typography></Box></Box>
          <Box className={styles.formStack}>{definition.fields.map((field) => <FormLabel className={styles.field} key={field.key}>{field.label}<AppInput className={styles.input} maxLength={4000} value={values[field.key] ?? ""} disabled={busy} aria-describedby={busy ? "document-template-status" : undefined} onChange={(e) => setValues((prior) => ({ ...prior, [field.key]: e.target.value }))} /></FormLabel>)}
            <Box className={styles.actionRow}><Button className={styles.secondaryButton} type="button" disabled={busy} aria-describedby={busy ? "document-template-status" : undefined} onClick={() => void download("original")}>Download original</Button><Button className={styles.secondaryButton} type="button" disabled={busy} aria-describedby={busy ? "document-template-status" : undefined} onClick={() => void download("template")}>Download unfilled DOCX</Button><Button className={styles.secondaryButton} type="button" disabled={busy} aria-describedby={busy ? "document-template-status" : undefined} onClick={() => void download("filled")}>Download filled DOCX</Button></Box>
          </Box>
        </Box>}
      </Box>

      <Box component="aside" className={styles.libraryColumn}>
        <Box component="section" className={styles.panel} aria-labelledby="document-library-heading">
          <Box component="header" className={styles.panelHeader}><Box><Typography component="h2" variant="h5" id="document-library-heading" className={styles.panelTitle}>Saved document templates</Typography><Typography component="p" variant="inherit" className={styles.panelDescription}>Open a saved template to fill it again.</Typography></Box><Button className={styles.secondaryButton} type="button" disabled={busy} aria-describedby={busy ? "document-template-status" : undefined} onClick={() => void run(async (token) => { const result = await documentOperation("load", listDocumentTemplatesAction); if (!gate.current.current(token)) return; if ("error" in result) setError(result.error); else setTemplates(result.templates); })}>Refresh library</Button></Box>
          {templates.length === 0 && <Typography component="p" variant="inherit" className={styles.emptyState}>No document templates loaded. Upload and abstract a document to create one.</Typography>}
          {!!templates.length && <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.libraryList}>{templates.map((t) => <ListItem disablePadding sx={{ display: "list-item" }} key={t.id}><Button className={styles.libraryButton} type="button" disabled={busy} aria-describedby={busy ? "document-template-status" : undefined} onClick={() => void open(t.id)}>{t.name}<Box component="span">{t.sourceKind.toUpperCase()}</Box></Button></ListItem>)}</List>}
        </Box>
      </Box>
    </Box>
    {error && <Typography component="p" variant="inherit" role="alert" className={styles.error}>{error}</Typography>}
    <Typography component="p" variant="inherit" id="document-template-status" className={styles.status} role="status" aria-live="polite">{busy ? "Working..." : status}</Typography>
  </Box>;
}

