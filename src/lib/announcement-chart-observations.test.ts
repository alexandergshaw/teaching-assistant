import { describe, expect, it } from "vitest";
import { chartCopyCorrections, verifiedChartSections } from "./announcement-chart-observations";

const clip = { speech: "", notes: "", duration: 8, frames: [{ timeSec: 0, base64: "" }, { timeSec: 4, base64: "" }] };
const plot = { frameId: 2, xAxis: "Distance (km)", yAxis: "Count", points: [[1,2],[2,4],[3,6],[4,8]] };
describe("verified quantitative announcements", () => {
  it("joins unrelated independent reader orders only on the same frame and axes", () => {
    const matched = verifiedChartSections([plot], [{ ...plot, points: [...plot.points].reverse() }], [1,2], clip);
    expect(matched[0].evidence[2]).toMatchObject({ timeSec:4, quote:"Observed points: (1, 2), (2, 4), (3, 6), (4, 8)" });
    for (const change of [{frameId:1},{xAxis:"Time"},{points:[[1,8],[2,4],[3,6]]}]) {
      expect(verifiedChartSections([plot],[{...plot,...change}],[1,2],clip)).toEqual([]);
    }
    expect(verifiedChartSections([plot],[plot],[1],clip)).toEqual([]);
    expect(chartCopyCorrections(matched,"The count rises with distance. The point (2, 4) shows four observations at two kilometers.")).toEqual([]);
    expect(chartCopyCorrections(matched,"Notice the environmental context.")).toHaveLength(3);
    expect(chartCopyCorrections(matched,"Count rises with distance, for example (4, 2).")).toHaveLength(1);
    expect(chartCopyCorrections(matched,"Count rises with distance, including (1, 2). Look at how distance impacts count.")).toHaveLength(1);
    expect(chartCopyCorrections(matched,"Count rises with distance, including (1, 2). That does not prove that distance causes this change.")).toEqual([]);
  });
  it("handles an independently sourced second topic, descending and flat readings", () => {
    const topic = {...plot,xAxis:"Time (s)",yAxis:"Temperature",points:[[0,80],[10,70],[20,60]]};
    const cold = verifiedChartSections([topic],[topic],[2],clip);
    expect(chartCopyCorrections(cold,"Temperature drops over time. The reading (10, 70) marks the middle of the cooling period.")).toEqual([]);
    expect(chartCopyCorrections(cold,"Temperature rises over time, including (10, 70).")).toHaveLength(1);
    const flat = {...topic,points:[[0,10],[10,10]]};
    expect(chartCopyCorrections(verifiedChartSections([flat],[flat],[2],clip),"Temperature stays constant over time, as at (0, 10).")).toEqual([]);
  });
});
