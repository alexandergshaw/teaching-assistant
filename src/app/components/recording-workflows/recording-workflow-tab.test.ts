import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildUrlSearch, parseUrlState } from "../../url-state";
import { getInnerDestinations, resolveStateFromDestinationId } from "../manual/manual-rail";
import { buildTabHref } from "../tabs/tab-link";

const canonical = "/?tab=manual&manualView=artifact-design&automateView=recording";
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("recording workflow navigation", () => {
  it("uses a canonical deep link shared by navigation, refresh and history parsing", () => {
    const destination = resolveStateFromDestinationId("artifact-design-recording", "content", "new", "modules", "chat");
    const parsed = parseUrlState(canonical.slice(1));
    expect(destination.manualView).toBe("artifact-design");
    expect(destination.automateView).toBe("recording");
    expect(parsed.automateView).toBe("recording");
    expect(`/${buildUrlSearch(parsed)}`).toBe(canonical);
    expect(buildTabHref(parsed, { tab: "manual", ...destination })).toBe(canonical);
    expect(getInnerDestinations("artifact-design")?.map(item => item.label)).toEqual([
      "Artifact Templates", "Workflows", "Workflow from a Recording", "Automations",
    ]);
    expect(parseUrlState("?tab=workflows").automateView).toBe("workflows");
  });
  it("mounts the full recording experience once in its shared tab shell without the old accordion", () => {
    const wrapper = read("../RecordingWorkflowTab.tsx");
    const presets = read("../WorkflowsTab.tsx");
    const companion = read("../RecordingWorkflowCompanion.tsx");
    expect(wrapper).toContain("<TabShell>");
    expect(wrapper).toContain('component="h1"');
    expect(wrapper).toContain(">Workflows</Typography>");
    expect(wrapper).not.toContain("subtitle=");
    expect(wrapper.match(/<RecordingWorkflowCompanion /g)).toHaveLength(1);
    expect(wrapper).toContain('key={user?.id ?? "signed-out"}');
    expect(presets).not.toContain("RecordingWorkflowCompanion");
    expect(companion).not.toContain("Accordion");
    expect(companion.match(/<RecordedWorkflowManager /g)).toHaveLength(1);
    expect(companion).toContain("<RecordingWorkflowEditor");
    expect(companion).toContain("Choose recording");
    expect(companion).toContain("Replay in Chrome");
  });
});
