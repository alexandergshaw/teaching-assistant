import { useEffect, useRef, useState } from "react";
import { Box, Button, Link, TextField, Typography } from "@mui/material";
import type { Course } from "@/lib/supabase/courses.types";
import { parseRosterImportText } from "@/lib/roster-import";

type Match = { title: string; path: string; repo: string; url: string };
type Page = { scope: string; page: number };
function scopes(courses: Course[]) {
  const orgs = new Set<string>();
  const repos = new Set<string>();
  for (const course of courses) {
    const org = course.githubOrg?.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\/$/, "");
    if (org && /^[\w.-]+$/.test(org)) orgs.add(org);
    for (const item of [...course.repos, ...course.studentRepos]) {
      const slug = item.repo.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/, "").replace(/\/$/, "");
      if (/^[\w.-]+\/[\w.-]+$/.test(slug)) repos.add(slug);
    }
  }
  const owners = new Set([...orgs].map(org => org.toLowerCase()));
  return [...Array.from(orgs, org => "org:" + org), ...Array.from(repos).filter(repo => !owners.has(repo.split("/")[0].toLowerCase())).map(repo => "repo:" + repo)];
}

export function RepoSchoolSearch({ courses, accountId, selectCourse }: { courses: Course[]; accountId: string; selectCourse: (id: string, name: string) => void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Match[]>([]);
  const [remaining, setRemaining] = useState<Page[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const term = query.trim().toLowerCase();
  const students = term.length < 2 ? [] : courses.flatMap(course => {
    const names = new Set([...course.studentRepos, ...parseRosterImportText(course.roster ?? "").rows]
      .filter(row => [row.student, row.username].some(value => value?.toLowerCase().includes(term))).map(row => row.student));
    return Array.from(names, name => ({ course, name }));
  });

  async function search(pages: Page[], append: boolean) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    if (!append) setHits([]);
    setRemaining([]);
    const next: Page[] = [];
    let partial = false;
    for (const { scope, page } of pages) {
      setStatus("Searching " + scope.slice(scope.indexOf(":") + 1));
      try {
        const result = await fetch("/api/repo-grades/readme-search?" + new URLSearchParams({ q: query.trim(), scope, page: String(page) }),
          { signal: controller.signal, headers: { "X-Repo-Grades-Account": accountId } });
        if (!result.ok) throw new Error();
        const data = await result.json();
        if (controller.signal.aborted) return;
        setHits(previous => Array.from(new Map([...previous, ...data.hits as Match[]].map(hit => [hit.url, hit])).values()));
        if (data.more) next.push({ scope, page: page + 1 });
        partial ||= data.partial;
      } catch {
        if (controller.signal.aborted) return;
        partial = true;
        next.push({ scope, page });
      }
    }
    setBusy(false);
    setRemaining(next);
    setStatus(!pages.length ? "No GitHub organizations or repositories configured." : partial ? "Some GitHub results were unavailable." : next.length ? "More README matches are available." : "Assignment title search complete.");
  }

  return <Box component="section" aria-label="Cross-school search" sx={{ display: "grid", gap: 1 }}>
    <Box component="form" sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", sm: "minmax(12rem, 32rem) max-content" } }}
      onSubmit={event => { event.preventDefault(); if (!busy && term.length >= 2) void search(scopes(courses).map(scope => ({ scope, page: 1 })), false); }}>
      <TextField size="small" label="Search all schools" placeholder="Student name, username or assignment title" value={query}
        onChange={event => { request.current?.abort(); setQuery(event.target.value); setHits([]); setRemaining([]); setStatus(""); setBusy(false); }} />
      <Button variant="outlined" type="submit" disabled={busy || !courses.length || term.length < 2}>Search assignment titles</Button>
    </Box>
    {term.length >= 2 && <Typography variant="body2">{students.length} student matches</Typography>}
    {students.map(({ course, name }) => <Button key={course.id + ":" + name} sx={{ justifySelf: "start" }} onClick={() => selectCourse(course.id, name)}>
      {name} · {course.institution} · {course.name} {course.term}
    </Button>)}
    {hits.map(hit => <Link key={hit.url} href={hit.url} target="_blank" rel="noopener noreferrer">{hit.title} · {hit.repo}/{hit.path}</Link>)}
    {status && <Typography variant="body2" role="status">{status} {hits.length} assignment titles found.</Typography>}
    {!!remaining.length && <Button sx={{ justifySelf: "start" }} onClick={() => void search(remaining, true)}>Continue search</Button>}
  </Box>;
}
