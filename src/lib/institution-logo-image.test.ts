import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { prepareInstitutionLogo } from "./institution-logo-image";
import { institutionLogoSrc, INSTITUTION_LOGO_INPUT_BYTES } from "./institution-logo";

describe("institution logo image validation and thumbnail conversion", () => {
  it("preserves a very wide transparent wordmark's aspect and alpha", async () => {
    const input = Buffer.alloc(1024 * 8 * 4);
    for (let pixel = 0; pixel < 1024 * 8; pixel++) if (pixel % 1024 < 512) input.set([25, 80, 180, 160], pixel * 4);
    const png = await sharp(input, { raw: { width: 1024, height: 8, channels: 4 } }).png().toBuffer();
    const src = await prepareInstitutionLogo(png, "image/png");
    expect(institutionLogoSrc(src)).toBe(src);
    const image = sharp(Buffer.from(src.split(",")[1], "base64"));
    const metadata = await image.metadata();
    expect([metadata.width, metadata.height]).toEqual([128, 1]);
    expect(metadata.hasAlpha).toBe(true);
    const alpha = (await image.stats()).channels.at(-1)!;
    expect(alpha.min).toBe(0); expect(alpha.max).toBeGreaterThan(0);
  });
  it("accepts a valid tiny icon without enlarging it", async () => {
    const png = await sharp({ create: { width: 1, height: 1, channels: 4, background: { r: 100, g: 20, b: 50, alpha: 1 } } }).png().toBuffer();
    const src = await prepareInstitutionLogo(png, "image/png");
    const metadata = await sharp(Buffer.from(src.split(",")[1], "base64")).metadata();
    expect([metadata.width, metadata.height]).toEqual([1, 1]);
  });
  it("supports JPEG and WebP inputs and removes metadata by re-encoding", async () => {
    for (const format of ["jpeg", "webp"] as const) {
      const bytes = await sharp({ create: { width: 64, height: 32, channels: 3, background: "red" } })[format]().toBuffer();
      const src = await prepareInstitutionLogo(bytes, `image/${format}`);
      expect(institutionLogoSrc(src)).toBe(src);
      expect((await sharp(Buffer.from(src.split(",")[1], "base64")).metadata()).format).toBe("webp");
    }
  });
  it("refuses fake signatures, mismatched MIME, oversized input and completely invisible logos", async () => {
    const png = await sharp({ create: { width: 16, height: 16, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    await expect(prepareInstitutionLogo(png, "image/jpeg")).rejects.toThrow(/matching file type/);
    await expect(prepareInstitutionLogo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), "image/png")).rejects.toThrow();
    await expect(prepareInstitutionLogo(Buffer.alloc(INSTITUTION_LOGO_INPUT_BYTES + 1), "image/png")).rejects.toThrow(/1 MB/);
    await expect(prepareInstitutionLogo(png, "image/png")).rejects.toThrow(/fully transparent/);
  });
  it.each(["https://school.example/logo.png", "data:image/svg+xml,<svg/>", "data:image/webp;base64,AAAA", null, undefined])("never renders unsafe or unknown logo source %j", src => {
    expect(institutionLogoSrc(src)).toBeNull();
  });
});
