import type { RecordingBrandSlide } from "./recording-brand-fit";

export const EMU_PER_POINT = 12700;

export type TextRectangle = { x: number; y: number; width: number; height: number };
export type LayoutTextArea = {
  box: TextRectangle;
  insets: { left: number; right: number; top: number; bottom: number };
  fontSize: number;
};

export type ExportSlide = RecordingBrandSlide & { titleSize?: number; bodySize?: number };

/** Estimate upper line demand for common proportional slide fonts. PowerPoint
 * still wraps native editable text inside the authored placeholder. */
function widthInEm(word: string): number {
  return Array.from(word).reduce((width, character) => {
    if (/\p{Mark}/u.test(character)) return width;
    if (/[ijlI1!.,:;|'`]/.test(character)) return width + 0.36;
    if (/[MW@%&]/.test(character)) return width + 0.98;
    if (/[A-Z]/.test(character)) return width + 0.76;
    if (/^[\x20-\x7e]$/.test(character)) return width + 0.63;
    return width + 1.05;
  }, 0);
}

function lineCount(paragraph: string, width: number, points: number): number {
  const available = width / points;
  let total = 0;
  for (const line of paragraph.split(/\r?\n/)) {
    let used = 0;
    total++;
    for (const word of line.match(/\S+/g) ?? []) {
      const wordWidth = widthInEm(word);
      if (used && used + 0.42 + wordWidth > available) {
        total++;
        used = 0;
      }
      if (wordWidth > available) {
        // Unbroken paths and identifiers can be wrapped by PowerPoint too.
        const parts = Math.ceil(wordWidth / available);
        total += parts - 1;
        used = wordWidth - (parts - 1) * available;
      } else {
        used += used ? 0.42 + wordWidth : wordWidth;
      }
    }
  }
  return total;
}

export const layoutLineSpacing = (points: number) => Math.ceil(points * 124);
export const layoutParagraphGap = 300;

function fits(area: LayoutTextArea, paragraphs: string[], points: number, gap: number): boolean {
  const width = (area.box.width - area.insets.left - area.insets.right) / EMU_PER_POINT;
  const height = (area.box.height - area.insets.top - area.insets.bottom) / EMU_PER_POINT;
  if (width <= 0 || height <= 0) return false;
  const lines = paragraphs.reduce((count, paragraph) => count + lineCount(paragraph, width, points), 0);
  // Reserve an additional quarter-line for differences in font metrics.
  return lines * layoutLineSpacing(points) / 100 + Math.max(0, paragraphs.length - 1) * gap / 100 + points / 4 <= height;
}

export function fittingSize(area: LayoutTextArea, paragraphs: string[], min: number, gap: number): number | undefined {
  const floor = Math.min(min, area.fontSize);
  for (let points = area.fontSize; points >= floor; points = Math.max(floor, points - 0.5)) {
    if (fits(area, paragraphs, points, gap)) return points;
    if (points === floor) break;
  }
}

/** Split between whole paragraphs so no visible source wording is truncated. */
export function fitRecordingLayoutSlides(slides: RecordingBrandSlide[], title?: LayoutTextArea, body?: LayoutTextArea): ExportSlide[] | undefined {
  const output: ExportSlide[] = [];
  for (const slide of slides) {
    const titleSize = title ? fittingSize(title, [slide.title], 22, 0) : undefined;
    if (title && !titleSize) return;
    if (!body || !slide.bullets.length) {
      output.push({ ...slide, titleSize });
      continue;
    }

    let start = 0;
    while (start < slide.bullets.length) {
      let end = slide.bullets.length;
      let bodySize: number | undefined;
      for (; end > start; end--) {
        if (slide.keepTogether?.some(([first, last]) => first < end && end <= last)) continue;
        bodySize = fittingSize(body, slide.bullets.slice(start, end), 17, layoutParagraphGap);
        if (bodySize) break;
      }
      if (!bodySize) return;
      output.push({ title: slide.title, titleSize, bodySize, bullets: slide.bullets.slice(start, end), ...(end === slide.bullets.length && { graphic: slide.graphic }) });
      start = end;
    }
  }
  return output;
}
