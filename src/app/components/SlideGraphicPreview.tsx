"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import type { SlideGraphic } from "@/lib/slide-graphics";
import styles from "./SlideGraphicPreview.module.css";
import { Table as MuiTable, TableHead as MuiTableHead, TableRow as MuiTableRow, TableCell as MuiTableCell, TableBody as MuiTableBody } from "@mui/material";

/**
 * On-screen mirror of the .pptx graphic rendering (buildSlidesPptx in
 * src/lib/pptx.ts): same three graphic kinds, same source data, rendered as
 * plain HTML/CSS instead of pptxgenjs shapes/tables. The instructor should
 * never have to download the deck to see whether a slide's graphic is any
 * good.
 */
export default function SlideGraphicPreview({ graphic }: { graphic: SlideGraphic }) {
  if (graphic.kind === "matrix2x2") {
    const quadrants = [
      graphic.quadrants.topLeft,
      graphic.quadrants.topRight,
      graphic.quadrants.bottomLeft,
      graphic.quadrants.bottomRight,
    ];
    return (
      <Box className={styles.graphic}>
        <Typography component="p" variant="inherit" className={styles.axisCaption}>
          {graphic.yAxisLabel} vs. {graphic.xAxisLabel}
        </Typography>
        <Box className={styles.matrixGrid}>
          {quadrants.map((quadrant, i) => (
            <Box key={i} className={styles.matrixQuadrant}>
              <Typography component="p" variant="inherit" className={styles.matrixQuadrantLabel}>{quadrant.label}</Typography>
              {quadrant.items.length > 0 && (
                <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.matrixQuadrantItems}>
                  {quadrant.items.map((item, j) => (
                    <ListItem disablePadding sx={{ display: "list-item" }} key={j}>{item}</ListItem>
                  ))}
                </List>
              )}
            </Box>
          ))}
        </Box>
      </Box>
    );
  }

  if (graphic.kind === "process") {
    return (
      <Box className={styles.graphic}>
        <Box className={styles.processRow}>
          {graphic.steps.map((step, i) => (
            <Box key={i} className={styles.processStep}>
              <Typography component="p" variant="inherit" className={styles.processStepLabel}>
                {i + 1}. {step.label}
              </Typography>
              {step.caption && <Typography component="p" variant="inherit" className={styles.processStepCaption}>{step.caption}</Typography>}
            </Box>
          ))}
        </Box>
      </Box>
    );
  }

  return (
    <Box className={styles.graphic}>
      <Box className={styles.tableWrap}>
        <MuiTable sx={{ borderCollapse: "separate", borderSpacing: "2px", width: "auto", font: "inherit" }} className={styles.table}>
          <MuiTableHead>
            <MuiTableRow>
              {graphic.headers.map((header, i) => (
                <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th" key={i}>{header}</MuiTableCell>
              ))}
            </MuiTableRow>
          </MuiTableHead>
          <MuiTableBody>
            {graphic.rows.map((row, i) => (
              <MuiTableRow key={i}>
                {row.map((cell, j) => (
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" key={j}>{cell}</MuiTableCell>
                ))}
              </MuiTableRow>
            ))}
          </MuiTableBody>
        </MuiTable>
      </Box>
    </Box>
  );
}
