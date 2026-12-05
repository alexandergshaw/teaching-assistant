import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import type { RefObject } from "react";
import styles from "./grading-chat.module.css";

type Target = RefObject<HTMLElement | null>;

function jump(target: Target) {
  target.current?.focus({ preventScroll: true });
  target.current?.scrollIntoView({ block: "start" });
}

export function ChatShortcuts({ setup, submissions, results, count, openSetup }: {
  setup: Target;
  submissions: Target;
  results: Target;
  count: number;
  openSetup: () => void;
}) {
  return (
    <Box component="nav" aria-label="Grading chat shortcuts" className={styles.shortcuts}>
      <Button size="small" onClick={() => { openSetup(); jump(setup); }}>Setup</Button>
      <Button size="small" onClick={() => jump(submissions)}>Add submission</Button>
      {count > 0 && <Button size="small" onClick={() => jump(results)}>Results ({count})</Button>}
    </Box>
  );
}
