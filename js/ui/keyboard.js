import { runtime } from "../core/state.js";
import { checkWordMatch, getCurrentWordPairById, syncMatchSelection } from "../practice/match.js";
import { maybeAutoSubmitCompletedChoice, maybeAutoSubmitCompletedOrder, renderSentence, renderSentenceKeepingScroll, resetSentenceInputs } from "../practice/sentences.js";
import { typingInput } from "./elements.js";
import { focusPracticeInput } from "../engine/recall.js";
export { clearSelections, clearSentenceShortcut, clearWordTypingShortcut, handleChoiceSentenceKeyboard, handleOrderSentenceKeyboard, keyToIndex, practiceShortcutModifier, removeLastOrderWord, selectLeftByIndex, selectRightByIndex };

function keyToIndex(key) {
  if (key >= "1" && key <= "9") return parseInt(key, 10) - 1;
  if (key === "0") return 9;
  return null;
}
function clearSelections() {
  if (runtime.pendingArticlePairId !== null) return;
  runtime.selectedLeft = null;
  runtime.selectedRight = null;
  syncMatchSelection("english", null);
  syncMatchSelection("target", null);
}
function selectLeftByIndex(i) {
  if (i === null || i >= runtime.currentWordRoundPairs.length) return;
  const pair = runtime.currentWordRoundPairs[i];
  if (!pair || runtime.matchedIds.has(pair.id) || runtime.locked || runtime.pendingArticlePairId !== null) return;
  runtime.selectedLeft = runtime.selectedLeft === pair.id ? null : pair.id;
  syncMatchSelection("english", runtime.selectedLeft);
  checkWordMatch();
}
function selectRightByIndex(i) {
  if (i === null || i >= runtime.rightOrder.length) return;
  const pair = getCurrentWordPairById(runtime.rightOrder[i]);
  if (!pair || runtime.matchedIds.has(pair.id) || runtime.locked || runtime.pendingArticlePairId !== null) return;
  runtime.selectedRight = runtime.selectedRight === pair.id ? null : pair.id;
  syncMatchSelection("target", runtime.selectedRight);
  checkWordMatch();
}
function handleChoiceSentenceKeyboard(i) {
  if (!runtime.currentSentenceData || runtime.sentenceMode !== "choice") return;
  if (i >= runtime.currentSentenceData.bankWords.length) return;
  const chosen = runtime.currentSentenceData.bankWords[i];
  runtime.currentSentenceData.choiceAnswers[runtime.activeBlankIndex] = chosen;
  const next = runtime.currentSentenceData.choiceAnswers.findIndex(a => !a);
  if (next >= 0) runtime.activeBlankIndex = next;
  renderSentence();
  maybeAutoSubmitCompletedChoice();
}
function handleOrderSentenceKeyboard(i) {
  if (!runtime.currentSentenceData || runtime.sentenceMode !== "order" || runtime.locked || runtime.currentSentenceData.orderAwaitingContinue) return false;
  const placed = new Set(runtime.currentSentenceData.orderPlaced.map(t => t.uid));
  const available = runtime.currentSentenceData.orderBank.filter(t => !placed.has(t.uid));
  const tok = available[i];
  if (!tok) return false;
  runtime.currentSentenceData.orderPlaced.push(tok);
  runtime.currentSentenceData.orderChecked = false;
  runtime.currentSentenceData.orderAutoSubmitting = false;
  maybeAutoSubmitCompletedOrder();
  return true;
}
function removeLastOrderWord() {
  if (!runtime.currentSentenceData || runtime.sentenceMode !== "order" || runtime.locked || runtime.currentSentenceData.orderAwaitingContinue || !runtime.currentSentenceData.orderPlaced.length) return false;
  runtime.currentSentenceData.orderPlaced.pop();
  runtime.currentSentenceData.orderChecked = false;
  runtime.currentSentenceData.orderAutoSubmitting = false;
  renderSentenceKeepingScroll();
  return true;
}
function practiceShortcutModifier(event) {
  return !!(event && (event.ctrlKey || event.metaKey));
}
function clearWordTypingShortcut() {
  if (!typingInput || runtime.locked || runtime.wordTypingAwaitingContinue) return false;
  typingInput.value = "";
  typingInput.dispatchEvent(new Event("input", {
    bubbles: true
  }));
  focusPracticeInput(typingInput);
  return true;
}
function clearSentenceShortcut() {
  if (!runtime.currentSentenceData || runtime.locked || runtime.currentSentenceData.feedbackAwaitingContinue || runtime.currentSentenceData.orderAwaitingContinue) return false;
  resetSentenceInputs();
  return true;
}
