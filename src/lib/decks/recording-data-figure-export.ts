import JSZip from "jszip";
import { DOMParser, XMLSerializer, type Document, type Element } from "@xmldom/xmldom";
import { figurePlaceholder } from "./recording-data-figure";

const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const elements = (node: Document | Element, ns: string, name: string) => Array.from(node.getElementsByTagNameNS(ns, name));
const serialize = (document: Document) => new XMLSerializer().serializeToString(document);
const parse = (xml: string) => new DOMParser().parseFromString(xml, "application/xml");

/** Replace the generated body placeholder, preserving the actual slide master, page order and body bounds. */
export async function embedRecordingDataFigure(bytes: ArrayBuffer, jpeg: string, description: string, ratio: number) {
  if (!(ratio > 0) || !Number.isFinite(ratio)) throw new Error("The source chart dimensions could not be read.");
  const zip = await JSZip.loadAsync(bytes);
  const read = async (name: string) => {
    const value = await zip.file(name)?.async("string");
    if (!value) throw new Error("The chart slide is missing a PowerPoint package part.");
    return parse(value);
  };
  for (const path of Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))) {
    const doc = await read(path);
    const shape = elements(doc, P, "sp").find(item => elements(item, A, "t").map(node => node.textContent).join("") === figurePlaceholder);
    if (!shape) continue;
    const transform = elements(shape, A, "xfrm")[0];
    const off = transform && elements(transform, A, "off")[0];
    const ext = transform && elements(transform, A, "ext")[0];
    const width = Number(ext?.getAttribute("cx")), height = Number(ext?.getAttribute("cy"));
    if (!off || !(width > 0 && height > 0)) throw new Error("The template has no usable source-chart area.");
    const w = Math.round(Math.min(width, height * ratio)), h = Math.round(w / ratio);
    const x = Math.round(Number(off.getAttribute("x")) + (width - w) / 2);
    const y = Math.round(Number(off.getAttribute("y")) + (height - h) / 2);
    const relPath = path.replace("/slides/", "/slides/_rels/") + ".rels";
    const rels = await read(relPath);
    let index = 1;
    while (zip.file(`ppt/media/recording-figure${index}.jpeg`) || elements(rels, REL, "Relationship").some(item => item.getAttribute("Id") === `rIdSourceFigure${index}`)) index++;
    const media = `recording-figure${index}.jpeg`, id = `rIdSourceFigure${index}`;
    const rel = rels.createElementNS(REL, "Relationship");
    rel.setAttribute("Id", id); rel.setAttribute("Type", R + "/image"); rel.setAttribute("Target", "../media/" + media);
    rels.documentElement!.appendChild(rel);
    const picture = parse(`<p:pic xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${R}"><p:nvPicPr><p:cNvPr id="1" name="Chart from the recording"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`).documentElement!;
    const props = elements(picture, P, "cNvPr")[0];
    props.setAttribute("id", elements(shape, P, "cNvPr")[0].getAttribute("id")!);
    props.setAttribute("descr", description);
    shape.parentNode!.replaceChild(doc.importNode(picture, true), shape);
    const types = await read("[Content_Types].xml");
    const override = types.createElementNS(CT, "Override");
    override.setAttribute("PartName", "/ppt/media/" + media); override.setAttribute("ContentType", "image/jpeg");
    types.documentElement!.appendChild(override);
    zip.file(path, serialize(doc)); zip.file(relPath, serialize(rels)); zip.file("[Content_Types].xml", serialize(types));
    zip.file("ppt/media/" + media, jpeg, { base64: true });
    return zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
  }
  throw new Error("The source chart could not be placed on its PowerPoint slide.");
}
