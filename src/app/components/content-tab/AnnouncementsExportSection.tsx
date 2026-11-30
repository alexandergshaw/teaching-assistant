"use client";

// Read-only announcements recovered from a Blackboard course archive - see
// docs/blackboard-announcements-acceptance-criteria.md AC5/AC6/AC7.
//
// AC5: this is the surface. `CartridgeAnnouncement[]` has existed on
// `ExportCourseContent` for exactly as long as this file has - the whole
// point of building it in the SAME chunk as the parser is docs/REGRESSION.md
// entries 262 check 10 and 274 check 6a: `rubrics` shipped on
// `ExportCourseContent` and STILL has no render path months later.
// "Parsed but invisible" is the default outcome here unless a surface ships
// alongside the parser, so this file exists.
//
// AC6: NO POST CONTROL. Nothing in this file renders a button, a link, or
// any control that could reach `createAnnouncementAction` - every
// announcement here is read-only text, and the section heading says so
// explicitly, because an announcement is the one export artifact that would
// otherwise post cleanly to Canvas (see contentSourceGating.ts's own header
// comment on why export-sourced content has no Canvas identity to write
// against).
//
// AC7: rendered as TEXT. `title`/`body`/`releaseDate` are interpolated
// directly into JSX (React escapes them), never through
// `dangerouslySetInnerHTML` - `body` is already plain text by the time it
// reaches this component (decodeBlackboardHtmlPayload ran at parse time), so
// there is no HTML here to render safely OR unsafely.
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { CartridgeAnnouncement } from "@/lib/cartridge-import-shared";
import styles from "../../page.module.css";

export function AnnouncementsExportSection({ announcements }: { announcements: CartridgeAnnouncement[] }) {
  if (announcements.length === 0) return null;

  return (
    <Box style={{ display: "grid", gap: "var(--space-3)", marginTop: "var(--space-5)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      <Box>
        <Typography component="h3" variant="h6" style={{ margin: "0 0 2px" }}>Announcements</Typography>
        {/* AC6: states plainly that these are read-only, sourced from the
            stored export - never Canvas. */}
        <Typography component="p" variant="inherit" className={styles.fieldHint}>
          Recovered from this course&apos;s stored export. Read-only - these were never posted to Canvas from here.
        </Typography>
      </Box>

      <Box style={{ display: "grid", gap: "var(--space-2)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
        {announcements.map((announcement, i) => (
          <Box key={i} className={styles.ccModule}>
            <Box className={styles.ccHead} style={{ alignItems: "stretch", gap: "var(--space-1)", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              <Box style={{ display: "grid", alignItems: "baseline", gap: "var(--space-2)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                <Box component="span" style={{ fontWeight: 600 }}>{announcement.title || "(untitled announcement)"}</Box>
                <Box component="span" className={styles.ccHint}>
                  Order {announcement.order ?? "(none)"}
                  {announcement.isDraft ? " - Draft" : ""}
                </Box>
              </Box>
              {/* Raw string, never parsed into a Date - see
                  CartridgeAnnouncement.releaseDate's own doc comment for why
                  ("2026-08-17 04:30:00 MDT" carries a zone abbreviation that
                  new Date() would resolve inconsistently). */}
              <Box component="span" className={styles.ccHint}>
                {announcement.releaseDate ? `Release date: ${announcement.releaseDate}` : "No release date recorded"}
              </Box>
            </Box>
            <Box className={styles.ccItems}>
              {announcement.body ? (
                <Typography component="p" variant="inherit" style={{ margin: 0, lineHeight: 1.55, wordBreak: "break-word", whiteSpace: "pre-wrap" }}>
                  {announcement.body}
                </Typography>
              ) : (
                <Typography component="p" variant="inherit" className={styles.ccHint} style={{ margin: 0 }}>
                  This announcement has no body text.
                </Typography>
              )}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
}
