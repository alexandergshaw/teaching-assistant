"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { useEffect, useState } from "react";
import { useSupabase } from "@/context/SupabaseProvider";
import { formatRelative } from "@/app/utils/time";
import {
  createProblem,
  updateProblem,
  deleteProblem,
  listProblems,
  listSolutionsForProblem,
  type Problem,
  type ProblemSolution,
} from "@/lib/problems";
import { createWorkflowTrigger, deleteWorkflowTrigger, listWorkflowTriggers, updateWorkflowTrigger } from "@/lib/workflow-triggers";
import styles from "../knowledge/knowledge.module.css";
import { AppInput, AppTextarea } from "@/app/components/ui/AppFormField";

/**
 * Panel for managing user problems and their proposed solutions.
 * Problems are items the user keeps track of; the problem-solving-companion
 * workflow can be set up to automatically propose solutions whenever any other
 * workflow completes.
 */
export default function ProblemsPanel() {
  const { supabase, user } = useSupabase();
  const [problems, setProblems] = useState<Problem[]>([]);
  const [solutions, setSolutions] = useState<Record<string, ProblemSolution[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"open" | "resolved" | "all">(() => {
    if (typeof window === "undefined") return "open";
    const stored = localStorage.getItem("ta-problems-filter");
    return stored === "resolved" || stored === "all" || stored === "open" ? stored : "open";
  });
  const [draftText, setDraftText] = useState(() =>
    typeof window === "undefined" ? "" : localStorage.getItem("ta-problems-draft") ?? ""
  );
  const [draftDetail, setDraftDetail] = useState(() =>
    typeof window === "undefined" ? "" : localStorage.getItem("ta-problems-draft-detail") ?? ""
  );
  const [expandedProblem, setExpandedProblem] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [autoProposalEnabled, setAutoProposalEnabled] = useState(false);
  const [checkingAutoProposal, setCheckingAutoProposal] = useState(true);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem("ta-problems-filter", filter);
  }, [filter]);

  useEffect(() => {
    localStorage.setItem("ta-problems-draft", draftText);
  }, [draftText]);

  useEffect(() => {
    localStorage.setItem("ta-problems-draft-detail", draftDetail);
  }, [draftDetail]);

  // Load problems and the auto-proposal trigger state on mount or when the
  // user changes. Inline async bodies with a cancelled flag; every setState
  // happens after an await, and mutation handlers update local state directly.
  useEffect(() => {
    if (!user || !supabase) return;
    let cancelled = false;
    (async () => {
      try {
        const allProblems = await listProblems(supabase, user.id);
        const newSolutions: Record<string, ProblemSolution[]> = {};
        for (const problem of allProblems) {
          newSolutions[problem.id] = await listSolutionsForProblem(supabase, user.id, problem.id);
        }
        if (!cancelled) {
          setProblems(allProblems);
          setSolutions(newSolutions);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load problems.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    (async () => {
      try {
        const triggers = await listWorkflowTriggers(supabase, user.id);
        const autoProposal = triggers.find(
          (t) =>
            t.eventType === "workflow-completed" &&
            t.workflowId === "problem-solving-companion" &&
            (t.eventConfig.workflow === "*" || t.eventConfig.sourceWorkflowId === "*")
        );
        if (!cancelled) setAutoProposalEnabled(!!autoProposal);
      } catch (err) {
        console.error("Failed to check auto-proposal trigger:", err);
      } finally {
        if (!cancelled) setCheckingAutoProposal(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, supabase]);

  const handleAddProblem = async () => {
    if (!user || !supabase || !draftText.trim()) return;
    try {
      setSavingId("new");
      const newProblem = await createProblem(supabase, user.id, {
        title: draftText.trim(),
        detail: draftDetail.trim(),
      });
      setProblems((prev) => [newProblem, ...prev]);
      setSolutions((prev) => ({ ...prev, [newProblem.id]: [] }));
      setDraftText("");
      setDraftDetail("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create problem.");
    } finally {
      setSavingId(null);
    }
  };

  const handleUpdateStatus = async (problemId: string, newStatus: "open" | "resolved") => {
    if (!user || !supabase) return;
    try {
      setSavingId(problemId);
      await updateProblem(supabase, user.id, problemId, { status: newStatus });
      setProblems((prev) =>
        prev.map((p) => (p.id === problemId ? { ...p, status: newStatus } : p))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update problem.");
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteProblem = async (problemId: string) => {
    if (!user || !supabase) return;
    try {
      setSavingId(problemId);
      await deleteProblem(supabase, user.id, problemId);
      setProblems((prev) => prev.filter((p) => p.id !== problemId));
      setSolutions((prev) => {
        const newSol = { ...prev };
        delete newSol[problemId];
        return newSol;
      });
      setPendingDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete problem.");
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteClick = (problemId: string) => {
    if (pendingDeleteId === problemId) {
      handleDeleteProblem(problemId);
    } else {
      setPendingDeleteId(problemId);
      setTimeout(() => setPendingDeleteId(null), 2000);
    }
  };

  const handleToggleAutoProposal = async () => {
    if (!user || !supabase) return;
    try {
      setCheckingAutoProposal(true);
      if (autoProposalEnabled) {
        const triggers = await listWorkflowTriggers(supabase, user.id);
        const autoProposal = triggers.find(
          (t) =>
            t.eventType === "workflow-completed" &&
            t.workflowId === "problem-solving-companion" &&
            (t.eventConfig.workflow === "*" || t.eventConfig.sourceWorkflowId === "*")
        );
        if (autoProposal) {
          await deleteWorkflowTrigger(supabase, user.id, autoProposal.id);
          setAutoProposalEnabled(false);
        }
      } else {
        const trigger = await createWorkflowTrigger(supabase, user.id, {
          eventType: "workflow-completed",
          eventConfig: { workflow: "*" },
          workflowId: "problem-solving-companion",
          workflowName: "Propose Solutions to Open Problems",
          unattended: true,
          fieldValues: {},
        });
        await updateWorkflowTrigger(supabase, user.id, trigger.id, { enabled: true });
        setAutoProposalEnabled(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update auto-proposal setting.");
    } finally {
      setCheckingAutoProposal(false);
    }
  };

  const filteredProblems = problems.filter((p) => {
    if (filter === "open") return p.status === "open";
    if (filter === "resolved") return p.status === "resolved";
    return true;
  });

  return (
    <Box className={styles.card}>
      <Box className={styles.cardHeader}>
        <Typography component="h2" variant="h5" className={styles.cardTitle}>Problems</Typography>
        <Button type="submit"
          className={styles.secondaryButton}
          onClick={handleToggleAutoProposal}
          disabled={checkingAutoProposal}
        >
          {checkingAutoProposal ? "Loading…" : autoProposalEnabled ? "Auto-proposal: On" : "Auto-proposal: Off"}
        </Button>
      </Box>

      {error && <Typography component="p" variant="inherit" className={styles.error}>{error}</Typography>}

      <Box style={{ marginBottom: "var(--space-4)" }}>
        <Box style={{ marginBottom: "var(--space-2)" }}>
          <AppInput
            className={styles.input}
            type="text"
            placeholder="Problem title"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            disabled={savingId === "new"}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleAddProblem();
              }
            }}
          />
        </Box>
        <Box style={{ marginBottom: "var(--space-2)" }}>
          <AppTextarea
            className={styles.input}
            placeholder="Additional details (optional)"
            value={draftDetail}
            onChange={(e) => setDraftDetail(e.target.value)}
            disabled={savingId === "new"}
            rows={3}
          />
        </Box>
        <Button type="submit"
          className={styles.button}
          onClick={handleAddProblem}
          disabled={!draftText.trim() || savingId === "new"}
        >
          {savingId === "new" ? "Adding…" : "Add Problem"}
        </Button>
      </Box>

      <Box style={{ marginBottom: "var(--space-3)", display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)" }}>
        {(["open", "resolved", "all"] as const).map((f) => (
          <Button type="submit"
            key={f}
            className={filter === f ? styles.badge : styles.badgeOutline}
            onClick={() => setFilter(f)}
          >
            {f.charAt(0).toUpperCase() + f.slice(1)} ({problems.filter((p) => f === "all" || p.status === f).length})
          </Button>
        ))}
      </Box>

      {loading ? (
        // A real spinner (AM10/AM11: anything over ~400ms), not bare text -
        // .status stays plain deliberately (see knowledge.module.css's own
        // comment on that class) since it is shared with this panel's static
        // empty-state uses just below, so the spinner is built inline here
        // instead, matching the exact page.module.css .spinner recipe.
        <Box
          role="status"
          aria-live="polite"
          style={{
            display: "grid", gridAutoFlow: "column", alignContent: "start",
            alignItems: "center",
            justifyContent: "center",
            gap: "var(--space-2)",
            padding: "var(--space-6) var(--space-4)",
            color: "var(--text-secondary)",
            fontSize: "var(--font-size-md)",
          }}
        >
          <Box component="span"
            aria-hidden="true"
            style={{
              width: 16,
              height: 16,
              flexShrink: 0,
              borderRadius: "var(--radius-round)",
              border: "2px solid color-mix(in srgb, var(--accent) 20%, transparent 80%)",
              borderTopColor: "var(--accent-ink)",
              animation: "ta-spin 0.8s linear infinite",
            }}
          />
          Loading problems…
        </Box>
      ) : filteredProblems.length === 0 ? (
        <Typography component="p" variant="inherit" className={styles.status}>No {filter === "all" ? "" : filter} problems yet.</Typography>
      ) : (
        <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.list}>
          {filteredProblems.map((problem) => (
            // No inline marginBottom here - .list already sets `gap:
            // var(--space-3)` between cards; stacking a second margin on top
            // doubled the rhythm between problems (and left a trailing gap
            // after the last one). AC11: reduce chrome that carries no
            // information.
            <ListItem disablePadding sx={{ display: "list-item" }} key={problem.id} className={styles.card}>
              <Box className={styles.cardHeader}>
                <Typography component="h3" variant="h6" className={styles.cardTitle}>{problem.title}</Typography>
                <Box component="span" className={`${styles.badge} ${problem.status === "resolved" ? styles.badgeResolved : styles.badgeOpen}`}>
                  {problem.status}
                </Box>
              </Box>

              {problem.detail && <Typography component="p" variant="inherit" style={{ margin: "var(--space-2) 0" }}>{problem.detail}</Typography>}

              <Box
                style={{
                  display: "grid", gridAutoFlow: "column", alignContent: "start",
                  gap: "var(--space-2)",
                  marginTop: "var(--space-2)",
                  marginBottom: "var(--space-2)",
                }}
              >
                {problem.status === "open" && (
                  <Button type="submit"
                    className={styles.secondaryButton}
                    onClick={() => handleUpdateStatus(problem.id, "resolved")}
                    disabled={savingId === problem.id}
                  >
                    {savingId === problem.id ? "Saving…" : "Mark Resolved"}
                  </Button>
                )}
                {problem.status === "resolved" && (
                  <Button type="submit"
                    className={styles.secondaryButton}
                    onClick={() => handleUpdateStatus(problem.id, "open")}
                    disabled={savingId === problem.id}
                  >
                    {savingId === problem.id ? "Saving…" : "Reopen"}
                  </Button>
                )}
                <Button type="submit"
                  className={styles.deleteButton}
                  onClick={() => handleDeleteClick(problem.id)}
                  disabled={savingId === problem.id}
                  title={pendingDeleteId === problem.id ? "Click again to confirm" : "Click to delete"}
                >
                  {savingId === problem.id ? "Deleting…" : pendingDeleteId === problem.id ? "Confirm Delete" : "Delete"}
                </Button>
                <Button type="submit"
                  className={styles.secondaryButton}
                  onClick={() =>
                    setExpandedProblem(expandedProblem === problem.id ? null : problem.id)
                  }
                >
                  {expandedProblem === problem.id ? "Hide" : "Show"} Solutions (
                  {solutions[problem.id]?.length ?? 0})
                </Button>
              </Box>

              {expandedProblem === problem.id && solutions[problem.id] && (
                <Box
                  style={{
                    marginTop: "var(--space-2)",
                    paddingTop: "var(--space-2)",
                    borderTop: "1px solid var(--border-soft)",
                  }}
                >
                  {solutions[problem.id].length === 0 ? (
                    <Typography component="p" variant="inherit" className={styles.status}>No solutions proposed yet.</Typography>
                  ) : (
                    <List component="ul" disablePadding sx={{ listStyle: "revert" }} style={{ listStyle: "none", padding: 0, margin: 0 }}>
                      {solutions[problem.id].map((sol) => (
                        <ListItem disablePadding sx={{ display: "list-item" }}
                          key={sol.id}
                          style={{
                            marginBottom: "var(--space-3)",
                            paddingBottom: "var(--space-2)",
                            borderBottom: "1px solid var(--border-soft)",
                          }}
                        >
                          <Typography component="p" variant="inherit" style={{ margin: "0 0 var(--space-1) 0", fontWeight: 700 }}>{sol.title}</Typography>
                          <Typography component="p" variant="inherit" style={{ margin: "0 0 var(--space-1) 0", fontSize: "var(--font-size-md)" }}>
                            {sol.approach}
                          </Typography>
                          <Typography component="p" variant="inherit" style={{ margin: 0, fontSize: "var(--font-size-sm)", color: "var(--text-secondary)" }}>
                            Proposed {formatRelative(sol.createdAt)}
                          </Typography>
                        </ListItem>
                      ))}
                    </List>
                  )}
                </Box>
              )}
            </ListItem>
          ))}
        </List>
      )}
    </Box>
  );
}
