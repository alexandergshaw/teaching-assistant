"use client";

// On-page deck preview for the Presentations > Slide Deck Creation panel
// (PRES-1 wave 3). Renders PptxSlide[] as plain escaped React text - the same
// idiom as ppt-design/GeneratePanel.tsx's slide cards (title/bullets/code via
// ordinary JSX interpolation, never dangerouslySetInnerHTML). SEC-2 /
// in-house-only: this is the whole preview surface, never an external
// viewer/iframe/redirect.

import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { Card, CardContent } from "@mui/material";
import type { PptxSlide } from "@/lib/pptx";

export default function SlideDeckPreview({
  slides,
  startNumber,
}: {
  slides: PptxSlide[];
  startNumber?: number;
}) {
  if (slides.length === 0) {
    return <Typography component="p" variant="inherit" style={{ color: "var(--text-secondary)" }}>This deck has no slides yet.</Typography>;
  }

  return (
    <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      {slides.map((slide, idx) => (
        <Card key={idx} variant="outlined">
          <CardContent>
            <Box
              style={{
                display: "grid",
                justifyContent: "space-between",
                alignItems: "start",
                marginBottom: "var(--space-2)",
                gridAutoFlow: "column",
                gridAutoColumns: "minmax(0, max-content)",
              }}
            >
              <Typography component="h5" variant="subtitle2" style={{ margin: 0, fontSize: "var(--font-size-md)", fontWeight: 600 }}>
                {(startNumber ?? 1) + idx}. {slide.title}
              </Typography>
            </Box>

            {slide.bullets.length > 0 && (
              <List component="ul" disablePadding sx={{ listStyle: "revert" }}
                style={{
                  margin: "var(--space-2) 0",
                  paddingLeft: "var(--space-6)",
                  fontSize: "var(--font-size-md)",
                }}
              >
                {slide.bullets.map((bullet, i) => (
                  <ListItem disablePadding sx={{ display: "list-item" }} key={i}>{bullet}</ListItem>
                ))}
              </List>
            )}

            {slide.code && (
              <Box
                style={{
                  marginTop: "var(--space-3)",
                  padding: "var(--space-3)",
                  backgroundColor: "rgba(0,0,0,0.05)",
                  borderRadius: "var(--radius-xs)",
                  fontFamily: "monospace",
                  fontSize: "var(--font-size-sm)",
                  overflow: "auto",
                  maxHeight: "150px",
                  color: "var(--text-secondary)",
                }}
              >
                {slide.codeLanguage && (
                  <Box
                    style={{
                      fontSize: "var(--font-size-xs)",
                      fontWeight: 500,
                      marginBottom: "var(--space-1)",
                    }}
                  >
                    {slide.codeLanguage.toUpperCase()}
                  </Box>
                )}
                <Box component="pre" style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                  {slide.code}
                </Box>
              </Box>
            )}

            {slide.notes && (
              <Typography component="p" variant="inherit"
                style={{
                  marginTop: "var(--space-3)",
                  fontSize: "var(--font-size-sm)",
                  color: "var(--text-secondary)",
                  fontStyle: "italic",
                }}
              >
                Speaker notes: {slide.notes}
              </Typography>
            )}
          </CardContent>
        </Card>
      ))}
    </Box>
  );
}
