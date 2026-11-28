import "server-only";
import type JSZip from "jszip";
import { DOMParser, XMLSerializer, type Document, type Element } from "@xmldom/xmldom";
import { posix } from "node:path";
import { createZipBudget, readOfficeMember } from "@/lib/zip-caps";

const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const main = "ppt/presentation.xml";
const rels = (part: string) => posix.join(posix.dirname(part), "_rels", `${posix.basename(part)}.rels`);
const nodes = (doc: Document | Element, ns: string, name: string) => Array.from(doc.getElementsByTagNameNS(ns, name));
const fail = () => { throw new Error("Unsupported PowerPoint template gallery graph."); };

/** A gallery is rebuilt from an allowlisted native-design graph. Example slides,
 * their notes, charts, attachments and orphan assets never enter the output. */
export async function prepareRecordingTemplateGallery(zip: JSZip): Promise<Buffer | undefined> {
  const budget = createZipBudget();
  const cache = new Map<string, Document>();
  async function read(part: string) {
    if (cache.has(part)) return cache.get(part)!;
    const file = zip.file(part);
    if (!file) return fail();
    const value = (await readOfficeMember(file, part, budget)).toString("utf8").replace(/^\uFEFF/, "");
    if (/<!DOCTYPE|<!ENTITY/i.test(value)) return fail();
    const doc = new DOMParser({ onError: fail }).parseFromString(value, "application/xml");
    cache.set(part, doc);
    return doc;
  }
  function target(relation: Element, part: string, kind: string, pattern: RegExp) {
    const raw = relation.getAttribute("Target");
    if (relation.getAttribute("Type") !== `${R}/${kind}` || relation.hasAttribute("TargetMode") || !raw || /[\\%#?]/.test(raw)) return fail();
    const path = raw.startsWith("/") ? raw.slice(1) : posix.join(posix.dirname(part), raw);
    if (!pattern.test(path) || !zip.file(path)) return fail();
    return path;
  }
  async function relationships(part: string) {
    const doc = await read(rels(part));
    if (doc.documentElement?.namespaceURI !== REL || doc.documentElement.localName !== "Relationships") return fail();
    const list = nodes(doc, REL, "Relationship");
    const ids = list.map(n => n.getAttribute("Id"));
    if (ids.some(id => !id) || new Set(ids).size !== ids.length) return fail();
    return list;
  }
  const presentation = await read(main);
  const slideIds = nodes(presentation, P, "sldId");
  // Up to twelve slides belong to the existing strict fixed-template path.
  if (slideIds.length <= 12) return;
  const relations = await relationships(main);
  const byId = (id: string) => relations.find(n => n.getAttribute("Id") === id) ?? fail();
  const masterPaths = nodes(presentation, P, "sldMasterId").map(n => target(byId(n.getAttributeNS(R, "id") ?? ""), main, "slideMaster", /^ppt\/slideMasters\/slideMaster\d+\.xml$/));
  if (!masterPaths.length || new Set(masterPaths).size !== masterPaths.length) return fail();
  const layouts = new Map<string, string>();
  for (const master of masterPaths) {
    const source = await read(master);
    const related = await relationships(master);
    for (const id of nodes(source, P, "sldLayoutId")) {
      const relation = related.find(n => n.getAttribute("Id") === id.getAttributeNS(R, "id")) ?? fail();
      const layout = target(relation, master, "slideLayout", /^ppt\/slideLayouts\/slideLayout\d+\.xml$/);
      const reverse = (await relationships(layout)).filter(n => n.getAttribute("Type") === `${R}/slideMaster`);
      if (reverse.length !== 1 || target(reverse[0], layout, "slideMaster", /^ppt\/slideMasters\/slideMaster\d+\.xml$/) !== master || layouts.has(layout)) return fail();
      layouts.set(layout, master);
    }
  }
  const samples = slideIds.map(n => target(byId(n.getAttributeNS(R, "id") ?? ""), main, "slide", /^ppt\/slides\/slide\d+\.xml$/));
  const physical = Object.keys(zip.files).filter(n => /^ppt\/slides\/[^/]+\.xml$/i.test(n));
  if (new Set(samples).size !== samples.length || physical.length !== samples.length || physical.some(n => !samples.includes(n))) return fail();
  for (const sample of samples) {
    const attached = (await relationships(sample)).filter(n => n.getAttribute("Type") === `${R}/slideLayout`);
    if (attached.length !== 1 || !layouts.has(target(attached[0], sample, "slideLayout", /^ppt\/slideLayouts\/slideLayout\d+\.xml$/))) return fail();
  }
  const contentLayouts: string[] = [];
  for (const layout of layouts.keys()) {
    if (nodes(await read(layout), P, "cSld")[0]?.getAttribute("name") === "Title and Content") contentLayouts.push(layout);
  }
  // Ordinary editable sample decks retain their established positional fill.
  if (!contentLayouts.length) return;
  if (contentLayouts.length !== 1) return fail();
  // Verify every original byte before JSZip can re-emit an untouched member.
  const verifyBudget = createZipBudget();
  for (const file of Object.values(zip.files)) if (!file.dir) await readOfficeMember(file, file.name, verifyBudget);
  const allowed: Record<string, RegExp> = {
    slideMaster: /^ppt\/slideMasters\/slideMaster\d+\.xml$/,
    slideLayout: /^ppt\/slideLayouts\/slideLayout\d+\.xml$/,
    theme: /^ppt\/(?:slideMasters\/)?theme\/theme\d+\.xml$/,
    image: /^ppt\/media\/[^/]+\.(?:png|jpe?g|gif|bmp|tiff?|emf|wmf|svg)$/i,
    font: /^ppt\/fonts\/[^/]+\.(?:fntdata|odttf)$/i,
    tableStyles: /^ppt\/tableStyles\.xml$/,
  };
  const retained = new Set([main, "[Content_Types].xml", "_rels/.rels"]);
  async function retain(part: string) {
    if (retained.has(rels(part))) return;
    retained.add(part);
    if (!zip.file(rels(part))) return;
    const list = await relationships(part);
    const doc = cache.get(rels(part))!;
    retained.add(rels(part));
    for (const relation of list) {
      const kind = (relation.getAttribute("Type") ?? "").slice(R.length + 1);
      if (part === main && !["slideMaster", "theme", "font", "tableStyles"].includes(kind)) {
        relation.parentNode?.removeChild(relation);
        continue;
      }
      if (!allowed[kind]) return fail();
      const path = target(relation, part, kind, allowed[kind]);
      if (kind === "slideMaster" && !masterPaths.includes(path) || kind === "slideLayout" && !layouts.has(path)) return fail();
      await retain(path);
    }
    zip.file(rels(part), new XMLSerializer().serializeToString(doc));
  }
  await retain(main);
  for (const child of Array.from(presentation.documentElement!.childNodes)) {
    if (child.nodeType === 1 && !["sldMasterIdLst", "sldSz", "embeddedFontLst", "defaultTextStyle"].includes((child as Element).localName ?? "")) presentation.documentElement!.removeChild(child);
  }
  zip.file(main, new XMLSerializer().serializeToString(presentation));
  zip.file("_rels/.rels", `<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="ppt/presentation.xml"/></Relationships>`);
  const types = await read("[Content_Types].xml");
  for (const node of nodes(types, CT, "Override")) if (!retained.has((node.getAttribute("PartName") ?? "").slice(1))) node.parentNode?.removeChild(node);
  zip.file("[Content_Types].xml", new XMLSerializer().serializeToString(types));
  for (const [name, file] of Object.entries(zip.files)) if (!file.dir && !retained.has(name)) zip.remove(name);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
