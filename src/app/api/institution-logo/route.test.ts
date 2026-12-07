import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
const mocks = vi.hoisted(() => ({ user: vi.fn(), client: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/supabase/auth", () => ({ requireUser: mocks.user }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: mocks.client }));
vi.mock("@/lib/institution-logo-storage", async original => ({ ...await original<typeof import("@/lib/institution-logo-storage")>(), saveInstitutionLogo: mocks.save }));
import { DELETE, PUT } from "./route";
import { InstitutionLogoConflict } from "@/lib/institution-logo-storage";
import { institutionLogoSrc } from "@/lib/institution-logo";
const db = {};
const target = { acronym: "SCHOOL", createdAt: "2026-12-06T00:00:00.000Z", revision: 2 };
function request(body?: Uint8Array, owner = "account-a") {
  return new Request("https://app.test/api/institution-logo", { method: body ? "PUT" : "DELETE", headers: {
    "x-directory-owner": owner, "x-institution-acronym": target.acronym, "x-profile-created-at": target.createdAt,
    "x-logo-revision": "2", "content-type": "image/png",
  }, ...(body ? { body: Buffer.from(body) } : {}) });
}
beforeEach(() => {
  vi.resetAllMocks(); mocks.user.mockResolvedValue({ id: "account-a" }); mocks.client.mockReturnValue(db);
  mocks.save.mockImplementation(async (_db, _owner, _target, logoSrc) => ({ logoSrc, logoRevision: 3 }));
});
describe("owner-scoped institution logo route", () => {
  it("decodes and normalizes a real file before a generation/revision scoped update", async () => {
    const png = await sharp({ create: { width: 80, height: 40, channels: 4, background: { r: 20, g: 50, b: 80, alpha: 0.8 } } }).png().toBuffer();
    const response = await PUT(request(png)); expect(response.status).toBe(200);
    const result = await response.json(); expect(institutionLogoSrc(result.logoSrc)).toBe(result.logoSrc);
    expect(result.ownerId).toBe("account-a"); expect(result.createdAt).toBe(target.createdAt);
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(db, "account-a", target, result.logoSrc);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("removes only the explicitly named profile generation and expected logo revision", async () => {
    expect((await DELETE(request())).status).toBe(200);
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(db, "account-a", target, null);
  });
  it("refuses account changes and invalid image bytes before database mutation", async () => {
    expect((await PUT(request(new Uint8Array([1, 2, 3]), "account-b"))).status).toBe(401);
    expect((await PUT(request(new Uint8Array([1, 2, 3])))).status).toBe(400);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("returns conflict for a changed or recreated profile without claiming success", async () => {
    mocks.save.mockRejectedValue(new InstitutionLogoConflict());
    expect((await DELETE(request())).status).toBe(409);
  });
});
