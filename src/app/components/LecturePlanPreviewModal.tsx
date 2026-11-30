"use client";

import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import FormLabel from "@mui/material/FormLabel";
import { useId, useState } from "react";
import type { ReactNode, RefObject } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { Box, Tab, Tabs } from "@mui/material";
import type { AssignmentPlan, SlideData } from "../actions";
import { reviseLecturePlanTextAction, reviseLectureSlidesAction } from "../actions";
import type { LlmProvider } from "@/lib/llm";
import { looksLikeAssignmentSlug, stripAssignmentSlugPrefix } from "@/lib/assignment-name";
import SlideGraphicPreview from "./SlideGraphicPreview";
import { subtabSx } from "./tabs/subtab-style";
import styles from "../page.module.css";
import { ModalShell } from "./ui/ModalShell";

type PreviewTab = "slides" | "intro" | "instructions";

type LecturePlanPreviewModalProps = {
  plans: AssignmentPlan[];
  index: number;
  provider: LlmProvider;
  onIndexChange: (index: number) => void;
  onUpdatePlan: (
    index: number,
    patch: Partial<
      Pick<AssignmentPlan, "presentationTitle" | "moduleIntroduction" | "assignmentInstructions" | "slides">
    >
  ) => void;
  onResetSection: (
    index: number,
    section: "presentationTitle" | "moduleIntroduction" | "assignmentInstructions" | "slides"
  ) => void;
  onDownloadDoc: (index: number, kind: "slides" | "intro" | "instructions") => Promise<void>;
  onClose: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
};

function isHeadingLine(line: string): boolean {
  if (/^#{1,6}\s+/.test(line)) return true;
  const stripped = line.trim();
  if (stripped.length === 0 || stripped.length > 60) return false;
  if (/[.,;?!]$/.test(stripped)) return false;
  if (/^[0-9]+[.)]/.test(stripped)) return false;
  if (/^[-*•]/.test(stripped)) return false;
  const words = stripped.replace(/:$/, "").split(/\s+/);
  return words.length <= 8;
}

// Split inline text into nodes, turning bare URLs into real links (matches the
// hyperlinks in the downloaded .docx). The capturing group stops before
// trailing sentence punctuation (`.` `,` `;` `:` `!` `?`) and before an
// unbalanced `)` - same fix as docx-blocks.ts's INLINE_LINK_RE bare-URL
// branch (entry 159 AC1/AC1.1): without it, "see https://x.com/y." would
// split into ["see ", "https://x.com/y.", ""] and the trailing period would
// render as part of the link (and, in the real defect this fixed, as part of
// the .docx hyperlink's target). Punctuation split off this way becomes the
// leading character of the FOLLOWING text segment, which fails the
// `/^https?:\/\//` test below and renders as plain text, exactly as wanted.
// Exported so LecturePlanPreviewModal.test.tsx can assert on this directly,
// without needing to render the full modal (this repo has no
// @testing-library/react setup) - renderInline is a pure text -> ReactNode
// function, so its return value (plain strings and <a> React elements) is
// inspectable on its own.
export function renderInline(text: string): ReactNode {
  return text.split(/(https?:\/\/[^\s)]*[^\s).,;:!?])/g).map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <Link key={i} href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </Link>
    ) : (
      part
    )
  );
}

// Bold a leading short "Label:" prefix; linkify the remainder.
function renderLabeledContent(content: string): ReactNode {
  const labelMatch = content.match(/^([^:\n]{1,80}:)(\s[\s\S]*)?$/);
  if (labelMatch) {
    return (
      <>
        <strong>{labelMatch[1]}</strong>
        {labelMatch[2] ? renderInline(labelMatch[2]) : ""}
      </>
    );
  }
  return renderInline(content);
}

// Faithful, read-only render of the markdown-ish document text — mirrors the
// professional .docx (navy title with a rule, navy section headings, links).
function PlainTextSection({ text }: { text: string }) {
  const lines = text.split(/\n/);
  const elements: ReactNode[] = [];
  let paragraph: string[] = [];
  let firstHeadingFound = false;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      elements.push(
        <Typography component="p" variant="inherit" key={`p-${elements.length}`} className={styles.docPreviewBody}>
          {renderLabeledContent(paragraph.join(" "))}
        </Typography>
      );
      paragraph = [];
    }
  };

  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      return;
    }

    const markdownMatch = line.match(/^(#{1,6})\s+(.*)$/);
    let headingText: string | null = null;
    let markdownIsTitle = false;

    if (markdownMatch) {
      headingText = markdownMatch[2].trim();
      markdownIsTitle = markdownMatch[1].length === 1;
    } else if (isHeadingLine(line) && !looksLikeAssignmentSlug(line)) {
      // A bare machine slug ("review2", "assignment3") is body text, not a heading.
      headingText = line.replace(/:$/, "").trim();
    }

    if (headingText !== null) {
      flushParagraph();
      const isTitle = markdownMatch ? markdownIsTitle : !firstHeadingFound;
      firstHeadingFound = true;
      // Drop a leaked slug prefix; keep human titles like "Assignment 3: …".
      const clean = stripAssignmentSlugPrefix(headingText);
      elements.push(
        isTitle ? (
          <Typography component="h2" variant="h5" key={`h-${elements.length}`} className={styles.docPreviewTitle}>
            {clean}
          </Typography>
        ) : (
          <Typography component="h3" variant="h6" key={`h-${elements.length}`} className={styles.docPreviewHeading}>
            {clean}
          </Typography>
        )
      );
      return;
    }

    // Numbered and bulleted lines both render as bullets — generated documents
    // never use numbered lists.
    const listMatch = line.match(/^(?:\d+\.|[-•*])\s+(.*)$/);
    if (listMatch) {
      flushParagraph();
      elements.push(
        <Typography component="p" variant="inherit" key={`li-${elements.length}`} className={styles.docPreviewListItem}>
          <Box component="span" className={styles.docPreviewMarker}>•</Box>
          <Box component="span">{renderLabeledContent(listMatch[1].trim())}</Box>
        </Typography>
      );
      return;
    }

    paragraph.push(line);
  });
  flushParagraph();

  return <Box className={styles.docPreview}>{elements}</Box>;
}

export default function LecturePlanPreviewModal({
  plans,
  index,
  provider,
  onIndexChange,
  onUpdatePlan,
  onResetSection,
  onDownloadDoc,
  onClose,
  restoreFocusRef,
}: LecturePlanPreviewModalProps) {
  const plan = plans[index];
  const [activeTab, setActiveTab] = useState<PreviewTab>("slides");
  const tabsId = useId();
  const [editing, setEditing] = useState(false);
  const [reviseInstr, setReviseInstr] = useState("");
  const [reviseBusy, setReviseBusy] = useState(false);
  const [reviseError, setReviseError] = useState<string | null>(null);

  // Reset transient editor state when the week or tab changes (render-phase
  // adjust, not an effect).
  const ctxKey = `${index}:${activeTab}`;
  const [prevCtx, setPrevCtx] = useState(ctxKey);
  if (ctxKey !== prevCtx) {
    setPrevCtx(ctxKey);
    setEditing(false);
    setReviseInstr("");
    setReviseError(null);
    setReviseBusy(false);
  }

  const proseField = activeTab === "intro" ? "moduleIntroduction" : "assignmentInstructions";
  const proseText = activeTab === "intro" ? plan.moduleIntroduction : plan.assignmentInstructions;

  const updateSlide = (slideIndex: number, patch: Partial<SlideData>) => {
    onUpdatePlan(index, {
      slides: plan.slides.map((s, j) => (j === slideIndex ? { ...s, ...patch } : s)),
    });
  };

  const handleReviseProse = async () => {
    if (!reviseInstr.trim()) return;
    setReviseBusy(true);
    setReviseError(null);
    const result = await reviseLecturePlanTextAction(
      activeTab === "intro" ? "intro" : "instructions",
      plan.assignmentName,
      proseText,
      reviseInstr.trim(),
      "",
      provider
    );
    setReviseBusy(false);
    if ("error" in result) {
      setReviseError(result.error);
      return;
    }
    onUpdatePlan(index, { [proseField]: result.text });
    setReviseInstr("");
  };

  const handleReviseSlides = async () => {
    if (!reviseInstr.trim()) return;
    setReviseBusy(true);
    setReviseError(null);
    const result = await reviseLectureSlidesAction(
      plan.presentationTitle,
      plan.slides,
      reviseInstr.trim(),
      provider
    );
    setReviseBusy(false);
    if ("error" in result) {
      setReviseError(result.error);
      return;
    }
    onUpdatePlan(index, { slides: result.slides });
    setReviseInstr("");
  };

  const tabs: { id: PreviewTab; label: string }[] = [
    { id: "slides", label: `Slides (${plan.slides.length + 1})` },
    { id: "intro", label: "Module Intro" },
    { id: "instructions", label: "Assignment Instructions" },
  ];

  return (
    <ModalShell
      label={`Edit ${plan.presentationTitle}`}
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      contentClassName={styles.lessonPreviewModal}
    >
        {/* Header: week navigator + editable deck title */}
        <Box className={styles.previewHeader}>
          <Box style={{ flex: 1, minWidth: 0 }}>
            <Box className={styles.weekNav}>
              <Button
                variant="outlined"
                size="small"
                onClick={() => onIndexChange(index - 1)}
                disabled={index === 0}
                aria-label="Previous week"
              >
                ‹
              </Button>
              <Box component="span" className={styles.weekNavLabel}>
                {plan.label} · {index + 1} of {plans.length}
              </Box>
              <Button
                variant="outlined"
                size="small"
                onClick={() => onIndexChange(index + 1)}
                disabled={index === plans.length - 1}
                aria-label="Next week"
              >
                ›
              </Button>
            </Box>
            <Typography component="p" variant="inherit" className={styles.previewMeta}>{plan.assignmentName}</Typography>
            <TextField
              className={styles.deckTitleInput}
              size="small"
              value={plan.presentationTitle}
              onChange={(e) => onUpdatePlan(index, { presentationTitle: e.target.value })}
              slotProps={{ htmlInput: { "aria-label": "Deck title" } }}
            />
          </Box>
          <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
            Close
          </Button>
        </Box>

        <Tabs value={activeTab} onChange={(_, tab: PreviewTab) => setActiveTab(tab)} aria-label="Lecture plan sections" sx={subtabSx}>
          {tabs.map((tab) => (
            <Tab
              key={tab.id}
              value={tab.id}
              label={tab.label}
              id={`${tabsId}-tab-${tab.id}`}
              aria-controls={`${tabsId}-panel-${tab.id}`}
              disableRipple
            />
          ))}
        </Tabs>

        {/* Section toolbar: edit/preview (prose), revise with AI, reset, download */}
        <Box className={styles.editorToolbar}>
          {activeTab !== "slides" && (
            <Button
              variant="outlined"
              size="small"
              onClick={() => setEditing((e) => !e)}
            >
              {editing ? "Preview" : "Edit"}
            </Button>
          )}
          <TextField
            size="small"
            label="Revision instructions"
            style={{ flex: "1 1 220px", minWidth: 0 }}
            placeholder={
              activeTab === "slides"
                ? "Revise the slides, e.g. add a real-world example slide"
                : "Revise this document, e.g. make the overview shorter"
            }
            value={reviseInstr}
            onChange={(e) => setReviseInstr(e.target.value)}
          />
          <Button
            variant="outlined"
            size="small"
            onClick={activeTab === "slides" ? handleReviseSlides : handleReviseProse}
            disabled={reviseBusy || !reviseInstr.trim()}
          >
            {reviseBusy ? "Revising…" : "Revise with AI"}
          </Button>
          <Button
            variant="outlined"
            size="small"
            onClick={() =>
              onResetSection(index, activeTab === "slides" ? "slides" : proseField)
            }
          >
            Reset
          </Button>
          <Button
            variant="outlined"
            size="small"
            onClick={() => void onDownloadDoc(index, activeTab)}
          >
            {activeTab === "slides" ? "Download .pptx" : "Download .docx"}
          </Button>
        </Box>

        {reviseError && <Typography component="p" variant="inherit" className={styles.error}>{reviseError}</Typography>}

        {tabs.filter((tab) => tab.id !== activeTab).map((tab) => (
          <Box key={tab.id} role="tabpanel" hidden id={`${tabsId}-panel-${tab.id}`} aria-labelledby={`${tabsId}-tab-${tab.id}`} />
        ))}
        <Box role="tabpanel" id={`${tabsId}-panel-${activeTab}`} aria-labelledby={`${tabsId}-tab-${activeTab}`} tabIndex={0}
          sx={{ display: "grid", alignContent: "start", gridAutoFlow: "row", flex: 1, minHeight: 0 }}>
        {/* Slides: inline-editable cards */}
        {activeTab === "slides" && (
          <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.lessonSlideList}>
            <ListItem disablePadding sx={{ display: "list-item" }} className={styles.lessonSlideCard}>
              <Box component="span" className={styles.lessonSlideNum}>Slide 1 · Title</Box>
              <Typography component="p" variant="inherit" className={styles.lessonSlideTitle}>{plan.presentationTitle}</Typography>
              <Typography component="p" variant="inherit" className={styles.fieldHint}>Edit the deck title in the header above.</Typography>
            </ListItem>
            {plan.slides.map((slide, i) => (
              <ListItem disablePadding sx={{ display: "list-item" }} key={i} className={styles.lessonSlideCard}>
                <Box component="span" className={styles.lessonSlideNum}>Slide {i + 2}</Box>
                <TextField
                  className={styles.deckTitleInput}
                  size="small"
                  value={slide.title}
                  onChange={(e) => updateSlide(i, { title: e.target.value })}
                  slotProps={{ htmlInput: { "aria-label": `Slide ${i + 2} title` } }}
                />
                <FormLabel className={styles.editorFieldLabel} htmlFor={`${tabsId}-bullets-${i}`}>Bullets (one per line)</FormLabel>
                <TextField
                  id={`${tabsId}-bullets-${i}`}
                  className={styles.fieldEditArea}
                  multiline
                  minRows={Math.max(3, slide.bullets.length)}
                  fullWidth
                  size="small"
                  value={slide.bullets.join("\n")}
                  onChange={(e) => updateSlide(i, { bullets: e.target.value.split("\n") })}
                />
                {slide.code !== undefined && (
                  <>
                    <FormLabel className={styles.editorFieldLabel} htmlFor={`${tabsId}-code-${i}`}>
                      Code{slide.codeLanguage ? ` (${slide.codeLanguage})` : ""}
                    </FormLabel>
                    <TextField
                      id={`${tabsId}-code-${i}`}
                      className={`${styles.fieldEditArea} ${styles.editorCodeArea}`}
                      multiline
                      minRows={Math.max(4, slide.code.split("\n").length)}
                      fullWidth
                      size="small"
                      value={slide.code}
                      onChange={(e) => updateSlide(i, { code: e.target.value })}
                    />
                  </>
                )}
                {/* A graphic is ignored on the rendered deck once the slide also
                    carries code (src/lib/pptx.ts) - mirror that here so the
                    preview never promises a visual the download won't have. */}
                {slide.graphic && slide.code === undefined && (
                  <>
                    <FormLabel className={styles.editorFieldLabel}>Graphic</FormLabel>
                    <SlideGraphicPreview graphic={slide.graphic} />
                  </>
                )}
              </ListItem>
            ))}
          </List>
        )}

        {/* Prose docs: edit (split textarea + live preview) or preview */}
        {activeTab !== "slides" &&
          (editing ? (
            <Box className={styles.docEditWrap}>
              <TextField
                className={styles.docEditArea}
                multiline
                fullWidth
                value={proseText}
                onChange={(e) => onUpdatePlan(index, { [proseField]: e.target.value })}
                slotProps={{ htmlInput: { "aria-label": "Document source" } }}
              />
              <Box className={styles.docPreviewPane}>
                <PlainTextSection text={proseText} />
              </Box>
            </Box>
          ) : (
            <Box className={styles.docPreviewFull}>
              {proseText.trim() ? (
                <PlainTextSection text={proseText} />
              ) : (
                <Typography component="p" variant="inherit" className={styles.emptyState}>This document is empty. Use Edit to write it.</Typography>
              )}
            </Box>
          ))}
        </Box>
    </ModalShell>
  );
}
