export type RecordingDataFigure = { frame: number; title: string; description: string };

export const dataFigureSchema = { type: "array", maxItems: 1, items: {
  type: "object", required: ["frame", "title", "description"], additionalProperties: false,
  properties: { frame: { type: "integer" }, title: { type: "string" }, description: { type: "string" } },
} };

export const dataFigureInstructions = "In dataFigure return one item only when interpreting a visible plotted relationship, distribution, or quantitative comparison is the main lesson. Choose the clearest frame with the chart and visible axis or category labels; use its printed Frame ID, a short specific chart title, and a concise accessible description naming the variables, direction and any qualification shown. Return [] for workflows, decision procedures, incidental charts, or when a plot cannot be seen. Never substitute a hypothetical chart.";

export function readRecordingDataFigure(inventory: unknown, frameCount: number): RecordingDataFigure | undefined {
  if (!inventory || typeof inventory !== "object" || !("dataFigure" in inventory)) return;
  const figures = inventory.dataFigure;
  if (!Array.isArray(figures) || figures.length > 1) throw new Error("The recording figure inventory was unreadable.");
  if (!figures.length) return;
  const value = figures[0];
  if (!value || !Number.isSafeInteger(value.frame) || value.frame < 1 || value.frame > frameCount
    || typeof value.title !== "string" || !value.title.trim() || value.title.length > 120
    || typeof value.description !== "string" || !value.description.trim() || value.description.length > 500)
    throw new Error("The chart must reference an available recording frame and identify its content.");
  return { frame: value.frame, title: value.title.trim(), description: value.description.trim() };
}

export const figurePlaceholder = "Recording source figure";
