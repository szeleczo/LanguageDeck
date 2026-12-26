import { DIAGNOSTIC_KINDS, GATE_MASTERY_STREAK, INTAKE_RELEASE_STREAK, MAX_LEARNING_PRESSURE, PROGRESSIVE_LEVELS, nowIso } from "./constants.js";
import { runtime } from "./state.js";
import { activeLearningPoolLimit, adaptiveWordEngineActive, countLearning, flushPracticeWrites, mistakeReturnCount, readAdaptiveDiagnosticEvents, recentLearningOutcomes } from "../engine/queue.js";
import { DB } from "./database.js";
import { ldQuizSafeEnglish } from "../engine/recognition.js";
import { setSupportsStudyMode } from "./catalog.js";
import { isMastered } from "../engine/schedule.js";
import { progressiveFirstContact, progressiveLevelIndex } from "../engine/recall.js";
import { APP_BUILD } from "../config.js";
import { languageName } from "../ui/controls.js";
export { buildPracticeDiagnostics };

function diagnosticInt(row, field) {
  return row && Number.isFinite(+row[field]) ? +row[field] : 0;
}
function diagnosticDueLabel(value) {
  if (!value) return "new";
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return String(value);
  const minutes = Math.round((t - Date.now()) / 60000);
  if (minutes <= 0) return `due ${Math.abs(minutes)} min ago`;
  if (minutes < 120) return `in ${minutes} min`;
  if (minutes < 2880) return `in ${Math.round(minutes / 60)} h`;
  return `in ${Math.round(minutes / 1440)} d`;
}
function diagnosticItemLabel(row) {
  const target = [row.article, row.target].filter(Boolean).join(" ");
  return `${String(row.english || "—").replace(/\s+/g, " ").trim()} → ${target.replace(/\s+/g, " ").trim() || "—"}`;
}
function diagnosticLifetimeWrong(row) {
  return diagnosticInt(row, "diagnostic_total_wrong") || diagnosticInt(row, "times_wrong");
}
function diagnosticPressureLabel(row) {
  const word = Math.max(0, Math.min(MAX_LEARNING_PRESSURE, row.learning_pressure | 0));
  const article = Math.max(0, Math.min(MAX_LEARNING_PRESSURE, row.article_pressure | 0));
  return row.article ? `word ${word}/${MAX_LEARNING_PRESSURE}, article ${article}/${MAX_LEARNING_PRESSURE}` : `word ${word}/${MAX_LEARNING_PRESSURE}`;
}
function readDiagnosticErrors(deck) {
  try {
    const parsed = JSON.parse(localStorage.getItem(`ld_practice_diagnostic_errors_v1:${deck}`) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}
async function buildPracticeDiagnostics() {
  const pendingAtOpen = runtime.practicePendingWrites;
  await flushPracticeWrites();
  const table = runtime.currentGame === "words" ? "word_pairs" : "sentence_pairs";
  let all = await DB.getAll(table, runtime.currentDeck, runtime.currentSetName);
  if (runtime.currentGame === "words") all = all.filter(r => ldQuizSafeEnglish(r.english, false));
  if (runtime.currentSetName === "__all__" && (runtime.currentGame === "grammar" || runtime.currentGame === "sentences")) all = all.filter(r => setSupportsStudyMode(r.set_name, runtime.currentGame, runtime.currentDeck));
  const now = nowIso(),
    seen = all.filter(r => (r.times_seen | 0) > 0);
  const progressMastered = all.filter(r => (r.streak | 0) >= GATE_MASTERY_STREAK).length;
  const stableMastered = all.filter(isMastered).length;
  const totals = seen.reduce((a, r) => {
    a.seen += diagnosticInt(r, "times_seen");
    a.correct += diagnosticInt(r, "times_correct");
    a.wrongLowerBound += diagnosticLifetimeWrong(r);
    for (const kind of DIAGNOSTIC_KINDS) {
      a[`${kind}Attempts`] += diagnosticInt(r, `diagnostic_${kind}_attempts`);
      a[`${kind}Wrong`] += diagnosticInt(r, `diagnostic_${kind}_wrong`);
    }
    return a;
  }, {
    seen: 0,
    correct: 0,
    wrongLowerBound: 0,
    ...Object.fromEntries([...DIAGNOSTIC_KINDS].flatMap(k => [[`${k}Attempts`, 0], [`${k}Wrong`, 0]]))
  });
  const errors = readDiagnosticErrors(runtime.currentDeck).filter(e => runtime.currentSetName === "__all__" || e.set === runtime.currentSetName);
  const adaptiveEvents = readAdaptiveDiagnosticEvents(runtime.currentDeck).filter(e => runtime.currentSetName === "__all__" || e.set === runtime.currentSetName);
  const adaptiveLoads = adaptiveEvents.filter(e => e.event === "load");
  const adaptiveRegressions = adaptiveLoads.filter(e => e.lowerThanPreviousSave);
  const previousAdaptiveAnswer = load => {
    const index = adaptiveEvents.indexOf(load);
    return adaptiveEvents.slice(0, Math.max(0, index)).reverse().find(e => {
      if (e.event !== "answer" || e.id !== load.id || e.set !== load.set) return false;
      if (e.lexeme_id && load.lexeme_id) return e.lexeme_id === load.lexeme_id;
      return e.english === load.english && e.target === load.target;
    }) || null;
  };
  const adaptiveRegressionDetails = adaptiveRegressions.map(load => {
    const previous = previousAdaptiveAnswer(load);
    const crossedRuntime = typeof load.crossedRuntime === "boolean" ? load.crossedRuntime : !!previous?.runtime && previous.runtime !== load.runtime;
    return {
      load,
      previous,
      crossedRuntime
    };
  });
  const adaptiveCrossRuntimeRegressions = adaptiveRegressionDetails.filter(e => e.crossedRuntime);
  const adaptiveDistribution = runtime.currentGame === "words" ? Array.from({
    length: PROGRESSIVE_LEVELS.length
  }, (_, level) => all.filter(r => progressiveLevelIndex(r) === level).length) : [];
  const adaptiveAssistedPending = runtime.currentGame === "words" ? all.filter(r => progressiveFirstContact(r)).length : 0;
  const ranked = [...seen].sort((a, b) => Math.max(b.learning_pressure | 0, b.article_pressure | 0) - Math.max(a.learning_pressure | 0, a.article_pressure | 0) || diagnosticLifetimeWrong(b) - diagnosticLifetimeWrong(a) || (b.times_seen | 0) - (a.times_seen | 0) || (a.id | 0) - (b.id | 0));
  const repeated = [...seen].sort((a, b) => (b.times_seen | 0) - (a.times_seen | 0) || diagnosticLifetimeWrong(b) - diagnosticLifetimeWrong(a)).slice(0, 40);
  const recent = recentLearningOutcomes();
  const recentAccuracy = recent.length ? Math.round(recent.reduce((total, value) => total + value, 0) / recent.length * 100) : null;
  const lines = ["LanguageDeck learning diagnostics", `Build: ${APP_BUILD}`, `Created: ${now}`, `Language: ${runtime.currentDeck} (${languageName(runtime.currentDeck)})`, `Mode: ${runtime.currentGame} / ${runtime.currentGame === "words" ? adaptiveWordEngineActive() ? "progressive" : runtime.wordMode : runtime.sentenceMode}${runtime.gateContinuationMode ? " · completed-gate review" : ""}`, `Set: ${runtime.currentSetName} | scope: ${runtime.practiceScope} | profile: ${runtime.repetitionProfile} | order: ${runtime.newItemOrder}`, `Gate: ${runtime.gateEnabled ? `${runtime.currentGateIndex + 1}/${runtime.totalGates} (size ${runtime.gateSize})` : "whole table"}`, `Learning intake: ${countLearning(all)}/${activeLearningPoolLimit(all)} active slots occupied | requested new ratio: ${Math.round(runtime.newRatio * 100)}% | recent lexical accuracy: ${recentAccuracy == null ? "not enough data" : `${recentAccuracy}% (${recent.length} answers)`}`, `Intake policy: shared in gate and whole-table practice | release after ${INTAKE_RELEASE_STREAK} lexical successes | requested new ratio is a ceiling`, `Session pacing: ${runtime.sessionNewAnswers} new · ${runtime.sessionReviewAnswers} reviews · ${runtime.sessionArticleReturns} article-driven returns`, `Session learning movement: ${runtime.sessionProgressAdvances} advanced · ${runtime.sessionReinforcements} reinforced · ${runtime.sessionMasteryGains} newly mastered · ${runtime.sessionStableGains} newly stable`, `Session score: ${runtime.correctCount} correct, ${runtime.wrongCount} wrong, ${runtime.sessionLoadedIds.size} unique loaded, ${mistakeReturnCount()} targeted returns`, `Writes: ${pendingAtOpen} pending when opened, ${runtime.practiceWriteErrors} errors`, "", "CURRENT DECK SUMMARY", `Rows: ${all.length} total, ${seen.length} encountered, ${all.filter(r => r.next_due == null).length} new, ${all.filter(r => r.next_due != null && r.next_due <= now).length} due, ${progressMastered} mastered on progress strip, ${stableMastered} stable`, `Recorded encounters: ${totals.seen} | correct answers: ${totals.correct} | recorded mistakes: at least ${totals.wrongLowerBound}`, `Match: ${totals.matchAttempts} attempts / ${totals.matchWrong} wrong`, `Articles: ${totals.articleAttempts} attempts / ${totals.articleWrong} wrong`, `Typing: ${totals.typingAttempts} attempts / ${totals.typingWrong} wrong`, `Adaptive typing: ${totals.progressiveAttempts} attempts / ${totals.progressiveWrong} wrong`, `Reveal/solution: ${totals.solutionWrong}`, "", ...(runtime.currentGame === "words" ? ["ADAPTIVE LEVEL SUMMARY", `Current stored/fallback levels: ${adaptiveDistribution.map((count, i) => `L${i + 1} ${count}`).join(" | ")}`, `First-contact cards currently pending: ${adaptiveAssistedPending}`, `Recorded adaptive events since 4.4.3: ${adaptiveEvents.length} | card loads: ${adaptiveLoads.length} | loads below the last recorded saved level: ${adaptiveRegressions.length}`, `Of those lower loads, ${adaptiveCrossRuntimeRegressions.length} happened after an app/runtime restart.`, "", "ADAPTIVE LEVEL REGRESSIONS (newest first, up to 20)", ...(adaptiveRegressionDetails.length ? adaptiveRegressionDetails.slice(-20).reverse().map(({
    load: e,
    previous,
    crossedRuntime
  }) => {
    const label = `${e.english || "—"} → ${[e.article, e.target].filter(Boolean).join(" ") || "—"}`;
    const current = all.find(r => r.id === e.id && r.set_name === e.set && (!e.lexeme_id || !r.lexeme_id || r.lexeme_id === e.lexeme_id));
    const previousLevel = e.previousSavedLevel ?? previous?.afterLevel ?? 0;
    const previousAt = e.previousSavedAt || previous?.at || "—";
    return `${e.at} | ${label} | previous saved L${(+previousLevel || 0) + 1} at ${previousAt} | loaded L${(+e.loadedLevel || 0) + 1} | current DB L${progressiveLevelIndex(current) + 1} | ${crossedRuntime ? "after restart" : "same runtime"} | source ${e.source || "—"}`;
  }) : ["No lower-than-save loads recorded."]), ""] : []), "NOTES", "Error-type counters and the detailed error log start with build 4.3.2. Older mistakes remain in the historical aggregate; therefore the historical mistake total is a lower bound.", "Since build 4.4, word recall and article recall have separate bounded pressure (0–4). A correct word is retained when only its article is wrong; a correct answer clears one pressure point.", "Since build 4.4.1, a lexical error can insert at most two targeted returns, while an article error can insert at most one. The New item ratio is measured against answered cards across the session, not just a prefetched batch.", "Since build 4.4.3, Adaptive card loads and level transitions are recorded. A load-below-save event is direct evidence that a later card load used a lower level than the last saved answer for the same stored row.", "Since build 4.4.4, the report separates same-runtime and after-restart lower loads and lists them near the summary with the current database level.", "", "Since build 4.4.7, normal Adaptive levels hide about 30/45/60/75% before full typing. Since 4.4.9, one wrong answer only lowers the real level; a one-letter guided retry is reserved for Reveal or two consecutive wrong answers and cannot advance the stored level.", "Since build 4.4.10, a lexical lapse halves the SRS streak instead of erasing it. Since build 4.4.12, practice errors never become Story explicit-unknown events; a genuine Story tap causes one gradual level/streak demotion and immediate review instead of a full reset.", "Since build 4.4.14, the one-letter card is reserved for FIRST CONTACT: a word you have never typed before, still at level 1. Reveal and repeated wrong answers are ordinary mistakes and only lower the real level by one step.", "Version 5: active practice excludes archived courses. Recognition is not active recall.", "MOST MISSED ITEMS (up to 60)"];
  for (const r of ranked.slice(0, 60)) lines.push(`${diagnosticItemLabel(r)} | encountered ${r.times_seen | 0} | right ${r.times_correct | 0} | mistakes≥${diagnosticLifetimeWrong(r)} | match ${diagnosticInt(r, "diagnostic_match_wrong")}/${diagnosticInt(r, "diagnostic_match_attempts")} | article ${diagnosticInt(r, "diagnostic_article_wrong")}/${diagnosticInt(r, "diagnostic_article_attempts")} | typing ${diagnosticInt(r, "diagnostic_typing_wrong") + diagnosticInt(r, "diagnostic_progressive_wrong")}/${diagnosticInt(r, "diagnostic_typing_attempts") + diagnosticInt(r, "diagnostic_progressive_attempts")} | adaptive L${progressiveLevelIndex(r) + 1}/${PROGRESSIVE_LEVELS.length}${r.progressive_level == null ? " (streak fallback)" : " (stored)"}${progressiveFirstContact(r) ? `, first contact` : ""} | streak ${r.streak | 0} | pressure ${diagnosticPressureLabel(r)} | ${diagnosticDueLabel(r.next_due)}`);
  lines.push("", "MOST REPEATED ITEMS (up to 40)");
  for (const r of repeated) lines.push(`${diagnosticItemLabel(r)} | encountered ${r.times_seen | 0} | right ${r.times_correct | 0} | mistakes≥${diagnosticLifetimeWrong(r)} | streak ${r.streak | 0} | pressure ${diagnosticPressureLabel(r)} | last ${r.last_seen || "—"} | ${diagnosticDueLabel(r.next_due)}`);
  lines.push("", "RECENT EXACT ERRORS (newest first, up to 60)");
  if (!errors.length) lines.push("No typed error events have been recorded yet.");
  for (const e of errors.slice(-60).reverse()) lines.push(`${e.at} | ${(e.kinds || []).join("+") || "answer"} | ${e.english || "—"} → ${[e.article, e.target].filter(Boolean).join(" ") || "—"} | chose: ${e.chosen || "—"} | expected: ${e.expected || "—"} | ${e.mode}/${e.variant} | ${e.set}`);
  if (runtime.currentGame === "words") {
    lines.push("", "RECENT ADAPTIVE LEVEL EVENTS (newest first, up to 80)");
    if (!adaptiveEvents.length) lines.push("No Adaptive level events have been recorded yet. Practise in Adaptive Words mode, then reopen diagnostics.");
    for (const e of adaptiveEvents.slice(-80).reverse()) {
      const label = `${e.english || "—"} → ${[e.article, e.target].filter(Boolean).join(" ") || "—"}`;
      if (e.event === "answer") lines.push(`${e.at} | answer | ${label} | Adaptive L${(+e.beforeLevel || 0) + 1} → L${(+e.afterLevel || 0) + 1}/${PROGRESSIVE_LEVELS.length} | SRS ${e.beforeStreak ?? "—"} → ${e.afterStreak ?? "—"} | pressure ${e.beforePressure ?? "—"} → ${e.afterPressure ?? "—"} | due ${e.beforeDue || "new"} → ${e.afterDue || "new"} | ${e.scheduleReason || "—"} · ${e.reason || "—"}${e.assisted ? " | first contact" : ""} | runtime ${e.runtime || "—"} | ${e.set}`);else if (e.event === "shared-unknown") lines.push(`${e.at} | Story uncertainty | ${label} | Adaptive L${(+e.beforeLevel || 0) + 1} → L${(+e.afterLevel || 0) + 1}/${PROGRESSIVE_LEVELS.length} | SRS ${e.beforeStreak ?? "—"} → ${e.afterStreak ?? "—"} | source ${e.source || "—"} | explicit unknown ${e.explicitUnknownAt || "—"} | runtime ${e.runtime || "—"} | ${e.set}`);else lines.push(`${e.at} | load | ${label} | loaded L${(+e.loadedLevel || 0) + 1}/${PROGRESSIVE_LEVELS.length}${e.assisted ? ` (first contact)` : ""} | raw stored: ${e.rawStoredLevel == null ? "none" : `L${(+e.rawStoredLevel || 0) + 1}`} | previous saved: ${e.previousSavedLevel == null ? "none" : `L${(+e.previousSavedLevel || 0) + 1}`} | lower: ${e.lowerThanPreviousSave ? "YES" : "no"} | ${e.crossedRuntime ? "after restart" : "same runtime"} | source ${e.source || "—"} | runtime ${e.runtime || "—"} | ${e.set}`);
    }
  }
  return lines.join("\n");
}
