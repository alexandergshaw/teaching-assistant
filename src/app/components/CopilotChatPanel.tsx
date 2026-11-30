"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, useState } from "react";
import { listGithubModelsAction, copilotChatAction } from "../actions";
import type { GithubModel, ModelUsage, ChatMessage } from "@/lib/github-models";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import CircularProgress from "@mui/material/CircularProgress";
import styles from "../page.module.css";

interface CopilotChatPanelProps {
  filePath: string;
  fileContent: string;
}

export default function CopilotChatPanel({ filePath, fileContent }: CopilotChatPanelProps) {
  const [models, setModels] = useState<GithubModel[]>([]);
  const [modelsState, setModelsState] = useState<"loading" | "idle" | "error">("loading");
  const [model, setModel] = useState("");
  const [messages, setMessages] = useState<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usage, setUsage] = useState<ModelUsage | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await listGithubModelsAction();
      if (cancelled) return;
      if ("error" in r) {
        setModelsState("error");
        setError(r.error);
        return;
      }
      setModels(r.models);
      setModelsState("idle");
      if (r.models.length > 0) {
        const preferred = r.models.find((m) => /mini/i.test(m.id)) ?? r.models[0];
        setModel(preferred.id);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, busy]);

  const send = async () => {
    const text = input.trim();
    if (!text || !model || busy) return;
    const nextMessages = [...messages, { role: "user" as const, content: text }];
    setMessages(nextMessages);
    setInput("");
    setBusy(true);
    setError(null);
    const system: ChatMessage = {
      role: "system",
      content: `You are a coding assistant helping with the file "${filePath}". Here is its current content:\n\n\`\`\`\n${fileContent}\n\`\`\``,
    };
    const payload: ChatMessage[] = [system, ...nextMessages.map((m) => ({ role: m.role, content: m.content }))];
    const r = await copilotChatAction(model, payload);
    setBusy(false);
    if ("error" in r) {
      setError(r.error);
      return;
    }
    setMessages((prev) => [...prev, { role: "assistant", content: r.content }]);
    setUsage(r.usage);
  };

  return (
    <Box style={{ display: "grid", alignContent: "start", gridAutoFlow: "row", height: "60vh", border: "1px solid var(--field-border)", borderRadius: "var(--radius-sm)", overflow: "hidden" }}>
      <Box style={{ padding: "var(--space-2)", borderBottom: "1px solid var(--field-border)", display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)", alignItems: "center" }}>
        <Box component="span" style={{ fontSize: "var(--font-size-md)", fontWeight: 500 }}>Copilot chat</Box>
        <TextField
          select
          size="small"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          disabled={modelsState !== "idle"}
          sx={{ marginLeft: "auto", minWidth: 160 }}
        >
          {modelsState === "loading" && <MenuItem value="">Loading models…</MenuItem>}
          {modelsState === "error" && <MenuItem value="">Models unavailable</MenuItem>}
          {models.map((m) => (
            <MenuItem key={m.id} value={m.id}>{m.name || m.id}</MenuItem>
          ))}
        </TextField>
      </Box>
      <Box ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: "var(--space-2)", display: "grid", alignContent: "start", gridAutoFlow: "row", gap: "var(--space-2)" }}>
        {messages.length === 0 && <Typography component="p" variant="inherit" className={styles.fieldHint}>Ask about {filePath}. The file contents are sent as context.</Typography>}
        {messages.map((m, i) => (
          <Box key={i} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "90%" }}>
            <Box style={{ fontSize: "var(--font-size-2xs)", color: "var(--text-secondary)", marginBottom: "var(--space-1)" }}>{m.role === "user" ? "You" : "Copilot"}</Box>
            <Box style={{ whiteSpace: "pre-wrap", fontSize: "var(--font-size-md)", background: m.role === "user" ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "color-mix(in srgb, var(--field-border) 30%, transparent)", border: "1px solid var(--field-border)", borderRadius: "var(--radius-sm)", padding: "var(--space-1) var(--space-2)" }}>{m.content}</Box>
          </Box>
        ))}
        {busy && (
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-2)" }}>
            <CircularProgress size={16} />
            <Box component="span" className={styles.fieldHint}>Thinking…</Box>
          </Box>
        )}
        {error && <Typography component="p" variant="inherit" className={styles.error}>{error}</Typography>}
      </Box>
      {usage && (
        <Box style={{ padding: "var(--space-1) var(--space-2)", borderTop: "1px solid var(--field-border)", fontSize: "var(--font-size-xs)", color: "var(--text-secondary)" }}>
          {usage.totalTokens != null ? `${usage.totalTokens} tokens` : ""}
          {usage.rateLimitRemaining != null ? ` - ${usage.rateLimitRemaining}${usage.rateLimitLimit ? `/${usage.rateLimitLimit}` : ""} requests left` : ""}
        </Box>
      )}
      <Box style={{ padding: "var(--space-2)", borderTop: "1px solid var(--field-border)", display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)" }}>
        <TextField
          size="small"
          fullWidth
          multiline
          maxRows={4}
          placeholder="Ask Copilot about this file…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          disabled={busy || !model}
        />
        <Button variant="contained" size="small" onClick={send} disabled={busy || !model || !input.trim()}>Send</Button>
      </Box>
    </Box>
  );
}
