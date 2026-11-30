"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import AppRouterLink from "@/app/components/ui/AppRouterLink";
import TopBar from "../components/TopBar";
// No stylesheet of its own: this index reuses the shared settings-area
// stylesheet every sibling under /account/* already imports (Security,
// Integrations, Voice & Style, Diagnostics all point at this same file - see
// its own header comment), so the account area keeps reading as ONE surface
// instead of introducing a second visual language for just this page.
import styles from "./security/security.module.css";

interface AccountArea {
  href: string;
  name: string;
  description: string;
}

// One entry per page that actually exists under /account/*. Deliberately
// excludes /account/people: that screen is owner-only (a different wave is
// adding it, with its own entry point in the top navigation gated on an
// owner check) - listing it here for every signed-in account would offer a
// link most people cannot open.
const ACCOUNT_AREAS: AccountArea[] = [
  {
    href: "/account/integrations",
    name: "Integrations",
    description: "Connect Google Calendar for scheduling, and each school's Outlook mailbox to work with its inbox.",
  },
  {
    href: "/account/security",
    name: "Security",
    description: "Add, verify, and remove authenticator apps for two-factor sign-in.",
  },
  {
    href: "/account/voice-style",
    name: "Voice & Style",
    description: "Set the narration voice and writing style used in announcements, replies, and generated documents.",
  },
  {
    href: "/account/diagnostics",
    name: "Diagnostics",
    description: "Inspect a course's Canvas import jobs and cancel a stuck migration.",
  },
];

export default function AccountPage() {
  return (
    <>
      <TopBar />
      <Box component="main" className={styles.page}>
        <Box component="section" className={styles.card}>
          <Typography component="h1" variant="h4" className={styles.title}>Account</Typography>
          <Typography component="p" variant="inherit" className={styles.subtitle}>Settings tied to your own sign-in. Choose an area below.</Typography>

          <Box component="nav" aria-label="Account areas" className={styles.section}>
            <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.factorList}>
              {ACCOUNT_AREAS.map((area) => (
                <ListItem disablePadding sx={{ display: "list-item" }} key={area.href}>
                  <AppRouterLink href={area.href} className={styles.factor}>
                    <Box component="span" className={styles.factorName}>{area.name}</Box>
                    <Box component="span" className={styles.rowDetail}>{area.description}</Box>
                  </AppRouterLink>
                </ListItem>
              ))}
            </List>
          </Box>
        </Box>
      </Box>
    </>
  );
}
