import { emojiGraphemes, isSingleEmoji } from "./announcement-emoji";

export interface AnnouncementEmojiDecoration {
  leading: string;
  trailing: string;
}

export function emojiDecoration(label: string): AnnouncementEmojiDecoration {
  const clusters = emojiGraphemes(label.trim());
  const firstWord = clusters.findIndex(char => char.trim() && !isSingleEmoji(char));
  if (firstWord < 0) return { leading: "", trailing: "" };
  let end = clusters.length;
  while (end > firstWord && (!clusters[end - 1].trim() || isSingleEmoji(clusters[end - 1]))) end--;
  return {
    leading: clusters.slice(0, firstWord).join("").trim(),
    trailing: clusters.slice(end).join("").trim(),
  };
}

function formattedLabel(label: string, decoration: AnnouncementEmojiDecoration): string {
  const current = emojiDecoration(label);
  let text = label.trim();
  if (current.leading) text = text.slice(current.leading.length).trimStart();
  if (current.trailing) text = text.slice(0, -current.trailing.length).trimEnd();
  // A label made entirely of icons still needs the writer to supply actual words.
  if (!/[\p{L}\p{N}]/u.test(text)) return label;
  return [decoration.leading, text, decoration.trailing].filter(Boolean).join(" ");
}

interface EmojiFormat {
  subjectDecoration: AnnouncementEmojiDecoration;
  headingDecorations: AnnouncementEmojiDecoration[];
  proseEmojis: string[];
  closingDecoration: AnnouncementEmojiDecoration;
}

export function farewellDecoration(decoration: AnnouncementEmojiDecoration, source: string): AnnouncementEmojiDecoration {
  const seasonal = new Map([[0x1f983, /thanksgiving|turkey/i], [0x1f384, /christmas/i], [0x1f383, /halloween|pumpkin/i], [0x1f490, /bouquet|flowers/i]]);
  const topical = /\bscatter\s*plot|scatter\b|data points?\b/i.test(source) ? 0x1f4ca
    : /\bworkshop|schedule|appointment\b/i.test(source) ? 0x1f4c5 : 0x1f44b;
  const replace = (text: string) => emojiGraphemes(text).map(char => {
    const context = seasonal.get(char.codePointAt(0) ?? 0);
    return context && !context.test(source) ? String.fromCodePoint(topical) : char;
  }).join("");
  return { leading: replace(decoration.leading), trailing: replace(decoration.trailing) };
}

export function isAnnouncementFarewell(line: string): boolean {
  return /^(?:thanks\b|thank you\b|have (?:a|an)\b|see you\b|take care\b|happy \w+|good luck\b|enjoy\b|best\b|cheers\b|warmly\b|regards\b)/i.test(line.trim());
}

/** Apply presentation before factual validation and independent review. Never
 * edit a source literal, code span, URL or a symbol embedded inside a word. */
export function formatAnnouncementEmojis(draft: Record<string, unknown>, style: EmojiFormat, sourceText: string): Record<string, unknown> {
  if (typeof draft.title !== "string" || typeof draft.message !== "string") return draft;
  if (draft.title.length > 300 || draft.message.length > 10000 || /[\r\n]/.test(draft.title)) return draft;
  let headingIndex = 0;
  let fence = "";
  const cleanProse = (line: string) => line.split(/(`+[^`]*`+|https?:\/\/\S+|\]\([^)]*\))/g).map((part, i) => {
    if (i % 2 || !part) return part;
    const chars = emojiGraphemes(part);
    return chars.map((char, index) => {
      if (!isSingleEmoji(char) || style.proseEmojis.includes(char) || sourceText.includes(char)) return char;
      if (index > 0 && index < chars.length - 1 && /[\p{L}\p{N}]/u.test(chars[index - 1]) && /[\p{L}\p{N}]/u.test(chars[index + 1])) return char;
      return "";
    }).join("");
  }).join("");
  const lines = draft.message.split("\n");
  // A farewell stands on its own. Remove a trailing section label if its only content is the sign-off.
  const lastHeading = lines.findLastIndex(line => /^#{1,6}\s/.test(line));
  if (lastHeading >= 0) {
    const content = lines.slice(lastHeading + 1).filter(line => line.trim());
    if (!content.length || (content.length === 1 && isAnnouncementFarewell(content[0]))) {
      lines.splice(lastHeading, 1);
      while (lastHeading > 0 && !lines[lastHeading - 1]?.trim() && lines[lastHeading] === "") lines.splice(lastHeading, 1);
    }
  }
  let closingIndex = lines.findLastIndex(line => line.trim() !== "");
  if (closingIndex >= 0 && /^(?:professor|prof\.|dr\.|instructor)\s+\S+/i.test(lines[closingIndex].trim())) {
    closingIndex = lines.slice(0, closingIndex).findLastIndex(line => line.trim() !== "");
  }
  const message = lines.map((line, index) => {
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence)) fence = "";
      return line;
    }
    if (fence) return line;
    const header = line.match(/^(#{1,6}\s+)(.+)$/);
    if (header) {
      const decoration = style.headingDecorations[headingIndex++] ?? style.headingDecorations.at(-1);
      if (decoration) return header[1] + formattedLabel(header[2], decoration);
    }
    if (index === closingIndex && isAnnouncementFarewell(line) && (style.closingDecoration.leading || style.closingDecoration.trailing)) {
      return formattedLabel(line, farewellDecoration(style.closingDecoration, sourceText));
    }
    const cleaned = cleanProse(line);
    return cleaned === line ? line : cleaned.trimEnd();
  }).join("\n");
  return { ...draft, title: formattedLabel(draft.title, style.subjectDecoration), message };
}
