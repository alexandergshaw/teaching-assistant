import { describe, expect, it } from "vitest";
import { hasModule14SourceAssessment } from "./module14-source-assessment";
import { MODULE14_FOLDER } from "./module14-optional-artifact";

const lines = [
  ["Patterns.java", "manager.subscribe(observer);"],
  ["patterns.cpp", "format.setStrategy(upper);"],
  ["patterns.py", "config = ConfigManager.instance()"],
];
const files = lines.map(([name, content]) => ({ path: MODULE14_FOLDER + "/" + name, content, truncated: false }));
const areas = ["Singleton", "Observer", "Strategy", "Demonstration"];
const references = [2, 0, 1, 2].map(index => `Source shows [[${lines[index][0]}|${lines[index][1]}]].`);
const assessment = (comments = references) => ({ overallComment: "Source assessment.", strengths: "", improvements: "", resubmitNotice: "",
  rubricAreas: areas.map((area, i) => ({ area, comment: comments[i], score: "25/25" })) });
describe("source-only rubric evidence", () => {
  it("accepts exact evidence from every required language and criterion", () => {
    expect(hasModule14SourceAssessment(assessment(), files, areas)).toBe(true);
  });
  it.each(["missing source", "truncated", "absent quote", "incorrect quote", "wrong path", "uncovered language", "false execution", "extra criterion"])("holds %s for review", scenario => {
    const grade = assessment(), source = files.map(file => ({ ...file }));
    if (scenario === "missing source") source.pop();
    if (scenario === "truncated") source[1].truncated = true;
    if (scenario === "absent quote") grade.rubricAreas[0].comment = "Looks good.";
    if (scenario === "incorrect quote") grade.rubricAreas[0].comment = "[[patterns.py|print(1234)]]";
    if (scenario === "wrong path") grade.rubricAreas[0].comment = "[[README.md|manager.subscribe(observer);]]";
    if (scenario === "uncovered language") grade.rubricAreas[2].comment = references[0];
    if (scenario === "false execution") grade.strengths = "The tests passed.";
    if (scenario === "extra criterion") grade.rubricAreas[2].area = "Invented";
    expect(hasModule14SourceAssessment(grade, source, areas)).toBe(false);
  });
});
