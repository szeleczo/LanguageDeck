import { runtime } from "../core/state.js";
import { sentenceEnglish, sentenceExplainBtn, sentenceExplanationPanel, sentenceHintBtn, sentenceHintPanel, sentenceLearningTools, typingHintBtn, typingHintPanel, typingLearningTools, typingPrompt } from "./elements.js";
import { normTxt, parseOptionalBool } from "../engine/schedule.js";
import { articleOf, deckCfg } from "./controls.js";
export { answerNorm, explanationTextOf, hintTextOf, isFullTextAnswerCorrect, isWordRecallAnswerCorrect, optionalRecallPunctuationNorm, renderSentenceLearningTools, renderTypingLearningTools, shouldPromptArticle, showSentenceExplanationAfterFeedback, splitAlternatives };

function cleanLearningText(v) {
  return String(v || "").replace(/\s+/g, " ").trim();
}
function cleanExplanationText(v) {
  return String(v || "").replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
function isProvenanceNote(text) {
  return /^(from |generated |imported |source:|article practice|plural practice)/i.test(text || "");
}
function hintTextOf(pair) {
  if (!pair) return "";
  const hint = cleanLearningText(pair.hint);
  if (hint) return hint;
  const note = cleanLearningText(pair.note);
  if (!note || isProvenanceNote(note)) return "";
  return note;
}
function explanationTextOf(pair) {
  if (!pair) return "";
  return cleanExplanationText(pair.explanation || pair.explain || pair.why || pair.grammar_explanation || pair.long_hint);
}
function renderTypingLearningTools() {
  const hint = hintTextOf(runtime.currentTypingWord);
  if (typingPrompt) typingPrompt.classList.toggle("has-help", !!hint);
  if (!typingLearningTools || !typingHintBtn || !typingHintPanel) return;
  typingLearningTools.classList.toggle("hidden", !hint);
  typingHintBtn.classList.toggle("hidden", !hint);
  typingHintBtn.classList.toggle("active", !!(hint && runtime.typingHintVisible));
  typingHintPanel.textContent = hint || "";
  typingHintPanel.classList.toggle("hidden", !(hint && runtime.typingHintVisible));
}
function renderSentenceLearningTools() {
  const hint = hintTextOf(runtime.currentSentence);
  const explanation = explanationTextOf(runtime.currentSentence);
  const showHint = !!(runtime.currentSentenceData && runtime.currentSentenceData.showHint);
  const showExplanation = !!(runtime.currentSentenceData && runtime.currentSentenceData.showExplanation);
  if (sentenceEnglish) sentenceEnglish.classList.toggle("has-help", !!(hint || explanation));
  if (!sentenceLearningTools || !sentenceHintBtn || !sentenceExplainBtn || !sentenceHintPanel || !sentenceExplanationPanel) return;
  sentenceLearningTools.classList.toggle("hidden", !(hint || explanation));
  sentenceHintBtn.classList.toggle("hidden", !hint);
  sentenceHintBtn.classList.toggle("active", !!(hint && showHint));
  sentenceExplainBtn.classList.toggle("hidden", !explanation);
  sentenceExplainBtn.classList.toggle("active", !!(explanation && showExplanation));
  sentenceHintPanel.textContent = hint || "";
  sentenceHintPanel.classList.toggle("hidden", !(hint && showHint));
  sentenceExplanationPanel.textContent = explanation || "";
  sentenceExplanationPanel.classList.toggle("hidden", !(explanation && showExplanation));
}
function showSentenceExplanationAfterFeedback() {
  if (!runtime.currentSentenceData) return;
  if (explanationTextOf(runtime.currentSentence)) runtime.currentSentenceData.showExplanation = true;else if (hintTextOf(runtime.currentSentence)) runtime.currentSentenceData.showHint = true;
  renderSentenceLearningTools();
}
function cardTypeOf(pair) {
  return normTxt(pair.type || pair.part_of_speech || pair.kind || "");
}
function shouldPromptArticle(pair) {
  if (!deckCfg().useArticles) return false;
  if (!articleOf(pair)) return false;
  const explicit = parseOptionalBool(pair.article_prompt);
  if (explicit !== null) return explicit;

  // Backwards-compatible default: old German CSVs with article columns still
  // ask der/die/das. New richer decks can set type=phrase/expression/chunk
  // or article_prompt=false when the noun article is only metadata.
  const t = cardTypeOf(pair);
  if (["phrase", "expression", "chunk", "sentence", "idiom"].includes(t)) return false;
  return true;
}
function splitAlternatives(v) {
  return String(v || "").split("|").map(x => x.trim()).filter(Boolean);
}
function answerNorm(v) {
  return normTxt(v).normalize("NFC")
  // Case should never be a source of friction in typing practice.
  // Some mobile keyboards auto-capitalise even when asked not to.
  .toLocaleLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+([,.!?;:])/g, "$1").replace(/([¿¡])\s+/g, "$1").trim();
}
function stripTerminalPunctuation(v) {
  return String(v || "").replace(/[.!?]+$/u, "").trim();
}
function optionalRecallPunctuationNorm(v) {
  return answerNorm(v)
  // Spaced dashes separate forms in paradigms (sie – sie – ihr). They
  // are presentation punctuation, so the in-app keyboard need not type
  // them. Word-internal hyphens such as E-Mail remain significant.
  .replace(/\s+[\-‐‑‒–—―−]+\s+/gu, " ").replace(/[,\.!?;:]+/gu, "").replace(/\s+/g, " ").trim();
}
function isFullTextAnswerCorrect(expected, given, alternatives = []) {
  const g = answerNorm(given);
  const accepted = [expected, ...alternatives].map(a => answerNorm(a));
  if (accepted.includes(g)) return true;
  if (accepted.map(stripTerminalPunctuation).includes(stripTerminalPunctuation(g))) return true;
  const optional = optionalRecallPunctuationNorm(g);
  return accepted.map(optionalRecallPunctuationNorm).includes(optional);
}
function compactWordRecallNorm(v) {
  return optionalRecallPunctuationNorm(v).replace(/[^\p{L}\p{M}\p{N}]+/gu, "").trim();
}
function isWordRecallAnswerCorrect(expected, given, alternatives = []) {
  if (isFullTextAnswerCorrect(expected, given, alternatives)) return true;
  const g = compactWordRecallNorm(given);
  if (!g) return false;
  return [expected, ...alternatives].map(compactWordRecallNorm).includes(g);
}
