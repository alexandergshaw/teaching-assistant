import { expect, it } from "vitest";
import { announcementClaimSources, announcementClaimUnits, claimAuditSchema, verifyAnnouncementClaims, withoutUnsupportedSentences, hasScheduledEvent } from "./announcement-claim-audit";

const sources = announcementClaimSources([{id:"chart", kind:"context", title:"Observations", instructions:[], anchors:[], evidence:[{source:"frame", quote:"Distance (km); Count; (4, 8)."}]}], "Office hours are Tuesday. Read the data observation guide.");
const units = (s:string) => announcementClaimUnits("",s);
it("drops only an audited optional instruction while preserving nearby observations and required work", () => {
  const message = "Counts rise with distance. Refer to the source documentation.\nReview the required assignment.";
  const audit = announcementClaimUnits("Observations", message).map(({ id }) => ({ id, kind: id >= 2 ? "unsupported" : "teaching", proof: [] }));
  expect(withoutUnsupportedSentences("Observations", message, audit, sources)).toBe("Counts rise with distance.\nReview the required assignment.");
  expect(withoutUnsupportedSentences("Observations", message, audit.slice(1), sources)).toBeUndefined();
});
it("recognizes an explicitly dated workshop as a scheduled event", () => {
  expect(hasScheduledEvent("Workshop moved to Tuesday at 2:30 Central")).toBe(true);
  expect(hasScheduledEvent("Temperature observations collected on Tuesday")).toBe(false);
});
it("resolves a short original-source citation without accepting nonexistent IDs, unsupported logistics or long whole-source references", () => {
  const check = (text: string, cited: number, original: string) => verifyAnnouncementClaims([{ id: 0, kind: "courseFact", proof: [{ source: cited, quote: "@source" }] }], units(text), [{ id: 0, text: original }]);
  expect(() => check("Temperature fell.", 0, "Temperature fell.")).not.toThrow();
  expect(() => check("Temperature fell.", 1, "Temperature fell.")).toThrow();
  expect(() => check("Submit your journal.", 0, "Temperature fell.")).toThrow();
  expect(() => check("Temperature fell.", 0, "Temperature fell. ".repeat(35))).toThrow();
});
it("keeps the revised workshop time and drops an unsupported request to update a personal calendar", () => {
  const text = "The workshop moves to Tuesday at 2:30 Central. Please update your personal calendars.";
  const audit = announcementClaimUnits("Workshop", text).map(({ id }) => ({ id, kind: id === 2 ? "activity" : "teaching", proof: [] }));
  expect(withoutUnsupportedSentences("Workshop", text, audit, [])).toBe("The workshop moves to Tuesday at 2:30 Central.");
});
it("accepts complete out-of-order manifests and rejects missing or unexpected IDs", () => {
  const input = units("Workshop timing changes. Tuesday replaces Monday.");
  expect(claimAuditSchema.type).toBe("array");
  const row = { kind: "teaching", proof: [] };
  expect(() => verifyAnnouncementClaims([{ ...row, id: 1 }, { ...row, id: 0 }], input, sources)).not.toThrow();
  expect(() => verifyAnnouncementClaims([{ ...row, id: 0 }], input, sources)).toThrow(/every/);
  expect(() => verifyAnnouncementClaims([{ ...row, id: 0 }, { ...row, id: 2 }], input, sources)).toThrow(/valid/);
});
it("allows teaching explanations and instructor-authorized resources and support backed by literal evidence", () => {
  const text = units("Counts increase with distance.\nRead the data observation guide.\nOffice hours are Tuesday.");
  expect(() => verifyAnnouncementClaims([
    {id:0,kind:"teaching",proof:[]},
    {id:1,kind:"resource",proof:[{source:1,quote:"Read the data observation guide."}]},
    {id:2,kind:"schedule",proof:[{source:1,quote:"Office hours are Tuesday."}]},
  ],text,sources)).not.toThrow();
});
it.each(["Consult the data observation guide.","Review the course resources.","Attend office hours.","Submit a journal.","Find the summary in the course module.","We will discuss this in upcoming sessions."])("rejects an omitted or relabeled unsupported assertion: %s", text => {
  expect(()=>verifyAnnouncementClaims([],units(text),sources)).toThrow(/every/);
  expect(()=>verifyAnnouncementClaims([{id:0,kind:"teaching",proof:[]}],units(text),sources)).toThrow(/lacking/);
  expect(()=>verifyAnnouncementClaims([{id:0,kind:"activity",proof:[{source:0,quote:"Distance (km)"}]}],units(text),sources)).toThrow(/lacking/);
});
it("rejects missing, fabricated, duplicate and style-only citations",()=> {
  const proofOfPhoto = [{ id:0, text:"Take a screenshot of your confirmation." }];
  expect(()=>verifyAnnouncementClaims([{id:0,kind:"activity",proof:[{source:0,quote:proofOfPhoto[0].text}]}],units("Upload your confirmation screenshot."),proofOfPhoto)).toThrow(/lacking/);
  for(const proof of [[],[{source:3,quote:"Read the handbook."}],[{source:1,quote:"Office hours are Wednesday."}]]) {
    expect(()=>verifyAnnouncementClaims([{id:0,kind:"courseFact",proof}],units("The session changed to accommodate our timeline."),sources)).toThrow();
  }
  const two = units("Hello.\nGoodbye.");
  expect(()=>verifyAnnouncementClaims([{id:0,kind:"teaching",proof:[]},{id:0,kind:"teaching",proof:[]}],two,sources)).toThrow();
});
