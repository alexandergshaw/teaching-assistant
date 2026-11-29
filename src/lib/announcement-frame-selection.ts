export const MAX_VISUAL_CAPTION_FRAMES = 36;
export const ANNOUNCEMENT_MAX_FRAMES = 48;
const OPENING_DETAIL_SECONDS = 4;

export function announcementFrameLimit(duration: number): number {
  return duration >= 8 && duration <= 30 ? ANNOUNCEMENT_MAX_FRAMES : duration > 0 && duration <= 30 ? MAX_VISUAL_CAPTION_FRAMES : 24;
}

export function announcementOpeningDetail(time: number, duration: number): boolean {
  return duration >= 8 && duration <= 30 && time <= Math.min(OPENING_DETAIL_SECONDS, duration / 3);
}

/** Keep short screen recordings readable through scrolls; retain change probes on longer recordings. */
export function announcementFrameTimes(duration: number, limit: number, changes: number[], changeEdges: number[] = []): number[] {
  const end = Math.max(0, duration - 0.1);
  const count = Math.min(limit, Math.ceil(end * 2) + 1);
  if (duration <= 30) {
    const baseline = Math.min(count, MAX_VISUAL_CAPTION_FRAMES);
    const dense = Array.from({ length: baseline }, (_, index) => end * index / Math.max(1, baseline - 1));
    const add = (time: number, separation: number) => {
      if (time < 0 || time > end || dense.some((existing) => Math.abs(existing - time) < separation)) return;
      if (dense.length < limit) dense.push(time);
    };
    // Preserve the whole-recording cadence. Supplemental opening captures
    // retain instructions that cross the viewport between baseline samples.
    const opening: number[] = [];
    for (let time = 0.125; announcementOpeningDetail(time, duration); time += 0.25) opening.push(time);
    for (const time of opening) if (dense.length < limit - Math.min(changeEdges.length, 2)) add(time, 0.09);
    for (const time of changeEdges) add(time, 0.12);
    for (const time of opening) add(time, 0.09);
    for (const time of changes) add(time, 0.2);
    return dense.sort((a, b) => a - b);
  }
  const baseline = Array.from({ length: Math.min(12, limit) }, (_, index) => end * index / Math.max(1, Math.min(12, limit) - 1));
  const times = [...baseline];
  for (const time of changes) {
    if (times.length >= limit) break;
    if (!times.some((existing) => Math.abs(existing - time) < 0.2)) times.push(time);
  }
  return times.sort((a, b) => a - b);
}
