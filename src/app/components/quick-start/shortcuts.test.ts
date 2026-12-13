import { describe, expect, it } from "vitest";
import { parseUrlState, type UrlNavState } from "../../url-state";
import type { School } from "./destinations";
import { filterSchools, frequentLinks, taskLinks } from "./shortcuts";

const nav: UrlNavState = {
  ...parseUrlState("?tab=courses&coursesSection=tasks&tasksView=recurring"),
  buildView: "auto", gradingView: "drafts", contentView: "quizzes",
  announcementsView: "recording", presentationsView: "pipeline",
  filesView: "submissions", librarySection: "knowledge", kbInstitution: "STALE", kbPageId: "123",
};

describe("Quick Start actions", () => {
  it("targets the right view from nondefault stored tabs, without old selections", () => {
    const hrefs = Object.fromEntries(taskLinks(nav, "").flatMap(group =>
      group.links.map(link => [link.label, link.href])));
    const inbox = new URL(hrefs["Check LMS inbox"], "https://instructor.example.test");
    expect(inbox.searchParams.get("contentView")).toBe("inbox");
    expect(hrefs).toMatchObject({
      "Check LMS inbox": "/?tab=manual&manualView=content&contentView=inbox",
      "Review message drafts": "/?tab=files&librarySection=drafts",
      "Draft discussion replies": "/?tab=manual&manualView=discussions",
      "Check off attendance": "/?tab=courses&coursesSection=tasks&tasksView=recurring",
      "Repo Grades": "/?tab=manual&manualView=grading&gradingView=repos",
      "Grade LMS submissions": "/?tab=manual&manualView=grading",
      "Review drafted grades": "/?tab=manual&manualView=grading&gradingView=drafts",
      "Open submission files": "/?tab=files&filesView=submissions",
      "Post announcements": "/?tab=manual&manualView=announcements",
      "Create a video walkthrough": "/?tab=manual&manualView=announcements&announcementsView=walkthrough",
      "Follow up with students": "/?tab=success-tracking",
      "Open Google Drive": "https://drive.google.com/",
      "Plan a lecture": "/?tab=manual",
      "Build presentation slides": "/?tab=manual&manualView=presentations",
      "Prepare next module": "/?tab=manual&manualView=content",
      "Review assignments": "/?tab=manual&manualView=content&contentView=assignments",
      "Course files": "/?tab=manual&manualView=content&contentView=files",
      "Term setup": "/?tab=courses&coursesSection=tasks",
      "One-off tasks": "/?tab=courses&coursesSection=oneoff",
    });
  });

  it("matches instructor language and group names, and skips empty groups", () => {
    const search = (q: string) => taskLinks(nav, q).flatMap(group => group.links.map(link => link.label));
    expect(search(" GRADING  repo ")).toEqual(["Repo Grades"]);
    expect(search("standup")).toEqual(["Check off attendance"]);
    expect(search("at-risk")).toEqual(["Follow up with students"]);
    expect(search("backup")).toContain("Open Google Drive");
    expect(search("feedback")).toContain("Review drafted grades");
    expect(search("weekly thu")).toEqual(["Post announcements"]);
    expect(search("weekly")).toContain("Prepare next module");
    expect(search("daily")).toContain("Grade LMS submissions");
    expect(taskLinks(nav, "no such item")).toEqual([]);
  });
});

const north: School = {
  id: "RIZE", name: "Rize Education",
  links: [{ label: "Canvas dashboard", href: "https://north.example.test/" }],
  courses: [
    { id: "one", name: "BIO 101", term: "Fall", active: false, routines: ["Weekly posts"],
      links: [{ label: "Gradebook", href: "https://north.example.test/courses/42/grades" }] },
    { id: "two", name: "BIO 102", term: "Winter", active: true, routines: [], links: [] },
  ],
};
const south: School = {
  id: "SOUTH", name: "South College",
  links: [{ label: "Faculty portal", href: "https://south.example.test/" }],
  courses: [{ ...north.courses[0], id: "three", term: "Spring",
    links: [{ label: "Gradebook", href: "https://south.example.test/courses/42/grades" }] }],
};
const empty: School = { id: "MU", name: "Midland", links: [], courses: [] };
const schools = [north, south, empty];

describe("Quick Start school and course lookup", () => {
  it("includes unlinked schools and all courses on a blank query", () => {
    expect(filterSchools(schools, "  ")).toEqual(schools);
    expect(filterSchools(schools, "midland")).toEqual([empty]);
    expect(filterSchools([...schools, { ...south, name: "Community College" }], "MU")).toEqual([empty]);
    expect(filterSchools(schools, "!?")).toEqual([]);
  });

  it("keeps matching sections with their own school, term and original destinations", () => {
    expect(filterSchools(schools, "BIO-101")).toEqual([{ ...north, courses: [north.courses[0]] }, south]);
    expect(filterSchools(schools, "bio101")).toEqual([{ ...north, courses: [north.courses[0]] }, south]);
    expect(filterSchools(schools, "in session")).toEqual([{ ...north, courses: [north.courses[1]] }]);
    expect(filterSchools(schools, "rize gradebook")).toEqual([{ ...north, courses: [north.courses[0]] }]);
    expect(filterSchools(schools, "spring 101")).toEqual([south]);
    expect(filterSchools(schools, "education weekly posts")).toEqual([{ ...north, courses: [north.courses[0]] }]);
    expect(filterSchools(schools, "south winter")).toEqual([]);
    expect(filterSchools(schools, "rize")).toEqual([north]);
    expect(filterSchools(schools, "faculty portal").map(s => s.id)).toEqual(["SOUTH"]);
    expect(north.courses).toHaveLength(2);
  });

  it("promotes only the right queue or dashboard on a verified campus, never an acronym alone", () => {
    const fac = { id: "STRAYER", name: "Strayer University", courses: [],
      links: [{ label: "Needs grading", href: "https://fac.strayer.edu/grading/needs-grading" }] };
    const unrelated = { ...north, id: "MU", name: "Metro University" };
    const rize = { ...north, links: [{ label: "Canvas dashboard", href: "https://canvas.rize.education/" }] };
    const wncc = { id: "WNCC", name: "Western Nebraska Community College", courses: [], links: [
      { label: "Blackboard", href: "https://wncc.blackboard.com/ultra/" },
      { label: "Gradebook", href: "https://wncc.blackboard.com/ultra/grades" },
    ] };
    expect(frequentLinks([wncc, unrelated, rize, fac])).toEqual([
      { id: "STRAYER", ...fac.links[0] }, { id: "RIZE", ...rize.links[0] }, { id: "WNCC", ...wncc.links[1] },
    ]);
    expect(frequentLinks([empty, north])).toEqual([]);
    expect(filterSchools([fac], "Strayer FAC")).toEqual([fac]);
    expect(filterSchools([unrelated], "Midland")).toEqual([]);
  });
});
