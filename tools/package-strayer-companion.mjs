import { readdir, readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";

const directory = new URL("./strayer-companion/", import.meta.url);
const entries = await readdir(directory, { withFileTypes: true });
const zip = new JSZip();
for (const name of entries.filter(entry => entry.isFile()).map(entry => entry.name).sort()) {
  if (!/^[a-z0-9-]+\.(json|html|js)$/.test(name)) throw new Error("Unexpected companion file: " + name);
  const content = await readFile(new URL(name, directory));
  if (content.includes(13)) throw new Error("Use canonical LF bytes in " + name);
  zip.file(name, content, { date: new Date("2000-01-01T00:00:00Z") });
}
await writeFile(new URL("../public/strayer-companion.zip", import.meta.url), await zip.generateAsync({
  type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 }, platform: "UNIX"
}));
