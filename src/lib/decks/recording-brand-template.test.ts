import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { prepareRecordingBrandTemplate } from "./recording-brand-template";
import { EMU_PER_POINT, fitRecordingLayoutSlides } from "./recording-brand-layout-text";
import { completeRecordingSlides, deckRequirementIssue, readDeckRequirements, recordingTeachingIssue } from "./recording-teaching-quality";

vi.mock("server-only", () => ({}));

const p = "http://schemas.openxmlformats.org/presentationml/2006/main";
const a = "http://schemas.openxmlformats.org/drawingml/2006/main";
const r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rel = "http://schemas.openxmlformats.org/package/2006/relationships";
const mime = "application/vnd.openxmlformats-officedocument.presentationml";
const relationships = (entries: string[]) => `<Relationships xmlns="${rel}">${entries.join("")}</Relationships>`;
const relation = (id: string, type: string, path: string) => `<Relationship Id="${id}" Type="${r}/${type}" Target="${path}"/>`;
const override = (path: string, type: string) => `<Override PartName="/${path}" ContentType="${mime}.${type}+xml"/>`;
const text = (value: string) => `<a:p><a:r><a:t>${value}</a:t></a:r></a:p>`;
const xml = (name: string, body: string) => `<p:${name} xmlns:p="${p}" xmlns:a="${a}" xmlns:r="${r}">${body}</p:${name}>`;
const shape = (type: string, index: number, value: string) =>
  `<p:sp><p:nvSpPr><p:nvPr><p:ph type="${type}" idx="${index}"/></p:nvPr></p:nvSpPr><p:txBody>${text(value)}</p:txBody></p:sp>`;

async function fixture({
  extension = "pptx", slideCount = 1, staticBrand = false, custom = false, invalidReverse = false, notes = true, cover = false, geometry = false,
}: { extension?: "potx" | "pptx"; slideCount?: number; staticBrand?: boolean; custom?: boolean; invalidReverse?: boolean; notes?: boolean; cover?: boolean; geometry?: boolean } = {}) {
  const zip = new JSZip();
  const layouts = (cover ? [1, 2, 3] : [1, 2]).map((num) => `ppt/slideLayouts/slideLayout${num}.xml`);
  for (const [index, layout] of layouts.entries()) {
    const n = index + 1;
    const position = (x: number, y: number, w: number, h: number) => `<p:spPr><a:xfrm><a:off x="${x * EMU_PER_POINT}" y="${y * EMU_PER_POINT}"/><a:ext cx="${w * EMU_PER_POINT}" cy="${h * EMU_PER_POINT}"/></a:xfrm></p:spPr>`;
    const placeholder = (kind: string, slot: number, value: string, positionXml: string) => shape(kind, slot, value).replace("<p:txBody>", `${geometry ? positionXml : ""}<p:txBody>`);
    const title = placeholder("title", n * 100 + 1, "Template title", position(40, 35, 635, 100));
    const body = n === 3 ? "" : placeholder("body", n * 100 + 2, "Template body", position(45, 165, 620, 200));
    const decoration = geometry && n !== 3 ? `<p:sp>${position(40, 105, 45, 4)}</p:sp><p:sp>${position(550, 310, 105, 30)}</p:sp>` : "";
    zip.file(layout, xml("sldLayout", `<p:cSld${n === 3 ? ' name="Formal Title"' : ""}><p:spTree>${title}${body}${decoration}<p:sp><p:txBody>${text(`Brand on layout ${n}`)}</p:txBody></p:sp></p:spTree></p:cSld>`));
    zip.file(`ppt/slideLayouts/_rels/slideLayout${n}.xml.rels`, relationships([
      relation("rId1", "slideMaster", `../slideMasters/slideMaster${invalidReverse ? 2 : 1}.xml`),
    ]));
  }
  zip.file("ppt/slideMasters/slideMaster1.xml", xml("sldMaster", `<p:sldLayoutIdLst>${layouts.map((_, index) => `<p:sldLayoutId id="${index + 1}" r:id="L${index + 1}"/>`).join("")}</p:sldLayoutIdLst>`));
  zip.file("ppt/slideMasters/_rels/slideMaster1.xml.rels", relationships(layouts.map((path, i) => relation(`L${i + 1}`, "slideLayout", `../${path.slice(4)}`))));
  const slideIds = Array.from({ length: slideCount }, (_, i) => i + 1);
  zip.file("ppt/presentation.xml", xml("presentation", `<p:sldMasterIdLst><p:sldMasterId id="1" r:id="rMaster"/></p:sldMasterIdLst>${slideCount ? `<p:sldIdLst>${slideIds.map((i) => `<p:sldId id="${255 + i}" r:id="rSample${i}"/>`).join("")}</p:sldIdLst>` : ""}<p:sldSz cx="9144000" cy="5143500"/>${custom ? "<p:custShowLst/>" : ""}`));
  zip.file("ppt/_rels/presentation.xml.rels", relationships([
    relation("rMaster", "slideMaster", "slideMasters/slideMaster1.xml"),
    ...slideIds.map((i) => relation(`rSample${i}`, "slide", `slides/slide${i}.xml`)),
    relation("rIdRecordingSlide1", "theme", "theme/theme1.xml"),
  ]));
  zip.file("ppt/theme/theme1.xml", "Exact branded theme");
  for (const i of slideIds) {
    zip.file(`ppt/slides/slide${i}.xml`, xml("sld", `<p:cSld><p:spTree>${shape("title", 201, "Old sample title")}${shape("body", 202, "Old sample content")}${staticBrand ? `<p:sp><p:txBody>${text("Brand on sample")}</p:txBody></p:sp>` : ""}</p:spTree></p:cSld>`));
    zip.file(`ppt/slides/_rels/slide${i}.xml.rels`, relationships([
      relation("rId1", "slideLayout", "../slideLayouts/slideLayout2.xml"),
      ...(notes ? [relation("rId2", "notesSlide", `../notesSlides/notesSlide${i}.xml`)] : []),
    ]));
    if (notes) zip.file(`ppt/notesSlides/notesSlide${i}.xml`, xml("notes", shape("body", 1, "Original notes stay private")));
  }
  zip.file("[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${override("ppt/presentation.xml", extension === "potx" ? "template.main" : "presentation.main")}${slideIds.map((i) => override(`ppt/slides/slide${i}.xml`, "slide")).join("")}</Types>`);
  return zip;
}

const slides = [{ title: "Introduction & ideas", bullets: ["One < two"] }, { title: "Practice", bullets: ["Try it"] }];

describe("native branded recording PowerPoint", () => {
  it.each(["pptx", "potx"] as const)("inherits the actual attached layout from %s and removes the sample text/notes", async (extension) => {
    const input = await fixture({ extension });
    const source = await input.generateAsync({ type: "nodebuffer" });
    const template = await prepareRecordingBrandTemplate(source, extension);
    expect(template.fit).toEqual({ kind: "layout" });
    const output = await JSZip.loadAsync(await template.fill(slides));
    expect(await output.file("[Content_Types].xml")?.async("string")).toContain(`${mime}.presentation.main+xml`);
    for (const i of [1, 2]) {
      const layout = `ppt/slideLayouts/slideLayout${i}.xml`;
      expect(await output.file(layout)?.async("string")).toBe(await input.file(layout)?.async("string"));
    }
    expect(await output.file("ppt/theme/theme1.xml")?.async("string")).toBe("Exact branded theme");
    expect(await output.file("ppt/slides/_rels/slide2.xml.rels")?.async("string")).toContain("slideLayout2.xml");
    expect(await output.file("ppt/slides/slide2.xml")?.async("string")).not.toContain('type="body"');
    expect(await output.file("ppt/slides/slide3.xml")?.async("string")).toContain('type="body" idx="202"');
    expect(await output.file("ppt/slides/slide2.xml")?.async("string")).toContain("Introduction &amp; ideas");
    expect(await output.file("ppt/slides/slide3.xml")?.async("string")).toContain("One &lt; two");
    expect(output.file("ppt/notesSlides/notesSlide1.xml")).toBeNull();
    expect(output.file("ppt/slides/slide1.xml")).toBeNull();
    expect(await output.file("ppt/_rels/presentation.xml.rels")?.async("string")).toContain("rIdRecordingSlide1");
    expect(await output.file("ppt/_rels/presentation.xml.rels")?.async("string")).toContain("rIdRecordingSlide2");
  });

  it("creates slides from a genuinely slide-free template with a valid master", async () => {
    const source = await (await fixture({ slideCount: 0, extension: "potx" })).generateAsync({ type: "nodebuffer" });
    const template = await prepareRecordingBrandTemplate(source, "potx");
    const output = await JSZip.loadAsync(await template.fill(slides));
    expect(await output.file("ppt/presentation.xml")?.async("string")).toContain("<p:sldIdLst>");
    expect(await output.file("ppt/slides/_rels/slide2.xml.rels")?.async("string")).toContain("slideLayout1.xml");
  });

  it("exports a checked continuation and recovered submission details as editable layout text", async () => {
    const input = await fixture({ extension: "potx" });
    const template = await prepareRecordingBrandTemplate(await input.generateAsync({ type: "nodebuffer" }), "potx");
    const teaching = { conceptual: false, evidence: [{ quote: "Follow the workflow", frame: 1 }], requiredFiles: ["data/"], optionalActivities: [] };
    const inventory = readDeckRequirements({ items: [{ kind: "submission", frame: 1, activity: "", markedQuote: "Include <anchor>data/</anchor> with the dataset." }] }, "", 1);
    const longBullet = `${"Preserve every original detail. ".repeat(10)}Final reminder.`;
    const draft = [{ title: "Project workflow", bullets: [longBullet, "First", "Second", "Third", "Fourth", "Fifth"] },
      ...Array.from({ length: 11 }, (_, i) => ({ title: `Project stage ${i + 1}`, bullets: ["Review the supporting evidence."] }))];
    const completed = completeRecordingSlides(draft, teaching, inventory);
    if (!completed) throw new Error("Expected the contents to fit the expandable layout");
    expect(completed).toHaveLength(14);
    expect(deckRequirementIssue(inventory, completed)).toBeUndefined();
    expect(recordingTeachingIssue(teaching, completed, "", 1, inventory)).toBeUndefined();
    const output = await JSZip.loadAsync(await template.fill(completed));
    for (const [index, slide] of completed.entries()) {
      const xmlBody = await output.file(`ppt/slides/slide${index + 3}.xml`)!.async("string");
      expect([...xmlBody.matchAll(/<a:t xml:space="preserve">(.*?)<\/a:t>/g)].map((match) => match[1])).toEqual([slide.title, ...slide.bullets]);
    }
    expect(completed.at(-1)).toEqual({ title: "Submission checklist", bullets: ["Include data/ with the dataset."] });
  });

  it("uses a native title layout once and leaves all editable shapes above the template decorations", async () => {
    const input = await fixture({ extension: "potx", cover: true, geometry: true });
    const source = await input.generateAsync({ type: "nodebuffer" });
    const template = await prepareRecordingBrandTemplate(source, "potx");
    const presentationTitle = "Decision support";
    const recordedSequence = "Filter candidates → Rank feasible candidates → Explain the decision.";
    const deck = completeRecordingSlides([
      { title: presentationTitle, bullets: [] },
      { title: "Decision agents", bullets: ["Apply constraints before ranking the feasible candidates."], graphic: { kind: "process" as const, steps: [
        { label: "Unsupported label" }, { label: "Unsupported label" }, { label: "Unsupported label" },
      ] } },
    ], { conceptual: true, evidence: [{ frame: 0, quote: recordedSequence }] }, [], { transcript: recordedSequence, frames: 0 })!;
    const output = await JSZip.loadAsync(await template.fill(deck, presentationTitle));
    expect(output.file(/^ppt\/slides\/slide\d+\.xml$/)).toHaveLength(3);
    const cover = await output.file("ppt/slides/slide2.xml")!.async("string");
    expect(cover).toContain(presentationTitle);
    expect(cover).not.toContain('type="body"');
    expect(await output.file("ppt/slides/_rels/slide2.xml.rels")!.async("string")).toContain("slideLayout3.xml");
    const content = await output.file("ppt/slides/slide3.xml")!.async("string");
    expect(content).toContain(deck[1].bullets[0]);
    expect(content).toContain(`cy="${(105 - 6 - 35) * EMU_PER_POINT}"`);
    expect(content).toContain(`cy="${(310 - 6 - 165) * EMU_PER_POINT}"`);
    const diagram = await output.file("ppt/slides/slide4.xml")!.async("string");
    expect(diagram.match(/name="Process step \d"/g)).toHaveLength(3);
    expect(diagram.match(/prst="rightArrow"/g)).toHaveLength(2);
    expect(diagram).toContain("Rank feasible candidates");
    expect(diagram).not.toContain("Unsupported label");
    expect(await output.file("ppt/slideLayouts/slideLayout2.xml")!.async("string")).toBe(await input.file("ppt/slideLayouts/slideLayout2.xml")!.async("string"));
  });

  it("keeps protected alternatives together at a physical continuation boundary", () => {
    const bullets = [
      "Start by reading the course information, then find the original source.",
      "Attend the conference remotely using the online event platform.",
      "Or attend in person at an approved campus or community location.",
      "When the event ends, prepare the confirmation and submit your reflection.",
    ];
    const pages = fitRecordingLayoutSlides([{ title: "Optional: Attend the event", bullets, keepTogether: [[1, 2]] }], undefined, {
      box: { x: 0, y: 0, width: 420 * EMU_PER_POINT, height: 110 * EMU_PER_POINT },
      insets: { left: 0, right: 0, top: 0, bottom: 0 }, fontSize: 24,
    });
    expect(pages).toBeDefined();
    expect(pages!.length).toBeGreaterThan(1);
    expect(pages!.flatMap((page) => page.bullets)).toEqual(bullets);
    expect(pages!.every((page) => page.title === "Optional: Attend the event")).toBe(true);
    expect(pages!.some((page) => page.bullets.includes(bullets[1]) && page.bullets.includes(bullets[2]))).toBe(true);
  });

  it("places the first teaching diagram on physical slide four, even when its explanation is later", async () => {
    const source = await (await fixture({ extension: "potx", cover: true, geometry: true })).generateAsync({ type: "nodebuffer" });
    const template = await prepareRecordingBrandTemplate(source, "potx");
    const input = [
      { title: "Objectives", bullets: ["Recognize the decision."] }, { title: "Context", bullets: ["Consider the constraints."] },
      { title: "More background", bullets: ["Inspect the initial conditions."] },
      { title: "Decision workflow", bullets: ["Observe → Compare → Decide."], graphic: { kind: "process" as const,
        steps: ["Observe", "Compare", "Decide"].map((label) => ({ label })) } },
    ];
    const output = await JSZip.loadAsync(await template.fill(input, "Decision support"));
    // This template starts its generated slide part numbers at 2.
    const physical = await Promise.all(Array.from({ length: 6 }, (_, i) => output.file(`ppt/slides/slide${i + 2}.xml`)!.async("string")));
    expect(physical[3].match(/name="Process step \d"/g)).toHaveLength(3);
    expect(physical[3].match(/prst="rightArrow"/g)).toHaveLength(2);
    expect(physical.filter((page) => page.includes('name="Process step 1"'))).toHaveLength(1);
    expect([physical[1], physical[2], physical[4], physical[5]].every((page, index) => page.includes(input[index].bullets[0]))).toBe(true);
  });

  it.each([
    [0, "ppt/slides/slide99.xml"],
    [1, "ppt/slides/oldSample.xml"],
  ] as const)("refuses detached original slide parts with %s referenced samples", async (slideCount, detachedPath) => {
    const input = await fixture({ slideCount, notes: false });
    input.file(detachedPath, xml("sld", text("Private content from a detached original slide")));
    const source = await input.generateAsync({ type: "nodebuffer" });
    await expect(prepareRecordingBrandTemplate(source, "pptx")).rejects.toThrow(/Remove unlinked slide files/);
  });

  it("does not lose branding or leave dangling slide references from special sample decks", async () => {
    for (const [options, reason] of [
      [{ staticBrand: true }, /Move branding/], [{ custom: true }, /sections and custom shows/],
      [{ slideCount: 0, invalidReverse: true }, /incompatible/], [{ slideCount: 2 }, /Clear speaker notes/],
      [{ slideCount: 2, notes: false, staticBrand: true }, /Move logos, footer text/],
    ] as const) {
      const source = await (await fixture(options)).generateAsync({ type: "nodebuffer" });
      await expect(prepareRecordingBrandTemplate(source, "pptx")).rejects.toThrow(reason);
    }
  });

  it.each(["pptx", "potx"] as const)("uses the existing strict positional renderer for ordinary multiple-sample %s decks", async (extension) => {
    const source = await (await fixture({ extension, slideCount: 2, notes: false })).generateAsync({ type: "nodebuffer" });
    const template = await prepareRecordingBrandTemplate(source, extension);
    expect(template.fit).toEqual({ kind: "fixed", bulletSlots: [1, 1] });
    await expect(template.fill(slides.slice(0, 1))).rejects.toThrow(/same number of slides/);
    const output = await JSZip.loadAsync(await template.fill(slides));
    expect(await output.file("ppt/slides/slide1.xml")?.async("string")).toContain("Introduction &amp; ideas");
    expect(await output.file("ppt/theme/theme1.xml")?.async("string")).toBe("Exact branded theme");
  });

  async function gallery() {
    const zip = await fixture({ extension: "potx", slideCount: 13, staticBrand: true });
    const path = "ppt/slideLayouts/slideLayout2.xml";
    const source = (await zip.file(path)!.async("string"))
      .replace("<p:cSld>", '<p:cSld name="Title and Content">')
      .replace(shape("body", 202, "Template body"),
        shape("body", 202, "Template body").replace("<p:nvSpPr>", '<p:nvSpPr><p:cNvPr name="Bullet list 2"/>').replace("<p:txBody>", '<p:spPr><a:xfrm><a:ext cx="1000" cy="800"/></a:xfrm></p:spPr><p:txBody>')
        + shape("body", 203, "Heading").replace("<p:txBody>", '<p:spPr><a:xfrm><a:ext cx="1000" cy="100"/></a:xfrm></p:spPr><p:txBody>'));
    zip.file(path, source);
    zip.file("ppt/slideMasters/_rels/slideMaster1.xml.rels", "\uFEFF" + await zip.file("ppt/slideMasters/_rels/slideMaster1.xml.rels")!.async("string"));
    for (const part of ["ppt/embeddings/private.xlsx", "ppt/charts/chart1.xml", "docProps/thumbnail.jpeg", "ppt/media/private.png", "ppt/comments/comment1.xml"]) zip.file(part, "Private sample content");
    return zip;
  }

  it("rebuilds a native POTX gallery without carrying sample-only content or notes", async () => {
    const input = await gallery();
    const template = await prepareRecordingBrandTemplate(await input.generateAsync({ type: "nodebuffer" }), "potx");
    expect(template.fit).toEqual({ kind: "layout" });
    const output = await JSZip.loadAsync(await template.fill(slides));
    expect(await output.file("ppt/slideLayouts/slideLayout2.xml")!.async("string")).toBe(await input.file("ppt/slideLayouts/slideLayout2.xml")!.async("string"));
    expect(await output.file("ppt/slides/slide3.xml")!.async("string")).toContain('type="body" idx="202"');
    expect(await output.file("ppt/slides/_rels/slide2.xml.rels")!.async("string")).toContain("slideLayout2.xml");
    for (const file of Object.values(output.files)) {
      if (file.dir) continue;
      expect(file.name).not.toMatch(/notesSlides|embeddings|charts|docProps|comments|private/);
      expect(await file.async("string")).not.toMatch(/Old sample|Original notes|Private sample/);
    }
  });

  it.each(["detached", "external", "reverse", "attachment", "ambiguous-body"] as const)("refuses unsafe or ambiguous gallery design graphs: %s", async (fault) => {
    const input = await gallery();
    if (fault === "detached") input.file("ppt/slides/slide99.xml", xml("sld", text("Private")));
    if (fault === "external") input.file("ppt/slideLayouts/_rels/slideLayout2.xml.rels", relationships([relation("master", "slideMaster", "../slideMasters/slideMaster1.xml"), '<Relationship Id="image" Type="'+r+'/image" Target="https://example.test/logo.png" TargetMode="External"/>']));
    if (fault === "reverse") input.file("ppt/slideLayouts/_rels/slideLayout2.xml.rels", relationships([relation("master", "slideMaster", "../slideMasters/slideMaster2.xml")]));
    if (fault === "attachment") input.file("ppt/slideLayouts/_rels/slideLayout2.xml.rels", relationships([relation("master", "slideMaster", "../slideMasters/slideMaster1.xml"), relation("package", "package", "../embeddings/private.xlsx")]));
    if (fault === "ambiguous-body") input.file("ppt/slideLayouts/slideLayout2.xml", (await input.file("ppt/slideLayouts/slideLayout2.xml")!.async("string")).replace('cy="100"', 'cy="800"'));
    await expect(prepareRecordingBrandTemplate(await input.generateAsync({ type: "nodebuffer" }), "potx")).rejects.toThrow();
  });
});
