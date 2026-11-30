"use client";

// Renders one selected artifact kind's generation state: idle, loading, a
// produced artifact (content + optional critique + Regenerate), or an error
// (PRES-1 wave 3).

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@mui/material";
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
import { LoadingStatus } from "@/app/components/ui/AppLoading";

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
    <Box
      style={{
        border: "1px solid var(--card-border, rgba(0,0,0,0.1))",
        borderRadius: "var(--radius-md)",
        padding: "var(--space-4)",
        display: "grid",
        gap: "var(--space-3)",
        gridTemplateColumns: "minmax(0, 1fr)",
        alignContent: "start"}}
    >
      <Box style={{ display: "grid", justifyContent: "space-between", alignItems: "center", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)" }}>
        <Typography component="h4" variant="subtitle1" style={{ margin: 0, fontSize: "var(--font-size-lg)" }}>{KIND_LABELS[kind]}</Typography>
        {state.phase === "loading" && <LoadingStatus component="span">Generating {KIND_LABELS[kind].toLowerCase()}…</LoadingStatus>}
      </Box>

      {state.phase === "idle" && (
        <Typography component="p" variant="inherit" style={{ color: "var(--text-secondary)", margin: 0 }}>Not generated yet.</Typography>
      )}

      {state.phase === "error" && (
        <Box
          style={{
            padding: "var(--space-3)",
            backgroundColor: "var(--danger-surface)",
            borderRadius: "var(--radius-xs)",
            color: "var(--danger)",
          }}
        >
          <Typography component="p" variant="inherit" style={{ margin: 0 }}>{state.message}</Typography>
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
        </Box>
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
    </Box>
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
    <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      {artifact.kind === "outline" && (
        <Box component="pre"
          style={{
            margin: 0,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            fontFamily: "inherit",
            fontSize: "var(--font-size-md)",
          }}
        >
          {artifact.content.markdown}
        </Box>
      )}

      {artifact.kind === "activities" && (
        <List component="ul" disablePadding sx={{ listStyle: "revert" }} style={{ margin: 0, paddingLeft: "var(--space-6)" }}>
          {artifact.content.ideas.map((idea, i) => (
            <ListItem disablePadding sx={{ display: "list-item" }} key={i} style={{ fontSize: "var(--font-size-md)" }}>
              {idea}
            </ListItem>
          ))}
        </List>
      )}

      {artifact.kind === "deck" && (
        <DeckArtifact deck={artifact.content} templateFileId={templateFileId} />
      )}

      {artifact.critique && (
        <Box
          style={{
            padding: "var(--space-3)",
            backgroundColor: "rgba(0,0,0,0.03)",
            borderRadius: "var(--radius-xs)",
          }}
        >
          <Box
            style={{
              fontSize: "var(--font-size-xs)",
              fontWeight: 600,
              marginBottom: "var(--space-1)",
              textTransform: "uppercase",
              color: "var(--text-secondary)",
            }}
          >
            Critique
          </Box>
          <Typography component="p" variant="inherit" style={{ margin: 0, fontSize: "var(--font-size-sm)" }}>{artifact.critique.text}</Typography>
        </Box>
      )}

      {!artifact.critique && reviewSkipped && (
        <Box
          style={{
            padding: "var(--space-3)",
            backgroundColor: "var(--warning-surface, rgba(0,0,0,0.03))",
            borderRadius: "var(--radius-xs)",
            color: "var(--text-secondary)",
          }}
        >
          <Typography component="p" variant="inherit" style={{ margin: 0, fontSize: "var(--font-size-sm)" }}>
            AI critique unavailable - generation ran out of time. Regenerate to retry.
          </Typography>
        </Box>
      )}

      <Box>
        <Button
          variant="outlined"
          size="small"
          onClick={onRegenerate}
          loading={regenerating}
          loadingPosition="start"
          disabled={regenerating}
          sx={{ textTransform: "none" }}
        >
          {regenerating ? "Regenerating..." : "Regenerate with context"}
        </Button>
      </Box>
    </Box>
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
    <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      {dialog}
      <Box style={{ display: "grid", justifyContent: "space-between", alignItems: "center", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)" }}>
        <strong>{deck.presentationTitle}</strong>
        <Button
          variant="contained"
          size="small"
          onClick={handleDownload}
          loading={downloading}
          loadingPosition="start"
          disabled={downloading || roleDownloading}
          sx={{ textTransform: "none" }}
        >
          {downloading ? "Preparing..." : "Download .pptx"}
        </Button>
      </Box>
      {downloadError && <Typography component="p" variant="inherit" style={{ color: "var(--danger)", margin: 0 }}>{downloadError}</Typography>}
      <RoleAwareTemplateFill sourceFileId={templateFileId} title={deck.presentationTitle} slides={deck.slides} disabled={downloading} onStart={startRoleDownload} onEnd={finishRoleDownload} />
      <SlideDeckPreview slides={deck.slides} />
    </Box>
  );
}
