import type { AnnouncementSection } from "./lecture-recording-announcement";
import { isAnnouncementFarewell } from "./announcement-emoji-format";

// Restrict this compact rendering to a notice whose source contains only one workshop time correction.
// Schedules with conditions, other events, locations, deadlines or tasks keep the complete writer draft.
export function compactWorkshopCorrection(raw: Record<string, unknown>, sections: AnnouncementSection[]) {
  if (typeof raw.message !== "string" || sections.some(row => row.kind !== "context")) return raw;
  const source = sections.flatMap(row => row.evidence.map(e => e.quote)).join("\n");
  if (!/\bworkshop\b/i.test(source + " " + sections.map(row => row.title).join(" "))) return raw;
  const time = /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?:\s*,?\s*(?:at\s+)?)(?:\d{1,2}(?::\d{2})?)\s*[ap]\.?m\.?(?:\s+(?:(?:Central|Eastern|Mountain|Pacific)(?:\s+(?:Standard|Daylight|Time))*|[CEPM][SD]?T|UTC|GMT))?/gi;
  const old = new Set<string>();
  const current = new Set<string>();
  for (const match of source.matchAll(time)) {
    const prefix = source.slice(0, match.index).split(/[\n;!?]/).at(-1)!.slice(-90);
    const role = [...prefix.matchAll(/\b(draft|obsolete|old|previous|original|correct(?:ed|ion)?|new|updated|rescheduled)\b/gi)].at(-1)?.[1];
    if (role) (/^(?:draft|obsolete|old|previous|original)$/i.test(role) ? old : current).add(match[0].trim());
  }
  if (old.size !== 1 || current.size !== 1) return raw;
  const [before] = old, [after] = current;
  if (before.toLowerCase() === after.toLowerCase()) return raw;
  const residual = source.replace(time, "").replace(/\b(?:workshop|schedule|time|update|updated|saved|the|previous|original|old|new|draft|corrected|correction|listing|is|now|obsolete|at|on|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/gi, "").replace(/[\s\p{P}]/gu, "");
  if (residual) return raw;
  const lines = raw.message.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const greeting = lines.find(line => /^(?:hi|hey|hello)\s+(?:everyone|all|class)[,!]?$/i.test(line));
  const heading = lines.find(line => /^#{1,6}\s/.test(line))?.match(/^#{1,6}/)?.[0];
  const closing = lines.at(-1);
  const sentence = `The workshop is now scheduled for ${after.replace(/\.$/, "")}. This replaces the draft listing for ${before.replace(/\.$/, "")}.`;
  return { ...raw, message: [greeting, "There’s a timing change for the workshop.", heading && heading + " Workshop schedule", sentence,
    closing && isAnnouncementFarewell(closing) && !/\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|\d)\b/i.test(closing) ? closing : undefined].filter(Boolean).join("\n\n") };
}
