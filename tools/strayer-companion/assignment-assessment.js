// Generic assessment uses the assignment's own frozen native rubric. The quiz
// report mapping remains a separate path and never receives unrelated titles.
async function generalAttemptAction(expectedUrl, action, context) {
  let dispatched = false;
  try {
    const norm = value => String(value || "").normalize("NFKC").replace(/[\s\u200B]+/g, " ").trim();
    const visible = element => !!element?.getClientRects().length && getComputedStyle(element).visibility !== "hidden";
    const text = element => norm(element?.innerText ?? element?.textContent);
    const fail = message => { throw new Error(message); };
    const loading = message => { const error = new Error(message); error.retryableAssignmentReadiness = true; throw error; };
    const nativeUrl = raw => {
      try {
        const value=new URL(raw),params=value.searchParams;
        if(value.origin!=="https://canvas.strayer.edu"||value.hash||value.username||value.password||!/\/courses\/[1-9][0-9]*\/gradebook\/speed_grader\/?$/.test(value.pathname)||
          [...params.keys()].some(key=>!["assignment_id","student_id","facAttempt","anonymous_id"].includes(key))||
          ["assignment_id","student_id"].some(key=>params.getAll(key).length!==1||!/^[1-9][0-9]*$/.test(params.get(key)||""))||
          ["facAttempt","anonymous_id"].some(key=>params.getAll(key).length>1)||params.has("facAttempt")&&!/^[1-9][0-9]*$/.test(params.get("facAttempt"))||
          params.has("anonymous_id")&&(!/^[A-Za-z0-9_-]{1,128}$/.test(params.get("anonymous_id"))||!params.has("facAttempt")))return null;
        params.sort();return value.href;
      }catch{return null;}
    };
    const guard = () => {
      if (!nativeUrl(expectedUrl) || nativeUrl(location.href)!==nativeUrl(expectedUrl) || navigator.onLine === false) fail("The assignment document changed or is offline.");
    };
    guard();
    const url = new URL(expectedUrl);
    const courseId = url.pathname.match(/^\/courses\/([1-9]\d*)\/gradebook\/speed_grader\/?$/)?.[1];
    const assignmentId = url.searchParams.get("assignment_id");
    if (!courseId || !/^[1-9]\d*$/.test(assignmentId || "")) fail("The assignment attempt identity is unsupported.");
    const titles = [...new Set([...document.querySelectorAll("a[href]")].filter(element => visible(element) &&
      new URL(element.href).pathname === `/courses/${courseId}/assignments/${assignmentId}`).map(text).filter(Boolean))];
    if (!titles.length) loading("Waiting for the native assignment title to mount.");
    if (titles.length !== 1 || titles[0] !== norm(context.title) && titles[0] !== norm(context.facTitle)) fail("The Canvas assignment does not match its FAC row.");
    const navs = [...document.querySelectorAll("nav")].filter(nav => visible(nav) && [...nav.querySelectorAll("h2")].some(heading =>
      heading.closest("nav") === nav && norm(heading.textContent) === "Student navigation"));
    if (!navs.length) loading("Waiting for the native learner controls to mount.");
    if (navs.length !== 1) fail("The native attempt learner controls are ambiguous.");
    const buttons = [...navs[0].querySelectorAll("button")].filter(visible);
    const name = element => norm(element.getAttribute("aria-label")) || norm(element.textContent);
    if (buttons.length < 3) loading("Waiting for the complete native learner controls.");
    if (buttons.length !== 3 || name(buttons[0]) !== "Previous student" || name(buttons[2]) !== "Next student" || !name(buttons[1]))
      fail("The native attempt learner controls could not be verified.");
    const identityHash = value => {
      const normalized = (String(value).normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).sort().join(" ");
      if (!normalized) return null;
      let first = 14695981039346656037n, second = 7809847782465536322n;
      for (const char of normalized) {
        const code = BigInt(char.codePointAt(0));
        first = BigInt.asUintN(64, (first ^ code) * 1099511628211n);
        second = BigInt.asUintN(64, (second ^ code) * 1099511628211n);
      }
      return first.toString(16).padStart(16,"0") + second.toString(16).padStart(16,"0");
    };
    const learnerLeaves = () => [...buttons[1].querySelectorAll("span")].filter(span => !span.children.length).map(span => norm(span.textContent)).filter(Boolean);
    const leaves = learnerLeaves();
    const learnerCandidates = [...new Set([...leaves, name(buttons[1])])].filter(value => identityHash(value) === context.learnerHash);
    let learnerEvidence = null;
    let learnerIdentity = learnerCandidates[0];
    const selectorSnapshot = () => JSON.stringify([learnerLeaves(), norm(buttons[1].textContent), norm(buttons[1].getAttribute("aria-label")), norm(buttons[1].getAttribute("title"))]);
    const selectedSnapshot = selectorSnapshot();
    const originalityLinks = () => {
      const links = [...document.querySelectorAll("a[href]")].filter(element => visible(element) && /\/originality_report\//.test(element.href));
      if (!links.length || links.length > 100) fail("The truncated learner requires current native submission report evidence.");
      return links.map(element => {
        if (!element.closest("section") || element.closest("nav,#comments,.comments,[data-testid='submission-comment'],[contenteditable='true']"))
          fail("The native submission report is outside its current assessment section.");
        const report = new URL(element.href);
        const match = /^\/courses\/([1-9][0-9]*)\/assignments\/([1-9][0-9]*)\/submissions\/([1-9][0-9]*)\/originality_report\/attachment_([1-9][0-9]*)$/.exec(report.pathname);
        if (report.origin !== url.origin || report.username || report.password || report.hash || !match || match[1] !== courseId || match[2] !== assignmentId ||
            match[3] !== url.searchParams.get("student_id") || [...report.searchParams.keys()].join(",") !== "attempt" ||
            report.searchParams.get("attempt") !== url.searchParams.get("facAttempt")) fail("The native submission reports conflict with the approved learner or revision.");
        return [report.href, match[4]];
      }).sort((a,b) => a[0].localeCompare(b[0]));
    };
    if (!context.learnerHash) fail("The approved FAC learner identity is unavailable.");
    if (!learnerIdentity) {
      // Only the observed initials plus literal ellipsis selector is eligible.
      // A full but mismatching name must never fall through to API evidence.
      const truncated = leaves.filter(value => value !== "...");
      const rawText = norm(buttons[1].textContent);
      if (truncated.length !== 1 || leaves.length > 2 || !/^[\p{L}\p{N}]{1,8}$/u.test(truncated[0]) ||
          !rawText.includes("...") || rawText.replace(/\.\.\.|\s/g, "") !== truncated[0] ||
          ["aria-label","title"].some(attribute => norm(buttons[1].getAttribute(attribute)) && norm(buttons[1].getAttribute(attribute)) !== rawText))
        fail("The native selected learner does not match the approved FAC attempt.");
      const revision = url.searchParams.get("facAttempt"), student = url.searchParams.get("student_id"), alias = url.searchParams.get("anonymous_id");
      if (!/^[1-9][0-9]*$/.test(revision || "") || context.facRevision !== revision) fail("The truncated learner requires an exact current FAC revision.");
      const links = originalityLinks();
      learnerEvidence = context.learnerEvidence;
      if (action === "inspect" || action === "identity") {
        const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 5000);
        try {
          const read = async path => {
            const response = await fetch(path, { method:"GET", credentials:"same-origin", redirect:"error", cache:"no-store", signal:controller.signal, headers:{Accept:"application/json"} });
            if (!response.ok || response.redirected || response.url !== new URL(path,url.origin).href) fail("The official Canvas learner evidence is unavailable.");
            const value = await response.json();
            if (!value || typeof value !== "object" || Array.isArray(value)) fail("The official Canvas learner evidence is malformed.");
            return value;
          };
          const [submission,user] = await Promise.all([
            read(`/api/v1/courses/${courseId}/assignments/${assignmentId}/submissions/${student}`),
            read(`/api/v1/courses/${courseId}/users/${student}`),
          ]);
          const id = value => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? String(value) : typeof value === "string" && /^[1-9][0-9]*$/.test(value) ? value : null;
          const words = norm(user.name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
          const initials = [words.map(word => [...word][0]).join(""), words.length > 1 ? [...words[0]][0] + [...words.at(-1)][0] : ""].filter(Boolean);
          const files = Array.isArray(submission.attachments) ? submission.attachments.map(file => id(file.id)) : [];
          if (id(user.id) !== student || typeof user.name !== "string" || identityHash(user.name) !== context.learnerHash ||
              !initials.some(value => value.toLowerCase() === truncated[0].toLowerCase()) || id(submission.user_id) !== student ||
              id(submission.assignment_id) !== assignmentId || id(submission.attempt) !== revision || !id(submission.id) ||
              (submission.anonymous_id ?? null) !== alias || !files.length || files.some(value => !value) || new Set(files).size !== files.length ||
              links.some(([,file]) => !files.includes(file))) fail("The official Canvas learner or current submission conflicts with the native evidence.");
          learnerEvidence = { courseId, assignmentId, student, revision, alias, submissionId:id(submission.id), learnerHash:context.learnerHash,
            initials:truncated[0], links, verifiedAt:Date.now() };
        } finally { clearTimeout(timer); }
      }
      guard();
      if (selectedSnapshot !== selectorSnapshot() || JSON.stringify(links) !== JSON.stringify(originalityLinks()) ||
          !learnerEvidence || learnerEvidence.courseId !== courseId || learnerEvidence.assignmentId !== assignmentId || learnerEvidence.student !== student ||
          learnerEvidence.revision !== revision || learnerEvidence.alias !== alias || learnerEvidence.learnerHash !== context.learnerHash ||
          learnerEvidence.initials !== truncated[0] || !/^[1-9][0-9]*$/.test(learnerEvidence.submissionId || "") ||
          !Number.isSafeInteger(learnerEvidence.verifiedAt) || Date.now() < learnerEvidence.verifiedAt || Date.now()-learnerEvidence.verifiedAt > 5000 ||
          JSON.stringify(learnerEvidence.links) !== JSON.stringify(links)) fail("The current learner evidence changed or expired before the native action.");
      learnerIdentity = JSON.stringify(["official-truncated",context.learnerHash,learnerEvidence.submissionId,revision,alias,links]);
    }
    const words = learnerIdentity.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const initials = [words.map(word => [...word][0]).join(""), words.length > 1 ? [...words[0]][0] + [...words.at(-1)][0] : ""].filter(Boolean).map(value => value.toLowerCase());
    if (!learnerEvidence && leaves.some(value => identityHash(value) !== context.learnerHash && !initials.includes(value.toLowerCase().replace(/\s/g,""))))
      fail("The selected learner controls contain conflicting identities.");
    const attempts = [...document.querySelectorAll("select#submission_to_view,select[name='submission_to_view']")].filter(visible);
    if (attempts.length > 1) fail("The native attempt revision is ambiguous.");
    const displayedAttempt = attempts.length ? /^Attempt\s+([1-9][0-9]*)$/i.exec(norm(attempts[0].selectedOptions?.[0]?.textContent))?.[1] : null;
    if (context.facRevision && (displayedAttempt && displayedAttempt !== context.facRevision || attempts.length && norm(attempts[0].value) !== context.facRevision))
      fail("The selected native attempt revision conflicts with the approved FAC link.");
    const revision = attempts.length ? norm(attempts[0].value) : url.searchParams.get("facAttempt") || "current";
    if (action === "identity") return { ok:true, value:{learnerEvidence} };
    const previews = [...document.querySelectorAll("iframe#submission-preview-iframe")].filter(visible);
    if (!previews.length) loading("Waiting for the native submission preview to mount.");
    if (previews.length !== 1) fail("One visible native submission preview is required.");
    const frameIndex = [...Array(window.frames.length).keys()].find(index => window.frames[index] === previews[0].contentWindow);
    if (!Number.isInteger(frameIndex)) loading("Waiting for the native submission preview window.");
    const preview = { src: previews[0].src, frameIndex };
    if (!preview.src || preview.src === "about:blank") loading("Waiting for the native submission preview URL.");
    const editors = [...document.querySelectorAll('iframe[title^="Rich Text Area"]')].filter(visible);
    const editor = editors.length === 1 ? editors[0].contentDocument?.body : null;
    if (!editor?.isContentEditable) loading("Waiting for the native assignment draft editor to mount.");
    const occupied = () => !!text(editor) || !!editor.querySelector("img,video,audio,iframe,object,embed,svg,canvas,table,hr,input,[data-mce-object],[data-mce-p-object]") ||
      [...editor.querySelectorAll("*")].some(node => !["P", "DIV", "BR", "SPAN"].includes(node.tagName) || [...node.attributes].some(attribute => attribute.name !== "data-mce-bogus"));
    const grades = [...document.querySelectorAll("input")].filter(input => visible(input) && [...(input.labels || [])].some(label =>
      /^Grade out of \d+(?:\.\d+)?$/.test(norm(label.textContent))));
    if (!grades.length) loading("Waiting for the native final grade field to mount.");
    if (grades.length !== 1) fail("The native final grade field is missing or ambiguous.");
    const inputs = [...document.querySelectorAll("input")].filter(input => visible(input) && [...(input.labels || [])].some(label => norm(label.textContent) === "Criterion Score"));
    if (!inputs.length) loading("Waiting for a supported native assignment rubric to mount.");
    if (inputs.length > 100) fail("This assignment has no supported native rubric.");
    const nativeRows = inputs.map(input => ({ input, row: input.closest("tr") }));
    if (nativeRows.some(({row}) => !row) || new Set(nativeRows.map(({row}) => row)).size !== nativeRows.length) fail("The rubric criterion rows are ambiguous.");
    const ratingDescription = button => {
      let description = text(button);
      const content = [...button.childNodes].filter(node => norm(node.textContent));
      const selected = button.getAttribute("aria-pressed") === "true" || button.getAttribute("aria-selected") === "true";
      const marker = node => node?.nodeType === 1 && node.tagName === "SPAN" && !node.children.length && norm(node.textContent) === "Selected" &&
        (selected || String(node.getAttribute("class") || "").split(/\s+/).some(value => /screenReaderContent$/.test(value)));
      // Native status badges may precede or follow the substantive rating.
      // Strip only a separate direct selection marker, never prose containing
      // the word Selected or the same text on an unselected rating.
      if (marker(content[0])) description = description.replace(/^Selected\s*/, "");
      if (content.length > 1 && marker(content.at(-1))) description = description.replace(/\s*Selected$/, "");
      return description.trim();
    };
    const rows = nativeRows.map(({input,row}, index) => {
      const choices = [...row.querySelectorAll("button")].filter(visible).filter(button => /\bpts\b/i.test(text(button)));
      if (!choices.length || choices.length > 100) fail("A rubric criterion has no unique native rating choices.");
      const cell = row.querySelector("th,td");
      const description = cell && !cell.querySelector("input") ? text(cell) : "";
      if (!description || description.length > 12000) fail("A rubric criterion description is missing or unsupported.");
      const ratings = choices.map((button, ratingIndex) => {
        const description = ratingDescription(button);
        const matches = [...description.matchAll(/(?:^|\s)(\d+(?:\.\d+)?)\s*(?:to\s*>?\s*\d+(?:\.\d+)?\s*)?pts\b/gi)];
        if (matches.length !== 1 || description.length > 6000 || Number(matches[0][1]) > 100000) fail("A rubric rating's native points are ambiguous.");
        return { id: `rating-${ratingIndex}`, description, points: Number(matches[0][1]) };
      });
      const selected = choices.map((button, index) => button.getAttribute("aria-pressed") === "true" || button.getAttribute("aria-selected") === "true" ||
        [...button.querySelectorAll("span")].some(span => norm(span.textContent) === "Selected" || norm(span.getAttribute("aria-label")) === "Selected") ? ratings[index].id : null).filter(Boolean);
      if (selected.length > 1) fail("A rubric criterion has conflicting selected ratings.");
      return { input, choices, selected: selected[0] || null, criterion: { id: `criterion-${index}`, description, ratings } };
    });
    const rubric = rows.map(row => row.criterion);
    // Chrome's isolated-world transport may reorder object keys. Freeze typed
    // values in ordered arrays, preserving criterion/rating order and values.
    const rubricValues = value => value.map(criterion => [criterion.id, criterion.description,
      criterion.ratings.map(rating => [rating.id, rating.description, rating.points])]);
    const proof = JSON.stringify([expectedUrl, titles[0], learnerIdentity, revision,
      [preview.src, preview.frameIndex], rubricValues(rubric)]);
    const commentCandidates = [...new Set([
      ...document.querySelectorAll('#comments .comment,.comments .comment,[data-testid="submission-comment"]'),
      ...[...document.querySelectorAll("button")].filter(button => /^Delete comment:/i.test(name(button)) || /^Delete comment:/i.test(norm(button.getAttribute("title")))),
    ])].filter(element => visible(element) && (text(element) || element.getAttribute("aria-label")));
    const commentRevision = element => {
      const owner = element.closest("[data-submission-attempt],[data-attempt]");
      return owner?.getAttribute("data-submission-attempt") || owner?.getAttribute("data-attempt") || null;
    };
    const priorComments = commentCandidates.filter(element => !commentRevision(element) || commentRevision(element) === revision);
    const rubricCommentDraft = [...document.querySelectorAll("textarea")].some(element => visible(element) && norm(element.value));
    const eligible = !norm(grades[0].value) && !occupied() && !rubricCommentDraft && !priorComments.length && rows.every(row => !norm(row.input.value) && !row.selected);
    if (action === "inspect") return { ok: true, value: { title: titles[0], revision, preview, proof, rubric, eligible,
      ...(priorComments.some(element => !commentRevision(element)) ? { reviewReason: "Prior published feedback could not be attributed to this submission revision. It was preserved for review." } : {}) } };
    const delivery = ["submitCanvasAssessment","submitCanvasComment"].includes(action);
    const completion = action === "verifyCanvasCompletion";
    const allowedSavedGrade = (action === "submitCanvasComment" || completion) && Number.isFinite(context.persistedScore) &&
      norm(grades[0].value) && Number(grades[0].value) === context.persistedScore;
    if (proof !== context.proof || JSON.stringify(rubricValues(rubric)) !== JSON.stringify(rubricValues(context.rubric)) || norm(grades[0].value) && !allowedSavedGrade ||
        action !== "captureDraft" && !delivery && occupied() || rubricCommentDraft || !completion && priorComments.length)
      fail("The attempt, submission, rubric, grade or draft changed. Existing work was preserved.");
    const applied = context.applied || [];
    for (const row of rows) {
      const expected = applied.find(choice => choice.criterionId === row.criterion.id);
      if (expected) {
        const rating = row.criterion.ratings.find(rating => rating.id === expected.ratingId);
        if (rating && !norm(row.input.value) && (!row.selected || row.selected === rating.id)) loading("Waiting for the selected native rubric rating to reflect its points.");
        if (!rating || row.selected !== rating.id || !norm(row.input.value) || Number(row.input.value) !== rating.points)
          fail("A previously selected native rating changed. Review the preserved rubric.");
      } else if (row.selected || norm(row.input.value)) fail("The rubric acquired an existing rating. It was preserved.");
    }
    if (action === "captureDraft") {
      if (applied.length !== rows.length || !text(editor) || text(editor).length > 64000 || editor.innerHTML.length > 128000 ||
          editor.querySelector("img,video,audio,iframe,object,embed,svg,canvas,table,input,[data-mce-object],[data-mce-p-object]"))
        fail("A complete supported generated draft is required for delivery preparation.");
      // Private only: a future durable delivery plan binds exact HTML and text,
      // selection and document proof. It never enters worker/account status.
      return { ok: true, value: { proof, revision, rubric, applied, commentText: text(editor), commentHtml: editor.innerHTML } };
    }
    if (completion) {
      if (applied.length !== rows.length || occupied()) fail("New edits appeared after delivery. The tab was preserved.");
      return {ok:true,value:{verified:true}};
    }
    if (delivery) {
      if ([...document.querySelectorAll("input,select,[role='checkbox'],[role='radio']")].some(control=>
          /group[_-]?comment|comment.*group/i.test(control.getAttribute("name")||"") || visible(control) &&
          /\b(?:group comment|group members|entire group|whole group|send to.*group|post to.*group)\b/i.test(norm([
            control.getAttribute("aria-label"),control.getAttribute("title"),control.closest("label")?.textContent,
            ...[...(control.labels||[])].map(label=>label.textContent)].join(" ")))))
        fail("Group-recipient controls are unsupported for individual Canvas delivery.");
      const phase = action === "submitCanvasAssessment" ? "reserve-assessment" : "reserve-comment";
      if (context.reservedPhase !== phase || applied.length !== rows.length || !context.commentText ||
          text(editor) !== context.commentText || editor.innerHTML !== context.commentHtml)
        fail("The reserved delivery plan or exact generated draft changed. Nothing was submitted.");
      const label = action === "submitCanvasAssessment" ? "Submit Assessment" : "Submit Comment";
      const matches = [...document.querySelectorAll("button")].filter(button => visible(button) && text(button) === label);
      const trigger = matches.length === 1 ? matches[0] : null;
      if (!trigger || trigger.disabled || trigger.getAttribute("aria-disabled") === "true" || trigger.getAttribute("type")?.toLowerCase() !== "button" ||
          trigger.form || trigger.closest("form,a[href]") || trigger.hasAttribute("form") || trigger.hasAttribute("formaction"))
        fail("The exact unassociated native delivery control is unavailable. Nothing was submitted.");
      guard();
      dispatched = true;
      trigger.click();
      return { ok: true, value: { action }, dispatched };
    }
    if (action === "verify") return { ok: true, value: { verified: true } };
    if (action === "rating") {
      const row = rows.find(row => row.criterion.id === context.choice?.criterionId);
      const index = row?.criterion.ratings.findIndex(rating => rating.id === context.choice.ratingId);
      if (!row || index < 0 || applied.some(choice => choice.criterionId === row.criterion.id)) fail("The assessed native choice is invalid or already applied.");
      const button = row.choices[index];
      // Canvas's observed rating controls use type=submit without a form.
      // An associated form would create a posting path and is never clicked.
      if (button.form || button.closest("form,a[href]") || button.hasAttribute("form") || button.hasAttribute("formaction"))
        fail("This rubric rating is associated with a form or navigation. It requires manual review.");
      guard();
      dispatched = true;
      button.click();
      return { ok: true, value: { applied: context.choice }, dispatched };
    }
    if (action !== "generate" || applied.length !== rows.length) fail("The complete assessed rubric must be selected before feedback generation.");
    const trigger = document.querySelector("button#fa-generate-feedback");
    if (!visible(trigger) || trigger.disabled || text(trigger) !== "Generate Feedback") fail("The existing Generate Feedback control is unavailable.");
    if ((trigger.form || trigger.closest("form") || trigger.hasAttribute("form")) && trigger.getAttribute("type")?.toLowerCase() !== "button")
      fail("The feedback control is associated with a submitting form. It was preserved for review.");
    guard();
    dispatched = true;
    trigger.click();
    let previous = "", stableSince = 0;
    const until = Date.now() + 20000;
    while (Date.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 250));
      guard();
      if (!buttons[1].isConnected || !navs[0].isConnected || editors[0].contentDocument?.body !== editor || previews[0].src !== preview.src ||
          (learnerEvidence ? selectedSnapshot !== selectorSnapshot() || JSON.stringify(learnerEvidence.links) !== JSON.stringify(originalityLinks()) :
            !learnerLeaves().concat(name(buttons[1])).some(value => identityHash(value) === context.learnerHash)))
        fail("The native attempt or draft editor changed during generation.");
      if (!grades[0].isConnected || norm(grades[0].value) || rows.some(row => {
        const choice = applied.find(choice => choice.criterionId === row.criterion.id);
        const rating = row.criterion.ratings.find(rating => rating.id === choice?.ratingId);
        const selected = row.choices.map((button,index) => button.getAttribute("aria-pressed") === "true" || button.getAttribute("aria-selected") === "true" ||
          [...button.querySelectorAll("span")].some(span => norm(span.textContent) === "Selected" || norm(span.getAttribute("aria-label")) === "Selected") ? row.criterion.ratings[index].id : null).filter(Boolean);
        return !row.input.isConnected || !rating || Number(row.input.value) !== rating.points || !norm(row.input.value) || selected.length !== 1 || selected[0] !== rating.id;
      })) fail("The native grade or selected rubric changed during feedback generation.");
      const fresh = text(editor);
      if (fresh !== previous) { previous = fresh; stableSince = Date.now(); }
      if (fresh && Date.now() - stableSince >= 1000) return { ok: true, value: "Fresh stable feedback appeared in the correct assignment draft. Nothing was posted.", dispatched };
    }
    fail("Feedback generation was clicked once but its draft could not be verified. Inspect the preserved tab.");
  } catch (error) { return { ok: false, error: error.message || "The assignment could not be safely verified.", dispatched,
    ...(error.retryableAssignmentReadiness ? { retryableAssignmentReadiness: true } : {}) }; }
}

// Identity network reads complete before the final worker/account boundary.
// The mutation itself receives only short-lived evidence and rechecks native
// controls synchronously in the original pinned document.
async function executeGeneralAction(worker, tab, action, context, top) {
  const identity = await execute(tab.id, generalAttemptAction, [tab.url, "identity", context], top);
  let finalTop = top;
  if (["submitCanvasAssessment","submitCanvasComment","verifyCanvasCompletion"].includes(action)) {
    finalTop = await canvasDeliveryFinalBoundary(worker,tab,{url:nativeQueueAttempt(tab.url)?.canonical},top.documentId);
  } else {
    await workerScope(worker);
    if (!await workerAuthorization(worker) || pendingControl(worker)) throw new Error("The worker authority changed while learner identity was verified.");
    const current = await boundTab(tab.id,attemptKey(tab.url));
    if (current.windowId !== worker.windowId || current.pendingUrl || !sameNativeQueueUrl(current.url,tab.url)) throw new Error("The native learner tab changed after verification.");
  }
  if (pendingControl(worker)) throw new Error("The worker stopped before the verified native action.");
  return execute(tab.id, generalAttemptAction, [tab.url, action, {...context,learnerEvidence:identity.learnerEvidence}], finalTop);
}

function readGeneralSubmission(expectedUrl, frameIndex) {
  try {
    const loading = message => { const error = new Error(message); error.retryableAssignmentReadiness = true; throw error; };
    if (location.href !== expectedUrl || parent === self || parent.frames[frameIndex] !== self) throw new Error("The submission preview document changed.");
    const visible = element => !!element?.getClientRects().length && getComputedStyle(element).visibility !== "hidden";
    const norm = value => String(value || "").normalize("NFKC").replace(/[\s\u200B]+/g, " ").trim();
    let value;
    if (location.origin === "https://canvadocs.instructure.com") {
      const layers = [...document.querySelectorAll(".textLayer")].filter(visible);
      const totals = [...document.querySelectorAll('#numPages,#page-count,.page-count,[data-testid="page-count"]')]
        .map(element => norm(element.textContent).match(/(?:of\s+)?(\d+)$/i)?.[1]).filter(Boolean).map(Number);
      for (const input of document.querySelectorAll('input#pageNumber,input[aria-label="Page number"]')) {
        if (/^[1-9]\d*$/.test(input.getAttribute("max") || "")) totals.push(Number(input.getAttribute("max")));
      }
      for (const control of document.querySelectorAll('[aria-label]')) {
        const match = /^Page\s+\d+\s+of\s+(\d+)$/i.exec(norm(control.getAttribute("aria-label")));
        if (match) totals.push(Number(match[1]));
      }
      const counts = [...new Set(totals)];
      const inventories = [...document.querySelectorAll("div.Pages")].filter(visible);
      let canvases;
      let inventoryCount;
      if (inventories.length === 1) {
        const containers = [...inventories[0].querySelectorAll("div.Page-container")];
        const pages = [...inventories[0].querySelectorAll("div.Page.PageComponent[data-pagenumber]")];
        if (!containers.length || !pages.length) loading("Waiting for the native submitted document pages to mount.");
        if (pages.length !== containers.length || pages.some((page,index) =>
          page.getAttribute("data-pagenumber") !== String(index) || page.closest(".Page-container") !== containers[index] ||
          containers[index].querySelectorAll(".Page.PageComponent[data-pagenumber]").length !== 1) ||
          inventories[0].querySelector('[aria-busy="true"],.Page-placeholder,.Page--loading,[data-virtualized="true"]'))
          throw new Error("The native submission page inventory is partial or ambiguous.");
        canvases = pages.map(page => {
          const found = [...page.querySelectorAll(".Page-canvas-container > canvas.pageContainer")].filter(visible);
          if (!found.length) loading("Waiting for every submitted document page to finish rendering.");
          if (found.length !== 1) throw new Error("A submitted document page is blank or not completely rendered.");
          return found[0];
        });
        inventoryCount = pages.length;
      } else if (inventories.length > 1) throw new Error("The native submission page inventory is ambiguous.");
      else canvases = [...document.querySelectorAll('canvas.pageContainer,.page[data-page-number] canvas')].filter(visible);
      const count = counts.length === 1 ? counts[0] : counts.length ? null : inventoryCount;
      if (inventoryCount && count !== inventoryCount) throw new Error("The submission page inventory disagrees with its native total.");
      if (!canvases.length || [...document.querySelectorAll(".loadingIcon")].some(visible)) loading("Waiting for the submitted document's page canvases to render.");
      if (!Number.isInteger(count) || count < 1 || count > 12 || canvases.length !== count || new Set(canvases).size !== count)
        throw new Error("All submission pages and the native total could not be verified. Review the artifact manually.");
      let totalBytes = 0;
      const pages = canvases.map(canvas => {
        if (!canvas.width || !canvas.height) loading("Waiting for the submitted page's native canvas dimensions.");
        if (canvas.width > 10000 || canvas.height > 10000) throw new Error("A submitted document page is not fully rendered.");
        const data = canvas.toDataURL("image/jpeg", 0.8);
        const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
        if (!match || match[1].length * 3 / 4 > 800000) throw new Error("A submitted page exceeds the supported assessment size.");
        totalBytes += match[1].length;
        return match[1];
      });
      if (totalBytes > 4000000) throw new Error("The complete submission exceeds the supported image assessment size.");
      value = { source: "canvadocs-pages", text: layers.map(layer => norm(layer.innerText || layer.textContent)).filter(Boolean).join("\n"), pages };
    } else if (location.origin === "https://canvas.strayer.edu") {
      const bodies = [...document.querySelectorAll("#submission_body,.submission-text,[data-testid='submission-text']")].filter(visible);
      if (bodies.length !== 1 || bodies[0].querySelector("img,video,audio,iframe,object,embed,svg,canvas")) throw new Error("This submitted artifact needs manual review; no complete native text submission was verified.");
      value = { source: "canvas-inline", text: norm(bodies[0].innerText || bodies[0].textContent) };
    } else throw new Error("The submitted artifact has an unsupported origin.");
    if ((!value.text && !value.pages?.length) || value.text.length > 120000) throw new Error("The submission is empty, unreadable or too large for this assessment.");
    return { ok: true, value };
  } catch (error) { return { ok: false, error: error.message,
    ...(error.retryableAssignmentReadiness ? { retryableAssignmentReadiness: true } : {}) }; }
}

async function assignmentFingerprint(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}
function assignmentSourceValues(source) {
  return [source.source, source.text, source.pages || null];
}
async function inspectGeneralAttempt(worker, tab, item, deliverQuiz = false) {
  const assignment = facAssignmentIdentity(item.title, item.url);
  if (!assignment) throw new Error("The FAC assignment title and explicit attempt revision conflict.");
  await workerScope(worker);
  const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
  const tops = frames.filter(frame => frame.frameId === 0 && sameNativeQueueUrl(frame.url,tab.url) && frame.frameType === "outermost_frame" && frame.documentLifecycle === "active" && frame.documentId);
  if (!tops.length) throw Object.assign(new Error("Waiting for the native assignment document."), { retryableAssignmentReadiness: true });
  if (tops.length !== 1) throw new Error("The native assignment document is unavailable.");
  const native = await execute(tab.id, generalAttemptAction, [tab.url, "inspect", { title: assignment.title, facTitle: item.title, facRevision: assignment.revision, learnerHash: item.learnerHash }], tops[0]);
  if(!verifyQueueNativeTab(worker,tab,true))throw new Error("The native attempt alias or numeric identity changed before attestation.");
  if (!native.eligible) return native;
  if (deliverQuiz) {
    const quiz = await readReport(tab, queueConfiguration(worker).courseCode, item.week, item.title);
    if (quiz.top.documentId !== tops[0].documentId || quiz.preview.frameIndex !== native.preview.frameIndex || quiz.preview.src !== native.preview.src)
      throw new Error("The quiz report changed during the native rubric check.");
    const eligibility = await execute(tab.id, pageAction, [tab.url, "watchEligibility", "", quiz], quiz.top);
    if (eligibility.eligible !== true) return { ...native, eligible: false };
    const fingerprint = await assignmentFingerprint([native.proof, reportFingerprint(quiz)]);
    return { ...native, quiz, frame: quiz.frame, top: quiz.top, submission: { fingerprint } };
  }
  const origin = new URL(native.preview.src).origin;
  if (![canvasOrigin, reportOrigin].includes(origin)) throw new Error("The submitted artifact has an unsupported preview origin.");
  const direct = frames.filter(frame => frame.parentFrameId === 0 && [canvasOrigin, reportOrigin].includes(new URL(frame.url).origin) && frame.frameType === "sub_frame" && frame.documentLifecycle === "active" && frame.documentId);
  const reports = direct.filter(frame => new URL(frame.url).origin === reportOrigin);
  const children = reports.length ? reports : direct.filter(frame => new URL(frame.url).origin === origin);
  if (!children.length) throw Object.assign(new Error("Waiting for the actual submitted artifact document."), { retryableAssignmentReadiness: true });
  if (children.length !== 1) throw new Error("The actual submitted artifact document is missing or ambiguous.");
  const source = await execute(tab.id, readGeneralSubmission, [children[0].url, native.preview.frameIndex], children[0]);
  const fingerprint = await assignmentFingerprint([native.proof, tops[0].documentId, children[0].documentId, assignmentSourceValues(source)]);
  return { ...native, top: tops[0], frame: children[0], submission: { ...source, fingerprint } };
}

async function readyGeneralAttempt(worker, tab, item, deliverQuiz = false) {
  const until = Date.now() + 25000;
  let documentId;
  let reason;
  do {
    if (pendingControl(worker)) return null;
    await workerScope(worker);
    const current = await boundTab(tab.id, worker.activeKey);
    if (current.pendingUrl || !verifyQueueNativeTab(worker,current) || current.windowId !== worker.windowId)
      throw new Error("The assignment changed while its native controls were loading.");
    tab.url=current.url;
    const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
    const tops = frames.filter(frame => frame.frameId === 0 && sameNativeQueueUrl(frame.url,tab.url) && frame.documentLifecycle === "active" && frame.documentId);
    if (tops.length > 1 || documentId && (tops.length !== 1 || tops[0].documentId !== documentId))
      throw new Error("The assignment document changed while native controls were loading.");
    if (tops.length === 1) documentId = tops[0].documentId;
    try { return await inspectGeneralAttempt(worker, current, item, deliverQuiz); }
    catch (error) {
      if (!error.retryableAssignmentReadiness || error.dispatched) throw error;
      reason = error;
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  } while (Date.now() < until);
  throw reason || new Error("The assignment's complete native controls did not finish loading.");
}

async function confirmGeneralSource(worker, tab, report) {
  await workerScope(worker);
  if (report.quiz) {
    await confirmReport(tab, report.quiz, queueConfiguration(worker).courseCode);
    return;
  }
  const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
  if (!frames.some(frame => frame.frameId === 0 && sameNativeQueueUrl(frame.url,tab.url) && frame.documentId === report.top.documentId && frame.documentLifecycle === "active") ||
      !frames.some(frame => frame.frameId === report.frame.frameId && frame.url === report.frame.url && frame.documentId === report.frame.documentId && frame.documentLifecycle === "active"))
    throw new Error("The assessed assignment or submitted artifact document changed.");
  const source = await execute(tab.id, readGeneralSubmission, [report.frame.url, report.preview.frameIndex], report.frame);
  const fingerprint = await assignmentFingerprint([report.proof, report.top.documentId, report.frame.documentId, assignmentSourceValues(source)]);
  if (fingerprint !== report.submission.fingerprint) throw new Error("The submitted work changed after assessment. The native draft was preserved for review.");
}

async function askAssignmentGrader(expectedOrigin, payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);
  try {
    if (location.origin !== expectedOrigin || top !== self) throw new Error("The signed-in Teaching Assistant document changed.");
    const response = await fetch("/api/recorded-grading-workflows/assess", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { "Content-Type": "application/json", "x-workflow-owner": payload.ownerId }, body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(response.status === 422 ? "The submitted evidence does not support a safe rubric assessment. Review this assignment manually." : "The signed-in rubric assessment could not be authorized or completed.");
    return { ok: true, value: await response.json() };
  } catch (error) { return { ok: false, error: error.name === "AbortError" ? "The rubric assessment timed out. Review this assignment before retrying." : error.message }; }
  finally { clearTimeout(timeout); }
}

async function assessGeneralAttempt(worker, tab, report, item) {
  if (!Number.isInteger(worker.appTabId)) throw new Error("Start this queue from its signed-in Teaching Assistant tab before requesting a rubric assessment.");
  const appTab = await chrome.tabs.get(worker.appTabId);
  if (!appTab.url || new URL(appTab.url).origin !== appOrigin || appTab.pendingUrl) throw new Error("The bound Teaching Assistant tab is unavailable or changed.");
  const frames = await chrome.webNavigation.getAllFrames({ tabId: appTab.id });
  const tops = frames.filter(frame => frame.frameId === 0 && frame.url === appTab.url && frame.frameType === "outermost_frame" && frame.documentLifecycle === "active" && frame.documentId);
  if (tops.length !== 1) throw new Error("The bound signed-in Teaching Assistant document is not ready.");
  const url = new URL(tab.url);
  const payload = { ownerId: worker.ownerId, workflowId: worker.workflowId, workflowVersion: worker.workflowVersion,
    instanceId: worker.instanceId, windowId: worker.windowId, bindingToken: worker.bindingToken,
    dedicatedWindowSession: worker.dedicatedWindowSession, institutionId: worker.institutionId,
    ...(worker.institutionRevision !== undefined ? { institutionRevision: worker.institutionRevision } : {}),
    queueConfig: worker.recipe.queue,
    attempt: { key: attemptKey(tab.url), courseId: url.pathname.match(/^\/courses\/(\d+)/)[1], assignmentId: url.searchParams.get("assignment_id"), revision: report.revision, title: report.title,
      ...(item?.section ? {section:item.section} : {}) },
    submission: report.submission, rubric: report.rubric };
  const value = await execute(appTab.id, askAssignmentGrader, [appOrigin, payload], tops[0]);
  const assessment = value?.assessment;
  if (!assessment || assessment.submissionFingerprint !== report.submission.fingerprint || !Array.isArray(assessment.ratings) || assessment.ratings.length !== report.rubric.length)
    throw new Error("The grader returned an incomplete or stale rubric assessment.");
  const seen = new Set();
  for (const choice of assessment.ratings) {
    const criterion = report.rubric.find(criterion => criterion.id === choice.criterionId);
    const pageEvidence = typeof choice.evidence === "string" ? /^Page ([1-9]\d?):\s+(.{12,})$/s.exec(choice.evidence) : null;
    const supportedEvidence = report.submission.source === "canvadocs-pages" && pageEvidence && Number(pageEvidence[1]) <= report.submission.pages.length ||
      typeof choice.evidence === "string" && !!choice.evidence.trim() && report.submission.text.includes(choice.evidence);
    if (!criterion || seen.has(criterion.id) || !criterion.ratings.some(rating => rating.id === choice.ratingId) ||
        typeof choice.evidence !== "string" || choice.evidence.length > 4000 || !supportedEvidence)
      throw new Error("The grader returned a choice without verified native rubric or submission evidence.");
    seen.add(criterion.id);
  }
  return assessment.ratings.map(choice => ({ criterionId: choice.criterionId, ratingId: choice.ratingId }));
}

async function gradeGeneralAttempt(worker, tab, item, report) {
  const assignment = facAssignmentIdentity(item.title, item.url);
  if (!assignment) throw new Error("The FAC assignment title and explicit attempt revision conflict.");
  const key = attemptKey(tab.url);
  if (runningAttempts.has(key) || running.has(tab.id)) throw new Error("This assignment is already being processed.");
  runningAttempts.add(key);
  running.add(tab.id);
  try {
    const ratings = report.quiz ? quizReportRatings(report.quiz.correct, report.rubric) : await assessGeneralAttempt(worker, tab, report, item);
    const queue = await currentQueueRows(worker);
    if (!queue || pendingControl(worker)) throw new Error("The queue was paused before the assessed rubric was applied.");
    const current = queue.rows.filter(row => canonicalQueueAttempt(row.url) === item.url);
    if (!current.length || current.some(row => row.title !== item.title || row.learnerHash !== item.learnerHash || item.section && row.courseCode !== item.section) ||
        JSON.stringify(queue.courseSections) !== JSON.stringify(worker.queueCourseSections))
      throw new Error("The current FAC assignment, learner or approved sections changed while assessment was pending.");
    const fresh = await inspectGeneralAttempt(worker, await boundTab(tab.id, key), item, Boolean(report.quiz));
    if (!fresh.eligible || fresh.submission?.fingerprint !== report.submission.fingerprint) throw new Error("The submitted work or rubric changed while it was assessed. Existing work was preserved.");
    const applied = [];
    for (const choice of ratings) {
      await workerScope(worker);
      await confirmGeneralSource(worker, tab, report);
      if (!await workerAuthorization(worker)) throw new Error("The account or assignment changed before the assessed rating could be applied.");
      if (pendingControl(worker)) throw new Error("Assessment stopped before the next native rubric action. Review its preserved tab.");
      await executeGeneralAction(worker, tab, "rating", { title: assignment.title, facTitle: item.title, facRevision: assignment.revision, learnerHash: item.learnerHash, proof: report.proof, rubric: report.rubric, applied, choice }, report.top);
      applied.push(choice);
      // Native React controls can reflect a click asynchronously. Verify their
      // actual selected state and numeric points; never fill a score input.
      const until = Date.now() + 2000;
      let verificationError;
      do {
        try {
          await executeGeneralAction(worker, tab, "verify", { title: assignment.title, facTitle: item.title, facRevision: assignment.revision, learnerHash: item.learnerHash, proof: report.proof, rubric: report.rubric, applied }, report.top);
          verificationError = null;
          break;
        } catch (error) {
          if (!error.retryableAssignmentReadiness) throw error;
          verificationError = error;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      } while (Date.now() < until && !pendingControl(worker));
      if (verificationError) throw verificationError;
    }
    await workerScope(worker);
    await confirmGeneralSource(worker, tab, report);
    if (!await workerAuthorization(worker) || pendingControl(worker)) throw new Error("Assessment stopped before feedback generation. Review the preserved native rubric.");
    const generationKey = `generation:${tab.id}:${key}`;
    if ((await chrome.storage.session.get(generationKey))[generationKey]) throw new Error("Feedback generation already has a recorded dispatch. Review this assignment manually.");
    await chrome.storage.session.set({ [generationKey]: { url: tab.url, createdAt: Date.now() } });
    if (pendingControl(worker)) throw new Error("Assessment stopped before feedback dispatch. Its draft tab was preserved.");
    const status = await executeGeneralAction(worker, tab, "generate", { title: assignment.title, facTitle: item.title, facRevision: assignment.revision, learnerHash: item.learnerHash, proof: report.proof, rubric: report.rubric, applied }, report.top);
    await chrome.storage.session.set({ [generationKey]: { url: tab.url, createdAt: Date.now(), verified: true } });
    if (worker.canvasDelivery) {
      const deliveryCompletion = await deliverCanvasAttempt(worker,tab,item,report,applied);
      return {status:"Canvas assessment and feedback have positive persisted receipts.",deliveryCompletion};
    }
    return { status };
  } finally { runningAttempts.delete(key); running.delete(tab.id); }
}

function quizReportRatings(correct, rubric) {
  if (!Number.isSafeInteger(correct) || correct < 0 || rubric.length !== 1 ||
      !/\bnumber of correct quiz answers\b/i.test(rubric[0].description)) throw new Error("This quiz requires a native rubric for the number of correct quiz answers.");
  const matching = rubric[0].ratings.filter(rating =>
    String(correct) === /(?:^|\s)(\d+) correct\./i.exec(rating.description)?.[1]);
  if (matching.length !== 1) throw new Error("The verified report count has no unique native rubric rating.");
  return [{ criterionId: rubric[0].id, ratingId: matching[0].id }];
}
