import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { prepareInstitutionLogo } from "./institution-logo-image";
import { InstitutionLogoConflict, saveInstitutionLogo } from "./institution-logo-storage";
import { institutionLogoSrc } from "./institution-logo";

const createdAt = "2026-12-01T00:00:00.000Z";
const logo = "data:image/webp;base64,UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoBAAEAAUAmJaACdLoB+AADsAD+9Bi3/q0PlofLQ/hIf+Uq8FjdmwAA";
type Row = { user_id: string; acronym: string; created_at: string; logo_src: string | null; logo_revision: number; full_name: string };
function database() {
  const rows: Row[] = [
    { user_id: "owner-a", acronym: "SCHOOL", created_at: createdAt, logo_src: null, logo_revision: 0, full_name: "Alpha" },
    { user_id: "owner-b", acronym: "SCHOOL", created_at: createdAt, logo_src: null, logo_revision: 0, full_name: "Beta" },
    { user_id: "owner-a", acronym: "SECOND", created_at: createdAt, logo_src: null, logo_revision: 0, full_name: "Second" },
  ];
  let writes = 0, calls = 0;
  const db = { from(table: string) {
    expect(table).toBe("institution_directory_profiles"); calls++;
    let values: Partial<Row> = {};
    const filters: [keyof Row, unknown][] = [];
    const query = {
      update(value: Partial<Row>) { values = value; return query; },
      eq(key: keyof Row, value: unknown) { filters.push([key, value]); return query; },
      select(columns: string) { expect(columns).toBe("logo_src,logo_revision"); return query; },
      async maybeSingle() {
        expect(filters.map(([key]) => key)).toEqual(["user_id", "acronym", "created_at", "logo_revision"]);
        const row = rows.find(candidate => filters.every(([key, value]) => candidate[key] === value));
        if (!row) return { data: null, error: null };
        Object.assign(row, values); writes++;
        return { data: { logo_src: row.logo_src, logo_revision: row.logo_revision }, error: null };
      },
    };
    return query;
  } } as unknown as Parameters<typeof saveInstitutionLogo>[0];
  return { db, rows, writes: () => writes, calls: () => calls };
}

describe("independent uploaded institution logo verification", () => {
  it("decodes real raster input into a small WebP, preserving transparency and stripping source metadata", async () => {
    const input = await sharp({ create: { width: 400, height: 200, channels: 4, background: { r: 20, g: 80, b: 180, alpha: 0.5 } } })
      .withMetadata({ exif: { IFD0: { Artist: "Private source metadata" } } }).png().toBuffer();
    const source = await prepareInstitutionLogo(input, "image/png");
    expect(institutionLogoSrc(source)).toBe(source);
    const output = Buffer.from(source.split(",")[1], "base64");
    const metadata = await sharp(output).metadata();
    expect(metadata).toMatchObject({ format: "webp", width: 128, height: 64, hasAlpha: true });
    expect(metadata.exif).toBeUndefined();
    expect(output.length).toBeLessThanOrEqual(32768);
  });
  it("refuses deceptive types, active formats, oversized or truncated uploads and invisible logos", async () => {
    const png = await sharp({ create: { width: 32, height: 32, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 1 } } }).png().toBuffer();
    await expect(prepareInstitutionLogo(png, "image/jpeg")).rejects.toThrow();
    await expect(prepareInstitutionLogo(Buffer.from("<svg onload='alert(1)'/>"), "image/svg+xml")).rejects.toThrow();
    await expect(prepareInstitutionLogo(new Uint8Array(1048577), "image/png")).rejects.toThrow();
    await expect(prepareInstitutionLogo(png.subarray(0, 16), "image/png")).rejects.toThrow();
    const transparent = await sharp({ create: { width: 32, height: 32, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    await expect(prepareInstitutionLogo(transparent, "image/png")).rejects.toThrow(/transparent/);
  });
  it("uploads, replaces and clears only the exact owned institution and rejects stale revisions", async () => {
    const fixture = database();
    const target = { acronym: " school ", createdAt, revision: 0 };
    expect(await saveInstitutionLogo(fixture.db, "owner-a", target, logo)).toEqual({ logoSrc: logo, logoRevision: 1 });
    expect(fixture.rows[0]).toMatchObject({ full_name: "Alpha", logo_src: logo, logo_revision: 1 });
    expect(fixture.rows.slice(1).every(row => row.logo_src === null && row.logo_revision === 0)).toBe(true);
    await expect(saveInstitutionLogo(fixture.db, "owner-a", target, null)).rejects.toBeInstanceOf(InstitutionLogoConflict);
    await expect(saveInstitutionLogo(fixture.db, "owner-b", { ...target, acronym: "SECOND" }, logo)).rejects.toBeInstanceOf(InstitutionLogoConflict);
    await expect(saveInstitutionLogo(fixture.db, "owner-a", { ...target, createdAt: "2026-11-01T00:00:00.000Z", revision: 1 }, logo)).rejects.toBeInstanceOf(InstitutionLogoConflict);
    expect(fixture.writes()).toBe(1);
    expect(await saveInstitutionLogo(fixture.db, "owner-a", { ...target, revision: 1 }, null)).toEqual({ logoSrc: null, logoRevision: 2 });
    expect(fixture.rows[0].full_name).toBe("Alpha");
  });
  it("has one CAS winner under concurrent uploads and rejects invalid targets before database access", async () => {
    const fixture = database();
    const target = { acronym: "SCHOOL", createdAt, revision: 0 };
    const outcomes = await Promise.allSettled([saveInstitutionLogo(fixture.db, "owner-a", target, logo), saveInstitutionLogo(fixture.db, "owner-a", target, null)]);
    expect(outcomes.map(outcome => outcome.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(fixture.writes()).toBe(1);
    const calls = fixture.calls();
    for (const invalid of [{ ...target, revision: -1 }, { ...target, createdAt: "invalid" }, { ...target, acronym: "../SCHOOL" }]) {
      await expect(saveInstitutionLogo(fixture.db, "owner-a", invalid, logo)).rejects.toThrow();
    }
    for (const invalid of ["https://private.test/logo.png", "data:image/svg+xml,<svg/>"]) await expect(saveInstitutionLogo(fixture.db, "owner-a", target, invalid)).rejects.toThrow();
    expect(fixture.calls()).toBe(calls);
  });
});
