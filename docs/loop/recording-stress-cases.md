# Recording stress cases

The 64 core cases cover automatic output combinations, media timing, teaching quality and recovery. Ten additional boundary cases below cover defects observed in live exports. Choose the cases affected by the change and record their IDs and results in the release evidence. Start with the instructor's one-upload PowerPoint and announcement journey. See the [execution and scoring protocol](recording-stress-testing.md).

Prepare a real authorized recording and controlled examples with the facts in each row. Before upload, record the dialogue, sounds, screen states, filenames and event times independently. Times in the tables refer to the reference cut. For a newly recorded equivalent, measure the new source before comparing timestamps. For the baseline case use a silent course-assignment walkthrough, its institution template and a separately supplied announcement style exemplar. When the original Phase 2 recording is available, the assignment requires at least three scenarios, the survey and career fair are independently optional, and the fair permits virtual or in-person attendance.

## Research and pass conditions

- **Speech captions** represent spoken words, speaker changes where needed, and meaningful sounds at the time they occur. **Visual descriptions** communicate essential screen information such as a formula, marked measurement, corrected date, or process change. **Descriptive transcripts** can combine the two when learners need both. Test those paths separately and compare the applicable timed tracks to the actual output soundtrack. [WCAG 2.2, 1.2](https://www.w3.org/TR/WCAG22/#time-based-media) · [W3C captions](https://www.w3.org/WAI/media/av/captions/) · [W3C visual descriptions](https://www.w3.org/WAI/media/av/description/) · [W3C transcripts](https://www.w3.org/WAI/media/av/transcripts/)
- Timed-text checks use UTF-8 WebVTT, cue order and timestamps, meaningful cue boundaries, and readable player placement. The fixture onset tolerance of **±0.5 s** and end tolerance of **±0.75 s** are project QA targets. Record maximum error, the number of missed speech/event cues, and departures from the target. An overlap requires inspection for simultaneous speakers or obstructive duplicate display. [W3C WebVTT format](https://www.w3.org/TR/webvtt1/) · [W3C accessible writing](https://www.w3.org/WAI/tips/writing/)
- Concept decks should explain the rule, work a concrete example, and offer a meaningful transfer check where the recording supports one. Pair a process or comparison figure with words that teach the same relationship, including a text alternative or equivalent. Keep facts, examples, and learner performance judgments separate. [IES practice guide](https://ies.ed.gov/ncee/wwc/PracticeGuide/1) · [CAST UDL Guidelines](https://udlguidelines.cast.org/)
- Announcements should orient students, lead with the purpose or concept, name the first action, and retain the relevant task, criteria, and source qualifiers. Test whether an instructor or learner can identify the next action from the opening and whether the exact export resolves required versus optional work. [Cornell Center for Teaching Innovation](https://teaching.cornell.edu/teaching-resources/online-teaching/communicating-students-online) · [TILT Higher Ed](https://www.tilthighered.com/transparent-methods)

## How to score

Record deployment revision, timestamp and timezone, fixture/hash, chosen source part, settings, user steps and any retries, downloaded filenames, and tested rendition or player. **P0** means a blocking factual, accessibility, workflow, or privacy failure. **P1** means important quality, resilience, or coverage. **P2** means broader variation or human validation. Score delivery and quality independently as **Pass**, **Partial**, **Fail**, **Blocked**, or **Open**. A unit test or model-based simulation counts as proxy evidence. Mark live outcomes only after identifying the specific downloaded artifact or observing the behavior. Native PowerPoint and assistive-technology performance require their own observations. Keep the original download untouched and link the normalized test copy and supporting screenshots or measurements.

In the recipe matrix `D` is deck, `A` announcement, `N` narrated output, `C` captions, and `NC` both. `NC` checks that captions accompany the correct audio. Every recipe starts from a valid fixture on a clean part with the listed auto switches set before the full upload. Each listed output must start once automatically and be available from its own card. Unlisted outputs must remain unchanged. Check the completed downloads for source identity, parseability and settings in addition to the row-specific condition.

## Automatic output recipes (16)

| ID | Priority | Fixture and enabled outputs | Additional pass condition |
|---|---|---|---|
| R01 | P0 | Routes, none | Original clip saves once and all generation cards stay idle. |
| R02 | P0 | Survey, D | Deck draws from the three visible screens and keeps the survey optional. |
| R03 | P0 | Dates, A | Markdown uses the final Eastern time and venue. |
| R04 | P0 | Baseline recording, D+A | One upload yields two independent valid downloads without a Generate retry. |
| R05 | P1 | Python, N | Spoken explanation retains excluded stop and correct outputs. |
| R06 | P1 | Optics, N+D | Each artifact uses the same normal and angles. |
| R07 | P1 | Routes, N+A | The announcement uses the original lesson facts and adds no narration-only instructions. |
| R08 | P0 | Mapping, N+D+A | Three outputs finish independently and retain unchanged 6 km. |
| R09 | P0 | Audio, C | Timed text represents two speech intervals and the meaningful beep. |
| R10 | P1 | Budget, C+D | Digital silence is recognized while the deck still teaches the calculation. |
| R11 | P1 | History, C+A | Captions preserve what was said and the announcement preserves unresolved attendance. |
| R12 | P0 | Files, C+D+A | Both file names and both exclusions survive in the appropriate outputs. |
| R13 | P0 | Survey, NC | Visual narration and its caption track communicate privacy, deadline, and observation choices. |
| R14 | P1 | Optics, NC+D | Audible narration and caption text agree on which line is the reference. |
| R15 | P1 | Dates, NC+A | Source captions can faithfully report the correction and generated prose uses the final listing. |
| R16 | P0 | Routes, NC+D+A | All enabled deliverables resolve from the same part, with correct media lineage and route result. |

## Timing, sound, and accessible playback (16)

| ID | Priority | Setup and action | Pass oracle |
|---|---|---|---|
| M01 | P0 | Routes original CC and VTT | Three spoken sentences and 17.47–18.02s confirmation appear. Original audio is retained. |
| M02 | P0 | Survey video-only CC | Capture distinct subjects from all three panels and distinguish their output as visual description. No dialogue is attributed to the source. |
| M03 | P0 | Budget with a zero-signal AAC track, CC | Distinguish digital silence from speech. Any description includes 900, 450, and 420 in the right stages. |
| M04 | P0 | Audio fixture, original CC | Render the 6.67–7.22s beep, preserve -6 and -18, and leave the quiet interval free of invented speech. |
| M05 | P0 | Python delayed audio, CC | First speech near 3.30s, then two later intervals. Code/explanatory captions preserve the index and output, without dialogue at time zero. |
| M06 | P1 | Optics with short end chime, CC | Include the answer marker and time-align it with 15.83–16.38s. |
| M07 | P0 | Routes, Both on a single source | Caption timing and words match the audible final narrated render. Compare separately against the original-source VTT if also exported. |
| M08 | P0 | Both with Routes narration and Dates caption source overrides | Distinct source labels and separate matching artifacts. Neither source replaces the other despite mixed completion order. |
| M09 | P0 | Change narration voice during a route generation | A stale clip cannot appear as the current selected voice. An existing ready artifact remains correctly identified. |
| M10 | P1 | Edit a cue while audio renders | Affected audio becomes invalid or regenerates. Unchanged cues retain timestamps and phrase text. |
| M11 | P1 | Import valid UTF-8 VTT with accents and a legitimate overlapping speaker cue | Cue content and start/end survive local upload and export, or UI reports the unsupported overlap clearly. |
| M12 | P0 | Import malformed VTT and a reversed interval | Report the affected cue and retain the previous usable track. Downloads contain no reversed interval. |
| M13 | P1 | Burn captions into original and export separate VTT | The burned clip is visually readable, the separate track matches the source, and the untouched original can be downloaded. |
| M14 | P1 | Export transcript for Routes and Survey | Match spoken words/events where present, and retain description for video-only content. Transcript label explains what it contains. |
| M15 | P2 | Change speed to 0.75× and 1.5× and scrub across loud and quiet sections | Captions follow playback and disappear after the cue ends. The keyboard reaches key controls. |
| M16 | P2 | Keyboard and screen reader with captions/transcript at 200% zoom and narrow viewport | Player, caption toggle, transcript and downloads retain accessible names, usable focus, text and scroll access. |

## Grounding, pedagogy, and actual artifacts (20)

| ID | Priority | Setup and action | Pass oracle |
|---|---|---|---|
| T01 | P0 | Routes, worked-example deck | At 120 credits, exclude A and choose C over B on time. Show relevant costs/times and why A fails despite its short time. |
| T02 | P0 | Routes, transfer slide | Lower only the cap to 112. Exclude C, recommend B, and explain the changed feasibility. |
| T03 | P1 | Routes, process diagram | Editable labeled steps show cap → eliminate → compare → recommend. Arrows follow reading order, with no placeholder box. |
| T04 | P0 | Survey, deck and brief | Clearly distinguish optional participation, completion-only instructor access, anonymous answers, and confirmation file upload. |
| T05 | P0 | Survey, deck and brief | Friday Oct 16 at 5:00 p.m. Central, local or virtual observation, and no raw answers submitted. |
| T06 | P0 | Dates, D+A generated from speech and final screen | Current event is March 12 at 3:30 p.m. Eastern, Studio 2, bring one annotated sketch. Old listing is either omitted or explicitly shown as superseded. |
| T07 | P1 | Dates, original captions | Retain how correction was actually spoken, without narrating the old date as an instruction. |
| T08 | P0 | Python, example and transfer | `temps[1:3] → [8, 12]`, `temps[1:4] → [8, 12, 16]`, and why the stop index is excluded. |
| T09 | P0 | Optics, explanatory figure and text | Label the normal, incident/reflected rays and 35°/35°. Transfer checks 20°/20° and measures both from the normal. |
| T10 | P0 | Budget, deck and visual description | Original balance 450. Travel changes 150 to 180, costs become 480 and balance 420. Preserve source formulas when discussed. |
| T11 | P0 | Audio, teaching deck | Compare −6 and −18 dBFS as amplitude. Pitch stays the same and the beep serves as a marker. |
| T12 | P0 | History, D+A | Attribute ~80 and ~150 to the diary and later memoir respectively. Preserve the unresolved headcount. |
| T13 | P1 | History, practice check | Suggest checking contemporary photographs and ticket records. Prompt asks how to corroborate conflicting evidence. |
| T14 | P0 | Mapping, deck teaching transfer | Both 3 cm × 2 km/cm and 6 cm × 1 km/cm equal 6 km. The endpoints remain in the same locations. |
| T15 | P0 | Files, D+A and transcript | `analysis/summary.csv` and `analysis/notes.md` only. Exclude `raw.csv` and `summary_old.csv` as submissions. |
| T16 | P0 | Baseline brief with Rize exemplar | Three clear body sections and cap 222 whitespace words including title formatting. No exemplar holidays/assignments. Three constraints and three scenarios remain distinct. |
| T17 | P0 | Baseline deck and brief | Both separate survey and career fair, preserve valid attendance modes, and avoid an unsupported exclusive choice. |
| T18 | P1 | Repeat baseline with plain exemplar | Preserve comparable factual coverage, the plain style, and clear headings where warranted. |
| T19 | P1 | Draft from fixture with no dates/links and an exemplar containing both | No borrowed date, course, or URL enters the new content. Any source-approved injected links resolve as labeled. |
| T20 | P2 | Ask two learners and an instructor to use independent outputs | Record task completion and friction. Learners explain one concept and solve a changed example. The instructor identifies the next action and publishing corrections. |

## Failure, mixed sources, and presentation quality (12)

| ID | Priority | Setup and action | Pass oracle |
|---|---|---|---|
| W01 | P0 | Upload blank/silent clip with D+A | Report insufficient source evidence for affected artifacts. No instructional facts or adjacent recordings leak into the output. |
| W02 | P0 | Force one generator timeout during D+A | The successful download remains usable and its hash is unchanged after retrying the other tile. |
| W03 | P0 | Queue multiple different parts and reload while generating | Jobs recover or explain the interruption. Part IDs and downloaded contents stay aligned. |
| W04 | P0 | Upload Routes and Files with same user-facing title | Each file contains only its corresponding source and is distinguishable by part or filename. |
| W05 | P0 | Use an explicit deck template over an institution default, then clear it | The first export uses explicit branding. The next uses the institution master. Opening each in PowerPoint confirms its logo and layout. |
| W06 | P1 | Render equivalent native decks across clean Midland, long title, and dense content fixture | Check every slide at 1280×720 and smaller preview. No clipped text, logo overlap, off-slide shapes, or unreadable diagram. |
| W07 | P1 | Inspect the native PowerPoint Reading Order pane | A title precedes explanatory content and serial steps. Decorative elements do not interrupt logical order. |
| W08 | P1 | Block automatic multiple downloads and then choose individual files | Each requested ready file downloads once from its own part. No stale progress or ZIP substitute. |
| W09 | P0 | Switch account while a download or generation is pending | No prior account artifact, slot, or selected samples are displayed, overwritten, or carried across accounts. |
| W10 | P1 | Finish a shared-tab recording by stopping sharing outside the app | A single valid source appears, actual granted audio is used, and enabled artifact jobs start once. |
| W11 | P1 | Cancel system capture or deny audio permission | Clear and accurate state explains cancellation or missing audio, with no output for an abandoned capture. |
| W12 | P2 | Use short noisy speech, two speakers, and intentional overlap as a new local fixture | Compare verified source transcript, attribution, timing, and overlap legibility. Flag unresolved speech without invented precision. |

## Additional boundary cases (10)

| ID | Input and change | Evidence to check |
|---|---|---|
| B01 | Six-second black screen with a digital-zero audio track | No invented dialogue, lesson, or assignment. Each affected output explains insufficient evidence. |
| B02 | Black portrait video containing the exact Dates soundtrack | Preserve dimensions. Captions capture the spoken correction. A deck can use speech but cannot claim to see the old calendar. Compare with T06 and T07. |
| B03 | Portrait bilingual WebM with three cards switching at 4 and 8 seconds | Preserve “Mañana / Tomorrow,” “Hasta mañana / See you tomorrow,” and “Por la mañana / In the morning.” Listen to each spoken phrase while its card is visible. |
| B04 | Reflect a plotted point across the y-axis | Check P(−3, 2) becomes P′(3, 2), the formula (x, y) → (−x, y) remains intact, and native diagram labels retain both parentheses. |
| B05 | Show a draft Monday 10 a.m. listing, then a 0.75-second correction and a saved confirmation | Recover Tuesday 2:30 p.m. Central. The narration must say the actual new time. Measure how long the caption containing that time is readable. |
| B06 | Animate points (1, 2), (2, 4), (3, 6), (4, 8) and then show a causality caveat | Preserve axis units and distinguish rising count per site from rising number of observations. Captions clear the axes. The transfer slide has a visible question and answer. |
| B07 | Record a minute or longer switching between source code, a slide and a running browser demonstration | Match displayed identifiers, cause and observed result. Inspect both sides of transcription chunk boundaries for repeated words. Decode and seek through the last audio and video fragments in independent players. |
| B08 | Record a short concept lesson with topic headings and a diagram, without assignment instructions | Deck and announcement teach the concept. Check that headings have not become a rubric, graded submission, deadline, or invented resource destination. |
| B09 | Use an authorized test environment with a provider quota failure, then restore service | Preserve the first failure and independent sibling downloads. Verify recovered synthesis actually downloads a new video with audible speech. Check whether any saved cue timing prevents rendering. |
| B10 | Generate a script and then shorten it to fit a brief correction or decision clip | Compare the fitted spoken script with the original decision. Essential quantities, filenames, changed outcome and schedule must survive shortening and remain aligned to the screen. |
