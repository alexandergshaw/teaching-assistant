"use client";

// Renders one selected artifact kind's generation state: idle, loading, a
// produced artifact (content + optional critique + Regenerate), or an error
// (PRES-1 wave 3).

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Button, CircularProgress } from "@mui/material";
import type { ContentArtifactKind, ProducedArtifact } from "@/lib/presentations/types";
import { useTemplateFillReview } from "./TemplateFillReview";
import {
  KIND_LABELS,
  base64ToArrayBuffer,
  chooseDeckDownloadPlan,
  deckDownloadFilename,
} from "./panel-logic";
import SlideDeckPreview from "./SlideDeckPreview";
import RoleAwareTemplateFill from "./RoleAwareTemplateFill";

export type ArtifactCardState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "ok"; artifact: ProducedArtifact; reviewSkipped: boolean }
  | { phase: "error"; message: string; retryable: boolean };

export default function ArtifactCard({
  kind,
  state,
  onRegenerate,
  regenerating,
  templateFileId = "",
}: {
  kind: ContentArtifactKind;
  state: ArtifactCardState;
  onRegenerate: () => void;
  regenerating: boolean;
  templateFileId?: string;
}) {
  return (
    <div
      style={{
        border: "1px solid var(--card-border, rgba(0,0,0,0.1))",
        borderRadius: "var(--radius-md)",
        padding: "var(--space-4)",
        display: "grid",
        gap: "var(--space-3)",
        gridTemplateColumns: "minmax(0, 1fr)",
        alignContent: "start"}}
    >
      <div style={{ display: "grid", justifyContent: "space-between", alignItems: "center", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)" }}>
        <h4 style={{ margin: 0, fontSize: "var(--font-size-lg)" }}>{KIND_LABELS[kind]}</h4>
        {state.phase === "loading" && <CircularProgress size={18} />}
      </div>

      {state.phase === "idle" && (
        <p style={{ color: "var(--text-secondary)", margin: 0 }}>Not generated yet.</p>
      )}

      {state.phase === "error" && (
        <div
          style={{
            padding: "var(--space-3)",
            backgroundColor: "var(--danger-surface)",
            borderRadius: "var(--radius-xs)",
            color: "var(--danger)",
          }}
        >
          <p style={{ margin: 0 }}>{state.message}</p>
          {state.retryable && (
            <Button
              variant="outlined"
              size="small"
              onClick={onRegenerate}
              disabled={regenerating}
              sx={{ textTransform: "none", marginTop: "var(--space-2)" }}
            >
              Retry
            </Button>
          )}
        </div>
      )}

      {state.phase === "ok" && (
        <ArtifactContent
          artifact={state.artifact}
          reviewSkipped={state.reviewSkipped}
          onRegenerate={onRegenerate}
          regenerating={regenerating}
          templateFileId={templateFileId}
        />
      )}
    </div>
  );
}

function ArtifactContent({
  artifact,
  reviewSkipped,
  onRegenerate,
  regenerating,
  templateFileId,
}: {
  artifact: ProducedArtifact;
  reviewSkipped: boolean;
  onRegenerate: () => void;
  regenerating: boolean;
  templateFileId: string;
}) {
  return (
    <div style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      {artifact.kind === "outline" && (
        <pre
          style={{
            margin: 0,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            fontFamily: "inherit",
            fontSize: "var(--font-size-md)",
          }}
        >
          {artifact.content.markdown}
        </pre>
      )}

      {artifact.kind === "activities" && (
        <ul style={{ margin: 0, paddingLeft: "var(--space-6)" }}>
          {artifact.content.ideas.map((idea, i) => (
            <li key={i} style={{ fontSize: "var(--font-size-md)" }}>
              {idea}
            </li>
          ))}
        </ul>
      )}

      {artifact.kind === "deck" && (
        <DeckArtifact deck={artifact.content} templateFileId={templateFileId} />
      )}

      {artifact.critique && (
        <div
          style={{
            padding: "var(--space-3)",
            backgroundColor: "rgba(0,0,0,0.03)",
            borderRadius: "var(--radius-xs)",
          }}
        >
          <div
            style={{
              fontSize: "var(--font-size-xs)",
              fontWeight: 600,
              marginBottom: "var(--space-1)",
              textTransform: "uppercase",
              color: "var(--text-secondary)",
            }}
          >
            Critique
          </div>
          <p style={{ margin: 0, fontSize: "var(--font-size-sm)" }}>{artifact.critique.text}</p>
        </div>
      )}

      {!artifact.critique && reviewSkipped && (
        <div
          style={{
            padding: "var(--space-3)",
            backgroundColor: "var(--warning-surface, rgba(0,0,0,0.03))",
            borderRadius: "var(--radius-xs)",
            color: "var(--text-secondary)",
          }}
        >
          <p style={{ margin: 0, fontSize: "var(--font-size-sm)" }}>
            AI critique unavailable - generation ran out of time. Regenerate to retry.
          </p>
        </div>
      )}

      <div>
        <Button
          variant="outlined"
          size="small"
          onClick={onRegenerate}
          disabled={regenerating}
          sx={{ textTransform: "none" }}
        >
          {regenerating ? "Regenerating..." : "Regenerate with context"}
        </Button>
      </div>
    </div>
  );
}

function DeckArtifact({
  deck,
  templateFileId,
}: {
  deck: import("@/lib/presentations/types").DeckContent;
  templateFileId: string;
}) {
  const [downloading, setDownloading] = useState(false);
  const [roleDownloading, setRoleDownloading] = useState(false);
  const outputLock = useRef(false);
  const startRoleDownload = useCallback(() => { if (outputLock.current) return false; outputLock.current = true; setRoleDownloading(true); return true; }, []);
  const finishRoleDownload = useCallback(() => { outputLock.current = false; setRoleDownloading(false); }, []);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const { fill, dialog } = useTemplateFillReview();
  const current = useRef({ deck, templateFileId });
  useLayoutEffect(() => { current.current = { deck, templateFileId }; }, [deck, templateFileId]);

  async function handleDownload() {
    if (outputLock.current) return;
    outputLock.current = true;
    setDownloading(true);
    setDownloadError(null);
    try {
      let buffer: ArrayBuffer;
      if (chooseDeckDownloadPlan(templateFileId) === "template") {
        // A deck with more slides than the template is REFUSED by the fill
        // action with a worded fit-report; surface it, never drop slides.
        const result = await fill(templateFileId, {
          presentationTitle: deck.presentationTitle,
          slides: deck.slides,
        }, () => current.current.deck === deck && current.current.templateFileId === templateFileId);
        if ("error" in result) {
          setDownloadError(result.error);
          return;
        }
        buffer = base64ToArrayBuffer(result.base64);
      } else {
        const { serializeDeckToPptx } = await import("@/lib/presentations/deck-file");
        buffer = await serializeDeckToPptx(deck);
      }
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = deckDownloadFilename(deck.presentationTitle);
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "Could not build the .pptx file.");
    } finally {
      outputLock.current = false;
      setDownloading(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      {dialog}
      <div style={{ display: "grid", justifyContent: "space-between", alignItems: "center", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)" }}>
        <strong>{deck.presentationTitle}</strong>
        <Button
          variant="contained"
          size="small"
          onClick={handleDownload}
          disabled={downloading || roleDownloading}
          sx={{ textTransform: "none" }}
        >
          {downloading ? "Preparing..." : "Download .pptx"}
        </Button>
      </div>
      {downloadError && <p style={{ color: "var(--danger)", margin: 0 }}>{downloadError}</p>}
      <RoleAwareTemplateFill sourceFileId={templateFileId} title={deck.presentationTitle} slides={deck.slides} disabled={downloading} onStart={startRoleDownload} onEnd={finishRoleDownload} />
      <SlideDeckPreview slides={deck.slides} />
    </div>
  );
}
