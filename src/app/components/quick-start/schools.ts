import {
  validateInstitutionDestination, type InstitutionDirectoryColumn, type InstitutionDirectoryRecord,
} from "@/lib/institution-directory";
import { isCanvasLms } from "@/lib/course-lms-options";
import type { Shortcut } from "./destinations";

// Public entry points only. These supplement an identified directory row.
// An acronym by itself is ambiguous, especially MU and MCC.
interface Campus {
  name: string;
  lms?: string;
  portal?: string;
  website?: string;
  faculty?: string;
}
const campuses = new Map<string, Campus>([
  ["MU", { name: "Midland University", lms: "https://midlandu.instructure.com/", portal: "https://my.midlandu.edu/", website: "https://www.midlandu.edu/" }],
  ["BARTON", { name: "Barton Community College", lms: "https://bartonline.instructure.com/", portal: "https://bartonccc.edu/mybarton" }],
  ["MPCC", { name: "Mid-Plains Community College", lms: "https://mpcc.instructure.com/", portal: "https://myapplications.microsoft.com/mpcc.edu", website: "https://www.mpcc.edu/" }],
  ["MCC", { name: "Metropolitan Community College", lms: "https://canvas.mccneb.edu/" }],
  ["WNCC", { name: "Western Nebraska Community College", lms: "https://wncc.blackboard.com/ultra/", faculty: "https://ss.app.wncc.edu/Student/Student/Faculty" }],
  ["IWCC", { name: "Northwestern College", lms: "https://nwciowa.blackboard.com/" }],
  ["SNHU", { name: "Southern New Hampshire University", lms: "https://learn.snhu.edu/d2l/home" }],
  ["CAMPUS", { name: "Campus", lms: "https://campuswire.com/c" }],
  ["RIZE", { name: "Rize Education", lms: "https://canvas.rize.education/" }],
  ["ADRIAN", { name: "Adrian College", portal: "https://adriancollege.onelogin.com/" }],
  ["STRAYER", { name: "Strayer University", lms: "https://canvas.strayer.edu/", faculty: "https://fac.strayer.edu/" }],
]);

// Legacy fields and integration URLs predate the directory validator. Reject
// credentials, pasted mail identities and malformed schemes before deriving paths.
export function secureUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  const text = raw.trim();
  if (!/^https:\/\/[^/]/i.test(text) || /[\\?#@\s]/.test(text)) return null;
  const result = validateInstitutionDestination(text);
  if (!result.ok) return null;
  const url = new URL(result.value);
  try {
    const path = decodeURIComponent(url.pathname);
    if (/[?#@\\]|%[0-9a-f]{2}|\b(?:(?:access|refresh)[_-]?)?token\b|\b(?:api[_-]?key|password|secret)\b/i.test(path)) return null;
  } catch { return null; }
  return url;
}

export function isCampusLink(id: string, href: string) {
  const campus = campuses.get(id);
  const url = secureUrl(href);
  return !!url && [campus?.lms, campus?.faculty].some(raw => raw && new URL(raw).origin === url.origin);
}

function key(href: string) { return href.replace(/\/$/, ""); }

export function addLink(links: Shortcut[], label: string, raw: unknown) {
  const url = secureUrl(raw);
  if (url && !links.some(link => key(link.href) === key(url.href))) links.push({ label, href: url.href });
}

export function mailLink(links: Shortcut[], client: string | null, saved?: string) {
  if (secureUrl(saved)) addLink(links, client === "gmail" ? "Gmail" : client === "outlook" ? "Outlook" : "Email", saved);
  else if (client === "outlook") addLink(links, "Outlook", "https://outlook.office.com/mail/");
  else if (client === "gmail") addLink(links, "Gmail", "https://mail.google.com/");
}

function identify(id: string, entry: InstitutionDirectoryRecord): Campus | undefined {
  const campus = campuses.get(id);
  if (!campus) return;
  const { profile, commonValues } = entry;
  const normalize = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (normalize(profile.fullName) === normalize(campus.name)) return campus;
  const saved = [profile.facultyPortalUrl, profile.websiteUrl, commonValues.lmsUrl].map(secureUrl);
  return saved.some(url => url && [campus.lms, campus.portal, campus.website, campus.faculty].some(href =>
    href && (key(href) === key(url.href) || (href === campus.lms && new URL(href).origin === url.origin))
  )) ? campus : undefined;
}

function isCanvasOrigin(url: URL) {
  return url.hostname.endsWith(".instructure.com") || url.hostname.startsWith("canvas.");
}

export function schoolLinks(id: string, entry: InstitutionDirectoryRecord, columns: readonly InstitutionDirectoryColumn[]) {
  const campus = identify(id, entry);
  const { profile, commonValues: fields } = entry;
  const saved = secureUrl(fields.lmsUrl);
  const links: Shortcut[] = [];
  if (campus && id === "STRAYER") {
    addLink(links, "Needs grading", "https://fac.strayer.edu/grading/needs-grading");
    addLink(links, "Workday", "https://www.myworkday.com/strayer/d/pex/home.htmld");
  }

  // An explicit LMS has priority even on a custom domain. Only a recognized
  // university portal is interchangeable with an absent LMS destination.
  const portal = !!saved && !!campus?.portal && key(saved.href) === key(campus.portal);
  const type = fields.lmsType.trim().toLowerCase();
  const fallback = secureUrl(campus?.lms);
  const lms = saved && !portal ? saved : fallback && (!isCanvasOrigin(fallback) || isCanvasLms(type)) ? fallback : null;
  let canvas: string | undefined;
  if (lms) {
    if (lms.hostname.endsWith(".blackboard.com") || lms.pathname.startsWith("/ultra/")) {
      addLink(links, "Blackboard", lms.href);
      addLink(links, "Messages", lms.origin + "/ultra/messages");
      addLink(links, "Gradebook", lms.origin + "/ultra/grades");
      addLink(links, "Courses", lms.origin + "/ultra/course");
    } else if (lms.hostname === "campuswire.com") {
      addLink(links, "Campuswire", lms.href);
      addLink(links, "Calendar", "https://campuswire.com/c/calendar");
    } else if (lms.pathname.startsWith("/d2l/") || (!isCanvasOrigin(lms) && fields.lmsType === "brightspace")) addLink(links, "Brightspace", lms.href);
    else if (isCanvasLms(type) && (isCanvasOrigin(lms) ||
      (type === "canvas" && lms.pathname === "/" && !/^(?:my|portal|login|sso|myapplications)\./.test(lms.hostname)))) {
      canvas = lms.origin;
      addLink(links, "Canvas dashboard", canvas);
      addLink(links, "Canvas inbox", canvas + "/conversations");
      addLink(links, "Canvas courses", canvas + "/courses");
    }
  }
  addLink(links, portal ? "School portal" : "LMS", saved?.href);
  addLink(links, "School portal", campus?.portal);
  addLink(links, "Faculty portal", secureUrl(profile.facultyPortalUrl)?.href ?? campus?.faculty);
  if (id === "WNCC") addLink(links, "Final grades", campus?.faculty);
  mailLink(links, profile.emailClient, fields.outlookUrl);
  for (const column of columns) {
    if (column.type === "https") addLink(links, column.label, entry.values[column.id]);
  }
  addLink(links, "Website", secureUrl(profile.websiteUrl)?.href ?? campus?.website);
  return { name: profile.fullName.trim() || campus?.name || id, links, canvas };
}
