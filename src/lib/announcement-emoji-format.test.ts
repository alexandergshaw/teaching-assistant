import { describe, expect, it } from "vitest";
import { emojiDecoration, formatAnnouncementEmojis } from "./announcement-emoji-format";
import { announcementStyleProfile } from "./lecture-recording-announcement-editor";

const [title, heading, closing, wrong] = [0x1f3a5, 0x1f4da, 0x1f983, 0x1f3af].map(point => String.fromCodePoint(point));
describe("recording announcement emoji presentation", () => {
  it("removes a heading whose only content is the closing and keeps a heading with an actual action", () => {
    const style = announcementStyleProfile("A plain note.");
    const apply = (message: string) => formatAnnouncementEmojis({ title: "Cooling", message }, style, "").message;
    expect(apply("A cooling trend.\n\n### Next steps\n\nHave a good day!")).toBe("A cooling trend.\n\nHave a good day!");
    expect(apply("A cooling trend.\n\n### Next steps\n\nSubmit the chart.\n\nHave a good day!")).toContain("### Next steps");
  });
  it("applies the exemplar's exact title, heading and farewell decorations without changing authored words", () => {
    const style = announcementStyleProfile(`## ${title} Previous topic\n\n### ${heading} Reading\n\nHave a good Thanksgiving, everyone! ${closing}`);
    const draft = { title: `${wrong} Plot patterns`, message: `Points tell a story.\n\n### ${wrong} Reading a chart\n\nCount rises with distance.\n\nHave a good week! ${wrong}`, evidenceIds: ["s0_0"] };
    const result = formatAnnouncementEmojis(draft, style, "Scatter plot");
    expect(result).toEqual({ ...draft, title: `${title} Plot patterns`, message: `Points tell a story.\n\n### ${heading} Reading a chart\n\nCount rises with distance.\n\nHave a good week! ${String.fromCodePoint(0x1f4ca)}` });
    expect(formatAnnouncementEmojis(result, style, "Scatter plot")).toEqual(result);
    expect(String(formatAnnouncementEmojis(draft, style, "Thanksgiving event").message)).toContain(closing);
    expect(String(formatAnnouncementEmojis(draft, style, "Workshop schedule").message)).toContain(String.fromCodePoint(0x1f4c5));
  });
  it("keeps literal symbols in code and source evidence even when the exemplar is plain", () => {
    const draft = { title: `${wrong} Chart`, message: `Press \`${wrong}\` to select.\n\nSee the ${title} symbol.\n\nThanks! ${wrong}` };
    expect(formatAnnouncementEmojis(draft, announcementStyleProfile("A plain note."), title)).toEqual({ title: "Chart", message: `Press \`${wrong}\` to select.\n\nSee the ${title} symbol.\n\nThanks!` });
  });
  it("retains joined and modified emoji as one decoration", () => {
    const person = String.fromCodePoint(0x1f469, 0x1f3fd, 0x200d, 0x1f4bb);
    expect(emojiDecoration(`${person} New topic ${closing}`)).toEqual({ leading: person, trailing: closing });
  });
});
