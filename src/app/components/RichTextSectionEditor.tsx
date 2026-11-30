"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { CSSProperties, ReactNode } from "react";
import { Fragment } from "react";
import { Button, TextField, MenuItem } from "@mui/material";
import type { RunSpan } from "@/lib/office-edit";
import { RichTextEditor, FormattingToolbar } from "./RichTextEditor";
import styles from "../page.module.css";

/** A button shown to the right of a section's field (e.g. regenerate / delete). */
export interface RichTextSectionAction {
  /** Stable key for the button. */
  key: string;
  /** Button content (text or a small glyph). */
  label: ReactNode;
  /** Tooltip / accessible title. */
  title: string;
  onClick: () => void;
  disabled?: boolean;
  /** Colour accent for the glyph. */
  tone?: "default" | "accent" | "danger";
  /** Extra inline style (e.g. dimming a busy button). */
  style?: CSSProperties;
}

/** docx paragraph styles offered by the per-section style menu. */
export const HEADING_STYLES: Array<{ value: string; label: string }> = [
  { value: "", label: "Body text" },
  { value: "Title", label: "Title" },
  { value: "Heading1", label: "Heading 1" },
  { value: "Heading2", label: "Heading 2" },
  { value: "Heading3", label: "Heading 3" },
  { value: "Heading4", label: "Heading 4" },
];

/** One editable section in the list. */
export interface RichTextSection {
  /** Stable React key. */
  key: string;
  /** Optional DOM id for the row, e.g. as a scroll-into-view target. */
  id?: string;
  /** Current content as formatted spans. */
  spans: RunSpan[];
  /** Optional paragraph-style control (docx headings); shown left of the field. */
  style?: { value: string; onChange: (value: string) => void };
  /** Optional full-width heading above this section (e.g. "Slide 2"). */
  heading?: string;
  /** Optional small uppercase field label above the editor. */
  label?: string;
  /** Tint the field to flag it as changed. */
  changed?: boolean;
  /** Placeholder shown when the field is empty. */
  placeholder?: string;
  /** Accessible label for the editor. */
  ariaLabel?: string;
  /** Optional action buttons stacked to the right of the field. */
  actions?: RichTextSectionAction[];
}

const TONE_CLASS: Record<NonNullable<RichTextSectionAction["tone"]>, string> = {
  default: "",
  accent: styles.rteSectionActionBtnAccent,
  danger: styles.rteSectionActionBtnDanger,
};

/**
 * A scrollable list of rich-text fields with one shared formatting toolbar —
 * the common editor behind both the syllabus section editor and the in-place
 * Office (.docx/.pptx) file editor. Each section is fully controlled by the
 * parent: it owns the spans and reports edits through {@link onChange}.
 */
export function RichTextSectionEditor({
  sections,
  onChange,
  maxHeight = "60vh",
  bordered = false,
  style,
}: {
  sections: RichTextSection[];
  onChange: (key: string, spans: RunSpan[]) => void;
  /** Max height before the list scrolls. */
  maxHeight?: string;
  /** Wrap the list in a bordered card (the syllabus editor's look). */
  bordered?: boolean;
  style?: CSSProperties;
}) {
  return (
    <Box
      className={`${styles.rteSectionList}${bordered ? ` ${styles.rteSectionListBordered}` : ""}`}
      style={{ maxHeight, ...style }}
    >
      <FormattingToolbar />
      {sections.map((s) => (
        <Fragment key={s.key}>
          {s.heading && <Typography component="p" variant="inherit" className={styles.rteSectionHeading}>{s.heading}</Typography>}
          <Box className={styles.rteSectionRow} id={s.id}>
            <Box className={styles.rteSectionMain}>
              {(s.label || s.style) && (
                <Box className={styles.rteSectionTop}>
                  {s.label && <Box component="span" className={styles.rteSectionLabel}>{s.label}</Box>}
                  {s.style && (
                    <TextField
                      select
                      size="small"
                      value={s.style.value}
                      onChange={(e) => s.style!.onChange(e.target.value)}
                      title="Paragraph style"
                      aria-label="Paragraph style"
                      sx={{ minWidth: "150px" }}
                    >
                      {HEADING_STYLES.map((h) => (
                        <MenuItem key={h.value} value={h.value}>
                          {h.label}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}
                </Box>
              )}
              <RichTextEditor
                value={s.spans}
                onChange={(spans) => onChange(s.key, spans)}
                changed={s.changed}
                placeholder={s.placeholder}
                ariaLabel={s.ariaLabel}
              />
            </Box>
            {s.actions && s.actions.length > 0 && (
              <Box className={styles.rteSectionActions}>
                {s.actions.map((a) => (
                  <Button
                    key={a.key}
                    variant="outlined"
                    size="small"
                    title={a.title}
                    aria-label={a.title}
                    onClick={a.onClick}
                    disabled={a.disabled}
                    className={TONE_CLASS[a.tone ?? "default"]}
                    style={a.style}
                  >
                    {a.label}
                  </Button>
                ))}
              </Box>
            )}
          </Box>
        </Fragment>
      ))}
    </Box>
  );
}
