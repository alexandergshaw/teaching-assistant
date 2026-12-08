import {beforeEach,describe,expect,it,vi} from "vitest";
import {EMPTY_ANNOUNCEMENT_OUTLINE} from "@/lib/announcement-outline-types";
import {preparePromptAnnouncementExemplar} from "@/lib/prompt-announcement-exemplar";
import {routePromptAnnouncement} from "@/lib/prompt-announcement-route";

vi.mock("@/lib/supabase/auth",()=>({requireUser:vi.fn().mockResolvedValue({id:"owner"})}));
vi.mock("./writing-style-block",()=>({getWritingStyleBlock:vi.fn().mockResolvedValue("Old unrelated saved writing style https://old-style.test")}));
vi.mock("@/lib/prompt-announcement-model-call",()=>({callPromptAnnouncementModel:vi.fn()}));
import {draftPromptAnnouncementAction} from "./prompt-announcement-draft";
import {callPromptAnnouncementModel} from "@/lib/prompt-announcement-model-call";
import {getWritingStyleBlock} from "./writing-style-block";

const brief="Tell students the review meeting moved from Tuesday to Thursday at 6 PM. Keep it concise.";
const request=()=>({promptText:brief,courseLabel:"",resolvedTemplate:{kind:"none" as const},outline:EMPTY_ANNOUNCEMENT_OUTLINE,provider:"gemini" as const});
beforeEach(()=>{
  vi.mocked(callPromptAnnouncementModel).mockReset();
  vi.mocked(getWritingStyleBlock).mockClear();
  vi.mocked(callPromptAnnouncementModel).mockResolvedValue({ok:true,text:JSON.stringify({title:"Review meeting moved",message:"The review meeting has moved from Tuesday to Thursday at 6 PM."})});
});

describe("independent prompt announcement with an uploaded example",()=>{
  it("uses the existing Gemini draft action without a course or Canvas binding and excludes all exemplar facts",async()=>{
    const example="## Last term BIO999\n\nHello everyone,\n\n### Friday exam at 9 AM\n\nComplete the secret dinosaur project by July 17. Visit https://old-course.test/private.\n\nThanks,\nProfessor Oldname";
    const result=await draftPromptAnnouncementAction({...request(),exemplarText:example});
    expect(result).toMatchObject({ok:true,title:"Review meeting moved"});
    expect(callPromptAnnouncementModel).toHaveBeenCalledTimes(1);
    const [route,provider]=vi.mocked(callPromptAnnouncementModel).mock.calls[0];
    expect(provider).toBe("gemini");
    expect(route.prompt).toContain(brief);
    for(const fact of ["BIO999","Friday exam","dinosaur","July 17","old-course.test","Oldname","old-style.test"])expect(route.prompt).not.toContain(fact);
    expect(route.prompt).toContain('"greeting":true');
    expect(route.prompt).toContain('"headingLevel":3');
    expect(route.prompt).toContain('"tone":"warm and conversational"');
    expect(getWritingStyleBlock).not.toHaveBeenCalled();
    expect([...route.permittedUrls]).not.toContain("https://old-course.test/private");
  });
  it("honors a plain example's absent greeting headings lists and emojis rather than forcing the legacy floor",async()=>{
    await draftPromptAnnouncementAction({...request(),exemplarText:"The review session has moved. Read the updated time carefully."});
    const route=vi.mocked(callPromptAnnouncementModel).mock.calls[0][0];
    expect(route.prompt).toContain('"greeting":false');expect(route.prompt).toContain('"headingLevel":0');
    expect(route.prompt).toContain('"listMarker":""');expect(route.prompt).toContain('"emojis":[]');
    expect(route.prompt).not.toContain("Open with a greeting to the students");
    expect(route.prompt).toContain("shorten the announcement rather than padding");
  });
  it("reuses exact decorative positions without copying old subject or heading words",async()=>{
    const subject=String.fromCodePoint(0x1f4da),heading=String.fromCodePoint(0x1f4cc);
    const example=`## ${subject} Ancient history\n\nHi everyone,\n\n### ${heading} Old topic\n\nRead the old chapter.\n\nThanks!`;
    vi.mocked(callPromptAnnouncementModel).mockResolvedValue({ok:true,text:JSON.stringify({title:"New review time",message:"Hi everyone,\n\n### Meeting update\n\nThe review meeting moved from Tuesday to Thursday at 6 PM.\n\nThanks!"})});
    const result=await draftPromptAnnouncementAction({...request(),exemplarText:example});
    expect(result).toMatchObject({ok:true,title:`${subject} New review time`});
    if(result.ok)expect(result.message).toContain(`### ${heading} Meeting update`);
    expect(vi.mocked(callPromptAnnouncementModel).mock.calls[0][0].prompt).not.toContain("Ancient history");
  });
  it("uses longer example pacing to size output and retains ordered-list and emphasis cues",()=>{
    const example="Dear students,\n\n1. **First topic.** "+"Supporting prose. ".repeat(220)+"\n2. Second topic.\n\nRegards,";
    const prepared=preparePromptAnnouncementExemplar(example);
    expect(prepared.style.targetWords).toBeGreaterThan(400);
    expect(prepared.style.listMarker).toBe("1.");expect(prepared.style.emphasis).toBe(true);expect(prepared.style.tone).toBe("formal and courteous");
    expect(prepared.style.greeting).toBe(true);expect(prepared.style.personalClosing).toBe(true);
    const route=routePromptAnnouncement({...request(),resolvedKind:"pasted",styleBlock:"",briefNonce:"a".repeat(32),outline:prepared.outline,exemplarStyle:prepared.style});
    expect(route.kind).toBe("model");if(route.kind==="model")expect(route.maxOutputTokens).toBeGreaterThan(1800);
  });
  it("does not allow example URLs in generated title or body",async()=>{
    vi.mocked(callPromptAnnouncementModel).mockResolvedValue({ok:true,text:JSON.stringify({title:"Read https://old-course.test",message:"Review https://old-course.test then attend Thursday at 6 PM."})});
    const result=await draftPromptAnnouncementAction({...request(),exemplarText:"Read https://old-course.test for the old schedule."});
    expect(result.ok).toBe(true);expect(JSON.stringify(result)).not.toContain("https://old-course.test");
  });
  it("rejects unreadable oversized or malformed exemplar input before a model call",async()=>{
    for(const exemplarText of ["", " ", "x".repeat(16001),42]){
      const result=await draftPromptAnnouncementAction({...request(),exemplarText:exemplarText as string});
      expect(result.ok).toBe(false);
    }
    expect(callPromptAnnouncementModel).not.toHaveBeenCalled();
  });
  it("rejects empty generated copy instead of returning a successful blank editor",async()=>{
    vi.mocked(callPromptAnnouncementModel).mockResolvedValue({ok:true,text:'{"title":"","message":""}'});
    expect(await draftPromptAnnouncementAction({...request(),exemplarText:"A short plain announcement."})).toMatchObject({ok:false,error:expect.stringMatching(/empty announcement/)});
  });
  it("repairs overlong normalized copy once using the identical original facts and style",async()=>{
    vi.mocked(callPromptAnnouncementModel)
      .mockResolvedValueOnce({ok:true,text:JSON.stringify({title:"Schedule",message:"Unnecessary padding. ".repeat(80)})})
      .mockResolvedValueOnce({ok:true,text:JSON.stringify({title:"New time",message:"The review meeting moved to Thursday at 6 PM."})});
    const result=await draftPromptAnnouncementAction({...request(),exemplarText:"A concise notice about an old topic."});
    expect(result).toMatchObject({ok:true,title:"New time"});expect(callPromptAnnouncementModel).toHaveBeenCalledTimes(2);
    const [first,second]=vi.mocked(callPromptAnnouncementModel).mock.calls.map(call=>call[0]);
    expect(second.prompt.startsWith(first.prompt)).toBe(true);
    expect(second.prompt).toContain("REPAIR THIS DRAFT: Use at most");expect(second.prompt).toContain(brief);
    expect(second.prompt).not.toContain("Unnecessary padding");expect(second.prompt).not.toContain("old topic");
    expect(second.maxOutputTokens).toBe(first.maxOutputTokens);expect(second.permittedUrls).toBe(first.permittedUrls);
  });
  it("refuses a second overlong draft with a retry or edit explanation and never makes a third call",async()=>{
    vi.mocked(callPromptAnnouncementModel).mockResolvedValue({ok:true,text:JSON.stringify({title:"Schedule",message:"Too much filler. ".repeat(60)})});
    const result=await draftPromptAnnouncementAction({...request(),exemplarText:"A concise announcement."});
    expect(result).toMatchObject({ok:false,error:expect.stringMatching(/after one repair.*at most.*Edit your prompt/)});
    expect(callPromptAnnouncementModel).toHaveBeenCalledTimes(2);
  });
  it("checks length after unsupported links are removed and keeps a compliant result to one call",async()=>{
    vi.mocked(callPromptAnnouncementModel).mockResolvedValue({ok:true,text:JSON.stringify({title:"New time",message:"Thursday at 6 PM. "+"https://unapproved.test ".repeat(40)})});
    const result=await draftPromptAnnouncementAction({...request(),exemplarText:"A concise announcement."});
    expect(result.ok).toBe(true);expect(callPromptAnnouncementModel).toHaveBeenCalledTimes(1);
  });
  it("repairs missing headings and lists for a substantial brief without forcing them on a sparse notice",async()=>{
    const example="## Previous subject\n\n### Main items\n\n- "+"Old explanatory prose. ".repeat(50);
    const substantialBrief="Explain the change to the review meeting and summarize the review material. ".repeat(5);
    const prose="The review meeting has moved to Thursday at 6 PM. ".repeat(7);
    vi.mocked(callPromptAnnouncementModel)
      .mockResolvedValueOnce({ok:true,text:JSON.stringify({title:"Review",message:prose})})
      .mockResolvedValueOnce({ok:true,text:JSON.stringify({title:"Review",message:"### Meeting update\n\n- "+prose})});
    expect((await draftPromptAnnouncementAction({...request(),promptText:substantialBrief,exemplarText:example})).ok).toBe(true);
    expect(callPromptAnnouncementModel).toHaveBeenCalledTimes(2);
    const correction=vi.mocked(callPromptAnnouncementModel).mock.calls[1][0].prompt;
    expect(correction).toContain("Markdown body headings");expect(correction).toContain("bulleted");
    vi.mocked(callPromptAnnouncementModel).mockClear();
    vi.mocked(callPromptAnnouncementModel).mockResolvedValue({ok:true,text:JSON.stringify({title:"New time",message:"The review meeting moved to Thursday at 6 PM."})});
    expect((await draftPromptAnnouncementAction({...request(),exemplarText:example})).ok).toBe(true);
    expect(callPromptAnnouncementModel).toHaveBeenCalledTimes(1);
  });
});
