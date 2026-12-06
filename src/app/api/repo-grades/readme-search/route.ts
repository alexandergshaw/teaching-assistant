import { requireOwner } from "@/lib/supabase/auth";
import { listCourses } from "@/lib/supabase/courses";
import { getFileText, githubToken, parseRepoRef } from "@/lib/github";

export const maxDuration = 60;
type Hit = { path: string; html_url: string; repository: { full_name: string } };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const user = await requireOwner().catch(() => null);
  if (!user || user.id !== request.headers.get("X-Repo-Grades-Account")) return reply({ error: "Sign in again to search." }, 403);
  const params = new URL(request.url).searchParams;
  const term = (params.get("q") ?? "").trim();
  const scope = params.get("scope") ?? "";
  const page = Number(params.get("page") ?? 1);
  if (term.length < 2 || term.length > 100 || /["\r\n]/.test(term) || !Number.isInteger(page) || page < 1 || page > 100) return reply({ error: "Enter 2–100 characters without quotation marks." }, 400);
  try {
    const courses = await listCourses(user.id);
    const allowed = courses.some(course => {
      const org = course.githubOrg?.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\/$/, "");
      if (org && /^[\w.-]+$/.test(org) && scope === "org:" + org) return true;
      return [...course.repos, ...course.studentRepos].some(({ repo }) => {
        const parsed = parseRepoRef(repo);
        return parsed && scope === "repo:" + parsed.owner + "/" + parsed.repo;
      });
    });
    if (!allowed) return reply({ error: "This repository scope is unavailable." }, 403);
    const query = new URLSearchParams({ q: `"${term}" in:file filename:README.md ${scope}`, per_page: "10", page: String(page) });
    const response = await fetch("https://api.github.com/search/code?" + query, {
      headers: { Authorization: "Bearer " + githubToken(), Accept: "application/vnd.github+json" }, cache: "no-store", signal: request.signal,
    });
    if (!response.ok) return reply({ error: `GitHub search returned HTTP ${response.status}. Try again later.` }, 502);
    const data: { items: Hit[]; total_count: number; incomplete_results: boolean } = await response.json();
    const checked = await Promise.allSettled(data.items.filter(hit => hit.path.includes("/")).map(async hit => {
      const [owner, repo] = hit.repository.full_name.split("/");
      const markdown = await getFileText(owner, repo, hit.path, undefined, request.signal);
      const title = markdown.replace(/^\uFEFF/, "").split(/\r?\n/).map(line => line.trim()).find(line => /^#\s+/.test(line))?.replace(/^#\s+|\s+#+$/g, "")
        ?? markdown.match(/^([^\n]+)\r?\n=+\s*$/m)?.[1]?.trim() ?? markdown.trim().split(/\r?\n/)[0];
      return title?.toLowerCase().includes(term.toLowerCase()) ? { title, path: hit.path, repo: hit.repository.full_name, url: hit.html_url } : null;
    }));
    return reply({ hits: checked.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []),
      partial: data.incomplete_results || data.total_count > 1000 || checked.some(result => result.status === "rejected"),
      more: page * 10 < Math.min(1000, data.total_count) });
  } catch { return reply({ error: "Could not read GitHub assignment titles. Try again." }, 503); }
}
