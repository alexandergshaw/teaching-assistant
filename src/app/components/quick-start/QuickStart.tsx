"use client";

import { useRef, useState } from "react";
import { Alert, Box, Button, IconButton, InputAdornment, Link, SvgIcon, TextField, Typography } from "@mui/material";
import type { UrlNavState } from "../../url-state";
import { buildTabHref } from "../tabs/tab-link";
import { LoadingStatus } from "../ui/AppLoading";
import { visuallyHidden } from "../ui/visuallyHidden";
import { checklist, filterSchools, frequentLinks, taskLinks } from "./shortcuts";
import { useQuickStart } from "./useQuickStart";
import type { School, Shortcut } from "./destinations";
import styles from "./QuickStart.module.css";

// Keep the launch page, its filter and any background work in this tab intact.
// Real anchors also support copying the address and native modifier clicks.
const newTab = { target: "_blank", rel: "noopener noreferrer" };

const paths = {
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  clear: "M6 6l12 12M6 18 18 6",
  checklist: "m3 6 2 2 4-4M12 6h9M3 13l2 2 4-4m3 2h9M3 20l2 2 4-4m3 2h9",
  Daily: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  Grading: "M14 3H5v18h14v-8M9 15l1-4 9-9 3 3-9 9-4 1Zm8-11 3 3",
  Weekly: "M3 5h18v16H3zM3 10h18M8 3v4m8-4v4m-8 7h1m3 0h1m3 0h1M8 17h1m3 0h1",
  "Class prep": "M12 6c-2-2-6-2-10-1v14c4-1 8-1 10 1 2-2 6-2 10-1V5c-4-1-8-1-10 1Zm0 0v14",
  external: "M6 18 18 6M7 6h11v11",
  forward: "m9 5 7 7-7 7",
  down: "m5 9 7 7 7-7",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <SvgIcon fontSize="inherit">
      <path d={paths[name]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </SvgIcon>
  );
}

const stopNames = { STRAYER: "Strayer FAC", RIZE: "Rize", MU: "Midland", MPCC: "MPCC", WNCC: "WNCC" };

function FrequentColleges({ schools }: { schools: School[] }) {
  const links = frequentLinks(schools);
  if (!links.length) return null;
  return (
    <Box component="nav" aria-label="Frequent colleges" className={styles.frequent}>
      {links.map(({ id, href, label }) => (
        <Link key={id} href={href} {...newTab} underline="none" className={styles.stop}>
          <Box component="span">
            <strong>{stopNames[id]}</strong>
            <Box component="span">{label}</Box>
          </Box>
          <Icon name="external" />
        </Link>
      ))}
    </Box>
  );
}

function Shortcuts({ groups }: { groups: ReturnType<typeof taskLinks> }) {
  if (!groups.length) return null;
  return (
    <Box className={styles.groups}>
      {groups.map(({ title, links }) => (
        <Box component="section" key={title} className={title === "More tools" ? styles.extras : styles.panel}>
          <Typography component="h2" variant="inherit">
            {title !== "More tools" && <Icon name={title} />}
            {title}
          </Typography>
          {links.map(({ href, label, hint }) => (
            <Link key={label} href={href} {...newTab} className={styles.task} underline="none">
              <Box component="span">{label}</Box>
              {hint && <Box component="span" className={styles.hint}>{hint}</Box>}
              <Icon name={href.startsWith("/") ? "forward" : "external"} />
            </Link>
          ))}
        </Box>
      ))}
    </Box>
  );
}

function Destinations({ links, context }: { links: Shortcut[]; context: string }) {
  return (
    <Box className={styles.destinations}>
      {links.map(({ label, href }) => (
        <Link key={href + label} href={href} {...newTab} className={styles.destination}
          aria-label={`${label} for ${context}`} underline="hover">
          {label}
          {!href.startsWith("/") && <Icon name="external" />}
        </Link>
      ))}
    </Box>
  );
}

function CollegeRow({ school, searching }: { school: School; searching: boolean }) {
  const { id, name, links, courses } = school;
  const [open, setOpen] = useState(searching);
  const label = !id || id === name ? name : `${id} · ${name}`;
  return (
    <Box component="section" className={styles.college}>
      <Box className={styles.summary}>
        <Box>
          <Typography component="h3" variant="inherit">{label}</Typography>
          {courses.length > 0 && (
            <Button size="small" className={styles.toggle} aria-expanded={open}
              aria-label={`${open ? "Hide" : "Show"} ${courses.length} ${courses.length === 1 ? "course" : "courses"} for ${label}`}
              onClick={() => setOpen(!open)}>
              {courses.length} {courses.length === 1 ? "course" : "courses"}
              <Icon name={open ? "down" : "forward"} />
            </Button>
          )}
        </Box>
        {links.length > 0 ? <Destinations links={links} context={label} />
          : <Box className={styles.meta}>No college links available</Box>}
      </Box>
      {open && courses.map(course => (
        <Box key={course.id} className={styles.course}>
          <Box>
            <Typography component="h4" variant="inherit">{course.name}</Typography>
            {(course.term || course.active) && (
              <Box className={styles.meta}>{[course.term, course.active && "In session"].filter(Boolean).join(" · ")}</Box>
            )}
            {course.routines.map(routine => <Box key={routine} className={styles.meta}>{routine}</Box>)}
          </Box>
          <Destinations links={course.links} context={`${course.name} ${course.term} at ${label}`} />
        </Box>
      ))}
    </Box>
  );
}

export default function QuickStart({ navState }: { navState: UrlNavState }) {
  const { schools, loading, errors, retry } = useQuickStart();
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const searching = !!query.trim();
  const groups = taskLinks(navState, query);
  const results = filterSchools(schools, query);
  const count = groups.reduce((n, group) => n + group.links.length, 0);
  const noMatches = searching && !count && !results.length && !loading;
  function clearSearch() {
    setQuery("");
    search.current?.focus();
  }
  return (
    <Box className={styles.page}>
      <Box component="header" className={styles.header}>
        <Box>
          <Typography component="h1" variant="inherit">Quick Start</Typography>
          <Box className={styles.meta}>Links open in a new tab.</Box>
        </Box>
        <TextField
          value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === "Escape" && !event.nativeEvent.isComposing) clearSearch(); }}
          inputRef={search}
          placeholder="Find a task, college or course"
          autoComplete="off"
          size="small"
          slotProps={{
            htmlInput: { "aria-label": "Search tasks, colleges and courses", role: "searchbox" },
            input: {
              startAdornment: <InputAdornment position="start"><Icon name="search" /></InputAdornment>,
              endAdornment: query && (
                <InputAdornment position="end">
                  <IconButton aria-label="Clear search" size="small" edge="end" onClick={clearSearch}>
                    <Icon name="clear" />
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />
        <Button variant="contained" href={buildTabHref(navState, checklist)} {...newTab} startIcon={<Icon name="checklist" />}>
          Daily / Weekly checklist
        </Button>
      </Box>
      <Box role="status" style={visuallyHidden}>
        {searching && !noMatches && `${count} task links, ${results.length} college groups`}
      </Box>
      {errors.length > 0 && (
        <Alert severity="warning" action={<Button color="inherit" onClick={retry}>Retry</Button>}>
          {errors.join(" ")}
        </Alert>
      )}
      {loading && <LoadingStatus>Loading colleges and courses...</LoadingStatus>}
      {!searching && <FrequentColleges schools={schools} />}
      <Shortcuts groups={groups} />
      {noMatches && (
        <Box className={styles.empty}>
          <Typography role="status">No matching tasks, colleges or courses.</Typography>
          <Button onClick={clearSearch}>Show all</Button>
        </Box>
      )}
      {(!searching || results.length > 0) && (
        <Box component="section">
          <Box className={styles.directoryHeader}>
            <Typography component="h2" variant="inherit">Colleges &amp; courses</Typography>
            <Button href={buildTabHref(navState, { tab: "courses", coursesSection: "institutions" })} {...newTab}>
              Edit college links
            </Button>
          </Box>
          {!loading && !errors.length && !schools.length && (
            <Box className={styles.meta}>Add a college or course to see its links here.</Box>
          )}
          {results.map(school => (
            <CollegeRow key={school.id + query.trim()} school={school} searching={searching} />
          ))}
          <Box className={styles.settings}>
            <Button href={buildTabHref(navState, { tab: "courses", coursesSection: "courses" })} {...newTab}>
              Manage courses
            </Button>
            <Button href="/account/integrations" {...newTab}>Integrations</Button>
          </Box>
        </Box>
      )}
    </Box>
  );
}
