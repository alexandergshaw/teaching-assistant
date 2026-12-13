import type { UrlNavState } from "../../url-state";
import { buildTabHref } from "../tabs/tab-link";
import type { School, Shortcut } from "./destinations";
import { isCampusLink } from "./schools";

export const checklist = { tab: "courses", coursesSection: "tasks", tasksView: "recurring" } as const;

type Task = {
  label: string;
  hint?: string;
  terms?: string;
  target: (Partial<UrlNavState> & { tab: UrlNavState["tab"] }) | string;
};

const tools = { tab: "manual", toolsSection: "manual" } as const;
const content = { ...tools, manualView: "content" } as const;
const grading = { ...tools, manualView: "grading" } as const;
const announce = { ...tools, manualView: "announcements" } as const;

// Specify the inner view even for defaults. Otherwise buildTabHref would
// inherit the last selection (e.g. Quizzes instead of Modules).
const groups = [
  {
    title: "Daily",
    terms: "communications",
    tasks: [
      { label: "Check LMS inbox", terms: "student questions email messages Canvas", target: { ...content, contentView: "inbox" } },
      { label: "Review message drafts", terms: "questions replies email", target: { tab: "files", librarySection: "drafts" } },
      { label: "Draft discussion replies", terms: "posts discussions forum board", target: { ...tools, manualView: "discussions" } },
      { label: "Check off attendance", terms: "standup checklist", target: checklist },
    ],
  },
  {
    title: "Grading",
    terms: "daily",
    tasks: [
      { label: "Repo Grades", terms: "GitHub repositories", target: { ...grading, gradingView: "repos" } },
      { label: "Grade LMS submissions", terms: "grading chat", target: { ...grading, gradingView: "chat" } },
      { label: "Review drafted grades", hint: "Feedback", terms: "weekly gradebook feedback post", target: { ...grading, gradingView: "drafts" } },
      { label: "Open submission files", terms: "submissions library", target: { tab: "files", librarySection: "files", filesView: "submissions" } },
    ],
  },
  {
    title: "Weekly",
    terms: "",
    tasks: [
      { label: "Post announcements", hint: "Mon / Thu", terms: "Monday Thursday reminder", target: { ...announce, announcementsView: "post" } },
      { label: "Create a video walkthrough", terms: "record announcement overview", target: { ...announce, announcementsView: "walkthrough" } },
      { label: "Follow up with students", hint: "At risk", terms: "at risk success tracking outreach messages", target: { tab: "success-tracking" } },
      { label: "Open Google Drive", hint: "Backups", terms: "back up materials", target: "https://drive.google.com/" },
    ],
  },
  {
    title: "Class prep",
    terms: "weekly planning",
    tasks: [
      { label: "Prepare next module", terms: "LMS modules publish", target: { ...content, contentView: "modules" } },
      { label: "Review assignments", terms: "LMS publish", target: { ...content, contentView: "assignments" } },
      { label: "Plan a lecture", terms: "lesson materials", target: { ...tools, manualView: "course-planning", buildView: "prebuilt" } },
      { label: "Build presentation slides", terms: "presentations PowerPoint slide deck", target: { ...tools, manualView: "presentations", presentationsView: "slide-deck" } },
    ],
  },
  {
    title: "More tools",
    terms: "",
    tasks: [
      { label: "Calendar", terms: "Google schedule", target: "https://calendar.google.com/" },
      { label: "Zoom", terms: "meetings classes", target: "https://zoom.us/meeting" },
      { label: "Course files", terms: "LMS materials", target: { ...content, contentView: "files" } },
      { label: "Term setup", terms: "checklist", target: { tab: "courses", coursesSection: "tasks", tasksView: "term" } },
      { label: "One-off tasks", target: { tab: "courses", coursesSection: "oneoff" } },
    ],
  },
] as const satisfies readonly { title: string; terms: string; tasks: readonly Task[] }[];

const fold = (value: string) => value.normalize("NFKD").toLowerCase()
  .replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function matchesQuery(query: string) {
  if (!query.trim()) return () => true;
  const words = fold(query).split(" ");
  return (...fields: string[]) => {
    const text = fold(fields.join(" "));
    // A two-letter campus code such as MU shouldn't match every Community College.
    return words.every(word => word.length > 0 && (word.length <= 2
      ? text.split(" ").some(part => part.startsWith(word))
      : text.includes(word)));
  };
}

export function taskLinks(navState: UrlNavState, query: string) {
  const matches = matchesQuery(query);
  return groups.map(({ title, terms, tasks }) => ({
    title,
    links: tasks.flatMap(({ label, hint, terms: keywords, target }: Task) => {
      if (!matches(title, terms, label, hint ?? "", keywords ?? "")) return [];
      const href = typeof target === "string" ? target : buildTabHref(navState, target);
      return [{ label, hint, href }];
    }),
  })).filter(group => group.links.length);
}

// Only promote an existing destination for a college in the instructor's
// grading routine. A missing queue must not lead to an unrelated website.
const gradingStops = [
  ["STRAYER", "Needs grading"],
  ["RIZE", "Canvas dashboard"],
  ["MU", "Canvas dashboard"],
  ["MPCC", "Canvas dashboard"],
  ["WNCC", "Gradebook"],
] as const;

export function frequentLinks(schools: School[]) {
  return gradingStops.flatMap(([id, label]) => {
    const link = schools.find(s => s.id === id)?.links.find(l => l.label === label && isCampusLink(id, l.href));
    return link ? [{ id, ...link }] : [];
  });
}

const labels = (links: Shortcut[]) => links.map(link => link.label).join(" ");

export function filterSchools(schools: School[], query: string): School[] {
  if (!query.trim()) return schools;
  const matches = matchesQuery(query);
  return schools.flatMap(school => {
    const fac = school.id === "STRAYER" && school.links.some(link =>
      link.label === "Needs grading" && isCampusLink(school.id, link.href));
    const identity = [school.name, school.id, fac ? "FAC" : ""];
    if (matches(...identity)) return [school];
    const courses = school.courses.filter(course =>
      matches(...identity, course.name, fold(course.name).replaceAll(" ", ""),
        course.term, course.active ? "in session" : "", labels(course.links), ...course.routines));
    return courses.length || matches(...identity, labels(school.links)) ? [{ ...school, courses }] : [];
  });
}
