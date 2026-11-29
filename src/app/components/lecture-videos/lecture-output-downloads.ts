import { copiedLectureAnnouncement } from "./lecture-announcement";
import type { LectureDownload } from "./lecture-downloads";
import type { LectureProject } from "./lectureProject";

export function lectureAnnouncementDownload(project: LectureProject): LectureDownload | undefined {
  if (!project.announcementBody.trim()) return;
  const title = project.announcementTitle.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/[ .]+$/g, "").slice(0, 100) || "announcement";
  const exemplarHeading = project.announcementExemplar?.text.trimStart().match(/^(#{1,6})[ \t]+\S/)?.[1];
  const savedTitle = project.announcementTitle.trim();
  const heading = exemplarHeading && savedTitle && !/^#{1,6}\s/.test(savedTitle) ? `${exemplarHeading} ` : "";
  return { id: "announcement", kind: "announcement", label: "Announcement (Markdown)", fileName: `${title}.md`,
    blob: new Blob([`${heading}${copiedLectureAnnouncement(project)}\n`], { type: "text/markdown;charset=utf-8" }) };
}

/** Request a browser download; the persisted tile link remains available if it is suppressed. */
export function requestLectureFileDownload(file: LectureDownload): void {
  const url = URL.createObjectURL(file.blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.fileName;
  anchor.hidden = true;
  document.body.append(anchor);
  try { anchor.click(); } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
