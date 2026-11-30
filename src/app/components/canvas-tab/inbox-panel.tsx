"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { useCallback, useEffect, useMemo, useState } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import {
  listConversationsAction,
  getConversationAction,
  replyToConversationAction,
  draftMessageReplyAction,
  setConversationStateAction,
  getAvailableSlotsAction,
  draftMeetingReplyAction,
  createMeetingAction,
  detectMeetingRequestAction,
} from "../../actions";
import WeekCalendar, { type CalendarEventBlock } from "../WeekCalendar";
import type {
  CanvasConversationSummary,
  CanvasConversationDetail,
} from "@/lib/canvas";
import { useLlmProvider } from "@/lib/llm-provider";
import { useInstitutionSelection } from "@/lib/institutions";
import { useSupabase } from "@/context/SupabaseProvider";
import { useInstitutionCounts } from "../InstitutionCounts";
import { formatRelative } from "../../utils/time";
import styles from "../../page.module.css";
import { SCHEDULING_TIME_ZONES, initials } from "./utils";
import { ModalShell } from "../ui/ModalShell";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

function InboxPanel() {
  const [provider] = useLlmProvider();
  const { active: activeInstitution } = useInstitutionSelection();
  const { refreshUnread } = useInstitutionCounts();
  const { user } = useSupabase();
  const [showCalendar, setShowCalendar] = useState(false);

  // Embed the owner's own Google Calendar. src defaults to the signed-in email
  // (their primary calendar); override with NEXT_PUBLIC_GOOGLE_CALENDAR_EMBED_SRC
  // if their Google calendar address differs from their login.
  const calendarSrc = process.env.NEXT_PUBLIC_GOOGLE_CALENDAR_EMBED_SRC || user?.email || "";
  const calendarTimeZone =
    typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "America/Chicago";
  const calendarEmbedUrl = calendarSrc
    ? `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(calendarSrc)}&ctz=${encodeURIComponent(calendarTimeZone)}&mode=WEEK`
    : "";

  const [conversations, setConversations] = useState<CanvasConversationSummary[]>([]);
  const [inboxState, setInboxState] = useState<{ status: "loading" | "idle" | "error"; message: string }>({
    status: "loading",
    message: "",
  });
  const [search, setSearch] = useState("");
  const [readFilter, setReadFilter] = useState<"all" | "unread" | "read">("all");

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [conversation, setConversation] = useState<CanvasConversationDetail | null>(null);
  const [threadState, setThreadState] = useState<{ status: "idle" | "loading" | "error"; message: string }>({
    status: "idle",
    message: "",
  });

  const [replyBody, setReplyBody] = useState("");
  const [replyInstr, setReplyInstr] = useState("");
  const [showSteer, setShowSteer] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyNote, setReplyNote] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Google Calendar scheduling: the week-view planner (open slots + busy events),
  // the slot the user picked, the booking-in-progress flag, an optional student
  // email to invite, and whether the thread looks like a request to meet.
  const [suggesting, setSuggesting] = useState(false);
  const [planner, setPlanner] = useState<
    | {
        slots: string[];
        slotLabels: string[];
        events: CalendarEventBlock[];
        timeZone: string;
        workStartHour: number;
        workEndHour: number;
        slotMinutes: number;
      }
    | null
  >(null);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  // Optional time-zone override for slots ("" = the account's configured zone).
  const [scheduleTz, setScheduleTz] = useState("");
  const [booking, setBooking] = useState(false);
  const [offering, setOffering] = useState(false);
  const [studentEmail, setStudentEmail] = useState("");
  const [meetingHint, setMeetingHint] = useState(false);

  // Show the loading screen the instant the institution changes (before the
  // effect refetches), clearing the previous school's inbox + open thread.
  const [prevInstitution, setPrevInstitution] = useState(activeInstitution);
  if (activeInstitution !== prevInstitution) {
    setPrevInstitution(activeInstitution);
    setInboxState({ status: "loading", message: "" });
    setConversations([]);
    setSelectedId(null);
    setConversation(null);
  }

  const loadInbox = useCallback(async () => {
    setInboxState({ status: "loading", message: "" });
    const result = await listConversationsAction(activeInstitution || undefined);
    if ("error" in result) {
      setInboxState({ status: "error", message: result.error });
      return;
    }
    setConversations(result.conversations);
    setInboxState({ status: "idle", message: "" });
  }, [activeInstitution]);

  // Load the inbox on mount and whenever the active institution changes
  // (await-first so the effect performs no synchronous setState).
  useEffect(() => {
    let active = true;
    (async () => {
      const result = await listConversationsAction(activeInstitution || undefined);
      if (!active) return;
      setSelectedId(null);
      setConversation(null);
      if ("error" in result) {
        setInboxState({ status: "error", message: result.error });
      } else {
        setConversations(result.conversations);
        setInboxState({ status: "idle", message: "" });
      }
    })();
    return () => {
      active = false;
    };
  }, [activeInstitution]);

  const openConversation = async (id: number) => {
    setSelectedId(id);
    setConversation(null);
    setReplyBody("");
    setReplyInstr("");
    setShowSteer(false);
    setReplyNote(null);
    setPlanner(null);
    setPlannerOpen(false);
    setSelectedSlot(null);
    setStudentEmail("");
    setMeetingHint(false);
    setThreadState({ status: "loading", message: "" });
    const result = await getConversationAction(id, activeInstitution || undefined);
    if ("error" in result) {
      setThreadState({ status: "error", message: result.error });
      return;
    }
    setConversation(result.conversation);
    setThreadState({ status: "idle", message: "" });
    // Proactively flag whether the student is asking to meet, so the scheduler
    // can be highlighted. Fire-and-forget; a model hiccup just leaves it unset.
    const text = result.conversation.messages.map((m) => `${m.author}: ${m.body}`).join("\n\n");
    detectMeetingRequestAction(text, provider)
      .then((r) => setMeetingHint(r.isMeetingRequest))
      .catch(() => {});
    // Opening marks it read in Canvas; reflect that locally + in the badge.
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, workflowState: "read" } : c))
    );
    refreshUnread();
  };

  const changeState = async (id: number, state: "read" | "unread" | "archived") => {
    const result = await setConversationStateAction(id, state, activeInstitution || undefined);
    if ("error" in result) return;
    setConversations((prev) =>
      state === "archived"
        ? prev.filter((c) => c.id !== id)
        : prev.map((c) => (c.id === id ? { ...c, workflowState: state } : c))
    );
    if (state === "archived" && selectedId === id) {
      setSelectedId(null);
      setConversation(null);
    }
    refreshUnread();
  };

  const threadText = conversation
    ? conversation.messages.map((m) => `${m.author}: ${m.body}`).join("\n\n")
    : "";

  // Best-effort student name: the most recent message not written by me, else
  // the first listed participant. Used to title the calendar event.
  const studentName = conversation
    ? [...conversation.messages]
        .reverse()
        .find((m) => conversation.selfId == null || m.authorId !== conversation.selfId)?.author
      ?? conversation.participants.find(Boolean)
      ?? "student"
    : "student";

  const handleDraftReply = async () => {
    if (!threadText) return;
    setDrafting(true);
    setReplyNote(null);
    const result = await draftMessageReplyAction(threadText, replyInstr.trim(), provider);
    setDrafting(false);
    if ("error" in result) {
      setReplyNote({ kind: "error", text: result.error });
      return;
    }
    setReplyBody(result.body);
  };

  // Load the week-view planner (open slots + busy events) in the given zone and
  // open it. Shared by the "Suggest times" button and the in-modal zone switcher.
  const loadPlanner = async (tz: string) => {
    if (!threadText) return;
    setSuggesting(true);
    setReplyNote(null);
    const result = await getAvailableSlotsAction(tz || undefined);
    setSuggesting(false);
    if ("error" in result) {
      setReplyNote({ kind: "error", text: result.error });
      return;
    }
    if (result.slots.length === 0) {
      setReplyNote({
        kind: "error",
        text: "No open times in your working hours over the next couple of weeks.",
      });
      return;
    }
    setPlanner(result);
    setSelectedSlot(null);
    setPlannerOpen(true);
  };

  const handleSuggestTimes = () => loadPlanner(scheduleTz);

  // Switch the slot time zone from inside the planner and reload in that zone.
  const handleTzChange = (tz: string) => {
    setScheduleTz(tz);
    void loadPlanner(tz);
  };

  // Label for the slot the user picked (for the confirmation + reply line).
  const selectedLabel =
    planner && selectedSlot
      ? planner.slotLabels[planner.slots.indexOf(selectedSlot)] ?? selectedSlot
      : null;
  // Readable name for the offer/booking copy ("student" is the fallback).
  const offerTarget = studentName && studentName !== "student" ? studentName : "the student";

  // Old flow: draft a reply offering all the open times for the student to pick.
  const handleOfferAll = async () => {
    if (!planner) return;
    setOffering(true);
    setReplyNote(null);
    const result = await draftMeetingReplyAction(threadText, planner.slots, provider, scheduleTz || undefined);
    setOffering(false);
    if ("error" in result) {
      setReplyNote({ kind: "error", text: result.error });
      return;
    }
    setReplyBody(result.body);
    setReplyNote({ kind: "success", text: "Drafted a reply offering these times. Edit and send when ready." });
    setPlannerOpen(false);
  };

  // Book the picked slot as a Google Meet and append the join link to the reply.
  const handleBookSelected = async () => {
    if (!selectedSlot) return;
    setBooking(true);
    setReplyNote(null);
    const result = await createMeetingAction(
      selectedSlot,
      studentName,
      studentEmail.trim() || undefined,
      scheduleTz || undefined
    );
    setBooking(false);
    if ("error" in result) {
      setReplyNote({ kind: "error", text: result.error });
      return;
    }
    if (result.meetLink) {
      const label = selectedLabel ?? "the scheduled time";
      setReplyBody((prev) => {
        const base = prev.trim();
        return `${base}${base ? "\n\n" : ""}I've set us up for ${label}. Join here: ${result.meetLink}`;
      });
      setReplyNote({ kind: "success", text: "Meeting booked. Google Meet link added to your reply." });
    } else {
      setReplyNote({ kind: "success", text: "Meeting booked, but no Meet link was returned." });
    }
    setPlannerOpen(false);
    setPlanner(null);
    setSelectedSlot(null);
  };

  const handleSendReply = async () => {
    if (selectedId === null || !replyBody.trim()) return;
    setSending(true);
    setReplyNote(null);
    const result = await replyToConversationAction(
      selectedId,
      replyBody.trim(),
      activeInstitution || undefined
    );
    setSending(false);
    if ("error" in result) {
      setReplyNote({ kind: "error", text: result.error });
      return;
    }
    setConversation(result.conversation);
    setReplyBody("");
    setReplyInstr("");
    setReplyNote({ kind: "success", text: "Reply sent." });
    void loadInbox();
    refreshUnread();
  };

  const visibleConversations = useMemo(() => {
    const term = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (readFilter === "unread" && c.workflowState !== "unread") return false;
      if (readFilter === "read" && c.workflowState === "unread") return false;
      if (!term) return true;
      return (
        c.subject.toLowerCase().includes(term) ||
        c.participants.join(" ").toLowerCase().includes(term) ||
        c.lastMessage.toLowerCase().includes(term)
      );
    });
  }, [conversations, search, readFilter]);

  return (
    <Box style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))", gap: "var(--space-5)", alignItems: "start" }}>
      {/* Conversation list */}
      <Box style={{ minWidth: 0, display: "grid", alignContent: "start", gap: "var(--space-2)" }}>
        <Box className={styles.resultsHeader} style={{ paddingTop: 0 }}>
          <Typography component="h2" variant="h5">Inbox</Typography>
          <Button
            variant="outlined"
            size="small"
            onClick={() => {
              void loadInbox();
              refreshUnread();
            }}
            loading={inboxState.status === "loading"}
            loadingPosition="start"
            disabled={inboxState.status === "loading"}
          >
            {inboxState.status === "loading" ? "Refreshing…" : "Refresh"}
          </Button>
        </Box>

        <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignContent: "start" }}>
          <TextField
            type="search"
            size="small"
            style={{ flex: "1 1 160px", minWidth: 0 }}
            placeholder="Search messages"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <TextField
            select
            size="small"
            sx={{ minWidth: 130 }}
            value={readFilter}
            onChange={(e) => setReadFilter(e.target.value as "all" | "unread" | "read")}
            aria-label="Filter by read state"
          >
            <MenuItem value="all">All</MenuItem>
            <MenuItem value="unread">Unread</MenuItem>
            <MenuItem value="read">Read</MenuItem>
          </TextField>
        </Box>

        {inboxState.status === "loading" && (
          <Box className={styles.loadingState} role="status" aria-live="polite">
            <LoadingSpinner />
            <Box>
              <Typography component="p" variant="inherit" className={styles.loadingTitle}>Loading inbox…</Typography>
            </Box>
          </Box>
        )}
        {inboxState.status === "error" && <Typography component="p" variant="inherit" className={styles.error}>{inboxState.message}</Typography>}
        {inboxState.status === "idle" && conversations.length === 0 && (
          <Typography component="p" variant="inherit" className={styles.emptyState}>No conversations in the inbox.</Typography>
        )}
        {inboxState.status === "idle" && conversations.length > 0 && visibleConversations.length === 0 && (
          <Typography component="p" variant="inherit" className={styles.emptyState}>No conversations match.</Typography>
        )}

        {visibleConversations.map((c) => {
          const selected = c.id === selectedId;
          const unread = c.workflowState === "unread";
          const who = c.participants[0] ?? c.subject;
          return (
            <Box
              key={c.id}
              className={`${styles.inboxItem}${selected ? ` ${styles.inboxItemSelected}` : ""}${unread ? ` ${styles.inboxItemUnread}` : ""}`}
            >
              <Button type="button" className={styles.inboxItemMain} onClick={() => void openConversation(c.id)}>
                <Box component="span" className={styles.inboxAvatar} aria-hidden="true">{initials(who)}</Box>
                <Box component="span" className={styles.inboxItemBody}>
                  <Box component="span" className={styles.inboxItemTop}>
                    {/* 700 is the closed weight set's ceiling (400/500/600/700) - 800 was out of bounds. */}
                    <Box component="span" className={styles.inboxItemSubject} style={{ fontWeight: unread ? 700 : 600 }}>
                      {c.subject}
                    </Box>
                    <Box component="span" className={styles.inboxItemTime}>{formatRelative(c.lastMessageAt)}</Box>
                  </Box>
                  {c.participants.length > 0 && (
                    <Box component="span" className={styles.inboxItemMeta}>{c.participants.join(", ")}</Box>
                  )}
                  {c.lastMessage && <Box component="span" className={styles.inboxItemPreview}>{c.lastMessage}</Box>}
                </Box>
              </Button>
              <Box className={styles.inboxItemActions}>
                <Button
                  size="small"
                  variant="text"
                  onClick={() => void changeState(c.id, unread ? "read" : "unread")}
                >
                  {unread ? "Mark read" : "Mark unread"}
                </Button>
                <Button
                  size="small"
                  variant="text"
                  onClick={() => void changeState(c.id, "archived")}
                >
                  Archive
                </Button>
              </Box>
            </Box>
          );
        })}
      </Box>

      {/* Thread + reply */}
      <Box style={{ minWidth: 0, display: "grid", alignContent: "start", gap: "var(--space-3)" }}>
        {selectedId === null ? (
          <Typography component="p" variant="inherit" className={styles.emptyState}>Select a conversation to read and reply.</Typography>
        ) : threadState.status === "loading" ? (
          <Box className={styles.loadingState} role="status" aria-live="polite">
            <LoadingSpinner />
            <Box>
              <Typography component="p" variant="inherit" className={styles.loadingTitle}>Loading conversation…</Typography>
            </Box>
          </Box>
        ) : threadState.status === "error" ? (
          <Typography component="p" variant="inherit" className={styles.error}>{threadState.message}</Typography>
        ) : conversation ? (
          <>
            <Typography component="h2" variant="h5" className={styles.lessonSlideTitle}>{conversation.subject}</Typography>
            <Box style={{ display: "grid", alignContent: "start", gridAutoFlow: "row", gap: "var(--space-3)" }}>
              {conversation.messages.map((m) => {
                const mine = conversation.selfId != null && m.authorId === conversation.selfId;
                return (
                  <Box
                    key={m.id}
                    style={{
                      display: "grid", alignContent: "start",
                      gridAutoFlow: "row",
                      alignItems: mine ? "flex-end" : "flex-start",
                      gap: "var(--space-1)",
                    }}
                  >
                    <Box component="span" className={styles.fieldHint}>
                      {[mine ? "You" : m.author, formatRelative(m.createdAt)].filter(Boolean).join(" · ")}
                    </Box>
                    <Box className={mine ? styles.selectionChatUserMsg : styles.selectionChatAiMsg}>
                      {m.body}
                    </Box>
                  </Box>
                );
              })}
            </Box>

            <Box className={styles.inboxReplyBox}>
              <Box className={styles.field}>
                <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", justifyContent: "space-between", alignItems: "center", gap: "var(--space-2)", alignContent: "start", marginBottom: "var(--space-1)" }}>
                  <FormLabel htmlFor="canvas-reply-body" style={{ margin: 0 }}>Your reply</FormLabel>
                  {meetingHint && !plannerOpen && (
                    <Box component="span"
                      style={{
                        display: "inline-grid", gridAutoFlow: "column", alignContent: "start",
                        alignItems: "center",
                        gap: "var(--space-1)",
                        background: "var(--accent-surface)",
                        color: "var(--accent-ink)",
                        fontSize: "var(--font-size-xs)",
                        fontWeight: 600,
                        padding: "var(--space-1) var(--space-2)",
                        borderRadius: "var(--radius-pill)",
                      }}
                    >
                      Looks like a meeting request
                    </Box>
                  )}
                </Box>
                <TextField
                  id="canvas-reply-body"
                  multiline
                  minRows={4}
                  fullWidth
                  placeholder="Write your reply, or use an assist below."
                  value={replyBody}
                  onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setReplyBody(e.target.value)}
                />
              </Box>

              {(showSteer || replyInstr) && (
                <TextField
                  type="text"
                  size="small"
                  fullWidth
                  sx={{ marginBottom: "var(--space-2)" }}
                  placeholder="Guidance for the draft, e.g. be encouraging and point them to office hours"
                  value={replyInstr}
                  onChange={(e) => setReplyInstr(e.target.value)}
                />
              )}

              <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", justifyContent: "space-between", alignItems: "center", gap: "var(--space-2)", alignContent: "start" }}>
                <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", alignContent: "start" }}>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={handleDraftReply}
                    loading={drafting}
                    loadingPosition="start"
                    disabled={drafting}
                  >
                    {drafting ? "Drafting…" : "Draft with AI"}
                  </Button>
                  {!showSteer && !replyInstr && (
                    <Button
                      size="small"
                      variant="text"
                      onClick={() => setShowSteer(true)}
                    >
                      Add guidance
                    </Button>
                  )}
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={handleSuggestTimes}
                    disabled={suggesting}
                    sx={meetingHint ? { borderColor: "var(--accent)", color: "var(--accent-ink)" } : {}}
                  >
                    {suggesting ? "Finding times…" : "Schedule a call"}
                  </Button>
                </Box>
                <Button
                  variant="contained"
                  size="small"
                  onClick={handleSendReply}
                  loading={sending}
                  loadingPosition="start"
                  disabled={sending || !replyBody.trim()}
                >
                  {sending ? "Sending…" : "Send reply"}
                </Button>
              </Box>

              {replyNote && (
                <Typography component="p" variant="inherit" className={replyNote.kind === "error" ? styles.error : styles.fieldHint}>
                  {replyNote.text}
                </Typography>
              )}
            </Box>
          </>
        ) : null}
      </Box>

      {plannerOpen && planner && (
        // width/maxWidth restore this modal's pre-ModalShell size (640px,
        // capped at 92vw) instead of the shell's 980px default - see commit
        // f16c7aa's BulkQuestionsModal precedent.
        <ModalShell
          label={studentName && studentName !== "student" ? `Schedule a call with ${studentName}` : "Schedule a call"}
          onDismiss={() => setPlannerOpen(false)}
          contentStyle={{ width: "min(640px, 92vw)", maxWidth: "none" }}
        >
            <Box className={styles.previewHeader}>
              <Typography component="h3" variant="h6">{studentName && studentName !== "student" ? `Schedule a call with ${studentName}` : "Schedule a call"}</Typography>
              <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-3)", alignItems: "center" }}>
                <Button
                  size="small"
                  variant="text"
                  onClick={() => setShowCalendar(true)}
                >
                  Open full calendar
                </Button>
                <Button
                  size="small"
                  variant="text"
                  onClick={() => setPlannerOpen(false)}
                >
                  Close
                </Button>
              </Box>
            </Box>

            <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginTop: 0, marginBottom: "var(--space-2)" }}>
              Highlighted times are open. Offer them all for {offerTarget} to choose from, or click one
              to book it directly.
            </Typography>

            <Box className={styles.field} style={{ marginBottom: "var(--space-2)", maxWidth: 280 }}>
              <FormLabel htmlFor="canvas-schedule-tz">Time zone</FormLabel>
              <TextField
                id="canvas-schedule-tz"
                select
                size="small"
                fullWidth
                value={scheduleTz}
                disabled={suggesting}
                onChange={(e) => handleTzChange(e.target.value)}
              >
                {SCHEDULING_TIME_ZONES.map((tz) => (
                  <MenuItem key={tz.value || "default"} value={tz.value}>
                    {tz.label}
                  </MenuItem>
                ))}
              </TextField>
            </Box>

            <WeekCalendar
              timeZone={planner.timeZone}
              workStartHour={planner.workStartHour}
              workEndHour={planner.workEndHour}
              slotMinutes={planner.slotMinutes}
              slots={planner.slots}
              events={planner.events}
              selectedSlot={selectedSlot}
              onSelect={setSelectedSlot}
            />

            {selectedSlot && (
              <Box className={styles.field} style={{ marginTop: "var(--space-3)" }}>
                <FormLabel htmlFor="canvas-student-email">Student email to invite (optional)</FormLabel>
                <TextField
                  id="canvas-student-email"
                  type="email"
                  size="small"
                  fullWidth
                  placeholder="name@example.com"
                  value={studentEmail}
                  onChange={(e) => setStudentEmail(e.target.value)}
                />
              </Box>
            )}

            <Box
              style={{
                display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))",
                gap: "var(--space-2)",
                alignItems: "center",
                marginTop: "var(--space-3)",
                paddingTop: "var(--space-3)",
                borderTop: "1px solid var(--border-soft)",
                alignContent: "start",
              }}
            >
              <Button
                variant="contained"
                size="small"
                onClick={handleOfferAll}
                loading={offering}
                loadingPosition="start"
                disabled={offering || booking}
              >
                {offering ? "Drafting…" : `Offer these times to ${offerTarget}`}
              </Button>
              {selectedSlot ? (
                <Button
                  variant="outlined"
                  size="small"
                  onClick={handleBookSelected}
                  disabled={booking || offering}
                  sx={{ borderColor: "var(--accent)", color: "var(--accent-ink)" }}
                >
                  {booking ? "Booking…" : `Book ${selectedLabel}`}
                </Button>
              ) : (
                <Box component="span" className={styles.fieldHint}>or click a highlighted time to book it directly</Box>
              )}
              <Button size="small" variant="text" onClick={() => setPlannerOpen(false)}>
                Cancel
              </Button>
            </Box>
        </ModalShell>
      )}

      {showCalendar && (
        // width/maxWidth restore this modal's pre-ModalShell size (1000px,
        // capped at 92vw) instead of the shell's 980px default - see commit
        // f16c7aa's BulkQuestionsModal precedent.
        <ModalShell
          label="Your calendar"
          onDismiss={() => setShowCalendar(false)}
          contentStyle={{ width: "min(1000px, 92vw)", maxWidth: "none" }}
        >
            <Box className={styles.previewHeader}>
              <Typography component="h3" variant="h6">Your calendar</Typography>
              <Button
                size="small"
                variant="text"
                onClick={() => setShowCalendar(false)}
              >
                Close
              </Button>
            </Box>
            {calendarEmbedUrl ? (
              <iframe
                title="Google Calendar"
                src={calendarEmbedUrl}
                style={{ width: "100%", height: "70vh", border: 0 }}
              />
            ) : (
              <Typography component="p" variant="inherit" className={styles.fieldHint}>
                No calendar address found. Sign in with the Google account whose calendar you want to
                see, or set NEXT_PUBLIC_GOOGLE_CALENDAR_EMBED_SRC.
              </Typography>
            )}
            <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginTop: "var(--space-2)" }}>
              Shows your Google Calendar when you are signed into Google in this browser.
            </Typography>
        </ModalShell>
      )}
    </Box>
  );
}

export default InboxPanel;
