export const INSTITUTION_LOGO_INPUT_BYTES = 1_048_576;
export const INSTITUTION_LOGO_OUTPUT_BYTES = 32_768;
export const INSTITUTION_LOGO_SRC_LENGTH = 44_000;

/** Display only bounded canonical server-produced raster thumbnails, never URLs or SVG. */
export function institutionLogoSrc(value: unknown): string | null {
  if (typeof value !== "string" || value.length > INSTITUTION_LOGO_SRC_LENGTH) return null;
  const match = /^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[1].length % 4 !== 0 || match[1].length < 16 || match[1].length * 3 / 4 > INSTITUTION_LOGO_OUTPUT_BYTES + 2) return null;
  try {
    const bytes = atob(match[1]);
    if (bytes.length > INSTITUTION_LOGO_OUTPUT_BYTES || bytes.slice(0, 4) !== "RIFF" || bytes.slice(8, 12) !== "WEBP") return null;
    return value;
  } catch { return null; }
}
