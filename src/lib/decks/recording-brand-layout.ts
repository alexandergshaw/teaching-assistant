import { figurePlaceholder } from "./recording-data-figure";
import "server-only";
import { DOMParser, XMLSerializer, type Document, type Element } from "@xmldom/xmldom";
import type JSZip from "jszip";
import { posix } from "node:path";
import { readOfficeMember, type ZipBudget } from "@/lib/zip-caps";
import type { RecordingBrandSlide } from "./recording-brand-fit";
import { EMU_PER_POINT, fittingSize, fitRecordingLayoutSlides, layoutLineSpacing, layoutParagraphGap, type ExportSlide, type LayoutTextArea, type TextRectangle } from "./recording-brand-layout-text";

const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const MIME = "application/vnd.openxmlformats-officedocument.presentationml";
const presentationPath = "ppt/presentation.xml";
const contentTypesPath = "[Content_Types].xml";
const officeError = "The uploaded file uses a PowerPoint structure this slide generator cannot edit.";
export class RecordingBrandLayoutRefusal extends Error {}

async function xml(zip: JSZip, member: string, budget: ZipBudget): Promise<Document> {
  const file = zip.file(member);
  if (!file) throw new Error(officeError);
  const text = (await readOfficeMember(file, member, budget)).toString("utf8").replace(/^\uFEFF/, "");
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error(officeError);
  return new DOMParser({ onError: () => { throw new Error(officeError); } }).parseFromString(text, "application/xml");
}

const serialize = (document: Document) => new XMLSerializer().serializeToString(document);
const members = (node: Document | Element, ns: string, name: string) => Array.from(node.getElementsByTagNameNS(ns, name));
const children = (node: Element | undefined, ns: string, name: string) => Array.from(node?.childNodes ?? []).filter((child): child is Element =>
  child.nodeType === 1 && (child as Element).namespaceURI === ns && (child as Element).localName === name);
const child = (node: Element | undefined, ns: string, name: string) => children(node, ns, name)[0];
const relsPath = (member: string) => posix.join(posix.dirname(member), "_rels", `${posix.basename(member)}.rels`);

function internalTarget(relation: Element | undefined, member: string, type: string, path: RegExp): string | undefined {
  if (!relation || relation.getAttribute("Type") !== `${R}/${type}` || relation.getAttribute("TargetMode") === "External") return;
  const raw = relation.getAttribute("Target");
  if (!raw || /[\\%#?]/.test(raw)) return;
  const target = raw.startsWith("/") ? raw.slice(1) : posix.join(posix.dirname(member), raw);
  return path.test(target) ? target : undefined;
}

function relay(document: Document, id: string): Element | undefined {
  const related = members(document, REL, "Relationship").filter((relation) => relation.getAttribute("Id") === id);
  return related.length === 1 ? related[0] : undefined;
}

export function convertRecordingTemplateMime(types: Document) {
  if (types.documentElement?.namespaceURI !== CT || types.documentElement.localName !== "Types") throw new Error(officeError);
  const mainParts = members(types, CT, "Override").filter((node) => node.getAttribute("PartName") === "/ppt/presentation.xml");
  if (mainParts.length !== 1) throw new Error(officeError);
  const main = mainParts[0];
  const mime = main.getAttribute("ContentType");
  if (mime === `${MIME}.template.main+xml`) main.setAttribute("ContentType", `${MIME}.presentation.main+xml`);
  else if (mime !== `${MIME}.presentation.main+xml`) throw new Error(officeError);
}

type Placeholder = { type: "title" | "ctrTitle" | "body" | "obj"; idx: string; area?: LayoutTextArea; adjustedBox?: TextRectangle };
type CoverLayout = { path: string; title: Placeholder };
type Layout = CoverLayout & { body: Placeholder };
type LayoutSource = {
  layout: Layout;
  cover?: CoverLayout;
  presentation: Document;
  relations: Document;
  types: Document;
  sample?: { slide: string; slideRelation: Element; notes?: string };
};

const shapeTree = (source: Document) => child(child(source.documentElement ?? undefined, P, "cSld"), P, "spTree");
const layoutShapes = (source: Document) => children(shapeTree(source), P, "sp");

function placeholderMarker(shape: Element) {
  return child(child(child(shape, P, "nvSpPr"), P, "nvPr"), P, "ph");
}

function readAttribute(element: Element | undefined, attribute: string): number | undefined {
  const value = element?.getAttribute(attribute);
  if (!value || !/^-?\d+$/.test(value)) return;
  const number = Number(value);
  if (Number.isSafeInteger(number) && Math.abs(number) <= 100_000_000) return number;
}

function rectangle(shape: Element | undefined): TextRectangle | undefined {
  const transform = child(child(shape, P, "spPr"), A, "xfrm");
  const offset = child(transform, A, "off");
  const extent = child(transform, A, "ext");
  const x = readAttribute(offset, "x");
  const y = readAttribute(offset, "y");
  const width = readAttribute(extent, "cx");
  const height = readAttribute(extent, "cy");
  if (x !== undefined && y !== undefined && width && width > 0 && height && height > 0) return { x, y, width, height };
}

function textArea(shape: Element, type: Placeholder["type"], idx: string, master: Document): LayoutTextArea | undefined {
  const title = type === "title" || type === "ctrTitle";
  const masterShapes = layoutShapes(master);
  const matching = masterShapes.filter((reference) => {
    const marker = placeholderMarker(reference);
    return marker && (title ? ["title", "ctrTitle"].includes(marker.getAttribute("type") ?? "") : ["body", "obj"].includes(marker.getAttribute("type") || "obj"));
  });
  const parent = matching.find((reference) => (placeholderMarker(reference)?.getAttribute("idx") ?? "") === idx) ?? matching[0];
  const box = rectangle(shape) ?? rectangle(parent);
  if (!box) return;
  const layoutText = child(shape, P, "txBody");
  const masterText = child(parent, P, "txBody");
  const style = child(child(master.documentElement ?? undefined, P, "txStyles"), P, title ? "titleStyle" : "bodyStyle");
  const font = (paragraph: Element | undefined) => readAttribute(child(paragraph, A, "defRPr"), "sz");
  const fontSize = font(child(child(layoutText, A, "lstStyle"), A, "lvl1pPr"))
    ?? font(child(child(layoutText, A, "p"), A, "pPr"))
    ?? font(child(child(masterText, A, "lstStyle"), A, "lvl1pPr"))
    ?? font(child(style, A, "lvl1pPr"));
  const inset = (name: string, fallback: number) => Math.max(0, readAttribute(child(layoutText, A, "bodyPr"), name)
    ?? readAttribute(child(masterText, A, "bodyPr"), name) ?? fallback * EMU_PER_POINT);
  return {
    box, fontSize: fontSize && fontSize >= 600 && fontSize <= 7200 ? fontSize / 100 : title ? 36 : 22,
    insets: { left: inset("lIns", 7.2), right: inset("rIns", 7.2), top: inset("tIns", 3.6), bottom: inset("bIns", 3.6) },
  };
}

function placeholderCandidates(source: Document, master: Document): Placeholder[] {
  return layoutShapes(source).flatMap((shape): Placeholder[] => {
    const marker = placeholderMarker(shape);
    if (!marker || !child(shape, P, "txBody")) return [];
    const type = marker.getAttribute("type") || "obj";
    if (type !== "title" && type !== "ctrTitle" && type !== "body" && type !== "obj") return [];
    const idx = marker.getAttribute("idx") ?? "";
    return !idx || /^\d{1,10}$/.test(idx) ? [{ type, idx, area: textArea(shape, type, idx, master) }] : [];
  });
}

function protectPlaceholder(placeholder: Placeholder, source: Document, master: Document, size: Element | undefined): Placeholder {
  if (!placeholder.area) return placeholder;
  const original = placeholder.area.box;
  const x = Math.max(0, original.x);
  const y = Math.max(0, original.y);
  const right = Math.min(original.x + original.width, readAttribute(size, "cx") || Infinity);
  let bottom = Math.min(original.y + original.height, readAttribute(size, "cy") || Infinity);
  const showMaster = !["0", "false"].includes(source.documentElement?.getAttribute("showMasterSp") ?? "");
  for (const layer of showMaster ? [source, master] : [source]) {
    const tree = shapeTree(layer);
    for (const shape of [...children(tree, P, "sp"), ...children(tree, P, "pic"), ...children(tree, P, "cxnSp")]) {
      if (placeholderMarker(shape)) continue;
      const decoration = rectangle(shape);
      // Backgrounds begin above the text area. Reserve clearance for artwork
      // that begins below the first line, such as a title rule or footer logo.
      if (decoration && decoration.y > y && decoration.y < bottom && decoration.x < right && decoration.x + decoration.width > x) {
        bottom = Math.max(y, decoration.y - 6 * EMU_PER_POINT);
      }
    }
  }
  const box = { x, y, width: right - x, height: bottom - y };
  if (box.x === original.x && box.y === original.y && box.width === original.width && box.height === original.height) return placeholder;
  return { ...placeholder, adjustedBox: box, area: { ...placeholder.area, box } };
}

function layoutPlaceholders(source: Document, master: Document, path: string, gallery = false): Layout | undefined {
  if (source.documentElement?.namespaceURI !== P || source.documentElement.localName !== "sldLayout") return;
  const candidates = placeholderCandidates(source, master);
  const titles = candidates.filter(({ type }) => type === "title" || type === "ctrTitle");
  let bodies = candidates.filter(({ type }) => type === "body" || type === "obj");
  if (gallery && bodies.length > 1) {
    // Galleries may give a heading and the bullet area separate body slots.
    // Require positive author metadata and a uniquely larger content area.
    const shapes = members(source, P, "sp");
    const areas = bodies.map(body => {
      const shape = shapes.find(shape => members(shape, P, "ph").some(ph => ph.getAttribute("idx") === body.idx));
      const size = shape && members(shape, A, "ext").find(node => node.hasAttribute("cx") && node.hasAttribute("cy"));
      const area = size ? Number(size.getAttribute("cx")) * Number(size.getAttribute("cy")) : 0;
      const named = shape && members(shape, P, "cNvPr").some(node => /^bullet list(?:\s|$)/i.test(node.getAttribute("name") ?? ""));
      return { body, area, named };
    });
    const selected = areas.filter(item => item.named && item.area > 0 && areas.every(other => other === item || item.area > other.area * 2));
    if (selected.length === 1) bodies = [selected[0].body];
  }
  if (titles.length !== 1 || bodies.length !== 1 || (!bodies[0].idx && !titles[0].idx)) return;
  return { path, title: titles[0], body: bodies[0] };
}

function coverPlaceholder(source: Document, master: Document, path: string) {
  const root = source.documentElement;
  if (root?.namespaceURI !== P || root.localName !== "sldLayout") return;
  const name = child(root, P, "cSld")?.getAttribute("name") ?? "";
  const type = root.getAttribute("type");
  const preferred = type === "title" || /^(?:formal title|title slide|cover(?: slide)?)$/i.test(name);
  if (!preferred && type !== "titleOnly" && !/^title only$/i.test(name)) return;
  const titles = placeholderCandidates(source, master).filter(({ type }) => type === "title" || type === "ctrTitle");
  if (titles.length === 1) return { path, title: titles[0], preferred };
}

export async function readRecordingTemplateTypes(zip: JSZip, budget: ZipBudget) {
  return xml(zip, contentTypesPath, budget);
}

export function writeRecordingTemplateTypes(zip: JSZip, types: Document) {
  convertRecordingTemplateMime(types);
  zip.file(contentTypesPath, serialize(types));
}

/** Fixed-template fill intentionally preserves non-slide parts. Refuse any
 * original private notes or review comments that would otherwise travel with it. */
export async function checkRecordingTemplateComments(zip: JSZip, budget: ZipBudget, fixed: boolean, replacedNotes?: string) {
  for (const member of Object.keys(zip.files)) {
    if (/^ppt\/(?:threadedComments|comments)\/[^/]+\.xml$/i.test(member)) {
      throw new RecordingBrandLayoutRefusal("Remove review comments from the institution template before using it for recording slides.");
    }
    if (!/^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(member)) continue;
    if (!fixed && member !== replacedNotes) {
      throw new RecordingBrandLayoutRefusal("Remove detached speaker notes from the institution template before generating slides.");
    }
    if (zip.file(relsPath(member))) {
      const related = await xml(zip, relsPath(member), budget);
      if (members(related, REL, "Relationship").some((relation) =>
        !internalTarget(relation, member, "notesMaster", /^ppt\/notesMasters\/notesMaster\d+\.xml$/)
        && !internalTarget(relation, member, "slide", /^ppt\/slides\/slide\d+\.xml$/))) {
        throw new RecordingBrandLayoutRefusal("Remove attachments from the institution template’s speaker notes before generating slides.");
      }
    }
    if (!fixed) continue;
    const notes = await xml(zip, member, budget);
    if (members(notes, P, "sp").some((shape) =>
      members(shape, P, "ph").some((node) => node.getAttribute("type") === "body")
      && members(shape, A, "t").some((node) => Boolean(node.textContent?.trim())))) {
      throw new RecordingBrandLayoutRefusal("Clear speaker notes from the institution template before filling its sample slides.");
    }
  }
}

/** Follow the actual master relationships; do not choose a detached layout file. */
export async function findRecordingTemplateLayout(zip: JSZip, types: Document, budget: ZipBudget, gallery = false): Promise<LayoutSource | undefined> {
  const presentation = await xml(zip, presentationPath, budget);
  const relations = await xml(zip, relsPath(presentationPath), budget);
  const root = presentation.documentElement;
  if (root?.namespaceURI !== P || root.localName !== "presentation") throw new Error(officeError);
  const size = child(root, P, "sldSz");
  const slides = members(presentation, P, "sldId");
  if (slides.length > 1) return;
  const physicalSlides = Object.values(zip.files).filter((file) => !file.dir && /^ppt\/slides\/[^/]+\.xml$/i.test(file.name));
  const detachedSlides = "Remove unlinked slide files from the institution template before generating slides.";
  if (physicalSlides.length !== slides.length) throw new RecordingBrandLayoutRefusal(detachedSlides);
  let sample: LayoutSource["sample"];
  let attachedLayout: string | undefined;
  let attachedMaster: string | undefined;
  if (slides.length === 1) {
    const slideRelation = relay(relations, slides[0].getAttributeNS(R, "id") ?? "");
    const slide = internalTarget(slideRelation, presentationPath, "slide", /^ppt\/slides\/slide\d+\.xml$/);
    if (!slide || !slideRelation || physicalSlides[0].name !== slide) throw new RecordingBrandLayoutRefusal(detachedSlides);
    if (members(presentation, "*", "custShowLst").length || members(presentation, "*", "sectionLst").length) {
      throw new RecordingBrandLayoutRefusal("Remove slide sections and custom shows from the single-sample template before generating slides.");
    }
    const sampleSlide = await xml(zip, slide, budget);
    if (["pic", "graphicFrame", "grpSp", "cxnSp", "contentPart"].some((name) => members(sampleSlide, P, name).length)
      || members(sampleSlide, P, "sp").some((shape) => !members(shape, P, "ph").length)
      || members(sampleSlide, P, "bg").length) {
      throw new RecordingBrandLayoutRefusal("Move branding from the sample slide onto its slide layout or master before generating branded slides.");
    }
    const sampleRelations = await xml(zip, relsPath(slide), budget);
    let notes: string | undefined;
    for (const relation of members(sampleRelations, REL, "Relationship")) {
      const layoutPath = internalTarget(relation, slide, "slideLayout", /^ppt\/slideLayouts\/slideLayout\d+\.xml$/);
      if (layoutPath && !attachedLayout) { attachedLayout = layoutPath; continue; }
      const notesPath = internalTarget(relation, slide, "notesSlide", /^ppt\/notesSlides\/notesSlide\d+\.xml$/);
      if (!notesPath || notes) return;
      notes = notesPath;
    }
    if (!attachedLayout || !zip.file(attachedLayout)) return;
    const attached = await xml(zip, relsPath(attachedLayout), budget);
    const declared = members(attached, REL, "Relationship").flatMap((relation) => {
      const path = internalTarget(relation, attachedLayout!, "slideMaster", /^ppt\/slideMasters\/slideMaster\d+\.xml$/);
      return path ? [path] : [];
    });
    if (declared.length !== 1) return;
    attachedMaster = declared[0];
    sample = { slide, slideRelation, notes };
  }
  for (const masterId of members(presentation, P, "sldMasterId")) {
    const master = internalTarget(relay(relations, masterId.getAttributeNS(R, "id") ?? ""), presentationPath, "slideMaster",
      /^ppt\/slideMasters\/slideMaster\d+\.xml$/);
    if (!master || (attachedMaster && master !== attachedMaster)) continue;
    const masterSource = await xml(zip, master, budget);
    const masterRelations = await xml(zip, relsPath(master), budget);
    let layout: Layout | undefined;
    let cover: ReturnType<typeof coverPlaceholder>;
    for (const layoutId of members(masterSource, P, "sldLayoutId")) {
      const layoutPath = internalTarget(relay(masterRelations, layoutId.getAttributeNS(R, "id") ?? ""), master, "slideLayout",
        /^ppt\/slideLayouts\/slideLayout\d+\.xml$/);
      if (!layoutPath || !zip.file(layoutPath) || !zip.file(relsPath(layoutPath))) continue;
      const layoutXml = await xml(zip, layoutPath, budget);
      const selected = (!attachedLayout || layoutPath === attachedLayout) && (!gallery || members(layoutXml, P, "cSld")[0]?.getAttribute("name") === "Title and Content")
        ? layoutPlaceholders(layoutXml, masterSource, layoutPath, gallery) : undefined;
      const titlePage = coverPlaceholder(layoutXml, masterSource, layoutPath);
      if (!selected && !titlePage) continue;
      const reverse = await xml(zip, relsPath(layoutPath), budget);
      const masters = members(reverse, REL, "Relationship").flatMap((relation) => {
        const path = internalTarget(relation, layoutPath, "slideMaster", /^ppt\/slideMasters\/slideMaster\d+\.xml$/);
        return path ? [path] : [];
      });
      if (masters.length !== 1 || masters[0] !== master) continue;
      if (!layout && selected) layout = { ...selected, title: protectPlaceholder(selected.title, layoutXml, masterSource, size), body: protectPlaceholder(selected.body, layoutXml, masterSource, size) };
      if (titlePage && (!cover || titlePage.preferred && !cover.preferred)) cover = { ...titlePage, title: protectPlaceholder(titlePage.title, layoutXml, masterSource, size) };
    }
    if (layout) return { layout, cover, presentation, relations, types, sample };
  }
}

/** The positional renderer can only be used when all non-empty paragraphs
 * are authored title/body placeholders, with one title followed by body text. */
export async function assertRecordingSampleSlots(zip: JSZip, budget: ZipBudget) {
  for (const member of Object.keys(zip.files)) {
    if (!/^ppt\/slides\/slide\d+\.xml$/.test(member)) continue;
    const source = await xml(zip, member, budget);
    const roles = members(source, A, "p").filter((paragraph) =>
      members(paragraph, A, "t").some((node) => Boolean(node.textContent?.trim())),
    ).map((paragraph) => {
      let parent = paragraph.parentNode;
      while (parent && !(parent.nodeType === 1 && (parent as Element).namespaceURI === P && (parent as Element).localName === "sp")) {
        parent = parent.parentNode;
      }
      if (!parent) return "unknown";
      const markers = members(parent as Element, P, "ph");
      if (markers.length !== 1) return "unknown";
      const kind = markers[0].getAttribute("type") || "obj";
      if (kind === "title" || kind === "ctrTitle") return "title";
      return kind === "body" || kind === "obj" ? "body" : "unknown";
    });
    if (roles[0] !== "title" || roles.slice(1).some((role) => role !== "body")) {
      throw new RecordingBrandLayoutRefusal("Use PowerPoint title and body placeholders for editable sample text. Move logos, footer text, and other fixed branding onto the slide layout or master.");
    }
  }
}

const escapeText = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function textParagraph(text: string, points?: number, spacing = 0, center = false, bold = false): string {
  const size = points === undefined ? "" : ` sz="${Math.round(points * 100)}"`;
  const run = size ? `<a:rPr${size}${bold ? ' b="1"' : ""}/>` : "";
  const style = points === undefined ? "" : `<a:pPr${center ? ' algn="ctr"' : ""}><a:lnSpc><a:spcPts val="${layoutLineSpacing(points)}"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="${spacing}"/></a:spcAft><a:defRPr${size}/></a:pPr>`;
  return `<a:p>${style}<a:r>${run}<a:t xml:space="preserve">${escapeText(text)}</a:t></a:r></a:p>`;
}

function editPlaceholder(id: number, placeholder: Placeholder, paragraphs: string[], size?: number): string {
  const body = paragraphs.map((text, index) => textParagraph(text, size, id === 3 && index < paragraphs.length - 1 ? layoutParagraphGap : 0)).join("");
  const index = placeholder.idx ? ` idx="${placeholder.idx}"` : "";
  const format = size === undefined ? "<a:bodyPr/>" : '<a:bodyPr wrap="square"><a:noAutofit/></a:bodyPr>';
  const box = paragraphs.length === 1 && paragraphs[0] === figurePlaceholder ? placeholder.area?.box : placeholder.adjustedBox;
  const position = box && size !== undefined ? transformXml(box) : "";
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${id === 2 ? "Title" : "Body"}"/><p:cNvSpPr/><p:nvPr><p:ph type="${placeholder.type}"${index}/></p:nvPr></p:nvSpPr><p:spPr>${position}</p:spPr><p:txBody>${format}<a:lstStyle/>${body || "<a:p/>"}</p:txBody></p:sp>`;
}

const transformXml = ({ x, y, width, height }: TextRectangle) => `<a:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.round(width)}" cy="${Math.round(height)}"/></a:xfrm>`;

function processDiagram(slide: RecordingBrandSlide, area: LayoutTextArea | undefined): string {
  if (!slide.graphic || !area) throw new RecordingBrandLayoutRefusal("Choose a branded layout with space to render the editable process diagram.");
  const { box } = area;
  const steps = slide.graphic.steps;
  const gap = Math.min(28 * EMU_PER_POINT, box.width / 18);
  const width = (box.width - gap * (steps.length - 1)) / steps.length;
  const height = Math.min(box.height, 125 * EMU_PER_POINT);
  const y = box.y + (box.height - height) / 2;
  const inset = 7 * EMU_PER_POINT;
  return steps.map(({ label, caption }, index) => {
    const id = 4 + index * 2;
    const x = box.x + index * (width + gap);
    const card = { x, y, width, height };
    const text = caption ? [label, caption] : [label];
    const fontSize = fittingSize({ box: card, insets: { left: inset, top: inset, right: inset, bottom: inset }, fontSize: 20 }, text, 13, layoutParagraphGap);
    if (!fontSize) throw new RecordingBrandLayoutRefusal("Shorten the process labels or choose a wider institution layout.");
    const content = text.map((line, position) => textParagraph(line, fontSize, position === 0 && caption ? layoutParagraphGap : 0, true, position === 0)).join("");
    const node = `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Process step ${index + 1}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${transformXml(card)}<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="lt1"/></a:solidFill><a:ln w="12700"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" anchor="ctr" tIns="${inset}" bIns="${inset}" lIns="${inset}" rIns="${inset}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${content}</p:txBody></p:sp>`;
    if (index === steps.length - 1) return node;
    const arrow = { x: x + width + gap * 0.16, y: y + height / 2 - gap / 7, width: gap * 0.68, height: gap * 2 / 7 };
    return node + `<p:sp><p:nvSpPr><p:cNvPr id="${id + 1}" name="Next step"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${transformXml(arrow)}<a:prstGeom prst="rightArrow"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:spPr></p:sp>`;
  }).join("");
}

const slideDocument = (shapes: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${R}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;

function layoutPages(source: LayoutSource, slides: RecordingBrandSlide[], presentationTitle?: string) {
  const { layout } = source;
  const cover = source.cover ?? layout;
  const coverTitle = presentationTitle?.trim() || slides[0].title;
  const firstIsCover = !slides[0].bullets.length && !slides[0].graphic && slides[0].title === coverTitle;
  const [coverSlide] = fitRecordingLayoutSlides([{ title: coverTitle, bullets: [] }], cover.title.area) ?? [];
  const fitted = fitRecordingLayoutSlides(firstIsCover ? slides.slice(1) : slides, layout.title.area, layout.body.area);
  if (!coverSlide || !fitted) throw new RecordingBrandLayoutRefusal("The recording text cannot fit the institution layout at a readable size. Choose a roomier template.");
  const titleShape = (template: CoverLayout, slide: ExportSlide) => editPlaceholder(2, template.title, [slide.title], slide.titleSize);
  let firstDiagram: { path: string; xml: string } | undefined;
  const content = fitted.flatMap((slide) => {
    const title = titleShape(layout, slide);
    const page = { path: layout.path, xml: slideDocument(title + editPlaceholder(3, layout.body, slide.bullets, slide.bodySize)) };
    if (!slide.graphic) return [page];
    const graphic = { path: layout.path, xml: slideDocument(title + processDiagram(slide, layout.body.area)) };
    if (!firstDiagram) {
      firstDiagram = graphic;
      return slide.bullets.length ? [page] : [];
    }
    return slide.bullets.length ? [page, graphic] : [graphic];
  });
  // Reserve the fourth physical slide for the first teaching visual after
  // the cover and two content pages, even if a long body needed pagination.
  if (firstDiagram) content.splice(Math.min(2, content.length), 0, firstDiagram);
  return [{ path: cover.path, xml: slideDocument(titleShape(cover, coverSlide)) }, ...content];
}

export async function fillRecordingTemplateLayout(zip: JSZip, source: LayoutSource, slides: RecordingBrandSlide[], presentationTitle?: string): Promise<Buffer> {
  const { presentation, relations, types, sample } = source;
  const pages = layoutPages(source, slides, presentationTitle);
  const root = presentation.documentElement!;
  let slideList = members(presentation, P, "sldIdLst")[0];
  if (!slideList) {
    slideList = presentation.createElementNS(P, "p:sldIdLst");
    const afterMasters = Array.from(root.childNodes).find((node) => node.nodeType === 1
      && !["sldMasterIdLst", "notesMasterIdLst", "handoutMasterIdLst"].includes((node as Element).localName ?? ""));
    root.insertBefore(slideList, afterMasters ?? null);
  }
  if (sample) {
    for (const slidesId of members(slideList, P, "sldId")) slideList.removeChild(slidesId);
    sample.slideRelation.parentNode?.removeChild(sample.slideRelation);
    for (const part of [sample.slide, sample.notes]) {
      if (!part) continue;
      zip.remove(part);
      zip.remove(relsPath(part));
      for (const override of members(types, CT, "Override")) {
        if (override.getAttribute("PartName") === `/${part}`) override.parentNode?.removeChild(override);
      }
    }
  }
  let counter = 0;
  const relationshipIds = new Set(members(relations, REL, "Relationship").map((relation) => relation.getAttribute("Id")));
  for (const [index, page] of pages.entries()) {
    let member: string;
    let id: string;
    do {
      counter++;
      member = `ppt/slides/slide${counter}.xml`;
      id = `rIdRecordingSlide${counter}`;
    } while (zip.file(member) || zip.file(relsPath(member)) || relationshipIds.has(id));
    const slideId = presentation.createElementNS(P, "p:sldId");
    slideId.setAttribute("id", String(256 + index));
    slideId.setAttributeNS(R, "r:id", id);
    slideList.appendChild(slideId);
    const relationship = relations.createElementNS(REL, "Relationship");
    relationship.setAttribute("Id", id);
    relationship.setAttribute("Type", `${R}/slide`);
    relationship.setAttribute("Target", posix.relative("ppt", member));
    relations.documentElement!.appendChild(relationship);
    const override = types.createElementNS(CT, "Override");
    override.setAttribute("PartName", `/${member}`);
    override.setAttribute("ContentType", `${MIME}.slide+xml`);
    types.documentElement!.appendChild(override);
    zip.file(member, page.xml);
    zip.file(relsPath(member), `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${R}/slideLayout" Target="${posix.relative("ppt/slides", page.path)}"/></Relationships>`);
  }
  zip.file(presentationPath, serialize(presentation));
  zip.file(relsPath(presentationPath), serialize(relations));
  writeRecordingTemplateTypes(zip, types);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 4 } });
}
