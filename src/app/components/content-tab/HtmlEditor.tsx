/* eslint-disable react-hooks/refs */
"use client";

import Button from "@mui/material/Button";
import Box from "@mui/material/Box";
import { useRef, useEffect, useState } from "react";
import styles from "../../page.module.css";
import { AppSelect, AppTextarea } from "@/app/components/ui/AppFormField";

/**
 * A WYSIWYG HTML editor with visual and source modes.
 * - Visual mode: contentEditable div with a toolbar for formatting
 * - Source mode: textarea for raw HTML editing
 * - All execCommand calls operate on the live HTML, so Canvas formatting round-trips verbatim.
 */
export function HtmlEditor({
  value,
  onChange,
  minHeight = 220,
  ariaLabel,
}: {
  value: string;
  onChange: (html: string) => void;
  minHeight?: number;
  ariaLabel?: string;
}) {
  const editableRef = useRef<HTMLDivElement>(null);
  const [isSourceMode, setIsSourceMode] = useState(false);
  // Starts empty (not `value`) so the first effect pass seeds an initially
  // non-empty value into the editable. React must never render the HTML as a
  // child of the contentEditable: text children get escaped, painting literal
  // tags, and React would fight the user's imperative edits on every render.
  const lastHtmlRef = useRef<string>("");

  // Seed the contentEditable when the incoming value differs from what we last emitted.
  // Only update if not focused to prevent caret jumps.
  useEffect(() => {
    if (isSourceMode) return;
    const editable = editableRef.current;
    if (!editable) return;
    if (value === lastHtmlRef.current) return;
    if (document.activeElement === editable) return;
    editable.innerHTML = value;
    lastHtmlRef.current = value;
  }, [value, isSourceMode]);

  const emitChange = (html: string) => {
    lastHtmlRef.current = html;
    onChange(html);
  };

  const handleEditableInput = () => {
    const editable = editableRef.current;
    if (editable) {
      emitChange(editable.innerHTML);
    }
  };

  const handleSourceChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    emitChange(e.target.value);
  };

  // The source textarea is controlled by `value`, so entering source mode
  // needs no seeding. Leaving it, the visual editable mounts empty - force the
  // seeding effect to repopulate it by clearing the last-emitted marker.
  const handleToggleSourceMode = () => {
    if (isSourceMode) {
      lastHtmlRef.current = "";
    }
    setIsSourceMode(!isSourceMode);
  };

  const execCmd = (command: string, value?: string) => {
    const editable = editableRef.current;
    if (!editable) return;
    if (document.activeElement !== editable) {
      editable.focus();
    }
    document.execCommand(command, false, value);
    emitChange(editable.innerHTML);
  };

  const handleBlockFormat = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const tag = e.target.value;
    if (tag) {
      execCmd("formatBlock", tag);
    }
  };

  const handleLink = () => {
    const url = window.prompt("Link URL:");
    if (url) {
      execCmd("createLink", url);
    }
  };

  const handleImage = () => {
    const url = window.prompt("Image URL:");
    if (url) {
      execCmd("insertImage", url);
    }
  };

  const handleTable = () => {
    const tableHtml = `<table style="border-collapse: collapse; width: 100%;">
      <tr>
        <th style="border: 1px solid #cbd5e1; padding: 6px;">Header 1</th>
        <th style="border: 1px solid #cbd5e1; padding: 6px;">Header 2</th>
        <th style="border: 1px solid #cbd5e1; padding: 6px;">Header 3</th>
      </tr>
      <tr>
        <td style="border: 1px solid #cbd5e1; padding: 6px;">Cell</td>
        <td style="border: 1px solid #cbd5e1; padding: 6px;">Cell</td>
        <td style="border: 1px solid #cbd5e1; padding: 6px;">Cell</td>
      </tr>
    </table>`;
    execCmd("insertHTML", tableHtml);
  };

  const handleTextColor = (color: string) => {
    execCmd("foreColor", color);
  };

  const handleHighlight = (color: string) => {
    if (color === "none") {
      execCmd("hiliteColor", "transparent");
    } else {
      execCmd("hiliteColor", color);
    }
  };

  const toolbarBtn = (label: string, title: string, onClick: () => void) => (
    <Button
      type="button"
      className={styles.rteToolbarBtn}
      title={title}
      onMouseDown={(e) => {
        e.preventDefault();
        onClick();
      }}
    >
      {label}
    </Button>
  );

  const textColorSwatches = [
    { color: "#0f172a", label: "Black" },
    { color: "#dc2626", label: "Red" },
    { color: "#d97706", label: "Orange" },
    { color: "#16a34a", label: "Green" },
    { color: "#2563eb", label: "Blue" },
    { color: "#7c3aed", label: "Purple" },
  ];

  const highlightSwatches = [
    { color: "#fef08a", label: "Yellow" },
    { color: "#bbf7d0", label: "Green" },
    { color: "none", label: "None" },
  ];

  return (
    <Box style={{ display: "grid", gap: "var(--space-1)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      {/* The toolbar always renders so the HTML toggle can exit source mode;
          only the formatting controls are hidden while viewing source. */}
      <Box className={styles.rteToolbar} role="toolbar" aria-label="Text formatting">
        {!isSourceMode && (
        <>
          <AppSelect
            className={styles.rteSizeSelect}
            onChange={handleBlockFormat}
            defaultValue=""
            title="Block format"
          >
            <option value="">Format</option>
            <option value="p">Paragraph</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
            <option value="h4">Heading 4</option>
            <option value="blockquote">Quote</option>
            <option value="pre">Code</option>
          </AppSelect>

          <Box component="span" className={styles.rteToolbarSep} aria-hidden="true" />

          {toolbarBtn("B", "Bold (Ctrl+B)", () => execCmd("bold"))}
          {toolbarBtn("I", "Italic (Ctrl+I)", () => execCmd("italic"))}
          {toolbarBtn("U", "Underline (Ctrl+U)", () => execCmd("underline"))}
          {toolbarBtn("S", "Strikethrough", () => execCmd("strikeThrough"))}

          <Box component="span" className={styles.rteToolbarSep} aria-hidden="true" />

          {toolbarBtn("List", "Bulleted list", () => execCmd("insertUnorderedList"))}
          {toolbarBtn("1.", "Numbered list", () => execCmd("insertOrderedList"))}
          {toolbarBtn("↔", "Indent", () => execCmd("indent"))}
          {toolbarBtn("↤", "Outdent", () => execCmd("outdent"))}

          <Box component="span" className={styles.rteToolbarSep} aria-hidden="true" />

          {toolbarBtn("←", "Align left", () => execCmd("justifyLeft"))}
          {toolbarBtn("↑", "Align center", () => execCmd("justifyCenter"))}
          {toolbarBtn("→", "Align right", () => execCmd("justifyRight"))}

          <Box component="span" className={styles.rteToolbarSep} aria-hidden="true" />

          {toolbarBtn("Link", "Insert or edit link", handleLink)}
          {toolbarBtn("Unlink", "Remove link", () => execCmd("unlink"))}
          {toolbarBtn("Image", "Insert image", handleImage)}
          {toolbarBtn("Table", "Insert table", handleTable)}

          <Box component="span" className={styles.rteToolbarSep} aria-hidden="true" />

          <Box style={{ display: "grid", gap: "var(--space-1)", alignItems: "center", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
            <Box component="span" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-muted)" }}>Text:</Box>
            {textColorSwatches.map((swatch) => (
              <Button
                key={swatch.color}
                type="button"
                title={`Text color: ${swatch.label}`}
                aria-label={`Text color: ${swatch.label}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleTextColor(swatch.color);
                }}
                style={{
                  width: 16,
                  height: 16,
                  padding: 0,
                  border: "1px solid var(--field-border)",
                  backgroundColor: swatch.color,
                  cursor: "pointer",
                  borderRadius: "var(--radius-xs)",
                }}
              />
            ))}
          </Box>

          <Box style={{ display: "grid", gap: "var(--space-1)", alignItems: "center", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
            <Box component="span" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-muted)" }}>Highlight:</Box>
            {highlightSwatches.map((swatch) => (
              <Button
                key={swatch.color}
                type="button"
                title={`Highlight: ${swatch.label}`}
                aria-label={`Highlight: ${swatch.label}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleHighlight(swatch.color);
                }}
                style={{
                  width: 16,
                  height: 16,
                  padding: 0,
                  border: "1px solid var(--field-border)",
                  backgroundColor: swatch.color === "none" ? "transparent" : swatch.color,
                  cursor: "pointer",
                  borderRadius: "var(--radius-xs)",
                }}
              />
            ))}
          </Box>

          <Box component="span" className={styles.rteToolbarSep} aria-hidden="true" />

          {toolbarBtn("---", "Horizontal rule", () => execCmd("insertHorizontalRule"))}
          {toolbarBtn("Clear", "Clear formatting", () => execCmd("removeFormat"))}
        </>
        )}


        {toolbarBtn(isSourceMode ? "Visual" : "HTML", isSourceMode ? "Back to the visual editor" : "Edit the raw HTML", handleToggleSourceMode)}
      </Box>

      {isSourceMode ? (
        <AppTextarea
          value={value}
          onChange={handleSourceChange}
          style={{
            width: "100%",
            minHeight: `${minHeight}px`,
            padding: "var(--space-2) var(--space-3)",
            border: "1px solid var(--field-border)",
            borderRadius: "var(--radius-sm)",
            backgroundColor: "var(--field-background)",
            color: "var(--text-primary)",
            fontFamily: "var(--font-mono, monospace)",
            fontSize: "var(--font-size-md)",
            lineHeight: 1.5,
            resize: "vertical",
            overflowY: "auto",
          }}
          spellCheck="false"
          aria-label={ariaLabel}
        />
      ) : (
        <Box
          ref={editableRef}
          contentEditable
          suppressContentEditableWarning
          onInput={handleEditableInput}
          className={styles.htmlEditableFocus}
          style={{
            width: "100%",
            minHeight: `${minHeight}px`,
            padding: "var(--space-2) var(--space-3)",
            border: "1px solid var(--field-border)",
            borderRadius: "var(--radius-sm)",
            backgroundColor: "var(--field-background)",
            color: "var(--text-primary)",
            lineHeight: 1.5,
            overflowY: "auto",
          }}
          aria-label={ariaLabel}
          role="textbox"
          aria-multiline="true"
        />
      )}

      <style>{`
        div[contenteditable] img {
          max-width: 100%;
          height: auto;
        }
      `}</style>
    </Box>
  );
}
