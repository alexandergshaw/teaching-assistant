import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildSlidesPptx } from "../pptx";
import { readRecordingDataFigure, figurePlaceholder } from "./recording-data-figure";
import { embedRecordingDataFigure } from "./recording-data-figure-export";

const figure = { title: "Distance and counts", frame: 2, description: "Counts rise across four observed distances." };

describe("recording chart evidence", () => {
  it("accepts only a single actual image and keeps non-chart lessons on the original path", () => {
    expect(readRecordingDataFigure({ dataFigure: [figure] }, 2)).toEqual(figure);
    expect(readRecordingDataFigure({ dataFigure: [] }, 2)).toBeUndefined();
    expect(() => readRecordingDataFigure({ dataFigure: [figure] }, 1)).toThrow();
    expect(() => readRecordingDataFigure({ dataFigure: [{ ...figure, frame: 0 }] }, 2)).toThrow();
    expect(() => readRecordingDataFigure({ dataFigure: [figure, figure] }, 2)).toThrow();
  });

  it("replaces the physical body shape with the original media, aspect ratio, title and accessible description intact", async () => {
    const bytes = await buildSlidesPptx({ presentationTitle: "Read the plot", slides: [{ title: figure.title, bullets: [figurePlaceholder] }] });
    const result = await embedRecordingDataFigure(bytes, "AQID", figure.description, 2);
    const zip = await JSZip.loadAsync(result);
    const slide = await zip.file("ppt/slides/slide2.xml")!.async("string");
    expect(slide).toContain(figure.title);
    expect(slide).toContain(figure.description);
    expect(slide).not.toContain(figurePlaceholder);
    const picture = slide.match(/<p:pic[\s\S]*?<\/p:pic>/)![0];
    const size = picture.match(/<a:ext cx="(\d+)" cy="(\d+)"/)!;
    expect(Number(size[1]) / Number(size[2])).toBeCloseTo(2, 4);
    expect(await zip.file("ppt/media/recording-figure1.jpeg")!.async("base64")).toBe("AQID");
    expect(await zip.file("ppt/slides/_rels/slide2.xml.rels")!.async("string")).toContain("../media/recording-figure1.jpeg");
    expect(await zip.file("[Content_Types].xml")!.async("string")).toContain("image/jpeg");
  });
});
