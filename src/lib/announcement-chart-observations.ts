import type { AnnouncementSection, LectureAnnouncementInput } from "./lecture-recording-announcement";

export const chartReadingRules = "Independently inspect the actual axes and plotted marks in EVERY supplied frame. Return chartReadings:[] if this is not a lesson about a numeric x/y chart. For each frame with a relevant numeric chart, return {frameId:number,xAxis:string,yAxis:string,points:[[x,y],...]}. Use the original frame ID and exact printed axis labels including units. Read marker coordinates from tick labels and positions, never from a previous model's candidate. A chart can be titled 'Observations', without saying 'scatter' or 'chart'. Exclude axes' tick marks that have no plotted observation. Return empty points for an unreadable scale instead of estimating. Include every clear frame, including partial builds of the chart.";
type Reading = { frameId: number; xAxis: string; yAxis: string; points: number[][] };
const clean = (label: string) => label.trim().toLowerCase().replace(/\s+/g, " ");
const marker = "Source chart observations";
function read(raw: unknown, ids: number[]): Reading[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 40).filter((row): row is Reading => row && ids.includes(row.frameId)
    && [row.xAxis, row.yAxis].every(v => typeof v === "string" && v.trim() && v.length <= 100 && !/[\r\n]/.test(v))
    && Array.isArray(row.points) && row.points.length <= 64 && row.points.every((p: unknown) =>
      Array.isArray(p) && p.length === 2 && p.every(v => typeof v === "number" && Number.isFinite(v))));
}

export function verifiedChartSections(primary: unknown, independent: unknown, ids: number[], input: LectureAnnouncementInput): AnnouncementSection[] {
  const left = read(primary, ids), right = read(independent, ids);
  const matches: Reading[] = [];
  for (const a of left) for (const b of right) {
    if (a.frameId !== b.frameId || clean(a.xAxis) !== clean(b.xAxis) || clean(a.yAxis) !== clean(b.yAxis)) continue;
    const points = a.points.filter(([x,y], i) => a.points.findIndex(p => p[0] === x && p[1] === y) === i && b.points.some(p => p[0] === x && p[1] === y));
    // If both readings see a different y at the same x, a point could be a misread tick.
    if (points.length >= 2 && !a.points.some(([x,y]) => !b.points.some(p => p[0]===x && p[1]===y) && b.points.some(p=>p[0]===x))) matches.push({ ...a, points });
  }
  const chosen = matches.sort((a,b) => b.points.length - a.points.length || b.frameId - a.frameId)[0];
  if (!chosen) return [];
  const evidence = [
    "Horizontal axis: " + chosen.xAxis, "Vertical axis: " + chosen.yAxis,
    "Observed points: " + chosen.points.sort((a,b) => a[0] - b[0]).map(([x,y]) => "(" + x + ", " + y + ")").join(", "),
  ];
  return [{ id: "chart_" + chosen.frameId, kind: "context", title: marker + ": " + chosen.xAxis + " / " + chosen.yAxis, instructions: evidence, anchors: [chosen.xAxis, chosen.yAxis],
    evidence: evidence.map(quote => ({ source: "frame", timeSec: input.frames[chosen.frameId-1].timeSec, quote })) }];
}

export function chartCopyCorrections(sections: AnnouncementSection[], message: string): string[] {
  return sections.filter(s => s.title.startsWith(marker + ": ")).flatMap(chart => checkChart(chart, message));
}
function checkChart(chart: AnnouncementSection, message: string): string[] {
  const x = chart.instructions.find(s=>s.startsWith("Horizontal axis: "))?.slice(17);
  const y = chart.instructions.find(s=>s.startsWith("Vertical axis: "))?.slice(15);
  const pointPattern = /\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g;
  const points = [...chart.instructions.filter(s=>s.startsWith("Observed points: ")).join(" ").matchAll(pointPattern)].map(m=>[Number(m[1]),Number(m[2])]);
  const used = [...message.matchAll(pointPattern)].map(m=>[Number(m[1]),Number(m[2])]);
  const errors: string[] = [];
  const axisWords = [x,y].flatMap(axis=>(axis ?? "").toLowerCase().replace(/\([^)]*\)/g,"").split(/[^a-z0-9]+/).filter(w=>w.length>2));
  const causalClaim = /\b(?:impacts?|affects?|influences?|determines?|drives?|causes?|caused|because of)\b/i;
  const qualifier = /\b(?:not|never|no|cannot|can't|doesn't|whether|cannot tell|would need|without|isn't)\b/i;
  for (const sentence of message.split(/(?<=[.!?])\s+|\n/)) {
    if (causalClaim.test(sentence) && !qualifier.test(sentence) && axisWords.some(word=>sentence.toLowerCase().includes(word))) {
      errors.push("Describe the observed association or change. The chart alone cannot establish a causal impact.");
      break;
    }
  }
  const mentions = (axis?: string) => Boolean(axis && clean(axis).replace(/\([^)]*\)/g,"").split(/[^a-z0-9]+/).filter(word=>word.length>1).some(word=>clean(message).includes(word)));
  if (!mentions(x) || !mentions(y)) errors.push("Name both observed variables: " + x + " and " + y + ".");
  if (!used.length || used.some(([a,b])=>!points.some(([x,y])=>a===x && b===y))) errors.push("Include one actual printed coordinate pair in (x, y) notation from the verified chart; do not invent any pair.");
  const delta = points.slice(1).map((p,i)=>p[1]-points[i][1]);
  if (delta.length && ((delta.every(d=>d>0) && !/\b(?:rises?|rising|increas\w*|higher|upward|positive|grows?|greater|larger)\b/i.test(message))
    || (delta.every(d=>d<0) && !/\b(?:falls?|falling|decreas\w*|lower|downward|negative|drops?|smaller)\b/i.test(message))
    || (delta.every(d=>d===0) && !/\b(?:constant|unchanged|flat|same|steady)\b/i.test(message)))) errors.push("State the actual direction shown by the verified coordinates.");
  return errors;
}
