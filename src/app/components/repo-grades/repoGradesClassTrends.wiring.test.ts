import { readHostSource } from "@/test/material-host-source";
// A16 wave 3 (docs/a16-wave3-scope.md revision 1, section 13.2): AST wiring
// guards over the control-path claims section 7.4 makes, plus the
// declaration/binding claims section 9 makes. Parsed with the TypeScript
// compiler's own parser, never a regex over raw text (section 6's own
// precedent, repoGradesFeedbackAndFiles.wiring.test.ts's R-5e). New file: the
// two hosting wiring files are already 810 lines and long (section 10).
//
// Helpers are DUPLICATED into this file, never imported from another
// *.test.ts (no-cross-test-file-imports).
//
// Wave-3 as-built verification (docs/a16-wave3-verify.md) found 18 fresh
// mutations surviving this suite. This revision closes them: exit rules now
// count every exit-shaped statement kind, not only `if`; the collector and
// the cohort setter are pinned by REFERENCE count, not call count; a wrapper
// attribute rule and a duplicate-element rule guard the mount; and three
// rules are tightened to match scope revision 1's exact wording.
import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript") as typeof import("typescript");
type Node = import("typescript").Node;
type Stmt = import("typescript").Statement;
type Expr = import("typescript").Expression;
type SF = import("typescript").SourceFile;
type Block = import("typescript").Block;
type JsxTag = import("typescript").JsxOpeningElement | import("typescript").JsxSelfClosingElement;
function read(rel: string): string {
  return readHostSource(join(process.cwd(), rel), "utf8");
}

const BULK_HOOK_SOURCE = read("src/app/components/repo-grades/useRepoGradesBulkGrade.ts");
const ACTIONS_HOOK_SOURCE = read("src/app/components/repo-grades/useRepoGradesGradingActions.ts");
const INDEX_SOURCE = read("src/app/components/repo-grades/index.tsx");

const bulkHookFile = ts.createSourceFile("bulk.ts", BULK_HOOK_SOURCE, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const actionsHookFile = ts.createSourceFile("actions.ts", ACTIONS_HOOK_SOURCE, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const indexFile = ts.createSourceFile("index.tsx", INDEX_SOURCE, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

// ---- Generic AST helpers, reused by every A-row and its canary. ----
function isIdent(node: Node | undefined, name: string): boolean {
  return !!node && ts.isIdentifier(node) && node.text === name;
}
function isNullLiteral(node: Node | undefined): boolean {
  return !!node && node.kind === ts.SyntaxKind.NullKeyword;
}
/** `a.b.c` against path ["a","b","c"]; also matches a bare identifier. */
function isPropChain(expr: Expr, path: string[]): boolean {
  const parts: string[] = [];
  let node: Expr = expr;
  while (ts.isPropertyAccessExpression(node)) {
    parts.unshift(node.name.text);
    node = node.expression;
  }
  if (!ts.isIdentifier(node)) return false;
  parts.unshift(node.text);
  return parts.join(".") === path.join(".");
}
/** Finds the Block body of `function name(){}`, `const name = (...)=>{}`, or
 * `const name = async (...)=>{}`, by name, anywhere in `sourceFile`. */
function findFunctionBody(sourceFile: SF, name: string): Block | undefined {
  let found: Block | undefined;
  function visit(node: Node): void {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name && node.body) found = node.body;
    if (ts.isVariableDeclaration(node) && isIdent(node.name, name) && node.initializer) {
      const init = node.initializer;
      if ((ts.isArrowFunction(init) || ts.isFunctionExpression(init)) && ts.isBlock(init.body)) found = init.body;
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return found;
}
/** A Block's DIRECT statements - the control-path instrument: a match found
 * only by scanning this array, never by recursing into an if/loop/callback,
 * IS a direct statement by construction. */
function directStmts(block: Block): Stmt[] {
  return [...block.statements];
}
/** Every occurrence of Identifier `name` anywhere under `root` - a REFERENCE
 * count, not a call count, so an alias's own declaration, a destructure and
 * a property-access name (when it reuses the identifier text) all count. */
function countIdentRefs(root: Node, name: string): number {
  let n = 0;
  (function visit(node: Node): void {
    if (isIdent(node, name)) n += 1;
    ts.forEachChild(node, visit);
  })(root);
  return n;
}
function countCallsTo(root: Node, name: string): number {
  let n = 0;
  (function visit(node: Node): void {
    if (ts.isCallExpression(node) && isIdent(node.expression, name)) n += 1;
    ts.forEachChild(node, visit);
  })(root);
  return n;
}
function countIfStatements(root: Node): number {
  let n = 0;
  (function visit(node: Node): void {
    if (ts.isIfStatement(node)) n += 1;
    ts.forEachChild(node, visit);
  })(root);
  return n;
}
/** Counts every node of any of `kinds` anywhere under `root` - the exit-rule
 * instrument: a `switch`, loop, `try`, labelled or `throw` statement is an
 * exit or a control path the direct-statement enumeration does not name, so
 * revision 1's "exactly the statements listed, in order" is enforced by
 * requiring zero of every OTHER exit-shaped kind, not by re-listing them. */
function countKinds(root: Node, kinds: import("typescript").SyntaxKind[]): number {
  let n = 0;
  (function visit(node: Node): void {
    if (kinds.includes(node.kind)) n += 1;
    ts.forEachChild(node, visit);
  })(root);
  return n;
}
const EXOTIC_EXIT_KINDS = [
  ts.SyntaxKind.SwitchStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.TryStatement,
  ts.SyntaxKind.LabeledStatement,
];
/** True when `stmt` is `<collector>.push(...<chain>)`. */
function isSpreadPush(stmt: Stmt, collector: string, chain: string[]): boolean {
  if (!ts.isExpressionStatement(stmt) || !ts.isCallExpression(stmt.expression)) return false;
  const callee = stmt.expression.expression;
  if (!ts.isPropertyAccessExpression(callee) || !isIdent(callee.expression, collector) || callee.name.text !== "push") return false;
  const [arg] = stmt.expression.arguments;
  return stmt.expression.arguments.length === 1 && ts.isSpreadElement(arg) && isPropChain(arg.expression, chain);
}
function setLastRunCohortCalls(stmts: Stmt[]): import("typescript").CallExpression[] {
  return stmts
    .filter((s): s is import("typescript").ExpressionStatement => ts.isExpressionStatement(s) && ts.isCallExpression(s.expression) && isIdent((s.expression as import("typescript").CallExpression).expression, "setLastRunCohort"))
    .map((s) => s.expression as import("typescript").CallExpression);
}
/** THE shipped collector-declaration predicate (A-2b), lifted out of its
 * describe block so canary S-26 exercises the REAL detector rather than a
 * reimplemented copy (docs/a16-wave3-verify.md section 2: "the canary is
 * decorative"). */
function collectorDecl(stmts: Stmt[]): import("typescript").VariableDeclaration | undefined {
  for (const s of stmts) {
    if (!ts.isVariableStatement(s) || !(s.declarationList.flags & ts.NodeFlags.Const)) continue;
    const [d] = s.declarationList.declarations;
    if (d && isIdent(d.name, "runResults") && d.initializer && ts.isArrayLiteralExpression(d.initializer) && d.initializer.elements.length === 0) return d;
  }
  return undefined;
}
function parseFixture(src: string, tsx = false): SF {
  return ts.createSourceFile("f", src, ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

// ---- A-1: useRepoGradesBulkGrade.ts's gradeOneTarget push ----

describe("A-1: gradeOneTarget's collector push is direct and follows exactly both early-return ifs", () => {
  const body = findFunctionBody(bulkHookFile, "gradeOneTarget")!;
  const stmts = directStmts(body);
  it("collects results after rejecting transport/no-submission exits but before returning an ungraded outcome", () => {
    const idx = stmts.findIndex((s) => isSpreadPush(s, "runResults", ["result", "run", "results"]));
    expect(idx).toBeGreaterThan(-1);
    expect(stmts.slice(0, idx).filter(ts.isIfStatement).map((stmt) => stmt.expression.getText(bulkHookFile)))
      .toEqual(["!isCurrent()", "!isCurrent()", '"error" in result', '"noSubmission" in result']);
    expect(stmts.slice(idx).filter(ts.isIfStatement).map((stmt) => stmt.expression.getText(bulkHookFile)))
      .toEqual(['provisionalOutcome.status === "failed"']);
    expect(countKinds(body, EXOTIC_EXIT_KINDS)).toBe(0);
  });
  it("canary S-25: `if (first) { runResults.push(...) }` is NOT a direct statement", () => {
    const fixture = `const gradeOneTarget = async (t, r) => {
      if ("error" in result) return { rubricUsed: null };
      if ("noSubmission" in result) return { rubricUsed: null };
      if (first) { runResults.push(...result.run.results); }
      return { rubricUsed: result.rubric };
    };`;
    const s = directStmts(findFunctionBody(parseFixture(fixture), "gradeOneTarget")!);
    expect(s.some((x) => isSpreadPush(x, "runResults", ["result", "run", "results"]))).toBe(false);
  });
  it("canary F-7: a third if before the push makes the count wrong", () => {
    const fixture = `const gradeOneTarget = async (t, r) => {
      if ("error" in result) return { rubricUsed: null };
      if ("noSubmission" in result) return { rubricUsed: null };
      if (first?.rubricAreas?.length) return { rubricUsed: result.rubric };
      runResults.push(...result.run.results);
      return { rubricUsed: result.rubric };
    };`;
    expect(countIfStatements(findFunctionBody(parseFixture(fixture), "gradeOneTarget")!)).not.toBe(2);
  });
});

// ---- A-2: useRepoGradesBulkGrade.ts's runBulkGrade ----

describe("A-2: runBulkGrade's refusal, gradeBulkPlan's collector declaration and return", () => {
  const runBulkGradeStmts = directStmts(findFunctionBody(bulkHookFile, "runBulkGrade")!);
  // AMENDED (docs/a26-a27-scope.md section 7, backlog rows A26/A27): (a) used
  // to pin `if (runningFolder !== null) return null;` - a stale RENDER-STATE
  // read (the exact A26 defect: a click from an older render always saw its
  // own render-time `runningFolder`, never a later click's update). The
  // fix's guard reads a `useRef`'s `.current` instead, which is a LIVE read
  // shared by every render's closure. What this enforced before: the refusal
  // is the FIRST direct statement, and its then-branch returns `null`
  // (S-20's own intent). What it enforces now: the same position and the
  // same `null` return, but over a ref condition instead of the old
  // state-comparison - so a regression BACK to the state-based guard (the
  // A26 defect returning) is caught, not silently accepted as "still a
  // guard". (b) and (d) below are retargeted only: the collector and the
  // final return moved from `runBulkGrade`'s own body into the new
  // `gradeBulkPlan` (the worker pool, now called by `runBulkGrade` AFTER it
  // claims its lock) - the collector itself did not change, the function
  // holding it did.
  it("(a) FIRST direct statement checks the current course scope and live lock before admitting a run", () => {
    const first = runBulkGradeStmts[0];
    expect(ts.isIfStatement(first)).toBe(true);
    if (!ts.isIfStatement(first)) return;
    expect(first.expression.getText(bulkHookFile)).toBe("!isCurrent() || runLockRef.current.has(scope)");
    const cond = ts.isBinaryExpression(first.expression) && ts.isCallExpression(first.expression.right)
      && ts.isPropertyAccessExpression(first.expression.right.expression) ? first.expression.right.expression.expression : first.expression;
    if (ts.isPropertyAccessExpression(cond)) {
      expect(ts.isIdentifier(cond.expression)).toBe(true);
      if (ts.isIdentifier(cond.expression)) {
        const refName = cond.expression.text;
        let boundByUseRef = false;
        (function visit(node: Node): void {
          if (
            ts.isVariableDeclaration(node) &&
            isIdent(node.name, refName) &&
            node.initializer &&
            ts.isCallExpression(node.initializer) &&
            isIdent(node.initializer.expression, "useRef")
          )
            boundByUseRef = true;
          ts.forEachChild(node, visit);
        })(bulkHookFile);
        expect(boundByUseRef).toBe(true);
      }
    }
    const ret = ts.isBlock(first.thenStatement) ? first.thenStatement.statements[0] : first.thenStatement;
    expect(ts.isReturnStatement(ret) && isNullLiteral(ret.expression)).toBe(true);
  });
  it("canary: the OLD stale-render-state guard (`if (runningFolder !== null) return null;`) now FAILS this detector - it IS the A26 defect, not an equivalent spelling of it", () => {
    const fixture = `const runBulkGrade = async (p, r) => {
      if (runningFolder !== null) return null;
      return null;
    };`;
    const first = directStmts(findFunctionBody(parseFixture(fixture), "runBulkGrade")!)[0];
    expect(ts.isIfStatement(first)).toBe(true);
    if (!ts.isIfStatement(first)) return;
    const isRefCurrentGuard = ts.isPropertyAccessExpression(first.expression) && first.expression.name.text === "current";
    expect(isRefCurrentGuard).toBe(false);
  });

  // "runResults" is A-1's own collector name - not re-discovered generically,
  // so this row and A-1 name the same identifier by construction.
  const gradeBulkPlanStmts = directStmts(findFunctionBody(bulkHookFile, "gradeBulkPlan")!);
  it("(b) a direct `const runResults: T[] = []` declares the collector, inside gradeBulkPlan", () => {
    expect(collectorDecl(gradeBulkPlanStmts)).toBeTruthy();
  });
  it("(c) runResults is referenced EXACTLY 3 times in the file: its declaration, the one push, and the return", () => {
    expect(countIdentRefs(bulkHookFile, "runResults")).toBe(3);
  });
  it("(d) the LAST direct statement of gradeBulkPlan returns runResults, preceded by an awaited Promise.all", () => {
    const last = gradeBulkPlanStmts[gradeBulkPlanStmts.length - 1];
    expect(ts.isReturnStatement(last) && isIdent(last.expression, "runResults")).toBe(true);
    const hasAwaitedAll = gradeBulkPlanStmts.slice(0, -1).some(
      (s) => ts.isExpressionStatement(s) && ts.isAwaitExpression(s.expression) && ts.isCallExpression(s.expression.expression) && isPropChain(s.expression.expression.expression, ["Promise", "all"])
    );
    expect(hasAwaitedAll).toBe(true);
  });
  it("canary S-26: a useRef-backed collector fails the SHIPPED collectorDecl predicate", () => {
    const fixture = `const gradeBulkPlan = async (p, r) => {
      const runResults = collectorRef.current;
      await Promise.all([]);
      return runResults;
    };`;
    const s = directStmts(findFunctionBody(parseFixture(fixture), "gradeBulkPlan")!);
    expect(collectorDecl(s)).toBeUndefined();
  });
  it.each([
    ["F-1: runResults.length = 0 alongside the real push", "runResults.length = 0;"],
    ["F-2: runResults.splice(0) alongside the real push", "runResults.splice(0);"],
    ["F-3: a duplicated push", "runResults.push(...result.run.results);"],
  ])("canary %s raises the reference count above 3", (_label, extra) => {
    const fixture = `const gradeBulkPlan = async (p, r) => {
      const runResults = [];
      runResults.push(...result.run.results);
      ${extra}
      await Promise.all([]);
      return runResults;
    };`;
    expect(countIdentRefs(parseFixture(fixture), "runResults")).not.toBe(3);
  });
});

// ---- A-3: useRepoGradesGradingActions.ts's handleGradeColumn ----
function containsAwait(node: Node): boolean {
  let found = false;
  (function visit(n: Node): void {
    if (ts.isAwaitExpression(n)) found = true;
    ts.forEachChild(n, visit);
  })(node);
  return found;
}

describe("A-3: handleGradeColumn clears trends only after admission and ignores stale completions", () => {
  const body = findFunctionBody(actionsHookFile, "handleGradeColumn")!;
  const stmts = directStmts(body);
  it("does not clear trends on an empty plan", () => {
    const ifStmt = stmts.filter(ts.isIfStatement).find((stmt) => stmt.expression.getText(actionsHookFile) === "plan.targets.length === 0")!;
    expect(ifStmt).toBeDefined();
    const thenStmts = ts.isBlock(ifStmt.thenStatement) ? [...ifStmt.thenStatement.statements] : [ifStmt.thenStatement];
    expect(setLastRunCohortCalls(thenStmts)).toHaveLength(0);
  });
  it("guards both initial and final course scope, and refuses overlapping manual targets", () => {
    expect(countKinds(body, EXOTIC_EXIT_KINDS)).toBe(0);
    expect(countKinds(body, [ts.SyntaxKind.ThrowStatement])).toBe(0);
    expect(stmts.filter(ts.isIfStatement).map((stmt) => stmt.expression.getText(actionsHookFile)))
      .toEqual(["!isCurrent()", "plan.targets.length === 0", "!release", "!isCurrent()"]);
  });
  it("(a) exactly one setLastRunCohort(null), after the if and before the first await-containing statement", () => {
    const ifIndex = stmts.findIndex(ts.isIfStatement);
    const firstAwaitIndex = stmts.findIndex((s) => containsAwait(s));
    const nullClears = stmts.filter(
      (s, i) => i > ifIndex && i < firstAwaitIndex && ts.isExpressionStatement(s) && ts.isCallExpression(s.expression) && isIdent(s.expression.expression, "setLastRunCohort") && isNullLiteral(s.expression.arguments[0])
    );
    expect(nullClears).toHaveLength(1);
  });
  it("(b) exactly one other setLastRunCohort call, the handler's LAST direct statement, unconditional", () => {
    expect(setLastRunCohortCalls(stmts)).toHaveLength(2); // the attempt-time clear, plus this one
    const last = stmts[stmts.length - 1];
    expect(ts.isExpressionStatement(last) && ts.isCallExpression(last.expression) && isIdent(last.expression.expression, "setLastRunCohort")).toBe(true);
    if (ts.isExpressionStatement(last) && ts.isCallExpression(last.expression)) {
      const [arg] = last.expression.arguments;
      expect(last.expression.arguments).toHaveLength(1);
      expect(ts.isCallExpression(arg) && isIdent(arg.expression, "buildRepoRunCohort")).toBe(true);
    }
  });
  it("(c) the object literal binds folder/courseId/course by shorthand, results to a preceding `const <r> = await runBulkGrade(...)`", () => {
    const last = stmts[stmts.length - 1] as import("typescript").ExpressionStatement;
    const outer = last.expression as import("typescript").CallExpression;
    const inner = outer.arguments[0] as import("typescript").CallExpression; // buildRepoRunCohort(...)
    const literal = inner.arguments[0] as import("typescript").ObjectLiteralExpression;
    const props = new Map<string, Expr>();
    for (const p of literal.properties) {
      if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name)) props.set(p.name.text, p.initializer);
      if (ts.isShorthandPropertyAssignment(p)) props.set(p.name.text, p.name);
    }
    expect(props.size).toBe(4);
    expect(isIdent(props.get("folder"), "folder") && isIdent(props.get("courseId"), "courseId") && isIdent(props.get("course"), "course")).toBe(true);

    const resultsIdent = props.get("results");
    expect(resultsIdent && ts.isIdentifier(resultsIdent)).toBe(true);
    const resultsName = (resultsIdent as import("typescript").Identifier).text;
    const declIndex = stmts.findIndex((s) => {
      if (!ts.isVariableStatement(s) || !(s.declarationList.flags & ts.NodeFlags.Const)) return false;
      const [d] = s.declarationList.declarations;
      if (!d || !isIdent(d.name, resultsName) || !d.initializer || !ts.isAwaitExpression(d.initializer)) return false;
      const wrapped = d.initializer.expression;
      if (!ts.isCallExpression(wrapped) || !ts.isPropertyAccessExpression(wrapped.expression)
        || wrapped.expression.name.text !== "finally" || !isIdent(wrapped.arguments[0], "release")) return false;
      const call = wrapped.expression.expression;
      return ts.isCallExpression(call) && isIdent(call.expression, "runBulkGrade");
    });
    expect(declIndex).toBeGreaterThan(-1);
    expect(declIndex).toBeLessThan(stmts.length - 1);
  });
  it("canary S-24: wrapping the final set in `if (r?.length === 0)` yields a SECOND IfStatement", () => {
    const fixture = `const handleGradeColumn = async (folder) => {
      const plan = buildBulkGradePlan({});
      if (plan.targets.length === 0) { return; }
      setLastRunCohort(null);
      const runResults = await runBulkGrade(plan, resolved);
      if (runResults?.length === 0) { setLastRunCohort(buildRepoRunCohort({ results: runResults, folder, courseId, course })); }
    };`;
    expect(countIfStatements(findFunctionBody(parseFixture(fixture), "handleGradeColumn")!)).toBe(2);
  });
  it("canary F-4: `let <r>` instead of `const <r>` fails the results-binding const check", () => {
    const fixture = `const handleGradeColumn = async (folder) => {
      const plan = buildBulkGradePlan({});
      if (plan.targets.length === 0) { return; }
      setLastRunCohort(null);
      let runResults = await runBulkGrade(plan, resolved);
      runResults = [];
      setLastRunCohort(buildRepoRunCohort({ results: runResults, folder, courseId, course }));
    };`;
    const b = findFunctionBody(parseFixture(fixture), "handleGradeColumn")!;
    const s = directStmts(b);
    const declIndex = s.findIndex((x) => ts.isVariableStatement(x) && (x.declarationList.flags & ts.NodeFlags.Const) && isIdent(x.declarationList.declarations[0]?.name, "runResults"));
    expect(declIndex).toBe(-1);
  });
  it.each([
    ["F-5: a while-exit before the final set", "while (runResults?.length) return;"],
    ["F-5b: a switch-exit before the final set", "switch (runResults?.length) { case 0: break; default: return; }"],
    ["F-6: a short-circuit throw before the final set", "runResults?.length && (() => { throw new Error(\"x\"); })();"],
  ])("canary %s trips the exotic-exit or return count", (_label, extra) => {
    const fixture = `const handleGradeColumn = async (folder) => {
      const plan = buildBulkGradePlan({});
      if (plan.targets.length === 0) { return; }
      setLastRunCohort(null);
      const runResults = await runBulkGrade(plan, resolved);
      ${extra}
      setLastRunCohort(buildRepoRunCohort({ results: runResults, folder, courseId, course }));
    };`;
    const b = findFunctionBody(parseFixture(fixture), "handleGradeColumn")!;
    const bad = countKinds(b, EXOTIC_EXIT_KINDS) > 0 || countKinds(b, [ts.SyntaxKind.ThrowStatement]) > 0 || countKinds(b, [ts.SyntaxKind.ReturnStatement]) !== 1;
    expect(bad).toBe(true);
  });
});

// ---- A-4: the course-switch clear ----

describe("A-4: the course-switch branch clears lastRunCohort", () => {
  it("clears the run cohort in the course and edit-scope reset branch", () => {
    let found = false;
    (function visit(node: Node): void {
      if (ts.isIfStatement(node) && node.expression.getText() === "courseId !== columnPostingResetForCourse || cellScope !== columnPostingScope") {
        const thenStmts = ts.isBlock(node.thenStatement) ? [...node.thenStatement.statements] : [node.thenStatement];
        found = thenStmts.some((s) => ts.isExpressionStatement(s) && ts.isCallExpression(s.expression) && isIdent(s.expression.expression, "setLastRunCohort") && isNullLiteral(s.expression.arguments[0]));
      }
      ts.forEachChild(node, visit);
    })(actionsHookFile);
    expect(found).toBe(true);
  });
});

// ---- A-5: trendsEntry and the hook's surrounding invariants ----

describe("A-5: trendsEntry, and the hook's other invariants", () => {
  const stmts = directStmts(findFunctionBody(actionsHookFile, "useRepoGradesGradingActions")!);
  it("a direct statement: trendsEntry = repoRunTrendsEntry(lastRunCohort, courseId), both bare identifiers", () => {
    const decl = stmts.find((s) => ts.isVariableStatement(s) && isIdent(s.declarationList.declarations[0]?.name, "trendsEntry")) as import("typescript").VariableStatement | undefined;
    expect(decl).toBeTruthy();
    const init = decl!.declarationList.declarations[0].initializer;
    expect(init && ts.isCallExpression(init) && isIdent(init.expression, "repoRunTrendsEntry")).toBe(true);
    if (init && ts.isCallExpression(init)) {
      expect(init.arguments).toHaveLength(2);
      expect(isIdent(init.arguments[0], "lastRunCohort") && isIdent(init.arguments[1], "courseId")).toBe(true);
    }
  });
  it("the returned object literal includes trendsEntry; hasTrendableResults is unreferenced", () => {
    const returnStmt = stmts.find(ts.isReturnStatement) as import("typescript").ReturnStatement | undefined;
    expect(returnStmt?.expression && ts.isObjectLiteralExpression(returnStmt.expression)).toBe(true);
    const props = (returnStmt!.expression as import("typescript").ObjectLiteralExpression).properties;
    expect(props.some((p) => ts.isShorthandPropertyAssignment(p) && p.name.text === "trendsEntry")).toBe(true);
    expect(countIdentRefs(actionsHookFile, "hasTrendableResults")).toBe(0);
  });
  it("setLastRunCohort is REFERENCED (not merely called) exactly 4 times: the useState binding, plus A-3a/A-3b/A-4's calls", () => {
    expect(countIdentRefs(actionsHookFile, "setLastRunCohort")).toBe(4);
    expect(countCallsTo(actionsHookFile, "setLastRunCohort")).toBe(3);
  });
  it("canary F-13: an alias (`const clearTrends = setLastRunCohort`) raises the reference count above 4", () => {
    const fixture = `function useRepoGradesGradingActions() {
      const [lastRunCohort, setLastRunCohort] = useState(null);
      const clearTrends = setLastRunCohort;
      if (courseId !== columnPostingResetForCourse) { setLastRunCohort(null); }
      const handleGradeColumn = async (folder) => {
        const plan = buildBulkGradePlan({});
        if (plan.targets.length === 0) { clearTrends(null); return; }
        setLastRunCohort(null);
        const runResults = await runBulkGrade(plan, resolved);
        setLastRunCohort(buildRepoRunCohort({ results: runResults, folder, courseId, course }));
      };
    }`;
    expect(countIdentRefs(parseFixture(fixture), "setLastRunCohort")).not.toBe(4);
  });
});

// ---- A-6/A-7/A-8: index.tsx's mount, its label, and their source position ----
function skipParens(node: Node): Node {
  return ts.isParenthesizedExpression(node.parent) ? node.parent : node;
}
function isDefaultExportedFunction(node: Node | undefined): boolean {
  if (!node || !ts.isFunctionDeclaration(node)) return false;
  const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return !!mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) && !!mods?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
}
function enclosingFunction(node: Node): Node | undefined {
  let n: Node | undefined = node.parent;
  while (n && !ts.isFunctionDeclaration(n) && !ts.isArrowFunction(n) && !ts.isFunctionExpression(n)) n = n.parent;
  return n;
}
function isAccountRenderRoot(node: Node | undefined): boolean {
  if (!node || !ts.isFunctionDeclaration(node) || !isIdent(node.name, "AccountRepoGradesTab")) return false;
  if (!ts.isSourceFile(node.parent)) return false;
  const source = node.parent;
  const [mount] = findJsxSelfClosing(source, "AccountRepoGradesTab");
  if (!mount || countAnyJsxByTag(source, "AccountRepoGradesTab") !== 1) return false;
  const choice = mount.parent;
  if (!ts.isConditionalExpression(choice) || choice.whenTrue !== mount) return false;
  if (!isNullLiteral(choice.whenFalse) || choice.condition.getText() !== "!loading && user") return false;
  const attrs = mount.attributes.properties.map((prop) => prop.getText());
  if (attrs.length !== 2 || !attrs.includes("key={user.id}") || !attrs.includes("accountId={user.id}")) return false;
  const returned = choice.parent;
  if (!ts.isReturnStatement(returned)) return false;
  const entry = enclosingFunction(returned);
  return !!entry && ts.isFunctionDeclaration(entry) && isDefaultExportedFunction(entry)
    && returned.parent === entry.body;
}
/** The saved-data section lives within the settings accordion. Every
 * intervening gate must allow a valid trends entry to reach the render root. */
function settingsPathFromTrendsWrapper(wrapper: Node): import("typescript").JsxElement | null {
  let node = skipParens(wrapper);
  const bin = node.parent;
  if (!ts.isBinaryExpression(bin) || bin.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return null;
  if (!isIdent(bin.left, "trendsEntry") || bin.right !== node) return null;
  node = skipParens(bin);
  if (!ts.isJsxExpression(node.parent)) return null;
  const section = node.parent.parent;
  if (!ts.isJsxElement(section) || section.openingElement.tagName.getText() !== "section") return null;
  const outer = section.parent;
  if (!ts.isBinaryExpression(outer) || outer.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken || outer.right !== section
      || !ts.isParenthesizedExpression(outer.left) || outer.left.expression.getText() !== "course && cellDraft || trendsEntry") return null;
  if (!ts.isJsxExpression(outer.parent)) return null;
  const details = outer.parent.parent;
  if (!ts.isJsxElement(details) || details.openingElement.tagName.getText() !== "AccordionDetails") return null;
  const accordion = details.parent;
  if (!ts.isJsxElement(accordion) || accordion.openingElement.tagName.getText() !== "Accordion") return null;
  if (accordion.openingElement.attributes.properties.some((prop) => !ts.isJsxAttribute(prop) || ["disabled", "expanded"].includes(prop.name.getText()))) return null;
  if (!accordion.children.some((child) => ts.isJsxElement(child) && child.openingElement.tagName.getText() === "AccordionSummary")) return null;
  if (!ts.isJsxFragment(accordion.parent)) return null;
  const up = skipParens(accordion.parent);
  if (!ts.isReturnStatement(up.parent) || !ts.isBlock(up.parent.parent)) return null;
  const fn = enclosingFunction(up.parent);
  if (!fn || !ts.isFunctionDeclaration(fn) || fn.body !== up.parent.parent) return null;
  return isAccountRenderRoot(fn) ? accordion : null;
}
function findJsxSelfClosing(root: Node, tagName: string): import("typescript").JsxSelfClosingElement[] {
  const found: import("typescript").JsxSelfClosingElement[] = [];
  (function visit(node: Node): void {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText() === tagName) found.push(node);
    ts.forEachChild(node, visit);
  })(root);
  return found;
}
/** Every element with `tagName`, self-closing OR open/close - a duplicate
 * mounted as `<Tag ...></Tag>` is a JsxElement, not a JsxSelfClosingElement,
 * so an "exactly one" check must count both forms (F-16). */
function countAnyJsxByTag(root: Node, tagName: string): number {
  let n = 0;
  (function visit(node: Node): void {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText() === tagName) n += 1;
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText() === tagName) n += 1;
    ts.forEachChild(node, visit);
  })(root);
  return n;
}
function containsTag(node: Node, tagName: string): boolean {
  let found = false;
  (function visit(n: Node): void {
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && n.tagName.getText() === tagName) found = true;
    ts.forEachChild(n, visit);
  })(node);
  return found;
}
/** Every JsxOpeningElement/JsxSelfClosingElement from `start` up to the
 * source file - the wrapper-attribute rule walks this list. */
function ancestorTags(start: Node): JsxTag[] {
  const tags: JsxTag[] = [];
  let n: Node | undefined = start;
  while (n) {
    if (ts.isJsxElement(n)) tags.push(n.openingElement);
    if (ts.isJsxSelfClosingElement(n)) tags.push(n);
    n = n.parent;
  }
  return tags;
}
/** `hidden`, any `aria-hidden*`, or a `style`/`className` whose text hides
 * the element (`hidden`, `display: none`, `visibility: hidden`) - the exact
 * set the wrapper-attribute rule (brief FIX 4) forbids on any ancestor of
 * the mount, justified because each is a way to keep an element in the DOM
 * while removing its visible/AT-exposed leverage, which is the class F-9
 * and F-14 demonstrated. */
function hidingAttrNames(el: JsxTag): string[] {
  const bad: string[] = [];
  for (const p of el.attributes.properties) {
    if (!ts.isJsxAttribute(p)) continue;
    const n = p.name.getText();
    if (n === "hidden" || n.startsWith("aria-hidden")) bad.push(n);
    if ((n === "style" || n === "className") && /hidden|display:\s*none|visibility:\s*hidden/i.test(p.getText())) bad.push(n);
  }
  return bad;
}
/** The fixture shapes section 13.2 requires as canaries for the mount
 * gate, each expected to fail. */
const A6_ACCOUNT_ENTRY = `export default function RepoGradesTab() {
  return !loading && user ? <AccountRepoGradesTab key={user.id} accountId={user.id} /> : null;
}`;
const A6_MOUNT = '<ClassTrendsPanel entry={trendsEntry} defaultExpanded />';
const A6_GATE = `trendsEntry && (<div>${A6_MOUNT}</div>)`;
function trendsFixture(gate: string, name = "AccountRepoGradesTab", entry = A6_ACCOUNT_ENTRY, accordion = "<Accordion>"): string {
  return `${entry} function ${name}() {
    return (<>${accordion}<AccordionSummary>Grading settings</AccordionSummary><AccordionDetails>
      {(course && cellDraft || trendsEntry) && <section>{${gate}}</section>}
    </AccordionDetails></Accordion></>);
  }`;
}
const A6_CANARIES: Array<[string, string]> = [
  [
    "a correct gate wrapping a negated one",
    trendsFixture(`trendsEntry && (<div>{!trendsEntry && ${A6_MOUNT}}</div>)`),
  ],
  [
    "S-23a: left operand is not bare trendsEntry",
    trendsFixture(`model && ${A6_GATE}`),
  ],
  [
    "S-23b: a ConditionalExpression sits on the path",
    trendsFixture(`flag ? (${A6_GATE}) : null`),
  ],
  [
    "F-8: the wrapping return belongs to a non-default, non-exported function",
    trendsFixture(A6_GATE, "helperRender", ""),
  ],
  [
    "the account render component is unreachable from the default export",
    trendsFixture(A6_GATE, "AccountRepoGradesTab", "export default function RepoGradesTab() { return null; }"),
  ],
  ["the accordion cannot be opened", trendsFixture(A6_GATE, "AccountRepoGradesTab", A6_ACCOUNT_ENTRY, "<Accordion expanded={false}>")],
  ["the saved-data section excludes valid trends", trendsFixture(A6_GATE).replace("(course && cellDraft || trendsEntry)", "(course && cellDraft)")],
];

describe("A-6: index.tsx mounts exactly one ClassTrendsPanel, gated by the enumerated path, no hiding ancestor", () => {
  const panels = findJsxSelfClosing(indexFile, "ClassTrendsPanel");
  it("imports the default export from ../drafted-grades/ClassTrendsPanel", () => {
    expect(/import\s+ClassTrendsPanel\s+from\s+"\.\.\/drafted-grades\/ClassTrendsPanel"/.test(INDEX_SOURCE)).toBe(true);
  });
  it("exactly one ClassTrendsPanel element in EITHER form, entry={trendsEntry} (bare), defaultExpanded with NO value", () => {
    expect(countAnyJsxByTag(indexFile, "ClassTrendsPanel")).toBe(1);
    expect(panels).toHaveLength(1);
    const [panel] = panels;
    const entryAttr = panel.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === "entry") as import("typescript").JsxAttribute | undefined;
    expect(entryAttr?.initializer && ts.isJsxExpression(entryAttr.initializer) && isIdent(entryAttr.initializer.expression, "trendsEntry")).toBe(true);
    const expandedAttr = panel.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === "defaultExpanded") as import("typescript").JsxAttribute | undefined;
    expect(expandedAttr && expandedAttr.initializer === undefined).toBe(true);
  });
  it("the enumerated ancestor path reaches the default export through the account render component", () => {
    expect(ts.isJsxElement(panels[0].parent)).toBe(true);
    expect(settingsPathFromTrendsWrapper(panels[0].parent)).not.toBeNull();
  });
  it("canary: the current account-keyed settings path is accepted", () => {
    const [panel] = findJsxSelfClosing(parseFixture(trendsFixture(A6_GATE), true), "ClassTrendsPanel");
    expect(settingsPathFromTrendsWrapper(panel.parent)).not.toBeNull();
  });
  it("no ancestor from the panel to the render root carries a hiding attribute", () => {
    expect(ancestorTags(panels[0]).flatMap(hidingAttrNames)).toEqual([]);
  });
  it("canary F-9: a `<div hidden>` wrapper is flagged by the hiding-attribute walk", () => {
    const fixture = `function C() { return (<>{trendsEntry && (<div hidden><ClassTrendsPanel entry={trendsEntry} defaultExpanded /></div>)}</>); }`;
    const [panel] = findJsxSelfClosing(parseFixture(fixture, true), "ClassTrendsPanel");
    expect(ancestorTags(panel).flatMap(hidingAttrNames)).not.toEqual([]);
  });
  it("canary F-16: a second open/close ClassTrendsPanel raises the any-form count above 1", () => {
    const fixture = `function C() { return (<>{trendsEntry && (<div><ClassTrendsPanel entry={trendsEntry} defaultExpanded /></div>)}<ClassTrendsPanel entry={trendsEntry} defaultExpanded></ClassTrendsPanel></>); }`;
    expect(countAnyJsxByTag(parseFixture(fixture, true), "ClassTrendsPanel")).not.toBe(1);
  });

  it.each(A6_CANARIES)("canary: %s -> fails", (_label, fixture) => {
    const [panel] = findJsxSelfClosing(parseFixture(fixture, true), "ClassTrendsPanel");
    const passes = ts.isJsxElement(panel.parent) && settingsPathFromTrendsWrapper(panel.parent) !== null;
    expect(passes).toBe(false);
  });
});

describe("A-7: the label sits inside the panel's own wrapper, imported from the leaf, with no role/aria/hiding attribute", () => {
  it("exactly one repoRunTrendsLabel(trendsEntry) call, inside a role/aria/hiding-free <p> that is a sibling of the panel, in the SAME wrapper", () => {
    const calls: import("typescript").CallExpression[] = [];
    (function visit(node: Node): void {
      if (ts.isCallExpression(node) && isIdent(node.expression, "repoRunTrendsLabel")) calls.push(node);
      ts.forEachChild(node, visit);
    })(indexFile);
    expect(calls).toHaveLength(1);
    expect(calls[0].arguments).toHaveLength(1);
    expect(isIdent(calls[0].arguments[0], "trendsEntry")).toBe(true);

    let node: Node = calls[0];
    expect(ts.isJsxExpression(node.parent)).toBe(true);
    node = node.parent;
    const pElement = node.parent;
    expect(ts.isJsxElement(pElement) && pElement.openingElement.tagName.getText() === "p").toBe(true);
    if (ts.isJsxElement(pElement)) {
      // .getText(), not .text: JsxAttributeName is Identifier | JsxNamespacedName,
      // and only the former has .text - getText() handles both without a cast,
      // and a namespaced name (`ns:role`) correctly never matches either literal.
      expect(pElement.openingElement.attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText() === "role")).toBe(false);
      expect(hidingAttrNames(pElement.openingElement)).toEqual([]);
    }
    const [panel] = findJsxSelfClosing(indexFile, "ClassTrendsPanel");
    expect(pElement.parent).toBe(panel.parent);
    expect(/import\s*\{\s*repoRunTrendsLabel\s*\}\s*from\s*"\.\/classTrendsFolderEntry"/.test(INDEX_SOURCE)).toBe(true);
  });
  it("canary F-14: `<p hidden>` is flagged by the same hiding-attribute check", () => {
    const fixture = `function C() { return (<p hidden className="x">{repoRunTrendsLabel(trendsEntry)}</p>); }`;
    const fragment = parseFixture(fixture, true);
    let pElement: import("typescript").JsxElement | undefined;
    (function visit(n: Node): void {
      if (ts.isJsxElement(n) && n.openingElement.tagName.getText() === "p") pElement = n;
      ts.forEachChild(n, visit);
    })(fragment);
    expect(hidingAttrNames(pElement!.openingElement)).not.toEqual([]);
  });
});

describe("A-8: source position and binding", () => {
  it("the settings accordion, status message and gradebook keep their top-level order", () => {
    const [panel] = findJsxSelfClosing(indexFile, "ClassTrendsPanel");
    const settings = settingsPathFromTrendsWrapper(panel.parent);
    expect(settings).not.toBeNull();
    const fragment = settings!.parent as import("typescript").JsxFragment;
    const children = fragment.children.filter((c) => !(ts.isJsxText(c) && c.text.trim() === ""));
    const postSummaryIndex = children.findIndex((c) => ts.isJsxExpression(c) && c.expression && ts.isBinaryExpression(c.expression) && isIdent(c.expression.left, "postSummary"));
    const gridIndex = children.findIndex((c) => containsTag(c, "RepoGradesGrid"));
    const settingsIndex = children.indexOf(settings!);
    expect(settingsIndex).toBeGreaterThan(-1);
    expect(postSummaryIndex).toBeGreaterThan(-1);
    expect(gridIndex).toBeGreaterThan(-1);
    expect(settingsIndex).toBeLessThan(postSummaryIndex);
    expect(postSummaryIndex).toBeLessThan(gridIndex);
  });
  it("hasTrendableResults is unreferenced, and trendsEntry is bound by the useRepoGradesGradingActions(...) call's own destructure", () => {
    expect(countIdentRefs(indexFile, "hasTrendableResults")).toBe(0);
    let boundToHookCall = false;
    (function visit(node: Node): void {
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isCallExpression(node.initializer) && isIdent(node.initializer.expression, "useRepoGradesGradingActions") && ts.isObjectBindingPattern(node.name)) {
        if (node.name.elements.some((e) => isIdent(e.name, "trendsEntry"))) boundToHookCall = true;
      }
      ts.forEachChild(node, visit);
    })(indexFile);
    expect(boundToHookCall).toBe(true);
  });
  it("W2-17: the mount carries an identity attribute whose object literal's kind is the string literal 'unavailable'", () => {
    const [panel] = findJsxSelfClosing(indexFile, "ClassTrendsPanel");
    const identityAttr = panel.attributes.properties.find(
      (p) => ts.isJsxAttribute(p) && p.name.getText() === "identity"
    ) as import("typescript").JsxAttribute | undefined;
    expect(identityAttr, "no identity= attribute on the ClassTrendsPanel mount").toBeTruthy();
    const init = identityAttr!.initializer;
    expect(init && ts.isJsxExpression(init)).toBe(true);
    if (!init || !ts.isJsxExpression(init) || !init.expression) return;
    expect(ts.isObjectLiteralExpression(init.expression)).toBe(true);
    if (!ts.isObjectLiteralExpression(init.expression)) return;
    const kindProp = init.expression.properties.find(
      (p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === "kind"
    ) as import("typescript").PropertyAssignment | undefined;
    expect(kindProp, "no kind property on the identity object literal").toBeTruthy();
    const kindInit = kindProp!.initializer;
    expect(ts.isStringLiteral(kindInit) && kindInit.text === "unavailable").toBe(true);
  });

  it("canary W2-17A: deleting the identity= attribute from the mount fails the check above", () => {
    const fixture = `function C() { return (<>{trendsEntry && (<div><ClassTrendsPanel entry={trendsEntry} defaultExpanded /></div>)}</>); }`;
    const [panel] = findJsxSelfClosing(parseFixture(fixture, true), "ClassTrendsPanel");
    const identityAttr = panel.attributes.properties.find(
      (p) => ts.isJsxAttribute(p) && p.name.getText() === "identity"
    );
    expect(identityAttr).toBeUndefined();
  });

  it("canary W2-17B: passing kind: 'per-result' fails the string-literal check above", () => {
    const fixture = `function C() { return (<>{trendsEntry && (<div><ClassTrendsPanel entry={trendsEntry} defaultExpanded identity={{ kind: "per-result" }} /></div>)}</>); }`;
    const [panel] = findJsxSelfClosing(parseFixture(fixture, true), "ClassTrendsPanel");
    const identityAttr = panel.attributes.properties.find(
      (p) => ts.isJsxAttribute(p) && p.name.getText() === "identity"
    ) as import("typescript").JsxAttribute;
    const init = identityAttr.initializer;
    if (!init || !ts.isJsxExpression(init) || !init.expression || !ts.isObjectLiteralExpression(init.expression)) {
      throw new Error("fixture did not parse as expected");
    }
    const kindProp = init.expression.properties.find(
      (p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === "kind"
    ) as import("typescript").PropertyAssignment;
    const kindInit = kindProp.initializer;
    expect(ts.isStringLiteral(kindInit) && kindInit.text === "unavailable").toBe(false);
  });

  it("canary F-12: a locally rebuilt `{ trendsEntry }` (not the hook call's destructure) fails the binding check", () => {
    const fixture = `function C() {
      const { model } = useRepoGradesGradingActions({});
      const { trendsEntry } = { trendsEntry: null };
      return trendsEntry;
    }`;
    const f = parseFixture(fixture, true);
    let boundToHookCall = false;
    (function visit(node: Node): void {
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isCallExpression(node.initializer) && isIdent(node.initializer.expression, "useRepoGradesGradingActions") && ts.isObjectBindingPattern(node.name)) {
        if (node.name.elements.some((e) => isIdent(e.name, "trendsEntry"))) boundToHookCall = true;
      }
      ts.forEachChild(node, visit);
    })(f);
    expect(boundToHookCall).toBe(false);
  });
});
