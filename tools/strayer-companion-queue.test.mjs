import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { parse, HTMLElement } from "node-html-parser";

const source = readFileSync(new URL("./strayer-companion/submission-queue.js", import.meta.url), "utf8");
const context = vm.createContext({ URL, URLSearchParams, Event });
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
assert.equal(next([],mixed.value.rows),second);
assert.equal(read([makeTable([], "No submissions")]).ok,true);
assert.equal(read([makeTable([], "Loading")]).ok,false);
assert.equal(read([makeTable([]),makeTable([])]).ok,false);
assert.equal(read([makeTable([], "No submissions")],true).ok,false);
const ambiguous = read([makeTable([makeRow("CIS376",title,[first,second])])]);
assert.throws(()=>next([],ambiguous.value.rows),/verifiable Strayer SpeedGrader/);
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
    node.getClientRects = () => node.closest("[hidden]") ? [] : [{}];
    if (node.tagName === "OPTION") node.value = node.getAttribute("value");
    if (node.tagName === "SELECT") {
      node.options = node.querySelectorAll("option");
      const selected = node.querySelector("option[selected]") || node.options[0];
      node.selectedOptions = [selected];
      node.selectedIndex = node.options.indexOf(selected);
      node.value = selected?.getAttribute("value");
    }
    if (node.hasAttribute("href")) node.href = node.getAttribute("href");
  }
  context.location = { href: fac };
  context.document = root;
  context.HTMLElement = HTMLElement;
  return context.readFacQueue(fac);
}
const actual = readLiveShape(html);
assert.equal(actual.ok,true,actual.error);
assert.equal(next([],actual.value.rows),canonicalAttempt);
assert.equal(next([canonicalAttempt],actual.value.rows),null);
assert.equal(next([],readLiveShape(html.replace("CIS376-002-1268","CIS261-002-1268")).value.rows),null);
console.log("PASS live FAC Name/Item/Submitted table markup and attempt revision links");
const additional = Array.from({length:110}, (_,i)=>liveShapeRow("CIS261-001-1268",path+(1000+i)+"&facAttempt=1")).join("");
const fullQueue = html.replace("</tbody>",additional+"</tbody>").replaceAll("1-2</span>","1-112</span>").replaceAll("of 2</b>","of 112</b>");
assert.equal(next([],readLiveShape(fullQueue).value.rows),canonicalAttempt);
const partial = fullQueue.replaceAll("of 112</b>","of 224</b>");
assert.equal(readLiveShape(partial).ok,false,"an incomplete page cannot establish the queue baseline");
const inconsistent = fullQueue.replace("of 112</b>","of 113</b>");
assert.equal(readLiveShape(inconsistent).ok,false,"conflicting top and bottom totals must block the snapshot");

const countMarker = number => `<div class="tableSortable--pagination-wrapper"><span class="mr-20 p-5">${number} results </span></div>`;
const plainRows = Array.from({length:191}, (_,i)=>liveShapeRow("CIS110-001-1268",path+(2000+i)+"&facAttempt=1")).join("");
const countOnlyTable = html.replaceAll(pageSize,"").replace("</tbody>",plainRows+"</tbody>");
const countOnly = readLiveShape(countOnlyTable + countMarker(193));
assert.equal(countOnly.ok,true,countOnly.error);
assert.equal(countOnly.value.scope,"results");
assert.equal(actual.value.scope,"pager");
assert.equal(next([],countOnly.value.rows),canonicalAttempt);
for (const [bad,reason] of [
  [countOnlyTable, "missing count"],
  [countOnlyTable + countMarker(194), "incomplete results"],
  [countOnlyTable + countMarker(193) + countMarker(194), "conflicting count"],
  [fullQueue + countMarker(193), "pager and result count disagree"],
  [countOnlyTable + countMarker("193+"), "malformed count"],
  [countOnlyTable + '<div hidden>' + countMarker(193) + '</div>', "stale hidden result count"],
  [countOnlyTable + '<span class="mr-20 p-5">193 results </span>', "count outside its paging control"]
]) assert.equal(readLiveShape(bad).ok,false,reason);
const emptyNative = countOnlyTable.replace(/<tbody>[\s\S]*?<\/tbody>/, "<tbody></tbody>");
assert.equal(readLiveShape(emptyNative + countMarker(0)).ok, false,
  "a loading frame with a zero counter must not establish an empty baseline");
console.log("PASS complete 193-row count-only FAC queue, including refusal on unverifiable totals");

function facPage(page) {
  const start = page === 1 ? 1 : 201;
  const end = page === 1 ? 200 : 242;
  const options = ["1-200", "201-242"].map((range, i) =>
    `<option name="pagination" value="${i + 1}"${i + 1 === page ? " selected" : ""}><span>${range}</span></option>`
  ).join("");
  const pager = `<label><select>${options}</select><b>of 242</b></label>`;
  const rows = [];
  for (let i = start; i <= end; i++) rows.push(liveShapeRow(
    i === 242 ? "CIS376-002-1268" : "CIS110-001-1268", path + (10000 + i) + "&facAttempt=1"
  ));
  return html.replaceAll(pageSize, pager).replace(/<tbody>[\s\S]*?<\/tbody>/, "<tbody>" + rows.join("") + "</tbody>");
}

const pages = [1, 2].map(page => {
  const result = readLiveShape(facPage(page));
  assert.equal(result.ok, true, result.error);
  assert.equal(result.value.pagination.page, page);
  assert.equal(result.value.pagination.total, 242);
  assert.deepEqual(Array.from(result.value.pagination.ranges, range => Array.from(range)), [[1, 200], [201, 242]]);
  assert.equal(result.value.rows.length, page === 1 ? 200 : 42);
  return result.value;
});
readLiveShape(facPage(1) + '<label><select><option value="2">Another filter</option></select></label>');
const changes = [];
for (const select of context.document.querySelectorAll("select")) {
  select.dispatchEvent = event => changes.push([select, event.type, event.bubbles]);
}
const topPager = context.document.querySelector("label select");
assert.equal(context.selectFacQueuePage(fac, 2).ok, true);
assert.equal(topPager.value, "2");
assert.deepEqual(changes, [[topPager, "change", true]]);
assert.equal(context.selectFacQueuePage(fac, 2).ok, true);
assert.equal(context.selectFacQueuePage(fac, 3).ok, false);
assert.equal(changes.length, 1, "only one navigation event is sent to the dedicated page selector");
for (const [markup, reason] of [
  [facPage(2).replaceAll("201-242", "200-242"), "overlapping page ranges"],
  [facPage(1).replaceAll("201-242", "202-242"), "a gap between page ranges"],
  [facPage(2).replace("of 242", "of 243"), "inconsistent result totals"],
  [facPage(2).replaceAll("201-242", "201-241"), "range ends early"],
]) assert.equal(readLiveShape(markup).ok, false, reason);

async function collectPages(transform = (page) => page) {
  let selected = 1;
  return context.collectFacQueuePages(pages[0], async () => transform(structuredClone(pages[selected - 1]), selected),
    async page => { selected = page; }, () => false);
}
const completePages = await collectPages();
assert.equal(completePages.rows.length, 242);
assert.equal(completePages.rows[241].courseCode, "CIS376-002-1268");
assert.equal(context.eligibleQueueUrls(completePages.rows).length, 1);
for (const [label, mutate] of [
  ["a page disappears", page => { delete page.pagination; }],
  ["the total changes during collection", page => { page.pagination.total++; }],
  ["a row shifts across pages", page => { page.rows[0] = pages[0].rows[199]; }],
  ["an expected row disappears", page => { page.rows.pop(); }],
]) await assert.rejects(collectPages((page, index) => {
  if (index === 2) mutate(page);
  return page;
}), undefined, label);
let pageTwoReads = 0;
await assert.rejects(collectPages((page, index) => {
  if (index === 2 && ++pageTwoReads === 2) page.rows[0].url = path + 990001;
  return page;
}), /queue changed/, "matching totals cannot hide a new attempt arriving in the middle of a scan");
console.log("PASS observed FAC 200 + 42 pagination, rejecting missing pages, changing totals and overlapping rows");
