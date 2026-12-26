import { runtime } from "../core/state.js";
import { fetchSentenceItems, recordAnswer, resetSessionMistakes, scheduleGuidedPhaseCompletion, scheduleSentenceMistake } from "../engine/queue.js";
import { sentenceBank, sentenceCheckBtn, sentenceContainer, sentenceEnglish, sentenceHelp, sentenceMeta, sentenceResetBtn, sentenceResult, sentenceRevealBtn, sentenceTarget, statusEl } from "../ui/elements.js";
import { bindSlotInputSurface, buildProgressiveChallenge, clueHtml, focusPracticeInput, fullTypingSlotsHtml, hasTypedText, isProgressiveAnswerCorrect, isTouchPrimaryDevice, levelDotsHtml, maybeAutoSubmitProgressiveSentence, orderStudyBatch, progressiveHelpText, recordProgressiveAnswer, renderCurrentSentenceProgressiveClue, renderFullTypingSlots, renderInlineMissingKeypad, setAdaptiveGapHintSurface, shuffleArr } from "../engine/recall.js";
import { syncRowIntoLiveItems, updateScore } from "./match.js";
import { pruneCompletedGuidedQueue } from "../core/import.js";
import { hintTextOf, optionalRecallPunctuationNorm, renderSentenceLearningTools, showSentenceExplanationAfterFeedback, splitAlternatives } from "../ui/help.js";
import { normTxt } from "../engine/schedule.js";
import { ORDER_DENSITY, ORDER_DENSITY_SEQUENCE, grammarPracticeHu, practiceUiText } from "../core/constants.js";
import { loadNextCombinedTask } from "./combined.js";
import { deckCfg, refreshGateInfo, refreshStats } from "../ui/controls.js";
import { setPromptWithHintDot } from "./typing.js";
import { clearSentenceShortcut, practiceShortcutModifier } from "../ui/keyboard.js";
export { continueAfterOrderFeedback, continueAfterSentenceFeedback, isOrderSentenceComplete, loadSentences, maybeAutoSubmitCompletedChoice, maybeAutoSubmitCompletedOrder, prepareSentenceData, renderSentence, renderSentenceKeepingScroll, resetSentenceInputs, submitSentenceAnswer, updateSentenceActionButtons };

async function loadSentences(reset = true) {
  if (reset) {
    runtime.sessionLoadedIds = new Set();
    resetSessionMistakes();
  }
  runtime.sentenceQueue = [];
  runtime.sentencePool = [];
  runtime.currentSentence = null;
  runtime.currentSentenceData = null;
  runtime.activeBlankIndex = 0;
  sentenceResult.textContent = "";
  sentenceEnglish.textContent = "—";
  sentenceTarget.innerHTML = "";
  sentenceBank.innerHTML = "";
  const fresh = await fetchSentenceItems(false);
  runtime.sentenceQueue = orderStudyBatch(fresh);
  runtime.sentencePool = [...fresh];
  runtime.correctCount = 0;
  runtime.wrongCount = 0;
  updateScore();
  if (runtime.sentenceQueue.length === 0) {
    statusEl.textContent = runtime.practiceScope === "wrong" ? runtime.gateEnabled ? "No wrong sentences in this gate." : "No wrong sentences in this deck." : runtime.gateEnabled ? "No sentences in this gate yet." : "No sentences in this deck yet.";
    sentenceHelp.textContent = "Import sentences to start.";
    sentenceMeta.textContent = "";
    return;
  }
  await loadNextSentence();
}
async function ensureSentenceQueue(min) {
  runtime.sentenceQueue = await pruneCompletedGuidedQueue("sentence_pairs", runtime.sentenceQueue);
  if (runtime.sentenceQueue.length >= min) return;
  const fresh = await fetchSentenceItems(true);
  if (fresh.length > 0) {
    runtime.sentenceQueue.push(...fresh);
    runtime.sentencePool.push(...fresh);
  }
}
function tokenizeSentence(text) {
  const tokens = [];
  const regex = /(\s+|[^\s]+)/gu;
  const parts = text.match(regex) || [];
  for (const part of parts) {
    tokens.push({
      raw: part,
      isSpace: /^\s+$/u.test(part),
      isWord: /^[\p{L}\p{M}][\p{L}\p{M}'’-]*$/u.test(part)
    });
  }
  return tokens;
}
function grammarFocusTerms(value) {
  return String(value || "").split("|").map(x => optionalRecallPunctuationNorm(x)).filter(Boolean);
}
function grammarFocusTermsCaseSensitive(value) {
  return String(value || "").split("|").map(x => String(x || "").normalize("NFC").replace(/[,\.!?;:]+/gu, "").trim()).filter(Boolean);
}
function pickBlankIndices(tokens, streak, focus = "", taskScope = "") {
  const candidates = [];
  const allWords = [];
  tokens.forEach((t, idx) => {
    if (t.isWord) {
      allWords.push(idx);
      const clean = t.raw.replace(/[^\p{L}\p{M}'’-]/gu, "");
      if (clean.length >= 3) candidates.push(idx);
    }
  });
  const focused = grammarFocusTerms(focus);
  if (focused.length) {
    const caseSensitive = grammarFocusTermsCaseSensitive(focus);
    const exactCase = allWords.filter(idx => caseSensitive.includes(String(tokens[idx].raw || "").normalize("NFC").replace(/[,\.!?;:]+/gu, "").trim()));
    if (exactCase.length) return exactCase;
    const exact = allWords.filter(idx => focused.includes(optionalRecallPunctuationNorm(tokens[idx].raw)));
    if (exact.length) return exact;
  }
  if (taskScope === "focus") throw new Error(`A célzott nyelvtani alak nem található a mondatban: ${focus}`);
  const shuffled = shuffleArr(candidates);
  const desired = Math.max(1, Math.min(4, 1 + Math.floor((streak || 0) / 2)));
  return shuffled.slice(0, Math.min(desired, shuffled.length)).sort((a, b) => a - b);
}
function buildWordBank(correctWords, explicitOptions = "") {
  const supplied = splitAlternatives(explicitOptions);
  if (supplied.length) return shuffleArr([...new Set([...correctWords, ...supplied].map(w => String(w || "").trim()).filter(Boolean))]);
  const pool = [];
  for (const row of runtime.sentencePool) {
    const tokens = tokenizeSentence(row.target);
    for (const t of tokens) if (t.isWord) pool.push(t.raw);
  }
  const uniquePool = [...new Set(pool.map(w => normTxt(w)))];
  const correctNorm = correctWords.map(w => normTxt(w));
  const distractors = uniquePool.filter(w => !correctNorm.includes(w) && w.length >= 3);
  const chosen = shuffleArr(distractors).slice(0, Math.max(correctWords.length * 2, 4));
  const bank = [...correctWords, ...chosen];
  return shuffleArr([...new Set(bank.map(w => normTxt(w)))]);
}
function prepareSentenceData(s) {
  const tokens = tokenizeSentence(s.target);
  const blankIndices = s.task_scope === "select" ? [] : pickBlankIndices(tokens, s.streak || 0, s.focus || "", s.task_scope || "");
  const blankAnswers = blankIndices.map(i => tokens[i].raw);
  // Reorder mode: every non-space token becomes a draggable chunk (with a
  // stable uid so duplicates like "es … es" can be told apart in the DOM).
  const orderWords = tokens.filter(t => !t.isSpace).map((t, i) => ({
    raw: t.raw,
    uid: i
  }));
  return {
    tokens,
    blankIndices,
    blankAnswers,
    choiceAnswers: new Array(blankIndices.length).fill(""),
    typingAnswers: new Array(blankIndices.length).fill(""),
    progressiveAnswer: "",
    progressiveChallenge: buildProgressiveChallenge(s.target, s),
    showProgressiveErrors: false,
    bankWords: buildWordBank(blankAnswers, s.options || ""),
    selectOptions: splitAlternatives(s.options || ""),
    selectAnswer: "",
    orderWords,
    orderBank: shuffleArr(orderWords),
    orderPlaced: [],
    orderChecked: false,
    orderAwaitingContinue: false,
    orderAutoSubmitting: false,
    choiceAutoSubmitting: false,
    feedbackAwaitingContinue: false,
    orderLayout: null
  };
}
function placeSentenceMeta(position = "top") {
  sentenceMeta.classList.toggle("under-bank", position === "under-bank");
  if (position === "under-bank") {
    sentenceBank.after(sentenceMeta);
  } else {
    sentenceHelp.after(sentenceMeta);
  }
}
function estimateChipWrapHeight(items, containerEl, minHeight = 54, densityName = "normal", kind = "bank") {
  const density = ORDER_DENSITY[densityName] || ORDER_DENSITY.normal;
  const touchPortrait = !!(window.matchMedia && window.matchMedia("(pointer: coarse) and (hover: none) and (max-aspect-ratio: 13/10)").matches);
  const panelWidth = sentenceContainer && sentenceContainer.clientWidth || window.innerWidth || 360;
  const rawWidth = Math.min(panelWidth, containerEl && containerEl.clientWidth || panelWidth);
  // Be deliberately conservative: empty flex containers often report a
  // wider width than the final padded touch area. Under-estimating height
  // is worse than choosing a smaller chip density, because it can clip the
  // final words.
  const usableWidth = Math.max(touchPortrait ? 150 : 190, rawWidth - (touchPortrait ? 42 : 34));
  let lines = 1;
  let lineWidth = 0;
  const gap = density.gap;
  const chipHeight = density.chipH;
  const extra = kind === "build" ? density.extraBuild : density.extraBank;
  for (const item of items) {
    const raw = String(item && item.raw !== undefined ? item.raw : item || "");
    const chipWidth = Math.min(Math.max(raw.length * density.charW + extra + 4, density.minW), usableWidth);
    if (lineWidth > 0 && lineWidth + gap + chipWidth > usableWidth) {
      lines += 1;
      lineWidth = chipWidth;
    } else {
      lineWidth += (lineWidth > 0 ? gap : 0) + chipWidth;
    }
  }
  return Math.max(minHeight, lines * chipHeight + (lines - 1) * gap + 2);
}
function estimateOrderLayoutForDensity(data, densityName) {
  const density = ORDER_DENSITY[densityName] || ORDER_DENSITY.normal;
  const estimatedBuild = estimateChipWrapHeight(data.orderWords || [], sentenceTarget, density.minBuild, densityName, "build") + density.buildPad;
  // Use the original full bank, not the remaining bank. The hidden placeholders
  // keep every untouched word in the same tap target location throughout the round.
  const estimatedBank = estimateChipWrapHeight(data.orderBank || [], sentenceBank, density.minBank, densityName, "bank") + density.bankPad;
  return {
    buildH: estimatedBuild,
    bankH: estimatedBank
  };
}
function ensureOrderLayoutEstimates(data) {
  if (!data) return {
    buildH: 64,
    bankH: 86,
    density: "normal",
    fallback: false
  };
  const widthKey = Math.round(sentenceContainer && sentenceContainer.clientWidth || window.innerWidth || 0);
  const heightKey = Math.round(window.innerHeight || 0);
  const measuredTop = Math.round(sentenceContainer && sentenceContainer.getBoundingClientRect().top || 0);
  const topKey = measuredTop || 0;
  if (data.orderLayout && data.orderLayout.widthKey === widthKey && data.orderLayout.heightKey === heightKey && Math.abs((data.orderLayout.topKey || 0) - topKey) <= 2) return data.orderLayout;
  const viewport = Math.max(480, window.innerHeight || 720);
  const touchPortrait = !!(window.matchMedia && window.matchMedia("(pointer: coarse) and (hover: none) and (max-aspect-ratio: 13/10)").matches);
  const mainEl = document.querySelector(".main");
  const mainTop = mainEl ? Math.round(mainEl.getBoundingClientRect().top) : 0;
  const panelTop = touchPortrait ? Math.max(measuredTop, mainTop + 66, 96) : Math.max(measuredTop, mainTop + 200, 238);
  const promptReserve = touchPortrait ? 58 : 90;
  const buildMargin = touchPortrait ? 5 : 14;
  const metaReserve = touchPortrait ? 13 : 26;
  const panelPadding = touchPortrait ? 18 : 34;
  const actionRowReserve = touchPortrait ? 62 : 88;
  const bottomComfort = touchPortrait ? 18 : Math.max(42, Math.round(viewport * 0.045));
  const chromeReserve = promptReserve + buildMargin + metaReserve + panelPadding + actionRowReserve + bottomComfort;
  const availableForBuildAndBank = Math.max(touchPortrait ? 96 : 138, viewport - panelTop - chromeReserve);
  const sequence = ["normal", "compact", "dense", "micro", "nano", "pico", "atto"];
  let density = sequence[0];
  let sizes = estimateOrderLayoutForDensity(data, density);
  for (const candidate of sequence) {
    density = candidate;
    sizes = estimateOrderLayoutForDensity(data, density);
    if (sizes.buildH + sizes.bankH <= availableForBuildAndBank) break;
  }
  data.orderLayout = {
    widthKey,
    heightKey,
    topKey,
    panelTop,
    buildH: sizes.buildH,
    bankH: sizes.bankH,
    density,
    fallback: false
  };
  return data.orderLayout;
}
function scheduleOrderViewportRefinement() {
  cancelAnimationFrame(runtime.orderViewportFitFrame);
  runtime.orderViewportFitFrame = requestAnimationFrame(() => {
    if (runtime.sentenceMode !== "order" || !runtime.currentSentenceData || sentenceContainer.classList.contains("hidden")) return;
    const data = runtime.currentSentenceData;
    const layout = data.orderLayout;
    const build = sentenceTarget.querySelector(".order-build");
    const bank = sentenceBank;
    const actions = sentenceContainer.querySelector(".sentence-actions");
    if (!layout || !build || !bank || !actions) return;
    const actionTop = actions.getBoundingClientRect().top;
    const promptBottom = sentenceEnglish.getBoundingClientRect().bottom;
    const available = Math.max(72, actionTop - promptBottom - 28);
    const exactBuild = Math.ceil(build.scrollHeight + 4);
    const exactBank = Math.ceil(bank.scrollHeight + 4);
    const required = exactBuild + exactBank + 14;
    const clipped = build.scrollHeight > build.clientHeight + 1 || bank.scrollHeight > bank.clientHeight + 1;
    const contentBottom = Math.max(build.getBoundingClientRect().bottom, bank.getBoundingClientRect().bottom, sentenceMeta.getBoundingClientRect().bottom);
    const collides = contentBottom > actionTop - 7;
    if (required <= available) {
      if (clipped || Math.abs(layout.buildH - exactBuild) > 2 || Math.abs(layout.bankH - exactBank) > 2) {
        layout.buildH = exactBuild;
        layout.bankH = exactBank;
        build.style.setProperty("--order-build-h", `${exactBuild}px`);
        bank.style.setProperty("--order-bank-h", `${exactBank}px`);
      }
      layout.fallback = false;
      sentenceContainer.classList.remove("order-overflow-fallback");
      return;
    }
    const index = ORDER_DENSITY_SEQUENCE.indexOf(layout.density);
    if (index >= 0 && index < ORDER_DENSITY_SEQUENCE.length - 1) {
      const nextDensity = ORDER_DENSITY_SEQUENCE[index + 1];
      const nextSizes = estimateOrderLayoutForDensity(data, nextDensity);
      data.orderLayout = {
        ...layout,
        density: nextDensity,
        buildH: nextSizes.buildH,
        bankH: nextSizes.bankH,
        fallback: false
      };
      renderSentenceKeepingScroll();
      return;
    }

    // Truly exceptional sentence: keep every word reachable rather than
    // hiding the last row. The page itself remains locked; only the panel
    // becomes an internal emergency scroll area.
    layout.buildH = exactBuild;
    layout.bankH = exactBank;
    layout.fallback = true;
    sentenceContainer.classList.add("order-overflow-fallback");
    build.style.setProperty("--order-build-h", `${exactBuild}px`);
    bank.style.setProperty("--order-bank-h", `${exactBank}px`);
    if (collides) sentenceContainer.scrollTop = Math.max(0, sentenceContainer.scrollTop);
  });
}
function scheduleSentenceViewportFit() {
  cancelAnimationFrame(runtime.sentenceViewportFitFrame);
  runtime.sentenceViewportFitFrame = requestAnimationFrame(() => {
    if (!sentenceContainer || sentenceContainer.classList.contains("hidden") || runtime.sentenceMode === "order") return;
    const touchPortrait = !!(window.matchMedia && window.matchMedia("(pointer: coarse) and (hover: none) and (max-aspect-ratio: 13/10)").matches);
    if (!touchPortrait) return;
    const fitClasses = ["sentence-fit-compact", "sentence-fit-dense", "sentence-fit-micro", "sentence-fit-scroll"];
    sentenceContainer.classList.remove(...fitClasses);
    if (sentenceContainer.scrollHeight <= sentenceContainer.clientHeight + 1) return;
    for (const cls of fitClasses.slice(0, 3)) {
      sentenceContainer.classList.remove(...fitClasses);
      sentenceContainer.classList.add(cls);
      if (sentenceContainer.scrollHeight <= sentenceContainer.clientHeight + 1) return;
    }
    sentenceContainer.classList.add("sentence-fit-scroll");
  });
}
function isOrderSentenceComplete() {
  return !!(runtime.currentSentenceData && runtime.currentSentenceData.orderPlaced && runtime.currentSentenceData.orderWords && runtime.currentSentenceData.orderPlaced.length === runtime.currentSentenceData.orderWords.length);
}
function hasCurrentSentenceInput() {
  if (!runtime.currentSentenceData) return false;
  if (runtime.sentenceMode === "order") return runtime.currentSentenceData.orderPlaced.length > 0;
  if (runtime.sentenceMode === "choice") return runtime.currentSentence.task_scope === "select" ? hasTypedText(runtime.currentSentenceData.selectAnswer) : runtime.currentSentenceData.choiceAnswers.some(hasTypedText);
  if (runtime.sentenceMode === "progressive") return hasTypedText(runtime.currentSentenceData.progressiveAnswer);
  return runtime.currentSentenceData.typingAnswers.some(hasTypedText);
}
function canSubmitCurrentSentenceAnswer() {
  if (!runtime.currentSentenceData) return false;
  if (runtime.sentenceMode === "order") return isOrderSentenceComplete();
  if (runtime.sentenceMode === "choice") return runtime.currentSentence.task_scope === "select" ? hasTypedText(runtime.currentSentenceData.selectAnswer) : runtime.currentSentenceData.choiceAnswers.every(hasTypedText);
  if (runtime.sentenceMode === "progressive") return hasTypedText(runtime.currentSentenceData.progressiveAnswer);
  return runtime.currentSentenceData.typingAnswers.every(hasTypedText);
}
function orderSignature() {
  if (!runtime.currentSentenceData || !runtime.currentSentenceData.orderPlaced) return "";
  return runtime.currentSentenceData.orderPlaced.map(t => t.uid).join("|");
}
function choiceSignature() {
  if (runtime.currentSentence?.task_scope === "select") return normTxt(runtime.currentSentenceData?.selectAnswer || "");
  return runtime.currentSentenceData?.choiceAnswers?.map(value => normTxt(value || "")).join("|") || "";
}
function maybeAutoSubmitCompletedChoice() {
  if (runtime.sentenceMode !== "choice" || !grammarPracticeHu() || !runtime.currentSentenceData || runtime.locked || runtime.currentSentenceData.feedbackAwaitingContinue) return;
  if (runtime.currentSentence.task_scope === "select" ? !hasTypedText(runtime.currentSentenceData.selectAnswer) : !runtime.currentSentenceData.choiceAnswers.every(hasTypedText)) return;
  if (!isCurrentSentenceCorrect()) {
    runtime.currentSentenceData.choiceAutoSubmitting = false;
    sentenceResult.textContent = "Még nem jó — válassz másik alakot.";
    updateSentenceActionButtons();
    return;
  }
  const signature = choiceSignature();
  if (runtime.currentSentenceData.choiceAutoSubmitting) return;
  runtime.currentSentenceData.choiceAutoSubmitting = true;
  setTimeout(() => {
    if (!runtime.currentSentenceData || runtime.sentenceMode !== "choice" || choiceSignature() !== signature) return;
    runtime.currentSentenceData.choiceAutoSubmitting = false;
    submitSentenceAnswer(false);
  }, 180);
}
function maybeAutoSubmitCompletedOrder() {
  if (runtime.sentenceMode !== "order" || !runtime.currentSentenceData || runtime.locked || runtime.currentSentenceData.orderAwaitingContinue) return;
  if (!isOrderSentenceComplete()) {
    renderSentenceKeepingScroll();
    return;
  }
  runtime.currentSentenceData.orderChecked = true;
  const correctNow = isCurrentSentenceCorrect();
  const sig = orderSignature();
  renderSentenceKeepingScroll();
  updateSentenceActionButtons();
  if (!correctNow) {
    sentenceResult.textContent = practiceUiText("Not quite — tap a word to fix it.", "Még nem jó — koppints egy szóra a javításhoz.");
    return;
  }
  if (runtime.currentSentenceData.orderAutoSubmitting) return;
  runtime.currentSentenceData.orderAutoSubmitting = true;
  sentenceResult.textContent = practiceUiText("Correct.", "Helyes.");
  setTimeout(() => {
    if (!runtime.currentSentenceData || runtime.sentenceMode !== "order" || orderSignature() !== sig) return;
    submitSentenceAnswer(false);
  }, 180);
}
function continueAfterOrderFeedback() {
  if (!runtime.currentSentenceData || !runtime.currentSentenceData.orderAwaitingContinue || runtime.locked) return;
  runtime.locked = true;
  runtime.currentSentenceData.orderAwaitingContinue = false;
  runtime.currentSentenceData.orderAutoSubmitting = false;
  updateSentenceActionButtons();
  advanceAfterCorrectSentence();
}
function updateSentenceActionButtons() {
  if (!sentenceCheckBtn || !sentenceResetBtn || !sentenceRevealBtn) return;
  const isOrderMode = runtime.sentenceMode === "order";
  const awaitingOrder = isOrderMode && runtime.currentSentenceData && runtime.currentSentenceData.orderAwaitingContinue;
  const awaitingFeedback = runtime.currentSentenceData && runtime.currentSentenceData.feedbackAwaitingContinue;
  const awaiting = !!(awaitingOrder || awaitingFeedback);
  const autoChoice = runtime.sentenceMode === "choice" && grammarPracticeHu();
  sentenceCheckBtn.textContent = practiceUiText("Check", "Ellenőrzés");
  sentenceResetBtn.textContent = practiceUiText("Clear", "Törlés");
  sentenceRevealBtn.textContent = awaiting ? practiceUiText("Continue", "Tovább") : practiceUiText("Reveal", "Megoldás");
  sentenceCheckBtn.title = "Check · Enter";
  sentenceResetBtn.title = "Clear · Ctrl/Cmd+Backspace";
  sentenceRevealBtn.title = awaiting ? "Continue · Enter / Space" : "Reveal · Ctrl/Cmd+Enter";
  sentenceCheckBtn.classList.toggle("hidden", autoChoice);
  sentenceCheckBtn.disabled = awaiting || runtime.locked || !canSubmitCurrentSentenceAnswer();
  sentenceResetBtn.disabled = awaiting || runtime.locked || !hasCurrentSentenceInput();
  sentenceRevealBtn.disabled = runtime.locked || !runtime.currentSentence;
}
async function continueAfterSentenceFeedback() {
  if (!runtime.currentSentenceData || !runtime.currentSentenceData.feedbackAwaitingContinue || runtime.locked) return;
  runtime.currentSentenceData.feedbackAwaitingContinue = false;
  runtime.locked = true;
  updateSentenceActionButtons();
  await advanceAfterCorrectSentence();
}
async function advanceAfterCorrectSentence() {
  let advanced = false;
  try {
    if (runtime.currentGame === "combined") await loadNextCombinedTask();else await loadNextSentence();
    advanced = true;
  } catch (error) {
    console.error("Could not load the next practice card", error);
    if (runtime.currentSentenceData) {
      runtime.currentSentenceData.feedbackAwaitingContinue = true;
      sentenceResult.textContent = practiceUiText("Answer saved. Tap Continue to retry loading the next card.", "A válasz elmentve. Koppints a Tovább gombra a következő feladat újrapróbálásához.");
    }
  } finally {
    runtime.locked = false;
    updateSentenceActionButtons();
  }
  if (advanced) Promise.allSettled([refreshStats(), refreshGateInfo()]).then(results => {
    for (const result of results) if (result.status === "rejected") console.warn("Practice status refresh failed", result.reason);
  });
  return advanced;
}
function renderSentenceKeepingScroll() {
  const x = window.scrollX;
  const y = window.scrollY;
  const root = document.documentElement;
  const prevBehavior = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";
  renderSentence();
  // Mobile browsers can still try to anchor-scroll after the DOM mutation.
  // Restore the exact viewport position more than once across frames.
  const restore = () => window.scrollTo(x, y);
  restore();
  requestAnimationFrame(() => {
    restore();
    requestAnimationFrame(restore);
  });
  setTimeout(() => {
    restore();
    root.style.scrollBehavior = prevBehavior;
  }, 80);
}
function renderSentence() {
  if (!runtime.currentSentence || !runtime.currentSentenceData) return;
  setPromptWithHintDot(sentenceEnglish, runtime.currentSentence.english, !!hintTextOf(runtime.currentSentence));
  renderSentenceLearningTools();

  // ----- Reorder ("order") sub-mode -----
  const isOrderMode = runtime.sentenceMode === "order";
  document.documentElement.classList.toggle("order-practice-active", isOrderMode && !sentenceContainer.classList.contains("hidden"));
  sentenceContainer.classList.toggle("order-mode", isOrderMode);
  sentenceContainer.classList.remove("order-compact", "order-dense", "order-micro", "order-nano", "order-pico", "order-atto", "order-overflow-fallback", "sentence-fit-compact", "sentence-fit-dense", "sentence-fit-micro", "sentence-fit-scroll");
  if (isOrderMode) {
    updateSentenceActionButtons();
    sentenceHelp.textContent = "";
    sentenceHelp.classList.add("hidden");
    sentenceResetBtn.classList.remove("hidden");
    sentenceMeta.textContent = (runtime.currentSentence.streak | 0) > 0 ? `${practiceUiText("Streak", "Sorozat")} ${runtime.currentSentence.streak}` : "";
    sentenceMeta.classList.add("order-meta");
    placeSentenceMeta("under-bank");
    sentenceBank.classList.add("order-bank");
    if (!runtime.currentSentenceData.orderChecked) sentenceResult.textContent = "";
    const placed = runtime.currentSentenceData.orderPlaced;
    const placedUids = new Set(placed.map(t => t.uid));
    const answer = runtime.currentSentenceData.orderWords.map(t => t.raw);
    const layout = ensureOrderLayoutEstimates(runtime.currentSentenceData);
    sentenceContainer.classList.toggle("order-compact", layout.density === "compact");
    sentenceContainer.classList.toggle("order-dense", layout.density === "dense");
    sentenceContainer.classList.toggle("order-micro", layout.density === "micro");
    sentenceContainer.classList.toggle("order-nano", layout.density === "nano");
    sentenceContainer.classList.toggle("order-pico", layout.density === "pico");
    sentenceContainer.classList.toggle("order-atto", layout.density === "atto");
    sentenceContainer.classList.toggle("order-overflow-fallback", !!layout.fallback);

    // Build area (placed chips, in sequence). It reserves the estimated final
    // answer height from the start, so adding words does not push the screen down.
    sentenceTarget.innerHTML = "";
    const build = document.createElement("div");
    build.className = "order-build" + (placed.length === 0 ? " empty" : "");
    build.style.setProperty("--order-build-h", `${layout.buildH}px`);
    if (placed.length === 0) {
      const hint = document.createElement("span");
      hint.className = "order-empty-hint";
      hint.textContent = "";
      build.appendChild(hint);
    } else {
      placed.forEach((tok, pos) => {
        const chip = document.createElement("button");
        chip.className = "order-chip";
        chip.textContent = tok.raw;
        // After a check, colour each chip by whether it matches the answer at this position.
        if (runtime.currentSentenceData.orderChecked) {
          const ok = normTxt(tok.raw) === normTxt(answer[pos] || "");
          chip.classList.add(ok ? "ok" : "bad");
        }
        chip.addEventListener("click", () => {
          if (runtime.locked || runtime.currentSentenceData.orderAwaitingContinue) return;
          runtime.currentSentenceData.orderPlaced.splice(pos, 1);
          runtime.currentSentenceData.orderChecked = false;
          runtime.currentSentenceData.orderAutoSubmitting = false;
          renderSentenceKeepingScroll();
        });
        build.appendChild(chip);
      });
    }
    sentenceTarget.appendChild(build);

    // Bank: every original word keeps its slot. A used word becomes an invisible
    // placeholder with the same dimensions, so the next untouched card stays under
    // the user's finger during fast tapping.
    sentenceBank.innerHTML = "";
    sentenceBank.style.setProperty("--order-bank-h", `${layout.bankH}px`);
    let desktopShortcutIndex = 0;
    runtime.currentSentenceData.orderBank.forEach(tok => {
      const btn = document.createElement("button");
      btn.className = "bank-word" + (placedUids.has(tok.uid) ? " order-placeholder" : "");
      btn.textContent = tok.raw;
      if (!placedUids.has(tok.uid) && !isTouchPrimaryDevice() && desktopShortcutIndex < 10) {
        const badge = document.createElement("span");
        badge.className = "desktop-shortcut";
        badge.textContent = desktopShortcutIndex === 9 ? "0" : String(desktopShortcutIndex + 1);
        btn.appendChild(badge);
        btn.dataset.keyboardIndex = String(desktopShortcutIndex++);
      }
      if (placedUids.has(tok.uid)) {
        btn.disabled = true;
        btn.setAttribute("aria-hidden", "true");
        btn.tabIndex = -1;
      } else {
        btn.addEventListener("click", () => {
          if (runtime.locked || runtime.currentSentenceData.orderAwaitingContinue) return;
          runtime.currentSentenceData.orderPlaced.push(tok);
          runtime.currentSentenceData.orderChecked = false;
          runtime.currentSentenceData.orderAutoSubmitting = false;
          maybeAutoSubmitCompletedOrder();
        });
      }
      sentenceBank.appendChild(btn);
    });
    scheduleOrderViewportRefinement();
    return;
  }
  sentenceContainer.classList.remove("order-mode", "order-compact", "order-dense", "order-micro", "order-nano", "order-pico", "order-atto", "order-overflow-fallback");
  document.documentElement.classList.remove("order-practice-active");
  updateSentenceActionButtons();
  sentenceHelp.classList.remove("hidden");
  sentenceMeta.classList.remove("order-meta");
  sentenceBank.classList.remove("order-bank");
  sentenceBank.style.removeProperty("--order-bank-h");
  placeSentenceMeta("top");
  sentenceHelp.textContent = grammarPracticeHu() ? runtime.sentenceMode === "choice" ? "Válaszd ki a hiányzó német alakot." : "Írd be a hiányzó német alakot." : runtime.sentenceMode === "choice" ? `Fill in the missing ${deckCfg().targetName} words from the bank.` : `Type the missing ${deckCfg().targetName} words.`;
  if (runtime.sentenceMode === "progressive") {
    const challenge = runtime.currentSentenceData.progressiveChallenge;
    const hasMask = !!(challenge && challenge.masked);
    sentenceHelp.textContent = progressiveHelpText(runtime.currentSentence, `${deckCfg().targetName} sentence`);
    sentenceMeta.innerHTML = `<span class="level-dots" style="display:inline-flex;margin:0;vertical-align:middle;">${levelDotsHtml(runtime.currentSentence)}</span>`;
    sentenceResult.textContent = "";
    sentenceTarget.innerHTML = "";
    sentenceBank.innerHTML = "";
    sentenceResetBtn.classList.add("hidden"); // Clear has no role here

    let clue = document.createElement("div");
    clue.className = "progressive-clue typing-slot-clue";
    setAdaptiveGapHintSurface(clue, hasMask);
    if (hasMask) {
      clue.innerHTML = clueHtml(challenge.masked, runtime.currentSentenceData.progressiveAnswer || "", challenge.missing || "", !!runtime.currentSentenceData.showProgressiveErrors, true);
    } else {
      renderFullTypingSlots(clue, runtime.currentSentence.target, runtime.currentSentenceData.progressiveAnswer || "", !!runtime.currentSentenceData.showProgressiveErrors);
    }
    sentenceTarget.appendChild(clue);
    const inp = document.createElement(hasMask ? "input" : "textarea");
    inp.className = "blank-input progressive-input" + (!hasMask ? " progressive-full-input" : "");
    if (hasMask) inp.type = "text";else {
      inp.rows = 3;
      inp.setAttribute("aria-label", "Full sentence answer");
    }
    inp.autocomplete = "off";
    inp.autocapitalize = "off";
    inp.autocorrect = "off";
    inp.spellcheck = false;
    inp.enterKeyHint = "done";
    inp.placeholder = grammarPracticeHu() ? hasMask ? "Csak a hiányzó betűk" : "Teljes válasz" : hasMask ? "Missing letters only" : isTouchPrimaryDevice() ? "Use app keyboard" : "Full answer";
    inp.value = runtime.currentSentenceData.progressiveAnswer || "";
    inp.classList.remove("full-answer-input-hidden");
    bindSlotInputSurface(clue, inp);
    inp.addEventListener("input", e => {
      runtime.currentSentenceData.progressiveAnswer = e.target.value;
      runtime.currentSentenceData.showProgressiveErrors = false;
      setAdaptiveGapHintSurface(clue, hasMask);
      if (hasMask) clue.innerHTML = clueHtml(challenge.masked, e.target.value, challenge.missing || "", false, true);else renderFullTypingSlots(clue, runtime.currentSentence.target, e.target.value, false);
      sentenceResult.textContent = "";
      maybeAutoSubmitProgressiveSentence();
      updateSentenceActionButtons();
    });
    inp.addEventListener("keydown", async e => {
      if (practiceShortcutModifier(e) && e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        await submitSentenceAnswer(true);
        return;
      }
      if (practiceShortcutModifier(e) && (e.key === "Backspace" || e.key === "Delete")) {
        e.preventDefault();
        e.stopPropagation();
        clearSentenceShortcut();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        await submitSentenceAnswer(false);
      }
    });
    clue.addEventListener("click", () => {
      focusPracticeInput(inp);
    });
    sentenceTarget.appendChild(inp);
    const keypad = document.createElement("div");
    keypad.className = "inline-keypad hidden";
    keypad.setAttribute("aria-label", "Missing letters keypad");
    sentenceTarget.appendChild(keypad);
    renderInlineMissingKeypad(keypad, inp, challenge, value => {
      runtime.currentSentenceData.progressiveAnswer = value;
      runtime.currentSentenceData.showProgressiveErrors = false;
      setAdaptiveGapHintSurface(clue, hasMask);
      if (hasMask) clue.innerHTML = clueHtml(challenge.masked, value, challenge.missing || "", false, true);else renderFullTypingSlots(clue, runtime.currentSentence.target, value, false);
      sentenceResult.textContent = "";
      maybeAutoSubmitProgressiveSentence();
      updateSentenceActionButtons();
    });
    updateSentenceActionButtons();
    scheduleSentenceViewportFit();
    setTimeout(() => focusPracticeInput(inp), 0);
    return;
  }
  if (runtime.sentenceMode === "choice" && runtime.currentSentence.task_scope === "select") {
    sentenceHelp.textContent = grammarPracticeHu() ? "Válaszd ki az egyetlen helyes választ." : "Choose the one correct answer.";
    sentenceResetBtn.classList.remove("hidden");
    sentenceMeta.textContent = (runtime.currentSentence.streak | 0) > 0 ? `${practiceUiText("Streak", "Sorozat")} ${runtime.currentSentence.streak}` : "";
    sentenceTarget.innerHTML = "";
    const selectedAnswer = document.createElement("div");
    selectedAnswer.className = "grammar-select-answer" + (runtime.currentSentenceData.selectAnswer ? " chosen" : "");
    selectedAnswer.textContent = runtime.currentSentenceData.selectAnswer || "Válassz az alábbi lehetőségek közül";
    sentenceTarget.appendChild(selectedAnswer);
    sentenceBank.innerHTML = "";
    runtime.currentSentenceData.selectOptions.forEach(option => {
      const btn = document.createElement("button");
      btn.className = "bank-word" + (normTxt(runtime.currentSentenceData.selectAnswer) === normTxt(option) ? " used" : "");
      btn.textContent = option;
      btn.addEventListener("click", () => {
        runtime.currentSentenceData.choiceAutoSubmitting = false;
        runtime.currentSentenceData.selectAnswer = option;
        renderSentence();
        maybeAutoSubmitCompletedChoice();
      });
      sentenceBank.appendChild(btn);
    });
    updateSentenceActionButtons();
    scheduleSentenceViewportFit();
    return;
  }
  sentenceResetBtn.classList.remove("hidden");
  sentenceMeta.textContent = (runtime.currentSentence.streak | 0) > 0 ? `${practiceUiText("Streak", "Sorozat")} ${runtime.currentSentence.streak}` : "";
  sentenceResult.textContent = "";
  const blankMap = new Map();
  runtime.currentSentenceData.blankIndices.forEach((tokenIdx, blankIdx) => blankMap.set(tokenIdx, blankIdx));
  sentenceTarget.innerHTML = "";
  let sentenceTypingKeypad = null;
  const typingKeypadActivators = [];
  runtime.currentSentenceData.tokens.forEach((token, idx) => {
    if (token.isSpace) {
      const span = document.createElement("span");
      span.className = "sentence-token";
      span.textContent = token.raw;
      sentenceTarget.appendChild(span);
      return;
    }
    if (blankMap.has(idx)) {
      const blankIdx = blankMap.get(idx);
      if (runtime.sentenceMode === "choice") {
        const btn = document.createElement("button");
        btn.className = "blank-chip";
        if (runtime.activeBlankIndex === blankIdx) btn.classList.add("active");
        const v = runtime.currentSentenceData.choiceAnswers[blankIdx];
        btn.textContent = v || "_____";
        btn.addEventListener("click", () => {
          runtime.currentSentenceData.choiceAutoSubmitting = false;
          runtime.activeBlankIndex = blankIdx;
          renderSentence();
        });
        sentenceTarget.appendChild(btn);
      } else {
        const shell = document.createElement("span");
        shell.className = "blank-type-shell";
        const guide = document.createElement("span");
        guide.className = "blank-type-guide typing-slot-clue";
        const expectedBlank = String(runtime.currentSentenceData.blankAnswers[blankIdx] || "");
        const inp = document.createElement("input");
        inp.className = "blank-input";
        inp.value = runtime.currentSentenceData.typingAnswers[blankIdx] || "";
        inp.placeholder = grammarPracticeHu() ? "Írd be" : "Type";
        inp.dataset.blankIndex = blankIdx;
        inp.autocomplete = "off";
        inp.autocapitalize = "off";
        inp.autocorrect = "off";
        inp.spellcheck = false;
        const refreshGuide = value => {
          guide.innerHTML = fullTypingSlotsHtml(expectedBlank, value);
        };
        refreshGuide(inp.value);
        bindSlotInputSurface(guide, inp);
        inp.addEventListener("input", e => {
          runtime.currentSentenceData.typingAnswers[blankIdx] = e.target.value;
          refreshGuide(e.target.value);
          updateSentenceActionButtons();
        });
        inp.addEventListener("keydown", async e => {
          if (practiceShortcutModifier(e) && e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            await submitSentenceAnswer(true);
            return;
          }
          if (practiceShortcutModifier(e) && (e.key === "Backspace" || e.key === "Delete")) {
            e.preventDefault();
            e.stopPropagation();
            clearSentenceShortcut();
            return;
          }
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            await submitSentenceAnswer(false);
          }
        });
        const activateTypingKeypad = () => {
          if (!sentenceTypingKeypad) return;
          sentenceTarget.querySelectorAll(".blank-input.keypad-input-active").forEach(el => el.classList.remove("keypad-input-active"));
          inp.classList.add("keypad-input-active");
          const challenge = {
            full: expectedBlank,
            masked: "",
            missing: ""
          };
          renderInlineMissingKeypad(sentenceTypingKeypad, inp, challenge, value => {
            runtime.currentSentenceData.typingAnswers[blankIdx] = value;
            refreshGuide(value);
            updateSentenceActionButtons();
          });
        };
        typingKeypadActivators.push(activateTypingKeypad);
        inp.addEventListener("focus", activateTypingKeypad);
        inp.addEventListener("click", activateTypingKeypad);
        guide.addEventListener("pointerdown", event => {
          if (event.button != null && event.button !== 0) return;
          event.preventDefault();
          focusPracticeInput(inp);
          activateTypingKeypad();
        });
        shell.appendChild(guide);
        shell.appendChild(inp);
        sentenceTarget.appendChild(shell);
      }
    } else {
      const span = document.createElement("span");
      span.className = "sentence-token";
      span.textContent = token.raw;
      sentenceTarget.appendChild(span);
    }
  });
  if (runtime.sentenceMode === "typing") {
    sentenceTypingKeypad = document.createElement("div");
    sentenceTypingKeypad.className = "inline-keypad hidden";
    sentenceTypingKeypad.setAttribute("aria-label", "Sentence typing keypad");
    sentenceTarget.appendChild(sentenceTypingKeypad);
    typingKeypadActivators[0]?.();
  }
  sentenceBank.innerHTML = "";
  if (runtime.sentenceMode === "choice") {
    runtime.currentSentenceData.bankWords.forEach(word => {
      const btn = document.createElement("button");
      btn.className = "bank-word";
      const used = runtime.currentSentenceData.choiceAnswers.filter(a => normTxt(a) === normTxt(word)).length;
      const need = runtime.currentSentenceData.blankAnswers.filter(a => normTxt(a) === normTxt(word)).length;
      if (used >= Math.max(1, need)) btn.classList.add("used");
      btn.textContent = word;
      btn.addEventListener("click", () => {
        runtime.currentSentenceData.choiceAutoSubmitting = false;
        runtime.currentSentenceData.choiceAnswers[runtime.activeBlankIndex] = word;
        const next = runtime.currentSentenceData.choiceAnswers.findIndex(a => !a);
        if (next >= 0) runtime.activeBlankIndex = next;
        renderSentence();
        maybeAutoSubmitCompletedChoice();
      });
      sentenceBank.appendChild(btn);
    });
  }
  updateSentenceActionButtons();
  scheduleSentenceViewportFit();
}
async function loadNextSentence() {
  clearTimeout(runtime.sentenceProgressiveAutoSubmitTimer);
  await ensureSentenceQueue(1);
  if (runtime.sentenceQueue.length === 0) {
    runtime.currentSentence = null;
    runtime.currentSentenceData = null;
    sentenceEnglish.textContent = practiceUiText("Done", "Kész");
    sentenceHelp.textContent = grammarPracticeHu() ? "A gyakorlás elkészült; visszatérés a nyelvtani modulhoz…" : runtime.guidedPractice ? "Phase complete — return to Chapter Study." : runtime.gateEnabled ? "No more sentences in this gate." : "No more sentences in this deck.";
    sentenceMeta.textContent = "";
    sentenceTarget.innerHTML = "";
    sentenceBank.innerHTML = "";
    sentenceResult.textContent = "";
    runtime.currentSentenceData = null;
    renderSentenceLearningTools();
    scheduleGuidedPhaseCompletion();
    return;
  }
  runtime.currentSentence = runtime.sentenceQueue.shift();
  runtime.currentSentenceData = prepareSentenceData(runtime.currentSentence);
  runtime.currentSentenceData.showHint = false;
  runtime.currentSentenceData.showExplanation = false;
  runtime.activeBlankIndex = 0;
  renderSentence();
  statusEl.textContent = grammarPracticeHu() ? runtime.sentenceMode === "order" ? "Építsd fel a német mondatot." : runtime.sentenceMode === "progressive" ? "Csak a hiányzó betűket írd be." : "Egészítsd ki a hiányzó alakot." : (runtime.currentGame === "sentences" || runtime.currentGame === "grammar") && runtime.sentenceMode === "order" ? "Build the sentence." : runtime.sentenceMode === "progressive" ? "Type only the missing letters." : "Fill in the missing words.";
}
function isCurrentSentenceCorrect() {
  if (!runtime.currentSentenceData) return false;
  if (runtime.sentenceMode === "order") {
    const placed = runtime.currentSentenceData.orderPlaced.map(t => t.raw).join(" ");
    const answer = runtime.currentSentenceData.orderWords.map(t => t.raw).join(" ");
    return normTxt(placed) === normTxt(answer);
  }
  if (runtime.sentenceMode === "choice") {
    if (runtime.currentSentence.task_scope === "select") return normTxt(runtime.currentSentenceData.selectAnswer || "") === normTxt(runtime.currentSentence.target);
    return runtime.currentSentenceData.blankAnswers.every((a, i) => normTxt(a) === normTxt(runtime.currentSentenceData.choiceAnswers[i] || ""));
  }
  if (runtime.sentenceMode === "progressive") {
    return isProgressiveAnswerCorrect(runtime.currentSentenceData.progressiveChallenge, runtime.currentSentenceData.progressiveAnswer || "", runtime.currentSentence.target, splitAlternatives(runtime.currentSentence.alternatives || runtime.currentSentence.alt || ""));
  }
  return runtime.currentSentenceData.blankAnswers.every((a, i) => normTxt(a) === normTxt(runtime.currentSentenceData.typingAnswers[i] || ""));
}
async function saveSentenceAnswer(id, isCorrect, clean = true) {
  const row = runtime.sentenceMode === "progressive" ? await recordProgressiveAnswer("sentence_pairs", id, isCorrect, runtime.repetitionProfile, clean) : await recordAnswer("sentence_pairs", id, isCorrect, runtime.repetitionProfile);
  syncRowIntoLiveItems(row, "sentence_pairs");
  return row;
}
async function submitSentenceAnswer(showSolutionOnly = false) {
  if (!runtime.currentSentence || !runtime.currentSentenceData) return;

  // Wrong/revealed answers should stay on screen until the learner
  // explicitly continues. This gives time to read the correction instead
  // of auto-skipping the card.
  if (runtime.currentSentenceData.feedbackAwaitingContinue) {
    await continueAfterSentenceFeedback();
    return;
  }
  if (runtime.sentenceMode === "order" && runtime.currentSentenceData.orderAwaitingContinue) {
    continueAfterOrderFeedback();
    return;
  }
  if (runtime.locked) return;
  if (!showSolutionOnly && !canSubmitCurrentSentenceAnswer()) {
    updateSentenceActionButtons();
    return;
  }
  runtime.locked = true;
  updateSentenceActionButtons();
  if (showSolutionOnly) {
    clearTimeout(runtime.sentenceProgressiveAutoSubmitTimer);
    runtime.wrongCount++;
    updateScore();
    statusEl.textContent = "";
    await saveSentenceAnswer(runtime.currentSentence.id, false);
    scheduleSentenceMistake(runtime.currentSentence);
    if (runtime.sentenceMode === "order") {
      runtime.currentSentenceData.orderPlaced = runtime.currentSentenceData.orderWords.slice();
      runtime.currentSentenceData.orderChecked = true;
      runtime.currentSentenceData.orderAwaitingContinue = true;
      renderSentence();
      // v81: Reveal should show the answer only. Do not auto-open Why;
      // the learner can tap Why explicitly if they want the explanation.
      sentenceResult.textContent = `${practiceUiText("Solution", "Megoldás")}: ${runtime.currentSentence.target}`;
      runtime.locked = false;
      updateSentenceActionButtons();
      return;
    }
    sentenceResult.textContent = `${practiceUiText("Solution", "Megoldás")}: ${runtime.currentSentence.target}`;
    runtime.currentSentenceData.feedbackAwaitingContinue = true;
    // v81: Reveal should not auto-open Why.
    runtime.locked = false;
    updateSentenceActionButtons();
    return;
  }
  const correct = isCurrentSentenceCorrect();
  if (runtime.sentenceMode === "order" && runtime.currentSentenceData) {
    runtime.currentSentenceData.orderChecked = true;
    renderSentence();
  }
  if (correct) {
    sentenceResult.textContent = practiceUiText("Correct.", "Helyes.");
    statusEl.textContent = "";
    try {
      await saveSentenceAnswer(runtime.currentSentence.id, true, !(runtime.currentSentenceData && runtime.currentSentenceData.hadProgressiveError));
    } catch (error) {
      console.error("Could not save the correct sentence answer", error);
      runtime.currentSentenceData.choiceAutoSubmitting = false;
      sentenceResult.textContent = practiceUiText("Correct, but saving failed. Tap the answer again to retry.", "Helyes, de a mentés nem sikerült. Koppints újra a válaszra.");
      runtime.locked = false;
      updateSentenceActionButtons();
      return;
    }
    runtime.correctCount++;
    updateScore();
    setTimeout(() => advanceAfterCorrectSentence(), 650);
  } else {
    clearTimeout(runtime.sentenceProgressiveAutoSubmitTimer);
    if (runtime.sentenceMode === "progressive" && runtime.currentSentenceData && runtime.currentSentenceData.progressiveChallenge && runtime.currentSentenceData.progressiveChallenge.masked) {
      runtime.currentSentenceData.showProgressiveErrors = true;
      renderCurrentSentenceProgressiveClue(true);
    }
    runtime.wrongCount++;
    updateScore();
    sentenceResult.textContent = `${practiceUiText("Wrong. Correct", "Nem helyes. A jó megoldás")}: ${runtime.currentSentence.target}`;
    showSentenceExplanationAfterFeedback();
    statusEl.textContent = "";
    await saveSentenceAnswer(runtime.currentSentence.id, false);
    scheduleSentenceMistake(runtime.currentSentence);
    if (runtime.sentenceMode === "order" && runtime.currentSentenceData) {
      runtime.currentSentenceData.orderAwaitingContinue = true;
      showSentenceExplanationAfterFeedback();
      runtime.locked = false;
      updateSentenceActionButtons();
      return;
    }
    runtime.currentSentenceData.feedbackAwaitingContinue = true;
    runtime.locked = false;
    updateSentenceActionButtons();
  }
}
function resetSentenceInputs() {
  if (!runtime.currentSentenceData) return;
  runtime.currentSentenceData.choiceAnswers = new Array(runtime.currentSentenceData.blankIndices.length).fill("");
  runtime.currentSentenceData.selectAnswer = "";
  runtime.currentSentenceData.typingAnswers = new Array(runtime.currentSentenceData.blankIndices.length).fill("");
  runtime.currentSentenceData.progressiveAnswer = "";
  runtime.currentSentenceData.showProgressiveErrors = false;
  runtime.currentSentenceData.orderPlaced = [];
  runtime.currentSentenceData.orderChecked = false;
  runtime.currentSentenceData.orderAwaitingContinue = false;
  runtime.currentSentenceData.orderAutoSubmitting = false;
  runtime.currentSentenceData.choiceAutoSubmitting = false;
  runtime.currentSentenceData.feedbackAwaitingContinue = false;
  runtime.currentSentenceData.showHint = false;
  runtime.currentSentenceData.showExplanation = false;
  clearTimeout(runtime.sentenceProgressiveAutoSubmitTimer);
  runtime.activeBlankIndex = 0;
  renderSentence();
}
