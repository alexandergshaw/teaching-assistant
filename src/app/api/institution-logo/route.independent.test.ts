import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { institutionLogoSrc } from "@/lib/institution-logo";
import { InstitutionLogoConflict, saveInstitutionLogo } from "@/lib/institution-logo-storage";
import { DELETE, PUT } from "./route";

const auth = vi.hoisted(() => ({ owner: "owner-a" as string | null }));
vi.mock("@/lib/supabase/auth", () => ({ requireUser: async () => auth.owner ? { id: auth.owner } : null }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => ({ isolated: true }) }));
vi.mock("@/lib/institution-logo-storage", async original => ({ ...await original<typeof import("@/lib/institution-logo-storage")>(), saveInstitutionLogo: vi.fn() }));
const save = vi.mocked(saveInstitutionLogo);
const createdAt = "2026-12-01T00:00:00.000Z";
const headers = { "x-directory-owner": "owner-a", "x-institution-acronym": "SCHOOL", "x-profile-created-at": createdAt, "x-logo-revision": "4", "content-type": "image/png" };
const request = (method: string, body?: ArrayBuffer, extra: Record<string, string> = {}) => new Request("https://teaching-assistant-pi.vercel.app/api/institution-logo", { method, body, headers: { ...headers, ...extra } });

beforeEach(() => { auth.owner = "owner-a"; save.mockReset(); });
describe("independent institution logo upload API", () => {
  it("processes real image bytes and saves only the authenticated owner's explicit institution revision", async () => {
    const png = await sharp({ create: { width: 256, height: 128, channels: 4, background: { r: 200, g: 30, b: 70, alpha: 1 } } }).png().toBuffer();
    save.mockImplementation(async (_db, _owner, target, source) => ({ logoSrc: source, logoRevision: target.revision + 1 }));
    const response = await PUT(request("PUT", new Uint8Array(png).buffer));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const result = await response.json();
    expect(result).toMatchObject({ ownerId: "owner-a", acronym: "SCHOOL", createdAt, logoRevision: 5 });
    expect(institutionLogoSrc(result.logoSrc)).toBe(result.logoSrc);
    expect(save.mock.calls[0].slice(1, 3)).toEqual(["owner-a", { acronym: "SCHOOL", createdAt, revision: 4 }]);
  });
  it("blocks signed-out and changed-account requests before accepting upload or removal", async () => {
    for (const owner of [null, "owner-b"]) {
      auth.owner = owner;
      expect((await PUT(request("PUT", new ArrayBuffer(8)))).status).toBe(401);
      expect((await DELETE(request("DELETE"))).status).toBe(401);
    }
    expect(save).not.toHaveBeenCalled();
  });
  it("preserves the old logo on oversized, active-content or malformed-revision requests", async () => {
    expect((await PUT(request("PUT", new ArrayBuffer(1048577)))).status).toBe(400);
    const svg = new TextEncoder().encode("<svg onload='alert(1)'/>").buffer;
    expect((await PUT(request("PUT", svg, { "content-type": "image/svg+xml" }))).status).toBe(400);
    expect((await DELETE(request("DELETE", undefined, { "x-logo-revision": "stale" }))).status).toBe(400);
    expect(save).not.toHaveBeenCalled();
  });
  it("clears only the requested owner target and surfaces competing revision conflicts", async () => {
    save.mockResolvedValueOnce({ logoSrc: null, logoRevision: 5 });
    const response = await DELETE(request("DELETE"));
    expect(response.status).toBe(200);
    expect(save.mock.calls[0].slice(1)).toEqual(["owner-a", { acronym: "SCHOOL", createdAt, revision: 4 }, null]);
    save.mockRejectedValueOnce(new InstitutionLogoConflict());
    expect((await DELETE(request("DELETE"))).status).toBe(409);
  });
});
