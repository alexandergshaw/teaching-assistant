import type { Database } from "@/lib/supabase/types";
import { normalizeInstitutionAcronym, type InstitutionDirectoryState } from "@/lib/institution-directory";
import { coursesInSession } from "@/lib/courses-in-session";
import { isCanvasLms } from "@/lib/course-lms-options";
import { checklistDeadlineKind, coerceWeeklyChecklist, describeWeeklyChecklistDeadline } from "@/lib/weekly-checklist";
import { addLink, mailLink, schoolLinks, secureUrl } from "./schools";

export type Shortcut = { label: string; href: string };
export type QuickCourse = {
  id: string; name: string; term: string; active: boolean; links: Shortcut[]; routines: string[];
};
export type School = { id: string; name: string; links: Shortcut[]; courses: QuickCourse[] };
export type CourseRow = Pick<Database["public"]["Tables"]["course_hub"]["Row"],
  "id" | "name" | "institution" | "term" | "course_code" | "start_date" | "end_date" | "breaks" |
  "canvas_url" | "lms" | "github_org" | "email_client" | "integrations" | "weekly_checklist">;

function courseLinks(row: CourseRow, canvas: string | undefined): Shortcut[] {
  const links: Shortcut[] = [];
  const saved = row.canvas_url?.trim() ?? "";
  const relative = /^\/courses\/[1-9]\d*\/?$/.test(saved);
  // The picker stores relative paths. Only the explicitly matched school
  // can resolve one. An absolute saved link always keeps its own origin.
  const url = secureUrl(relative && canvas && isCanvasLms(row.lms ?? "") ? canvas + saved : saved);
  if (url) {
    const path = url.pathname;
    const canvasPath = path.match(/^\/courses\/[1-9]\d*(?=\/|$)/)?.[0];
    const ultra = path.match(/^\/ultra\/courses\/_\d+_\d+(?=\/|$)/)?.[0];
    const section = path.match(/^\/c\/G[A-F0-9]{8}(?=\/|$)/)?.[0];
    if (section && url.origin === "https://campuswire.com") {
      const root = url.origin + section;
      addLink(links, "Class feed", root + "/feed");
      addLink(links, "Assignments", root + "/assignments");
      addLink(links, "Grades", root + "/grades");
      addLink(links, "Coursework", root + "/modules");
      addLink(links, "Engagement", root + "/engagement");
    } else if (ultra && url.hostname.endsWith(".blackboard.com")) {
      const root = url.origin + ultra;
      addLink(links, "Course home", root + "/outline");
      addLink(links, "Gradebook", root + "/grades");
      addLink(links, "Messages", root + "/messages");
      addLink(links, "Announcements", root + "/announcements");
      addLink(links, "Discussions", root + "/engagement");
      addLink(links, "Calendar", root + "/calendar");
    } else if (canvasPath && isCanvasLms(row.lms ?? "") &&
      !url.hostname.endsWith(".blackboard.com") && url.hostname !== "campuswire.com") {
      const root = url.origin + canvasPath;
      addLink(links, "Course home", root);
      addLink(links, "Gradebook", root + "/gradebook");
      addLink(links, "Assignments", root + "/assignments");
      addLink(links, "Discussions", root + "/discussion_topics");
      addLink(links, "Announcements", root + "/announcements");
      addLink(links, "Modules", root + "/modules");
    }
    const campuswire = url.origin === "https://campuswire.com";
    if (campuswire && /^\/c\/calendar\/?$/.test(path)) {
      addLink(links, "Calendar", url.href);
    } else {
      addLink(links, links.length || campuswire ? "Saved course link" : "Course home", url.href);
    }
  }
  const org = row.github_org?.trim();
  if (org && /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i.test(org)) addLink(links, "GitHub", "https://github.com/" + org);
  if (Array.isArray(row.integrations)) {
    for (const item of row.integrations) {
      if (typeof item?.name === "string") addLink(links, item.name.trim() || "Integration", item.url);
    }
  }
  links.push({ label: "Course details", href: "/?tab=courses&focusCourse=" + encodeURIComponent(row.id) });
  return links;
}

function routines(row: CourseRow) {
  const labels = coerceWeeklyChecklist(row.weekly_checklist).flatMap(({ label, deadline }) => {
    const kind = checklistDeadlineKind(deadline);
    if (kind === "monthly" || kind === "one-off") return [];
    // Checklist labels may also contain pasted instructions, URLs or identities.
    if (label.length > 120 || /@|https?:|\b(?:password|token|secret|api key)\b/i.test(label)) return [];
    const schedule = describeWeeklyChecklistDeadline(deadline);
    return [schedule ? schedule + " · " + label : label];
  });
  return [...new Set(labels)];
}

export function buildSchools(directory: InstitutionDirectoryState, courses: CourseRow[], today: Date): School[] {
  const schools = new Map<string, School>();
  const canvasOrigins = new Map<string, string>();
  const names = new Map<string, string | null>();
  for (const entry of directory.records) {
    const id = normalizeInstitutionAcronym(entry.profile.acronym);
    if (!id || schools.has(id)) continue;
    const { name, links, canvas } = schoolLinks(id, entry, directory.columns);
    schools.set(id, { id, name, links, courses: [] });
    if (canvas) canvasOrigins.set(id, canvas);
    const key = normalizeInstitutionAcronym(name);
    names.set(key, names.has(key) ? null : id);
  }

  const seen = new Set<string>();
  for (const row of courses) {
    if (!row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    const entered = row.institution?.trim() ?? "";
    const key = normalizeInstitutionAcronym(entered);
    // A blank key cannot match a directory acronym or a nonblank school.
    const id = !key || schools.has(key) ? key : (names.get(key) ?? key);
    let school = schools.get(id);
    if (!school) {
      school = { id, name: entered || "No school assigned", links: [], courses: [] };
      schools.set(id, school);
    }
    if (entered && !school.links.some(link => ["Gmail", "Outlook", "Email"].includes(link.label))) {
      mailLink(school.links, row.email_client);
    }
    const code = row.course_code?.trim();
    const name = row.name.trim();
    const session = { id: row.id, name, startDate: row.start_date, endDate: row.end_date, breaks: row.breaks };
    school.courses.push({
      id: row.id, name: code && !name.toLowerCase().includes(code.toLowerCase()) ? [code, name].filter(Boolean).join(" · ") : name,
      term: row.term?.trim() ?? "", active: coursesInSession([session], today).length > 0,
      links: courseLinks(row, canvasOrigins.get(id)), routines: routines(row),
    });
  }
  for (const school of schools.values()) {
    school.courses.sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name) || b.term.localeCompare(a.term));
  }
  return [...schools.values()].sort((a, b) => a.id.localeCompare(b.id));
}
