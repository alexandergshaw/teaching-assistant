export function announcementFrameLimit(duration: number): number {
  return duration > 0 && duration <= 30 ? 36 : 24;
}

/** Keep short screen recordings readable through scrolls; retain change probes on longer recordings. */
export function announcementFrameTimes(duration: number, limit: number, changes: number[]): number[] {
  const end = Math.max(0, duration - 0.1);
  const count = Math.min(limit, Math.ceil(end * 2) + 1);
  if (duration <= 30) {
    const dense = Array.from({ length: count }, (_, index) => end * index / Math.max(1, count - 1));
    for (const time of changes) {
      if (time < 0 || time > end || dense.some((existing) => Math.abs(existing - time) < 0.2)) continue;
      if (dense.length < limit) dense.push(time);
    }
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
