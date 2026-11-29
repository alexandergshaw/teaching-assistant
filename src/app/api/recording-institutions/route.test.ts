import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser, SERVICE_UNAVAILABLE_MESSAGE } from "@/lib/supabase/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { GET } from "./route";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/auth", async (original) => ({ ...await original<typeof import("@/lib/supabase/auth")>(), requireUser: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));

const account = "instructor-a";
const otherAccount = "instructor-b";
const query = { from: vi.fn(), select: vi.fn(), eq: vi.fn(), order: vi.fn(), range: vi.fn(), abortSignal: vi.fn() };
function request(kind = "institutions", expectedAccount = account) {
  return new Request(`https://app.example.test/api/recording-institutions?kind=${kind}`, { headers: { "X-Recording-Account": expectedAccount } });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireUser).mockResolvedValue({ id: account, email: "a@example.test" });
  vi.mocked(createServiceClient).mockReturnValue(query as never);
  query.from.mockReturnValue(query);
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.order.mockReturnValue(query);
  query.range.mockReturnValue(query);
});

describe("account-scoped Recording institution reads", () => {
  it("returns only institution choices for the verified account", async () => {
    query.abortSignal.mockResolvedValue({ data: [{ acronym: "MIDLAND", full_name: "Midland University", email: "private@example.test" }], error: null });
    const input = request();
    const response = await GET(input);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual([{ acronym: "MIDLAND", fullName: "Midland University" }]);
    expect(query.from).toHaveBeenCalledExactlyOnceWith("institution_directory_profiles");
    expect(query.select).toHaveBeenCalledExactlyOnceWith("acronym,full_name");
    expect(query.eq).toHaveBeenCalledExactlyOnceWith("user_id", account);
    expect(query.abortSignal).toHaveBeenCalledExactlyOnceWith(input.signal);
  });
  it("returns only picker metadata for saved decks without reading profiles or template bytes", async () => {
    query.abortSignal.mockResolvedValue({ data: [{ user_id: account, acronym: "MIDLAND", id: "saved", file_name: "Campus.potx", size_bytes: 20, extension: "potx" }], error: null });
    const response = await GET(request("decks"));
    expect(await response.json()).toEqual([{ acronym: "MIDLAND", id: "saved", name: "Campus.potx", size: 20, extension: "potx" }]);
    expect(query.from).toHaveBeenCalledExactlyOnceWith("institution_directory_decks");
    expect(query.eq).toHaveBeenCalledExactlyOnceWith("user_id", account);
  });
  it("distinguishes session changes, authorization lookup failure, and database failure", async () => {
    expect((await GET(request("institutions", otherAccount))).status).toBe(403);
    vi.mocked(requireUser).mockRejectedValueOnce(new Error("Sign in"));
    expect((await GET(request())).status).toBe(401);
    vi.mocked(requireUser).mockRejectedValueOnce(new Error(SERVICE_UNAVAILABLE_MESSAGE));
    expect((await GET(request())).status).toBe(503);
    expect(createServiceClient).not.toHaveBeenCalled();
    query.abortSignal.mockResolvedValue({ data: null, error: { message: "private incident detail" } });
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toBeNull();
  });
});
