import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/lib/supabase/auth";
import { prepareRecordingBrandTemplate } from "@/lib/decks/recording-brand-template";
import { MAX_LECTURE_EXEMPLAR_BYTES, MAX_LECTURE_EXEMPLAR_REQUEST_BYTES } from "@/app/components/lecture-videos/lecture-output-exemplars";
import { POST } from "./route";
vi.mock("@/lib/supabase/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/decks/recording-brand-template", async (original) => ({ ...await original<typeof import("@/lib/decks/recording-brand-template")>(), prepareRecordingBrandTemplate: vi.fn() }));
const fit = { kind: "layout" as const };
const fill = vi.fn(async () => Buffer.from("editable output"));
function request(account = "a", mode = "inspect", file = new File(["master"], "example.potx"), slides: unknown = [{ title: "Supported fact", bullets: [] }]) {
  const form = new FormData();
  form.set("account", account); form.set("mode", mode); form.set("template", file); form.set("slides", JSON.stringify(slides));
  if (mode === "fill") form.set("presentationTitle", "Course cover");
  return new Request("https://app.test/api/recording-exemplar-deck", { method: "POST", body: form });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireUser).mockResolvedValue({ id: "a", email: "a@example.test" });
  vi.mocked(prepareRecordingBrandTemplate).mockResolvedValue({ fit, fill });
});
describe("local PowerPoint exemplar route", () => {
  it("authenticates and fences the exact account before inspecting uploaded bytes", async () => {
    vi.mocked(requireUser).mockRejectedValueOnce(new Error("signed out"));
    expect((await POST(request())).status).toBe(401);
    expect((await POST(request("other"))).status).toBe(403);
    expect(prepareRecordingBrandTemplate).not.toHaveBeenCalled();
  });
  it("preflights the real template layout and fills it without a format fallback", async () => {
    const response = await POST(request());
    expect(await response.json()).toEqual({ fit });
    expect(prepareRecordingBrandTemplate).toHaveBeenCalledWith(Buffer.from("master"), "potx");
    expect(fill).not.toHaveBeenCalled();
    const output = await POST(request("a", "fill"));
    expect(output.headers.get("content-type")).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    expect(output.headers.get("cache-control")).toBe("private, no-store");
    expect(await output.text()).toBe("editable output");
    expect(fill).toHaveBeenCalledWith([{ title: "Supported fact", bullets: [] }], "Course cover");
  });
  it("rejects invalid drafts, unsupported files, and over-budget requests before rendering", async () => {
    expect((await POST(request("a", "fill", undefined, [{ title: "", bullets: [] }]))).status).toBe(400);
    expect((await POST(request("a", "inspect", new File(["x"], "wrong.ppt")))).status).toBe(400);
    expect((await POST(request("a", "inspect", new File([new Uint8Array(MAX_LECTURE_EXEMPLAR_BYTES + 1)], "large.pptx")))).status).toBe(400);
    const oversized = request();
    oversized.headers.set("content-length", String(MAX_LECTURE_EXEMPLAR_REQUEST_BYTES + 1));
    expect((await POST(oversized)).status).toBe(400);
    expect(prepareRecordingBrandTemplate).not.toHaveBeenCalled();
  });
  it("accepts a PowerPoint at the documented 4 MB limit within the bounded multipart envelope", async () => {
    const response = await POST(request("a", "inspect", new File([new Uint8Array(MAX_LECTURE_EXEMPLAR_BYTES)], "boundary.pptx")));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ fit });
  });
});
