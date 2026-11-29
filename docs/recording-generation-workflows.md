# Recording generation workflows and verification

For repeatable acceptance testing across topics and media types, follow the
[recording stress-testing protocol](loop/recording-stress-testing.md). Use the
workflow and teaching cases below as inputs to each release's case selection.

A user starts in **Recordings**, supplies a source and any context, then uses the adjacent **Video**, **PowerPoint**, and **Announcement** cards. The tables below inventory distinct outcomes, including cancellation, errors, and recovery. Within each row, semantically equivalent button sequences share an outcome. The final section enumerates the actual automated scenarios executed. Browser observations are recorded separately from fixtures and source checks.

## Primary journey — finish a recording and collect two teaching materials

The main success condition is **both an editable PowerPoint and a student announcement for the video just supplied**. The user can leave narration and captions off. Enable automatic generation on the PowerPoint and Announcement cards before capture or the main recording upload. These are account preferences. Each card should identify progress, finish independently, and retain a usable download.

| What the instructor does | Desired outcome | Evidence from this pass |
|---|---|---|
| Upload one meaningful silent screen recording with both cards checked | Both jobs start without another Generate click. Each uses the visible material. | Live upload of the November 28 recording produced both files. |
| Upload speech with meaningful visuals | Speech and screen evidence inform the deck and announcement. | Fixture transcription, model input, and deck and announcement assembly. |
| Record a tab or window without sound, then stop in the app | A new recording appears and starts the same pair of jobs. | Capture completion and scheduler fixtures. Native sharing needs a browser check. |
| Record with shared audio and stop sharing in Chrome | Finish exactly once and use the tracks Chrome actually granted. | Capture fixtures cover external stop and missing audio. |
| Upload and then record a follow-up, or record first and then upload | A new part is added each time. Previously generated decks remain associated with their parts. The project announcement editor shows the latest automatic draft. | Source and saved-state paths tested separately. Sequence needs a live check. |
| Upload several recordings in one selection | Process recordings in order, run the two jobs together within each, and request each finished file separately. | Source loop and scheduler fixtures. An earlier automatic announcement is retrievable from its download; the editor holds a single draft. |
| Supply an institution template and an announcement exemplar | The deck inherits the effective template. The announcement uses the exemplar’s style and the recording’s facts. | The live silent upload used the account’s MCC template and Rize exemplar. Six slides, six slide relationships, and 66 layout parts were present. |
| Replace the deck exemplar or clear it | Explicit exemplar takes priority; clearing it restores the selected institution template. | Fixture template precedence and package checks. |
| Enable captions or narration as a third deliverable | Deck and announcement proceed independently of video rendering. | All three live jobs completed for the silent recording. |
| Upload a source with no instructional evidence | Each card explains its own result. A ready sibling remains retrievable. | On a solid-blue fixture the deck completed but had no instructional value; the announcement reported insufficient evidence. This is a quality gap in the deck path. |
| Return after generation or after the browser suppresses automatic downloads | Find the PowerPoint and Markdown on their own cards without regenerating; download separately or together. | Live card links and separate downloaded files; fixture download and cloud restore checks. |
| Review each result before distributing it | Open the deck, inspect its instructional content and branding; read, edit or copy the announcement. | Live draft included survey anonymity, virtual attendance and evaluation topics. It spent a full paragraph listing repository files and used only one Markdown section heading. Exemplar tone and structure remain a quality gap. |
| Retry just the failed deliverable | Use the failed card’s action; the successful file remains available. | Fixture partial failure and sibling independence. |
| Cancel or deny a recording before it finishes | Neither artifact should appear for the abandoned capture. Both cards should work on the next valid upload or recording. | Capture cancellation and scheduler fixtures. |

Live generation observations above used the production generation pipeline before the card-consolidation release. The source was the unedited 4,082,865-byte WebM. Chrome downloaded a 5,402,027-byte PowerPoint, a 1,467-byte Markdown announcement, and a 3,346,875-byte captioned MP4. The screen descriptions and captions were generated without narration. The solid-blue fixture was a separate negative control.

After the controls shipped in commit 22778d6, I reopened the production project and found both saved downloads enabled on their own cards. Project context, slide settings, announcement, captions, narration and voice/style dialogs each opened and returned focus to their invoking control on Escape. The file chooser included the project announcement, the institution selector became enabled, and the ElevenLabs manager loaded its search field. At a 320-pixel viewport the announcement dialog had matching client and scroll widths (298 pixels). The video mode was restored to CC after the check.

## Second primary journey — decide whether the pair teaches well enough to distribute

Review the two unedited outputs beside the source, exemplar and assignment requirements. First read as a student encountering the concept. Then read as the instructor accountable for accuracy. Finally try an unfamiliar example. A file opening successfully establishes delivery. A correct explanation, a correct application, and a usable next step establish different things.

### Evidence behind the review

- An announcement can orient students at the beginning of a module and establish instructor presence. For this page, read only the subject and opening paragraph, then ask what changed, why it matters and what to do first. The exemplar determines local style, including voice and emoji use. [Cornell Center for Teaching Innovation](https://teaching.cornell.edu/teaching-resources/online-teaching/communicating-students-online)
- Transparent assignment design distinguishes purpose, the task, and criteria for success. A useful announcement can summarize those three briefly and point to the full guide. A useful teaching slide can demonstrate how a criterion applies to a concrete submission. [TILT Higher Ed](https://www.tilthighered.com/transparent-methods)
- Worked examples, connecting concrete and abstract representations, and combining explanatory graphics with words have moderate evidence in the IES practice guide. Deep explanatory questions have strong evidence there. Apply these checks to a concept the deck promises to teach. A scheduling reminder calls for a different treatment. [IES practice guide](https://ies.ed.gov/ncee/wwc/PracticeGuide/1)
- In an engineering presentation study, Garner and Alley investigated slides that paired a sentence-level claim with supporting evidence. For this technical deck, ask what conclusion a learner can draw from each slide and which example or visual supports it. The study setting limits how far its conclusions generalize. [Original study](https://writing.engr.psu.edu/ae_comprehension.pdf)
- Descriptive headings, meaningful links and clear instructions support scanning. Check the Markdown in its destination and inspect PowerPoint reading order in the exported file. Emoji, a valid archive and a branded master each provide only limited evidence of accessibility. [W3C writing guidance](https://www.w3.org/WAI/tips/writing/) · [Microsoft reading-order guidance](https://support.microsoft.com/en-us/powerpoint/make-slides-easier-to-read-by-using-the-reading-order-pane)

### Enumerated teaching-quality cases

Baseline specimen is the generated Final Project Phase 2 Markdown and six-slide PowerPoint. **Met**, **partial**, and **gap** are artifact-review judgments. **Open** identifies a test that needs another fixture, an authoritative source check, a rendered client or a learner. For decisions about publishing, prioritize unsupported facts and contradictions before prose polish. Each row can be run again on a new unedited generation.

| Case | Procedure and desired outcome | Baseline observation |
|---|---|---|
| A1. Identify audience and purpose | Read subject and lead only. A student should identify the project stage and why it matters. | Partial. Phase 2 is clear; the first explanation uses abstract technical analysis and strategic logic. |
| A2. Introduce the underlying concept | Paraphrase how adding real-world constraints changes an optimization recommendation. The lead should make that connection accessible. | Gap. The announcement names requirements but offers no simple decision example. |
| A3. Find the next action | Identify where to start and what to submit without reading every paragraph. | Partial. The Phase 2 Guide and public repository appear late in paragraph two. |
| A4. Distinguish required and optional work | Sort project, survey and event correctly. | Met. The announcement labels the latter two as extra credit. |
| A5. Recognize success criteria | Ask what distinguishes a high-quality submission; look for the behavior being evaluated. | Partial. Scenario testing and executive communication appear, but no example shows how to meet the standard. |
| A6. Verify high-consequence details | Compare anonymity, proof, attendance options, reflection length and deadlines against the assignment. | Mixed. Anonymity, virtual attendance, a photo and 200–300 words are present and consistent with the supplied ideal. Verify the Sunday deadline against the authoritative course page before release. |
| A7. Match instructor voice and economy | Compare opener, direct address, density, length, headings, sign-off and emoji pattern against the actual exemplar. | Partial. Greeting and emoji are present. The draft has one Markdown subsection, a dense file inventory and no instructor sign-off. |
| A8. Preserve source boundaries | Check that names, links, deadlines or holidays from the exemplar do not become new facts. | Met for the Rize holiday and unrelated starter repo. Their absence is appropriate. |
| A9. Make navigation actionable | Follow each resource named in the draft and locate the recording. Missing links should be visible to the instructor before posting. | Gap for standalone distribution. Downloaded Markdown names the guide without a working guide or recording link. |
| A10. Handle emoji-free exemplars | Repeat with a plain-text exemplar. The result should reflect its formatting and tone while preserving the same facts. | Open for this live recording. |
| D1. State the learning objective | Explain what the learner should be able to do after the deck. | Met. Slide 1 identifies a decision-support agent that filters, ranks and recommends. |
| D2. Explain mechanism and purpose | Trace how an optimization result becomes a feasible business decision. | Partial. Slide 1 connects mathematics to action, but the actual transformation is only named. |
| D3. Show a worked example | Follow one candidate through a constraint, rejection or ranking, and an executive recommendation. | Gap. None of the six slides walks through that decision. |
| D4. Provide evidence for the takeaway | For one technical slide, find a concrete comparison, figure, diagram or example supporting the claim. | Gap. Slides 3–4 list rubric descriptors without illustrating an excellent response. |
| D5. Signal a coherent sequence | Read only the slide titles, then outline the thread and identify topic changes. | Partial. The first four belong to the project. The career-fair slides introduce a new topic without labeling it optional. |
| D6. Separate essentials from reference | A quick learner pass should reveal the concept; detailed submission instructions should remain findable. | Partial. Slide 2 is a practical checklist, but it precedes any demonstration of the central skill. |
| D7. Include an appropriate practice check | Ask learners to predict what happens if a constraint changes and justify their answer. | Gap. The slides provide no application prompt or worked answer. |
| D8. Verify numerical claims | Trace each statistic to a time-stamped or instructor-approved source and retain its scope. | Open, publication concern. Slide 5 claims career fairs generate “2x more leads.” The exported slide provides no attribution. |
| D9. Preserve rubric meaning | Compare descriptions with the authoritative rubric and show how students recognize successful work. | Partial. Slides 3–4 explicitly address feasibility, alternatives and trade-offs. Accuracy of every rubric level requires the actual rubric. |
| D10. Check accessibility in the rendered deck | Inspect titles, contrast, minimum readable size, clipping, reading order, and accessible alternatives for instructional visuals. | Open. Editable text was recovered on all six slides. This does not establish rendered legibility or screen-reader order. |
| P1. Align the two deliverables | Compare concept, tasks, criteria and required materials side by side. | Partial. Both cover the decision agent and communication. The deck’s submission slide omits requirements.txt, which the announcement explicitly requires. |
| P2. Preserve optionality across artifacts | Independently identify which activities are optional from either artifact. | Gap in the deck. The announcement marks the career fair as extra credit. Slide 5 calls it a requirement without the optional context. |
| P3. Handle absent evidence | Submit the solid-blue negative control. A released teaching artifact must have usable grounded content. | Mixed. Announcement withheld with a reason; a PowerPoint titled Missing Instructional Content was downloadable. |
| P4. Distinguish style from learning | Apply the same content rubric with institutional branding and an unbranded or different exemplar. | Open. The MCC-branded baseline establishes only one condition. |
| P5. Test learner understanding | Give an unfamiliar budget-limited optimization scenario to a learner who saw only the artifacts. Ask for the filtered choice, justification, and next submission step. Score each against an instructor-authored answer key. | Open. This review did not measure student comprehension. |
| P6. Test repeatability | Generate several unedited pairs from the same facts and compare mandatory facts, optionality and unsupported claims. | Open. A single positive specimen cannot establish generation reliability. |

For mixed results, record the exact slide or paragraph, the source evidence, the learner consequence, and the change that would make the case pass. A missing example can justify revision without invalidating a correct deadline. A contradiction about required work must be resolved before distribution.

## What the research changes about the test

- Plan for the audience and source media first. Speech, meaningful non-speech sounds, and important on-screen events carry different information. Check synchronization and the usefulness of the text against the source. For silent walkthroughs, verify the app's visual-event descriptions against what happens on screen. A playable video or a nonempty VTT alone cannot establish caption quality. [W3C media planning](https://www.w3.org/WAI/media/av/planning/) and [W3C captions guidance](https://www.w3.org/WAI/media/av/captions/)
- A user can decline screen sharing, stop it from the browser, or grant a video track without audio. The capture workflow must recover in each case and honor the actual tracks supplied. [W3C Screen Capture working draft](https://www.w3.org/TR/screen-capture/)
- Moving controls into dialogs changes the keyboard workflow. Test initial focus, forward and reverse traversal, Escape, and focus restoration, including nested confirmations. [W3C dialog keyboard pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)
- A branded deck has two independent acceptance checks. Its slides should use the intended masters and layouts, and people should be able to edit and read the exported content in order. The latter requires opening the file in PowerPoint and checking its reading order. [Microsoft PowerPoint reading order](https://support.microsoft.com/en-us/powerpoint/make-slides-easier-to-read-by-using-the-reading-order-pane)
- For a clone, test permission to use the recording, provider verification state, and whether the chosen voice can be auditioned or selected. These are separate steps from successfully uploading a sample. [ElevenLabs voice library](https://elevenlabs.io/docs/help-center/product/voices/my-voices/what-is-my-voices) and [ElevenLabs cloning](https://elevenlabs.io/docs/eleven-api/concepts/voice-cloning)
- Model interacting settings explicitly. A preset, a per-card upload, and the currently selected recording can each point somewhere different. Check the identity of the source and destination as well as the presence of an artifact. The catalog below groups equivalent journeys and enumerates the eight automatic output subsets. It makes no claim of testing every possible recording or arbitrary sequence of edits. [NIST combinatorial testing](https://tsapps.nist.gov/publication/get_pdf.cfm?pub_id=910001)

## Workflow catalog

**Evidence key.** F means a behavior, parser, data path, or artifact was exercised with fixtures. S means a source or markup contract was checked. M means the particular interaction or judgment still requires a hands-on check. Mixed labels identify where automated evidence ends. A simulated provider response establishes how the app handles a response, not the quality or availability of the live service.

| Recording, setup, and recovery | Desired outcome | Evidence |
|---|---|---|
| Sign in, return to a saved project, or open it on another device | Restore the signed-in account's recording, selected voice, institution, settings, and exports. | F cloud, media |
| Open an empty project or arrive signed out | Appropriate empty state or sign-in guidance; no output starts without a source. | S workspace; M sign-in walkthrough |
| Resolve older data, retry a failed save, or reconcile a concurrent edit | Preserve account boundaries; show recovery; a stale revision cannot overwrite the newer one. | F cloud, storage session; M one-time migration prompt |
| Select or clear institution; revisit saved choice; handle a missing institution or failed template lookup | Persist selection and keep the effective deck template consistent; offer retry on lookup failure. | F cloud, institution actions, deck; M picker interaction |
| Set project title, learning goal, notes; add or remove reference files | The saved context accompanies applicable generation. Canceling a removal leaves the reference in place. | F workflow and cloud for context; M reference upload and confirmation |
| Start screen capture with system audio off/on, finish in app or stop sharing in browser | New playable part uses only granted tracks; capture controls unlock after completion. | F screen capture; M native media picker |
| Deny sharing, cancel pending or finishing capture, get no requested audio, or experience a recorder timeout | Show feedback, stop tracks, release locks, and prevent abandoned files or duplicate jobs. | F screen capture |
| Upload one or more videos; switch source; play, pause, or seek | Selected source appears in embedded viewer. Overrides remain independent. | F output inputs, S navigation; M decoding and playback controls |
| Rename or annotate a part, reorder it, remove it, or cancel removal | Update the correct part and downstream order; removal affects only confirmed part. | F downstream ordering, S controls; M mutation walkthrough |
| Open project, style, or output editor; use keyboard; close, cancel, or reopen | Focus stays in the active editor and returns to its launcher. Layout works at narrow and desktop widths. | S navigation; M rendered keyboard and viewport |
| Switch tabs while running, cancel work, or encounter provider/renderer failure | Keep legitimate capture alive where supported; suppress stale writes and downloads; previous exports survive failure. | F capture, output actions, generation, inputs |

| Narration, CC, and voice | Desired outcome | Evidence |
|---|---|---|
| Generate narration using selected part or a narration-card upload; clear override | Correct source produces a narrated video; download targets that part. | F inputs, actions, generation |
| Choose original audio, generated cue narration, or an imported take | Correct soundtrack and mode are used, with cue work preserved when switching modes. | F project, captions, downloads; M take upload and audition |
| Choose account default or project voice; change voice after generating audio; cancel the change | Subsequent narration uses chosen voice; changing a voice handles existing generated audio explicitly. | F actions, project, voice library; M confirmation |
| Enter speaking guidance, paste a sample transcript, or transcribe a WAV style sample | Style is available to the drafting job and can be edited independently of recording facts. | F general context; M WAV-to-style and subjective delivery |
| Draft cues from recording, add/edit/remove a cue, change timing, seek to it, or copy the script | Cue timing matches the intended visible event; manual edits survive strict validation; script is copyable. | F project, generation and downloads; M seek, clipboard and manual editing |
| Generate or regenerate one voice clip, missing clips, or missing scripts across parts | Fill only eligible gaps; preserve other finished clips; invalid timing produces actionable feedback. | F generation, actions, project; M multi-part UI |
| Import a narration take, mix or replace source audio, render, preview, or download WAV | Export follows the selected audio basis and preserves imported file format; previous valid output survives failure. | F downloads, captions, generation; M listening |
| Generate CC from a speaking recording without narration | Speech becomes editable synchronized cues, VTT, and a captioned original video. | F caption generation, captions, output generation |
| Generate CC from a silent recording or silence mixed with motion | Visible events are described and timed. A provider authorization error must not be mistaken for silence. | F visual captions, caption generation; M human comparison with frames |
| Choose Off, voiced-cue captions, or custom; import SRT/VTT; add, edit, remove, or transcribe captions | Track selection changes appropriately; validate overlapping/reversed times; obtain a usable timed export. | F captions, actions, downloads; M keyboard editing |
| Burn captions into original or narrated video, or obtain separate VTT | Use matching soundtrack and frame source; preserve untouched original and separate toggleable track. | F captions, downloads, generation; M observing end-to-end playback |
| Generate Both on one source or two separate card uploads | Same-source CC follows narration; different sources run independently and receive their own downloads; a failed narration permits supported caption fallback. | F generation, actions, recording output tasks |
| Change or reset an override or edit cues during generation | Reject stale completion and invalidate affected artifacts. | F inputs, downloads, actions |
| Open owner voice manager, search, refresh, browse, audition, or select a voice | Available voices reflect library and verification state. Role without management permission cannot mutate it. | F ElevenLabs actions; M search and audition UI |
| Design a voice, preview candidates, select and save; clone from uploaded recordings with consent | Save the chosen design or clone and expose verification requirements. Reject unsuitable uploads or missing consent. | F ElevenLabs actions; M live creation and identity verification |
| Edit voice name/description, labels or consented samples; set/clear default; follow default | Changes apply only to a manageable voice and validated default; current project can follow or override it. | F ElevenLabs actions, project; M provider round trip |
| Confirm/cancel deleting a managed voice or attempt deleting a default | Protect default voices; remove the correct reference; retain earlier generated audio and require replacement where applicable. | F ElevenLabs actions, project; M destructive live flow |

| PowerPoint, announcement, and delivery | Desired outcome | Evidence |
|---|---|---|
| Generate standard editable PowerPoint from speech, visible evidence, or both | Recording facts and project context produce usable slides; no-evidence input reports a blocker. | F recording deck; M PowerPoint open/read-through |
| Select institution template, choose a different stored template, upload/replace an exemplar, or clear it | Explicit exemplar takes priority, clearing restores institution choice; missing template cannot silently become a generic export. | F deck, branded/exemplar routes, brand-template package |
| Regenerate deck after source or template changes; recover from build failure | New output uses chosen layouts and branding; a failed build preserves prior output. | F deck, brand-template; M visual inspection and reading order |
| Draft an announcement for selected part or all parts in order | Facts are attributable to the chosen recordings. Spoken, silent, captioned and notes-assisted inputs follow appropriate evidence paths. | F announcement, facts, editor, server actions |
| Upload, replace, or clear an announcement exemplar and generate again | Match audience, tone, length, formatting and emoji usage; introduce the relevant concepts without inventing requirements. | F announcement editor and server actions; M natural-language review on live unedited draft |
| Review warnings and timestamped evidence, edit subject/body, insert resource, starter or part watch links | Valid links appear in the intended order; missing links are omitted, warning evidence can be inspected. | F announcement, output downloads; M editing and opening the evidence viewer |
| Cancel a replacement or regenerate, copy the edited announcement or download Markdown | Saved scope and current edits appear in copied/downloaded content. | F announcement and output downloads; M OS clipboard |
| Select any automatic output subset, record/upload, or disable all | Start exactly the enabled work in parallel. Within Both, honor the shared-source dependency. Report partial failure without canceling siblings. | F automatic outputs and recording output tasks |
| Download original, narration audio, transcript, VTT, narrated video, original with CC, narrated with CC, slides, or Markdown individually | Download has the right format, filename, content and source, omitting unfinished files. | F downloads and output downloads; M browser save and playback |
| Choose specific files, one part, all parts, or Download all ready files | One file request per available selected artifact; no ZIP. Handle download suppression or incomplete requests visibly. | F download sequence; M actual browser multi-download prompt |

## Conditional combinations

With three independent auto checkboxes there are eight subsets: none, video, slides, announcement, video + slides, video + announcement, slides + announcement, and all three. When video is enabled the selected mode is narration, CC, or both. This yields **16 distinct automatic output recipes** before source variations (four without video and twelve with video). Capture completion and main-source upload are the two triggering paths. Per-card replacement uploads select an input for that card. For Both mode, include the same selected part, one override, two equal inputs, and two different inputs. Include successful, partial and failed jobs. For deployment verification, cross these branches with a spoken clip, silent moving screen, and unreadable/empty input, at least one multi-part project, and a stored institution template plus explicit exemplar. Native dialog cancellation and provider authenticity require separate evidence.

## Executed test cases

The run below uses Vitest. Assertions against browser interfaces, cloud clients, model results, and provider calls use controlled doubles where the test file supplies them. Source-layout cases inspect wiring. Package-level deck cases inspect generated bytes. Individual names below identify the exact scenario exercised; an expected outcome in the catalog without an executed counterpart remains a verification gap.

On November 29, 2026, **268 tests passed across 31 test files**. A separate, temporary matrix exercised all **16 output recipes** through the real scheduler, per-recording task composition, project updates, and download enumeration. Each case checked the exact set of requested downloads and the saved artifacts. Media generation and external services supplied fixture results for that matrix. All 16 passed.

<details>
<summary>Show each executed scenario by test file</summary>

### src/app/actions/eleven-voice-library.test.ts

- Does not let a signed-in instructor read, synthesize, create, update, delete, or set defaults
- Loads all provider pages and exposes verification and ownership without returning private provider metadata
- Rejects unverified voices and reuses existing synthesis for a limited owner preview
- Rejects missing consent and oversized multipart samples without contacting the provider
- Uploads samples directly and reports verification without replacing a voice or a default
- Designs previews and saves the specific generated ID selected by the owner
- Verifies live ownership before applying only name and description updates
- Adds labels and explicitly consented samples only to a manageable instant clone
- Protects configured and stored defaults and fails closed when the default lookup fails
- Reports confirmed provider deletion even when a raced default cannot be reconciled
- Writes defaults only after provider validation and does not mark them as legacy sample clones
- Compare-clears only the just-selected voice when deletion races the account save

### src/app/actions/institution-branded-decks.test.ts

- Rejects unsigned or switched accounts before reaching service-role storage
- Rejects an authenticated account missing an enrolled MFA step-up
- Scopes listing and signed URLs to the authenticated owner's registered files
- Rejects unsafe filename, size and institution inputs and signs only fresh staging keys
- Publishes unchanged verified pptx bytes to a separate immutable key and clears staging
- Publishes unchanged verified potx bytes to a separate immutable key and clears staging
- Cleans refused staging files and never publishes size mismatches, disguised PPTX or embedded VBA
- Rescues a committed registration after a lost response and removes a definitively unregistered copy

### src/app/actions/lecture-recording-announcement.test.ts

- Carries the brief 19.8-second modality through independent screen evidence and writer review after the career photo overview omits it
- Reproduces the first live audit loss and retains the frame-zero repository checklist even at the forty-line cap
- Does not resurrect initial submission claims explicitly rejected by the original-image audit
- Carries independent declarative source facts into student copy when overview and audit omit them
- Extracts and audits concurrent focused windows with stable global frame IDs
- Bounds focused transcription to the five existing windows for a full short recording
- Keeps supported checklist results and reports focused transcription failures
- Rejects evidence that cites a global image not sent in its focused window
- Extracts then audits original sources via Gemini with a shared deadline
- Does not substitute an unsupported draft when evidence JSON fails
- Returns actionable validation reasons when no source-native actions survive
- Repairs malformed initial rows instead of rejecting them before the image audit
- Retains original timestamped images in repair and reports unresolved screens
- Authenticates before spending and rejects malformed frame input
- Blocks a changed owner before returning a draft
- Executes the real guard and denies suspended accounts before model work
- Returns Gemini's actual concept-first subject and prose unchanged after a separate successful review
- Accepts ordered concept-first optimization prose in the exemplar's emoji paragraph style
- Separates exemplar style from source facts and preserves plain authored prose
- Corrects invented exemplar facts without returning or silently formatting the rejected text
- Uses independent semantic review to reject misclassified actions and permits one corrective writer/reviewer round
- Reports failed review honestly after the bounded correction and preserves reviewed evidence
- Rejects incomplete or invalid reviewer output rather than approving by a truthy field

### src/app/actions/lecture-visual-captions.test.ts

- Grounds intervals at actual sampled screens and audits them against the images
- Keeps descriptions readable across duplicate dense samples until the next meaningful cue
- Rejects invalid/unbound cue sets 0
- Rejects invalid/unbound cue sets 1
- Rejects invalid/unbound cue sets 2
- Rejects invalid/unbound cue sets 3
- Rejects invalid/unbound cue sets 4
- Rejects unsupported visible claims identified by audit
- Requires authorization and does not invoke a provider without it
- Rejects unsorted/out-of-range frame evidence before dispatch
- Rejects incomplete provider responses without substituting generated text
- Checks the account before provider dispatch and before returning captions

### src/lib/lecture-output-transport.test.ts

- Dispatches independent output requests before either response completes
- Rejects malformed successful output 0
- Rejects malformed successful output 1
- Rejects malformed successful output 2
- Preserves authenticated errors and rejects oversized responses and requests
- Observes cancellation before dispatch and during response reading

### src/lib/lecture-recording-announcement-editor.test.ts

- Retains the observed seven-section source topology and contextual activity corrections for writing/review
- Preserves qualifications, negations, and genuinely required alternative attendance without adopting optional context
- Prefers actual checklist spelling over evaluative variants while retaining true case-distinct files
- Accepts fresh concept-first prose unchanged rather than assembling source fragments
- Follows actual heading/emoji cues while keeping headings meaningful to the subject
- Keeps a genuinely short exemplar short without a target floor or duplicated intro field
- Keeps the word allowance and paragraph pacing near the actual exemplar instead of the old 231-word/100-word opener
- Counts source titles as evidence and treats ordered-list markers as formatting
- Rejects invented URLs, altered file spelling, unknown evidence and unsupported numbers
- Requires supplied rubric/anonymity/attendance details without exhaustive scoring prose
- Rejects recap-first, malformed subject, forced plain-style markup and unmatched emojis
- Requires all independent semantic/style review verdicts and rejects prose-only or malformed approvals
- Preserves scoped optional activity facts in the writer evidence manifest

### src/lib/lecture-recording-announcement-facts.test.ts

- Retains the brief visible modality from each screen readout even when the selected facts omit it
- Reports missing/unreadable or invalid screen readouts without inventing attendance alternatives
- Links only a closest preceding same-window activity marker and retains its actual captured timestamp
- Grounds optional attendance in validated same-frame activity context and filters participation debris
- Retains a title-only rubric label and full qualified declarative sentence
- Rejects unscoped citations, inferred extra details and unsafe URLs independently
- Reports invalid and excessive collections without substituting facts

### src/lib/lecture-recording-announcement.test.ts

- Covers every short-recording frame exactly once in chronological windows of at most eight
- Merges same-topic literal duplicates and flags conflicting exact values without contradictory copy
- Keeps distinct filenames/folders/URL subjects and prioritizes supporting quotes under the cap
- Flags changed filename capitalization before deduplicating normalized instructions
- Retains inline submission headers, file bullets and numbered reflection questions
- Preserves negated grouped directives and does not split versions or decimal quantities
- Preserves negation rather than accepting a suffix that inverts an instruction
- Maps integer frame IDs and narrow unambiguous rounding to actual captured times
- Assembles source-native action lines when a model paraphrase is unsupported
- Recognizes an isolated leading extra-credit marker for Career activity
- Recognizes an isolated leading extra-credit marker for Extra Credit Career activity
- Retains supported checklist members when one line or model anchor is unsupported
- Retains range, plus count, virtual alternative and question prompts as optional
- Scopes optional title metadata for Community event (Extra Credit)
- Scopes optional title metadata for Community event [Optional]
- Reports rather than silently restoring initial instructions omitted by the audit
- Preserves every instruction, exact range and named resource in the assembled draft
- Reports deleted filename with its recording timestamp
- Reports deleted range with its recording timestamp
- Reports lost semantic requirement with its recording timestamp
- Reports optional reassignment with its recording timestamp
- Rejects empty, weak, unsupported, and invalid timestamp evidence
- Protects exact values independently of weak model anchors
- Rejects detached matching tokens that lose the actionable relationship
- Preserves an exact grounded submission destination without leaving a dangling instruction

### src/lib/recording-storage-session.test.ts

- Coalesces pending edits and persists a cleared value as a tombstone
- Keeps a stale device edit from overwriting the current revision
- Resumes from the committed revision after losing the write response
- Retries an unsaved edit without adopting another account's settings

### src/app/api/lecture-output/route.test.ts

- Forwards only allowed operations to existing authenticated actions with fixed providers
- Denies unauthenticated requests before any action dispatch
- Denies cross-origin and unsupported operation/argument requests
- Bounds the request stream even without trusted content-length
- Does not dispatch aborted work

### src/app/api/recording-exemplar-deck/route.test.ts

- Authenticates and fences the exact account before inspecting uploaded bytes
- Preflights the real template layout and fills it without a format fallback
- Rejects invalid drafts, unsupported files, and over-budget requests before rendering
- Accepts a PowerPoint at the documented 4 MB limit within the bounded multipart envelope

### src/app/api/recording-branded-deck/route.test.ts

- Does not touch storage without a verified session and exact expected account
- Resolves only owned institution files and inspects capacity without returning original content
- Streams a private PPTX larger than the JSON wire limit from the bounded slide request

### src/app/api/recording-transcription/route.test.ts

- Forwards a payload above React's action-array limit intact
- Refuses unauthenticated and malformed requests before transcription
- Refuses over-budget audio and reports unexpected server failures

### src/app/components/lecture-videos/lecture-announcement.test.ts

- Always reads screens alongside timestamped speech and explicit notes
- Drafts from screenshots alone when audio is rejected and notes and captions are absent
- Drafts from screenshots alone when audio is empty and notes and captions are absent
- Preserves caption timestamps and still samples screens
- Uses notes beyond media limits, reports missing visuals and fails with no evidence
- Uses unique valid section IDs across recordings and aborts before drafting
- Distributes the short recording budget across brief screens without exceeding the duration
- Uses two samples per second on shorter clips and retains the longer recording budget
- Copies only validated links with a singular Watch label and no placeholders
- Persists selected scope and preserves legacy all-recordings order

### src/app/components/lecture-videos/lecture-automatic-outputs.test.ts

- Starts every checked output before another completes and leaves unchecked outputs idle
- Runs precisely the enabled deliverables []
- Runs precisely the enabled deliverables [ 'video' ]
- Runs precisely the enabled deliverables [ 'slides' ]
- Runs precisely the enabled deliverables [ 'announcement' ]
- Runs precisely the enabled deliverables [ 'video', 'slides' ]
- Runs precisely the enabled deliverables [ 'video', 'announcement' ]
- Runs precisely the enabled deliverables [ 'slides', 'announcement' ]
- Runs precisely the enabled deliverables [ 'video', 'slides', 'announcement' ]
- Does not run old projects' unchecked tasks or report progress after abort

### src/app/components/lecture-videos/lecture-caption-generation.test.ts

- Transcribes the selected source without requiring narration or using a separate take
- Describes the same selected source only after verified absence of speech
- Preserves Unauthorized errors instead of treating them as silence
- Preserves Provider failed errors instead of treating them as silence
- Preserves The browser could not read this audio errors instead of treating them as silence
- Does not send encoded PCM silence to speech recognition
- Distinguishes a successful empty speech result from a provider authorization failure

### src/app/components/lecture-videos/lecture-captions.test.ts

- Accepts standard SRT and VTT timestamps and strips style markup
- Rejects reversed timestamps and malformed headers
- Keeps old voiced-cue timing and exports escaped WebVTT text before render
- Preserves custom text on any audio track, while blocking invalid and overlapping cues
- Never substitutes a muted source for narrated or mixed audio
- Makes readable, non-overlapping editable draft timings within each audio chunk
- Uses Gemini with bounded audio chunks and retains the original timeline when some audio is silent
- Transcribes the original recording for decks even with a separate take and captions off
- Does not send sub-PCM dither as recording speech and retains quiet encoded audio

### src/app/components/lecture-videos/lecture-downloads.test.ts

- Renders each burned-in version from its matching audio source
- Orders and names all ready exports and preserves unmodified original bytes
- Keeps the imported narration format and exports the script when captions are off
- Offers original-audio captioned video without requiring a narration render
- Exports the full script as text even when only some cues have voiced captions
- Excludes unfinished and empty generated files
- Toggles a recording group and individual files without including stale or unchecked files
- Requests each selected Blob-backed anchor separately and in displayed order
- Keeps the original-captioned copy through narration changes and invalidates both copies on a caption edit
- Drops stale cue audio and captions when cue timing or the recording changes
- Bounds allocation, schedules cues at their timestamps, and writes a mono WAV

### src/app/components/lecture-videos/lecture-navigation.test.ts

- Places recording controls and the selected part before optional disclosures
- Combines narration and CC beside PowerPoint and announcement actions
- Persists the Video radio selection and one automatic checkbox while retaining independent source controls
- Targets a focusable section and accounts for the sticky app header
- Retains the three persisted audio choices and uses direct download controls

### src/app/components/lecture-videos/lecture-output-actions.test.ts

- Renders and requests download for top captions even when manual transcription has no current audio mix
- Renders and downloads the independent narration input without using the caption or main source
- Saves advanced edits to their independent inputs while retaining the main selection
- Does not request download or overwrite a prior output when the target changed before commit
- Starts transcription on the first activation and saves editable custom captions to the selected part
- Retains custom caption replacement confirmation and its actual button trigger
- Drafts narration directly from source mode while retaining the selected voice and switching mode coherently
- Confirms before replacing existing narration cues
- Advances an existing script to narration audio without replacing its cues
- Requires a new voice choice before generating narration
- Reactivates saved generated audio from source mode without replacing or synthesizing cues
- Offers drafting for blank cue rows and confirms their replacement
- Generates the selected part PowerPoint with current project and account
- Blocks missing institution templates, but lets a project exemplar take precedence
- Does not write results from an aborted task
- Explains unavailable caption audio without starting a task
- Keeps captions progress during its run and ignores callbacks after completion
- Keeps slides progress during its run and ignores callbacks after completion
- Ignores captions callbacks and results after abort
- Ignores slides callbacks and results after abort

### src/app/components/lecture-videos/lecture-output-downloads.test.ts

- Downloads the edited announcement as Markdown with real links from its saved recording scope
- Requests a real blob download and releases its URL after the browser can consume it

### src/app/components/lecture-videos/lecture-output-generation.test.ts

- Starts both jobs on independent uploads without waiting
- Still captions the original if a same-source narration fails
- Fits six freshly drafted clips on a short recording despite overlapping proposed slots
- Extends fresh slots into available gaps without moving fractional event starts earlier
- Uses one shorter Gemini draft and revoices only the replacement after measured audio cannot fit
- Stops after the single timing retry with measured diagnostics and retains prior saved output
- Keeps edited cue timing strict and never retimes or redrafts manual cues
- Honors cancellation during the shorter draft without more voices or rendering
- Accepts a shorter cue inventory and clamps it forward to nearby original event anchors
- Chooses the later event anchor when a combined retry cue is equally close to two events
- Resumes audio at the gesture then drafts, voices, renders, and returns an atomic narration result
- Reuses voiced script cues and keeps the source-audio mix setting
- Captions the current rendered media and burns onto exactly that same blob
- Creates a captioned original video from timed visible events without prerequisite narration
- Rejects invalid caption timing before rendering
- Cleans up a failed audio resume before invoking providers
- Leaves existing outputs intact when synthesis fails
- Rejects a cancelled render without returning replacement output
- Ignores provider and renderer callbacks after the caption primitive has completed

### src/app/components/lecture-videos/lecture-output-inputs.test.ts

- Resolves per-tile IDs without duplicating persisted source blobs or changing another tile
- Stores generated output on its actual uploaded source while preserving selected video and metadata edits
- Rejects stale work if an input is reset, replaced, or edited during generation
- Retains a newly burned video atomically with its captions and still invalidates previous exports
- Retains newly rendered narration and its captions on the rendered variant atomically

### src/app/components/lecture-videos/lecture-project-cloud.test.ts

- Opens the cloud revision without reading or overwriting a local project
- Imports only the same account key and only through a missing-row CAS
- Reports a concurrent device save instead of overwriting it during import
- Does not fall back to local data when cloud loading fails
- Recovers a committed save when the response is lost and the database reordered keys

### src/app/components/lecture-videos/lecture-project-media.test.ts

- Round trips nested files, exports and settings with bounded chunks and warm references
- Rejects cross-account references before downloading
- Fails on upload and incomplete downloads instead of marking files saved

### src/app/components/lecture-videos/lecture-recording-deck.test.ts

- Uses the local exemplar as an explicit override, then restores the institution choice when cleared
- Fits drafts to the selected institution and passes only layout capacity to Gemini
- Does not substitute standard PowerPoint or begin paid work when the selected template is missing
- Combines original speech, visible evidence, and project context into an editable PPTX
- Can draft a deck from an otherwise silent recording and from speech with unavailable visuals
- Requires evidence from the recording and does not generate from project notes alone
- Only replaces a previous deck after a successful generation and file build
- Offers the deck as an individual artifact and includes it in selected downloads
- Delegates deck progress and generation to the shared run owner

### src/app/components/lecture-videos/lecture-recording-output-tasks.test.ts

- Captions the newly narrated recording in Both mode and keeps per-tile uploads

### src/app/components/lecture-videos/lecture-screen-capture.test.ts

- Records a silent file by default and locks the workspace until final data arrives
- Keeps recording across views and saves shared audio when the browser ends sharing
- Discards a share granted after leaving the picker without recording or handing off a file
- Discards pending final data and releases capture on cancel after stop
- Reports picker denial and releases the workspace lock
- Reports an absent audio grant and releases the stream if the recorder never finishes

### src/app/components/lecture-videos/lectureProject.test.ts

- Allows original audio only even with an unfinished narration draft
- Blocks overlapping or overlong cues
- Can retry missing narration without replacing audio on other cues
- Keeps an imported-take export when the notes change
- Preserves saved audio and exports when an active voice is deleted
- Opens an existing lecture under the same account and storage key

### src/app/components/lecture-videos/lectureWorkflow.test.ts

- Uses the current video goal and notes for Gemini's generic drafting path

### src/lib/decks/recording-brand-template.test.ts

- Inherits the actual attached layout from pptx and removes the sample text/notes
- Inherits the actual attached layout from potx and removes the sample text/notes
- Creates slides from a genuinely slide-free template with a valid master
- Refuses detached original slide parts with 0 referenced samples
- Refuses detached original slide parts with 1 referenced samples
- Does not lose branding or leave dangling slide references from special sample decks
- Uses the existing strict positional renderer for ordinary multiple-sample pptx decks
- Uses the existing strict positional renderer for ordinary multiple-sample potx decks
- Rebuilds a native POTX gallery without carrying sample-only content or notes
- Refuses unsafe or ambiguous gallery design graphs: detached
- Refuses unsafe or ambiguous gallery design graphs: external
- Refuses unsafe or ambiguous gallery design graphs: reverse
- Refuses unsafe or ambiguous gallery design graphs: attachment
- Refuses unsafe or ambiguous gallery design graphs: ambiguous-body

</details>
