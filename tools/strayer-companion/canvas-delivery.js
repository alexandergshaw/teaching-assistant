// Experimental delivery preparation. No operational worker can dispatch until
// authenticated durable consent/reservations and independent verification pass.
function parseCanvasDelivery(value) {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).sort().join(",") !== "closeCompletedTabs,kind,protocol" ||
      value.kind !== "canvas-assessment-and-comment" || value.protocol !== 1 ||
      value.closeCompletedTabs !== "automation-created-only") throw new Error("Unsupported Canvas delivery policy.");
  return { kind: value.kind, protocol: 1, closeCompletedTabs: value.closeCompletedTabs };
}

// Same-origin app bridge only. The caller must freshly authorize the worker and
// bind this function to its original active Teaching Assistant top document.
// A lost reserve reply is never retried: the server reservation may exist.
async function canvasDeliveryLedgerBridge(expectedOrigin, payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const phases = ["reserve-assessment","confirm-assessment","reserve-comment","confirm-comment"];
    if (expectedOrigin !== "https://teaching-assistant-pi.vercel.app" || location.origin !== expectedOrigin || top !== self ||
        !phases.includes(payload?.phase) || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.reservationId || "") ||
        typeof payload.ownerId !== "string" || !payload.ownerId ||
        payload.phase.startsWith("confirm-") && !/^[0-9a-f]{64}$/.test(payload.receiptFingerprint || "")) throw new Error();
    const response = await fetch("/api/recorded-grading-workflows/canvas-delivery", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal,
      headers: { "Content-Type": "application/json", "x-workflow-owner": payload.ownerId }, body: JSON.stringify(payload),
    });
    if (!response.ok || location.origin !== expectedOrigin || top !== self) throw new Error();
    const result = await response.json();
    if (!result || result.phase !== payload.phase) throw new Error();
    return { ok: true, value: { phase: result.phase } };
  } catch { return { ok: false, error: "The durable delivery reservation or receipt is uncertain. No final control may be dispatched or retried." }; }
  finally { clearTimeout(timeout); }
}

// This function is injected only into the exact bound Canvas top document. Its
// requests are GET-only, same-origin and constructed from canonical identifiers.
async function readCanvasDeliveryEvidence(expectedUrl) {
  try {
    const fail = () => { throw new Error("Canvas persisted delivery evidence could not be verified."); };
    const url = new URL(expectedUrl);
    const course = url.pathname.match(/^\/courses\/([1-9][0-9]*)\/gradebook\/speed_grader\/?$/)?.[1];
    const assignment = url.searchParams.get("assignment_id"), learner = url.searchParams.get("student_id"), attempt = url.searchParams.get("facAttempt");
    const normalized = raw=>{try{const value=new URL(raw);value.searchParams.sort();return value.href;}catch{return null;}};
    const aliases=url.searchParams.getAll("anonymous_id");
    if (normalized(location.href) !== normalized(expectedUrl) || url.origin !== "https://canvas.strayer.edu" || url.hash || url.username || url.password || !course ||
        ![assignment,learner,attempt].every(value => /^[1-9][0-9]*$/.test(value || "")) ||
        [...url.searchParams.keys()].some(key => !["assignment_id","student_id","facAttempt","anonymous_id"].includes(key)) ||
        ["assignment_id","student_id","facAttempt"].some(key => url.searchParams.getAll(key).length !== 1)||aliases.length>1||aliases.length&&!/^[A-Za-z0-9_-]{1,128}$/.test(aliases[0])) fail();
    const anonymousId=aliases[0]||null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      let observedServerTime = null;
      const read = async path => {
        if (normalized(location.href) !== normalized(expectedUrl)) fail();
        const response = await fetch(path, { method: "GET", credentials: "same-origin", redirect: "error", cache: "no-store", signal: controller.signal,
          headers: { Accept: "application/json" } });
        if (!response.ok || response.redirected || response.url && new URL(response.url, location.origin).origin !== location.origin) fail();
        if (path.includes("/submissions/")) {
          const date = response.headers?.get("date");
          if (date && Number.isFinite(Date.parse(date))) observedServerTime = Date.parse(date);
        }
        const value = await response.json();
        if (normalized(location.href) !== normalized(expectedUrl) || !value || typeof value !== "object" || Array.isArray(value)) fail();
        return value;
      };
      const base = `/api/v1/courses/${course}/assignments/${assignment}`;
      const [submission, assignmentRecord, profile] = await Promise.all([
        read(`${base}/submissions/${learner}?include[]=rubric_assessment&include[]=submission_comments&include[]=submission_history`),
        read(base), read("/api/v1/users/self/profile"),
      ]);
      const id = value => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? String(value) : typeof value === "string" && /^[1-9][0-9]*$/.test(value) ? value : null;
      if (id(submission.assignment_id) !== assignment || id(submission.user_id) !== learner || id(submission.attempt) !== attempt ||
          id(assignmentRecord.id) !== assignment || !id(submission.id) || !id(profile.id) ||
          Object.hasOwn(submission,"anonymous_id") && submission.anonymous_id!==anonymousId) fail();
      // A group assignment can notify or grade other learners even when the
      // selected submission belongs to one learner. No group delivery support
      // is authorized here, including individually graded group assignments.
      if (!Object.hasOwn(assignmentRecord,"group_category_id") || assignmentRecord.group_category_id !== null ||
          !Object.hasOwn(assignmentRecord,"grade_group_students_individually") || typeof assignmentRecord.grade_group_students_individually !== "boolean") fail();
      // Never return learner/author names or page chrome to account/status.
      return { ok: true, value: { courseId: course, assignmentId: assignment, learnerId: learner, revision: attempt, submissionId: id(submission.id),
        authorId: id(profile.id), anonymousId, recipientScope:"individual", observedServerTime, score: submission.score, rubric: assignmentRecord.rubric, rubricAssessment: submission.rubric_assessment,
        comments: Array.isArray(submission.submission_comments) ? submission.submission_comments.map(comment => ({ id: id(comment.id), authorId: id(comment.author_id),
          attempt: id(comment.attempt), comment: comment.comment, createdAt: comment.created_at })) : null } };
    } finally { clearTimeout(timer); }
  } catch { return { ok: false, error: "Canvas persisted delivery evidence could not be verified. Preserve this attempt for review; do not repeat a final action." }; }
}

// Read-only exact native-control discovery. It grants no dispatch authority.
function canvasDeliveryControls(expectedUrl) {
  try {
    const normalized=raw=>{const value=new URL(raw);value.searchParams.sort();return value.href;};
    if (normalized(location.href) !== normalized(expectedUrl) || location.origin !== "https://canvas.strayer.edu") throw new Error();
    const visible = element => !!element.getClientRects().length && getComputedStyle(element).visibility !== "hidden";
    const norm = value => String(value || "").replace(/\s+/g," ").trim();
    const groupRecipients=[...document.querySelectorAll("input,select,[role='checkbox'],[role='radio']")].some(control=>
      /group[_-]?comment|comment.*group/i.test(control.getAttribute("name")||"") || visible(control) &&
      /\b(?:group comment|group members|entire group|whole group|send to.*group|post to.*group)\b/i.test(norm([
        control.getAttribute("aria-label"),control.getAttribute("title"),control.closest("label")?.textContent,
        ...[...(control.labels||[])].map(label=>label.textContent)].join(" "))));
    if (groupRecipients) throw new Error();
    const read = label => {
      const buttons = [...document.querySelectorAll("button")].filter(button => visible(button) && norm(button.textContent) === label);
      if (buttons.length !== 1) throw new Error();
      const button = buttons[0];
      if (button.getAttribute("type")?.toLowerCase() !== "button" || button.form || button.closest("form,a[href]") ||
          button.hasAttribute("form") || button.hasAttribute("formaction")) throw new Error();
      return { present: true, enabled: !button.disabled && button.getAttribute("aria-disabled") !== "true" };
    };
    return { ok: true, value: { assessment: read("Submit Assessment"), comment: read("Submit Comment"), generate: read("Generate Feedback"), dispatchEnabled: false } };
  } catch { return { ok: false, error: "Exact unassociated Canvas delivery controls could not be verified. Nothing was submitted." }; }
}

// Establish a bijection from the frozen live rubric to documented API IDs.
// Index positions alone cannot authorize persistent assessment writes.
function mapCanvasDeliveryRubric(nativeRubric, applied, evidence) {
  try {
  const norm = value => typeof value === "string" ? value.normalize("NFKC").replace(/\s+/g," ").trim() : "";
  const description = value => norm([value.description,value.long_description].filter(Boolean).join(" "));
  const ratingText = value => norm(value).replace(/\s+\d+(?:\.\d+)?\s*(?:to\s*>?\s*\d+(?:\.\d+)?\s*)?pts$/i, "").trim();
  const rubric = evidence?.rubric;
  if (!Array.isArray(nativeRubric) || !nativeRubric.length || !Array.isArray(rubric) || rubric.length !== nativeRubric.length ||
      !Array.isArray(applied) || applied.length !== nativeRubric.length || new Set(applied.map(choice => choice.criterionId)).size !== applied.length) return null;
  const used = new Set(), result = [];
  for (const native of nativeRubric) {
    const matches = rubric.filter(row => !used.has(row.id) && typeof row.id === "string" && row.id && !row.criterion_use_range &&
      description(row) === norm(native.description));
    if (matches.length !== 1) return null;
    const row = matches[0]; used.add(row.id);
    if (!Array.isArray(row.ratings) || !Array.isArray(native.ratings) || row.ratings.length !== native.ratings.length ||
        new Set(row.ratings.map(rating => rating.id)).size !== row.ratings.length) return null;
    const matched = new Map(), ratingIds = new Set();
    for (const rating of native.ratings) {
      const candidates = row.ratings.filter(candidate => typeof candidate.id === "string" && candidate.id && candidate.points === rating.points &&
        description(candidate) === ratingText(rating.description));
      if (candidates.length !== 1 || ratingIds.has(candidates[0].id)) return null;
      ratingIds.add(candidates[0].id); matched.set(rating.id,candidates[0]);
    }
    const selected = applied.find(choice => choice.criterionId === native.id);
    const rating = matched.get(selected?.ratingId);
    if (!rating) return null;
    result.push({ criterionId: row.id, ratingId: rating.id, points: rating.points });
  }
  return result;
  } catch { return null; }
}

// Positive receipt comparison uses API criterion IDs, never synthetic UI index
// IDs or optimistic grade/editor reflections. Missing evidence is not success.
function verifyCanvasDeliveryReceipt(baseline, current, plan, action) {
  try {
  const same = (a,b) => typeof a === "string" && a && a === b;
  if (!baseline || !current || !plan || !["assessment","comment"].includes(action) ||
      ["courseId","assignmentId","learnerId","revision","submissionId","authorId"].some(key => !same(baseline[key],current[key])) ||
      (baseline.anonymousId??null)!==(current.anonymousId??null) ||
      !/^[1-9][0-9]*$/.test(current.revision)) return null;
  if (action === "assessment") {
    const choices = plan.ratings;
    const rubric = current.rubricAssessment;
    const nativeRubric = value => {
      if (!Array.isArray(value) || !value.length || value.length > 100 || new Set(value.map(row => row.id)).size !== value.length) return null;
      const rows = value.map(row => {
        if (typeof row.id !== "string" || !row.id || typeof row.description !== "string" || !Number.isFinite(row.points) ||
            !Array.isArray(row.ratings) || !row.ratings.length || new Set(row.ratings.map(rating => rating.id)).size !== row.ratings.length) return null;
        const ratings = row.ratings.map(rating => typeof rating.id === "string" && rating.id && typeof rating.description === "string" && Number.isFinite(rating.points) ?
          [rating.id,rating.description,rating.long_description ?? null,rating.points] : null);
        return ratings.some(rating => !rating) ? null : [row.id,row.description,row.long_description ?? null,row.points,row.criterion_use_range ?? false,ratings];
      });
      return rows.some(row => !row) ? null : JSON.stringify(rows);
    };
    const frozen = nativeRubric(baseline.rubric);
    if (!frozen || frozen !== nativeRubric(current.rubric)) return null;
    if (!Array.isArray(choices) || !choices.length || !rubric || typeof rubric !== "object" || Array.isArray(rubric) ||
        choices.length !== current.rubric.length ||
        new Set(choices.map(choice => choice.criterionId)).size !== choices.length || Object.keys(rubric).length !== choices.length ||
        choices.some(choice => !choice.criterionId || !choice.ratingId || !Number.isFinite(choice.points) || choice.points < 0 ||
          !current.rubric.find(row => row.id === choice.criterionId)?.ratings.some(rating => rating.id === choice.ratingId && rating.points === choice.points) ||
          rubric[choice.criterionId]?.rating_id !== choice.ratingId || rubric[choice.criterionId]?.points !== choice.points) ||
        baseline.rubricAssessment && Object.keys(baseline.rubricAssessment).length) return null;
    return { kind: "canvas-assessment", submissionId: current.submissionId, revision: current.revision,
      ratings: choices.map(choice => [choice.criterionId,choice.ratingId,choice.points]) };
  }
  if (!Array.isArray(baseline.comments) || !Array.isArray(current.comments) || typeof plan.comment !== "string" || !plan.comment.trim() ||
      !Number.isSafeInteger(plan.reservedAt) || plan.reservedAt <= 0) return null;
  if (!verifyCanvasDeliveryReceipt(baseline,current,plan,"assessment")) return null;
  const ids = new Set(baseline.comments.map(comment => comment.id));
  if (ids.size !== baseline.comments.length || baseline.comments.some(comment => !comment.id ||
      !current.comments.some(fresh => fresh.id === comment.id && canvasDeliveryEvidenceValues(fresh) === canvasDeliveryEvidenceValues(comment))) ||
      current.comments.filter(comment => !ids.has(comment.id)).length !== 1) return null;
  const normalizedComment = value => typeof value === "string" ? value.normalize("NFKC").replace(/\s+/g," ").trim() : null;
  // SubmissionComment does not guarantee its own attempt field. The API's
  // current submission attempt must remain exactly the original native/FAC
  // attempt on BOTH reads. A conflicting explicit comment attempt is refused.
  const matches = current.comments.filter(comment => comment.id && !ids.has(comment.id) && comment.authorId === current.authorId &&
    (!comment.attempt || comment.attempt === current.revision) && normalizedComment(comment.comment) === normalizedComment(plan.comment) && typeof comment.createdAt === "string" &&
    Number.isFinite(Date.parse(comment.createdAt)) && Date.parse(comment.createdAt) >= plan.reservedAt - 30000 && Date.parse(comment.createdAt) <= plan.reservedAt + 300000);
  if (matches.length !== 1) return null;
  return { kind: "canvas-comment", submissionId: current.submissionId, revision: current.revision, commentId: matches[0].id };
  } catch { return null; }
}

async function canvasDeliveryLedger(worker, item, reservationId, phase, receiptFingerprint) {
  if (!parseCanvasDelivery(worker.canvasDelivery) || !Number.isInteger(worker.appTabId) || !await workerAuthorization(worker) || pendingControl(worker))
    throw new Error("The explicit Canvas delivery consent or original worker account is unavailable.");
  await workerScope(worker);
  const appTab = await chrome.tabs.get(worker.appTabId);
  if (!appTab.url || new URL(appTab.url).origin !== appOrigin || appTab.pendingUrl) throw new Error("The bound Teaching Assistant tab changed.");
  const frames = await chrome.webNavigation.getAllFrames({tabId: appTab.id});
  const tops = frames.filter(frame => frame.frameId === 0 && frame.url === appTab.url && frame.frameType === "outermost_frame" && frame.documentLifecycle === "active" && frame.documentId);
  if (tops.length !== 1) throw new Error("The bound Teaching Assistant document is unavailable.");
  const payload = { ownerId: worker.ownerId, instanceId: worker.instanceId, workflowId: worker.workflowId, workflowVersion: worker.workflowVersion,
    institutionId: worker.institutionId, institutionRevision: worker.institutionRevision ?? 0, windowId: worker.windowId, bindingToken: worker.bindingToken,
    dedicatedWindowSession: worker.dedicatedWindowSession, attemptKey: attemptKey(item.url), section: item.section, reservationId, phase,
    ...(receiptFingerprint ? {receiptFingerprint} : {}) };
  return execute(appTab.id, canvasDeliveryLedgerBridge, [appOrigin,payload], tops[0]);
}

async function freezeCanvasDeliveryPlan(worker, tab, item, report, applied) {
  if (!parseCanvasDelivery(worker.canvasDelivery)) throw new Error("Canvas delivery was not explicitly enabled.");
  const assignment = facAssignmentIdentity(item.title,item.url);
  if (!assignment?.revision || report.revision !== assignment.revision) throw new Error("Delivery requires an exact explicit current attempt revision.");
  await workerScope(worker);
  await confirmGeneralSource(worker,tab,report);
  if (!await workerAuthorization(worker) || pendingControl(worker)) throw new Error("The original delivery scope changed.");
  const captured = await executeGeneralAction(worker,tab,"captureDraft",{
    title:assignment.title,facTitle:item.title,facRevision:assignment.revision,learnerHash:item.learnerHash,
    proof:report.proof,rubric:report.rubric,applied,
  },report.top);
  const baseline = await execute(tab.id,readCanvasDeliveryEvidence,[tab.url],report.top);
  const ratings = mapCanvasDeliveryRubric(report.rubric,applied,baseline);
  const controls = await execute(tab.id,canvasDeliveryControls,[tab.url],report.top);
  if (!ratings || (baseline.anonymousId??null)!==(nativeQueueAttempt(tab.url)?.anonymousId??null) || baseline.recipientScope !== "individual" || !controls.assessment.enabled || !controls.comment.enabled || baseline.revision !== assignment.revision ||
      !Number.isSafeInteger(baseline.observedServerTime) || Math.abs(Date.now()-baseline.observedServerTime) > 30000 ||
      baseline.rubricAssessment && Object.keys(baseline.rubricAssessment).length || !Array.isArray(baseline.comments))
    throw new Error("Canvas delivery preflight cannot prove unchanged current rubric, controls and persisted baseline.");
  // This private object never enters workerSnapshot or account persistence.
  const plan = { reservationId: crypto.randomUUID(), url:tab.url, tabId:tab.id, documentId:report.top.documentId,
    revision:assignment.revision, learnerHash:item.learnerHash, section:item.section, ratings, comment:captured.commentText,
    commentHtml:captured.commentHtml, nativeProof:captured.proof, sourceFingerprint:report.submission.fingerprint, baseline };
  const bytes = new TextEncoder().encode(JSON.stringify([plan.url,plan.documentId,plan.revision,plan.learnerHash,plan.section,
    ratings.map(choice=>[choice.criterionId,choice.ratingId,choice.points]),plan.comment,plan.commentHtml,plan.nativeProof,plan.sourceFingerprint]));
  plan.fingerprint = [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(value=>value.toString(16).padStart(2,"0")).join("");
  return plan;
}

async function canvasDeliveryScope(worker, tab, item, report, assessmentConfirmed = false) {
  await workerScope(worker);
  if (!await workerAuthorization(worker) || pendingControl(worker)) throw new Error("Canvas delivery authorization changed. The attempt was preserved.");
  const queue = await currentQueueRows(worker);
  const rows = queue?.rows.filter(row => canonicalQueueAttempt(row.url) === item.url);
  // A verified saved assessment can remove its row from Needs Grading. Only
  // the already confirmed same-attempt comment phase may tolerate that absence;
  // present conflicting rows and any changed native section inventory refuse.
  const confirmedAbsence = assessmentConfirmed && item.delivery?.assessmentReceiptFingerprint &&
    ["assessment-confirmed","comment-reserve-requested","comment-reserved"].includes(item.delivery.phase);
  if (!rows || !rows.length && !confirmedAbsence || rows.some(row => row.title !== item.title || row.learnerHash !== item.learnerHash || row.courseCode !== item.section) ||
      JSON.stringify(queue.courseSections) !== JSON.stringify(worker.queueCourseSections)) throw new Error("The exact FAC delivery scope changed.");
  await confirmGeneralSource(worker,tab,report);
  if (pendingControl(worker)) throw new Error("Canvas delivery was paused during evidence verification.");
}

async function canvasDeliveryFinalBoundary(worker,tab,item,documentId) {
  const refused=()=>{throw new Error("Canvas delivery paused or its original owner, window or document changed. The attempt was preserved.");};
  if (pendingControl(worker)) refused();
  await workerScope(worker);
  if (pendingControl(worker) || !await workerAuthorization(worker) || pendingControl(worker)) refused();
  const current=await boundTab(tab.id,attemptKey(item.url));
  if (pendingControl(worker) || current.pendingUrl || !sameNativeQueueUrl(current.url,tab.url) || nativeQueueAttempt(current.url)?.canonical!==item.url || current.windowId!==worker.windowId) refused();
  const frames=await chrome.webNavigation.getAllFrames({tabId:tab.id});
  const tops=frames.filter(frame=>frame.frameId===0 && frame.frameType==="outermost_frame" && frame.documentId===documentId && sameNativeQueueUrl(frame.url,tab.url) && frame.documentLifecycle==="active");
  if (pendingControl(worker) || tops.length!==1) refused();
  return tops[0];
}

async function canvasDeliveryDigest(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(value=>value.toString(16).padStart(2,"0")).join("");
}

function canvasDeliveryEvidenceValues(value) {
  // Chrome's cross-world transport can reorder object keys. Array order and
  // typed values remain authoritative, while insertion order does not.
  const canonical = item => Array.isArray(item) ? item.map(canonical) : item && typeof item === "object" ?
    Object.keys(item).sort().map(key=>[key,canonical(item[key])]) : item;
  const proof = { ...value };
  delete proof.observedServerTime;
  return JSON.stringify(canonical(proof));
}

async function deliverCanvasAttempt(worker, tab, item, report, applied) {
  const plan = await freezeCanvasDeliveryPlan(worker,tab,item,report,applied);
  const assignment = facAssignmentIdentity(item.title,item.url);
  const context = {title:assignment.title,facTitle:item.title,facRevision:assignment.revision,learnerHash:item.learnerHash,
    proof:report.proof,rubric:report.rubric,applied,commentText:plan.comment,commentHtml:plan.commentHtml};
  // A dispatch reservation is persisted before every click. None of the final
  // actions or ledger reserves is retried after an uncertain response.
  item.delivery = {reservationId:plan.reservationId,planFingerprint:plan.fingerprint,phase:"prepared"};
  await saveWorkers();
  let persistedAssessment;
  for (const action of ["assessment","comment"]) {
    await canvasDeliveryScope(worker,tab,item,report,action === "comment");
    const before = await execute(tab.id,readCanvasDeliveryEvidence,[tab.url],report.top);
    if (action === "assessment") {
      if (canvasDeliveryEvidenceValues(before) !== canvasDeliveryEvidenceValues(plan.baseline)) throw new Error("Existing Canvas assessment or feedback appeared before delivery.");
    } else if (!verifyCanvasDeliveryReceipt(plan.baseline,before,plan,"assessment") ||
        canvasDeliveryEvidenceValues(before) !== canvasDeliveryEvidenceValues(persistedAssessment)) throw new Error("The persisted assessment or comment baseline changed.");
    const reserve = `reserve-${action}`;
    plan.reservedAt = Date.now();
    item.delivery.phase = `${action}-reserve-requested`;
    await saveWorkers();
    await canvasDeliveryLedger(worker,item,plan.reservationId,reserve);
    item.delivery.phase = `${action}-reserved`;
    await saveWorkers();
    // Repeat all read-only checks AFTER the asynchronous durable reservation.
    await canvasDeliveryScope(worker,tab,item,report,action === "comment");
    const fresh = await execute(tab.id,readCanvasDeliveryEvidence,[tab.url],report.top);
    if (!Number.isSafeInteger(fresh.observedServerTime) || Math.abs(Date.now()-fresh.observedServerTime)>30000 ||
        canvasDeliveryEvidenceValues(fresh) !== canvasDeliveryEvidenceValues(before)) throw new Error("Canvas persisted evidence changed while delivery was reserved.");
    // The API read above can outlast a pause, account change or tab move. Its
    // completion grants no authority to click without this fresh boundary.
    const finalTop=await canvasDeliveryFinalBoundary(worker,tab,item,report.top.documentId);
    if (pendingControl(worker)) throw new Error("Canvas delivery was paused before its final native action.");
    await executeGeneralAction(worker,tab,action === "assessment" ? "submitCanvasAssessment" : "submitCanvasComment",
      {...context,reservedPhase:reserve,...(persistedAssessment && Number.isFinite(persistedAssessment.score) ? {persistedScore:persistedAssessment.score} : {})},finalTop);
    item.delivery.phase = `${action}-dispatched`;
    await saveWorkers();
    const until = Date.now()+8000;
    let receipt, current;
    do {
      await workerScope(worker);
      if (!await workerAuthorization(worker) || pendingControl(worker)) throw new Error("Authorization changed after native delivery. Inspect the preserved attempt; never repeat it.");
      current = await execute(tab.id,readCanvasDeliveryEvidence,[tab.url],report.top);
      receipt = verifyCanvasDeliveryReceipt(plan.baseline,current,plan,action);
      if (receipt) break;
      await new Promise(resolve=>setTimeout(resolve,400));
    } while(Date.now()<until);
    if (!receipt) throw new Error("The final native action has no positive persisted Canvas receipt. Inspect the preserved attempt; never repeat it.");
    const fingerprint = await canvasDeliveryDigest([plan.fingerprint,receipt]);
    item.delivery.phase = `${action}-receipt-verified`;
    item.delivery[`${action}ReceiptFingerprint`] = fingerprint;
    await saveWorkers();
    await canvasDeliveryLedger(worker,item,plan.reservationId,`confirm-${action}`,fingerprint);
    item.delivery.phase = `${action}-confirmed`;
    await saveWorkers();
    if (action === "assessment") persistedAssessment = current;
  }
  item.delivery.phase = "both-confirmed";
  await saveWorkers();
  return {planFingerprint:plan.fingerprint,documentId:plan.documentId,nativeContext:context,persistedScore:persistedAssessment.score,
    receiptBaseline:plan.baseline,receiptPlan:{ratings:plan.ratings,comment:plan.comment,reservedAt:plan.reservedAt}};
}

async function closeCompletedCanvasTab(worker,tab,item,completion) {
  const owner = item.automationTabOwner;
  if (item.delivery?.phase !== "both-confirmed" || !item.delivery.assessmentReceiptFingerprint || !item.delivery.commentReceiptFingerprint ||
      completion.planFingerprint !== item.delivery.planFingerprint || !owner || !owner.nonce || owner.ownerId !== worker.ownerId ||
      owner.instanceId !== worker.instanceId || owner.dedicatedWindowSession !== worker.dedicatedWindowSession || owner.windowId !== worker.windowId ||
      owner.tabId !== tab.id || owner.url !== item.url || tab.id === worker.tabId || worker.resumeToken) return false;
  await workerScope(worker);
  if (!await workerAuthorization(worker) || pendingControl(worker)) return false;
  const observation=await currentQueueRows(worker);
  if (!observation || JSON.stringify(observation.courseSections)!==JSON.stringify(worker.queueCourseSections) ||
      !observation.courseSections.includes(item.section) || observation.rows.some(row=>canonicalQueueAttempt(row.url)===item.url &&
        (row.courseCode!==item.section || row.title!==item.title || row.learnerHash!==item.learnerHash))) return false;
  const current = await boundTab(tab.id,attemptKey(item.url));
  if (current.pendingUrl || current.windowId !== worker.windowId || !sameNativeQueueUrl(current.url,tab.url) || nativeQueueAttempt(current.url)?.canonical!==item.url) return false;
  const frames = await chrome.webNavigation.getAllFrames({tabId:tab.id});
  const tops=frames.filter(frame=>frame.frameId===0 && frame.frameType==="outermost_frame" && frame.documentId===completion.documentId && sameNativeQueueUrl(frame.url,tab.url) && frame.documentLifecycle==="active");
  if (tops.length!==1) return false;
  const evidence = await execute(tab.id,readCanvasDeliveryEvidence,[tab.url],tops[0]);
  if (!verifyCanvasDeliveryReceipt(completion.receiptBaseline,evidence,completion.receiptPlan,"comment")) return false;
  await executeGeneralAction(worker,tab,"verifyCanvasCompletion",{...completion.nativeContext,persistedScore:completion.persistedScore},
    tops[0]);
  // Completion is durable before close; losing the close reply must never
  // redispatch assessment/comment. Adopted/user tabs have no ownership record.
  item.delivery.closeRequested = true;
  await saveWorkers();
  const finalTop=await canvasDeliveryFinalBoundary(worker,tab,item,completion.documentId);
  // Recheck edits after persistence and all final async scope reads. This
  // read-only native action repeats learner/revision/rubric/editor proof.
  await executeGeneralAction(worker,tab,"verifyCanvasCompletion",{...completion.nativeContext,persistedScore:completion.persistedScore},finalTop);
  if (pendingControl(worker)) return false;
  await chrome.tabs.remove(tab.id);
  item.delivery.closeRemovalAcknowledged = true;
  await saveWorkers();
  if (!await queueTabClosed(tab.id)) return false;
  item.delivery.closed = true;
  await saveWorkers();
  return true;
}

// Public entry points consumed by the service worker's classic importScripts modules.
Object.assign(globalThis, { deliverCanvasAttempt, closeCompletedCanvasTab });
