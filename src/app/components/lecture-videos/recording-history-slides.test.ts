import JSZip from "jszip";
import { expect, it } from "vitest";
import { buildSlidesPptx } from "@/lib/pptx";
import { embedRecordingDataFigure } from "@/lib/decks/recording-data-figure-export";
import { figurePlaceholder } from "@/lib/decks/recording-data-figure";
import { openArchiveSlides } from "./recording-history-slides";

it("follows presentation order and retrieves the archived picture bytes and description", async () => {
  const bytes = await buildSlidesPptx({ presentationTitle: "Cover", slides: [{ title: "Chart", bullets: [figurePlaceholder] }] });
  const zip = await JSZip.loadAsync(await embedRecordingDataFigure(bytes, "AQID", "Four increasing points", 2));
  const presentation = await zip.file("ppt/presentation.xml")!.async("string");
  const order = presentation.match(/<p:sldId\s+[^>]*\/>/g)!;
  expect(order).toHaveLength(2);
  zip.file("ppt/presentation.xml", presentation.replace(/<p:sldId\s+[^>]*\/>/g, () => order.pop()!));
  const archive = await openArchiveSlides(new Blob([await zip.generateAsync({ type: "arraybuffer" })]), new AbortController().signal);
  expect(archive.count).toBe(2);
  const first = await archive.readSlide(0);
  expect(first.title).toBe("Chart");
  const pic = first.shapes.find(shape => shape.image)!;
  expect(pic.alt).toBe("Four increasing points");
  expect(Array.from(new Uint8Array(await pic.image!.arrayBuffer()))).toEqual([1, 2, 3]);
  expect((await archive.readSlide(1)).title).toBe("Cover");
});
