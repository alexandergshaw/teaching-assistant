import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import styles from "../page.module.css";

/** The standard heading for a top-level tab: an accent eyebrow, a title, and an
 *  optional subtitle. Renders the existing `.header` structure so every tab looks
 *  consistent. */
export default function TabHeader({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <Box component="header" className={styles.header}>
      <Box component="span" className={styles.eyebrow}>{eyebrow}</Box>
      <Typography component="h1" variant="h4">{title}</Typography>
      {subtitle ? <Typography component="p" variant="inherit">{subtitle}</Typography> : null}
    </Box>
  );
}
