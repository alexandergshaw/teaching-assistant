import { DOMParser, type Document, type Element } from "@xmldom/xmldom";
import { inspectLargeZipDirectory } from "@/lib/grade/recoverable-zip-directory";
import { streamLargeZipMember } from "@/lib/grade/stream-large-zip-member";
import { OFFICE_MAX_ARCHIVE_DECLARED_BYTES, OFFICE_MAX_ENTRIES, ZIP_MAX_MEMBER_DECLARED_BYTES } from "@/lib/zip-caps";

const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const elements = (node: Document | Element, namespace: string, local: string) => Array.from(node.getElementsByTagNameNS(namespace, local));
const num = (node: Element | undefined, key: string) => Number(node?.getAttribute(key));
const error = "This PowerPoint could not be previewed.";
type Rect = { x: number; y: number; w: number; h: number };
export type SlideShape = Rect & { geometry: string; fill: string; stroke: string; text: string[]; font: number; color: string; image?: Blob; alt?: string; align: "start" | "center" | "end" };
export type ArchiveSlide = { title: string; background: string; shapes: SlideShape[]; omitted: boolean };
type Relationship = { type: string; path: string };

function relative(part: string, target: string) {
  const url = new URL(target, "https://package.invalid/" + part);
  return url.origin === "https://package.invalid" ? decodeURIComponent(url.pathname.slice(1)) : "";
}

function rect(shape?: Element): Rect | undefined {
  if (!shape) return;
  const xfrm = elements(shape, A, "xfrm")[0];
  if (!xfrm) return;
  const off = elements(xfrm, A, "off")[0], ext = elements(xfrm, A, "ext")[0];
  if (!off || !ext) return;
  return { x: num(off, "x"), y: num(off, "y"), w: num(ext, "cx"), h: num(ext, "cy") };
}

function color(parent: Element | undefined, palette: Map<string, string>, fallback: string) {
  if (!parent) return fallback;
  const direct = elements(parent, A, "srgbClr")[0]?.getAttribute("val");
  const scheme = elements(parent, A, "schemeClr")[0]?.getAttribute("val");
  return direct && /^[0-9a-f]{6}$/i.test(direct) ? "#" + direct : palette.get(scheme ?? "") ?? fallback;
}

export async function openArchiveSlides(blob: Blob, signal: AbortSignal) {
  const inventory = await inspectLargeZipDirectory(blob);
  if (!inventory.ok || inventory.entryCount > OFFICE_MAX_ENTRIES ||
      inventory.members.some(m => m.declaredBytes > ZIP_MAX_MEMBER_DECLARED_BYTES) ||
      inventory.members.reduce((sum, m) => sum + m.declaredBytes, 0) > OFFICE_MAX_ARCHIVE_DECLARED_BYTES) throw new Error(error);
  const entries = new Map(inventory.members.map(member => [member.path, member]));
  const read = async (path: string, type: string) => {
    const member = entries.get(path);
    if (!member) throw new Error(error);
    const chunks: BlobPart[] = [];
    const result = await streamLargeZipMember(blob, member, {
      async write(chunk) { chunks.push(chunk.slice().buffer); }, async commit() {}, async abort() { chunks.length = 0; },
    }, signal);
    if (!result.ok) throw new Error(error);
    return new Blob(chunks, { type });
  };
  const documents = new Map<string, Promise<Document>>();
  const xml = (path: string) => {
    let doc = documents.get(path);
    if (!doc) {
      doc = read(path, "application/xml").then(async data => {
        const value = await data.text();
        if (/<!DOCTYPE/i.test(value)) throw new Error(error);
        return new DOMParser({ onError: () => { throw new Error(error); } }).parseFromString(value, "application/xml");
      });
      documents.set(path, doc);
    }
    return doc;
  };
  const relationships = async (path: string) => {
    const relPath = path.replace(/([^/]+)$/, "_rels/$1.rels");
    const rels = new Map<string, Relationship>();
    if (!entries.has(relPath)) return rels;
    for (const rel of elements(await xml(relPath), REL, "Relationship")) {
      if (rel.getAttribute("TargetMode") === "External") continue;
      const target = relative(path, rel.getAttribute("Target") ?? "");
      if (target && entries.has(target)) rels.set(rel.getAttribute("Id") ?? "", { path: target, type: rel.getAttribute("Type") ?? "" });
    }
    return rels;
  };
  const presentation = "ppt/presentation.xml", doc = await xml(presentation), rels = await relationships(presentation);
  const size = elements(doc, P, "sldSz")[0];
  const width = num(size, "cx"), height = num(size, "cy");
  const paths = elements(doc, P, "sldId").map(id => rels.get(id.getAttributeNS(R, "id") ?? "")?.path);
  if (!paths.length || paths.some(path => !path) || !(width > 0 && height > 0)) throw new Error(error);

  const readSlide = async (index: number): Promise<ArchiveSlide> => {
    const path = paths[index]; if (!path) throw new Error(error);
    const slide = await xml(path), local = await relationships(path);
    const layoutPath = [...local.values()].find(rel => rel.type.endsWith("/slideLayout"))?.path;
    const layout = layoutPath ? await xml(layoutPath) : undefined;
    const masterPath = layoutPath && [...(await relationships(layoutPath)).values()].find(rel => rel.type.endsWith("/slideMaster"))?.path;
    const master = masterPath ? await xml(masterPath) : undefined;
    const themePath = masterPath && [...(await relationships(masterPath)).values()].find(rel => rel.type.endsWith("/theme"))?.path;
    const palette = new Map([["tx1", "#111111"], ["bg1", "#ffffff"], ["lt1", "#ffffff"], ["dk1", "#111111"]]);
    if (themePath) {
      const scheme = elements(await xml(themePath), A, "clrScheme")[0];
      for (const child of Array.from(scheme?.childNodes ?? [])) {
        if (child.nodeType !== 1) continue;
        const value = child as Element;
        const rgb = elements(value, A, "srgbClr")[0]?.getAttribute("val") ?? elements(value, A, "sysClr")[0]?.getAttribute("lastClr");
        if (rgb && /^[a-f0-9]{6}$/i.test(rgb)) palette.set(value.localName ?? "", "#" + rgb);
      }
    }
    const shapes: SlideShape[] = [];
    let title = "", omitted = false;
    const layers: [Document, string, boolean][] = [];
    if (master && masterPath && slide.documentElement?.getAttribute("showMasterSp") !== "0") layers.push([master, masterPath, true]);
    if (layout && layoutPath) layers.push([layout, layoutPath, true]);
    layers.push([slide, path, false]);
    let background = "#ffffff";
    for (const [layer, part, inherited] of layers) {
      background = color(elements(layer, P, "bg")[0], palette, background);
      const linked = await relationships(part), tree = elements(layer, P, "spTree")[0];
      for (const child of Array.from(tree?.childNodes ?? [])) {
        if (child.nodeType !== 1) continue;
        const shape = child as Element;
        if (!["sp", "pic"].includes(shape.localName ?? "")) {
          if (["grpSp", "graphicFrame", "cxnSp"].includes(shape.localName ?? "")) omitted = true;
          continue;
        }
        const ph = elements(shape, P, "ph")[0];
        if (inherited && ph) continue;
        const match = (layer?: Document) => layer && elements(layer, P, "sp").find(other => {
          const candidate = elements(other, P, "ph")[0];
          return ph && candidate && (ph.hasAttribute("idx") ? ph.getAttribute("idx") === candidate.getAttribute("idx") : ph.getAttribute("type") === candidate.getAttribute("type"));
        });
        const bounds = rect(shape) ?? rect(match(layout)) ?? rect(match(master));
        if (!bounds) { omitted = true; continue; }
        const text = elements(shape, A, "p").map(p => elements(p, A, "t").map(t => t.textContent).join("")).filter(Boolean);
        if (!inherited && text.length && (!title || /^(title|ctrTitle)$/.test(ph?.getAttribute("type") ?? ""))) title = text[0];
        const spPr = elements(shape, P, "spPr")[0], rPr = elements(shape, A, "rPr")[0] ?? elements(shape, A, "defRPr")[0];
        const fill = Array.from(spPr?.childNodes ?? []).find(n => n.nodeType === 1 && (n as Element).localName === "solidFill") as Element | undefined;
        const isTitle = /title/i.test(ph?.getAttribute("type") ?? "");
        const align = elements(shape, A, "pPr")[0]?.getAttribute("algn");
        const model: SlideShape = { ...bounds, geometry: spPr ? elements(spPr, A, "prstGeom")[0]?.getAttribute("prst") ?? "rect" : "rect",
          fill: color(fill, palette, "none"), stroke: color(spPr && elements(spPr, A, "ln")[0], palette, "none"), text,
          font: (num(rPr, "sz") / 100 || (isTitle ? 32 : 18)) * 12700,
          color: color(rPr, palette, "#111111"), align: align === "ctr" ? "center" : align === "r" ? "end" : "start",
        };
        if (shape.localName === "pic") {
          const target = linked.get(elements(shape, A, "blip")[0]?.getAttributeNS(R, "embed") ?? "")?.path;
          const ext = target?.split(".").at(-1)?.toLowerCase();
          if (!target || !ext || !["jpg", "jpeg", "png", "gif", "webp"].includes(ext)) { omitted = true; continue; }
          model.image = await read(target, "image/" + (ext === "jpg" ? "jpeg" : ext));
          model.alt = elements(shape, P, "cNvPr")[0]?.getAttribute("descr") || "Embedded slide image";
        }
        shapes.push(model);
      }
    }
    return { title: title || `Slide ${index + 1}`, background, shapes, omitted };
  };
  return { count: paths.length, width, height, readSlide };
}
