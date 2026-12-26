import { DB } from "../core/database.js";
import { syncRowIntoLiveItems, updateTypingActionButtons } from "../practice/match.js";
import { PROGRESSIVE_FIRST_CONTACT_LEVEL, PROGRESSIVE_LEVELS, SENTENCE_PROGRESSIVE_LEVELS, SESSION_WORD_TRANSITION, grammarPracticeHu, practiceUiText } from "../core/constants.js";
import { adaptiveWordEngineActive, appendAdaptiveDiagnosticEvent, diagnosticSignals, earliestDue, recordAnswer } from "./queue.js";
import { answerNorm, isFullTextAnswerCorrect, isWordRecallAnswerCorrect, splitAlternatives } from "../ui/help.js";
import { runtime } from "../core/state.js";
import { sentenceResult, sentenceTarget, typingClue, typingInput, typingResult } from "../ui/elements.js";
import { keyboardConfig, languageLowerForDeck, targetDisplay } from "../ui/controls.js";
import { submitTypingWordAnswer } from "../practice/typing.js";
import { submitSentenceAnswer, updateSentenceActionButtons } from "../practice/sentences.js";
import { calcMasteredProgressiveDue } from "./schedule.js";
import { syncSentenceContextToGlobal, syncWordAnswerToGlobal } from "../core/lexicon.js";
export { activeElementIsTextInput, bindSlotInputSurface, buildProgressiveChallenge, clearStaleProgressiveRecoveryState, clueHtml, derangeOrBest, escapeHtml, focusPracticeInput, fullTypingSlotsHtml, hasTypedText, isProgressiveAnswerCorrect, isProgressiveWordAnswerCorrect, isTouchPrimaryDevice, levelDotsHtml, maybeAutoSubmitProgressiveSentence, maybeAutoSubmitProgressiveWord, orderNewItems, orderStudyBatch, progressiveFirstContact, progressiveHelpText, progressiveLevelIndex, recordProgressiveAnswer, renderCurrentSentenceProgressiveClue, renderFullTypingSlots, renderInlineMissingKeypad, setAdaptiveGapHintSurface, shuffleArr };

function progressiveFirstContact(item) {
  if (!item || progressiveLevelIndex(item) !== 0) return false;
  const typedAttempts = (item.diagnostic_progressive_attempts | 0) + (item.diagnostic_typing_attempts | 0);
  return typedAttempts === 0;
}
async function clearStaleProgressiveRecoveryState(item) {
  if (!item) return item;
  const hasLegacyState = !!item.progressive_assist_next || !!item.progressive_assist_reason || (item.progressive_wrong_run | 0) > 0 || !!item.progressive_recovery_session;
  if (!hasLegacyState) return item;
  item.progressive_assist_next = false;
  item.progressive_assist_reason = "";
  item.progressive_wrong_run = 0;
  item.progressive_recovery_session = "";
  await DB.update("word_pairs", item);
  syncRowIntoLiveItems(item);
  return item;
}
function clampInt(n, min, max) {
  const v = Number.isFinite(Number(n)) ? Math.trunc(Number(n)) : min;
  return Math.max(min, Math.min(max, v));
}
function progressiveLevelIndex(item) {
  const max = PROGRESSIVE_LEVELS.length - 1;
  if (!item) return 0;
  const stored = item.progressive_level;
  if (stored !== undefined && stored !== null && stored !== "") {
    return clampInt(stored, 0, max);
  }
  // Backwards-compatible fallback for users who already practised in v42:
  // use the existing streak only until the first adaptive answer is saved.
  return clampInt(item.streak || 0, 0, max);
}
function nextProgressiveLevel(currentLevel, correct) {
  const max = PROGRESSIVE_LEVELS.length - 1;
  const cur = clampInt(currentLevel, 0, max);
  return correct ? Math.min(max, cur + 1) : Math.max(0, cur - 1);
}
function progressiveInfo(item) {
  const idx = progressiveLevelIndex(item);
  const wordAdaptive = adaptiveWordEngineActive();
  const levels = wordAdaptive ? PROGRESSIVE_LEVELS : SENTENCE_PROGRESSIVE_LEVELS;
  const storedInfo = {
    index: idx,
    humanLevel: idx + 1,
    maxLevel: levels.length,
    ...levels[idx]
  };
  return wordAdaptive && progressiveFirstContact(item) ? {
    ...storedInfo,
    ...PROGRESSIVE_FIRST_CONTACT_LEVEL
  } : storedInfo;
}
function levelDotsHtml(item) {
  const info = progressiveInfo(item);
  let html = "";
  for (let i = 0; i < info.maxLevel; i++) {
    html += `<i${i < info.humanLevel ? ' class="on"' : ""}></i>`;
  }
  return html;
}
function progressiveHelpText(item, scopeLabel) {
  const info = progressiveInfo(item);
  if (info.assisted) {
    if (grammarPracticeHu()) return "Első találkozás · Írd be a hiányzó betűt.";
    return isTouchPrimaryDevice() ? "First contact · Tap the missing letter." : "First contact · Type the missing letter.";
  }
  if (info.kind === "full") {
    if (grammarPracticeHu()) return isTouchPrimaryDevice() ? "Írd be a teljes német mondatot az alkalmazás billentyűzetével." : "Írd be a teljes német mondatot.";
    return isTouchPrimaryDevice() ? `Enter the full ${scopeLabel} with the app keyboard.` : `Type the full ${scopeLabel}.`;
  }
  return grammarPracticeHu() ? "Írd be sorrendben csak a hiányzó betűket." : isTouchPrimaryDevice() ? "Tap the missing letters in order." : "Type only the missing letters, in order.";
}
function indexRange(start, endExclusive) {
  const out = [];
  for (let i = start; i < endExclusive; i++) out.push(i);
  return out;
}
function distributedIndexSelection(candidates, count, random = Math.random) {
  const remaining = [...new Set(candidates)].map(Number).filter(Number.isFinite);
  const wanted = Math.max(0, Math.min(Math.trunc(count) || 0, remaining.length));
  const picked = [];
  if (!wanted) return picked;

  // Randomise tie-breaking, then repeatedly choose the position furthest
  // from all previous gaps. This avoids unreadable clusters whenever the
  // word supplies enough room, without making every encounter identical.
  for (let i = remaining.length - 1; i > 0; i--) {
    const j = Math.max(0, Math.min(i, Math.floor(random() * (i + 1))));
    [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
  }
  picked.push(remaining.shift());
  while (picked.length < wanted && remaining.length) {
    let bestIndex = 0,
      bestDistance = -1;
    for (let i = 0; i < remaining.length; i++) {
      const distance = Math.min(...picked.map(position => Math.abs(position - remaining[i])));
      if (distance > bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    picked.push(remaining.splice(bestIndex, 1)[0]);
  }
  return picked;
}
function maskLetterRunAdaptive(word, info) {
  const chars = Array.from(String(word || ""));
  const len = chars.length;
  if (len <= 1 || !info || info.kind === "full") return chars.join("");
  let candidates = indexRange(0, len);
  let minVisible = 1;
  let hideCount = 1;
  if (info.kind === "one") {
    // First contact should feel friendly: for 3+ letter words keep first and last visible.
    candidates = len >= 3 ? indexRange(1, len - 1) : indexRange(0, len);
    minVisible = len >= 3 ? 2 : 1;
    hideCount = 1;
  } else if (info.kind === "ratio") {
    const protectedIdx = new Set();
    const usesAdaptiveWordRules = info.protectFirstFrom != null || info.protectLastFrom != null || info.minHidden != null;
    if (usesAdaptiveWordRules) {
      if (len >= (info.protectFirstFrom || Infinity)) protectedIdx.add(0);
      if (len >= (info.protectLastFrom || Infinity)) protectedIdx.add(len - 1);
    } else {
      if (len >= 3) protectedIdx.add(0);
      if (info.keepEdges && len >= 4) protectedIdx.add(len - 1);
    }
    minVisible = Math.max(1, protectedIdx.size);
    candidates = indexRange(0, len).filter(i => !protectedIdx.has(i));
    const minimum = usesAdaptiveWordRules && len >= (info.minHiddenFrom || Infinity) ? info.minHidden || 1 : 1;
    hideCount = Math.max(minimum, Math.round(len * (info.ratio || 0.30)));
  } else if (info.kind === "skeleton") {
    const protectedIdx = new Set([0]);
    if (len >= 7) protectedIdx.add(len - 1);
    minVisible = protectedIdx.size;
    candidates = indexRange(0, len).filter(i => !protectedIdx.has(i));
    hideCount = Math.max(1, Math.round(len * (info.ratio || 0.65)));
  }
  const maxHidden = Math.max(0, len - minVisible);
  hideCount = Math.min(hideCount, maxHidden, candidates.length);
  if (hideCount <= 0) return chars.join("");
  const hidden = new Set(distributedIndexSelection(candidates, hideCount));
  return chars.map((ch, i) => hidden.has(i) ? "_" : ch).join("");
}
function maskTextForProgressiveAnswer(text, itemOrInfo) {
  const info = itemOrInfo && itemOrInfo.kind ? itemOrInfo : progressiveInfo(itemOrInfo);
  if (info.kind === "full") return "";
  return String(text || "").replace(/[\p{L}\p{M}]+/gu, word => maskLetterRunAdaptive(word, info));
}
function buildProgressiveChallenge(text, item) {
  const info = progressiveInfo(item);
  const masked = maskTextForProgressiveAnswer(text, info);
  if (info.kind === "full" || !masked) {
    return {
      info,
      masked: "",
      missing: "",
      full: String(text || "")
    };
  }
  const o = Array.from(String(text || ""));
  const m = Array.from(masked);
  let missing = "";
  for (let i = 0; i < m.length; i++) {
    // Only slots the masker created count; a literal "_" in the source
    // text stays visible and must not be treated as a gap.
    if (m[i] === "_" && o[i] !== "_") missing += o[i];
  }
  return {
    info,
    masked,
    missing,
    full: String(text || "")
  };
}
function clueCharNorm(ch) {
  return answerNorm(ch).replace(/\s+/g, "");
}
function adaptiveGapKind(ch) {
  const source = String(ch || "");
  if (!/\p{L}/u.test(source)) return "";
  const base = source.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return /^[aeiou]/.test(base) ? "vowel" : "consonant";
}
function adaptiveGapHtml(expectedChar) {
  if (adaptiveGapKind(expectedChar) !== "consonant") {
    // Deliberately unchanged: this is the exact original gap markup.
    return `<span class="clue-gap">_</span>`;
  }
  // Same continuous underscore as a vowel; only its opacity differs.
  return `<span class="clue-gap clue-gap-consonant">_</span>`;
}
function setAdaptiveGapHintSurface(el, enabled) {
  if (el) el.classList.toggle("adaptive-gap-hints-surface", !!enabled);
}
function clueHtml(masked, typed, expectedMissing = "", markErrors = false, adaptiveGapHints = false) {
  const m = Array.from(String(masked || ""));
  const t = Array.from(String(typed || "").replace(/\s+/g, ""));
  const e = Array.from(String(expectedMissing || ""));
  let ti = 0,
    gapIndex = 0,
    html = "";
  for (let i = 0; i < m.length; i++) {
    if (m[i] === "_") {
      const expectedChar = e[gapIndex] || "";
      if (ti < t.length) {
        const typedChar = t[ti];
        const wrong = !!(markErrors && expectedChar && clueCharNorm(typedChar) !== clueCharNorm(expectedChar));
        html += `<span class="clue-fill${wrong ? " clue-wrong" : ""}">${escapeHtml(typedChar)}</span>`;
        ti++;
      } else {
        html += adaptiveGapHints ? adaptiveGapHtml(expectedChar) : `<span class="clue-gap">_</span>`;
      }
      gapIndex++;
    } else {
      html += escapeHtml(m[i]);
    }
  }
  return html;
}
function answerLengthGuide(value) {
  return Array.from(String(value || "")).map(ch => /[\p{L}\p{M}\p{N}]/u.test(ch) ? "_" : ch).join("");
}
function buildFullTypingSlotChallenge(value) {
  const full = String(value || "");
  const masked = answerLengthGuide(full);
  const missing = Array.from(full).filter(ch => /[\p{L}\p{M}\p{N}]/u.test(ch)).join("");
  return {
    full,
    masked: masked || "_",
    missing
  };
}
function fullTypingSlotTypedChars(value) {
  return Array.from(String(value || "")).filter(ch => /[\p{L}\p{M}\p{N}]/u.test(ch)).join("");
}
function fullTypingSlotsHtml(expected, typed = "", markErrors = false) {
  const challenge = buildFullTypingSlotChallenge(expected);
  return clueHtml(challenge.masked, fullTypingSlotTypedChars(typed), challenge.missing, markErrors);
}
function renderFullTypingSlots(el, expected, typed = "", markErrors = false) {
  if (!el) return;
  el.classList.add("typing-slot-clue");
  el.classList.remove("empty");
  el.innerHTML = fullTypingSlotsHtml(expected, typed, markErrors);
}
function renderCurrentSentenceProgressiveClue(markErrors = false) {
  if (runtime.sentenceMode !== "progressive" || !runtime.currentSentenceData) return;
  const challenge = runtime.currentSentenceData.progressiveChallenge;
  if (!challenge || !challenge.masked) return;
  runtime.currentSentenceData.showProgressiveErrors = !!markErrors;
  const clue = sentenceTarget ? sentenceTarget.querySelector(".progressive-clue") : null;
  if (clue) {
    clue.innerHTML = clueHtml(challenge.masked, runtime.currentSentenceData.progressiveAnswer || "", challenge.missing || "", !!markErrors, true);
  }
}
function normalizeMissingLetters(v) {
  // Same leniency as full-text answers (case, apostrophes), then strip
  // whitespace: the learner types a bare letter sequence.
  return answerNorm(v).replace(/\s+/g, "");
}
function progressiveMissingCharCount(value) {
  return Array.from(normalizeMissingLetters(value || "")).length;
}
function progressiveMissingIsFilled(challenge, value) {
  if (!challenge || !challenge.masked) return false;
  const expected = progressiveMissingCharCount(challenge.missing || "");
  return expected > 0 && progressiveMissingCharCount(value || "") >= expected;
}
function maybeAutoSubmitProgressiveWord() {
  if (!adaptiveWordEngineActive() || runtime.locked || !runtime.currentTypingWord || !runtime.currentTypingChallenge || !runtime.currentTypingChallenge.masked) return;
  if (!progressiveMissingIsFilled(runtime.currentTypingChallenge, typingInput.value)) return;
  clearTimeout(runtime.wordProgressiveAutoSubmitTimer);
  const typed = typingInput.value;
  runtime.wordProgressiveAutoSubmitTimer = setTimeout(() => {
    if (runtime.locked || !adaptiveWordEngineActive() || !runtime.currentTypingWord || !runtime.currentTypingChallenge || typingInput.value !== typed) return;
    const correct = isProgressiveWordAnswerCorrect(runtime.currentTypingChallenge, typingInput.value, targetDisplay(runtime.currentTypingWord), splitAlternatives(runtime.currentTypingWord.alternatives || runtime.currentTypingWord.alt || ""));
    if (correct) submitTypingWordAnswer(false);else {
      if (runtime.currentTypingChallenge && runtime.currentTypingChallenge.masked && typingClue) {
        typingClue.innerHTML = clueHtml(runtime.currentTypingChallenge.masked, typingInput.value, runtime.currentTypingChallenge.missing || "", true, true);
      }
      runtime.wordAttemptHadError = true;
      typingResult.textContent = "Not quite — use backspace to fix it.";
      updateTypingActionButtons();
    }
  }, 170);
}
function maybeAutoSubmitProgressiveSentence() {
  if (runtime.sentenceMode !== "progressive" || runtime.locked || !runtime.currentSentence || !runtime.currentSentenceData) return;
  const challenge = runtime.currentSentenceData.progressiveChallenge;
  if (!challenge || !challenge.masked) return;
  if (!progressiveMissingIsFilled(challenge, runtime.currentSentenceData.progressiveAnswer || "")) return;
  clearTimeout(runtime.sentenceProgressiveAutoSubmitTimer);
  const typed = runtime.currentSentenceData.progressiveAnswer || "";
  runtime.sentenceProgressiveAutoSubmitTimer = setTimeout(() => {
    if (runtime.locked || runtime.sentenceMode !== "progressive" || !runtime.currentSentence || !runtime.currentSentenceData) return;
    if ((runtime.currentSentenceData.progressiveAnswer || "") !== typed) return;
    const correct = isProgressiveAnswerCorrect(runtime.currentSentenceData.progressiveChallenge, runtime.currentSentenceData.progressiveAnswer || "", runtime.currentSentence.target, splitAlternatives(runtime.currentSentence.alternatives || runtime.currentSentence.alt || ""));
    if (correct) submitSentenceAnswer(false);else {
      runtime.currentSentenceData.showProgressiveErrors = true;
      runtime.currentSentenceData.hadProgressiveError = true;
      renderCurrentSentenceProgressiveClue(true);
      sentenceResult.textContent = "Not quite — use backspace to fix it.";
      updateSentenceActionButtons();
    }
  }, 170);
}
function isProgressiveAnswerCorrect(challenge, typedValue, fullExpected, alternatives = []) {
  if (!challenge || !challenge.masked) {
    return isFullTextAnswerCorrect(fullExpected, typedValue, alternatives);
  }
  if (normalizeMissingLetters(typedValue) === normalizeMissingLetters(challenge.missing)) {
    return true;
  }
  // Safety net: the FULL correct answer is always accepted too.
  return isFullTextAnswerCorrect(fullExpected, typedValue, alternatives);
}
function isProgressiveWordAnswerCorrect(challenge, typedValue, fullExpected, alternatives = []) {
  if (!challenge || !challenge.masked) {
    return isWordRecallAnswerCorrect(fullExpected, typedValue, alternatives);
  }
  if (normalizeMissingLetters(typedValue) === normalizeMissingLetters(challenge.missing)) {
    return true;
  }
  // The learner may also type the whole vocabulary answer. Apply the same
  // formatting-neutral word comparison as normal/full-recall typing.
  return isWordRecallAnswerCorrect(fullExpected, typedValue, alternatives);
}
async function recordProgressiveAnswer(table, itemId, correct, profile, clean = true, evidence = null) {
  const before = await DB.getById(table, itemId);
  const beforeLevel = progressiveLevelIndex(before);
  const wasFirstContact = table === "word_pairs" && progressiveFirstContact(before);
  const adaptiveWasReveal = diagnosticSignals(evidence, correct).some(signal => signal.kind === "solution");
  // Progressive Words must sync only after the final Adaptive level is
  // saved. Otherwise first-contact success can incorrectly look like
  // normal recall to the shared Story/lexeme knowledge store.
  const row = await recordAnswer(table, itemId, correct, profile, evidence, table === "word_pairs");
  if (!row) return null;
  const maxLevel = Math.max(0, PROGRESSIVE_LEVELS.length - 1);
  row.progressive_level = correct && !clean ? beforeLevel : nextProgressiveLevel(beforeLevel, correct);
  // Recovery-session scaffolding is retired. A miss or Reveal changes only
  // the real Adaptive level; legacy recovery fields are cleared whenever
  // the row is touched.
  row.progressive_wrong_run = 0;
  row.progressive_assist_reason = "";
  row.progressive_assist_next = false;
  row.progressive_recovery_session = "";
  if (row[SESSION_WORD_TRANSITION]) row[SESSION_WORD_TRANSITION].afterLevel = progressiveLevelIndex(row);
  if (runtime.guidedPractice) {
    row.guided_attempts = (row.guided_attempts | 0) + 1;
    row.guided_last_answer_at = Date.now();
  }

  // Highest-level full typing is not just recognition: it proves recall.
  // Give it a longer rest immediately, otherwise small decks/combined
  // sessions can keep pulling the same mastered forms back as filler.
  if (correct && clean && beforeLevel >= maxLevel) {
    row.full_recall_at = Date.now();
    if (["memorise", "grammar_recall"].includes(runtime.guidedPractice?.target)) row.guided_full_recall_at = row.full_recall_at;
    const strongRecallDue = calcMasteredProgressiveDue(row.streak, row.difficulty || 1.0, profile);
    row.word_next_due = strongRecallDue;
    row.next_due = table === "word_pairs" ? earliestDue(row.word_next_due, row.article_next_due) : strongRecallDue;
  }
  await DB.update(table, row);
  if (table === "word_pairs") {
    const scheduleMove = row[SESSION_WORD_TRANSITION] || {};
    appendAdaptiveDiagnosticEvent(row, "answer", {
      beforeLevel,
      afterLevel: progressiveLevelIndex(row),
      rawStoredLevel: row.progressive_level ?? null,
      correct: !!correct,
      clean: !!clean,
      assisted: wasFirstContact,
      beforeStreak: scheduleMove.beforeStreak ?? null,
      afterStreak: scheduleMove.afterStreak ?? null,
      beforePressure: scheduleMove.beforePressure ?? null,
      afterPressure: scheduleMove.afterPressure ?? null,
      beforeDue: scheduleMove.beforeDue ?? null,
      afterDue: scheduleMove.afterDue ?? null,
      scheduleReason: scheduleMove.scheduleReason || "",
      rescueQueued: !!row.progressive_assist_next,
      rescueReason: row.progressive_assist_reason || "",
      recoverySession: row.progressive_recovery_session || "",
      reason: adaptiveWasReveal ? "reveal" : correct ? wasFirstContact ? "first-contact-correct-advanced" : clean ? "clean-correct" : "corrected-or-mistap" : "wrong"
    });
  }
  if (table === "word_pairs") await syncWordAnswerToGlobal(row, correct, true);
  if (table === "sentence_pairs") await syncSentenceContextToGlobal(row, correct);
  return row;
}
function hasTypedText(v) {
  return String(v || "").trim().length > 0;
}
function activeElementIsTextInput() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = (el.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
}
function isTouchPrimaryDevice() {
  try {
    return window.matchMedia("(pointer: coarse) and (hover: none)").matches;
  } catch (_) {
    return false;
  }
}
function shouldAutoFocusPracticeInput(el) {
  // Desktop keyboard users should be able to start typing immediately.
  // Touch-first devices should not open the OS keyboard automatically; for
  // missing-letter levels the app shows its own inline keypad instead.
  if (el && el.dataset && el.dataset.inlineKeypad === "1") return false;
  return !isTouchPrimaryDevice();
}
function focusPracticeInput(el) {
  if (!el || !shouldAutoFocusPracticeInput(el)) return;
  try {
    el.focus({
      preventScroll: true
    });
  } catch (_) {
    try {
      el.focus();
    } catch (__) {}
  }
}
function bindSlotInputSurface(surface, input) {
  if (!surface || !input) return;
  input.classList.add("slot-answer-input-hidden");
  surface.classList.add("slot-input-surface");
  const sync = () => surface.classList.toggle("is-input-focused", document.activeElement === input);
  if (surface._slotInputTarget !== input) {
    surface._slotInputTarget = input;
    surface.addEventListener("pointerdown", event => {
      if (event.button != null && event.button !== 0) return;
      event.preventDefault();
      focusPracticeInput(input);
    });
  }
  if (!input.dataset.slotSurfaceBound) {
    input.dataset.slotSurfaceBound = "1";
    input.addEventListener("focus", sync);
    input.addEventListener("blur", sync);
  }
  sync();
}
function shouldUseInlineMissingKeypad(challenge) {
  // Touch devices use the app keyboard as the primary input surface.
  return !!(challenge && isTouchPrimaryDevice() && keyboardConfig().mode === "inline");
}
function desktopLanguageKeypadChars(challenge) {
  if (!challenge || isTouchPrimaryDevice() || keyboardConfig().mode !== "inline") return [];
  const keyboard = keyboardConfig(),
    out = [];
  const add = ch => {
    if (ch && !/[a-z0-9]/i.test(ch) && /[\p{L}\p{M}]/u.test(ch) && !out.includes(ch)) out.push(ch);
  };
  for (const ch of keyboard.rows.flat()) add(ch);
  for (const ch of Object.keys(keyboard.accentSlots || {})) add(ch);
  for (const ch of uniqueCharsFrom(challenge.full, true)) add(ch);
  return out;
}
function setInlineKeypadInputMode(input, enabled) {
  if (!input) return;
  input.readOnly = !!enabled;
  input.classList.toggle("inline-keypad-target", !!enabled);
  if (enabled) {
    input.setAttribute("inputmode", "none");
    input.dataset.inlineKeypad = "1";
    input.setAttribute("aria-readonly", "true");
  } else {
    input.removeAttribute("inputmode");
    delete input.dataset.inlineKeypad;
    input.removeAttribute("aria-readonly");
  }
}
function inlineKeypadPositionMap(keyboard) {
  const pos = new Map();
  keyboard.rows.forEach((row, r) => row.forEach((ch, c) => pos.set(ch, {
    row: r,
    col: c
  })));
  for (const [acc, base] of Object.entries(keyboard.accentSlots || {})) {
    const p = pos.get(base);
    if (p) pos.set(acc, {
      row: p.row,
      col: p.col + 0.5
    });
  }
  return pos;
}
function layoutKeypadRows(chars, keyboard = keyboardConfig()) {
  const rows = keyboard.rows.map(() => []);
  const pos = inlineKeypadPositionMap(keyboard);
  for (const ch of chars) {
    const p = pos.get(ch) || {
      row: Math.max(0, keyboard.rows.length - 1),
      col: 999
    };
    rows[p.row].push({
      ch,
      col: p.col
    });
  }
  return rows.map(row => row.sort((a, b) => a.col - b.col).map(k => k.ch)).filter(row => row.length > 0);
}
function uniqueCharsFrom(text, lettersOnly = true) {
  const out = [];
  Array.from(String(text || "")).forEach(ch => {
    if (lettersOnly && !/[\p{L}\p{M}]/u.test(ch)) return;
    const lower = languageLowerForDeck(ch);
    if (!out.includes(lower)) out.push(lower);
  });
  return out;
}
function inlineKeypadRowsFor(challenge) {
  if (!challenge) return [];
  const keyboard = keyboardConfig();
  if (keyboard.mode !== "inline") return [];
  // FULL configured keyboard, every time, plus any character the current
  // answer needs. Stable layout avoids leaking the answer through keys.
  // Stable layout builds muscle memory and never leaks which letters the
  // answer contains.
  const chars = new Set(keyboard.rows.flat());
  for (const ch of uniqueCharsFrom(challenge.full, true)) chars.add(ch);
  return layoutKeypadRows([...chars], keyboard);
}
function inlineRequiredPunctuationFor(challenge) {
  if (!challenge || challenge.masked) return [];
  const punctuation = new Set(keyboardConfig().punctuation || []);
  return Array.from(String(challenge.full || "")).filter((ch, idx, arr) => punctuation.has(ch) && arr.indexOf(ch) === idx);
}
function renderInlineMissingKeypad(container, input, challenge, onChange) {
  if (!container || !input) return;
  const primary = shouldUseInlineMissingKeypad(challenge);
  const desktopChars = desktopLanguageKeypadChars(challenge);
  const enabled = primary || desktopChars.length > 0;
  const isMissingOnly = !!(challenge && challenge.masked);
  setInlineKeypadInputMode(input, primary);
  input.classList.toggle("inline-keypad-input-hidden", !!(primary && isMissingOnly));
  input.classList.toggle("desktop-masked-input-hidden", !!(isMissingOnly && !isTouchPrimaryDevice()));
  input.classList.toggle("slot-answer-input-hidden", !!challenge);
  container.classList.toggle("desktop-language-keypad", !!(enabled && !primary));
  container.classList.toggle("hidden", !enabled);
  document.documentElement.classList.toggle("keypad-active", !!primary);
  container.innerHTML = "";
  if (!enabled) return;
  const applyValue = value => {
    let next = String(value || "");
    if (isMissingOnly) {
      const limit = Array.from(challenge.missing || "").length;
      const chars = Array.from(next.replace(/\s+/g, ""));
      next = chars.slice(0, limit).join("");
    } else {
      const limit = Math.max(32, Array.from(challenge.full || "").length + 24);
      next = Array.from(next).slice(0, limit).join("");
    }
    input.value = next;
    if (typeof onChange === "function") onChange(input.value);
  };
  const makeKey = (label, action, extraClass = "") => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `inline-keypad-key${extraClass ? " " + extraClass : ""}`;
    btn.textContent = label;
    btn._keyAction = action;
    let activeKey = null;
    const clearPressed = () => {
      activeKey?.classList.remove("is-pressing");
      activeKey = null;
      try {
        btn.blur();
      } catch (_) {}
    };
    const keyAt = e => document.elementFromPoint(e.clientX, e.clientY)?.closest(".inline-keypad-key");
    btn.addEventListener("pointerdown", e => {
      e.preventDefault();
      activeKey = btn;
      activeKey.classList.add("is-pressing");
      try {
        btn.setPointerCapture(e.pointerId);
      } catch (_) {}
    });
    btn.addEventListener("pointermove", e => {
      if (!activeKey) return;
      const next = keyAt(e);
      if (!next || !container.contains(next) || next.disabled || next === activeKey) return;
      activeKey.classList.remove("is-pressing");
      activeKey = next;
      activeKey.classList.add("is-pressing");
    });
    btn.addEventListener("pointerup", e => {
      e.preventDefault();
      const chosen = activeKey;
      clearPressed();
      if (runtime.locked || !chosen) return;
      if (input === typingInput && runtime.wordTypingAwaitingContinue || input !== typingInput && runtime.currentSentenceData && runtime.currentSentenceData.feedbackAwaitingContinue) return;
      chosen._keyAction?.();
    });
    btn.addEventListener("pointercancel", clearPressed);
    btn.addEventListener("click", e => {
      e.preventDefault();
      if (e.detail !== 0) return;
      if (runtime.locked) return;
      if (input === typingInput && runtime.wordTypingAwaitingContinue || input !== typingInput && runtime.currentSentenceData && runtime.currentSentenceData.feedbackAwaitingContinue) return;
      action();
      requestAnimationFrame(clearPressed);
    });
    return btn;
  };
  if (!primary) {
    const row = document.createElement("div");
    row.className = "inline-keypad-row";
    row.style.setProperty("--key-count", String(desktopChars.length));
    const insertAtCaret = ch => {
      const start = Number.isInteger(input.selectionStart) ? input.selectionStart : input.value.length;
      const end = Number.isInteger(input.selectionEnd) ? input.selectionEnd : start;
      applyValue(input.value.slice(0, start) + ch + input.value.slice(end));
      requestAnimationFrame(() => {
        try {
          input.focus({
            preventScroll: true
          });
          input.setSelectionRange(start + ch.length, start + ch.length);
        } catch (_) {}
      });
    };
    desktopChars.forEach(ch => row.appendChild(makeKey(ch, () => insertAtCaret(ch))));
    container.appendChild(row);
    return;
  }
  const letterRows = [];
  const allRows = inlineKeypadRowsFor(challenge);
  const puncRowIdx = !isMissingOnly ? allRows.length - 1 : -1; // punctuation row (full mode) stays as-is
  allRows.forEach((rowChars, idx) => {
    if (!rowChars.length) return;
    const isPunctRow = idx === puncRowIdx && !/\p{L}/u.test(rowChars[0]);
    const row = document.createElement("div");
    row.className = "inline-keypad-row" + (isPunctRow ? " punct-row" : "");
    row.style.setProperty("--key-count", String(rowChars.length));
    rowChars.forEach(ch => {
      const key = makeKey(ch, () => applyValue(input.value + ch));
      // Punctuation keys are narrow and centred, so they never read as a
      // space bar. They stay grouped in the middle rather than stretching.
      if (isPunctRow) key.classList.add("punct-key");
      row.appendChild(key);
    });
    container.appendChild(row);
    if (!isPunctRow) letterRows.push(row);
  });

  // Backspace lives where every phone keyboard puts it: at the RIGHT END
  // of the bottom letter row, double width, visually distinct — not on a
  // separate anonymous bar that is easy to lose track of.
  const backspace = makeKey("⌫", () => applyValue(Array.from(input.value).slice(0, -1).join("")), "backspace-key");
  backspace.setAttribute("aria-label", practiceUiText("Backspace", "Törlés"));
  const lastLetterRow = letterRows.length ? letterRows[letterRows.length - (isMissingOnly ? 1 : allRows.length > 3 ? 2 : 1)] : null;
  if (lastLetterRow) {
    const count = Number(lastLetterRow.style.getPropertyValue("--key-count")) || lastLetterRow.children.length;
    lastLetterRow.style.setProperty("--key-count", String(count + 2));
    lastLetterRow.appendChild(backspace);
  }
  if (!isMissingOnly) {
    const tools = document.createElement("div");
    tools.className = "inline-keypad-row tools-row full-tools-row";
    tools.appendChild(makeKey(practiceUiText("Clear", "Törlés"), () => applyValue(""), "wide clear-key"));
    for (const ch of inlineRequiredPunctuationFor(challenge)) tools.appendChild(makeKey(ch, () => applyValue(input.value + ch)));
    const spaceKey = makeKey("Space", () => applyValue(input.value + " "), "wide space-key");
    spaceKey.innerHTML = "<span>Space</span>";
    spaceKey.setAttribute("aria-label", "Space");
    tools.appendChild(spaceKey);
    tools.style.setProperty("--key-count", String(Math.max(1, tools.children.length)));
    container.appendChild(tools);
  } else if (!lastLetterRow) {
    // Degenerate case (no letter rows): keep backspace reachable.
    const tools = document.createElement("div");
    tools.className = "inline-keypad-row tools-row";
    tools.appendChild(backspace);
    tools.style.setProperty("--key-count", "1");
    container.appendChild(tools);
  }
}
function shuffleArr(array) {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
function csvOrderEnabled() {
  return runtime.newItemOrder === "csv";
}
function byImportOrder(a, b) {
  return (a && a.id || 0) - (b && b.id || 0);
}
function orderNewItems(items) {
  const copy = [...(items || [])];
  return csvOrderEnabled() ? copy.sort(byImportOrder) : shuffleArr(copy);
}
function orderStudyBatch(items) {
  const copy = [...(items || [])];
  return csvOrderEnabled() ? copy : shuffleArr(copy);
}
function derangeOrBest(ids) {
  if (ids.length <= 1) return [...ids];
  const original = [...ids];
  for (let attempt = 0; attempt < 30; attempt++) {
    const s = shuffleArr(ids);
    let same = false;
    for (let i = 0; i < original.length; i++) if (s[i] === original[i]) {
      same = true;
      break;
    }
    if (!same) return s;
  }
  const r = [...ids];
  r.push(r.shift());
  return r;
}
function escapeHtml(text) {
  return String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}
