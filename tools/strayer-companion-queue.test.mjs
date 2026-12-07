import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { parse, HTMLElement } from "node-html-parser";

const source = readFileSync(new URL("./strayer-companion/submission-queue.js", import.meta.url), "utf8");
const context = vm.createContext({ URL, URLSearchParams });
vm.runInContext(source, context);
const path = "https://canvas.strayer.edu/courses/12/gradebook/speed_grader?assignment_id=34&student_id=";
const first = path + "56";
const second = path + "57";
const title = "Week 9 - Submit Extra Credit Quiz Results";
const row = (url, courseCode = "CIS376") => ({ url, courseCode, title });
const next = (previous, rows) => context.nextQueueAttempt(previous, rows);
assert.equal(next([first], [row(first)]), null);
assert.equal(next([first], [row(first), row(second)]), second);
for (const mismatched of ["CIS110", "CIS3760", "CIS261", ""]) {
  assert.equal(next([first], [row(second, mismatched)]), null);
}
for (const untrusted of [second.replace("canvas.strayer.edu", "canvas.strayer.edu.invalid"), second.replace("https:", "http:")]) {
  assert.throws(() => next([first], [row(untrusted)]), /verifiable Strayer SpeedGrader/);
}
console.log("PASS queue selects only a fresh CIS376 attempt on the exact Strayer origin");

const fac = "https://fac.strayer.edu/grading/needs-grading";
const element = (value, query = {}) => ({
  innerText: value, textContent: value, getClientRects: () => [{}],
  querySelectorAll: selector => query[selector] || []
});
const makeRow = (course, assignment, links) => element("", {
  ":scope > td,:scope > [role=cell],:scope > [role=gridcell]": [element(course), element(assignment)],
  "a[href]": links.map(href => ({href}))
});
const makeTable = (rows, value = "") => element(value, {
  "thead th,[role=columnheader]": [element("Course"), element("Assignment")],
  "tbody tr,[role=row]": rows
});
const read = (tables, busy = false) => {
  context.location = { href: fac };
  context.document = {
    querySelectorAll: () => tables,
    querySelector: selector => selector === "[aria-busy=true]" && busy ? {} : null
  };
  return context.readFacQueue(fac);
};
const mixed=read([makeTable([makeRow("CIS110", title, [first]), makeRow("CIS376", title, [second])])]);
assert.equal(mixed.ok,true);
assert.equal(next([],mixed.value),second);
assert.equal(read([makeTable([], "No submissions")]).ok,true);
assert.equal(read([makeTable([], "Loading")]).ok,false);
assert.equal(read([makeTable([]),makeTable([])]).ok,false);
assert.equal(read([makeTable([], "No submissions")],true).ok,false);
const ambiguous = read([makeTable([makeRow("CIS376",title,[first,second])])]);
assert.throws(()=>next([],ambiguous.value),/verifiable Strayer SpeedGrader/);
context.location = {href: fac + "/other"};
assert.equal(context.readFacQueue(fac).ok,false);
console.log("PASS queue parser verifies origin, unique table, empty queue, loading state and single attempt destination");

// The live FAC table places the section beside the learner, not in a Course column.
// Only synthetic identities, dates and numeric attempt IDs appear in this fixture.
const facHeaders = ["", "Name", "Grade", "Item", "Prev", "Submitted", "Group", "Tags", ""];
const actualTitle = "Week 10 - Submit Extra Credit Quiz Results";
const actualAttempt = second + "&facAttempt=2";
const canonicalAttempt = path.replace("student_id=", "facAttempt=2&student_id=") + "57";
const liveShapeRow = (section, itemUrl) => `<tr>
  <td></td><td class="td-user td-learner"><button class="toggle-user">Example Learner <span class="fwn">${section}</span></button></td>
  <td></td><td><a href="${itemUrl.replaceAll("&","&amp;")}" target="_blank">${actualTitle}</a></td>
  <td></td><td>Dec 6 at 2:01 PM</td><td></td><td></td><td></td>
</tr>`;
const pageSize = '<label><select><option name="pagination" value="1"><span>1-2</span></option></select><b>of 2</b></label>';
const html = `${pageSize}<table><thead><tr>${facHeaders.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>
${liveShapeRow("CIS110-001-1268",first + "&facAttempt=1")}
${liveShapeRow("CIS376-002-1268",actualAttempt)}
</tbody></table>${pageSize}`;
function readLiveShape(markup) {
  const root = parse(markup);
  for (const node of root.querySelectorAll("*")) {
    node.getClientRects = () => [{}];
    if (node.tagName === "SELECT") { node.selectedOptions = [node.querySelector("option")]; node.selectedIndex = 0; node.options = node.querySelectorAll("option"); }
    if (node.hasAttribute("href")) node.href = node.getAttribute("href");
  }
  context.location = { href: fac };
  context.document = root;
  context.HTMLElement = HTMLElement;
  return context.readFacQueue(fac);
}
const actual = readLiveShape(html);
assert.equal(actual.ok,true,actual.error);
assert.equal(next([],actual.value),canonicalAttempt);
assert.equal(next([canonicalAttempt],actual.value),null);
assert.equal(next([],readLiveShape(html.replace("CIS376-002-1268","CIS261-002-1268")).value),null);
console.log("PASS live FAC Name/Item/Submitted table markup and attempt revision links");
const additional = Array.from({length:110}, (_,i)=>liveShapeRow("CIS261-001-1268",path+(1000+i)+"&facAttempt=1")).join("");
const fullQueue = html.replace("</tbody>",additional+"</tbody>").replaceAll("1-2</span>","1-112</span>").replaceAll("of 2</b>","of 112</b>");
assert.equal(next([],readLiveShape(fullQueue).value),canonicalAttempt);
const partial = fullQueue.replaceAll("of 112</b>","of 224</b>");
assert.equal(readLiveShape(partial).ok,false,"an incomplete page cannot establish the queue baseline");
const inconsistent = fullQueue.replace("of 112</b>","of 113</b>");
assert.equal(readLiveShape(inconsistent).ok,false,"conflicting top and bottom totals must block the snapshot");
