import { runtime } from "../core/state.js";
import { advanceAfterCorrectWord, continueAfterTypingFeedback, ensureWordQueue, saveWordAnswer, updateScore, updateTypingActionButtons } from "./match.js";
import { statusEl, typingClue, typingHelp, typingInlineKeypad, typingInput, typingLevelDots, typingPrompt, typingResult } from "../ui/elements.js";
import { bindSlotInputSurface, buildProgressiveChallenge, clearStaleProgressiveRecoveryState, clueHtml, focusPracticeInput, hasTypedText, isProgressiveWordAnswerCorrect, isTouchPrimaryDevice, levelDotsHtml, maybeAutoSubmitProgressiveWord, progressiveHelpText, renderFullTypingSlots, renderInlineMissingKeypad, setAdaptiveGapHintSurface } from "../engine/recall.js";
import { hintTextOf, isWordRecallAnswerCorrect, renderTypingLearningTools, splitAlternatives } from "../ui/help.js";
import { adaptiveWordEngineActive, noteAdaptiveLevelLoad, noteWordAnswerForInterleave, scheduleGuidedPhaseCompletion, scheduleWordMistake } from "../engine/queue.js";
import { DB } from "../core/database.js";
import { deckCfg, targetDisplay } from "../ui/controls.js";
import { grammarPracticeHu, practiceUiText } from "../core/constants.js";
export { loadNextTypingWord, setPromptWithHintDot, submitTypingWordAnswer };

function setPromptWithHintDot(el, text, hasHint) {
  // v72: no dot/long-press on prompts. Help is controlled by explicit buttons.
  el.textContent = text;
  el.classList.remove("hint-peek-text");
}
async function loadNextTypingWord() {
  runtime.wordTypingAwaitingContinue = false;
  runtime.wordAttemptHadError = false;
  runtime.usedWordHint=false;
  clearTimeout(runtime.wordProgressiveAutoSubmitTimer);
  await ensureWordQueue(1);
  if (runtime.wordQueue.length === 0) {
    runtime.currentTypingWord = null;
    runtime.currentTypingChallenge = null;
    typingPrompt.textContent = "Done";
    typingHelp.textContent = runtime.guidedPractice ? "Phase complete. Returning to Chapter Study…" : runtime.gateEnabled ? "No cards are available right now. Leave the gate or return later." : "No more due words in this deck. Mastered items are resting.";
    typingResult.textContent = "";
    if (typingClue) {
      typingClue.classList.add("hidden");
      typingClue.classList.remove("full-answer-preview", "empty");
    }
    if (typingInput) typingInput.classList.remove("progressive-full-input", "full-answer-input-hidden", "slot-answer-input-hidden", "desktop-masked-input-hidden", "inline-keypad-input-hidden");
    if (typingClue) typingClue.classList.remove("slot-input-surface", "is-input-focused", "adaptive-gap-hints-surface");
    renderInlineMissingKeypad(typingInlineKeypad, typingInput, null, null);
    runtime.typingHintVisible = false;
    renderTypingLearningTools();
    updateTypingActionButtons();
    scheduleGuidedPhaseCompletion();
    return;
  }
  const queuedTypingWord = runtime.wordQueue.shift();
  runtime.currentTypingWord = queuedTypingWord && queuedTypingWord.id != null ? (await DB.getById("word_pairs", queuedTypingWord.id)) || queuedTypingWord : queuedTypingWord;
  if (adaptiveWordEngineActive()) runtime.currentTypingWord = await clearStaleProgressiveRecoveryState(runtime.currentTypingWord);
  noteAdaptiveLevelLoad(runtime.currentTypingWord, runtime.guidedPractice ? "guided-queue-live-db" : "deck-queue-live-db");
  runtime.typingHintVisible = false;
  setPromptWithHintDot(typingPrompt, runtime.currentTypingWord.english, !!hintTextOf(runtime.currentTypingWord));
  renderTypingLearningTools();
  const isProgressive = adaptiveWordEngineActive();
  // Completed-gate continuation never overrides difficulty. L5 naturally
  // renders as full typing; a lapse to L4/L3/... must immediately change the
  // next challenge to that real stored Adaptive level.
  runtime.currentTypingChallenge = isProgressive ? buildProgressiveChallenge(targetDisplay(runtime.currentTypingWord), runtime.currentTypingWord) : {
    full: targetDisplay(runtime.currentTypingWord),
    masked: "",
    missing: ""
  };
  const hasMask = !!(runtime.currentTypingChallenge && runtime.currentTypingChallenge.masked);
  typingHelp.textContent = isProgressive ? progressiveHelpText(runtime.currentTypingWord, `${deckCfg().targetName} answer`) : deckCfg().typingHelp;
  typingLevelDots.classList.toggle("hidden", !isProgressive);
  if (isProgressive) typingLevelDots.innerHTML = levelDotsHtml(runtime.currentTypingWord);
  typingClue.classList.remove("full-answer-preview", "empty");
  typingClue.classList.toggle("hidden", false);
  setAdaptiveGapHintSurface(typingClue, hasMask);
  if (hasMask) typingClue.innerHTML = clueHtml(runtime.currentTypingChallenge.masked, "", runtime.currentTypingChallenge.missing || "", false, true);else renderFullTypingSlots(typingClue, targetDisplay(runtime.currentTypingWord), "");
  typingInput.classList.toggle("progressive-full-input", !!(isProgressive && runtime.currentTypingChallenge && !hasMask));
  typingInput.classList.remove("full-answer-input-hidden");
  bindSlotInputSurface(typingClue, typingInput);
  typingInput.placeholder = isProgressive ? grammarPracticeHu() ? hasMask ? "Csak a hiányzó betűk" : "Teljes válasz" : hasMask ? "Missing letters only" : isTouchPrimaryDevice() ? "Use app keyboard" : "Full answer" : deckCfg().typingPlaceholder;
  typingInput.value = "";
  renderInlineMissingKeypad(typingInlineKeypad, typingInput, runtime.currentTypingChallenge, value => {
    if (adaptiveWordEngineActive() && runtime.currentTypingChallenge && runtime.currentTypingChallenge.masked) {
      typingClue.innerHTML = clueHtml(runtime.currentTypingChallenge.masked, value, runtime.currentTypingChallenge.missing || "", false, true);
      typingResult.textContent = "";
      maybeAutoSubmitProgressiveWord();
    } else {
      renderFullTypingSlots(typingClue, targetDisplay(runtime.currentTypingWord), value);
      typingResult.textContent = "";
    }
    updateTypingActionButtons();
  });
  typingResult.textContent = "";
  updateTypingActionButtons();
  focusPracticeInput(typingInput);
  statusEl.textContent = runtime.gateContinuationMode ? "Gate complete · continuing adaptive review." : "";
}
function isTypingAnswerCorrect(pair, ans) {
  return isWordRecallAnswerCorrect(targetDisplay(pair), ans, splitAlternatives(pair.alternatives || pair.alt || ""));
}
async function submitTypingWordAnswer(showSolutionOnly = false) {
  if (!runtime.currentTypingWord) return;
  if (runtime.wordTypingAwaitingContinue) {
    await continueAfterTypingFeedback();
    return;
  }
  if (runtime.locked) return;
  if (!showSolutionOnly && !hasTypedText(typingInput && typingInput.value)) {
    updateTypingActionButtons();
    return;
  }
  runtime.locked = true;
  updateTypingActionButtons();
  if (showSolutionOnly) {
    clearTimeout(runtime.wordProgressiveAutoSubmitTimer);
    runtime.wrongCount++;
    updateScore();
    typingResult.textContent = `Solution: ${targetDisplay(runtime.currentTypingWord)}`;
    statusEl.textContent = "";
    await saveWordAnswer(runtime.currentTypingWord.id, false, true, {
      signals: [{
        kind: "solution",
        correct: false
      }],
      fullAttempt: !runtime.currentTypingChallenge?.masked,
      chosen: "reveal",
      expected: targetDisplay(runtime.currentTypingWord)
    });
    noteWordAnswerForInterleave(runtime.currentTypingWord);
    scheduleWordMistake(runtime.currentTypingWord);
    runtime.wordTypingAwaitingContinue = true;
    runtime.locked = false;
    updateTypingActionButtons();
    return;
  }
  const correct = adaptiveWordEngineActive() ? isProgressiveWordAnswerCorrect(runtime.currentTypingChallenge, typingInput.value, targetDisplay(runtime.currentTypingWord), splitAlternatives(runtime.currentTypingWord.alternatives || runtime.currentTypingWord.alt || "")) : isTypingAnswerCorrect(runtime.currentTypingWord, typingInput.value);
  if (correct) {
    typingResult.textContent = "Correct.";
    statusEl.textContent = "";
    try {
      await saveWordAnswer(runtime.currentTypingWord.id, true, !runtime.wordAttemptHadError && !runtime.usedWordHint, {
        signals: [{
          kind: adaptiveWordEngineActive() ? "progressive" : "typing",
          correct: true
        }],
        fullAttempt: !runtime.currentTypingChallenge?.masked,
        independent: !runtime.wordAttemptHadError && !runtime.usedWordHint,
        chosen: typingInput.value,
        expected: targetDisplay(runtime.currentTypingWord)
      });
      noteWordAnswerForInterleave(runtime.currentTypingWord);
    } catch (error) {
      console.error("Could not save the correct word answer", error);
      typingResult.textContent = practiceUiText("Correct, but saving failed. Submit the answer again to retry.", "Helyes, de a mentés nem sikerült. Küldd el újra a választ.");
      runtime.locked = false;
      updateTypingActionButtons();
      return;
    }
    runtime.correctCount++;
    updateScore();
    setTimeout(() => advanceAfterCorrectWord(), 450);
  } else {
    clearTimeout(runtime.wordProgressiveAutoSubmitTimer);
    runtime.wrongCount++;
    updateScore();
    typingResult.textContent = `Wrong. Correct: ${targetDisplay(runtime.currentTypingWord)}`;
    statusEl.textContent = "";
    // Same per-letter feedback as sentence mode: once the answer is
    // submitted wrong, highlight which typed letters are incorrect.
    if (adaptiveWordEngineActive() && runtime.currentTypingChallenge && runtime.currentTypingChallenge.masked) {
      typingClue.innerHTML = clueHtml(runtime.currentTypingChallenge.masked, typingInput.value, runtime.currentTypingChallenge.missing || "", true, true);
    } else {
      renderFullTypingSlots(typingClue, targetDisplay(runtime.currentTypingWord), typingInput.value, true);
    }
    await saveWordAnswer(runtime.currentTypingWord.id, false, true, {
      signals: [{
        kind: adaptiveWordEngineActive() ? "progressive" : "typing",
        correct: false
      }],
      fullAttempt: !runtime.currentTypingChallenge?.masked,
        independent: !runtime.wordAttemptHadError && !runtime.usedWordHint,
        chosen: typingInput.value,
      expected: targetDisplay(runtime.currentTypingWord)
    });
    noteWordAnswerForInterleave(runtime.currentTypingWord);
    scheduleWordMistake(runtime.currentTypingWord);
    runtime.wordTypingAwaitingContinue = true;
    runtime.locked = false;
    updateTypingActionButtons();
  }
}
