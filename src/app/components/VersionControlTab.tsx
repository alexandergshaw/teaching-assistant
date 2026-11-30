"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { useCallback, useEffect, useState } from "react";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Button from "@mui/material/Button";
import {
  listMyOrgsAction,
  listOrgReposAction,
  listGithubReposAction,
} from "../actions";
import type { GithubRepo } from "@/lib/github";
import OrgManagementPanel from "./OrgManagementPanel";
import RepoDetail from "./RepoDetail";
import BulkRepoActionsPanel from "./BulkRepoActionsPanel";
import Typeahead from "./ui/Typeahead";
import { takeCourseHandoff } from "@/lib/course-handoff";
import { useVcCounts } from "./VcCounts";
import { type VcSubTab, type VcOrgView, VC_SUB_TAB_CHANGE_EVENT, VC_SUB_TABS } from "./vc-views";
import { resolveVcSubTabFromUrl, isVersionControlUrl, normalizeVcSubTab, parseUrlState } from "../url-state";
import { buildTabHref, isPlainLeftClick } from "./tabs/tab-link";
import { subtabSx } from "./tabs/subtab-style";
import styles from "../page.module.css";
import { readGithubPicker } from "./repo-detail/github-picker-read";

const VC_ORG_KEY = "ta-vc-org";

/**
 * Version Control Integration: pick a GitHub org and a template repo within it,
 * paste a list of students, and generate one repo per student from the template
 * (the GitHub Classroom distribution pattern).
 */
export default function VersionControlTab({ vcOrgView }: { vcOrgView: VcOrgView }) {
  const { total: vcAttention } = useVcCounts();
  const [orgs, setOrgs] = useState<string[]>([]);
  const [orgsState, setOrgsState] = useState<"loading" | "ready" | "error">("loading");
  const [orgsError, setOrgsError] = useState<string | null>(null);
  const [myReposError, setMyReposError] = useState<string | null>(null);
  const [listsNonce, setListsNonce] = useState(0);
  const [selectedOrg, setSelectedOrg] = useState(() => (typeof window !== "undefined" ? localStorage.getItem(VC_ORG_KEY) ?? "" : ""));
  const [repos, setRepos] = useState<GithubRepo[]>([]);
  const [reposOwner, setReposOwner] = useState("");
  const [orgReposError, setOrgReposError] = useState<string | null>(null);
  const [orgReposNonce, setOrgReposNonce] = useState(0);
  const [myRepos, setMyRepos] = useState<GithubRepo[]>([]);
  const [subTab, setViewState] = useState<VcSubTab>(() => {
    if (typeof window === "undefined") return "orgs";
    return resolveVcSubTabFromUrl(window.location.search, localStorage.getItem("ta-vc-subtab"));
  });
  const setSubTab = useCallback((view: VcSubTab) => {
    setViewState(view);
    localStorage.setItem("ta-vc-subtab", view);
    window.dispatchEvent(new CustomEvent(VC_SUB_TAB_CHANGE_EVENT, { detail: view }));
  }, []);
  useEffect(() => {
    const onPopState = () => {
      if (!isVersionControlUrl(window.location.search)) return;
      const parsed = parseUrlState(window.location.search);
      const view = normalizeVcSubTab(parsed.vcSubTab);
      setViewState(view);
      localStorage.setItem("ta-vc-subtab", view);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const viewHref = (view: VcSubTab) => buildTabHref(parseUrlState(typeof window === "undefined" ? "" : window.location.search), {
    tab: "manual", toolsSection: "manual", manualView: "version-control",
    vcSubTab: view, vcOrgView,
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(VC_ORG_KEY, selectedOrg);
  }, [selectedOrg]);

  // Arriving from a course in the Courses hub: open the Repos subtab with the
  // course's GitHub org prefilled.
  useEffect(() => {
    const h = takeCourseHandoff("version-control");
    if (!h) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setSubTab("repos");
    if (h.githubOrg) setSelectedOrg(h.githubOrg);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [setSubTab]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setOrgsState("loading");
      setOrgsError(null);
      const r = await readGithubPicker(listMyOrgsAction, "Organizations");
      if (cancelled) return;
      if ("error" in r) {
        setOrgsError(r.error);
        setOrgsState("error");
        return;
      }
      setOrgs(r.orgs);
      setOrgsState("ready");
    })();
    (async () => {
      setMyReposError(null);
      const mr = await readGithubPicker(listGithubReposAction, "Repositories");
      if (cancelled) return;
      if ("error" in mr) setMyReposError(mr.error);
      else setMyRepos(mr.repos);
    })();
    return () => {
      cancelled = true;
    };
  }, [listsNonce]);

  // Load the chosen org's repos for the template dropdown. Client-only fetch
  // effect, so the set-state-in-effect rule is suppressed here.
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    if (!selectedOrg) {
      setRepos([]);
      setOrgReposError(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setOrgReposError(null);
      const r = await readGithubPicker(() => listOrgReposAction(selectedOrg), "Organization repositories");
      if (cancelled) return;
      if ("error" in r) setOrgReposError(r.error);
      else { setRepos(r.repos); setReposOwner(selectedOrg); }
    })();
    return () => {
      cancelled = true;
    };
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [selectedOrg, orgReposNonce]);


  const orgRepos = reposOwner === selectedOrg ? repos : [];
  const externalTemplates = myRepos.filter((r) => r.isTemplate && !orgRepos.some((o) => o.fullName === r.fullName));
  const mergedRepos = [...orgRepos, ...externalTemplates];

  return (
    <Box className={styles.form}>
      {(orgsError || myReposError) && (
        <Box>
          <Typography component="p" variant="inherit" role="alert" className={styles.error}>{orgsError || myReposError}</Typography>
          <Button size="small" disabled={orgsState === "loading"} onClick={() => setListsNonce((value) => value + 1)}>Retry loading GitHub lists</Button>
        </Box>
      )}
      <Tabs value={subTab} aria-label="Version control sections" variant="scrollable" scrollButtons="auto" sx={{ ...subtabSx, mb: "var(--space-1)" }}>
        {VC_SUB_TABS.map(([key, label]) => (
          <Tab key={key} component="a" href={viewHref(key)} value={key}
            label={<Box component="span" className={styles.tabLabelWrap}>{label}{key === "repos" && vcAttention > 0 && <Box component="span" className={styles.navBadge}>{vcAttention}</Box>}</Box>}
            id={`vc-tab-${key}`} aria-controls={`vc-panel-${key}`}
            onKeyDown={(event) => { if (event.key === " ") { event.preventDefault(); event.currentTarget.click(); } }}
            onClick={(event) => {
              if (!isPlainLeftClick(event)) return;
              event.preventDefault();
              setSubTab(key);
            }} />
        ))}
      </Tabs>

      <Box role="tabpanel" id="vc-panel-orgs" aria-labelledby="vc-tab-orgs" hidden={subTab !== "orgs"}
        className={subTab === "orgs" ? styles.form : undefined}>
        {subTab === "orgs" && (
        <>
          <Box className={styles.field}>
            <FormLabel>Organization</FormLabel>
            <Typeahead
              options={orgs.map((o) => ({ value: o, label: o }))}
              value={selectedOrg}
              onChange={setSelectedOrg}
              placeholder={
                orgsState === "loading"
                  ? "Loading organizations…"
                  : "Choose an organization…"
              }
              loading={orgsState === "loading"}
              noOptionsText="No organizations"
            />
            {orgReposError && (
              <Box>
                <Typography component="p" variant="inherit" role="alert" className={styles.error}>{orgReposError}</Typography>
                <Button size="small" onClick={() => setOrgReposNonce((value) => value + 1)}>Retry loading organization repositories</Button>
              </Box>
            )}
            <Typography component="p" variant="inherit" className={styles.fieldHint}>
              Student repo assignment moved to the Workflows tab - run the &quot;Student Repo Assignment&quot; workflow.
            </Typography>
          </Box>
          {selectedOrg && <OrgManagementPanel org={selectedOrg} repos={orgRepos} onReposChanged={() => setOrgReposNonce((n) => n + 1)} />}
        </>
        )}
      </Box>

      <Box role="tabpanel" id="vc-panel-repos" aria-labelledby="vc-tab-repos" hidden={subTab !== "repos"}>
        {subTab === "repos" && <RepoDetail />}
      </Box>

      {/* Keep BulkRepoActionsPanel mounted to preserve state across tab switches */}
      <Box role="tabpanel" id="vc-panel-bulk" aria-labelledby="vc-tab-bulk" hidden={subTab !== "bulk"}>
        {/* Bulk actions must offer every repo the token can see - personal and
        collaborator repos included - not just the selected org + templates. */}
        <BulkRepoActionsPanel repos={[...new Set([...myRepos, ...mergedRepos].map((r) => r.fullName))].sort()} active={subTab === "bulk"} />
      </Box>
    </Box>
  );
}
