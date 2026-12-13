import { describe, expect, it } from "vitest";
import type { InstitutionDirectoryRecord } from "@/lib/institution-directory";
import { buildSchools, type CourseRow, type Shortcut } from "./destinations";

const today = new Date(2026, 8, 17);
function record(acronym: string, lmsUrl: string, fullName = ""): InstitutionDirectoryRecord {
  return {
    profile: {
      acronym, fullName, emailClient: "", emailClientOtherName: "", lmsOtherName: "",
      facultyPortalUrl: "", websiteUrl: "", department: "",
    },
    commonValues: { lmsUrl, lmsType: "canvas", email: "", outlookUrl: "" }, values: {},
  };
}
function row(id: string, institution: string | null, canvas_url: string, extra: Partial<CourseRow> = {}): CourseRow {
  return {
    id, institution, canvas_url, name: "Biology", course_code: "BIO 101", term: "Fall",
    start_date: null, end_date: null, breaks: null, weekly_checklist: null,
    github_org: null, integrations: [], lms: "canvas", email_client: null, ...extra,
  };
}
const hrefs = (links: Shortcut[]) => Object.fromEntries(links.map(link => [link.label, link.href]));

describe("Quick Start school destinations", () => {
  it("keeps Campuswire sections distinct and never derives class links from the global calendar", () => {
    const [campus] = buildSchools({ records: [record("CAMPUS", "https://campuswire.com/c")], columns: [] }, [
      row("a", "CAMPUS", "https://campuswire.com/c/G1234ABC1/feed"),
      row("b", "CAMPUS", "https://campuswire.com/c/G1234ABC2/engagement"),
      row("c", "CAMPUS", "https://campuswire.com/c/calendar"),
      row("d", "CAMPUS", "https://example.test/c/G1234ABC1/feed"),
    ], today);
    expect(hrefs(campus.links).Calendar).toBe("https://campuswire.com/c/calendar");
    const links = Object.fromEntries(campus.courses.map(course => [course.id, hrefs(course.links)]));
    expect(links.a.Assignments).toBe("https://campuswire.com/c/G1234ABC1/assignments");
    expect(links.b.Grades).toBe("https://campuswire.com/c/G1234ABC2/grades");
    expect(links.b.Coursework).toBe("https://campuswire.com/c/G1234ABC2/modules");
    expect(links.c.Grades).toBeUndefined();
    expect(links.c.Calendar).toBe("https://campuswire.com/c/calendar");
    expect(links.c["Course home"]).toBeUndefined();
    expect(links.d.Grades).toBeUndefined();
  });

  it("keeps course numbers on their own host, links free-text names, and leaves unrelated schools alone", () => {
    const north = record("NORTH", "https://north.example.test/", "North College");
    north.profile.facultyPortalUrl = "https://faculty.north.example.test/dashboard";
    const schools = buildSchools({
      records: [north, record("SOUTH", "https://south.example.test/"), record("EMPTY", "")], columns: [],
    }, [
      row("a", " North College ", "/courses/42"), row("b", "south", "https://south.example.test/courses/42"),
      row("c", null, "/courses/42"), row("d", "MU", "/courses/42"),
    ], today);
    const byId = Object.fromEntries(schools.map(s => [s.id, s]));
    expect(Object.keys(byId).sort()).toEqual(["", "EMPTY", "MU", "NORTH", "SOUTH"]);
    expect(byId.EMPTY.links).toEqual([]);
    expect(hrefs(byId.NORTH.links)).toMatchObject({
      "Faculty portal": "https://faculty.north.example.test/dashboard",
      "Canvas inbox": "https://north.example.test/conversations",
    });
    expect(hrefs(byId.NORTH.courses[0].links)).toMatchObject({
      "Course home": "https://north.example.test/courses/42", Gradebook: "https://north.example.test/courses/42/gradebook",
      Assignments: "https://north.example.test/courses/42/assignments", Modules: "https://north.example.test/courses/42/modules",
      Announcements: "https://north.example.test/courses/42/announcements",
      Discussions: "https://north.example.test/courses/42/discussion_topics",
      "Course details": "/?tab=courses&focusCourse=a",
    });
    expect(hrefs(byId.SOUTH.courses[0].links).Gradebook).toBe("https://south.example.test/courses/42/gradebook");
    expect(JSON.stringify(byId.SOUTH)).not.toContain("north.example.test");
    for (const id of ["", "MU"]) {
      expect(byId[id].links).toEqual([]);
      expect(byId[id].courses[0].links.map((link: Shortcut) => link.label)).toEqual(["Course details"]);
    }
  });

  it("never files blank institutions under a school named UNASSIGNED", () => {
    const directory = { records: [record("UNASSIGNED", "https://learn.example.test/", "Example College")], columns: [] };
    const groups = buildSchools(directory, [
      row("missing", null, "/courses/42"), row("blank", "   ", "/courses/42"), row("known", "UNASSIGNED", "/courses/42"),
    ], today);
    expect(groups).toHaveLength(2);
    const missing = groups.find(s => s.name === "No school assigned")!;
    expect(missing.courses.map(c => c.id).sort()).toEqual(["blank", "missing"]);
    expect(JSON.stringify(missing)).not.toContain("learn.example.test");
    const known = groups.find(s => s.id === "UNASSIGNED")!;
    expect(known.courses.map(c => c.id)).toEqual(["known"]);
    expect(hrefs(known.courses[0].links).Gradebook).toBe("https://learn.example.test/courses/42/gradebook");
  });

  it("prefers a saved custom Canvas host over a known school's public LMS and retains absolute course links", () => {
    const entry = record("MU", "https://learn.example.test/", "Midland University");
    const [school] = buildSchools({ records: [entry], columns: [] }, [
      row("relative", "MU", "/courses/42"), row("absolute", "MU", "https://other.example.test/courses/42"),
    ], today);
    expect(hrefs(school.links)["Canvas dashboard"]).toBe("https://learn.example.test/");
    expect(hrefs(school.courses[0].links).Gradebook).toBe("https://learn.example.test/courses/42/gradebook");
    expect(hrefs(school.courses[1].links).Gradebook).toBe("https://other.example.test/courses/42/gradebook");
    expect(JSON.stringify(school)).not.toContain("instructure.com");
  });

  it.each(["https://learn.example.test/", "https://my.midlandu.edu/", "", "https://canvas.example.test/"])(
    "does not infer a Canvas origin for an explicitly different provider at %s", lmsUrl => {
      const entry = record("MU", lmsUrl, "Midland University");
      entry.commonValues.lmsType = "moodle";
      const [school] = buildSchools({ records: [entry], columns: [] }, [row("relative", "MU", "/courses/42")], today);
      if (lmsUrl) expect(school.links.map(link => link.href)).toContain(lmsUrl);
      expect(JSON.stringify(school)).not.toMatch(/instructure\.com|Canvas dashboard|Gradebook/);
    });

  it("keeps verified LMS roots distinct from saved university portals and respects different schools sharing an acronym", () => {
    const schools = buildSchools({ columns: [], records: [
      record("MU", "https://my.midlandu.edu/"), record("BARTON", "https://bartonccc.edu/mybarton"),
      record("MPCC", "https://myapplications.microsoft.com/mpcc.edu"),
      record("MCC", "https://other.example.test", "Mountain City College"),
      record("STRAYER", "https://canvas.strayer.edu/"),
    ] }, ["MU", "BARTON", "MPCC", "MCC"].map(code => row(code, code, "/courses/42")), today);
    const info = Object.fromEntries(schools.map(s => [s.id, s]));
    expect(info.MU.name).toContain("Midland");
    expect(hrefs(info.MU.links)).toMatchObject({
      "Canvas dashboard": "https://midlandu.instructure.com/", "School portal": "https://my.midlandu.edu/",
    });
    expect(hrefs(info.MU.courses[0].links).Gradebook).toBe("https://midlandu.instructure.com/courses/42/gradebook");
    expect(hrefs(info.BARTON.courses[0].links).Gradebook).toBe("https://bartonline.instructure.com/courses/42/gradebook");
    expect(hrefs(info.MPCC.courses[0].links).Gradebook).toBe("https://mpcc.instructure.com/courses/42/gradebook");
    expect(JSON.stringify(info.MCC)).not.toContain("mccneb");
    expect(info.STRAYER.links[0]).toEqual({ label: "Needs grading", href: "https://fac.strayer.edu/grading/needs-grading" });
  });

  it("uses institution email and HTTPS columns only, with safe integration, GitHub and course shortcuts", () => {
    const origin = "https://library.example.test/";
    const entry = record("S", "");
    entry.profile.emailClient = "gmail";
    entry.commonValues.email = "hidden@example.test";
    entry.values = { lib: origin, notes: "https://private.example.test/" };
    const [school] = buildSchools({ records: [entry], columns: [
      { id: "lib", label: "Library", type: "https", position: 1 },
      { id: "notes", label: "Staff notes", type: "text", position: 2 },
    ] }, [row("abc&tab=files", "S", "", {
      github_org: "bio-lab", integrations: [
        { name: "Publisher", url: "https://publisher.example.test/course" },
        { name: "Duplicate", url: "https://publisher.example.test/course/" },
      ],
    })], today);
    expect(hrefs(school.links)).toEqual({ Gmail: "https://mail.google.com/", Library: origin });
    expect(hrefs(school.courses[0].links)).toEqual({
      GitHub: "https://github.com/bio-lab", Publisher: "https://publisher.example.test/course",
      "Course details": "/?tab=courses&focusCourse=abc%26tab%3Dfiles",
    });
    expect(JSON.stringify(school)).not.toContain("hidden");
  });

  it.each(["", "https:example.test", "javascript:void(0)", "http://example.test/", "//example.test/",
    "https://user@example.test/", "https://example.test/?secret=sentinel", "https://example.test/#private",
    "https://example.test/mail/name%40example.test", "https://example.test/access_token/secret",
  ])("rejects an unsafe or malformed link from every field (%s)", input => {
    const entry = record("S", input);
    entry.profile.websiteUrl = entry.profile.facultyPortalUrl = entry.commonValues.outlookUrl = input;
    entry.values = { item: input };
    const [school] = buildSchools({ records: [entry], columns: [{ id: "item", type: "https", label: "Site", position: 0 }] },
      [row("a", "S", input, { integrations: [{ name: "Publisher", url: input }], github_org: "../x" })], today);
    expect(school.links).toEqual([]);
    expect(school.courses[0].links).toEqual([{ label: "Course details", href: "/?tab=courses&focusCourse=a" }]);
  });

  it("honors non-Canvas platforms and an absolute saved course even if its school uses a separate origin", () => {
    const wncc = record("WNCC", "https://wncc.blackboard.com/ultra/");
    wncc.commonValues.lmsType = "blackboard";
    wncc.profile.facultyPortalUrl = "https://classlink.wncc.edu/";
    const snhu = record("SNHU", "https://learn.snhu.edu/d2l/home");
    snhu.commonValues.lmsType = "brightspace";
    const schools = buildSchools({ records: [wncc, snhu, record("CAMPUS", "https://campuswire.com/c"),
      record("ADRIAN", "", "Adrian College")], columns: [] }, [
      row("one", "WNCC", "https://wncc.blackboard.com/ultra/courses/_42_1/outline", { lms: "blackboard" }),
      row("two", "SNHU", "https://learn.snhu.edu/d2l/home/42", { lms: "brightspace" }),
      row("three", "CAMPUS", "https://campuswire.com/c/abc"),
      row("four", "Adrian College", "https://canvas.rize.education/courses/42"),
    ], today);
    const info = Object.fromEntries(schools.map(s => [s.id, s]));
    expect(hrefs(info.WNCC.links)).toMatchObject({
      Blackboard: "https://wncc.blackboard.com/ultra/", Messages: "https://wncc.blackboard.com/ultra/messages",
      "Faculty portal": "https://classlink.wncc.edu/", "Final grades": "https://ss.app.wncc.edu/Student/Student/Faculty",
      Gradebook: "https://wncc.blackboard.com/ultra/grades", Courses: "https://wncc.blackboard.com/ultra/course",
    });
    expect(hrefs(info.WNCC.courses[0].links)).toMatchObject({
      "Course home": "https://wncc.blackboard.com/ultra/courses/_42_1/outline",
      Gradebook: "https://wncc.blackboard.com/ultra/courses/_42_1/grades",
      Messages: "https://wncc.blackboard.com/ultra/courses/_42_1/messages",
      Announcements: "https://wncc.blackboard.com/ultra/courses/_42_1/announcements",
      Discussions: "https://wncc.blackboard.com/ultra/courses/_42_1/engagement",
      Calendar: "https://wncc.blackboard.com/ultra/courses/_42_1/calendar",
    });
    expect(hrefs(info.SNHU.links).Brightspace).toBe("https://learn.snhu.edu/d2l/home");
    expect(hrefs(info.CAMPUS.links).Campuswire).toBe("https://campuswire.com/c");
    expect(hrefs(info.ADRIAN.courses[0].links).Gradebook).toBe("https://canvas.rize.education/courses/42/gradebook");
    for (const id of ["WNCC", "SNHU", "CAMPUS"]) {
      expect(JSON.stringify(info[id])).not.toMatch(/Canvas|discussion_topics/);
    }
  });

  it("keeps a direct Blackboard course list and never builds a Canvas course on an unrelated sign-in page", () => {
    const schools = buildSchools({ columns: [], records: [
      record("WNCC", "https://wncc.blackboard.com/ultra/course"), record("U", "https://portal.example.test/"),
    ] }, [row("a", "U", "/courses/42")], today);
    const info = Object.fromEntries(schools.map(s => [s.id, s]));
    expect(hrefs(info.WNCC.links).Blackboard).toBe("https://wncc.blackboard.com/ultra/course");
    expect(info.U.courses[0].links).toEqual([{ label: "Course details", href: "/?tab=courses&focusCourse=a" }]);
  });

  it("lists in-session courses first, honors breaks and projects daily and weekly checklists without raw records", () => {
    const dates = { start_date: "2026-09-01", end_date: "2026-09-17" };
    const [school] = buildSchools({ records: [], columns: [] }, [
      row("past", "TEST", "", { ...dates, end_date: "2026-09-16" }),
      row("now", "test", "", { ...dates, weekly_checklist: [
        { id: "x", label: "Read messages", deadline: { frequency: "daily" } },
        { id: "y", label: "Publish module", deadline: { weekday: 1 } },
        { id: "z", label: "One-off", deadline: { date: "2026-09-17" } },
        { id: "w", label: "Monthly", deadline: { frequency: "monthly", dayOfMonth: 3 } },
        { id: "n", label: "Check course copy" },
        { id: "u", label: "Email hidden@example.test" },
        { id: "v", label: "Visit https://example.test/?access_token=private" },
      ] }),
      row("break", "TEST", "", { ...dates, breaks: "2026-09-17..2026-09-19" }),
    ], today);
    expect(school.courses.filter(c => c.active).map(c => c.id)).toEqual(["now"]);
    expect(school.courses[0].routines).toEqual(["Daily · Read messages", "Mondays · Publish module", "Check course copy"]);
  });
});
