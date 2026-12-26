import { runtime } from "../core/state.js";
import { adaptiveWordEngineActive, fetchGateRows, fetchWordItems, flushPracticeWrites, noteSessionLearningMovement, queuePracticeWrite, recordAnswer, releaseDeferredWordReturns, resetSessionMistakes, resetSessionPacing, scheduleArticleMistake, scheduleGuidedPhaseCompletion, scheduleWordMistake, wordInterleaveBlocked } from "../engine/queue.js";
import { derangeOrBest, hasTypedText, orderStudyBatch, recordProgressiveAnswer } from "../engine/recall.js";
import { articleModal, articleWordText, leftColumn, rightColumn, scoreEl, statusEl, typingClue, typingInput, typingPrompt, typingResult, typingRevealBtn, typingSubmitBtn, wordMatchContainer } from "../ui/elements.js";
import { loadNextTypingWord } from "./typing.js";
import { hintTextOf, renderTypingLearningTools } from "../ui/help.js";
import { articleOf, deckCfg, dispatchPracticeState, hasArticle, refreshGateInfo, refreshStats, targetDisplay, targetWordOnly } from "../ui/controls.js";
import { DB } from "../core/database.js";
import { syncWordRowsWithGlobal } from "../core/lexicon.js";
import { ldQuizSafeEnglish } from "../engine/recognition.js";
import { pruneCompletedGuidedQueue } from "../core/import.js";
import { normTxt } from "../engine/schedule.js";
import { MATCH_CORRECT_FLASH_MS, MATCH_ROUND_ADVANCE_MS, MATCH_WRONG_FLASH_MS, practiceUiText } from "../core/constants.js";
import { loadNextCombinedTask } from "./combined.js";
export { advanceAfterCorrectWord, checkWordMatch, continueAfterTypingFeedback, ensureWordQueue, getCurrentWordPairById, handleArticleChoice, hideArticleModal, loadWords, saveWordAnswer, syncMatchSelection, syncRowIntoLiveItems, updateScore, updateTypingActionButtons };

async function loadWords(reset = true) {
  if (reset) {
    runtime.sessionLoadedIds = new Set();
    runtime.sessionSelectionHistoryIds = new Set();
    resetSessionMistakes();
    resetSessionPacing();
  }
  // Entering an already-completed gate in Adaptive or legacy/full-Type
  // establishes an Adaptive review SESSION. Keep this latch even if a later
  // mistake makes the gate statistically incomplete again; otherwise the
  // very demotion we want would switch subsequent cards back to plain Type.
  if (!runtime.guidedPractice && runtime.currentGame === "words" && runtime.gateEnabled && runtime.practiceScope !== "wrong" && !!runtime.lastPracticeProgress?.is_complete && (runtime.wordMode === "progressive" || runtime.wordMode === "typing")) {
    runtime.gateContinuationMode = true;
  }
  runtime.selectedLeft = null;
  runtime.selectedRight = null;
  runtime.matchedIds = new Set();
  runtime.pendingArticlePairId = null;
  hideArticleModal();
  runtime.wordQueue = [];
  runtime.currentWordRoundPairs = [];
  runtime.rightOrder = [];
  runtime.currentTypingWord = null;

  // A completed-gate review has its own queue policy: rotate the whole
  // gate first. Do not seed the session from the normal due/intake selector,
  // because a tiny due subset can otherwise monopolise the review forever.
  const fresh = runtime.gateContinuationMode && adaptiveWordEngineActive() ? await fetchGateContinuationItems(Math.max(12, runtime.visibleCount * 2), new Set()) : await fetchWordItems(false);
  runtime.wordQueue = orderStudyBatch(fresh);
  // Re-entering an already completed gate must not land on an empty/Done
  // card. The continuation refill keeps practice going, but preserves each
  // word's real Adaptive level rather than forcing every card to L5.
  if (runtime.wordQueue.length === 0 && adaptiveWordEngineActive()) await ensureWordQueue(1);
  if (runtime.wordQueue.length === 0) {
    renderWordEmptyState();
    statusEl.textContent = runtime.guidedPractice ? "Phase complete — return to Chapter Study." : runtime.practiceScope === "wrong" ? runtime.gateEnabled ? "No wrong words in this gate yet." : "No wrong words in this deck yet." : runtime.gateEnabled ? "No items available in this gate." : "No items available in this deck.";
    scheduleGuidedPhaseCompletion();
    return;
  }
  runtime.correctCount = 0;
  runtime.wrongCount = 0;
  updateScore();
  if (runtime.wordMode === "match") {
    await loadNextWordRound();
    renderWordMatch();
  } else {
    typingResult.textContent = "";
    typingInput.value = "";
    await loadNextTypingWord();
  }
}
function renderWordEmptyState() {
  leftColumn.innerHTML = "";
  rightColumn.innerHTML = "";
  typingPrompt.textContent = "—";
  typingResult.textContent = "";
  typingInput.value = "";
  if (typingClue) typingClue.classList.add("hidden");
  runtime.typingHintVisible = false;
  renderTypingLearningTools();
}
async function gateCanContinuePractice() {
  if (runtime.guidedPractice || !adaptiveWordEngineActive() || !runtime.gateEnabled || runtime.practiceScope === "wrong") return false;
  // Once a completed-gate review session has started, a lapse is allowed to
  // make the gate incomplete without ending the review. That lower-level card
  // must still be able to return after interleaving.
  if (runtime.gateContinuationMode) return true;
  const info = await refreshGateInfo();
  if (!!info?.progress?.is_complete) {
    runtime.gateContinuationMode = true;
    return true;
  }
  return false;
}
async function fetchGateContinuationItems(limit = 12, reservedIds = new Set()) {
  const allRows = await DB.getAll("word_pairs", runtime.currentDeck, runtime.currentSetName);
  await syncWordRowsWithGlobal(allRows);
  const gatePool = fetchGateRows(allRows.filter(r => ldQuizSafeEnglish(r.english, false)), runtime.currentGateIndex, runtime.gateSize).filter(r => !runtime.sessionArticleBlockedIds.has(r.id));
  if (!gatePool.length) return [];

  // Keep the cycle marker aligned with the CURRENT gate membership. A row
  // leaving the gate must not keep the cycle artificially "complete".
  const gateIds = new Set(gatePool.map(r => r.id));
  for (const id of [...runtime.gateContinuationSeenIds]) if (!gateIds.has(id)) runtime.gateContinuationSeenIds.delete(id);
  if (runtime.gateContinuationSeenIds.size >= gateIds.size) runtime.gateContinuationSeenIds.clear();
  const eligible = gatePool.filter(r => !reservedIds.has(r.id) && !wordInterleaveBlocked(r));
  if (!eligible.length) return [];

  // Primary filler policy: choose unseen rows across the whole gate. Do NOT
  // reset the cycle merely because the remaining unseen rows are temporarily
  // reserved/cooldown-blocked; that would re-open already-seen rows and cause
  // the small loops observed at the end of a gate.
  let candidates = eligible.filter(r => !runtime.gateContinuationSeenIds.has(r.id));
  if (!candidates.length) {
    const unseenStillExists = gatePool.some(r => !runtime.gateContinuationSeenIds.has(r.id));
    if (unseenStillExists) return [];
    runtime.gateContinuationSeenIds.clear();
    candidates = eligible.slice();
  }
  const ordered = orderStudyBatch(candidates);
  const chosen = ordered.slice(0, Math.max(1, Math.min(limit | 0 || 1, candidates.length)));
  for (const row of chosen) {
    runtime.gateContinuationSeenIds.add(row.id);
    runtime.sessionLoadedIds.add(row.id);
  }
  return chosen;
}
async function ensureWordQueue(min) {
  runtime.wordQueue = await pruneCompletedGuidedQueue("word_pairs", runtime.wordQueue);
  releaseDeferredWordReturns(runtime.wordQueue);
  if (runtime.wordQueue.length >= min) return;

  // In completed-gate review the WHOLE-GATE rotation is the primary filler
  // source. Deferred targeted returns are released above and may interrupt
  // after their two-answer cooldown, but the normal due/intake selector must
  // not shrink the session back to the same handful of active cards.
  if (await gateCanContinuePractice()) {
    runtime.gateContinuationMode = true;
    const reserved = new Set(runtime.wordQueue.filter(Boolean).map(item => item.id));
    const refill = await fetchGateContinuationItems(Math.max(12, min - runtime.wordQueue.length), reserved);
    if (refill.length) {
      const queued = new Set(runtime.wordQueue.filter(Boolean).map(item => item.id));
      runtime.wordQueue.push(...refill.filter(item => item && !queued.has(item.id)));
    }
    releaseDeferredWordReturns(runtime.wordQueue);
    if (runtime.wordQueue.length >= min) return;
  }

  // Normal due/intake selection is only the fallback outside completed-gate
  // review (or in the rare case where the gate has no temporarily eligible
  // filler at all).
  const reserved = new Set(runtime.wordQueue.filter(Boolean).map(item => item.id));
  const fresh = await fetchWordItems(true, Math.max(1, min - runtime.wordQueue.length), reserved);
  if (fresh.length > 0) {
    const queued = new Set(runtime.wordQueue.filter(Boolean).map(item => item.id));
    runtime.wordQueue.push(...fresh.filter(item => item && !queued.has(item.id)));
  }
  releaseDeferredWordReturns(runtime.wordQueue);
}
async function loadNextWordRound() {
  runtime.matchedIds = new Set();
  runtime.selectedLeft = null;
  runtime.selectedRight = null;
  runtime.pendingArticlePairId = null;
  hideArticleModal();
  runtime.currentWordRoundPairs = [];

  // Writes from the completed round define which words remain active.
  // Wait for them before refilling, otherwise the next round can be built
  // from stale "new" rows and overshoot the requested intake ratio.
  if (runtime.wordQueue.length < runtime.visibleCount) await flushPracticeWrites();
  await ensureWordQueue(runtime.visibleCount);

  // Avoid putting two pairs with the SAME target word into one round.
  // Otherwise the right column shows two identical-looking cards (e.g. "sie")
  // and the user can't tell which one matches which English meaning.
  // The article (der/die/das) is intentionally NOT included in the de-dup key —
  // we use the word-only form, so "der See" and "die See" would still both be
  // skippable, but for de this is fine because article-prompted words are rarer.
  const usedIds = new Set();
  const usedTargets = new Set();
  const skipped = [];
  while (runtime.currentWordRoundPairs.length < runtime.visibleCount && runtime.wordQueue.length > 0) {
    const pair = runtime.wordQueue.shift();
    if (usedIds.has(pair.id)) continue;
    const targetKey = normTxt(targetWordOnly(pair));
    if (usedTargets.has(targetKey)) {
      // Defer this pair to a later round instead of dropping it
      skipped.push(pair);
      continue;
    }
    runtime.currentWordRoundPairs.push(pair);
    usedIds.add(pair.id);
    usedTargets.add(targetKey);
  }
  // Restore deferred duplicates so they get a chance in upcoming rounds
  if (skipped.length) runtime.wordQueue.push(...skipped);
  runtime.rightOrder = derangeOrBest(runtime.currentWordRoundPairs.map(p => p.id));
  statusEl.textContent = runtime.currentWordRoundPairs.length > 0 ? "Pick one item from each column." : runtime.gateEnabled ? "Done. No more items in this gate." : "Done. No more items in this deck.";
  if (!runtime.currentWordRoundPairs.length) scheduleGuidedPhaseCompletion();
}
function getCurrentWordPairById(id) {
  return runtime.currentWordRoundPairs.find(p => p.id === id);
}
function buildCardFaces(card, text, pair) {
  const front = document.createElement("span");
  front.className = "card-front";
  front.textContent = text;
  card.appendChild(front);
  const hint = hintTextOf(pair);
  if (!hint) return;
  card.classList.add("has-hint");
  const back = document.createElement("span");
  back.className = "card-hint";
  back.textContent = hint;
  card.appendChild(back);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "card-hint-btn";
  btn.textContent = "?";
  btn.setAttribute("aria-label", "Show hint");
  btn.addEventListener("click", e => {
    e.preventDefault();
    e.stopPropagation();
    const open = !card.classList.contains("hint-open");
    card.classList.toggle("hint-open", open);
    btn.classList.toggle("active", open);
    btn.setAttribute("aria-label", open ? "Hide hint" : "Show hint");
    try {
      btn.blur();
    } catch (_) {}
  });
  card.appendChild(btn);
}
function matchCard(side, id) {
  if (id === null || id === undefined) return null;
  return wordMatchContainer.querySelector(`.card[data-side="${side}"][data-id="${String(id)}"]`);
}
function syncMatchSelection(side, selectedId) {
  wordMatchContainer.querySelectorAll(`.card[data-side="${side}"]`).forEach(card => {
    card.classList.toggle("selected", selectedId !== null && String(card.dataset.id) === String(selectedId));
  });
}
function clearMatchWrong(leftId, rightId) {
  const l = matchCard("english", leftId),
    r = matchCard("target", rightId);
  if (l) l.classList.remove("wrong");
  if (r) r.classList.remove("wrong");
}
function markMatchCorrect(pairId) {
  for (const side of ["english", "target"]) {
    const card = matchCard(side, pairId);
    if (!card) continue;
    card.classList.remove("selected", "wrong", "word-correct", "disabled");
    card.classList.add("correct");
  }
}
function syncPendingArticleCard(pairId) {
  wordMatchContainer.querySelectorAll(".card.word-correct").forEach(c => c.classList.remove("word-correct"));
  if (pairId === null || pairId === undefined) return;
  for (const side of ["english", "target"]) {
    const card = matchCard(side, pairId);
    if (card && !card.classList.contains("correct")) card.classList.add("word-correct");
  }
}
function renderWordMatch() {
  document.documentElement.setAttribute("data-match-pairs", String(runtime.visibleCount));
  leftColumn.innerHTML = "";
  rightColumn.innerHTML = "";
  runtime.currentWordRoundPairs.forEach((pair, index) => {
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.id = pair.id;
    card.dataset.side = "english";
    // Row is fixed by index; column is decided by CSS based on data-col-order.
    card.style.gridRow = String(index + 1);
    const badge = document.createElement("span");
    badge.className = "shortcut-badge";
    badge.textContent = index === 9 ? "0" : String(index + 1);
    card.appendChild(badge);
    if (runtime.selectedLeft === pair.id) card.classList.add("selected");
    if (runtime.matchedIds.has(pair.id)) card.classList.add("correct");
    if (runtime.pendingArticlePairId === pair.id) card.classList.add("word-correct");
    buildCardFaces(card, pair.english, pair);
    card.addEventListener("click", () => {
      if (runtime.locked || runtime.matchedIds.has(pair.id) || runtime.pendingArticlePairId !== null) return;
      runtime.selectedLeft = runtime.selectedLeft === pair.id ? null : pair.id;
      syncMatchSelection("english", runtime.selectedLeft);
      checkWordMatch();
    });
    leftColumn.appendChild(card);
  });
  runtime.rightOrder.forEach((id, index) => {
    const pair = getCurrentWordPairById(id);
    if (!pair) return;
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.id = pair.id;
    card.dataset.side = "target";
    // Row is fixed by index; column is decided by CSS based on data-col-order.
    card.style.gridRow = String(index + 1);
    const badge = document.createElement("span");
    badge.className = "shortcut-badge";
    badge.textContent = index === 9 ? "0" : String(index + 1);
    card.appendChild(badge);
    if (runtime.selectedRight === pair.id) card.classList.add("selected");
    if (runtime.matchedIds.has(pair.id)) card.classList.add("correct");
    if (runtime.pendingArticlePairId === pair.id) card.classList.add("word-correct");
    buildCardFaces(card, targetWordOnly(pair), pair);
    card.addEventListener("click", () => {
      if (runtime.locked || runtime.matchedIds.has(pair.id) || runtime.pendingArticlePairId !== null) return;
      runtime.selectedRight = runtime.selectedRight === pair.id ? null : pair.id;
      syncMatchSelection("target", runtime.selectedRight);
      checkWordMatch();
    });
    rightColumn.appendChild(card);
  });
}
function markWordWrongTemporarily() {
  const left = leftColumn.querySelectorAll(".card");
  const right = rightColumn.querySelectorAll(".card");
  left.forEach(c => {
    if (Number(c.dataset.id) === runtime.selectedLeft) {
      c.classList.remove("selected");
      c.classList.add("wrong");
    }
  });
  right.forEach(c => {
    if (Number(c.dataset.id) === runtime.selectedRight) {
      c.classList.remove("selected");
      c.classList.add("wrong");
    }
  });
}
function allCurrentRoundMatched() {
  return runtime.currentWordRoundPairs.length > 0 && runtime.currentWordRoundPairs.every(p => runtime.matchedIds.has(p.id));
}
function updateScore() {
  const html = `<span class="ok">${runtime.correctCount}</span> ✓ &nbsp; <span class="ko">${runtime.wrongCount}</span> ✗`;
  scoreEl.innerHTML = html;
  // Mirror to landscape-info column (a compact variant)
  const liScore = document.getElementById("liScore");
  if (liScore) liScore.innerHTML = `<span class="ok">${runtime.correctCount}</span> ✓ <span class="ko">${runtime.wrongCount}</span> ✗`;
  dispatchPracticeState();
}
function syncRowIntoLiveItems(row, table = "word_pairs") {
  if (!row) return;
  const fields = ["streak", "next_due", "word_next_due", "learning_pressure", "article_pressure", "article_streak", "article_next_due", "article_times_seen", "article_times_correct", "article_times_wrong", "article_last_seen", "times_seen", "times_correct", "times_wrong", "diagnostic_total_wrong", "progressive_level", "progressive_assist_next", "progressive_assist_reason", "progressive_wrong_run", "progressive_recovery_session", "last_seen", "difficulty", "guided_attempts", "guided_last_answer_at", "guided_success_at", "guided_full_recall_at", "explicit_unknown_at", "full_recall_at"];
  const apply = it => {
    if (!it || it.id !== row.id) return;
    for (const f of fields) if (row[f] !== undefined) it[f] = row[f];
  };
  if (table === "sentence_pairs") {
    apply(runtime.currentSentence);
    for (const it of runtime.sentenceQueue) apply(it);
    for (const it of runtime.sentencePool) apply(it);
    return;
  }
  apply(runtime.currentTypingWord);
  for (const it of runtime.wordQueue) apply(it);
  for (const it of runtime.currentWordRoundPairs) apply(it);
}
async function saveWordAnswer(wordId, isCorrect, clean = true, evidence = null) {
  const row = adaptiveWordEngineActive() ? await recordProgressiveAnswer("word_pairs", wordId, isCorrect, runtime.repetitionProfile, clean, evidence) : await recordAnswer("word_pairs", wordId, isCorrect, runtime.repetitionProfile, evidence);
  syncRowIntoLiveItems(row);
  noteSessionLearningMovement(row, clean);
  return row;
}
function updateTypingActionButtons() {
  if (!typingSubmitBtn || !typingRevealBtn) return;
  const awaiting = !!runtime.wordTypingAwaitingContinue;
  const hasAnswer = hasTypedText(typingInput && typingInput.value);
  typingSubmitBtn.textContent = practiceUiText("Check", "Ellenőrzés");
  typingRevealBtn.textContent = awaiting ? practiceUiText("Continue", "Tovább") : practiceUiText("Reveal", "Megoldás");
  typingSubmitBtn.title = "Check · Enter";
  typingRevealBtn.title = awaiting ? "Continue · Enter / Space" : "Reveal · Ctrl/Cmd+Enter";
  typingSubmitBtn.disabled = awaiting || !runtime.currentTypingWord || runtime.locked || !hasAnswer;
  typingRevealBtn.disabled = !runtime.currentTypingWord || runtime.locked;
}
async function continueAfterTypingFeedback() {
  if (!runtime.wordTypingAwaitingContinue || runtime.locked) return;
  runtime.wordTypingAwaitingContinue = false;
  runtime.locked = true;
  updateTypingActionButtons();
  await advanceAfterCorrectWord();
}
async function advanceAfterCorrectWord() {
  let advanced = false;
  try {
    if (runtime.currentGame === "combined") await loadNextCombinedTask();else await loadNextTypingWord();
    advanced = true;
  } catch (error) {
    console.error("Could not load the next word card", error);
    runtime.wordTypingAwaitingContinue = true;
    typingResult.textContent = practiceUiText("Answer saved. Tap Continue to retry loading the next card.", "A válasz elmentve. Koppints a Tovább gombra a következő feladat újrapróbálásához.");
  } finally {
    runtime.locked = false;
    updateTypingActionButtons();
  }
  if (advanced) Promise.allSettled([refreshStats(), refreshGateInfo()]).then(results => {
    for (const result of results) if (result.status === "rejected") console.warn("Practice status refresh failed", result.reason);
  });
  return advanced;
}
async function finalizeCorrectWordPair(pairId, evidence = {
  signals: [{
    kind: "match",
    correct: true
  }]
}) {
  runtime.matchedIds.add(pairId);
  runtime.correctCount++;
  updateScore();
  markMatchCorrect(pairId);
  if (runtime.guidedPractice) {
    await saveWordAnswer(pairId, true, true, evidence);
    await refreshStats();
    await refreshGateInfo();
  } else queuePracticeWrite(async () => {
    await saveWordAnswer(pairId, true, true, evidence);
    await refreshStats();
    await refreshGateInfo();
  });
  setTimeout(async () => {
    runtime.locked = false;
    if (allCurrentRoundMatched()) {
      statusEl.textContent = "Round complete — next coming up.";
      setTimeout(async () => {
        await loadNextWordRound();
        renderWordMatch();
      }, MATCH_ROUND_ADVANCE_MS);
    }
  }, MATCH_CORRECT_FLASH_MS);
}
async function checkWordMatch() {
  if (runtime.selectedLeft === null || runtime.selectedRight === null) return;
  runtime.locked = true;
  if (runtime.selectedLeft === runtime.selectedRight) {
    const id = runtime.selectedLeft;
    const pair = getCurrentWordPairById(id);
    runtime.selectedLeft = null;
    runtime.selectedRight = null;
    syncMatchSelection("english", null);
    syncMatchSelection("target", null);
    if (pair && hasArticle(pair)) {
      statusEl.textContent = "Word matched. Now pick the correct article.";
      runtime.locked = false;
      showArticleModal(id);
      syncPendingArticleCard(id);
    } else {
      statusEl.textContent = "Correct match.";
      await finalizeCorrectWordPair(id);
    }
  } else {
    runtime.wrongCount++;
    updateScore();
    statusEl.textContent = "Wrong match.";
    const wrongId = runtime.selectedLeft,
      wrongRightId = runtime.selectedRight,
      wrongPair = getCurrentWordPairById(wrongId),
      chosenPair = getCurrentWordPairById(wrongRightId);
    markWordWrongTemporarily();
    scheduleWordMistake(wrongPair);
    queuePracticeWrite(async () => {
      await saveWordAnswer(wrongId, false, true, {
        signals: [{
          kind: "match",
          correct: false
        }],
        chosen: targetDisplay(chosenPair || {}),
        expected: targetDisplay(wrongPair || {})
      });
      await refreshStats();
      await refreshGateInfo();
    });
    setTimeout(() => {
      clearMatchWrong(wrongId, wrongRightId);
      runtime.selectedLeft = null;
      runtime.selectedRight = null;
      syncMatchSelection("english", null);
      syncMatchSelection("target", null);
      runtime.locked = false;
    }, MATCH_WRONG_FLASH_MS);
  }
}
function showArticleModal(pairId) {
  if (!deckCfg().useArticles) return;
  runtime.pendingArticlePairId = pairId;
  const pair = getCurrentWordPairById(pairId);
  if (!pair) return;
  articleWordText.textContent = targetWordOnly(pair);
  articleModal.classList.add("active");
}
function hideArticleModal() {
  runtime.pendingArticlePairId = null;
  articleModal.classList.remove("active");
  syncPendingArticleCard(null);
}
async function handleArticleChoice(chosen) {
  if (runtime.pendingArticlePairId === null || runtime.locked) return;
  runtime.locked = true;
  const pair = getCurrentWordPairById(runtime.pendingArticlePairId);
  if (!pair) {
    runtime.locked = false;
    hideArticleModal();
    return;
  }
  const expected = articleOf(pair);
  const choice = normTxt(chosen);
  if (choice === expected) {
    statusEl.textContent = "Correct word and correct article.";
    hideArticleModal();
    await finalizeCorrectWordPair(pair.id, {
      signals: [{
        kind: "match",
        correct: true
      }, {
        kind: "article",
        correct: true
      }],
      chosen: choice,
      expected
    });
  } else {
    runtime.wrongCount++;
    updateScore();
    statusEl.textContent = `Wrong article. Correct: ${expected}`;
    scheduleArticleMistake(pair);
    queuePracticeWrite(async () => {
      await saveWordAnswer(pair.id, false, true, {
        signals: [{
          kind: "match",
          correct: true
        }, {
          kind: "article",
          correct: false
        }],
        chosen: choice,
        expected
      });
      await refreshStats();
      await refreshGateInfo();
    });
    hideArticleModal();
    setTimeout(() => {
      runtime.locked = false;
    }, MATCH_WRONG_FLASH_MS);
  }
}
