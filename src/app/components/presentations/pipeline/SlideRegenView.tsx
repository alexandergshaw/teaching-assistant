"use client";

// Presentations > Slide Deck Pipeline > "Regenerate a slide" full-screen mode
// (PRESENTATIONS-PIPELINE reading B). A thumbnail grid of the deck's slides to
// pick from, an instruction box, and a before/after preview of the regenerated
// CANDIDATE. The committed deck is not touched until the instructor accepts:
// both Accept and Discard route through the pure `applyRegenDecision` reducer
// (panel-logic.ts), and the fetched candidate is held in local, non-persisted
// state.
//
// Thumbnails are STRUCTURAL (number, title, short body preview) - there is no
// slide rasterizer in this stack. The laid-out slide is only visible in the
// downloaded .pptx. OWNER-VERIFICATION: nothing renders under vitest; the
// grid, the before/after pair and the reload behaviour are owner-walks.

import Box from "@mui/material/Box";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, Card, CardActionArea, CardContent, TextField, Typography } from "@mui/material";
import SlideDeckPreview from "../SlideDeckPreview";
import { usePersistedJSON } from "../hooks";
import type { PipelineState } from "@/lib/presentations/pipeline";
import type { PptxSlide } from "@/lib/pptx";
import { applyRegenDecision, buildPipelineRequest, countDeckDependents, extractRegenCandidate, regenInputSignature } from "./panel-logic";
import { recordPipelineDiagnostic } from "./pipeline-objectives";

const PIPELINE_URL = "/api/presentations/pipeline";
const REGEN_SLIDE_INDEX_KEY = "ta-pres-regen-slide-index";
const REGEN_INSTRUCTION_KEY = "ta-pres-regen-instruction";

const MAX_PREVIEW_BULLETS = 2;

type SetPipelineState = (value: PipelineState | ((prev: PipelineState) => PipelineState)) => void;

interface SlideRegenViewProps {
  pipelineState: PipelineState;
  setPipelineState: SetPipelineState;
  contextText: string;
  appliedObjectives: string[];
  sourcesDirty: boolean;
  onBack: () => void;
}

export default function SlideRegenView({ pipelineState, setPipelineState, contextText, appliedObjectives, sourcesDirty, onBack }: SlideRegenViewProps) {
  const slides = pipelineState.deck.artifact?.slides ?? [];
  const [storedIndex, setSelectedIndex] = usePersistedJSON<number>(REGEN_SLIDE_INDEX_KEY, 0);
  const [instruction, setInstruction] = usePersistedJSON<string>(REGEN_INSTRUCTION_KEY, "");
  const [candidate, setCandidate] = useState<PptxSlide | null>(null);
  const [busy, setBusy] = useState(false);
  const [acceptPending, setAcceptPending] = useState<{ slide: PptxSlide; index: number; invalidated: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const signature = regenInputSignature(pipelineState, contextText, appliedObjectives);
  const latest = useRef({ pipelineState, signature, sourcesDirty });
  useLayoutEffect(() => { latest.current = { pipelineState, signature, sourcesDirty }; }, [pipelineState, signature, sourcesDirty]);
  const requestId = useRef(0);
  const alive = useRef(true);
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; requestId.current++; }; }, []);
  const candidateBase = useRef<PptxSlide | null>(null);
  const candidateSignature = useRef("");

  // The persisted index can outlive the deck it pointed into; clamp for use.
  const selectedIndex = slides.length === 0 ? 0 : Math.min(Math.max(Number(storedIndex) || 0, 0), slides.length - 1);
  const current = slides[selectedIndex] ?? null;

  useEffect(() => {
    if (!acceptPending) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const accepted = pipelineState.deck.status === "done" && pipelineState.deck.artifact?.slides[acceptPending.index] === acceptPending.slide;
      if (accepted) {
        recordPipelineDiagnostic("pipeline_slide_candidate_accept", "success", 0, 1, acceptPending.invalidated);
        setCandidate(null); candidateBase.current = null; setInstruction("");
      } else {
        recordPipelineDiagnostic("pipeline_slide_candidate_accept", "failure", 0, 0, 0, "STALE");
        setError("The slide or its inputs changed before acceptance. Your candidate is still available to review.");
      }
      setAcceptPending(null);
    });
    return () => { active = false; };
  }, [acceptPending, pipelineState, setInstruction]);

  function selectSlide(index: number) {
    requestId.current += 1;
    setSelectedIndex(index);
    setCandidate(null);
    setError(null);
  }

  async function handleGenerate() {
    if (sourcesDirty || pipelineState.deck.status !== "done" || instruction.trim() === "") return;
    setBusy(true);
    setError(null);
    setCandidate(null);
    candidateBase.current = null;
    const currentRequest = ++requestId.current;
    const startingSlide = current;
    const started = Date.now();
    try {
      const request = buildPipelineRequest("regen-slide", pipelineState, contextText, {
        slideIndex: selectedIndex,
        instruction,
        objectives: appliedObjectives,
      });
      const res = await fetch(PIPELINE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      const body: unknown = await res.json().catch(() => undefined);
      const next = extractRegenCandidate(res.status, body);
      if (!alive.current || currentRequest !== requestId.current) return;
      const currentDeck = latest.current.pipelineState.deck;
      const stillCurrent = !latest.current.sourcesDirty && currentDeck.status === "done" && latest.current.signature === signature && currentDeck.artifact?.slides[selectedIndex] === startingSlide;
      if (next && stillCurrent) {
        setCandidate(next);
        candidateBase.current = startingSlide;
        candidateSignature.current = signature;
        recordPipelineDiagnostic("pipeline_slide_regeneration", "success", Date.now() - started, 1);
      } else {
        setError("The slide could not be regenerated. Your deck was not changed.");
        recordPipelineDiagnostic("pipeline_slide_regeneration", "failure", Date.now() - started, 0, 0, stillCurrent ? "MODEL_RESPONSE" : "STALE");
      }
    } catch {
      if (!alive.current || currentRequest !== requestId.current) return;
      setError("The slide could not be regenerated. Your deck was not changed.");
      recordPipelineDiagnostic("pipeline_slide_regeneration", "failure", Date.now() - started, 0, 0, "NETWORK");
    } finally {
      if (alive.current && currentRequest === requestId.current) setBusy(false);
    }
  }

  function handleAccept() {
    if (!candidate) return;
    const expected = candidateBase.current;
    if (sourcesDirty || pipelineState.deck.status !== "done" || candidateSignature.current !== signature || !expected || pipelineState.deck.artifact?.slides[selectedIndex] !== expected) {
      setError("This candidate is out of date because the slide changed. Generate it again.");
      recordPipelineDiagnostic("pipeline_slide_candidate_accept", "failure", 0, 0, 0, "STALE");
      return;
    }
    const expectedSignature = candidateSignature.current;
    setAcceptPending({ slide: candidate, index: selectedIndex, invalidated: countDeckDependents(pipelineState) });
    setPipelineState((prev) => !latest.current.sourcesDirty && regenInputSignature(prev, contextText, appliedObjectives) === expectedSignature ? applyRegenDecision(prev, candidate, selectedIndex, "accept", expected) : prev);
  }

  function handleDiscard() {
    if (!candidate) return;
    setPipelineState((prev) => applyRegenDecision(prev, candidate, selectedIndex, "discard"));
    recordPipelineDiagnostic("pipeline_slide_candidate_discard", "success", 0, 1);
    setCandidate(null);
    candidateBase.current = null;
  }

  return (
    <Box style={{ display: "grid", gap: "var(--space-4)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      <Box style={{ display: "grid", justifyContent: "space-between", alignItems: "center", gap: "var(--space-3)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)" }}>
        <Box>
          <Typography variant="h6">Regenerate a slide</Typography>
          <Typography variant="body2" color="text.secondary">
            Pick a slide, say what should change, and compare the result with the current slide before keeping it.
            Every other slide is left as it is.
          </Typography>
        </Box>
        <Button variant="outlined" onClick={() => { requestId.current += 1; onBack(); }} sx={{ textTransform: "none" }}>
          Back to pipeline
        </Button>
      </Box>

      {slides.length === 0 ? (
        <Alert severity="info">Generate the deck first, then come back to regenerate a slide.</Alert>
      ) : (
        <>
          {sourcesDirty && <Alert severity="warning">Source changes are not committed. Return to the pipeline and commit sources before regenerating or accepting a slide.</Alert>}
          <Typography variant="caption" color="text.secondary">
            These previews show each slide&apos;s text and structure, not its final layout. Download the .pptx to see
            the laid-out slide.
          </Typography>
          <Box
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
              gap: "var(--space-3)",
            }}
          >
            {slides.map((slide, idx) => (
              <Card
                key={idx}
                variant="outlined"
                sx={idx === selectedIndex ? { borderColor: "primary.main", borderWidth: 2 } : undefined}
              >
                <CardActionArea onClick={() => selectSlide(idx)} aria-pressed={idx === selectedIndex} disabled={busy}>
                  <CardContent>
                    <Typography variant="caption" color="text.secondary">
                      Slide {idx + 1}
                    </Typography>
                    <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                      {slide.title}
                    </Typography>
                    {slide.bullets.slice(0, MAX_PREVIEW_BULLETS).map((bullet, i) => (
                      <Typography key={i} variant="body2" color="text.secondary" noWrap>
                        {bullet}
                      </Typography>
                    ))}
                    {slide.bullets.length > MAX_PREVIEW_BULLETS && (
                      <Typography variant="caption" color="text.secondary">
                        +{slide.bullets.length - MAX_PREVIEW_BULLETS} more
                      </Typography>
                    )}
                  </CardContent>
                </CardActionArea>
              </Card>
            ))}
          </Box>

          <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "column", gridTemplateColumns: "minmax(0, 1fr) auto", justifyContent: "start" }}>
            <TextField
              label={`What should change on slide ${selectedIndex + 1}?`}
              size="small"
              fullWidth
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              disabled={busy}
            />
            <Button
              variant="contained"
              onClick={handleGenerate}
              loading={busy}
              loadingPosition="start"
              disabled={busy || sourcesDirty || pipelineState.deck.status !== "done" || instruction.trim() === ""}
              sx={{ textTransform: "none" }}
            >
              {busy ? "Generating..." : "Generate candidate"}
            </Button>
          </Box>

          {error && <Alert severity="error">{error}</Alert>}

          {candidate && current && (
            <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              <Box
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                  gap: "var(--space-4)",
                }}
              >
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    Current
                  </Typography>
                  <SlideDeckPreview slides={[current]} startNumber={selectedIndex + 1} />
                </Box>
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    Regenerated candidate
                  </Typography>
                  <SlideDeckPreview slides={[candidate]} startNumber={selectedIndex + 1} />
                </Box>
              </Box>
              <Box style={{ display: "grid", gap: "var(--space-2)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
                <Button variant="contained" onClick={handleAccept} disabled={Boolean(acceptPending) || sourcesDirty || pipelineState.deck.status !== "done"} sx={{ textTransform: "none" }}>
                  Accept
                </Button>
                <Button variant="outlined" onClick={handleDiscard} sx={{ textTransform: "none" }}>
                  Discard
                </Button>
              </Box>
            </Box>
          )}
        </>
      )}
    </Box>
  );
}
