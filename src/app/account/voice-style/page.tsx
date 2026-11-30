"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import Button from "@mui/material/Button";
import { useEffect, useState } from "react";
import TopBar from "../../components/TopBar";
import {
  getUserStyleAction,
  saveWritingSampleAction,
  setVoiceCloneAction,
  removeVoiceCloneAction,
  getVoiceSampleUrlAction,
  synthesizeNarrationAction,
} from "../../actions";
import { setVoiceId, clearVoiceId } from "@/lib/voice-id";
import { WRITING_STYLE_PROMPTS, PROMPT_PREFIX, RESPONSE_PREFIX } from "@/lib/writing-style-prompts";
import styles from "../security/security.module.css";
import { AppInput, AppSelect, AppTextarea } from "@/app/components/ui/AppFormField";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

type UserStyle = {
  voiceId: string | null;
  voiceSampleName: string | null;
  hasVoiceSample: boolean;
  writingSample: string | null;
};

export default function VoiceStylePage() {
  const [userStyle, setUserStyle] = useState<UserStyle | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Voice upload state
  const [voiceUploadedFiles, setVoiceUploadedFiles] = useState<Array<{ base64: string; mimeType: string; fileName: string }>>([]);
  const [voiceName, setVoiceName] = useState("");
  const [sampleUrl, setSampleUrl] = useState<string | null>(null);
  const [testingVoice, setTestingVoice] = useState(false);
  const [removeVoiceArmed, setRemoveVoiceArmed] = useState(false);

  // Writing sample state
  const [writingText, setWritingText] = useState("");
  const [selectedPromptIndex, setSelectedPromptIndex] = useState<number | null>(null);

  const getVoiceSampleUrl = async () => {
    try {
      const result = await getVoiceSampleUrlAction();
      if ("error" in result) {
        console.error("Could not get sample URL:", result.error);
      } else {
        setSampleUrl(result.url);
      }
    } catch (err) {
      console.error("Error fetching sample URL:", err);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const result = await getUserStyleAction();
        if (!active) return;
        if ("error" in result) {
          setError(result.error);
        } else {
          setUserStyle(result.style);
          setWritingText(result.style.writingSample || "");
          if (result.style.hasVoiceSample) {
            await getVoiceSampleUrl();
          }
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load voice and style settings.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Load persisted prompt selection
  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("ta-voice-style-prompt");
      if (saved) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSelectedPromptIndex(parseInt(saved, 10));
      }
    }
  }, []);

  // Auto-disarm remove voice button after timeout
  useEffect(() => {
    if (!removeVoiceArmed) return;
    const timer = setTimeout(() => {
      setRemoveVoiceArmed(false);
    }, 5000);
    return () => clearTimeout(timer);
  }, [removeVoiceArmed]);

  // Disarm remove button when error or notice changes
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRemoveVoiceArmed(false);
  }, [error, notice]);

  const handleVoiceFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const files = e.currentTarget.files;
    if (!files || files.length === 0) return;

    const newFiles: Array<{ base64: string; mimeType: string; fileName: string }> = [];

    for (let i = 0; i < files.length && i < 5; i++) {
      const file = files[i];
      if (file.size > 7 * 1024 * 1024) {
        setError("One or more files exceed 7 MB. Please select smaller audio files.");
        return;
      }

      const reader = new FileReader();
      reader.onload = (evt) => {
        const result = evt.target?.result;
        if (typeof result === "string") {
          const base64 = result.split(",")[1] || result;
          newFiles.push({
            base64,
            mimeType: file.type || "audio/mpeg",
            fileName: file.name,
          });

          if (newFiles.length === Math.min(files.length, 5)) {
            setVoiceUploadedFiles(newFiles);
          }
        }
      };
      reader.onerror = () => {
        setError("Could not read one or more audio files.");
      };
      reader.readAsDataURL(file);
    }
  };

  const handleCreateVoiceClone = async () => {
    if (!voiceUploadedFiles.length) {
      setError("Please select an audio file to upload.");
      return;
    }
    if (!voiceName.trim()) {
      setError("Please name your voice clone (e.g., your name).");
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const result = await setVoiceCloneAction(voiceName.trim(), voiceUploadedFiles);
      if ("error" in result) {
        setError(result.error);
      } else {
        setNotice("Voice clone created successfully.");
        setVoiceId(result.voiceId);
        setVoiceUploadedFiles([]);
        setVoiceName("");
        const styleResult = await getUserStyleAction();
        if (!("error" in styleResult)) {
          setUserStyle(styleResult.style);
          setWritingText(styleResult.style.writingSample || "");
          if (styleResult.style.hasVoiceSample) {
            await getVoiceSampleUrl();
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create voice clone.");
    } finally {
      setBusy(false);
    }
  };

  const handleTestVoice = async () => {
    setError(null);
    setTestingVoice(true);

    try {
      const result = await synthesizeNarrationAction(
        "Hi class, this is a quick test of my narration voice."
      );
      if ("error" in result) {
        setError(result.error);
      } else {
        const binaryString = atob(result.base64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: result.mimeType });
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = () => URL.revokeObjectURL(url);
        audio.play().catch((err) => {
          setError("Could not play audio: " + (err instanceof Error ? err.message : String(err)));
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not test voice.");
    } finally {
      setTestingVoice(false);
    }
  };

  const handleRemoveVoice = async () => {
    if (!removeVoiceArmed) {
      setRemoveVoiceArmed(true);
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const result = await removeVoiceCloneAction();
      if ("error" in result) {
        setError(result.error);
      } else {
        setNotice("Saved clone cleared from your account. It is still available in ElevenLabs.");
        clearVoiceId();
        setSampleUrl(null);
        setVoiceName("");
        const styleResult = await getUserStyleAction();
        if (!("error" in styleResult)) {
          setUserStyle(styleResult.style);
          setWritingText(styleResult.style.writingSample || "");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear the saved clone.");
    } finally {
      setBusy(false);
      setRemoveVoiceArmed(false);
    }
  };

  // Takes the text explicitly: Clear passes "" so it never reads the stale
  // closure value from the same render.
  const handleSaveWritingSample = async (text: string = writingText) => {
    if (!text.trim() && userStyle?.writingSample) {
      // Clearing - allow empty
    } else if (text.length > 20000) {
      setError("Writing sample must be under 20,000 characters.");
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const result = await saveWritingSampleAction(text.trim());
      if ("error" in result) {
        setError(result.error);
      } else {
        setNotice(text.trim() ? "Writing sample saved." : "Writing sample cleared.");
        const styleResult = await getUserStyleAction();
        if (!("error" in styleResult)) {
          setUserStyle(styleResult.style);
          setWritingText(styleResult.style.writingSample || "");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save writing sample.");
    } finally {
      setBusy(false);
    }
  };

  const handleClearWritingSample = async () => {
    if (!window.confirm("Clear your writing sample?")) return;
    setWritingText("");
    await handleSaveWritingSample("");
  };

  const handleInsertPrompt = () => {
    if (selectedPromptIndex === null || selectedPromptIndex < 0 || selectedPromptIndex >= WRITING_STYLE_PROMPTS.length) {
      setError("Please select a prompt first.");
      return;
    }

    const prompt = WRITING_STYLE_PROMPTS[selectedPromptIndex];
    const insertion = `\n\n${PROMPT_PREFIX}${prompt}\n${RESPONSE_PREFIX} `;
    setWritingText((prev) => prev + insertion);
  };

  const handlePromptSelect = (index: number) => {
    setSelectedPromptIndex(index);
    if (typeof window !== "undefined") {
      localStorage.setItem("ta-voice-style-prompt", String(index));
    }
  };

  const charCount = writingText.length;
  const charPercentage = (charCount / 20000) * 100;

  return (
    <>
      <TopBar />
      <Box component="main" className={styles.page}>
        <Box component="section" className={styles.card}>
          <Typography component="h1" variant="h4" className={styles.title}>Voice & Style</Typography>
          <Typography component="p" variant="inherit" className={styles.subtitle}>
            Customize your narration voice and writing style for all generated content.
          </Typography>

          {error && <Typography component="p" variant="inherit" role="alert" className={styles.error}>{error}</Typography>}
          {notice && <Typography component="p" variant="inherit" className={styles.notice}>{notice}</Typography>}

          {loading ? (
            <Box className={styles.loadingRow} role="status" aria-live="polite">
              <LoadingSpinner />
              <Box component="span">Loading your settings…</Box>
            </Box>
          ) : (
            <>
              {/* Voice Card */}
              <Box className={styles.section}>
                <Typography component="p" variant="inherit" className={styles.sectionTitle}>Your Voice</Typography>

                <Box className={styles.empty}>
                  {userStyle?.voiceId ? (
                    <>
                      <strong>Selected voice:</strong> {userStyle.voiceSampleName || userStyle.voiceId}
                    </>
                  ) : (
                    <>Using the default voice</>
                  )}
                </Box>

                {userStyle?.hasVoiceSample && sampleUrl && (
                  <Box className={styles.stack}>
                    <Typography component="p" variant="inherit" className={styles.label}>Recorded sample</Typography>
                    <audio controls className={styles.audioPlayer} src={sampleUrl} />
                  </Box>
                )}

                <Box className={styles.stack}>
                  <FormLabel className={styles.label} htmlFor="voice-upload">
                    Upload a voice sample
                  </FormLabel>
                  <Typography component="p" variant="inherit" className={styles.help}>
                    Audio file (30 seconds to 3 minutes of clear speech); max 7 MB total.
                  </Typography>
                  <AppInput
                    id="voice-upload"
                    type="file"
                    accept="audio/*"
                    multiple
                    onChange={handleVoiceFileSelect}
                    className={styles.input}
                  />
                </Box>

                {voiceUploadedFiles.length > 0 && (
                  <Box className={styles.stack}>
                    <Typography component="p" variant="inherit" className={styles.help}>
                      {voiceUploadedFiles.length} file(s) selected. Name your voice:
                    </Typography>
                    <AppInput
                      type="text"
                      className={`${styles.input} ${styles.spacedTop}`}
                      placeholder="e.g., My Voice"
                      value={voiceName}
                      onChange={(e) => setVoiceName(e.target.value)}
                    />
                  </Box>
                )}

                <Box className={styles.row}>
                  {voiceUploadedFiles.length > 0 ? (
                    <Button
                      type="button"
                      className={styles.primary}
                      onClick={handleCreateVoiceClone}
                      loading={busy}
                      loadingPosition="start"
                      disabled={busy}
                    >
                      {busy ? "Creating…" : "Create and select clone"}
                    </Button>
                  ) : null}

                  {userStyle?.voiceId && (
                    <>
                      <Button
                        type="button"
                        className={styles.secondary}
                        onClick={handleTestVoice}
                        loading={testingVoice}
                        loadingPosition="start"
                        disabled={busy || testingVoice}
                      >
                        {testingVoice ? "Testing…" : "Test my voice"}
                      </Button>

                      {userStyle.hasVoiceSample && <Button
                        type="button"
                        className={styles.remove}
                        onClick={handleRemoveVoice}
                        disabled={busy}
                      >
                        {removeVoiceArmed ? "Confirm clear" : "Clear saved clone"}
                      </Button>}
                    </>
                  )}
                </Box>

                <Typography component="p" variant="inherit" className={styles.tip}>
                  Workflow narration (including scheduled weekly runs) uses this voice automatically.
                </Typography>
              </Box>

              {/* Writing Card */}
              <Box className={styles.section}>
                <Typography component="p" variant="inherit" className={styles.sectionTitle}>Your Writing</Typography>

                <Typography component="p" variant="inherit" className={styles.help}>
                  Respond to two or three prompts in your natural voice. The prompts themselves are
                  stripped before your style is learned.
                </Typography>

                <Box className={styles.stack}>
                  <FormLabel htmlFor="prompt-select" className={styles.label}>
                    Writing prompt
                  </FormLabel>
                  <AppSelect
                    id="prompt-select"
                    className={styles.input}
                    value={selectedPromptIndex === null ? "" : selectedPromptIndex}
                    onChange={(e) =>
                      handlePromptSelect(
                        e.target.value === "" ? -1 : parseInt(e.target.value, 10)
                      )
                    }
                  >
                    <option value="">Select a prompt…</option>
                    {WRITING_STYLE_PROMPTS.map((prompt, idx) => (
                      <option key={idx} value={idx}>
                        {prompt}
                      </option>
                    ))}
                  </AppSelect>
                  <Button
                    type="button"
                    className={`${styles.secondary} ${styles.spacedTop}`}
                    onClick={handleInsertPrompt}
                    disabled={selectedPromptIndex === null || selectedPromptIndex < 0}
                  >
                    Insert prompt
                  </Button>
                </Box>

                <Box className={styles.stack}>
                  <FormLabel htmlFor="writing-sample" className={styles.label}>
                    Your writing sample
                  </FormLabel>
                  <AppTextarea
                    id="writing-sample"
                    className={styles.input}
                    rows={12}
                    placeholder="Paste your responses to the prompts above…"
                    value={writingText}
                    onChange={(e) => setWritingText(e.target.value)}
                  />
                  <Box className={`${styles.help} ${styles.charCountRow}`}>
                    <Box component="span">
                      Character count: {charCount.toLocaleString()} / 20,000
                    </Box>
                    <Box className={styles.progressTrack}>
                      <Box
                        className={`${styles.progressFill}${charPercentage > 100 ? ` ${styles.progressFillOver}` : ""}`}
                        style={{ width: `${Math.min(charPercentage, 100)}%` }}
                      />
                    </Box>
                  </Box>
                </Box>

                <Typography component="p" variant="inherit" className={styles.help}>
                  Your writing style is used in: announcements, message replies, student nudges,
                  lecture scripts, and generated documents.
                </Typography>

                <Box className={styles.row}>
                  <Button
                    type="button"
                    className={styles.primary}
                    onClick={() => void handleSaveWritingSample()}
                    loading={busy}
                    loadingPosition="start"
                    disabled={busy}
                  >
                    {busy ? "Saving…" : "Save"}
                  </Button>
                  {userStyle?.writingSample && (
                    <Button
                      type="button"
                      className={styles.secondary}
                      onClick={handleClearWritingSample}
                      disabled={busy}
                    >
                      Clear
                    </Button>
                  )}
                </Box>
              </Box>
            </>
          )}
        </Box>
      </Box>
    </>
  );
}
