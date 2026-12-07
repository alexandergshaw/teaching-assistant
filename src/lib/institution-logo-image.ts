import "server-only";
import sharp from "sharp";
import { INSTITUTION_LOGO_INPUT_BYTES, INSTITUTION_LOGO_OUTPUT_BYTES, institutionLogoSrc } from "./institution-logo";

export async function prepareInstitutionLogo(bytes: Uint8Array, mimeType: string): Promise<string> {
  if (!bytes.length || bytes.length > INSTITUTION_LOGO_INPUT_BYTES) throw new Error("Choose an image no larger than 1 MB.");
  const signature = Buffer.from(bytes);
  const format = signature.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? "png"
    : signature[0] === 255 && signature[1] === 216 && signature[2] === 255 ? "jpeg"
      : signature.toString("ascii", 0, 4) === "RIFF" && signature.toString("ascii", 8, 12) === "WEBP" ? "webp" : null;
  if (!format || mimeType !== `image/${format}`) throw new Error("Choose a PNG, JPEG or WebP image with a matching file type.");
  const image = sharp(signature, { limitInputPixels: 16_777_216, animated: false, failOn: "warning" });
  const meta = await image.metadata();
  const width = meta.width || 0, height = meta.height || 0;
  if (meta.format !== format || (meta.pages || 1) !== 1 || width < 1 || height < 1 || width * height > 16_777_216) throw new Error("Use one still raster image with at most 16 million pixels.");
  if (meta.hasAlpha) {
    const stats = await image.stats();
    if (stats.channels.at(-1)?.max === 0) throw new Error("The image is fully transparent. Choose a visible logo.");
  }
  const output = await image.rotate().resize(128, 128, { fit: "inside", withoutEnlargement: true }).webp({ quality: 85, alphaQuality: 100 }).toBuffer();
  if (output.length > INSTITUTION_LOGO_OUTPUT_BYTES) throw new Error("The logo is too complex for a small thumbnail. Choose a simpler image.");
  const src = `data:image/webp;base64,${output.toString("base64")}`;
  if (!institutionLogoSrc(src)) throw new Error("The logo could not be converted safely.");
  return src;
}
