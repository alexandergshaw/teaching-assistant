"use client";

import type { ReactNode, RefObject } from "react";
import { Box, Button, Stack, Typography } from "@mui/material";
import { ModalShell } from "../ui/ModalShell";
import styles from "./RecordingControlsDialog.module.css";

export default function RecordingControlsDialog({ title, trigger, onClose, children }: {
  title: string;
  trigger: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
}) {
  return <ModalShell label={title} restoreFocusRef={trigger} onDismiss={onClose} contentClassName={styles.dialog}>
    <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 1, alignItems: "center" }}>
      <Typography component="h3" variant="h6">{title}</Typography>
      <Button onClick={onClose}>Close</Button>
    </Box>
    <Stack spacing={2} sx={{ minWidth: 0 }}>{children}</Stack>
  </ModalShell>;
}
