"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import { useAccessibility } from "./AccessibilityProvider";
import RemediationEditor, { isRemediable } from "./RemediationEditor";
import OfficeAltEditor from "./OfficeAltEditor";
import DocStructureEditor from "./DocStructureEditor";
import PdfFixEditor from "./PdfFixEditor";
import {
  autoFixOfficeFileAction,
  getAccessibilityItemHtmlAction,
  saveAccessibilityItemHtmlAction,
  suggestAltTextAction,
  suggestLinkTextAction,
} from "../actions";
import { applyFix, isAutoFix, needsAiValue } from "@/lib/accessibility/remediate";
import { getStoredProvider } from "@/lib/llm-provider";
import type { AccessibleItemType, Issue, ItemScan, Severity } from "@/lib/accessibility/types";
import { useModalDismiss } from "./ui/useModalDismiss";

// Ids of the file issues that the headless "fix without preview" can resolve;
// their presence also marks a file as a docx/pptx (vs a PDF we can't auto-fix).
const OFFICE_FIX_RULES = new Set(["office-image-alt", "doc-no-title", "doc-no-structure"]);
const isOfficeFixable = (item: ItemScan): boolean =>
  item.type === "file" && item.issues.some((i) => OFFICE_FIX_RULES.has(i.ruleId));

// An HTML issue the headless fix can apply on its own (deterministic transform or
// an AI alt/link value) — i.e. everything except human-judgment fixes like broken
// links and contrast.
const isHeadlessHtmlFix = (issue: Issue): boolean => isAutoFix(issue) || needsAiValue(issue);
// Any item that the bulk "fix without preview" can act on.
const isBulkFixable = (item: ItemScan): boolean =>
  isOfficeFixable(item) || (isRemediable(item.type) && item.issues.some(isHeadlessHtmlFix));
const itemKey = (item: { type: AccessibleItemType; id: string }) => `${item.type}:${item.id}`;

// What's being fixed right now (drives the RemediationEditor overlay).
type FixTarget = { type: AccessibleItemType; id: string; title: string; issue: Issue };

// Build the ordered list of editor "stops" for a review walkthrough. Each stop
// opens one editor: a file contributes at most one image-alt stop and one
// structure stop (each editor fixes all of its kind at once); HTML items
// contribute one stop per fixable issue.
function buildReviewQueue(items: ItemScan[]): FixTarget[] {
  const queue: FixTarget[] = [];
  for (const item of items) {
    const fixable = item.issues.filter((i) => i.fixKind !== "flag");
    if (fixable.length === 0) continue;
    const at = (issue: Issue): FixTarget => ({ type: item.type, id: item.id, title: item.title, issue });
    if (item.type === "file") {
      const alt = fixable.find((i) => i.ruleId === "office-image-alt");
      if (alt) queue.push(at(alt));
      const structure = fixable.find((i) => i.ruleId === "doc-no-title" || i.ruleId === "doc-no-structure");
      if (structure) queue.push(at(structure));
      const pdf = fixable.find((i) => i.ruleId.startsWith("pdf-"));
      if (pdf) queue.push(at(pdf));
    } else if (isRemediable(item.type)) {
      for (const issue of fixable) queue.push(at(issue));
    }
  }
  return queue;
}

const SEVERITY: Record<Severity, { color: string; label: string }> = {
  error: { color: "var(--danger)", label: "Error" },
  warning: { color: "var(--warning)", label: "Warning" },
  suggestion: { color: "var(--accent-ink)", label: "Suggestion" },
};

const TYPE_LABEL: Record<AccessibleItemType, string> = {
  page: "Page",
  assignment: "Assignment",
  quiz: "Quiz",
  discussion: "Discussion",
  announcement: "Announcement",
  syllabus: "Syllabus",
  file: "File",
};

const SEV_RANK: Record<Severity, number> = { error: 0, warning: 1, suggestion: 2 };

function Dot({ color }: { color: string }) {
  return (
    <Box component="span"
      aria-hidden="true"
      style={{ display: "inline-block", width: 9, height: 9, borderRadius: "50%", background: color, flexShrink: 0 }}
    />
  );
}

const TRANSITION_MS = 320;
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

export default function AccessibilityCenter() {
  const a11y = useAccessibility();
  const [fixTarget, setFixTarget] = useState<FixTarget | null>(null);
  // The review walkthrough: a snapshot queue of stops and the current index.
  // null queue = not reviewing (the Fix buttons open editors one-off).
  const [reviewQueue, setReviewQueue] = useState<FixTarget[] | null>(null);
  const [reviewIndex, setReviewIndex] = useState(0);
  // Headless bulk-fix: ticked item keys (`type:id`) and live progress while fixing.
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [fixing, setFixing] = useState<{ done: number; total: number } | null>(null);
  // Keep the panel mounted through its slide-out so the exit animates too:
  // `render` controls mounting, `shown` drives the open/closed transform.
  const [render, setRender] = useState(false);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    if (a11y.centerOpen) {
      setRender(true);
      // Two animation frames so the browser actually paints the off-screen state
      // (translateX 100%) before we flip to 0 — otherwise it jumps instead of slides.
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setShown(false);
    const id = window.setTimeout(() => setRender(false), TRANSITION_MS);
    return () => window.clearTimeout(id);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [a11y.centerOpen]);

  // Dismiss the panel. Trap 3 (REGRESSION entry 281's warning to this wave):
  // this must also clear fixTarget/reviewQueue/reviewIndex, not just tell the
  // provider the panel is closed. Closing used to leave fixTarget set when a
  // remediation editor was open - the editor unmounts as a DOM side effect of
  // `render` going false, but fixTarget itself is this component's own state,
  // and this component never unmounts (entry 273 check 7), so the stale value
  // survived. The NEXT open would then remount the panel AND the stale-target
  // editor in the SAME commit; React runs child effects before parent
  // effects, so the editor's useModalDismiss registration would fire first
  // and this panel's newly-adopted one would land on top of the shared stack
  // - Escape would then dismiss the whole panel while an editor was still on
  // screen, with two traps fighting over focus. That was unreachable before
  // this panel registered at all; adopting the hook makes it reachable.
  // Clearing here instead of patching the stack's ordering is the smaller,
  // more local fix, and it is the right one: no editor's own local state (its
  // fetched HTML, its AI-suggested alt/link text) survives a remount anyway -
  // every one of the four refetches from scratch on mount - so resuming into
  // a stale fixTarget was never preserving any unsaved work. It was an
  // accidental side effect of never resetting this state, not a feature
  // worth keeping. reviewQueue/reviewIndex are cleared alongside fixTarget
  // for the same reason: left stale, a later ad hoc "Fix" click would run
  // afterFix's review-mode branch against a review the user never resumed.
  const close = () => {
    a11y.setCenterOpen(false);
    setFixTarget(null);
    setReviewQueue(null);
    setReviewIndex(0);
  };

  // Trap 1: this hook must run on every render, unconditionally - it sits
  // above the `if (!render) return null` below rather than after it.
  //
  // Trap 2: `open` is `shown`, not `render` and not `a11y.centerOpen`.
  // `render` stays true for the entire TRANSITION_MS exit slide, so a
  // hardcoded `true` (or `open: render`) would keep an off-screen,
  // mid-animation panel registered and topmost in the shared stack for the
  // full 320ms, stealing Escape and the focus trap from whatever the user
  // actually sees on screen next.
  // `a11y.centerOpen` looks like the more obvious "source of truth" pick,
  // but it flips before the <aside> exists: on open, this component's own
  // effect above sets `render` true first and only sets `shown` true two
  // animation frames later (deliberately, so the browser paints the
  // off-screen position before the slide-in starts). If `open` were
  // `a11y.centerOpen`, the render where `centerOpen` first flips true would
  // still have `render === false` (that only updates via the effect, after
  // this render commits) - so containerRef.current would still be null. This
  // hook's initial-focus effect is gated on `[open]`, and `open` would
  // already be `true` on THAT render and would stay `true` for the rest of
  // the session - so the effect fires exactly once, against a null
  // container, and never runs again once the <aside> actually mounts:
  // initial focus would silently never land anywhere. `shown` does not have
  // this problem, because it is deliberately sequenced (via the double
  // requestAnimationFrame above) to flip true only after `render` has
  // already flipped true and the <aside> has painted - so containerRef will
  // always be attached by the time `open` becomes true. On close, `shown`
  // flips false in the very effect that starts the exit animation, so this
  // modal deregisters, drops the trap and the Escape listener, and restores
  // focus immediately - rather than lingering registered through the full
  // exit transition the way `render` would.
  const { containerRef } = useModalDismiss<HTMLElement>({ open: shown, onDismiss: close });

  if (!render) return null;

  const flagged = Object.values(a11y.items)
    .filter((it) => it.issues.length > 0)
    .sort((x, y) => y.errorCount - x.errorCount || y.warningCount - x.warningCount);

  // Name the course under review: its display name, else its Canvas id from the URL.
  const courseId = a11y.courseUrl.match(/\/courses\/(\d+)/)?.[1];
  const courseLabel = a11y.courseName || (courseId ? `Course ${courseId}` : "");

  const reviewQueueNow = buildReviewQueue(flagged);

  // Open the first stop and enter review mode.
  const startReview = () => {
    if (reviewQueueNow.length === 0) return;
    setReviewQueue(reviewQueueNow);
    setReviewIndex(0);
    setFixTarget(reviewQueueNow[0]);
  };
  const endReview = () => {
    setReviewQueue(null);
    setReviewIndex(0);
    setFixTarget(null);
  };
  // Move to the next stop after a save; end the walkthrough once past the last.
  const advanceReview = () => {
    if (!reviewQueue) {
      setFixTarget(null);
      return;
    }
    const next = reviewIndex + 1;
    if (next >= reviewQueue.length) {
      endReview();
    } else {
      setReviewIndex(next);
      setFixTarget(reviewQueue[next]);
    }
  };
  // After an editor closes: in review, a save advances and a cancel exits;
  // outside review, just clear the overlay.
  const afterFix = (saved: boolean) => {
    if (!reviewQueue) {
      setFixTarget(null);
      return;
    }
    if (saved) advanceReview();
    else endReview();
  };
  const reviewProgress = reviewQueue ? { index: reviewIndex + 1, total: reviewQueue.length } : undefined;

  const bulkItems = flagged.filter(isBulkFixable);
  const selectedCount = bulkItems.filter((it) => selectedKeys.has(itemKey(it))).length;
  const allSelected = bulkItems.length > 0 && selectedCount === bulkItems.length;
  const toggleSelected = (it: ItemScan) =>
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      const k = itemKey(it);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const toggleSelectAll = () =>
    setSelectedKeys(allSelected ? new Set() : new Set(bulkItems.map(itemKey)));

  // Apply every headless HTML fix on one item (AI alt/link + deterministic
  // transforms) in the browser, save the result, and re-scan it.
  const fixHtmlItem = async (item: ItemScan, provider: ReturnType<typeof getStoredProvider>): Promise<void> => {
    const fetched = await getAccessibilityItemHtmlAction(a11y.courseUrl, item.type, item.id, a11y.acronym);
    if ("error" in fetched) return;
    let html = fetched.html;
    for (const issue of item.issues.filter(isHeadlessHtmlFix)) {
      let value: string | undefined;
      if (needsAiValue(issue)) {
        const sug =
          issue.fixKind === "ai-alt"
            ? await suggestAltTextAction(item.title, issue.locator.snippet, provider)
            : await suggestLinkTextAction(item.title, issue.locator.snippet, provider);
        if (!("error" in sug)) value = sug.text;
      }
      const res = applyFix(html, issue, value);
      if (res.changed) html = res.html;
    }
    const saved = await saveAccessibilityItemHtmlAction(a11y.courseUrl, item.type, item.id, html, a11y.acronym);
    if (!("error" in saved)) await a11y.rescanItem(item.type, item.id);
  };

  // Fix every selected item headlessly (files via the server action, pages/etc.
  // in the browser) and save each back to Canvas — no editor previews.
  const fixSelected = async () => {
    const targets = bulkItems.filter((it) => selectedKeys.has(itemKey(it)));
    if (targets.length === 0 || fixing) return;
    const provider = getStoredProvider();
    setFixing({ done: 0, total: targets.length });
    for (let i = 0; i < targets.length; i += 1) {
      const it = targets[i];
      if (it.type === "file") {
        const r = await autoFixOfficeFileAction(a11y.courseUrl, Number(it.id), a11y.acronym, provider);
        if (!("error" in r)) a11y.setFileScan(it.id, it.title, r.issues);
      } else {
        await fixHtmlItem(it, provider);
      }
      setFixing({ done: i + 1, total: targets.length });
    }
    setFixing(null);
    setSelectedKeys(new Set());
  };

  const panel: CSSProperties = {
    position: "fixed",
    top: 0,
    right: 0,
    bottom: 0,
    width: "min(440px, 96vw)",
    background: "var(--field-background)",
    borderLeft: "1px solid var(--field-border)",
    // No directional token exists for a side-sliding panel's shadow (the
    // closed shadow set is symmetric, meant for things that float centered
    // - see docs/aesthetics-pass-acceptance-criteria.md's elevation table);
    // --shadow-lg is the nearest tier (this panel is a floating, modal-like
    // surface) and is reported as a token gap rather than left as a literal.
    boxShadow: "var(--shadow-lg)",
    zIndex: 10000,
    display: "grid", alignContent: "start",
    gridAutoFlow: "row",
    transform: shown ? "translateX(0)" : "translateX(100%)",
    transition: `transform ${TRANSITION_MS}ms ${EASE}`,
    willChange: "transform",
  };

  return (
    <>
      <Box
        onClick={close}
        style={{
          position: "fixed",
          inset: 0,
          // rgba(15,23,42,x) is exactly --text-primary (#0f172a) - expressed
          // as a color-mix over the token instead of the raw triplet (AC5).
          background: "color-mix(in srgb, var(--text-primary) 32%, transparent)",
          zIndex: 9999,
          opacity: shown ? 1 : 0,
          transition: `opacity ${TRANSITION_MS}ms ease`,
        }}
        aria-hidden="true"
      />
      <Box component="aside" style={panel} role="dialog" aria-modal="true" aria-label="Accessibility Center" tabIndex={-1} ref={containerRef}>
        {/* Header */}
        <Box style={{ padding: "var(--space-4)", borderBottom: "1px solid var(--field-border)" }}>
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", justifyContent: "space-between", gap: "var(--space-3)" }}>
            <Box style={{ minWidth: 0 }}>
              {/* AC7: a top-level panel's title is --font-size-xl. */}
              <Typography component="h2" variant="h5" style={{ margin: 0, fontSize: "var(--font-size-xl)", fontWeight: 700, color: "var(--text-primary)" }}>Accessibility</Typography>
              {a11y.hasCourse && courseLabel && (
                <Box
                  title={courseLabel}
                  style={{ fontSize: "var(--font-size-xs)", color: "var(--text-secondary)", marginTop: "var(--space-1)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 240 }}
                >
                  {courseLabel}
                </Box>
              )}
            </Box>
            <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)" }}>
              <Button
                variant="outlined"
                size="small"
                onClick={() => a11y.checkLinks()}
                loading={a11y.linkStatus === "running"}
                loadingPosition="start"
                disabled={a11y.linkStatus === "running"}
                title="Run Canvas's link validator and merge broken links into this list"
              >
                {a11y.linkStatus === "running" ? "Checking links…" : a11y.linkStatus === "done" ? "Recheck links" : "Check links"}
              </Button>
              <Button
                variant={reviewQueueNow.length === 0 ? "outlined" : "contained"}
                size="small"
                onClick={startReview}
                disabled={reviewQueueNow.length === 0}
                title="Step through every fixable issue; saving moves you to the next"
              >
                {reviewQueueNow.length === 0 ? "Review all" : `Review all (${reviewQueueNow.length})`}
              </Button>
              <Button
                variant="outlined"
                size="small"
                onClick={() => a11y.rescanAll()}
                loading={a11y.status === "scanning"}
                loadingPosition="start"
                disabled={a11y.status === "scanning"}
              >
                {a11y.status === "scanning" ? "Scanning…" : "Rescan"}
              </Button>
              <Button
                variant="outlined"
                size="small"
                onClick={close}
                aria-label="Close"
              >
                Close
              </Button>
            </Box>
          </Box>
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-3)", marginTop: "var(--space-2)", fontSize: "var(--font-size-sm)", color: "var(--text-secondary)" }}>
            <Box component="span" style={{ display: "inline-grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-1)" }}>
              <Dot color={SEVERITY.error.color} /> {a11y.errorCount} errors
            </Box>
            <Box component="span" style={{ display: "inline-grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-1)" }}>
              <Dot color={SEVERITY.warning.color} /> {a11y.warningCount} warnings
            </Box>
            <Box component="span" style={{ display: "inline-grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-1)" }}>
              <Dot color={SEVERITY.suggestion.color} /> {a11y.suggestionCount} suggestions
            </Box>
          </Box>

          {bulkItems.length > 0 && (
            <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", alignItems: "center", gap: "var(--space-2)", alignContent: "start", marginTop: "var(--space-3)", paddingTop: "var(--space-2)", borderTop: "1px solid var(--field-border)" }}>
              <FormControlLabel
                control={<Checkbox checked={allSelected} onChange={toggleSelectAll} size="small" aria-label="Select all fixable items" />}
                label={selectedCount > 0 ? `${selectedCount} selected` : `Select all (${bulkItems.length})`}
                sx={{ fontSize: "var(--font-size-sm)" }}
              />
              <Button
                variant="contained"
                size="small"
                onClick={fixSelected}
                disabled={selectedCount === 0 || !!fixing}
                title="Auto-fix the selected items (AI alt/link text, headings, titles, language) and save to Canvas without opening an editor"
                sx={{ marginLeft: "auto", fontSize: "var(--font-size-sm)" }}
              >
                {fixing ? `Fixing ${fixing.done}/${fixing.total}…` : "Fix selected without preview"}
              </Button>
            </Box>
          )}
        </Box>

        {/* Body */}
        <Box style={{ flex: 1, overflowY: "auto", padding: "var(--space-3)" }}>
          {!a11y.hasCourse ? (
            <Typography component="p" variant="inherit" style={{ color: "var(--text-secondary)", fontSize: "var(--font-size-md)" }}>
              Open a course under LMS Integration to scan it for accessibility issues.
            </Typography>
          ) : a11y.status === "scanning" && flagged.length === 0 ? (
            <Typography component="p" variant="inherit" style={{ color: "var(--text-secondary)", fontSize: "var(--font-size-md)" }}>Scanning the course…</Typography>
          ) : a11y.status === "error" ? (
            <Typography component="p" variant="inherit" style={{ color: "var(--danger)", fontSize: "var(--font-size-md)" }}>{a11y.error ?? "Scan failed."}</Typography>
          ) : flagged.length === 0 ? (
            <Typography component="p" variant="inherit" style={{ color: "var(--success-ink)", fontSize: "var(--font-size-md)", fontWeight: 600 }}>
              No accessibility issues found in this course.
            </Typography>
          ) : (
            flagged.map((item) => (
              <ItemBlock
                key={`${item.type}:${item.id}`}
                item={item}
                selected={isBulkFixable(item) ? selectedKeys.has(itemKey(item)) : undefined}
                onToggleSelect={isBulkFixable(item) ? () => toggleSelected(item) : undefined}
                onFix={(issue) => setFixTarget({ type: item.type, id: item.id, title: item.title, issue })}
              />
            ))
          )}
        </Box>
      </Box>

      {fixTarget && fixTarget.type === "file" && fixTarget.issue.ruleId === "office-image-alt" ? (
        <OfficeAltEditor
          courseUrl={a11y.courseUrl}
          acronym={a11y.acronym}
          fileId={Number(fixTarget.id)}
          title={fixTarget.title}
          progress={reviewProgress}
          onSkip={reviewQueue ? advanceReview : undefined}
          onClose={(result) => {
            if (result) a11y.setFileScan(fixTarget.id, fixTarget.title, result.issues);
            afterFix(!!result);
          }}
        />
      ) : fixTarget && fixTarget.type === "file" && fixTarget.issue.ruleId.startsWith("pdf-") ? (
        <PdfFixEditor
          courseUrl={a11y.courseUrl}
          acronym={a11y.acronym}
          fileId={Number(fixTarget.id)}
          title={fixTarget.title}
          progress={reviewProgress}
          onSkip={reviewQueue ? advanceReview : undefined}
          onClose={(result) => {
            if (result) a11y.setFileScan(fixTarget.id, fixTarget.title, result.issues);
            afterFix(!!result);
          }}
        />
      ) : fixTarget && fixTarget.type === "file" ? (
        <DocStructureEditor
          courseUrl={a11y.courseUrl}
          acronym={a11y.acronym}
          fileId={Number(fixTarget.id)}
          title={fixTarget.title}
          progress={reviewProgress}
          onSkip={reviewQueue ? advanceReview : undefined}
          onClose={(resolved) => {
            // Clear just the issues this editor fixed; keep the file's others.
            if (resolved && resolved.length > 0) {
              const current = a11y.getItem("file", fixTarget.id)?.issues ?? [];
              a11y.setFileScan(fixTarget.id, fixTarget.title, current.filter((i) => !resolved.includes(i.ruleId)));
            }
            afterFix(!!resolved);
          }}
        />
      ) : fixTarget ? (
        <RemediationEditor
          courseUrl={a11y.courseUrl}
          acronym={a11y.acronym}
          type={fixTarget.type}
          id={fixTarget.id}
          title={fixTarget.title}
          issue={fixTarget.issue}
          progress={reviewProgress}
          onSkip={reviewQueue ? advanceReview : undefined}
          onClose={(saved) => afterFix(saved)}
        />
      ) : null}
    </>
  );
}

function ItemBlock({
  item,
  selected,
  onToggleSelect,
  onFix,
}: {
  item: ItemScan;
  selected?: boolean;
  onToggleSelect?: () => void;
  onFix: (issue: Issue) => void;
}) {
  const remediable = isRemediable(item.type) || item.type === "file";
  const issues = [...item.issues].sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]);
  return (
    <Box style={{ marginBottom: "var(--space-3)", border: "1px solid var(--field-border)", borderRadius: "var(--radius-md)", overflow: "hidden" }}>
      <Box style={{ padding: "var(--space-2) var(--space-3)", background: "var(--surface-subtle)", borderBottom: "1px solid var(--field-border)", display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)", alignItems: "flex-start" }}>
        {onToggleSelect && (
          <Checkbox
            checked={!!selected}
            onChange={onToggleSelect}
            slotProps={{ input: { "aria-label": `Select ${item.title} for bulk fix` } }}
            size="small"
            sx={{ marginTop: "var(--space-1)", flexShrink: 0 }}
          />
        )}
        <Box style={{ minWidth: 0 }}>
          {/* AM5: the tracked-uppercase micro-label idiom, pinned exactly -
              --font-size-2xs / weight 700 / letter-spacing 0.06em / --text-secondary. */}
          <Box style={{ fontSize: "var(--font-size-2xs)", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-secondary)" }}>
            {TYPE_LABEL[item.type]}
          </Box>
          <Box style={{ fontSize: "var(--font-size-md)", fontWeight: 600, color: "var(--text-primary)", wordBreak: "break-word" }}>{item.title}</Box>
        </Box>
      </Box>
      <List component="ul" disablePadding sx={{ listStyle: "revert" }} style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {issues.map((issue, i) => (
          <ListItem disablePadding sx={{ display: "list-item" }}
            key={i}
            style={{ padding: "var(--space-2) var(--space-3)", borderTop: i === 0 ? "none" : "1px solid var(--border-soft)", display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)", alignItems: "flex-start" }}
          >
            <Box component="span" style={{ marginTop: "var(--space-1)" }}>
              <Dot color={SEVERITY[issue.severity].color} />
            </Box>
            <Box style={{ minWidth: 0, flex: 1 }}>
              <Box style={{ fontSize: "var(--font-size-md)", color: "var(--text-primary)" }}>{issue.message}</Box>
              <Box style={{ fontSize: "var(--font-size-xs)", color: "var(--text-muted)", marginTop: "var(--space-1)" }}>
                {SEVERITY[issue.severity].label}
                {issue.wcag ? ` · WCAG ${issue.wcag}` : ""}
              </Box>
            </Box>
            {remediable && issue.fixKind !== "flag" && (
              <Button
                variant="outlined"
                size="small"
                onClick={() => onFix(issue)}
                title="Open an editor with this fix pre-applied"
                sx={{ flexShrink: 0, fontSize: "var(--font-size-xs)", alignSelf: "center" }}
              >
                Fix
              </Button>
            )}
          </ListItem>
        ))}
      </List>
    </Box>
  );
}
