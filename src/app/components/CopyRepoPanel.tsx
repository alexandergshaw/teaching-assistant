"use client";

import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  listMyOrgsAction,
  getRepoTreeAction,
  copyRepoAction,
  copyPathsToRepoAction,
  listGithubBranchesAction,
} from "../actions";
import type { RepoTreeEntry, CopyRepoOptions, CopyRepoResult, CopyPathsOptions, CopyPathsResult } from "@/lib/github";
import Typeahead from "./ui/Typeahead";
import { submitOnEnter } from "./ui/submitOnEnter";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";

import styles from "../page.module.css";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

interface GithubRepoSummary {
  fullName: string;
  isTemplate?: boolean;
}

interface CopyRepoPanelProps {
  repoRef: string;
  branches: string[];
  defaultBranch: string;
  repos?: GithubRepoSummary[];
}

interface TreeNode {
  path: string;
  name: string;
  type: "blob" | "tree";
  size?: number;
  mode?: string;
  children?: TreeNode[];
}

const COPY_OWNER_KEY = "ta-vc-copy-owner";
const COPY_VISIBILITY_KEY = "ta-vc-copy-visibility";
const COPY_WORKFLOWS_KEY = "ta-vc-copy-workflows";
const COPY_TOPICS_KEY = "ta-vc-copy-topics";
const COPY_LABELS_KEY = "ta-vc-copy-labels";
const COPY_TEMPLATE_KEY = "ta-vc-copy-template";
const COPY_DEST_MODE_KEY = "ta-vc-copy-dest-mode";
const COPY_DEST_REPO_KEY = "ta-vc-copy-dest-repo";
const COPY_PREFIX_KEY = "ta-vc-copy-prefix";

function makeCopyNameKey(repoRef: string) {
  return `ta-vc-copy-name:${repoRef}`;
}

function makeCopyMsgKey(repoRef: string) {
  return `ta-vc-copy-msg:${repoRef}`;
}

function buildTreeStructure(entries: RepoTreeEntry[]): TreeNode[] {
  const map = new Map<string, TreeNode>();
  const roots: TreeNode[] = [];

  entries
    .filter((e) => e.type === "blob" || e.type === "tree")
    .forEach((entry) => {
      const node: TreeNode = {
        path: entry.path,
        name: entry.path.split("/").pop() || entry.path,
        type: entry.type,
        size: entry.size,
        mode: entry.mode,
      };
      map.set(entry.path, node);
    });

  map.forEach((node) => {
    let parent: TreeNode | undefined;
    const parts = node.path.split("/");
    if (parts.length > 1) {
      const parentPath = parts.slice(0, -1).join("/");
      parent = map.get(parentPath);
    }

    if (parent) {
      if (!parent.children) parent.children = [];
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  });

  roots.sort((a, b) => {
    if (a.type === b.type) return a.name.localeCompare(b.name);
    return a.type === "tree" ? -1 : 1;
  });

  roots.forEach((root) => {
    if (root.children)
      root.children.sort((a, b) => {
        if (a.type === b.type) return a.name.localeCompare(b.name);
        return a.type === "tree" ? -1 : 1;
      });
  });

  return roots;
}

function collectBlobPaths(node: TreeNode): string[] {
  if (node.type === "blob") return [node.path];
  if (node.children) {
    return node.children.flatMap((child) => collectBlobPaths(child));
  }
  return [];
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export default function CopyRepoPanel({
  repoRef,
  branches,
  defaultBranch,
  description,
  repos = [],
}: CopyRepoPanelProps & { description?: string }) {
  const [orgs, setOrgs] = useState<string[]>([]);
  const [orgsLoading, setOrgsLoading] = useState(false);

  const sourceName = repoRef.split("/")[1] ?? "";
  const defaultNameForRepo = sourceName ? `${sourceName}-copy` : "";

  const [destOwner, setDestOwner] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem(COPY_OWNER_KEY) ?? "" : ""
  );
  const [destName, setDestName] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem(makeCopyNameKey(repoRef)) ?? defaultNameForRepo : defaultNameForRepo
  );
  const [destDescription, setDestDescription] = useState(description ?? "");
  const [visibility, setVisibility] = useState<"private" | "public">(() => {
    if (typeof window === "undefined") return "private";
    const saved = localStorage.getItem(COPY_VISIBILITY_KEY);
    return (saved === "public" ? "public" : "private") as "private" | "public";
  });
  const [markTemplate, setMarkTemplate] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(COPY_TEMPLATE_KEY) === "1";
  });
  const [sourceBranch, setSourceBranch] = useState(defaultBranch);

  const [tree, setTree] = useState<RepoTreeEntry[]>([]);
  const [treeState, setTreeState] = useState<"loading" | "ready" | "error">("ready");
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [includeWorkflows, setIncludeWorkflows] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(COPY_WORKFLOWS_KEY) === "1";
  });
  const [copyTopics, setCopyTopics] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(COPY_TOPICS_KEY) === "1";
  });
  const [copyLabels, setCopyLabels] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(COPY_LABELS_KEY) === "1";
  });
  const [commitMessage, setCommitMessage] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem(makeCopyMsgKey(repoRef)) ?? "" : ""
  );

  const [copyBusy, setCopyBusy] = useState(false);
  const [copyResult, setCopyResult] = useState<CopyRepoResult | CopyPathsResult | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const [copyDestMode, setCopyDestMode] = useState<"new" | "existing">(() => {
    if (typeof window === "undefined") return "new";
    const saved = localStorage.getItem(COPY_DEST_MODE_KEY);
    return (saved === "existing" ? "existing" : "new") as "new" | "existing";
  });

  const [copyDestRepo, setCopyDestRepo] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem(COPY_DEST_REPO_KEY) ?? "" : ""
  );

  const [copyDestBranches, setCopyDestBranches] = useState<string[]>([]);
  const [copyDestBranchesLoading, setCopyDestBranchesLoading] = useState(false);

  const [copyDestBranch, setCopyDestBranch] = useState(() => {
    if (typeof window === "undefined") return "";
    return localStorage.getItem(`${COPY_DEST_REPO_KEY}:branch`) ?? "";
  });

  const [copyDestPrefix, setCopyDestPrefix] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem(COPY_PREFIX_KEY) ?? "" : ""
  );

  // The repoRef the user last edited the description for. When it matches the
  // current repoRef, a late-arriving description prop must not clobber the
  // user's text; switching repos re-keys the flag (the stored ref no longer
  // matches), so the new repo's description prefills again.
  const descEditedForRepoRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = localStorage.getItem(makeCopyNameKey(repoRef));
    const newDefault = defaultNameForRepo;
    const storedMsg = localStorage.getItem(makeCopyMsgKey(repoRef));
    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setDestName(stored ?? newDefault);
    setCommitMessage(storedMsg ?? "");
    if (descEditedForRepoRef.current !== repoRef) {
      setDestDescription(description ?? "");
      // Clear the flag when the reset fires so switching back to a repo the
      // user edited earlier prefills fresh instead of showing stale text.
      descEditedForRepoRef.current = null;
    }
  }, [repoRef, description, defaultNameForRepo]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(COPY_OWNER_KEY, destOwner);
    localStorage.setItem(COPY_VISIBILITY_KEY, visibility);
    localStorage.setItem(COPY_TEMPLATE_KEY, markTemplate ? "1" : "0");
    localStorage.setItem(COPY_WORKFLOWS_KEY, includeWorkflows ? "1" : "0");
    localStorage.setItem(COPY_TOPICS_KEY, copyTopics ? "1" : "0");
    localStorage.setItem(COPY_LABELS_KEY, copyLabels ? "1" : "0");
    localStorage.setItem(makeCopyNameKey(repoRef), destName);
    localStorage.setItem(makeCopyMsgKey(repoRef), commitMessage);
  }, [
    destOwner,
    visibility,
    markTemplate,
    includeWorkflows,
    copyTopics,
    copyLabels,
    destName,
    commitMessage,
    repoRef,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(COPY_DEST_MODE_KEY, copyDestMode);
    localStorage.setItem(COPY_DEST_REPO_KEY, copyDestRepo);
    localStorage.setItem(`${COPY_DEST_REPO_KEY}:branch`, copyDestBranch);
    localStorage.setItem(COPY_PREFIX_KEY, copyDestPrefix);
  }, [copyDestMode, copyDestRepo, copyDestBranch, copyDestPrefix]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setOrgsLoading(true);
      const r = await listMyOrgsAction();
      if (cancelled) return;
      setOrgsLoading(false);
      if (!("error" in r)) {
        setOrgs(r.orgs);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setTreeState("loading");
      const r = await getRepoTreeAction(repoRef, sourceBranch);
      if (cancelled) return;
      if ("error" in r) {
        setTreeState("error");
        setTree([]);
        return;
      }
      setTree(r.tree);
      setTreeState("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, [repoRef, sourceBranch]);

  useEffect(() => {
    if (!copyDestRepo || copyDestMode !== "existing") return;
    let cancelled = false;
    (async () => {
      setCopyDestBranchesLoading(true);
      const r = await listGithubBranchesAction(copyDestRepo);
      if (cancelled) return;
      setCopyDestBranchesLoading(false);
      if (!("error" in r)) {
        setCopyDestBranches(r.branches);
        if (!copyDestBranch && r.defaultBranch) {
          setCopyDestBranch(r.defaultBranch);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copyDestRepo, copyDestMode]);

  const treeNodes = useMemo(() => buildTreeStructure(tree), [tree]);

  const filteredNodes = useMemo(() => {
    if (!search.trim()) return treeNodes;
    const lowerSearch = search.toLowerCase();
    const filter = (node: TreeNode): TreeNode | null => {
      const matches = node.path.toLowerCase().includes(lowerSearch);
      const filteredChildren = node.children
        ?.map(filter)
        .filter((n): n is TreeNode => n !== null);
      if (matches || (filteredChildren && filteredChildren.length > 0)) {
        return {
          ...node,
          children: filteredChildren,
        };
      }
      return null;
    };
    return treeNodes
      .map(filter)
      .filter((n): n is TreeNode => n !== null);
  }, [treeNodes, search]);

  const allBlobs = useMemo(() => {
    const collect = (node: TreeNode): string[] => {
      if (node.type === "blob") return [node.path];
      return node.children?.flatMap(collect) ?? [];
    };
    return treeNodes.flatMap(collect);
  }, [treeNodes]);

  const getCheckboxState = (node: TreeNode): "checked" | "indeterminate" | "unchecked" => {
    if (node.type === "blob") {
      return selection.has(node.path) ? "checked" : "unchecked";
    }
    const blobs = collectBlobPaths(node);
    if (blobs.length === 0) return "unchecked";
    const selected = blobs.filter((p) => selection.has(p)).length;
    if (selected === 0) return "unchecked";
    if (selected === blobs.length) return "checked";
    return "indeterminate";
  };

  const handleCheckboxChange = (node: TreeNode, checked: boolean) => {
    setSelection((prev) => {
      const next = new Set(prev);
      const blobs = collectBlobPaths(node);
      if (checked) {
        blobs.forEach((p) => next.add(p));
      } else {
        blobs.forEach((p) => next.delete(p));
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    const collect = (node: TreeNode): string[] => {
      if (node.type === "blob") return [node.path];
      return node.children?.flatMap(collect) ?? [];
    };
    const filteredBlobs = filteredNodes.flatMap(collect);
    setSelection(new Set(filteredBlobs));
  };

  const handleSelectNone = () => {
    setSelection(new Set());
  };

  const renderTreeNode = (node: TreeNode, depth: number = 0): (React.ReactElement | React.ReactNode)[] => {
    const checkState = getCheckboxState(node);
    const indent = depth * 12 + 8;
    const isExpanded = expanded.has(node.path);

    const renderRow = (
      <Box key={node.path} className={styles.copyTreeRow} style={{ paddingLeft: `${indent}px` }}>
        <Checkbox
          size="small"
          checked={checkState === "checked"}
          indeterminate={checkState === "indeterminate"}
          onChange={(e) => handleCheckboxChange(node, e.target.checked)}
          slotProps={{ input: { "aria-label": node.path } }}
          sx={{ padding: "var(--space-1)" }}
        />
        {node.type === "tree" && (
          <Button
            variant="text"
            size="small"
            aria-expanded={isExpanded}
            aria-label={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
            title={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
            onClick={() =>
              setExpanded((prev) => {
                const next = new Set(prev);
                if (next.has(node.path)) next.delete(node.path);
                else next.add(node.path);
                return next;
              })
            }
            sx={{
              minWidth: "auto",
              padding: "0 var(--space-1)",
              fontSize: "var(--font-size-sm)",
              color: "var(--text-secondary)",
            }}
          >
            {isExpanded ? "▼" : "▶"}
          </Button>
        )}
        {node.type === "tree" ? (
          <Box component="span"
            className={styles.copyTreeName}
            style={{
              fontWeight: 600,
              color: "var(--text-secondary)",
              flex: 1,
              fontSize: "var(--font-size-sm)",
            }}
          >
            {node.name}/
          </Box>
        ) : (
          <Box component="span"
            className={styles.copyTreeName}
            style={{
              flex: 1,
              fontSize: "var(--font-size-sm)",
              fontFamily: "var(--font-mono)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={node.path}
          >
            {node.name}
          </Box>
        )}
        {node.type === "blob" && node.size !== undefined && (
          <Box component="span" className={styles.copyTreeSize} style={{
            fontSize: "var(--font-size-xs)",
            color: "var(--text-secondary)",
            flex: "none",
            marginLeft: "var(--space-2)",
            minWidth: 60,
            textAlign: "right",
          }}>
            {formatFileSize(node.size)}
          </Box>
        )}
      </Box>
    );

    const rows: (React.ReactElement | React.ReactNode)[] = [renderRow];
    if (node.type === "tree" && isExpanded && node.children) {
      for (const child of node.children) {
        rows.push(...renderTreeNode(child, depth + 1));
      }
    }
    return rows;
  };

  const handleCopy = async () => {
    if (selection.size === 0) return;

    setCopyBusy(true);
    setCopyResult(null);
    setCopyError(null);

    if (copyDestMode === "new") {
      if (!destName.trim()) {
        setCopyBusy(false);
        return;
      }

      const opts: CopyRepoOptions = {
        sourceBranch: sourceBranch || defaultBranch,
        destOrg: destOwner.trim() || undefined,
        destName: destName.trim(),
        description: destDescription.trim() || undefined,
        visibility,
        markTemplate,
        paths: [...selection],
        includeWorkflows,
        copyTopics,
        copyLabels,
        commitMessage:
          commitMessage.trim() || `Copy of ${repoRef}@${sourceBranch || defaultBranch}`,
      };

      const r = await copyRepoAction(repoRef, opts);
      setCopyBusy(false);
      if ("error" in r) {
        setCopyError(r.error);
        return;
      }
      setCopyResult(r.result);
    } else {
      if (!copyDestRepo) {
        setCopyBusy(false);
        return;
      }

      const destParts = copyDestRepo.split("/");
      if (destParts.length !== 2) {
        setCopyBusy(false);
        return;
      }

      const opts: CopyPathsOptions = {
        sourceBranch: sourceBranch || defaultBranch,
        destOwner: destParts[0],
        destRepo: destParts[1],
        destBranch: copyDestBranch || undefined,
        destPrefix: copyDestPrefix.trim() || undefined,
        paths: [...selection],
        commitMessage:
          commitMessage.trim() || `Copy ${selection.size} file(s) from ${repoRef}`,
      };

      const r = await copyPathsToRepoAction(repoRef, opts);
      setCopyBusy(false);
      if ("error" in r) {
        setCopyError(r.error);
        return;
      }
      setCopyResult(r.result);
    }
  };

  const filteredBlobCount = useMemo(() => {
    const collect = (node: TreeNode): string[] => {
      if (node.type === "blob") return [node.path];
      return node.children?.flatMap(collect) ?? [];
    };
    return filteredNodes.flatMap(collect).length;
  }, [filteredNodes]);

  return (
    <Box style={{ display: "grid", alignContent: "start", gridAutoFlow: "row", gap: "var(--space-4)", marginTop: "var(--space-3)" }}>
      <Box className={styles.ghPanel + " " + styles.ghPanelStack}>
        <FormLabel className={styles.panelTitle} style={{ display: "block" }}>
          Destination
        </FormLabel>
        <Box className={styles.scheduleModeToggle} role="group" aria-label="Repository destination" style={{ marginBottom: "var(--space-3)" }}>
          {(["new", "existing"] as const).map((mode) => (
            <Button type="button"
              key={mode}
              className={styles.scheduleModeBtn}
              aria-pressed={copyDestMode === mode}
              onClick={() => setCopyDestMode(mode)}
            >
              {mode === "new" ? "New repository" : "Existing repository"}
            </Button>
          ))}
        </Box>

        {copyDestMode === "new" && (
          <>
            <Typeahead
              options={[
                { value: "", label: "Personal account" },
                ...orgs.map((org) => ({ value: org, label: org })),
              ]}
              value={destOwner}
              onChange={setDestOwner}
              placeholder="Choose destination owner…"
              loading={orgsLoading}
            />
            <TextField
              size="small"
              fullWidth
              label="Repository name"
              value={destName}
              onChange={(e) => setDestName(e.target.value)}
              onKeyDown={submitOnEnter(handleCopy)}
            />
            <TextField
              size="small"
              fullWidth
              label="Description"
              value={destDescription}
              onChange={(e) => {
                descEditedForRepoRef.current = repoRef;
                setDestDescription(e.target.value);
              }}
            />
            <Box className={styles.scheduleModeToggle} role="group" aria-label="Repository visibility">
              {(["private", "public"] as const).map((vis) => (
                <Button type="button"
                  key={vis}
                  className={styles.scheduleModeBtn}
                  aria-pressed={visibility === vis}
                  onClick={() => setVisibility(vis)}
                >
                  {vis === "private" ? "Private" : "Public"}
                </Button>
              ))}
            </Box>
          </>
        )}

        {copyDestMode === "existing" && (
          <>
            <Typeahead
              options={(repos ?? [])
                .filter((r) => r.fullName !== repoRef)
                .map((r) => ({ value: r.fullName, label: r.fullName, hint: r.isTemplate ? "template" : undefined }))}
              value={copyDestRepo}
              onChange={setCopyDestRepo}
              placeholder="Choose destination repository…"
            />
            {copyDestRepo && (
              <>
                <Typeahead
                  options={copyDestBranches.map((b) => ({ value: b, label: b }))}
                  value={copyDestBranch}
                  onChange={setCopyDestBranch}
                  placeholder="Destination branch…"
                  loading={copyDestBranchesLoading}
                />
                <TextField
                  size="small"
                  fullWidth
                  label="Destination folder (optional)"
                  value={copyDestPrefix}
                  onChange={(e) => setCopyDestPrefix(e.target.value)}
                  placeholder="Files land under this folder in the destination (blank = repo root)."
                  helperText="Files land under this folder in the destination (blank = repo root)."
                />
              </>
            )}
          </>
        )}

        {copyDestMode === "new" && (
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={markTemplate}
                onChange={(e) => setMarkTemplate(e.target.checked)}
              />
            }
            label="Mark as template"
          />
        )}

        <Typeahead
          options={branches.map((b) => ({ value: b, label: b }))}
          value={sourceBranch}
          onChange={setSourceBranch}
          placeholder="Source branch"
        />
      </Box>

      <Box className={styles.ghPanel + " " + styles.ghPanelStack}>
        <FormLabel className={styles.panelTitle} style={{ display: "block" }}>
          Contents
        </FormLabel>
        <TextField
          size="small"
          fullWidth
          placeholder="Search files…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          disabled={treeState === "loading"}
        />

        {treeState === "ready" && filteredBlobCount > 0 && (
          <Box className={styles.copyTreeToolbar} style={{
            display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))",
            gap: "var(--space-2)",
            alignItems: "center",
            alignContent: "start",
            fontSize: "var(--font-size-md)",
          }}>
            <Button
              variant="outlined"
              size="small"
              onClick={handleSelectAll}
            >
              Select all
            </Button>
            <Button
              variant="outlined"
              size="small"
              onClick={handleSelectNone}
            >
              Select none
            </Button>
            <Box component="span" style={{ marginLeft: "auto", color: "var(--text-secondary)" }}>
              {selection.size} of {allBlobs.length} files selected
            </Box>
          </Box>
        )}

        <Box
          className={styles.copyTreeWrap}
          style={{
            maxHeight: "46vh",
            overflowY: "auto",
            border: "1px solid var(--field-border)",
            borderRadius: "var(--radius-md)",
            backgroundColor: "var(--field-background)",
            padding: "var(--space-2) 0",
          }}
        >
          {treeState === "loading" && (
            <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", justifyContent: "center", gap: "var(--space-2)", padding: "var(--space-4)" }} role="status" aria-live="polite">
              <LoadingSpinner size={24} />
              <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Loading files…</Box>
            </Box>
          )}
          {treeState === "error" && (
            <Typography component="p" variant="inherit" style={{ padding: "var(--space-4)", color: "var(--danger)", fontSize: "var(--font-size-md)" }}>
              Failed to load files.
              <Button
                variant="text"
                size="small"
                onClick={() => {
                  setTreeState("loading");
                  getRepoTreeAction(repoRef, sourceBranch).then((r) => {
                    if ("error" in r) {
                      setTreeState("error");
                    } else {
                      setTree(r.tree);
                      setTreeState("ready");
                    }
                  });
                }}
              >
                Retry
              </Button>
            </Typography>
          )}
          {treeState === "ready" && filteredBlobCount === 0 && (
            <Typography component="p" variant="inherit" style={{ padding: "var(--space-4)", color: "var(--text-secondary)", fontSize: "var(--font-size-md)" }}>
              {search.trim()
                ? "No matching files."
                : "This repository has no files on this branch."}
            </Typography>
          )}
          {treeState === "ready" &&
            filteredBlobCount > 0 &&
            filteredNodes.flatMap((node) => renderTreeNode(node))}
        </Box>

        <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-4)", alignContent: "start" }}>
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={includeWorkflows}
                onChange={(e) => setIncludeWorkflows(e.target.checked)}
              />
            }
            label={
              <Box>
                <Box>Include GitHub Actions workflows</Box>
                <Box
                  style={{
                    fontSize: "var(--font-size-xs)",
                    color: "var(--text-secondary)",
                  }}
                >
                  Token needs workflow scope
                </Box>
              </Box>
            }
          />
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={copyTopics}
                onChange={(e) => setCopyTopics(e.target.checked)}
              />
            }
            label="Copy topics"
          />
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={copyLabels}
                onChange={(e) => setCopyLabels(e.target.checked)}
              />
            }
            label="Copy issue labels"
          />
        </Box>

        <TextField
          size="small"
          fullWidth
          label="Commit message"
          value={commitMessage}
          onChange={(e) => setCommitMessage(e.target.value)}
          placeholder={`Copy of ${repoRef}@${sourceBranch || defaultBranch}`}
          onKeyDown={submitOnEnter(handleCopy)}
        />
      </Box>

      <Box className={styles.ghPanel + " " + styles.ghPanelStack}>
        <FormLabel className={styles.panelTitle} style={{ display: "block" }}>
          Review and copy
        </FormLabel>

        <Box
          className={styles.copySummary}
          style={{
            fontSize: "var(--font-size-md)",
            color: "var(--text-secondary)",
            padding: "var(--space-3) 0",
          }}
        >
          {copyDestMode === "new" ? (
            <>
              <Box>
                <strong style={{ color: "var(--text-primary)" }}>
                  {destOwner ? `${destOwner}/` : ""}
                  {destName || "(name required)"}
                </strong>{" "}
                · {visibility}
              </Box>
              <Box style={{ marginTop: "var(--space-1)" }}>
                {selection.size} file{selection.size !== 1 ? "s" : ""} · Workflows:{" "}
                {includeWorkflows ? "yes" : "no"} · Topics: {copyTopics ? "yes" : "no"} ·
                Labels: {copyLabels ? "yes" : "no"}
              </Box>
            </>
          ) : (
            <>
              <Box>
                <strong style={{ color: "var(--text-primary)" }}>
                  {copyDestRepo || "(repository required)"}
                </strong>{" "}
                · {copyDestBranch || "(branch required)"}
              </Box>
              <Box style={{ marginTop: "var(--space-1)" }}>
                {selection.size} file{selection.size !== 1 ? "s" : ""}{copyDestPrefix ? ` · Folder: ${copyDestPrefix}` : ""}
              </Box>
            </>
          )}
        </Box>

        <Button
          variant="contained"
          size="small"
          loading={copyBusy}
          loadingPosition="start"
          disabled={
            copyBusy ||
            selection.size === 0 ||
            (copyDestMode === "new" ? !destName.trim() : !copyDestRepo)
          }
          onClick={handleCopy}
        >
          {copyBusy ? "Copying…" : "Copy files"}
        </Button>

        {copyError && (
          <Typography component="p" variant="inherit" style={{ color: "var(--danger)", fontSize: "var(--font-size-md)", margin: 0 }}>
            Error: {copyError}
          </Typography>
        )}

        {copyResult && (
          <Box style={{ fontSize: "var(--font-size-md)" }}>
            {"repo" in copyResult ? (
              <Typography component="p" variant="inherit"
                style={{
                  color: "var(--success-ink)",
                  margin: "0 0 var(--space-1)",
                }}
              >
                Copied{" "}
                <Link
                  href={copyResult.repo.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: "var(--accent-ink)" }}
                >
                  {copyResult.repo.fullName}
                </Link>
                · {copyResult.copiedFiles} file{copyResult.copiedFiles !== 1 ? "s" : ""}
                copied
              </Typography>
            ) : (
              <Typography component="p" variant="inherit"
                style={{
                  color: "var(--success-ink)",
                  margin: "0 0 var(--space-1)",
                }}
              >
                {copyResult.copiedFiles} file{copyResult.copiedFiles !== 1 ? "s" : ""} copied{" "}
                {copyDestRepo && (
                  <>
                    to{" "}
                    <Link
                      href={copyResult.commitUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "var(--accent-ink)" }}
                    >
                      View commit
                    </Link>
                  </>
                )}
              </Typography>
            )}
            {copyResult.warnings.length > 0 && (
              <List component="ul" disablePadding sx={{ listStyle: "revert" }} style={{ margin: "var(--space-1) 0 0", color: "var(--text-secondary)" }}>
                {copyResult.warnings.map((w, i) => (
                  <ListItem disablePadding sx={{ display: "list-item" }} key={i}>{w}</ListItem>
                ))}
              </List>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
}
