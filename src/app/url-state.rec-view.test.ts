import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { stripComments as sourceCode } from "@/app/components/ui/modalAdoptionSourceScan";
import { REC_VIEWS, isRecView } from "./components/recording/rec-views";
import { buildTabHref, isPlainLeftClick } from "./components/tabs/tab-link";
import { parseRecordingLaunch, resolveRecordingLaunchRoute } from "@/lib/recording-launch";
import {
  buildUrlSearch, parseUrlState, normalizeRecView, resolveRecViewFromUrl,
  parseFilesView, isRecordingUrl, DEFAULT_REC_VIEW, normalizeRecordingEntry, REC_VIEW_CHANGE_EVENT, type UrlNavState,
} from "./url-state";

const expectedStrip = [
  ["lecturevideos", "Narration/Caption Generation"],
  ["moduledeck", "Slide Deck Generation"],
  ["discussions", "Discussion Board Reply Generation"],
] as const;
const legacyViews = ["record", "messages", "speed", "captions", "slides", "avatar"] as const;
const expected = [...expectedStrip.map(([view]) => view), ...legacyViews];
const recordingQuery = "?tab=manual&manualView=recording";
const recordingQueryFor = (view: (typeof expected)[number]) => recordingQuery + (view === "lecturevideos" ? "" : `&recView=${view}`);
const base: UrlNavState = {
  tab: "manual", coursesSection: "courses", toolsSection: "manual", librarySection: "files",
  manualView: "recording", automateView: "templates", buildView: "prebuilt", contentView: "modules",
  gradingView: "chat", presentationsView: "slide-deck", announcementsView: "post", tasksView: "term",
  kbInstitution: null, kbPageId: null,
};
const read = (path: string) => sourceCode(readFileSync(path, "utf8")).replace(/\r\n/g, "\n");
const component = read("src/app/components/RecordingTab.tsx");
const accountView = read("src/app/components/home/useRecordingAccountView.ts");
const nav = read("src/app/components/home/useAppNavigation.ts");
const page = read("src/app/page.tsx");
function between(source: string, start: string, end: string) {
  const a = source.indexOf(start);
  expect(a, start).toBeGreaterThanOrEqual(0);
  const b = source.indexOf(end, a + start.length);
  expect(b, end).toBeGreaterThan(a);
  return source.slice(a, b);
}
// Execute actual production arrows after TypeScript erasure. No React render is implied.
function execute(expression: string, bindings: Record<string, unknown>) {
  const js = ts.transpileModule(`const candidate = (${expression});`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, jsx: ts.JsxEmit.Preserve },
  }).outputText;
  return new Function(...Object.keys(bindings), `${js}\nreturn candidate;`)(...Object.values(bindings));
}
function variableArrow(source: string, name: string, bindings: Record<string, unknown>) {
  const ast = ts.createSourceFile("subject.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let expression: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === name && node.initializer) {
      expression = ts.isCallExpression(node.initializer) ? node.initializer.arguments[0] : node.initializer;
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  expect(expression, name).toBeDefined();
  return execute(expression!.getText(ast), bindings);
}
class TestCustomEvent {
  constructor(public type: string, public options: { detail: unknown }) {}
  get detail() { return this.options.detail; }
}

describe("Recording URL contract", () => {
  it("shows exactly the retained siblings while accepting every direct destination", () => {
    expect(REC_VIEWS).toEqual(expectedStrip);
    expect(DEFAULT_REC_VIEW).toBe("lecturevideos");
    for (const view of expected) {
      expect(isRecView(view)).toBe(true);
      expect(normalizeRecView(view)).toBe(view);
    }
    for (const value of [null, "", "unknown", "Record", "announcement", "walkannounce", "grading", "snapgrade", "remembered"]) {
      expect(isRecView(value)).toBe(false);
      expect(normalizeRecView(value)).toBe("lecturevideos");
    }
  });
  it("round trips each requested view with exact canonical addresses", () => {
    for (const view of expected) {
      const query = buildUrlSearch({ ...base, recView: view });
      expect(query).toBe(recordingQueryFor(view));
      expect(normalizeRecView(parseUrlState(query).recView)).toBe(view);
    }
    expect(buildUrlSearch(base)).toBe(recordingQuery);
    for (const patch of [{ tab: "courses" as const }, { manualView: "content" as const }]) {
      expect(buildUrlSearch({ ...base, ...patch, recView: "avatar" })).not.toContain("recView");
    }
  });
  it("prefers every explicit requested view over every conflicting stored view", () => {
    for (const view of expected) for (const saved of expected) {
      expect(resolveRecViewFromUrl(buildUrlSearch({ ...base, recView: view }), saved)).toBe(view);
    }
    for (const suffix of ["", "&recView=invalid", "&recView=announcement"]) {
      expect(resolveRecViewFromUrl(recordingQuery + suffix, "messages")).toBe("lecturevideos");
    }
    expect(resolveRecViewFromUrl("?tab=recording&manualView=recording&recView=avatar", "messages")).toBe("avatar");
    for (const search of ["", "?recView=avatar", "?tab=courses&recView=avatar", "?tab=manual&manualView=content&recView=avatar"]) {
      for (const view of legacyViews) expect(resolveRecViewFromUrl(search, view)).toBe("lecturevideos");
      expect(resolveRecViewFromUrl(search, "moduledeck")).toBe("moduledeck");
      expect(resolveRecViewFromUrl(search, "announcement")).toBe("lecturevideos");
    }
  });
  it("uses a retained sibling for ordinary rail entry even after a direct legacy visit", () => {
    const navigateToRecordingTool = vi.fn();
    for (const recView of legacyViews) {
      const restore = variableArrow(page, "restoreRecordingSibling", { normalizeRecordingEntry, nav: { recView }, navigateToRecordingTool });
      restore();
      expect(navigateToRecordingTool).toHaveBeenLastCalledWith("lecturevideos");
    }
    navigateToRecordingTool.mockClear();
    const restore = variableArrow(page, "restoreRecordingSibling", { normalizeRecordingEntry, nav: { recView: "moduledeck" }, navigateToRecordingTool });
    restore();
    expect(navigateToRecordingTool).not.toHaveBeenCalled();
    expect(page).toContain('if (next.manualView === "recording" && next.toolsSection === "manual") restoreRecordingSibling();');
    expect(page).toContain('if (v === "manual" && toolsSection === "manual" && manualView === "recording") restoreRecordingSibling();');
    expect(page).toContain("recView: normalizeRecordingEntry(nav.recView)");
  });
  it("hydrates the account choice while every explicit requested URL wins", () => {
    expect(nav).toContain("const recordingView = useRecordingAccountView();");
    expect(component).toContain("storedRecView: RecView;");
    expect(page).toContain("storedRecView={nav.recView}");
    expect(accountView).toContain("readRecordingAccountState(supabase, account, namespace, entry)");
    expect(accountView).toContain("saveRecordingAccountState(supabase, account, namespace, key, value, revision)");
    expect(accountView).not.toContain("localStorage");
    for (const view of expected) {
      const init = variableArrow(accountView, "[explicit]", { window: { location: { search: recordingQueryFor(view) } }, isRecordingUrl, URLSearchParams, resolveRecViewFromUrl });
      // A URL omitting recView uses the loaded account choice; explicit leaf values win.
      expect(init()).toBe(view === "lecturevideos" ? undefined : view);
    }
    const expression = accountView.match(/view: (chosen \?\? explicit \?\? own\?\.view \?\? DEFAULT_REC_VIEW),/)![1];
    const resolve = (chosen: unknown, explicit: unknown, own: unknown) => execute(expression, { chosen, explicit, own, DEFAULT_REC_VIEW });
    expect(resolve(undefined, undefined, { view: "moduledeck" })).toBe("moduledeck");
    expect(resolve(undefined, "messages", { view: "moduledeck" })).toBe("messages");
    expect(resolve("discussions", "messages", { view: "moduledeck" })).toBe("discussions");
    expect(resolve(undefined, undefined, undefined)).toBe(DEFAULT_REC_VIEW);
  });
  it("does not redirect a shared browser's retired announcement choice", () => {
    expect(page).not.toContain("legacyRecRedirect");
    expect(page).not.toContain('localStorage.getItem("ta-rec-view")');
    expect(nav).not.toContain('localStorage.getItem("ta-rec-view")');
  });
});

describe("Recording anchor and synchronization source contracts", () => {
  const strip = between(component, "<Tabs value={selectedRecTab}", "</Tabs>");
  it("renders the mapped key's anchor and preserves tab semantics and keyboard activation", () => {
    expect(strip).toContain('aria-label="Recording tools"');
    expect(strip).toContain("REC_VIEWS.map(([key, label])");
    expect(strip).toContain('<Tab key={key} component="a" href={recViewHref(key)} value={key} label={label}');
    for (const token of ['data-rec-view={key}', 'id={`rec-tab-${key}`}', 'aria-controls={`rec-panel-${key}`}', 'slotProps={{ list: { onKeyDown: selectFocusedRecTab } }}', 'event.key === " "', 'event.currentTarget.click();']) expect(strip).toContain(token);
    expect(strip).not.toMatch(/tabIndex=|querySelectorAll|selectionFollowsFocus/);
    expect(component).toContain('announcementsActive ? "announcement" : storedRecView');
    for (const view of [...expected, "announcement"]) {
      expect(variableArrow(component, "selectedRecTab", { REC_VIEWS, recView: view }))
        .toBe(expectedStrip.some(([visible]) => visible === view) ? view : false);
    }
  });
  it("auto-activates the MUI-roved tab only after a handled keyboard event", () => {
    const select = vi.fn();
    const onKeyDown = variableArrow(component, "selectFocusedRecTab", { REC_VIEWS, recView: "lecturevideos", setRecView: select });
    const focused = { getAttribute: vi.fn(() => "moduledeck") };
    const list = { contains: vi.fn(() => true), ownerDocument: { activeElement: focused } };
    for (const key of ["ArrowLeft", "ArrowRight", "Home", "End"]) {
      onKeyDown({ key, defaultPrevented: true, currentTarget: list });
      expect(select).toHaveBeenCalledExactlyOnceWith("moduledeck");
      select.mockClear();
    }
    expect(focused.getAttribute).toHaveBeenCalledWith("data-rec-view");
    onKeyDown({ key: "ArrowLeft", defaultPrevented: false, currentTarget: list });
    for (const modification of [{ key: "Tab" }, { ctrlKey: true }, { altKey: true }, { metaKey: true }, { shiftKey: true }]) {
      onKeyDown({ key: "ArrowLeft", defaultPrevented: true, currentTarget: list, ...modification });
    }
    list.contains.mockReturnValueOnce(false);
    onKeyDown({ key: "Home", defaultPrevented: true, currentTarget: list });
    for (const key of ["lecturevideos", "bogus"]) {
      focused.getAttribute.mockReturnValueOnce(key);
      onKeyDown({ key: "End", defaultPrevented: true, currentTarget: list });
    }
    expect(select).not.toHaveBeenCalled();
  });
  it("builds each mapped key's destination from an unrelated current parent", () => {
    const href = variableArrow(component, "recViewHref", { window: { location: { search: "?tab=courses" } }, parseUrlState, buildTabHref, storedRecView: "messages" });
    for (const view of expected) {
      expect(href(view)).toBe(`/${recordingQueryFor(view)}`);
    }
  });
  it("guards before preventDefault and setter and executes the modifier matrix", () => {
    const click = between(strip, "onClick={(event) => {", "\n            }} />") + "}";
    expect(click).toMatch(/onClick=\{\(event\) => \{\s*if \(!isPlainLeftClick\(event\)\) return;\s*event.preventDefault\(\);\s*setRecView\(key\);/);
    const select = vi.fn();
    const handler = execute(click.slice("onClick={".length), { isPlainLeftClick, setRecView: select, key: "moduledeck" });
    const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
    for (const patch of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { button: 2 }, { defaultPrevented: true }]) {
      const preventDefault = vi.fn(); handler({ ...plain, ...patch, preventDefault });
      expect(preventDefault).not.toHaveBeenCalled(); expect(select).not.toHaveBeenCalled();
    }
    const preventDefault = vi.fn(); handler({ ...plain, preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce(); expect(select).toHaveBeenCalledWith("moduledeck");
  });
  it("selection and page launch converge on the validated account setter", () => {
    const listener = between(nav, "const onRecViewChange =", "}, [setRecView]);");
    expect(listener).toContain("window.addEventListener(REC_VIEW_CHANGE_EVENT, onRecViewChange);");
    expect(listener).toContain("window.removeEventListener(REC_VIEW_CHANGE_EVENT, onRecViewChange)");
    const receive = vi.fn();
    const receiver = variableArrow(nav, "onRecViewChange", { isRecView, setRecView: receive });
    const setter = variableArrow(component, "setRecView", { CustomEvent: TestCustomEvent, window: { dispatchEvent: receiver }, REC_VIEW_CHANGE_EVENT });
    for (const view of expected) { setter(view); expect(receive).toHaveBeenLastCalledWith(view); }
    receive.mockClear();
    for (const view of ["announcement", "walkannounce", "remembered", "bad", null, {}]) receiver({ detail: view });
    expect(receive).not.toHaveBeenCalled();
    expect(accountView).toContain("session.current.store.storage.setItem(entry, normalizeRecordingEntry(view))");
    const launchSource = between(page, "const handler = (e: Event)", "window.addEventListener(RECORDING_LAUNCH_EVENT, handler);");
    const routeSetters = { setManualView: vi.fn(), setAnnouncementsView: vi.fn(), setToolsSection: vi.fn(), setActiveTab: vi.fn() };
    const launch = variableArrow(launchSource, "handler", { CustomEvent: TestCustomEvent, parseRecordingLaunch, resolveRecordingLaunchRoute, isRecView, setRecordingView: receive, restoreRememberedRecordingView: vi.fn(), ...routeSetters });
    for (const view of expected) { launch(new TestCustomEvent("launch", { detail: { view } })); expect(receive).toHaveBeenLastCalledWith(view); }
    receive.mockClear();
    launch(new TestCustomEvent("launch", { detail: { view: "announcement" } }));
    expect(receive).not.toHaveBeenCalled();
    expect(routeSetters.setManualView).toHaveBeenLastCalledWith("announcements");
    expect(routeSetters.setAnnouncementsView).toHaveBeenLastCalledWith("recording");
  });
  it("remembered launches retain visible siblings and normalize hidden views after hydration", () => {
    for (const recView of expected) {
      const setRecordingView = vi.fn();
      const restore = variableArrow(page, "restoreRememberedRecordingView", { normalizeRecordingEntry, nav: { recView, recordingView: { ready: true } }, setRecordingView });
      restore();
      expect(setRecordingView.mock.calls).toEqual(legacyViews.some((view) => view === recView) ? [["lecturevideos"]] : []);
    }
    const setRecordingView = vi.fn();
    variableArrow(page, "restoreRememberedRecordingView", { normalizeRecordingEntry, nav: { recView: "messages", recordingView: { ready: false } }, setRecordingView })();
    expect(setRecordingView).not.toHaveBeenCalled();
    expect(page).toContain('if (detail.view === "remembered") restoreRememberedRecordingView();');
  });
});

describe("Recording history restores", () => {
  it("sync includes recView in its input and dependencies and retains replace then push", () => {
    const sync = between(nav, "const target = buildUrlSearch({", "useEffect(() => {\n    const onPopState");
    expect(sync.slice(0, sync.indexOf("});"))).toMatch(/\brecView,/);
    expect(sync.slice(sync.lastIndexOf("}, ["))).toMatch(/\brecView,/);
    expect(sync).toContain('window.history.replaceState(null, "", target);');
    expect(sync).toContain('window.history.pushState(null, "", target);');
  });
  it("executes the single authoritative popstate callback with parent scope and canonicalizes before setters", () => {
    const lastKnownSearchRef = { current: "" };
    const win = { location: { search: "" }, history: { pushState: vi.fn(), replaceState: vi.fn() } };
    const mirror = { nav: "record" };
    const state = { ...base, filesView: "library" as const, recView: "record" as const };
    const beforeSetter = () => expect(lastKnownSearchRef.current).toBe(buildUrlSearch({ ...parseUrlState(win.location.search), filesView: parseFilesView(win.location.search), recView: normalizeRecView(parseUrlState(win.location.search).recView) }));
    const setters: Record<string, unknown> = {};
    for (const name of ["ActiveTab", "CoursesSection", "ToolsSection", "LibrarySection", "ManualView", "BuildView", "ContentView", "GradingView", "PresentationsView", "AnnouncementsView", "AutomateView", "TasksView", "FilesView", "KbInstitution", "KbPageId"]) {
      setters[`set${name}`] = (value: never) => { beforeSetter(); Object.assign(state, { [name === "ActiveTab" ? "tab" : name[0].toLowerCase() + name.slice(1)]: value }); };
    }
    const restore = variableArrow(nav, "onPopState", {
      window: win, parseUrlState, parseFilesView, normalizeRecView, buildUrlSearch, lastKnownSearchRef,
      activeTabRef: { current: "manual" }, librarySectionRef: { current: "files" }, ...setters,
      setRecView: (view: string) => { beforeSetter(); mirror.nav = view; state.recView = view as "record"; },
    });
    const syncStart = nav.lastIndexOf("useEffect(() => {", nav.indexOf("const target = buildUrlSearch({"));
    const sync = between(nav.slice(syncStart), "useEffect(", "}, [") + "}";
    const syncExpression = sync.slice("useEffect(".length);
    const isFirstUrlSyncRef = { current: false };
    const runSync = () => execute(syncExpression, { vcSubTab: "orgs", vcOrgView: "students", ...state, activeTab: state.tab, recordingReady: true, window: win, buildUrlSearch, lastKnownSearchRef, isFirstUrlSyncRef })();
    for (const [search, view] of [[recordingQueryFor("messages"), "messages"], [recordingQueryFor("record"), "record"], [recordingQuery, "lecturevideos"], ["?tab=courses&recView=avatar", "lecturevideos"], [recordingQueryFor("moduledeck"), "moduledeck"], ["?tab=files&filesView=submissions", "moduledeck"]]) {
      win.location.search = search; restore();
      expect(mirror).toEqual({ nav: view });
      runSync(); expect(win.history.pushState).not.toHaveBeenCalled();
    }
    Object.assign(state, { ...base, recView: "messages" }); runSync();
    expect(win.history.pushState).toHaveBeenCalledWith(null, "", "?tab=manual&manualView=recording&recView=messages");
    isFirstUrlSyncRef.current = true; win.location.search = ""; runSync();
    expect(win.history.replaceState).toHaveBeenCalledWith(null, "", "?tab=manual&manualView=recording&recView=messages");
    expect(component).not.toContain("const onPopState =");
    for (const subject of [nav]) {
      const pop = between(subject, "const onPopState =", "return () => window.removeEventListener(\"popstate\", onPopState);");
      expect(pop).toContain('window.addEventListener("popstate", onPopState);');
    }
  });
});
