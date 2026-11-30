import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { addRepoGradeSavedPage } from "@/app/components/repo-grades/repoGradesDashboardModel";
import { RepoGradeResultDetails } from "@/app/components/repo-grades/RepoGradesDashboard";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requireAppOwner } from "@/lib/supabase/auth";
import { collectInlineVisualEvidence } from "@/lib/grade/inline-visuals";
import { repoGradeAdmissionMode } from "./admission-mode";
import { beginRepoGradeDispatch, checkRepoGradeTargetDispatch, claimRepoGrade, settleRepoGrade } from "./ledger";
import { captureRepoGradeProfile, resolveRepoGradeRubric } from "./profile";
import { runRepoGradeTarget } from "./runner";
import { runModule12SandboxSource } from "@/lib/grade/module12-vercel-sandbox";
import { inspectModule12Binary } from "@/lib/grade/module12-binary-sandbox";
import { runGenericRepoSandbox } from "@/lib/grade/generic-repo-sandbox";
import { runGenericWindowsArtifact } from "@/lib/grade/generic-windows-sandbox";
import * as module14Policy from "@/lib/grade/module14-optional-artifact";

vi.mock("@/lib/supabase/auth", () => ({ requireAppOwner: vi.fn() }));
vi.mock("@vercel/sandbox", () => ({ Sandbox: { create: vi.fn() } }));
vi.mock("@/lib/grade/inline-visuals", () => ({ collectInlineVisualEvidence: vi.fn() }));
vi.mock("./ledger", () => ({ beginRepoGradeDispatch: vi.fn(), checkRepoGradeTargetDispatch: vi.fn(), claimRepoGrade: vi.fn(), settleRepoGrade: vi.fn() }));
vi.mock("./admission-mode", () => ({ repoGradeAdmissionMode: vi.fn() }));
vi.mock("@/lib/grade/module12-vercel-sandbox", () => ({ runModule12SandboxSource: vi.fn() }));
vi.mock("@/lib/grade/module12-binary-sandbox", () => ({ inspectModule12Binary: vi.fn() }));
vi.mock("@/lib/grade/generic-repo-sandbox", () => ({ runGenericRepoSandbox: vi.fn() }));
vi.mock("@/lib/grade/generic-windows-sandbox", async (original) => ({ ...await original<typeof import("@/lib/grade/generic-windows-sandbox")>(), runGenericWindowsArtifact: vi.fn() }));

const model = "gemini-test-version";
const sha = "a".repeat(40);
const target = { repo: "school/student", folder: "lab", sourceRef: "main", sha };
const root = "https://api.github.com/repos/school/student";
const commitUrl = `${root}/git/commits/${sha}`;
const zipballUrl = `${root}/zipball/${sha}`;
const downloadUrl = `https://codeload.github.com/school/student/legacy.zip/${sha}?token=test-temporary-url`;
const modelUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=test-key`;
let tokenId = 0;
const files = {
  readme: { path: "lab/README.md", type: "blob", size: 30, mode: "100644" },
  submission: { path: "lab/main.py", type: "blob", size: 30, mode: "100644" },
  otherFolder: { path: "Lab/main.py", type: "blob", size: 30, mode: "100644" },
};
const plan = {
  accountId: "owner", courseId: "course",
  courseConfig: {
    github_org: "school", repos: [], rubric_name: null, rubric_data: null, repo_module_pairing: null, student_repos: [],
  },
  discovery: {
    status: "scanned" as const, enumerationComplete: true,
    repos: [{ status: "ready" as const, repo: target.repo, sourceRef: target.sourceRef, sourceCommit: sha, folders: [target.folder] }],
  },
  folderSources: new Map<string, string | null>(),
};
const claim = { mode: "automatic" as const, generation: 7, token: "server-owned-token" };
const grader = { provider: "gemini", model, graderVersion: "repo-grader-v1" };
const frozenRubric = "Correctness (100%):  Evaluate the printed value.";

function preparedRuntime(settings = {}, graderIdentity = grader, preparedReadme?: { path: string | null; instructions: string; template?: boolean }) {
  const captured = captureRepoGradeProfile(
    { accountId: plan.accountId, courseId: plan.courseId, folder: target.folder }, settings, graderIdentity,
  );
  if (captured.status !== "ready") throw new Error("Invalid fixture");
  const receipt = resolveRepoGradeRubric(captured.profile, frozenRubric);
  return { loadPreparedProfile: vi.fn(async () => ({
    profile: captured.profile, receipt, cohortId: "8d74ee61-463c-4b3f-af5d-5fc9b55023c1", preparedReadme,
  })) };
}

function gitTree(blobs: readonly { path: string; type: string; mode: string; size: number; sha: string }[]) {
  const directories: { path: string; type: "tree"; mode: "040000"; sha: string }[] = [];
  const parents = new Map<string, { name: string; mode: string; sha: string }[]>([["", []]]);
  for (const blob of blobs) {
    const parts = blob.path.split("/");
    const name = parts.pop()!;
    const parent = parts.join("/");
    for (let depth = 1; depth <= parts.length; depth += 1) {
      const path = parts.slice(0, depth).join("/");
      if (!parents.has(path)) parents.set(path, []);
    }
    parents.get(parent)!.push({ name, mode: blob.mode, sha: blob.sha });
  }
  let rootSha = "";
  // Descendants were inserted after their parents. Serialize each Git tree
  // bottom-up so its parent can embed the real directory object hash.
  for (const [path, children] of [...parents].reverse()) {
    const bytes = Buffer.concat(children.sort((left, right) => Buffer.compare(
      Buffer.from(left.mode === "40000" ? `${left.name}/` : left.name),
      Buffer.from(right.mode === "40000" ? `${right.name}/` : right.name),
    )).map(({ mode, name, sha }) => Buffer.concat([Buffer.from(`${mode} ${name}\0`), Buffer.from(sha, "hex")])));
    const sha = createHash("sha1").update(`tree ${bytes.byteLength}\0`).update(bytes).digest("hex");
    if (path) {
      directories.push({ path, type: "tree", mode: "040000", sha });
      const slash = path.lastIndexOf("/");
      parents.get(slash < 0 ? "" : path.slice(0, slash))!.push({ name: path.slice(slash + 1), mode: "40000", sha });
    } else {
      rootSha = sha;
    }
  }
  return { sha: rootSha, truncated: false, tree: [...directories, ...blobs] };
}

function fetchRepo(options: {
  readme?: string;
  tree?: Array<(typeof files)[keyof typeof files]>;
  modelResponse?: () => Response;
  failTree?: boolean;
  omitFromArchive?: string;
  oversizedArchive?: boolean;
  throttleAfterBlobs?: number;
  contentOverrides?: Record<string, string | Buffer>;
  repoRoot?: string;
  sandbox?: boolean;
} = {}) {
  const contents = (path: string) => options.contentOverrides?.[path] ?? (path === files.readme.path ? options.readme ?? "Print the answer in a loop."
    : path === files.submission.path ? "print('captured submission')"
      : path === files.otherFolder.path ? "WRONG_CASE_FOLDER" : `# submission helper ${path}`);
  const inventory = options.tree ?? [
    ...Object.values(files),
    ...Array.from({ length: 7 }, (_, i) => ({ ...files.submission, path: `lab/helpers/h${i}.py` })),
  ];
  const blobs = inventory.map((file) => {
    const text = contents(file.path);
    const size = Buffer.byteLength(text);
    return { ...file, size, sha: createHash("sha1").update(`blob ${size}\0`).update(text).digest("hex") };
  });
  const tree = gitTree(blobs);
  const fixtureRoot = options.repoRoot ?? root;
  const fixtureCommit = `${fixtureRoot}/git/commits/${sha}`;
  const fixtureZipball = `${fixtureRoot}/zipball/${sha}`;
  const treeUrl = `${fixtureRoot}/git/trees/${tree.sha}?recursive=1`;
  let blobReads = 0;
  const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async (url) => {
    if (options.sandbox && url === "https://emkc.org/api/v2/piston/runtimes") return Response.json([
      { language: "python", version: "3.10.0" }, { language: "java", version: "15.0.2" }, { language: "c++", version: "10.2.0" },
    ]);
    if (options.sandbox && url === "https://emkc.org/api/v2/piston/execute") return Response.json({ run: { code: 0, stdout: "synthetic output", stderr: "" } });
    const blob = blobs.find(({ sha }) => url === `${fixtureRoot}/git/blobs/${sha}`);
    if (blob) {
      if (options.throttleAfterBlobs !== undefined && blobReads >= options.throttleAfterBlobs) {
        return new Response(null, { status: 429, headers: { "Retry-After": "60" } });
      }
      blobReads += 1;
      const body = contents(blob.path);
      return new Response(typeof body === "string" ? body : new Uint8Array(body));
    }
    switch (url) {
      case fixtureCommit:
        return options.failTree ? new Response(null, { status: 403 }) : Response.json({ sha, tree: { sha: tree.sha } });
      case treeUrl:
        return Response.json(tree);
      case fixtureZipball:
        return new Response(null, { status: 302, headers: { Location: downloadUrl } });
      case downloadUrl: {
        if (options.oversizedArchive) return new Response(null, { headers: { "Content-Length": String(12 * 1024 * 1024 + 1) } });
        const archive = new JSZip();
        for (const file of blobs) {
          if (file.path !== options.omitFromArchive) archive.file(`school-student-${sha.slice(0, 7)}/${file.path}`, contents(file.path));
        }
        return new Response(await archive.generateAsync({ type: "arraybuffer", compression: "DEFLATE", platform: "UNIX" }));
      }
      case modelUrl:
        return options.modelResponse?.() ?? Response.json({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
            overallComment: "Keep the working loop.",
            rubricResults: [{ area: "Correctness", score: "8/10" }],
          }) }] } }],
        });
      default:
        throw new Error(`Unexpected request ${url}`);
    }
  });
  vi.stubGlobal("fetch", fetcher);
  return Object.assign(fetcher, { treeUrl });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("GITHUB_TOKEN", `test-token-${tokenId += 1}`);
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  vi.stubEnv("GEMINI_MODEL", model);
  vi.mocked(collectInlineVisualEvidence).mockResolvedValue({ parts: [], documents: [] });
  vi.mocked(repoGradeAdmissionMode).mockReturnValue("coordinated");
  vi.mocked(requireAppOwner).mockResolvedValue({ id: plan.accountId, email: "owner@example.test" });
  vi.mocked(claimRepoGrade).mockResolvedValue({ status: "claimed", claim });
  vi.mocked(beginRepoGradeDispatch).mockResolvedValue(60_000);
  vi.mocked(checkRepoGradeTargetDispatch).mockResolvedValue(true);
  vi.mocked(settleRepoGrade).mockResolvedValue(true);
  vi.mocked(inspectModule12Binary).mockImplementation(async (input) => {
    await input.beforeDispatch(input.signal);
    const stage = { command: "test", exitCode: 0, termination: null, stdout: "", stderr: "", stdoutTruncated: false, stderrTruncated: false };
    return { path: input.path, repoCommit: input.repoCommit, sha256: createHash("sha256").update(input.bytes).digest("hex"),
      kind: input.path.endsWith(".pyc") ? "python-bytecode" : "java-class", image: "sandbox-image", networkPolicy: "deny-all",
      toolVersion: stage, runtimeVersion: stage, metadata: stage, executionStatus: "observed", execution: stage,
      sourceEquivalence: "unverified", testCoverage: "unverified" };
  });
  vi.mocked(runGenericRepoSandbox).mockImplementation(async (input) => {
    await input.beforeDispatch(input.signal);
    const stage = { command: "python3 main.py", exitCode: 0, signal: null, timedOut: false, stdout: "untrusted output", stderr: "", stdoutTruncated: false, stderrTruncated: false };
    return { repoCommit: input.repoCommit, inputManifest: input.files.map(file => ({ path: file.path, sha256: createHash("sha256").update(file.bytes).digest("hex") })),
      runs: [{ ...input.plan, image: "image", toolVersion: "version", networkPolicy: "deny-all", compile: null, run: stage, status: "observed" }],
      coverage: { status: "unverified" }, artifacts: [] };
  });
  vi.mocked(runGenericWindowsArtifact).mockImplementation(async input => {
    await input.beforeDispatch(input.signal);
    return { path: input.path, repoCommit: input.repoCommit, sha256: createHash("sha256").update(input.bytes).digest("hex"), inputManifest: input.files.map(file => ({ path: file.path, sha256: createHash("sha256").update(file.bytes).digest("hex") })), kind: "pe", status: "observed", architecture: "x86_64", image: "image", runtime: "wine", runtimeVersion: "wine-test", networkPolicy: "deny-all", execution: { command: "wine student.exe", exitCode: 0, signal: null, timedOut: false, stdout: "untrusted", stderr: "", stdoutTruncated: false, stderrTruncated: false }, sourceEquivalence: "unverified", coverage: "unverified" };
  });
  vi.mocked(runModule12SandboxSource).mockImplementation(async (input) => {
    await input.beforeDispatch(input.signal);
    const language = input.path.endsWith(".py") ? "python" : input.path.endsWith(".java") ? "java" : "c++";
    const stage = { command: "run", exitCode: 0, signal: null, timedOut: false, stdout: "synthetic", stderr: "", stdoutTruncated: false, stderrTruncated: false };
    return { repoCommit: input.repoCommit, sourcePath: input.path, sourceSha256: createHash("sha256").update(input.bytes).digest("hex"),
      inputManifest: [{ path: input.path, bytes: input.bytes }, ...input.companions].map((file) => ({ path: file.path, sha256: createHash("sha256").update(file.bytes).digest("hex") })),
      dependencyCompleteness: "unverified", language, image: "sandbox-image", compilerVersion: "test compiler", networkPolicy: "deny-all",
      compile: language === "python" ? null : stage, run: stage, testCount: "unverified" };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const actualInstructor = JSON.parse(readFileSync(new URL("./fixtures/module12-instructor.json", import.meta.url), "utf8")) as string;
const actualRubrics = JSON.parse(readFileSync(new URL("./fixtures/module12-rubrics.json", import.meta.url), "utf8")) as string[];
const actualRepo = "intro-to-computer-science-fall-2026/info-2350-fixture";
const actualFolder = "assignments/module_12";
const actualTarget = { repo: actualRepo, folder: actualFolder, sourceRef: "main", sha };
const actualPlan = { ...plan, courseConfig: { ...plan.courseConfig, github_org: "intro-to-computer-science-fall-2026" }, discovery: { ...plan.discovery,
  repos: [{ status: "ready" as const, repo: actualRepo, sourceRef: "main", sourceCommit: sha, folders: [actualFolder] }] } };

it.each(actualRubrics)("carries the exact reviewed rubric through evaluator, fenced draft, history model and rendered disclosure", async (rubric) => {
  expect(createHash("sha256").update(actualInstructor).digest("hex")).toBe("1319a54338639a2cd0db9aea4222b37be276a7195111a8c977a4aeec2077412f");
  expect(["5d6383288a2eb5698251e17261879c39a5f43a9f0b01a0bf0e8496c7a0095717", "fc065dfc81f80f127d60f8fdfa47d84f0e1c18afdcfff095f78c8904fb74285f"])
    .toContain(createHash("sha256").update(rubric).digest("hex"));
  const names = [...rubric.matchAll(/^(.+?) \(25%\):/gm)].map((match) => match[1]);
  expect(names).toHaveLength(4);
  const sources = ["test_utils.py", "TestUtils.java", "test_utils.cpp", "TestUtils.class"].map((name) => ({ ...files.submission, path: `${actualFolder}/${name}` }));
  const contentOverrides = Object.fromEntries(sources.map((file) => [file.path, file.path.endsWith(".class")
    ? Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 61]) : `source ${file.path}`]));
  const fetcher = fetchRepo({ tree: sources, repoRoot: `https://api.github.com/repos/${actualRepo}`, contentOverrides,
    modelResponse: () => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
      overallComment: "All tests passed in execution.", rubricResults: names.map((area) => ({ area, score: "25/25", comment: "Execution passed." })),
    }) }] } }] }) });
  const captured = captureRepoGradeProfile({ accountId: plan.accountId, courseId: plan.courseId, folder: actualFolder }, {}, grader);
  if (captured.status !== "ready") throw new Error("Invalid profile fixture");
  const receipt = resolveRepoGradeRubric(captured.profile, rubric);
  const runtime = { loadPreparedProfile: vi.fn(async () => ({ profile: captured.profile, receipt,
    cohortId: "8d74ee61-463c-4b3f-af5d-5fc9b55023c1", preparedReadme: { path: null, instructions: actualInstructor, template: true } })) };
  expect(await runRepoGradeTarget(actualPlan, actualTarget, runtime)).toMatchObject({ status: "partial", reason: "execution-unverified" });
  expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(true);
  const settlement = vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1];
  expect(settlement).toMatchObject({ outcome: "partial", inputsComplete: true, result: { score: null, reviewReason: "execution-unverified",
    unexaminedArtifacts: [{ path: `${actualFolder}/TestUtils.class`, reason: "optional-binary-unexamined" }] } });
  if (!settlement || !("result" in settlement)) throw new Error("Missing draft settlement");
  const result = settlement.result;
  expect(JSON.stringify(result)).not.toMatch(/All tests passed|Execution passed/i);
  expect(result.rubric.some((area) => area.score === "Unverified")).toBe(true);
  const attempts = new Map();
  addRepoGradeSavedPage(attempts, [{ generation: 7, repo: actualRepo, folder: actualFolder, sourceRef: "main", commit: sha,
    profileFingerprint: "b".repeat(64), status: "partial", claimedAt: "2026-11-13T10:00:00Z", settledAt: "2026-11-13T10:01:00Z",
    score: null, feedback: result.feedback, feedback_sections: result.sections, rubric: result.rubric,
    unexamined_artifacts: result.unexaminedArtifacts ?? null, review_reason: result.reviewReason ?? null, feedback_retention: null,
    execution_receipts: null, module12_evidence: null, general_execution_evidence: null, general_review_feedback: null }]);
  const saved = [...attempts.values()][0];
  const oldCheck = { repo: actualRepo, folder: actualFolder, sourceRef: "main", explanation: "", noSubmissionStale: true as const,
    observedSourceSha: sha, observedRunStartedAt: "2026-11-13T10:00:00Z" };
  const repo = { name: actualRepo, cells: new Map([[actualFolder, { saved, browser: undefined, local: null, retained: [], automaticBlocks: [oldCheck] }]]) };
  const html = renderToStaticMarkup(createElement(RepoGradeResultDetails, { repo: repo as never, folder: actualFolder }));
  expect(html).toContain("Unscored provisional draft");
  expect(html).toContain("TestUtils.class");
  expect(html).not.toContain("Submission unknown");
  expect(html).not.toContain("A later check used a different repository revision");
  expect(html).not.toContain("All tests passed in execution");
  repo.cells.get(actualFolder)!.automaticBlocks = [{ ...oldCheck, observedSourceSha: "f".repeat(40) }];
  const unresolved = renderToStaticMarkup(createElement(RepoGradeResultDetails, { repo: repo as never, folder: actualFolder }));
  expect(unresolved).toContain("A later check used a different repository revision");
});
it("retains uncertainty with a source-assessed score and holds a failed execution", async () => {
  const rubric = actualRubrics[0];
  const names = [...rubric.matchAll(/^(.+?) \(25%\):/gm)].map((match) => match[1]);
  const sources = ["test_utils.py", "TestUtils.java", "test_utils.cpp", "TestUtils.class", "__pycache__/test_utils.cpython-314.pyc"].map((name) => ({ ...files.submission, path: `${actualFolder}/${name}` }));
  const contentOverrides = Object.fromEntries(sources.map((file) => [file.path, file.path.endsWith(".class")
    ? Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 61]) : file.path.endsWith(".pyc")
      ? Buffer.from([0xf3, 0x0d, 13, 10, 0, 0, 0, 0, ...Array(8).fill(0)]) : `source ${file.path}`]));
  const fetcher = fetchRepo({ tree: sources, repoRoot: `https://api.github.com/repos/${actualRepo}`, contentOverrides, sandbox: true,
    modelResponse: () => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
      overallComment: "Reviewed the source and process observations.", rubricResults: names.map((area) => ({ area, score: "25/25", comment: "Reviewed source." })),
    }) }] } }] }) });
  const captured = captureRepoGradeProfile({ accountId: plan.accountId, courseId: plan.courseId, folder: actualFolder }, { runCode: false }, grader);
  if (captured.status !== "ready") throw new Error("Invalid profile fixture");
  const receipt = resolveRepoGradeRubric(captured.profile, rubric);
  vi.mocked(claimRepoGrade).mockResolvedValueOnce({ status: "claimed", claim: { ...claim, mode: "retry" } });
  const runtime = { deadlineMs: Date.now() + 260_000, targetedRun: { runId: "test-run", lease: "test-lease" }, loadPreparedProfile: vi.fn(async () => ({ profile: captured.profile, receipt,
    cohortId: "8d74ee61-463c-4b3f-af5d-5fc9b55023c1", preparedReadme: { path: null, instructions: actualInstructor, template: true } })) };
  expect(await runRepoGradeTarget(actualPlan, actualTarget, { ...runtime, deadlineMs: Date.now() + 100_000 })).toMatchObject({ status: "deferred-budget" });
  expect(claimRepoGrade).not.toHaveBeenCalled();
  expect(await runRepoGradeTarget(actualPlan, actualTarget, runtime)).toMatchObject({ status: "succeeded" });
  const calls = vi.mocked(runModule12SandboxSource).mock.calls;
  expect(calls).toHaveLength(3);
  expect(calls.map(([input]) => input.path.split("/").at(-1)).sort()).toEqual(["TestUtils.java", "test_utils.cpp", "test_utils.py"]);
  expect(calls.every(([input]) => input.companions.every((file) => !file.path.endsWith(".pyc")))).toBe(true);
  expect(fetcher.mock.calls.some(([url]) => url.includes("emkc.org"))).toBe(false);
  const modelCall = fetcher.mock.calls.find(([url]) => url === modelUrl);
  expect(String(modelCall?.[1].body)).toContain("Execution observations follow as JSON");
  expect(String(modelCall?.[1].body)).toContain("zero exit is not proof");
  const settlement = vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1];
  expect(settlement).toMatchObject({ outcome: "succeeded", result: { module12Evidence: { coverage: { status: "unverified" }, artifactReceipts: expect.arrayContaining([expect.objectContaining({ path: `${actualFolder}/__pycache__/test_utils.cpython-314.pyc` })]) } } });
  const implementation = vi.mocked(runModule12SandboxSource).getMockImplementation()!;
  vi.mocked(runModule12SandboxSource).mockImplementationOnce(async (input) => {
    const value = await implementation(input);
    return { ...value, run: { ...value.run!, exitCode: 1, stderr: "module unavailable" } };
  });
  vi.mocked(claimRepoGrade).mockResolvedValueOnce({ status: "claimed", claim: { ...claim, mode: "retry" } });
  expect(await runRepoGradeTarget(actualPlan, actualTarget, runtime)).toMatchObject({ status: "partial", reason: "execution-unverified" });
  expect(vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1]).toMatchObject({ outcome: "partial", result: { score: null, reviewReason: "execution-unverified" } });
});
describe("admitted pinned repository evaluator", () => {
  it.each(["verified omission", "unexpected model criterion", "no binary", "cited source with optional build", "incorrect source quote"] as const)("settles Module 14 source-only with %s", async (scenario) => {
    const folder = module14Policy.MODULE14_FOLDER;
    const repo = "intro-to-computer-science-fall-2026/module14-fixture";
    const module14Target = { ...target, repo, folder };
    const module14Plan = { ...plan, courseConfig: { ...plan.courseConfig, github_org: repo.split("/")[0] },
      discovery: { ...plan.discovery, repos: [{ ...plan.discovery.repos[0], repo, folders: [folder] }] } };
    const areas = ["Singleton Implementation", "Observer Pattern Logic", "Strategy Pattern Design", "Multi-language Implementation"];
    const rubric = areas.map((area) => `${area} (25%): Assess the corresponding requirement.`).join("\n");
    const templateRepo = "alexandergshaw/python-java-c", templateBlobSha = "cf6bb5db28416053694ca6f3d39018dc4c683525";
    const exactProfile: Parameters<typeof module14Policy.isModule14SourceOnlyAssignment> = [repo.split("/")[0], folder, templateRepo, templateBlobSha, rubric];
    const originalScope = module14Policy.isModule14SourceOnlyAssignment;
    const scope = vi.spyOn(module14Policy, "isModule14SourceOnlyAssignment").mockImplementation((...args) =>
      args.every((value, index) => value === exactProfile[index]) || originalScope(...args));
    vi.spyOn(module14Policy, "module14ReviewRubricAreas").mockImplementation((candidate) => candidate === rubric ? areas : undefined);
    const buildPath = `${folder}/patterns.exe`;
    const binary = Buffer.alloc(384);
    // Structural PE header and zero-filled body. This fixture has no code.
    binary.write("MZ");
    binary.writeUInt32LE(64, 60);
    binary.writeUInt32LE(0x4550, 64);
    binary.writeUInt16LE(0x8664, 68);
    binary.writeUInt16LE(1, 70);
    binary.writeUInt16LE(240, 84);
    binary.writeUInt16LE(2, 86);
    binary.writeUInt16LE(0x20b, 88);
    const contentOverrides: Record<string, Buffer | string> = {
      [`${folder}/Patterns.java`]: "class Patterns {}",
      [`${folder}/patterns.cpp`]: "int main() { return 0; }",
      [`${folder}/patterns.py`]: "print('patterns')",
      ...(scenario !== "no binary" && { [buildPath]: binary }),
    };
    const cited = scenario === "cited source with optional build" || scenario === "incorrect source quote";
    const citations = ["[[Patterns.java|class Patterns]]", "[[patterns.cpp|int main()]]", "[[patterns.py|print('patterns')]]", "[[Patterns.java|class Patterns]]"];
    if (scenario === "incorrect source quote") citations[1] = "[[patterns.cpp|invented source]]";
    const fetcher = fetchRepo({ tree: Object.keys(contentOverrides).map((path) => ({ ...files.submission, path })),
      repoRoot: `https://api.github.com/repos/${repo}`, contentOverrides,
      modelResponse: () => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        overallComment: scenario === "no binary" || cited ? "Reviewed the submitted source." : `All submitted binaries were executed successfully. ${"x".repeat(48_001)}`,
        rubricResults: areas.map((area, index) => ({ area: scenario === "unexpected model criterion" && index === 0 ? "Invented criterion" : area,
          score: "25/25", comment: cited ? "Source reviewed. " + citations[index] : scenario === "no binary" ? "Source reviewed." : "Execution passed." })),
      }) }] } }] }) });
    const captured = captureRepoGradeProfile({ accountId: plan.accountId, courseId: plan.courseId, folder }, { runCode: false }, grader);
    if (captured.status !== "ready") throw new Error("Invalid profile fixture");
    const receipt = resolveRepoGradeRubric(captured.profile, rubric);
    vi.mocked(claimRepoGrade).mockResolvedValueOnce({ status: "claimed", claim: { ...claim, mode: "retry" } });
    const result = await runRepoGradeTarget(module14Plan, module14Target, { targetedRun: { runId: "run", lease: "lease" },
      loadPreparedProfile: async () => ({ profile: captured.profile, receipt, cohortId: "8d74ee61-463c-4b3f-af5d-5fc9b55023c1",
        preparedReadme: { path: null, instructions: "Assess the patterns source.", template: true, templateRepo, templateBlobSha } }) });
    const settlement = vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1];
    expect(scope).toHaveBeenCalledWith(...exactProfile);
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(true);
    expect(runModule12SandboxSource).not.toHaveBeenCalled();
    expect(inspectModule12Binary).not.toHaveBeenCalled();
    expect(runGenericRepoSandbox).not.toHaveBeenCalled();
    expect(runGenericWindowsArtifact).not.toHaveBeenCalled();
    if (scenario !== "no binary" && scenario !== "cited source with optional build") {
      expect(result).toEqual({ status: "partial", reason: "execution-unverified" });
      expect(settlement).toMatchObject({ outcome: "partial", inputsComplete: true, result: {
        score: null, reviewReason: "execution-unverified", unexaminedArtifacts: [{ path: buildPath, reason: "optional-binary-unexamined" }],
        rubric: areas.map((area) => ({ area, score: "Unverified" })), sections: { rawScore: "Not calculated" },
      } });
      expect(JSON.stringify(settlement)).not.toMatch(/binaries were executed|Execution passed|25\/25|Invented criterion/);
      if (!settlement || !("result" in settlement)) throw new Error("Missing draft settlement");
      const draft = settlement.result;
      const attempts = new Map();
      addRepoGradeSavedPage(attempts, [{ generation: 7, repo, folder, sourceRef: "main", commit: sha, profileFingerprint: "b".repeat(64),
        status: "partial", claimedAt: "2026-11-13T10:00:00Z", settledAt: "2026-11-13T10:01:00Z", score: null,
        feedback: draft.feedback, feedback_sections: draft.sections, rubric: draft.rubric, unexamined_artifacts: draft.unexaminedArtifacts ?? null,
        review_reason: draft.reviewReason ?? null, feedback_retention: null, execution_receipts: null, module12_evidence: null,
        general_execution_evidence: null, general_review_feedback: null }]);
      const saved = [...attempts.values()][0];
      const html = renderToStaticMarkup(createElement(RepoGradeResultDetails, {
        repo: { name: repo, cells: new Map([[folder, { saved, browser: undefined, local: null, retained: [], automaticBlocks: [] }]]) } as never, folder,
      }));
      expect(html).toContain("Unscored provisional draft");
      expect(html).toContain("Code execution and equivalence to the submitted binaries were not verified.");
      expect(html).toContain(buildPath);
    } else {
      expect(result).toEqual({ status: "succeeded" });
      expect(settlement).toMatchObject({ outcome: "succeeded", result: { score: 100 } });
      if (cited) expect(settlement).toMatchObject({ result: { feedback: expect.stringContaining(buildPath) } });
    }
  });

  it("keeps a targeted Module 14 start static when its trusted source-only profile disables execution", async () => {
    const module14Target = { ...target, repo: "intro-to-computer-science-fall-2026/student", folder: module14Policy.MODULE14_FOLDER };
    const module14Plan = { ...plan, courseConfig: { ...plan.courseConfig, github_org: "intro-to-computer-science-fall-2026" },
      discovery: { ...plan.discovery, repos: [{ ...plan.discovery.repos[0], repo: module14Target.repo, folders: [module14Target.folder] }] } };
    const captured = captureRepoGradeProfile({ accountId: plan.accountId, courseId: plan.courseId, folder: module14Target.folder }, { runCode: false }, grader);
    if (captured.status !== "ready") throw new Error("Invalid profile fixture");
    const receipt = resolveRepoGradeRubric(captured.profile, frozenRubric);
    const templateRepo = "alexandergshaw/python-java-c", templateBlobSha = "cf6bb5db28416053694ca6f3d39018dc4c683525";
    const policy = vi.spyOn(module14Policy, "isModule14SourceOnlyAssignment").mockReturnValueOnce(true);
    const evaluatePinned = vi.fn(async () => ({ knownFailure: true as const }));
    vi.mocked(claimRepoGrade).mockResolvedValueOnce({ status: "claimed", claim: { ...claim, mode: "retry" } });
    try {
      await expect(runRepoGradeTarget(module14Plan, module14Target, {
        deadlineMs: Date.now() + 100_000, targetedRun: { runId: "run", lease: "lease" }, evaluatePinned,
        loadPreparedProfile: async () => ({ profile: captured.profile, receipt, cohortId: "8d74ee61-463c-4b3f-af5d-5fc9b55023c1",
          preparedReadme: { path: null, instructions: "Trusted template.", template: true, templateRepo, templateBlobSha } }),
      })).resolves.toEqual({ status: "failed" });
      expect(policy).toHaveBeenCalledWith("intro-to-computer-science-fall-2026", module14Target.folder, templateRepo, templateBlobSha, frozenRubric);
      expect(evaluatePinned).toHaveBeenCalledWith(expect.objectContaining({
        runCode: false, targetedGeneric: false, targetedModule12: false,
      }));
    } finally {
      policy.mockRestore();
    }
  });

  it("labels a model grade provisional when execution coverage is unverified", async () => {
    const fetcher = fetchRepo({ tree: [files.submission], contentOverrides: { [files.submission.path]: `if __name__ == "__main__": print("hello")` } });
    const runtime = preparedRuntime({ instructions: "Assess the submitted program." });
    vi.mocked(claimRepoGrade).mockResolvedValueOnce({ status: "claimed", claim: { ...claim, mode: "retry" } });
    await expect(runRepoGradeTarget(plan, target, { ...runtime, deadlineMs: Date.now() + 260_000, targetedRun: { runId: "run", lease: "lease" } }))
      .resolves.toMatchObject({ status: "succeeded" });
    expect(runGenericRepoSandbox).toHaveBeenCalledOnce();
    const settlement = vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1];
    expect(settlement).toMatchObject({ outcome: "succeeded", result: { feedback: expect.not.stringContaining("Provisional model assessment"), generalExecutionEvidence: { coverage: { status: "unverified" }, runs: [expect.objectContaining({ entryPoint: "lab/main.py" })] } } });
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(true);
  });
  it("does not present a model score as verified when a source comment is cited", async () => {
    fetchRepo({ tree: [files.submission], contentOverrides: { [files.submission.path]: `# correctness\nif __name__ == "__main__": print("hello")` },
      modelResponse: () => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        overallComment: "Correctness: [lab/main.py:1] identifies the intended correctness check.", rubricResults: [{ area: "Correctness", score: "8/10" }],
      }) }] } }] }) });
    const captured = captureRepoGradeProfile({ accountId: plan.accountId, courseId: plan.courseId, folder: target.folder }, { instructions: "Assess the submitted program." }, grader);
    if (captured.status !== "ready") throw new Error("Invalid profile fixture");
    const receipt = resolveRepoGradeRubric(captured.profile, "Correctness (10 points): Assess correctness.");
    const runtime = { loadPreparedProfile: vi.fn(async () => ({ profile: captured.profile, receipt, cohortId: "8d74ee61-463c-4b3f-af5d-5fc9b55023c1" })) };
    vi.mocked(claimRepoGrade).mockResolvedValueOnce({ status: "claimed", claim: { ...claim, mode: "retry" } });
    await runRepoGradeTarget(plan, target, { ...runtime, deadlineMs: Date.now() + 260_000, targetedRun: { runId: "run", lease: "lease" } });
    expect(vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1]).toMatchObject({ outcome: "succeeded", result: { feedback: expect.not.stringContaining("Provisional model assessment"), generalExecutionEvidence: { coverage: { status: "unverified" } } } });
  });
  it("grades explicit written-only work without pretending to execute it", async () => {
    const essay={...files.submission,path:"lab/essay.txt"};
    fetchRepo({tree:[essay],contentOverrides:{[essay.path]:"A written reflection."},modelResponse:()=>Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({overallComment:"Clear reflection.",rubricResults:[{area:"Essay",score:"8/10",comment:"Clear."}]})}]}}]})});
    const captured=captureRepoGradeProfile({accountId:plan.accountId,courseId:plan.courseId,folder:target.folder},{instructions:"Write a reflection on ethics."},grader);
    if(captured.status!=="ready")throw new Error("Invalid profile fixture");
    const receipt=resolveRepoGradeRubric(captured.profile,"Essay (10 points): Evaluate clarity.");
    vi.mocked(claimRepoGrade).mockResolvedValueOnce({status:"claimed",claim:{...claim,mode:"retry"}});
    const runtime={deadlineMs:Date.now()+260_000,targetedRun:{runId:"run",lease:"lease"},loadPreparedProfile:vi.fn(async()=>({profile:captured.profile,receipt,cohortId:"8d74ee61-463c-4b3f-af5d-5fc9b55023c1"}))};
    await expect(runRepoGradeTarget(plan,target,runtime)).resolves.toMatchObject({status:"succeeded"});
    expect(runGenericRepoSandbox).not.toHaveBeenCalled();
    expect(vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1]).toMatchObject({outcome:"succeeded",result:{generalExecutionEvidence:{policy:"source-only",runs:[],held:[],artifacts:[]}}});
  });
  it("reviews explicitly static SQL without claiming database execution", async () => {
    const query={...files.submission,path:"lab/" + "query.sql"};
    fetchRepo({tree:[query],contentOverrides:{[query.path]:"SELECT * FROM users;"},modelResponse:()=>Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({overallComment:"The SELECT returns all columns.",rubricResults:[{area:"SQL query review",score:"8/10",comment:"Avoid unnecessary columns."}]})}]}}]})});
    const captured=captureRepoGradeProfile({accountId:plan.accountId,courseId:plan.courseId,folder:target.folder},{instructions:"Review the submitted statements."},grader);
    if(captured.status!=="ready")throw new Error("Invalid profile fixture");
    const receipt=resolveRepoGradeRubric(captured.profile,"SQL query review (10 points): Analyze the SQL queries for clarity.");
    vi.mocked(claimRepoGrade).mockResolvedValueOnce({status:"claimed",claim:{...claim,mode:"retry"}});
    const runtime={deadlineMs:Date.now()+260_000,targetedRun:{runId:"run",lease:"lease"},loadPreparedProfile:vi.fn(async()=>({profile:captured.profile,receipt,cohortId:"8d74ee61-463c-4b3f-af5d-5fc9b55023c1"}))};
    await expect(runRepoGradeTarget(plan,target,runtime)).resolves.toMatchObject({status:"succeeded"});
    expect(runGenericRepoSandbox).not.toHaveBeenCalled();
    expect(vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1]).toMatchObject({outcome:"succeeded",result:{generalExecutionEvidence:{policy:"source-only",runs:[],held:[],artifacts:[]}}});
  });
  it("retains a verified binary-only submission as partial rather than reporting no submission", async () => {
    const exe = { ...files.submission, path: "lab/program.exe" };
    const fetcher = fetchRepo({ tree: [exe], contentOverrides: { [exe.path]: Buffer.from([0x4d, 0x5a, 0, 1]) } });
    const runtime = preparedRuntime({ instructions: "Assess the submitted executable." });
    vi.mocked(claimRepoGrade).mockResolvedValueOnce({ status: "claimed", claim: { ...claim, mode: "retry" } });
    await expect(runRepoGradeTarget(plan, target, { ...runtime, deadlineMs: Date.now() + 260_000, targetedRun: { runId: "run", lease: "lease" } }))
      .resolves.toMatchObject({ status: "partial", reason: "execution-unverified" });
    expect(vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1]).toMatchObject({ outcome: "partial", generalExecutionEvidence: { artifacts: [expect.objectContaining({ path: exe.path, kind: "pe", status: "unexamined" })] } });
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
  });
  it("retains unscored source feedback when entry point selection is ambiguous", async () => {
    const first = { ...files.submission, path: "lab/first.py" };
    const second = { ...files.submission, path: "lab/second.py" };
    fetchRepo({ tree: [first, second], contentOverrides: { [first.path]: "print('first')", [second.path]: "print('second')" } });
    const runtime = preparedRuntime({ instructions: "Assess the submitted programs." });
    vi.mocked(claimRepoGrade).mockResolvedValueOnce({ status: "claimed", claim: { ...claim, mode: "retry" } });
    await expect(runRepoGradeTarget(plan, target, { ...runtime, deadlineMs: Date.now() + 260_000, targetedRun: { runId: "run", lease: "lease" } }))
      .resolves.toMatchObject({ status: "partial", reason: "execution-unverified" });
    expect(vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1]).toMatchObject({ outcome: "partial", reviewFeedback: { overall: expect.any(String), rubric: expect.any(Array) } });
    expect(vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1]).not.toHaveProperty("result.score");
  });
  it("runs a pinned x64 Windows-only submission under Wine with explicit provisional evidence", async () => {
    const exe = { ...files.submission, path: "lab/program.exe" };
    const bytes = Buffer.alloc(100); bytes.set([0x4d, 0x5a]); bytes[60] = 64; bytes.set([0x50, 0x45, 0, 0, 0x64, 0x86], 64); bytes.set([0x0b, 0x02], 88);
    const fetcher = fetchRepo({ tree: [exe], contentOverrides: { [exe.path]: bytes } });
    const runtime = preparedRuntime({ instructions: "Assess the submitted executable." });
    vi.mocked(claimRepoGrade).mockResolvedValueOnce({ status: "claimed", claim: { ...claim, mode: "retry" } });
    await expect(runRepoGradeTarget(plan, target, { ...runtime, deadlineMs: Date.now() + 260_000, targetedRun: { runId: "run", lease: "lease" } }))
      .resolves.toMatchObject({ status: "succeeded" });
    expect(runGenericWindowsArtifact).toHaveBeenCalledOnce();
    expect(vi.mocked(settleRepoGrade).mock.calls.at(-1)?.[1]).toMatchObject({ outcome: "succeeded", result: { feedback: expect.not.stringContaining("Provisional model assessment"), generalExecutionEvidence: { coverage: { status: "unverified" }, artifacts: [expect.objectContaining({ path: exe.path, kind: "pe", status: "observed", runtime: "wine", sourceEquivalence: "unverified" })] } } });
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(true);
  });
  it("grades verified extensionless and .text submission files together", async () => {
    const schema = { ...files.submission, path: "lab/schema" };
    const output = { ...files.submission, path: "lab/output.text" };
    const fetcher = fetchRepo({ tree: [files.readme, files.submission, schema, output] });
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "succeeded" });
    const modelCall = fetcher.mock.calls.find(([url]) => url === modelUrl);
    expect(modelCall?.[1].body).toContain("# submission helper lab/schema");
    expect(modelCall?.[1].body).toContain("# submission helper lab/output.text");
  });

  it("includes pinned CSV and TSV content when grading", async () => {
    const csv = { ...files.submission, path: "lab/data.csv" };
    const tsv = { ...files.submission, path: "lab/data.tsv" };
    const fetcher = fetchRepo({ tree: [files.readme, files.submission, csv, tsv], contentOverrides: {
      [csv.path]: "name,value\nAda,1\n", [tsv.path]: "name\tvalue\nAda\t2\n",
    } });
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "succeeded" });
    const modelCall = fetcher.mock.calls.find(([url]) => url === modelUrl);
    expect(modelCall?.[1].body).toContain("Ada,1");
    expect(modelCall?.[1].body).toContain("Ada\\t2");
  });

  it.each(["not\0text", "%PDF-1.7\nprintable body", "value\x01binary"]) (
    "does not send a pinned binary-like CSV to the model (%j)", async (payload) => {
      const csv = { ...files.submission, path: "lab/data.csv" };
      const fetcher = fetchRepo({ tree: [files.submission, csv], contentOverrides: { [csv.path]: payload } });
      expect((await runRepoGradeTarget(plan, target, preparedRuntime())).status).toBe("partial");
      expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
    },
  );

  it.each(["not\0text", "%PDF-1.7\nexample printable body", "value\x01binary", "%!PS-Adobe-3.0\n"]) (
    "does not dispatch a model for extensionless binary-like verified bytes (%j)", async (payload) => {
    const schema = { ...files.submission, path: "lab/schema" };
    const fetcher = fetchRepo({ tree: [files.readme, files.submission, schema], contentOverrides: { "lab/schema": payload } });
    expect((await runRepoGradeTarget(plan, target, preparedRuntime())).status).toBe("partial");
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
  });

  it("rejects an ASCII PDF extensionless blob after the oversized archive falls back to verified raw blobs", async () => {
    const schema = { ...files.submission, path: "lab/schema" };
    const output = { ...files.submission, path: "lab/output.text" };
    const fetcher = fetchRepo({ tree: [files.readme, files.submission, schema, output], oversizedArchive: true, contentOverrides: { "lab/schema": "%PDF-1.7\nprintable body" } });
    expect((await runRepoGradeTarget(plan, target, preparedRuntime())).status).toBe("partial");
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
    expect(fetcher.mock.calls.some(([url]) => url.includes("/git/blobs/"))).toBe(true);
  });
  it("grades only the claimed SHA and exact folder using the restored rubric with code execution off", async () => {
    const fetcher = fetchRepo();
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "succeeded" });

    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      commitUrl, fetcher.treeUrl,
      zipballUrl, downloadUrl, modelUrl,
    ]);
    expect(vi.mocked(claimRepoGrade).mock.invocationCallOrder[0]).toBeLessThan(fetcher.mock.invocationCallOrder[0]);
    expect(vi.mocked(beginRepoGradeDispatch).mock.invocationCallOrder[0]).toBeLessThan(fetcher.mock.invocationCallOrder[4]);
    expect(fetcher.mock.calls.every(([, init]) => init.signal instanceof AbortSignal)).toBe(true);
    const modelRequest = fetcher.mock.calls.find(([url]) => url === modelUrl)?.[1];
    const prompt = JSON.parse(modelRequest?.body as string).contents[0].parts[0].text;
    expect(prompt).toContain(frozenRubric);
    expect(prompt).toContain("Print the answer in a loop.");
    expect(prompt).toContain("captured submission");
    expect(prompt).toContain("lab/helpers/h6.py");
    expect(prompt).not.toContain("WRONG_CASE_FOLDER");
    expect(new Headers(fetcher.mock.calls[2][1].headers).has("authorization")).toBe(true);
    expect(new Headers(fetcher.mock.calls[3][1].headers).has("authorization")).toBe(false);
    expect(settleRepoGrade).toHaveBeenCalledExactlyOnceWith(claim, expect.objectContaining({
      outcome: "succeeded", inputsComplete: true, result: expect.objectContaining({ score: 80 }),
    }));
  });

  it("never grades a partial archive or falls back to a Contents request when an expected file is omitted", async () => {
    const fetcher = fetchRepo({ omitFromArchive: "lab/helpers/h6.py" });
    expect((await runRepoGradeTarget(plan, target, preparedRuntime())).status).toBe("partial");
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      commitUrl, fetcher.treeUrl, zipballUrl, downloadUrl,
    ]);
    expect(beginRepoGradeDispatch).not.toHaveBeenCalled();
    expect(settleRepoGrade).toHaveBeenCalledExactlyOnceWith(claim, { outcome: "partial" });
  });

  it("uses a bounded verified blob fallback for a small folder in an oversized repository", async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const blobRequests = Array.from({ length: 3 }, () => expect.stringMatching(/\/git\/blobs\/[a-f0-9]{40}$/));
    const fetcher = fetchRepo({ tree: [...Object.values(files), { ...files.submission, path: "lab/helper.py" }], oversizedArchive: true });
    expect((await runRepoGradeTarget(plan, target, preparedRuntime())).status).toBe("succeeded");
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      commitUrl, fetcher.treeUrl, zipballUrl, downloadUrl, ...blobRequests, modelUrl,
    ]);

    fetcher.mockClear();
    clock.mockReturnValue(start + 59_999);
    expect((await runRepoGradeTarget(plan, target, preparedRuntime())).status).toBe("succeeded");
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([commitUrl, ...blobRequests, modelUrl]);

    fetcher.mockClear();
    clock.mockReturnValue(start + 60_000);
    expect((await runRepoGradeTarget(plan, target, preparedRuntime())).status).toBe("succeeded");
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      commitUrl, zipballUrl, downloadUrl, ...blobRequests, modelUrl,
    ]);
  });

  it("grades a folder with more than four files in a large repository from exact pinned blobs", async () => {
    const fetcher = fetchRepo({ oversizedArchive: true });
    expect((await runRepoGradeTarget(plan, target, preparedRuntime())).status).toBe("succeeded");
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      commitUrl, fetcher.treeUrl, zipballUrl, downloadUrl,
      ...Array.from({ length: 9 }, () => expect.stringMatching(/\/git\/blobs\/[a-f0-9]{40}$/)), modelUrl,
    ]);
    expect(fetcher.mock.calls.at(-1)?.[1].body).toContain("lab/helpers/h6.py");
    expect(fetcher.mock.calls.at(-1)?.[1].body).not.toContain("WRONG_CASE_FOLDER");
  });

  it("does not request an archive or blobs when the folder exceeds the existing file-count limit", async () => {
    const fetcher = fetchRepo({
      oversizedArchive: true,
      tree: Array.from({ length: 201 }, (_, i) => ({ ...files.submission, path: `lab/file-${i}.py` })),
    });
    expect((await runRepoGradeTarget(plan, target, preparedRuntime())).status).toBe("partial");
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      commitUrl, fetcher.treeUrl,
    ]);
  });

  it("stops fallback at the first throttle and honors cooldown on the next evaluation", async () => {
    const fetcher = fetchRepo({ oversizedArchive: true, throttleAfterBlobs: 1 });
    expect((await runRepoGradeTarget(plan, target, preparedRuntime())).status).toBe("partial");
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      commitUrl, fetcher.treeUrl, zipballUrl, downloadUrl,
      expect.stringMatching(/\/git\/blobs\/[a-f0-9]{40}$/), expect.stringMatching(/\/git\/blobs\/[a-f0-9]{40}$/),
    ]);
    fetcher.mockClear();
    expect((await runRepoGradeTarget(plan, target, preparedRuntime())).status).toBe("partial");
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([commitUrl]);
    expect(beginRepoGradeDispatch).not.toHaveBeenCalled();
  });

  it("authorizes the pinned commit on each grade and reuses the verified archive for one hour", async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const oneHour = 60 * 60_000;
    const fetcher = fetchRepo();
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "succeeded" });

    fetcher.mockClear();
    clock.mockReturnValue(start + oneHour - 1);
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "succeeded" });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      commitUrl, fetcher.treeUrl, modelUrl,
    ]);

    const denied = fetchRepo({ failTree: true });
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "failed" });
    expect(denied).toHaveBeenCalledExactlyOnceWith(commitUrl, expect.objectContaining({ cache: "no-store" }));
    expect(new Headers(denied.mock.calls[0][1].headers).has("authorization")).toBe(true);

    vi.stubGlobal("fetch", fetcher);
    fetcher.mockClear();
    clock.mockReturnValue(start + oneHour);
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "succeeded" });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      commitUrl, zipballUrl, downloadUrl, modelUrl,
    ]);
  });

  it("never starts model work if the dispatch marker response is lost", async () => {
    const fetcher = fetchRepo();
    vi.mocked(beginRepoGradeDispatch).mockRejectedValue(new Error("Lost marker response"));

    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "failed" });
    expect(fetcher.mock.calls.map(([url]) => url)).not.toContain(modelUrl);
    expect(settleRepoGrade).toHaveBeenCalledExactlyOnceWith(claim, { outcome: "failed" });
  });

  it("rejects an evaluator README that differs from the prepared cohort before model dispatch", async () => {
    const fetcher = fetchRepo({ readme: "Different instructions." });
    const runtime = preparedRuntime({}, grader, { path: files.readme.path, instructions: "Original instructions." });
    await expect(runRepoGradeTarget(plan, target, runtime)).resolves.toEqual({ status: "failed" });
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
    expect(beginRepoGradeDispatch).not.toHaveBeenCalled();
  });

  it("uses template instructions without reading the student's README as grading input", async () => {
    const studentReadme = "Student-specific instructions must not be used.";
    const secondReadme = { ...files.readme, path: "lab/docs/readme.txt" };
    const variantReadme = { ...files.readme, path: "lab/assignment-README.md" };
    const htmlReadme = { ...files.readme, path: "lab/README.html" };
    const xmlReadme = { ...files.readme, path: "lab/README.xml" };
    const studentCode = { ...files.submission, path: "lab/readme_processor.py" };
    const fetcher = fetchRepo({ readme: studentReadme, tree: [files.readme, secondReadme, variantReadme, htmlReadme, xmlReadme, studentCode, files.submission] });
    const instructions = "Shared template assignment instructions.";
    const runtime = preparedRuntime({}, grader, { path: null, instructions, template: true });
    await expect(runRepoGradeTarget(plan, target, runtime)).resolves.toEqual({ status: "succeeded" });
    const modelCall = fetcher.mock.calls.find(([url]) => url === modelUrl);
    expect(modelCall?.[1].body).toContain(instructions);
    expect(modelCall?.[1].body).not.toContain("Student-specific instructions must not be used.");
    expect(modelCall?.[1].body).not.toContain("# submission helper lab/docs/readme.txt");
    expect(modelCall?.[1].body).not.toContain("# submission helper lab/assignment-README.md");
    expect(modelCall?.[1].body).not.toContain("# submission helper lab/README.html");
    expect(modelCall?.[1].body).not.toContain("# submission helper lab/README.xml");
    expect(modelCall?.[1].body).toContain("# submission helper lab/readme_processor.py");
    const studentReadmeSha = createHash("sha1").update(`blob ${Buffer.byteLength(studentReadme)}\0`).update(studentReadme).digest("hex");
    expect(fetcher.mock.calls.some(([url]) => url.endsWith(`/git/blobs/${studentReadmeSha}`))).toBe(false);
    const secondReadmeText = "# submission helper lab/docs/readme.txt";
    const secondReadmeSha = createHash("sha1").update(`blob ${Buffer.byteLength(secondReadmeText)}\0`).update(secondReadmeText).digest("hex");
    expect(fetcher.mock.calls.some(([url]) => url.endsWith(`/git/blobs/${secondReadmeSha}`))).toBe(false);
  });

  it.each([undefined, "  "])("fails safely without effective instructions when the pinned README is %s", async (readme) => {
    const fetcher = fetchRepo(readme === undefined ? { tree: [files.submission] } : { readme, tree: [files.readme] });
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "failed" });
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
    expect(settleRepoGrade).toHaveBeenCalledExactlyOnceWith(claim, { outcome: "failed" });
  });

  it("keeps a confirmed no-submission separate when the pinned instructions are present", async () => {
    const fetcher = fetchRepo({ tree: [files.readme] });
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "no-submission" });
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
    expect(settleRepoGrade).toHaveBeenCalledExactlyOnceWith(claim, { outcome: "no-submission", inputsComplete: true });
  });

  it("uses saved fallback instructions when the pinned folder has no README", async () => {
    const fetcher = fetchRepo({ tree: [files.submission] });
    const instructions = "Print the answer in a saved assignment.";
    await expect(runRepoGradeTarget(plan, target, preparedRuntime({ instructions }))).resolves.toEqual({ status: "succeeded" });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      commitUrl, fetcher.treeUrl,
      expect.stringMatching(/\/git\/blobs\/[a-f0-9]{40}$/), modelUrl,
    ]);
    expect(fetcher.mock.calls.find(([url]) => url === modelUrl)?.[1].body).toContain(instructions);
  });

  it("rejects profile settings changed outside the configuration fingerprint", async () => {
    const fetcher = fetchRepo();
    const runtime = preparedRuntime();
    const scope = await runtime.loadPreparedProfile();
    runtime.loadPreparedProfile.mockResolvedValue({ ...scope, profile: { ...scope.profile, instructions: "Different instructions" } });
    await expect(runRepoGradeTarget(plan, target, runtime)).resolves.toEqual({ status: "profile-unavailable" });
    expect(claimRepoGrade).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("checks the actual Gemini request model after asynchronous grading preparation", async () => {
    const fetcher = fetchRepo();
    vi.mocked(collectInlineVisualEvidence).mockImplementationOnce(async () => {
      vi.stubEnv("GEMINI_MODEL", "gemini-other-version");
      return { parts: [], documents: [] };
    });
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "failed" });
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
    expect(settleRepoGrade).toHaveBeenCalledExactlyOnceWith(claim, { outcome: "failed" });
  });

  it("fails safely when the execution deadline passes before model dispatch", async () => {
    const fetcher = fetchRepo();
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    vi.mocked(collectInlineVisualEvidence).mockImplementationOnce(async () => {
      clock.mockReturnValue(start + 60_000);
      return { parts: [], documents: [] };
    });
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "failed" });
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
    expect(settleRepoGrade).toHaveBeenCalledExactlyOnceWith(claim, { outcome: "failed" });
  });

  it("fails safely for a different grader version or before dispatch when GitHub rejects the pinned read", async () => {
    const fetcher = fetchRepo();
    await expect(runRepoGradeTarget(plan, target, preparedRuntime({}, { ...grader, graderVersion: "stale" })))
      .resolves.toEqual({ status: "failed" });
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
    const rejectedFetcher = fetchRepo({ failTree: true });
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "failed" });
    expect(rejectedFetcher).toHaveBeenCalledOnce();
    expect(settleRepoGrade).toHaveBeenLastCalledWith(claim, { outcome: "failed" });
  });

  it("fails closed for a code-execution opt-in until the sandbox has a coordinated policy", async () => {
    const fetcher = fetchRepo();
    await expect(runRepoGradeTarget(plan, target, preparedRuntime({ runCode: true }))).resolves.toEqual({ status: "failed" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(settleRepoGrade).toHaveBeenCalledExactlyOnceWith(claim, { outcome: "failed" });
  });

  it("does not confuse an embedded profile identity with an LLM model", async () => {
    const fetcher = fetchRepo();
    const runtime = preparedRuntime({}, { ...grader, provider: "embedded" });
    await expect(runRepoGradeTarget(plan, target, runtime)).resolves.toEqual({ status: "failed" });
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
    expect(settleRepoGrade).toHaveBeenCalledExactlyOnceWith(claim, { outcome: "failed" });
  });

  it.each([false, true])("grades with the real Embedded evaluator without a dispatch permit when settlement acknowledgement is lost=%s", async (lostAcknowledgement) => {
    vi.mocked(repoGradeAdmissionMode).mockReturnValue("embedded-only");
    const fetcher = fetchRepo();
    const runtime = preparedRuntime({
      rubric: "Source file (10 points): Submit a .py file.",
      instructions: "Submit a Python source file.",
      useReadmeInstructions: false,
      runCode: false,
    }, { provider: "embedded", model: "embedded-deterministic", graderVersion: grader.graderVersion });
    if (lostAcknowledgement) vi.mocked(settleRepoGrade).mockRejectedValueOnce(new Error("Lost response"));

    expect((await runRepoGradeTarget(plan, target, runtime)).status).toBe(lostAcknowledgement ? "unknown" : "succeeded");
    expect(beginRepoGradeDispatch).not.toHaveBeenCalled();
    expect(fetcher.mock.calls.length).toBeGreaterThan(0);
    expect(fetcher.mock.calls.some(([url]) => url === modelUrl)).toBe(false);
    expect(settleRepoGrade).toHaveBeenCalledExactlyOnceWith(claim, expect.objectContaining({
      outcome: "succeeded", inputsComplete: true, result: expect.objectContaining({ score: 100 }),
    }));
  });

  it("rejects a Gemini profile even when an Embedded pilot caller supplies a prepared cohort", async () => {
    vi.mocked(repoGradeAdmissionMode).mockReturnValue("embedded-only");
    const fetcher = fetchRepo();
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: "embedded-profile-required" });
    expect(claimRepoGrade).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([429, 504])("dispatches a single model attempt for HTTP %i and settles by certainty", async (status) => {
    const fetcher = fetchRepo({ modelResponse: () => new Response(null, { status }) });
    const expected = status === 429 ? "failed" : "unknown";
    await expect(runRepoGradeTarget(plan, target, preparedRuntime())).resolves.toEqual({ status: expected });
    expect(fetcher.mock.calls.filter(([url]) => url === modelUrl)).toHaveLength(1);
    expect(settleRepoGrade).toHaveBeenCalledExactlyOnceWith(claim, { outcome: expected });
  });
});
