"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { useRef } from "react";
import { TextField, Button, Card, CardContent } from "@mui/material";
import type { PptxSlide } from "@/lib/pptx";
import type { DeckTemplate } from "@/lib/decks/types";
import type { DeckSourceReceipt } from "@/lib/decks/deck-source";
import { needsOnNavyFocusRing } from "@/lib/focus-ring-fill";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

interface GeneratePanelProps {
  selected: DeckTemplate;
  subject: string;
  audience: string;
  loopItems: Record<string, string>;
  sourceReceipt: DeckSourceReceipt | null;
  sourceRepoText: string;
  sourceBusy: boolean;
  sourceError: string | null;
  generatedDeck: { presentationTitle: string; slides: PptxSlide[] } | null;
  editedSlides: PptxSlide[];
  editingSlideIdx: number | null;
  generateBusy: boolean;
  generateError: string | null;
  savingFile: boolean;
  savingDraft: boolean;
  draftNote: { kind: "success" | "error"; text: string } | null;
  askDraft: string;
  askBusy: boolean;
  askOutcome: { kind: "refused" | "error"; text: string; retryable?: boolean } | null;
  onAskDraftChange: (value: string) => void;
  onAskDeck: () => void;
  onSubjectChange: (value: string) => void;
  onAudienceChange: (value: string) => void;
  onLoopItemsChange: (groupId: string, value: string) => void;
  onSourceRepoTextChange: (value: string) => void;
  onResolveSourceRepo: () => void;
  onPickSourceFile: (file: File) => void;
  onClearSource: () => void;
  onGenerateDeck: () => void;
  onEditSlide: (idx: number, updates: Partial<PptxSlide>) => void;
  onDownloadPptx: () => void;
  onSaveToFiles: () => void;
  onSaveDraft: () => void;
  onRegenerate: () => void;
  onSetEditingSlideIdx: (idx: number | null) => void;
  onDiscardSlideEdit: (idx: number) => void;
}

export default function GeneratePanel({
  selected,
  subject,
  audience,
  loopItems,
  sourceReceipt,
  sourceRepoText,
  sourceBusy,
  sourceError,
  generatedDeck,
  editedSlides,
  editingSlideIdx,
  generateBusy,
  generateError,
  savingFile,
  savingDraft,
  draftNote,
  askDraft,
  askBusy,
  askOutcome,
  onAskDraftChange,
  onAskDeck,
  onSubjectChange,
  onAudienceChange,
  onLoopItemsChange,
  onSourceRepoTextChange,
  onResolveSourceRepo,
  onPickSourceFile,
  onClearSource,
  onGenerateDeck,
  onEditSlide,
  onDownloadPptx,
  onSaveToFiles,
  onSaveDraft,
  onRegenerate,
  onSetEditingSlideIdx,
  onDiscardSlideEdit,
}: GeneratePanelProps) {
  const sourceFileInputRef = useRef<HTMLInputElement>(null);
  return (
    <Box style={{ padding: "var(--space-6)", backgroundColor: "var(--field-bg)", border: "1px solid var(--border-soft)", borderRadius: "var(--radius-md)", marginBottom: "var(--space-6)" }}>
      <Typography component="h3" variant="h6"
        style={{
          margin: "0 0 var(--space-4) 0",
          fontSize: "var(--font-size-2xs)",
          fontWeight: 700,
          textTransform: "uppercase",
          letterSpacing: "0.06em",
          color: "var(--text-secondary)",
        }}
      >
        Generate deck
      </Typography>

      {!generatedDeck ? (
        <>
          <Box style={{ display: "grid", gap: "var(--space-4)", marginBottom: "var(--space-6)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
            {/* A43-S: the ONE source control (C3) - a single field that
                accepts either a pasted repo reference/URL or an attached
                file, never both labelled separately. Entirely optional: no
                new required step, no course prerequisite. */}
            <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "flex-start", gridAutoFlow: "column", gridTemplateColumns: "minmax(0, 1fr) auto auto", justifyContent: "start" }}>
              <TextField
                label="Source (optional)"
                value={sourceReceipt ? sourceReceipt.name : sourceRepoText}
                onChange={(e) => onSourceRepoTextChange(e.target.value)}
                onBlur={onResolveSourceRepo}
                disabled={!!sourceReceipt || sourceBusy}
                fullWidth
                size="small"
                placeholder="Paste a repo (owner/name or URL), or attach a file"
              />
              <input
                ref={sourceFileInputRef}
                type="file"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onPickSourceFile(file);
                  e.target.value = "";
                }}
              />
              {sourceReceipt ? (
                <Button
                  variant="outlined"
                  size="small"
                  onClick={onClearSource}
                  disabled={sourceBusy}
                  sx={{ textTransform: "none", whiteSpace: "nowrap" }}
                >
                  Remove
                </Button>
              ) : (
                <Button
                  variant="outlined"
                  size="small"
                  disabled={sourceBusy || sourceRepoText.trim().length > 0}
                  onClick={() => sourceFileInputRef.current?.click()}
                  sx={{ textTransform: "none", whiteSpace: "nowrap" }}
                >
                  Attach file
                </Button>
              )}
            </Box>
            {sourceBusy && (
              <Box style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)" }}>
                Reading source…
              </Box>
            )}
            {sourceReceipt && !sourceBusy && (
              <Box style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)" }}>
                {sourceReceipt.characters.toLocaleString()} characters kept
                {sourceReceipt.truncated ? " (truncated to fit the prompt)" : ""}
              </Box>
            )}
            {sourceError && (
              <Box style={{ fontSize: "var(--font-size-sm)", color: "var(--danger)" }}>{sourceError}</Box>
            )}

            <TextField
              label="Subject / topic"
              value={subject}
              onChange={(e) => onSubjectChange(e.target.value)}
              fullWidth
              size="small"
              placeholder={selected?.name || "e.g., Python Loops"}
            />
            <TextField
              label="Audience"
              value={audience}
              onChange={(e) => onAudienceChange(e.target.value)}
              fullWidth
              size="small"
              placeholder={selected?.audience || "e.g., Intro CS undergraduates"}
            />

            {selected && selected.loops.map((group) => (
              <Box key={group.id}>
                {group.source === "literal" && (
                  <Box style={{ padding: "var(--space-3)", backgroundColor: "var(--surface-muted)", borderRadius: "var(--radius-xs)" }}>
                    <Box style={{ fontSize: "var(--font-size-md)", fontWeight: 500, marginBottom: "var(--space-2)" }}>
                      {group.label}
                    </Box>
                    {group.items.length > 0 ? (
                      <Box style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)", display: "grid", gap: "var(--space-2)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                        {group.items.map((item, i) => (
                          <Box component="span"
                            key={i}
                            style={{
                              backgroundColor: "var(--field-background)",
                              border: "1px solid var(--border-soft)",
                              padding: "var(--space-1) var(--space-2)",
                              borderRadius: "var(--radius-xs)",
                            }}
                          >
                            {item}
                          </Box>
                        ))}
                      </Box>
                    ) : (
                      <Box style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>
                        No items defined
                      </Box>
                    )}
                  </Box>
                )}

                {group.source === "runtime" && (
                  <TextField
                    label={group.runtimeLabel || group.label}
                    value={loopItems[group.id] || ""}
                    onChange={(e) => onLoopItemsChange(group.id, e.target.value)}
                    fullWidth
                    multiline
                    rows={3}
                    size="small"
                    placeholder="One item per line"
                    helperText="Enter items (one per line) to repeat the slides"
                  />
                )}

                {group.source === "courseTopics" && (
                  <Box style={{ padding: "var(--space-3)", backgroundColor: "var(--surface-muted)", borderRadius: "var(--radius-xs)" }}>
                    <Box style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)", marginBottom: "var(--space-3)" }}>
                      Course topics not wired yet - type them here
                    </Box>
                    <TextField
                      label={group.label}
                      value={loopItems[group.id] || ""}
                      onChange={(e) => onLoopItemsChange(group.id, e.target.value)}
                      fullWidth
                      multiline
                      rows={3}
                      size="small"
                      placeholder="One topic per line"
                    />
                  </Box>
                )}
              </Box>
            ))}
          </Box>

          {generateError && (
            <Box
              style={{
                padding: "var(--space-3)",
                backgroundColor: "var(--danger-surface)",
                border: "1px solid var(--danger-border)",
                borderRadius: "var(--radius-md)",
                fontSize: "var(--font-size-sm)",
                color: "var(--danger)",
                marginBottom: "var(--space-4)",
              }}
            >
              {generateError}
            </Box>
          )}

          <Button
            variant="contained"
            onClick={onGenerateDeck}
            disabled={generateBusy}
            sx={{ textTransform: "none" }}
          >
            {generateBusy ? (
              <Box component="span" role="status" aria-live="polite">
                <LoadingSpinner size={16} sx={{ marginRight: "var(--space-2)" }} /> Generating…
              </Box>
            ) : (
              "Generate deck"
            )}
          </Button>
        </>
      ) : (
        <>
          <Box style={{ marginBottom: "var(--space-6)" }}>
            <Typography component="h4" variant="subtitle1"
              style={{
                margin: "0 0 var(--space-4) 0",
                fontSize: "var(--font-size-2xs)",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                color: "var(--text-secondary)",
              }}
            >
              Preview ({editedSlides.length} slides)
            </Typography>
            {editedSlides.map((slide, idx) => {
              // The three TextFields and three Buttons below render directly on
              // this fill. MuiButtonBase's focus-visible outline (theme.ts)
              // reads var(--focus-ring-color), which defaults to
              // --focus-ring-default (tuned for the app's own light/white
              // surfaces) - too low-contrast on a dark fill. The fill colour
              // here is user-configurable (backgroundColor/backgroundColor2 in
              // src/lib/decks/types.ts accept any hex), so a static
              // classic-only map isn't enough; needsOnNavyFocusRing derives it
              // from the actual colour(s) painted (checking both stops for a
              // gradient, since a control can sit anywhere along it).
              const classicFill = "var(--navy)";
              const fillColors =
                selected.theme.backgroundKind === "classic"
                  ? ["#1a2744"]
                  : selected.theme.backgroundKind === "gradient"
                    ? [selected.theme.backgroundColor, selected.theme.backgroundColor2]
                    : [selected.theme.backgroundColor];
              const focusRingColor = needsOnNavyFocusRing(fillColors)
                ? "var(--focus-ring-on-navy)"
                : "var(--focus-ring-default)";
              const slideStyle = selected.theme.backgroundKind === "classic"
                ? { background: classicFill, color: "var(--on-navy)", "--focus-ring-color": focusRingColor }
                : {
                    background: selected.theme.backgroundKind === "gradient"
                      ? `linear-gradient(${selected.theme.gradientAngle}deg, ${selected.theme.backgroundColor}, ${selected.theme.backgroundColor2})`
                      : selected.theme.backgroundColor,
                    color: selected.theme.fontColor,
                    "--focus-ring-color": focusRingColor,
                  };
              return (
              <Card key={idx} variant="outlined" style={{ marginBottom: "var(--space-4)", ...slideStyle }}>
                <CardContent>
                  {editingSlideIdx === idx ? (
                    <>
                      <TextField
                        label="Title"
                        value={slide.title}
                        onChange={(e) => onEditSlide(idx, { title: e.target.value })}
                        fullWidth
                        size="small"
                        style={{ marginBottom: "var(--space-4)" }}
                      />
                      <TextField
                        label="Bullets (one per line)"
                        value={slide.bullets.join("\n")}
                        onChange={(e) => onEditSlide(idx, { bullets: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })}
                        fullWidth
                        multiline
                        rows={3}
                        size="small"
                        style={{ marginBottom: "var(--space-4)" }}
                      />
                      {slide.code && (
                        <TextField
                          label="Code"
                          value={slide.code}
                          onChange={(e) => onEditSlide(idx, { code: e.target.value })}
                          fullWidth
                          multiline
                          rows={4}
                          size="small"
                          style={{ marginBottom: "var(--space-4)", fontFamily: "monospace" }}
                        />
                      )}
                      <Box style={{ display: "grid", gap: "var(--space-2)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
                        <Button
                          variant="contained"
                          size="small"
                          onClick={() => onSetEditingSlideIdx(null)}
                          sx={{ textTransform: "none" }}
                        >
                          Done
                        </Button>
                        <Button
                          variant="outlined"
                          size="small"
                          onClick={() => onDiscardSlideEdit(idx)}
                          sx={{ textTransform: "none" }}
                        >
                          Discard
                        </Button>
                      </Box>
                    </>
                  ) : (
                    <>
                      <Box style={{ display: "grid", justifyContent: "space-between", alignItems: "start", marginBottom: "var(--space-3)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)" }}>
                        <Typography component="h5" variant="subtitle2" style={{ margin: 0, fontSize: "var(--font-size-md)", fontWeight: 600 }}>{slide.title}</Typography>
                        <Button
                          variant="text"
                          size="small"
                          onClick={() => onSetEditingSlideIdx(idx)}
                          sx={{ textTransform: "none" }}
                        >
                          Edit
                        </Button>
                      </Box>
                      {slide.bullets.length > 0 && (
                        <List component="ul" disablePadding sx={{ listStyle: "revert" }} style={{ margin: "var(--space-2) 0", paddingLeft: "var(--space-6)", fontSize: "var(--font-size-md)" }}>
                          {slide.bullets.map((bullet, i) => (
                            <ListItem disablePadding sx={{ display: "list-item" }} key={i}>{bullet}</ListItem>
                          ))}
                        </List>
                      )}
                      {slide.code && (
                        <Box
                          style={{
                            marginTop: "var(--space-3)",
                            padding: "var(--space-3)",
                            // Overlay darken atop the slide's own (arbitrary,
                            // user-chosen) theme background - not page chrome,
                            // so no page surface token applies here. See report.
                            backgroundColor: "rgba(0,0,0,0.05)",
                            borderRadius: "var(--radius-xs)",
                            fontFamily: "monospace",
                            fontSize: "var(--font-size-sm)",
                            overflow: "auto",
                            maxHeight: "150px",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {slide.codeLanguage && <Box style={{ fontSize: "var(--font-size-xs)", fontWeight: 500, marginBottom: "var(--space-1)" }}>{slide.codeLanguage.toUpperCase()}</Box>}
                          <Box component="pre" style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{slide.code}</Box>
                        </Box>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
              );
            })}
          </Box>

          {/* A43-C wave C2: the conversational ask box (docs/a43-c-scope.md
              section 10/11). ONE optional control - no mode switch, no
              required step before Download/Save/Regenerate below (C-BUDGET).
              Keyboard-submittable (Enter submits, matching a single-line
              TextField's default behavior). */}
          <Box style={{ marginBottom: "var(--space-6)" }}>
            <Typography component="h4" variant="subtitle1"
              style={{
                margin: "0 0 var(--space-3) 0",
                fontSize: "var(--font-size-2xs)",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                color: "var(--text-secondary)",
              }}
            >
              Ask for a change
            </Typography>
            <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "flex-start", gridAutoFlow: "column", gridTemplateColumns: "minmax(0, 1fr) auto", justifyContent: "start" }}>
              <TextField
                label="e.g., make slide 2 punchier"
                value={askDraft}
                onChange={(e) => onAskDraftChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !askBusy && askDraft.trim()) {
                    e.preventDefault();
                    onAskDeck();
                  }
                }}
                disabled={askBusy}
                fullWidth
                size="small"
              />
              <Button
                variant="outlined"
                size="small"
                onClick={onAskDeck}
                disabled={askBusy || !askDraft.trim()}
                sx={{ textTransform: "none", whiteSpace: "nowrap" }}
              >
                {askBusy ? (
                  <Box component="span" role="status" aria-live="polite">
                    <LoadingSpinner size={14} sx={{ marginRight: "var(--space-2)" }} /> Asking…
                  </Box>
                ) : (
                  "Ask"
                )}
              </Button>
            </Box>
            {askOutcome && (
              <Box
                style={{
                  marginTop: "var(--space-3)",
                  padding: "var(--space-3)",
                  backgroundColor: "var(--danger-surface)",
                  border: "1px solid var(--danger-border)",
                  borderRadius: "var(--radius-md)",
                  fontSize: "var(--font-size-sm)",
                  color: "var(--danger)",
                }}
              >
                {askOutcome.text}
                {askOutcome.retryable && " Try again."}
              </Box>
            )}
          </Box>

          {generateError && (
            // The fit report's refusal (docs/a43-scope.md section 7.3/11.4):
            // a slide-count mismatch is caught only once the deck exists and
            // Download/Save is clicked (onDownloadPptx/onSaveToFiles route
            // through fillDeckTemplateFileAction), so it must render here,
            // beside those buttons - the Generate-time block above never
            // reaches this branch, since generatedDeck is already set here.
            <Box
              style={{
                padding: "var(--space-3)",
                backgroundColor: "var(--danger-surface)",
                border: "1px solid var(--danger-border)",
                borderRadius: "var(--radius-md)",
                fontSize: "var(--font-size-sm)",
                color: "var(--danger)",
                marginBottom: "var(--space-4)",
              }}
            >
              {generateError}
            </Box>
          )}

          {draftNote && (
            <Box
              style={{
                padding: "var(--space-3)",
                marginBottom: "var(--space-4)",
                backgroundColor:
                  draftNote.kind === "error"
                    ? "var(--danger-surface)"
                    : "var(--success-surface)",
                border: `1px solid ${draftNote.kind === "error" ? "var(--danger-border)" : "color-mix(in srgb, var(--success) 30%, var(--field-background))"}`,
                color:
                  draftNote.kind === "error" ? "var(--danger)" : "var(--success-ink)",
                borderRadius: "var(--radius-md)",
                fontSize: "var(--font-size-md)",
              }}
            >
              {draftNote.text}
            </Box>
          )}

          <Box style={{ display: "grid", gap: "var(--space-2)", marginBottom: "var(--space-4)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
            <Button
              variant="contained"
              size="small"
              onClick={onDownloadPptx}
              sx={{ textTransform: "none" }}
            >
              Download .pptx
            </Button>
            <Button
              variant="contained"
              size="small"
              onClick={onSaveToFiles}
              loading={savingFile}
              loadingPosition="start"
              disabled={savingFile}
              sx={{ textTransform: "none" }}
            >
              {savingFile ? "Saving…" : "Save to Files"}
            </Button>
            <Button
              variant="outlined"
              size="small"
              loading={savingDraft}
              loadingPosition="start"
              disabled={savingDraft}
              onClick={onSaveDraft}
              sx={{ textTransform: "none" }}
            >
              {savingDraft ? "Saving…" : "Save a copy to Files"}
            </Button>
          </Box>

          <Button
            variant="outlined"
            size="small"
            onClick={onRegenerate}
            sx={{ textTransform: "none" }}
          >
            Regenerate
          </Button>
        </>
      )}
    </Box>
  );
}
