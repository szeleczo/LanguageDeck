import { calcNextDue, calcWrongDue, isMastered, isRestingMasteredProgressive, lapsedStreak, masteredReviewsRemainingToday, noteMasteredReviewServed } from "./schedule.js";
import { orderNewItems, orderStudyBatch, progressiveFirstContact, progressiveLevelIndex } from "./recall.js";
import { ACTIVE_POOL_LIMITS, ADAPTIVE_DIAGNOSTIC_EVENT_LIMIT, DIAGNOSTIC_EVENT_LIMIT, DIAGNOSTIC_KINDS, GATE_MASTERY_STREAK, GATE_UNLOCK_RATIO, INTAKE_RELEASE_STREAK, LEARNING_ACCURACY_WINDOW, MASTERED_REVIEW_SLOTS_PER_BATCH, MASTERY_STREAK, MAX_LEARNING_PRESSURE, PRACTICE_RUNTIME_ID, SESSION_ARTICLE_MAX_RETURNS, SESSION_MISTAKE_MAX_RETURNS, SESSION_WORD_TRANSITION, WORD_MIN_INTERLEAVE_ANSWERS, nowIso } from "../core/constants.js";
import { runtime } from "../core/state.js";
import { guidedRowDone, guidedRowHasEvidence } from "../core/import.js";
import { progressTimestamp } from "../core/progress.js";
import { dispatchPracticeState, hasArticle, refreshGateInfo, updateGameUI } from "../ui/controls.js";
import { DB } from "../core/database.js";
import { syncWordAnswerToGlobal, syncWordRowsWithGlobal } from "../core/lexicon.js";
import { ldQuizSafeEnglish, ldRecognitionMode } from "./recognition.js";
import { setSupportsStudyMode } from "../core/catalog.js";
import { loadRecognition, recognitionActive, resetRecognition } from "../practice/choices.js";
import { loadWords } from "../practice/match.js";
import { loadSentences } from "../practice/sentences.js";
import { checkEmptyState } from "../practice/session.js";
export { activeLearningPoolLimit, adaptiveWordEngineActive, appendAdaptiveDiagnosticEvent, computeProgress, countLearning, diagnosticSignals, earliestDue, fetchGateRows, fetchSentenceItems, fetchWordItems, flushPracticeWrites, loadCurrentGame, mistakeReturnCount, noteAdaptiveLevelLoad, noteSessionLearningMovement, noteWordAnswerForInterleave, queuePracticeWrite, readAdaptiveDiagnosticEvents, recentLearningOutcomes, recordAnswer, releaseDeferredWordReturns, resetSessionMistakes, resetSessionPacing, scheduleArticleMistake, scheduleGuidedPhaseCompletion, scheduleSentenceMistake, scheduleWordMistake, selectStudyItems, wordInterleaveBlocked };

function gateBounds(gateIndex, gateSize) {
  return [gateIndex * gateSize, gateSize];
}
function fetchGateRows(rows, gateIndex, gateSize) {
  const [start, limit] = gateBounds(gateIndex, gateSize);
  return rows.slice(start, start + limit);
}
function getRowsForScope(rows, gateEnabled, gateIndex, gateSize) {
  if (gateEnabled) return fetchGateRows(rows, gateIndex, gateSize);
  return rows;
}
function knowledgeDepthStage(row) {
  if (!row || (row.times_seen | 0) === 0 && row.next_due == null) return 0;
  if ((row.times_correct | 0) === 0) return 1;
  if (isMastered(row) || (+row.full_recall_at > progressTimestamp(row.last_wrong) && (row.streak | 0) > 0)) return 5;
  const adaptive = row.progressive_level == null ? 0 : progressiveLevelIndex(row);
  if ((row.streak | 0) >= 3 || adaptive >= 3) return 4;
  if ((row.streak | 0) >= GATE_MASTERY_STREAK || adaptive >= 2) return 3;
  return 2;
}
function computeProgress(rows) {
  const total = rows.length;
  if (total === 0) return {
    total: 0,
    mastered: 0,
    stable: 0,
    recall: 0,
    learned: 0,
    learning: 0,
    met: 0,
    new: 0,
    due: 0,
    percent: 0,
    depthPercent: 0,
    is_complete: false
  };
  const now = nowIso();
  const stages = [0, 0, 0, 0, 0, 0],
    weights = [0, .12, .32, .55, .78, 1];
  let mastered = 0,
    stable = 0,
    n = 0,
    due = 0,
    depth = 0;
  for (const r of rows) {
    if ((r.streak | 0) >= GATE_MASTERY_STREAK) mastered++;
    if (isMastered(r)) stable++;
    if (r.next_due == null) n++;else if (r.next_due <= now) due++;
    const stage = knowledgeDepthStage(r);
    stages[stage]++;
    depth += weights[stage];
  }
  return {
    total,
    mastered,
    stable: stages[5],
    recall: stages[4],
    learned: stages[3],
    learning: stages[2],
    met: stages[1],
    new: stages[0],
    due,
    percent: Math.round(mastered / total * 100),
    depthPercent: Math.round(depth / total * 100),
    is_complete: mastered / total >= GATE_UNLOCK_RATIO
  };
}
function learningAccuracyKey(deck = runtime.currentDeck, setName = runtime.currentSetName) {
  return `ld-learning-accuracy-v2:${deck}:${setName}`;
}
function recentLearningOutcomes(deck = runtime.currentDeck, setName = runtime.currentSetName) {
  try {
    const raw = JSON.parse(localStorage.getItem(learningAccuracyKey(deck, setName)) || "[]");
    return Array.isArray(raw) ? raw.filter(x => x === 0 || x === 1).slice(-LEARNING_ACCURACY_WINDOW) : [];
  } catch (_) {
    return [];
  }
}
function recordRecentLearningOutcome(row, correct) {
  if (!row || row.deck !== runtime.currentDeck || row.set_name !== runtime.currentSetName) return;
  const values = recentLearningOutcomes(row.deck, row.set_name);
  values.push(correct ? 1 : 0);
  try {
    localStorage.setItem(learningAccuracyKey(row.deck, row.set_name), JSON.stringify(values.slice(-LEARNING_ACCURACY_WINDOW)));
  } catch (_) {}
}
function activeLearningPoolLimit(rows) {
  const outcomes = recentLearningOutcomes();
  let limit = ACTIVE_POOL_LIMITS.steady;
  if (outcomes.length < 8) limit = ACTIVE_POOL_LIMITS.steady;else {
    const accuracy = outcomes.reduce((sum, value) => sum + value, 0) / outcomes.length;
    if (accuracy < 0.65) limit = ACTIVE_POOL_LIMITS.struggling;else if (accuracy > 0.85) limit = ACTIVE_POOL_LIMITS.strong;
  }
  // Match needs enough distinct active items to fill the chosen board.
  return Math.max(limit, runtime.currentGame === "words" && runtime.wordMode === "match" ? runtime.visibleCount : 1);
}
function countLearning(rows) {
  let n = 0;
  for (const r of rows) {
    if (r.next_due != null && (r.streak | 0) < INTAKE_RELEASE_STREAK) n++;
  }
  return n;
}
function balancedNewItemTarget(requestedTarget, activeBudget, noReviewMaterial, answeredCount, bootstrapSize, availableNew) {
  const requested = Math.max(0, requestedTarget | 0);
  const budget = Math.max(0, activeBudget | 0);
  const available = Math.max(0, availableNew | 0);
  let target = Math.min(requested, budget, available);
  if (noReviewMaterial && answeredCount === 0) {
    target = Math.max(target, Math.min(Math.max(0, bootstrapSize | 0), budget, available));
  }
  return target;
}
function selectStudyItems(rows, limit, newRatio, practiceScope, throttleNew = false, learningScopeRows = null) {
  let pool = rows;
  if (practiceScope === "wrong") pool = pool.filter(r => (r.learning_pressure | 0) > 0 || (r.article_pressure | 0) > 0);
  if (runtime.guidedPractice && runtime.currentSetName === runtime.guidedPractice.setName) {
    const guidedRows = learningScopeRows || pool;
    let remaining = pool.filter(r => !guidedRowDone(r, runtime.guidedPractice, guidedRows));
    remaining.sort(runtime.guidedPractice.sequence ? (a, b) => (a.id || 0) - (b.id || 0) : (a, b) => guidedRowHasEvidence(a) - guidedRowHasEvidence(b) || (a.guided_attempts | 0) - (b.guided_attempts | 0) || (a.guided_last_answer_at || 0) - (b.guided_last_answer_at || 0) || (b.learning_pressure | 0) - (a.learning_pressure | 0) || (a.id || 0) - (b.id || 0));
    return remaining.slice(0, limit);
  }
  const now = nowIso(),
    nowMs = Date.now();
  const dueStamp = value => progressTimestamp(value);
  // Mastered items are held out of the main pools entirely; they return
  // only via the small daily quota below. This is the fix for "mastered
  // words keep flooding back": once mastered, an item can no longer win a
  // normal due slot, whatever its next_due says.
  const due = [];
  const fresh = [];
  const future = [];
  const masteredDue = [];
  let masteredTotal = 0;
  for (const r of pool) {
    if (isMastered(r)) masteredTotal++;
    if (r.next_due == null) {
      fresh.push(r);
      continue;
    }
    const dueAt = dueStamp(r.next_due);
    const isDue = dueAt > 0 && dueAt <= nowMs;
    if (isMastered(r)) {
      if (isDue) masteredDue.push(r);
      continue;
    }
    if (isDue) due.push(r);else future.push(r);
  }
  due.sort((a, b) => -Math.max(a.learning_pressure | 0, a.article_pressure | 0) + Math.max(b.learning_pressure | 0, b.article_pressure | 0) || dueStamp(a.next_due) - dueStamp(b.next_due) || a.id - b.id);
  future.sort((a, b) => dueStamp(a.next_due) - dueStamp(b.next_due) || a.id - b.id);
  // Oldest-due mastered items first, so reviews cycle rather than repeat.
  masteredDue.sort((a, b) => dueStamp(a.next_due) - dueStamp(b.next_due) || a.id - b.id);
  const newItems = orderNewItems(fresh);

  // How many mastered reviews may this batch include: bounded by the
  // per-batch cap and by what remains of today's quota — and the daily
  // quota itself scales with the size of the mastered pool (see
  // masteredDailyQuota), so a 30-item deck and a 3000-item deck both get
  // a sensible cadence.
  // NOTE: selection does NOT consume the quota; it is spent in
  // recordAnswer when the learner actually answers the item.
  function takeMasteredReviews(maxSlots) {
    const budget = Math.min(maxSlots, MASTERED_REVIEW_SLOTS_PER_BATCH, masteredReviewsRemainingToday(masteredTotal), masteredDue.length);
    if (budget <= 0) return [];
    return masteredDue.slice(0, budget);
  }
  if (practiceScope === "wrong") {
    let selected = due.slice(0, limit);
    if (selected.length < limit) {
      const seen = new Set(selected.map(x => x.id));
      for (const it of future) {
        if (isRestingMasteredProgressive(it, now)) continue;
        if (!seen.has(it.id)) {
          selected.push(it);
          seen.add(it.id);
        }
        if (selected.length >= limit) break;
      }
    }
    return selected.slice(0, limit);
  }
  let newTarget = runtime.currentGame === "words" && !runtime.guidedPractice ? sessionPacingNewTarget(limit, newRatio) : Math.round(limit * newRatio);

  // New-intake throttle (gate AND whole-table modes): the learning pool
  // caps how many unseen items may enter. NOTE: `rows` (the full scope),
  // not `pool`, is used so session filtering cannot hide learning load.
  let newBudget = Infinity;
  if (throttleNew) {
    // CRITICAL: count learning items on the FULL scope, not on the
    // session-filtered rows. Items practiced this session live in
    // sessionLoadedIds and are missing from `rows` — counting there
    // reported 0 learning after the first pass, so the intake throttle
    // silently opened and the session became an endless stream of new
    // sentences with no reviews (fixed only by an app restart).
    newBudget = Math.max(0, activeLearningPoolLimit(learningScopeRows || rows) - countLearning(learningScopeRows || rows));
    // A completely fresh scope needs enough distinct cards to start. This
    // one-time bootstrap is the only permitted overshoot; subsequent
    // batches repay it through reviews before admitting more new words.
    const noReviewMaterial = due.length === 0 && future.length === 0 && masteredDue.length === 0;
    const bootstrap = runtime.wordMode === "match" ? runtime.visibleCount : 6;
    newTarget = balancedNewItemTarget(newTarget, newBudget, noReviewMaterial, runtime.sessionNewAnswers + runtime.sessionReviewAnswers, bootstrap, newItems.length);
  }
  const dueTarget = Math.max(0, limit - newTarget);
  let selected = due.slice(0, dueTarget);
  const remDue = due.slice(dueTarget);
  selected = selected.concat(newItems.slice(0, newTarget));
  let newUsed = Math.min(newTarget, newItems.length);
  const remNew = newItems.slice(newTarget);

  // A couple of mastered reviews may ride along in each batch — as spaced
  // checks, not as filler that displaces active learning. Taken from the
  // daily quota so they can never dominate.
  const masteredPicks = takeMasteredReviews(limit - selected.length);
  selected = selected.concat(masteredPicks);
  if (selected.length < limit) {
    const seen = new Set(selected.map(x => x.id));
    // Backfill priority: overflow due items first, then ahead-of-schedule
    // reviews (future). New items come LAST and only within the remaining
    // budget — previously remNew was preferred over future, which flooded
    // the session with new words exactly when reviews were scarce.
    // Mastered items are NEVER pulled in as backfill (only via the quota
    // above), so they cannot crowd out weaker items.
    for (const it of [...remDue, ...future]) {
      if (isMastered(it) || isRestingMasteredProgressive(it, now)) continue;
      if (!seen.has(it.id)) {
        selected.push(it);
        seen.add(it.id);
      }
      if (selected.length >= limit) break;
    }
    // Do not fill spare queue capacity with extra unseen words. The New
    // item setting is a ceiling, not a request to exhaust the gate. A
    // shorter rolling queue is intentional and will be refilled after
    // the learner's answers update the active set.
    if (!throttleNew) for (const it of remNew) {
      if (selected.length >= limit) break;
      if (!seen.has(it.id)) {
        selected.push(it);
        seen.add(it.id);
        newUsed++;
      }
    }
  }
  return orderStudyBatch(selected).slice(0, limit);
}
function adaptiveDiagnosticKey(deck = runtime.currentDeck) {
  return `ld_practice_adaptive_events_v1:${deck}`;
}
function readAdaptiveDiagnosticEvents(deck = runtime.currentDeck) {
  try {
    const parsed = JSON.parse(localStorage.getItem(adaptiveDiagnosticKey(deck)) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}
function appendAdaptiveDiagnosticEvent(row, event, details = {}) {
  if (!row) return;
  try {
    const events = readAdaptiveDiagnosticEvents(row.deck || runtime.currentDeck);
    events.push({
      at: nowIso(),
      runtime: PRACTICE_RUNTIME_ID,
      event,
      id: row.id ?? null,
      lexeme_id: String(row.lexeme_id || ""),
      set: String(row.set_name || runtime.currentSetName || "default"),
      english: String(row.english || ""),
      target: String(row.target || ""),
      article: String(row.article || ""),
      ...details
    });
    localStorage.setItem(adaptiveDiagnosticKey(row.deck || runtime.currentDeck), JSON.stringify(events.slice(-ADAPTIVE_DIAGNOSTIC_EVENT_LIMIT)));
  } catch (_) {}
}
function noteAdaptiveLevelLoad(row, source = "queue") {
  if (!row || !adaptiveWordEngineActive()) return;
  const events = readAdaptiveDiagnosticEvents(row.deck || runtime.currentDeck);
  const sameCard = e => {
    if (e.event !== "answer" || e.id !== row.id || e.set !== row.set_name) return false;
    const rowLexeme = String(row.lexeme_id || ""),
      eventLexeme = String(e.lexeme_id || "");
    if (rowLexeme && eventLexeme) return rowLexeme === eventLexeme;
    return String(e.english || "") === String(row.english || "") && String(e.target || "") === String(row.target || "");
  };
  const previous = [...events].reverse().find(sameCard);
  const loadedLevel = progressiveLevelIndex(row);
  appendAdaptiveDiagnosticEvent(row, "load", {
    source,
    loadedLevel,
    rawStoredLevel: row.progressive_level ?? null,
    assisted: progressiveFirstContact(row),
    assistReason: progressiveFirstContact(row) ? "first-contact" : "",
    previousSavedLevel: Number.isFinite(+previous?.afterLevel) ? +previous.afterLevel : null,
    previousSavedAt: previous?.at || null,
    previousSavedRuntime: previous?.runtime || null,
    crossedRuntime: !!previous?.runtime && previous.runtime !== PRACTICE_RUNTIME_ID,
    lowerThanPreviousSave: Number.isFinite(+previous?.afterLevel) && loadedLevel < +previous.afterLevel
  });
}
function diagnosticSignals(evidence, correct) {
  const raw = Array.isArray(evidence?.signals) && evidence.signals.length ? evidence.signals : [{
    kind: evidence?.kind || "answer",
    correct
  }];
  return raw.map(signal => ({
    kind: String(signal?.kind || "answer").toLowerCase(),
    correct: signal?.correct !== false
  }));
}
function noteDiagnosticCounters(row, evidence, correct) {
  if (!row) return;
  if (row.diagnostic_total_wrong == null) row.diagnostic_total_wrong = row.times_wrong | 0;
  const signals = diagnosticSignals(evidence, correct);
  if (signals.some(signal => !signal.correct)) row.diagnostic_total_wrong = (row.diagnostic_total_wrong | 0) + 1;
  if (!row.diagnostic_tracking_since) row.diagnostic_tracking_since = nowIso();
  for (const signal of signals) {
    if (!DIAGNOSTIC_KINDS.has(signal.kind)) continue;
    const attempts = `diagnostic_${signal.kind}_attempts`;
    const wrong = `diagnostic_${signal.kind}_wrong`;
    row[attempts] = (row[attempts] | 0) + 1;
    if (!signal.correct) row[wrong] = (row[wrong] | 0) + 1;
  }
}
function appendDiagnosticError(row, table, evidence, correct) {
  const wrongSignals = diagnosticSignals(evidence, correct).filter(signal => !signal.correct);
  if (!wrongSignals.length || !row) return;
  const deck = row.deck || runtime.currentDeck || "de";
  const key = `ld_practice_diagnostic_errors_v1:${deck}`;
  try {
    const stored = JSON.parse(localStorage.getItem(key) || "[]");
    const errors = Array.isArray(stored) ? stored : [];
    errors.push({
      at: nowIso(),
      table,
      set: row.set_name || "default",
      mode: runtime.currentGame,
      variant: runtime.currentGame === "words" ? runtime.wordMode : runtime.sentenceMode,
      english: String(row.english || ""),
      target: String(row.target || ""),
      article: String(row.article || ""),
      kinds: wrongSignals.map(x => x.kind),
      chosen: String(evidence?.chosen || ""),
      expected: String(evidence?.expected || "")
    });
    localStorage.setItem(key, JSON.stringify(errors.slice(-DIAGNOSTIC_EVENT_LIMIT)));
  } catch (_) {}
}
function clampLearningPressure(value) {
  return Math.max(0, Math.min(MAX_LEARNING_PRESSURE, value | 0));
}
function adjustLearningPressure(row, field, correct, missWeight = 1) {
  const current = clampLearningPressure(row[field] || 0);
  row[field] = correct ? Math.max(0, current - 1) : Math.min(MAX_LEARNING_PRESSURE, current + missWeight);
  return row[field];
}
function earliestDue(...values) {
  const usable = values.filter(value => !!value).sort();
  return usable[0] || null;
}
function answerChannels(row, table, evidence, overallCorrect) {
  const signals = diagnosticSignals(evidence, overallCorrect);
  const nonArticle = signals.filter(signal => signal.kind !== "article");
  const lexicalCorrect = nonArticle.length ? nonArticle.every(signal => signal.correct) : !!overallCorrect;
  const articleSignal = signals.find(signal => signal.kind === "article") || null;
  // Typed full-word recall contains the article in its expected answer, so
  // it is valid positive article evidence even without a separate click.
  const typedRecall = table === "word_pairs" && hasArticle(row) && signals.some(signal => (signal.kind === "typing" || signal.kind === "progressive") && signal.correct);
  return {
    lexicalCorrect,
    articleCorrect: articleSignal ? articleSignal.correct : typedRecall ? true : null
  };
}
function updateArticleChannel(row, correct, profile) {
  if (correct === null || correct === undefined || !hasArticle(row)) return;
  row.article_times_seen = (row.article_times_seen | 0) + 1;
  if (correct) {
    row.article_times_correct = (row.article_times_correct | 0) + 1;
    row.article_streak = (row.article_streak | 0) + 1;
    adjustLearningPressure(row, "article_pressure", true);
    row.article_next_due = calcNextDue(row.article_streak, row.difficulty || 1.0, profile);
  } else {
    row.article_times_wrong = (row.article_times_wrong | 0) + 1;
    row.article_streak = 0;
    const pressure = adjustLearningPressure(row, "article_pressure", false, 1);
    row.article_next_due = calcWrongDue(profile, pressure, `article:${row.id}`);
  }
  row.article_last_seen = nowIso();
}
import {answer as recordTrack} from './learning.js';
async function recordAnswer(table, itemId, correct, profile, evidence = null, deferWordGlobalSync = false) {
  const log=runtime.recallLog;
  const row = await DB.getById(table, itemId);
  if (!row) return null;
  if(table==="word_pairs" && evidence?.fullAttempt && (!correct||evidence.independent)){
    row.writtenRecall=recordTrack(row.writtenRecall,correct);
  }
  const wasNewWord = table === "word_pairs" && (row.times_seen | 0) === 0;
  const beforeStreak = row.streak | 0;
  const beforePressure = clampLearningPressure(row.learning_pressure || 0);
  const beforeDue = row.word_next_due ?? row.next_due ?? null;
  const beforeLevel = table === "word_pairs" ? progressiveLevelIndex(row) : 0;
  // Spend the daily mastered-review budget HERE — when the learner
  // actually answers a mastered item — checked before mutating, since a
  // wrong answer clears the mastered state.
  if (isMastered(row)) noteMasteredReviewServed(table, itemId);
  noteDiagnosticCounters(row, evidence, correct);
  const channels = answerChannels(row, table, evidence, correct);
  const lexicalCorrect = channels.lexicalCorrect;
  row.times_seen = (row.times_seen | 0) + 1;
  if (runtime.guidedPractice) {
    row.guided_attempts = (row.guided_attempts | 0) + 1;
    row.guided_last_answer_at = Date.now();
  }
  if (lexicalCorrect) {
    row.times_correct = (row.times_correct | 0) + 1;
    row.streak = (row.streak | 0) + 1;
    adjustLearningPressure(row, "learning_pressure", true);
    row.word_next_due = calcNextDue(row.streak, row.difficulty || 1.0, profile);
    if (["grammar_skill", "book_adaptive"].includes(runtime.guidedPractice?.target)) row.guided_success_at = Date.now();
  } else {
    row.streak = lapsedStreak(beforeStreak);
    const pressure = adjustLearningPressure(row, "learning_pressure", false, 2);
    if (runtime.guidedPractice?.target === "grammar_skill") row.explicit_unknown_at = Date.now();
    row.word_next_due = calcWrongDue(profile, pressure, `word:${row.id}`);
  }
  if (table === "word_pairs") updateArticleChannel(row, channels.articleCorrect, profile);
  row.next_due = table === "word_pairs" ? earliestDue(row.word_next_due, row.article_next_due) : row.word_next_due;
  row.last_seen = nowIso();
  await DB.update(table, row);
  if(log){
    if(correct){log.correct.add(itemId);log.pending.delete(itemId)}
    else {log.missed.add(itemId);log.pending.add(itemId)}
  }
  if (table === "word_pairs") Object.defineProperty(row, SESSION_WORD_TRANSITION, {
    configurable: true,
    value: {
      lexicalCorrect,
      wasNewWord,
      beforeStreak,
      afterStreak: row.streak | 0,
      beforePressure,
      afterPressure: clampLearningPressure(row.learning_pressure || 0),
      beforeDue,
      afterDue: row.word_next_due ?? null,
      scheduleReason: lexicalCorrect ? "correct" : "gradual-lapse",
      beforeLevel,
      afterLevel: beforeLevel
    }
  });
  appendDiagnosticError(row, table, evidence, correct);
  if (table === "word_pairs") {
    noteSessionWordAnswer(wasNewWord);
    recordRecentLearningOutcome(row, lexicalCorrect);
    if (!deferWordGlobalSync) await syncWordAnswerToGlobal(row, lexicalCorrect);
  }
  return row;
}
function scheduleGuidedPhaseCompletion() {
  if (!runtime.guidedPractice || runtime.guidedCompletionTimer) return;
  runtime.guidedCompletionTimer = setTimeout(async () => {
    runtime.guidedCompletionTimer = null;
    // The queue may have looked empty only because a fetch was still
    // in flight (see fetchWordItems/fetchSentenceItems). Wait for it and
    // re-check for real due items before treating the phase as finished.
    if (runtime.wordFetchInFlight) await runtime.wordFetchInFlight;
    if (runtime.sentenceFetchInFlight) await runtime.sentenceFetchInFlight;
    if (runtime.wordQueue && runtime.wordQueue.length > 0 || runtime.sentenceQueue && runtime.sentenceQueue.length > 0) return;
    window.dispatchEvent(new CustomEvent("languagedeck:guided-phase-complete"));
  }, 650);
}
function resetSessionMistakes() {
  runtime.recallLog={missed:new Set(),pending:new Set(),correct:new Set()};
  runtime.sessionMistakeReturns = new Map();
  runtime.sessionArticleBlockedIds = new Set();
  runtime.wordInterleaveCooldown = new Map();
  runtime.deferredWordReturns = new Map();
  runtime.gateContinuationMode = false;
  runtime.gateContinuationSeenIds = new Set();
}
function adaptiveWordEngineActive() {
  if (runtime.currentGame !== "words" || ldRecognitionMode(runtime.wordMode)) return false;
  if (runtime.wordMode === "progressive" || runtime.gateContinuationMode) return true;
  // 4.5.17 recovery guard: older completed-gate/full-type flows could leave
  // the visible variant as standalone `typing`. Inside an already completed
  // gate that full recall is still Adaptive evidence, so a miss must demote
  // and the next return must use the lower real mask instead of bypassing L1–L5.
  return runtime.wordMode === "typing" && runtime.gateEnabled && runtime.practiceScope !== "wrong" && !!runtime.lastPracticeProgress?.is_complete;
}
function wordInterleaveRemaining(item) {
  return item && item.id != null ? runtime.wordInterleaveCooldown.get(item.id) || 0 : 0;
}
function wordInterleaveBlocked(item) {
  return wordInterleaveRemaining(item) > 0;
}
function noteWordAnswerForInterleave(item) {
  if (!item || item.id == null) return;
  for (const [id, remaining] of [...runtime.wordInterleaveCooldown.entries()]) {
    if (id === item.id) continue;
    if (remaining <= 1) runtime.wordInterleaveCooldown.delete(id);else runtime.wordInterleaveCooldown.set(id, remaining - 1);
  }
  runtime.wordInterleaveCooldown.set(item.id, WORD_MIN_INTERLEAVE_ANSWERS);
}
function releaseDeferredWordReturns(queue) {
  if (!queue || !runtime.deferredWordReturns.size) return 0;
  let released = 0;
  const queuedIds = new Set(queue.filter(Boolean).map(x => x.id));
  for (const [id, item] of [...runtime.deferredWordReturns.entries()]) {
    if (wordInterleaveBlocked(item) || queuedIds.has(id)) continue;
    queue.push(item);
    queuedIds.add(id);
    runtime.deferredWordReturns.delete(id);
    released++;
  }
  return released;
}
function resetSessionPacing() {
  runtime.sessionNewAnswers = 0;
  runtime.sessionReviewAnswers = 0;
  runtime.sessionArticleReturns = 0;
  runtime.sessionProgressAdvances = 0;
  runtime.sessionReinforcements = 0;
  runtime.sessionMasteryGains = 0;
  runtime.sessionStableGains = 0;
}
function sessionPacingNewTarget(limit, ratio = runtime.newRatio) {
  const size = Math.max(0, limit | 0);
  const boundedRatio = Math.max(0, Math.min(1, Number(ratio) || 0));
  const answered = runtime.sessionNewAnswers + runtime.sessionReviewAnswers;
  const desiredNewTotal = Math.round((answered + size) * boundedRatio);
  return Math.max(0, Math.min(size, desiredNewTotal - runtime.sessionNewAnswers));
}
function noteSessionWordAnswer(wasNew) {
  if (runtime.currentGame !== "words" || runtime.guidedPractice) return;
  if (wasNew) runtime.sessionNewAnswers++;else runtime.sessionReviewAnswers++;
}
function noteSessionLearningMovement(row, clean = true) {
  if (!row || runtime.currentGame !== "words" || runtime.guidedPractice) return;
  const move = row[SESSION_WORD_TRANSITION];
  if (!move?.lexicalCorrect) return;
  const crossedMastery = move.beforeStreak < GATE_MASTERY_STREAK && move.afterStreak >= GATE_MASTERY_STREAK;
  const crossedStable = move.beforeStreak < MASTERY_STREAK && move.afterStreak >= MASTERY_STREAK;
  const adaptiveStep = move.afterLevel > move.beforeLevel;
  const developingStep = move.afterStreak > move.beforeStreak && move.beforeStreak < MASTERY_STREAK;
  if (clean && (adaptiveStep || developingStep || crossedMastery || crossedStable)) runtime.sessionProgressAdvances++;else runtime.sessionReinforcements++;
  if (crossedMastery) runtime.sessionMasteryGains++;
  if (crossedStable) runtime.sessionStableGains++;
  dispatchPracticeState();
}
function queuePracticeWrite(task) {
  runtime.practicePendingWrites++;
  const run = runtime.practiceWriteChain.then(() => task());
  runtime.practiceWriteChain = run.catch(err => {
    runtime.practiceWriteErrors++;
    console.error("Practice answer save failed", err);
  }).finally(() => {
    runtime.practicePendingWrites = Math.max(0, runtime.practicePendingWrites - 1);
    dispatchPracticeState();
    globalThis.LanguageDeckLiveSync?.markDirty?.("practice");
  });
  return runtime.practiceWriteChain;
}
async function flushPracticeWrites() {
  await runtime.practiceWriteChain;
}
function scheduleMistakeReturn(kind, queue, item, maxReturns = SESSION_MISTAKE_MAX_RETURNS) {
  if (!item || !queue) return false;
  const key = `${kind}:${item.id}`;
  const used = runtime.sessionMistakeReturns.get(key) || 0;
  if (used >= maxReturns || queue.some(x => x && x.id === item.id)) return false;
  runtime.sessionMistakeReturns.set(key, used + 1);
  const gap = used === 0 ? 3 : 2;
  queue.splice(Math.min(gap, queue.length), 0, item);
  dispatchPracticeState();
  return true;
}
function scheduleWordMistake(item) {
  if (!item || item.id == null) return false;
  const key = `word:${item.id}`;
  const used = runtime.sessionMistakeReturns.get(key) || 0;
  if (used >= SESSION_MISTAKE_MAX_RETURNS || runtime.deferredWordReturns.has(item.id) || runtime.wordQueue.some(x => x && x.id === item.id)) return false;
  runtime.sessionMistakeReturns.set(key, used + 1);
  // Do not splice into a short queue. Keep it deferred until two other
  // answers have actually occurred; this is robust even at the end of a gate.
  runtime.deferredWordReturns.set(item.id, item);
  dispatchPracticeState();
  return true;
}
function scheduleArticleMistake(item) {
  if (!item) return false;
  const key = `article:${item.id}`;
  const used = runtime.sessionMistakeReturns.get(key) || 0;
  if (used >= SESSION_ARTICLE_MAX_RETURNS) {
    runtime.sessionArticleBlockedIds.add(item.id);
    return false;
  }
  const scheduled = scheduleMistakeReturn("article", runtime.wordQueue, item, SESSION_ARTICLE_MAX_RETURNS);
  if (scheduled) runtime.sessionArticleReturns++;
  return scheduled;
}
function scheduleSentenceMistake(item) {
  return scheduleMistakeReturn("sentence", runtime.sentenceQueue, item);
}
function mistakeReturnCount() {
  return [...runtime.sessionMistakeReturns.values()].reduce((n, x) => n + x, 0);
}
async function fetchWordItems(forceResetIfShort = true, minimumCount = 1, reservedIds = new Set()) {
  // A concurrent call WAITS for the in-flight fetch and gets its real
  // result, instead of the old boolean guard that made it silently
  // receive [] — which the caller then misread as "nothing left".
  if (runtime.wordFetchInFlight) return runtime.wordFetchInFlight;
  runtime.wordFetchInFlight = (async () => {
    try {
      const table = "word_pairs";
      const allRows = await DB.getAll(table, runtime.currentDeck, runtime.currentSetName);
      await syncWordRowsWithGlobal(allRows);
      const all = allRows.filter(r => ldQuizSafeEnglish(r.english, false));
      const useGateSize = runtime.gateSize;
      // Gate size controls content scope only. Queue a small rolling
      // window in both modes so freshly answered rows can be reconsidered
      // between introductions instead of preloading the whole gate.
      const batchSize = Math.max(12, runtime.visibleCount * 2);
      let pool = getRowsForScope(all, runtime.gateEnabled, runtime.currentGateIndex, useGateSize);
      const activeReturnWaiting = pool.some(r => runtime.sessionSelectionHistoryIds.has(r.id) && r.next_due != null && (r.streak | 0) < INTAKE_RELEASE_STREAK && !reservedIds.has(r.id));
      if (forceResetIfShort && runtime.wordMode !== "match" && activeReturnWaiting && reservedIds.size === 0) runtime.sessionSelectionHistoryIds = new Set();
      let filtered = pool.filter(r => !runtime.sessionSelectionHistoryIds.has(r.id) && !reservedIds.has(r.id) && !runtime.sessionArticleBlockedIds.has(r.id) && !wordInterleaveBlocked(r));
      let data = selectStudyItems(filtered, batchSize, runtime.newRatio, runtime.practiceScope, true, pool);

      /* A Match round is invalid when it contains fewer cards than the
         configured visible count. Previously the session history reset
         only at EXACTLY zero, which produced 4-, 2- and 1-pair rounds as
         the prefetched pool ran out. Keep already queued cards reserved,
         rotate the remaining history, and refill before returning. */
      if (forceResetIfShort && data.length < minimumCount && runtime.sessionSelectionHistoryIds.size > reservedIds.size) {
        runtime.sessionSelectionHistoryIds = new Set(reservedIds);
        filtered = pool.filter(r => !reservedIds.has(r.id) && !runtime.sessionArticleBlockedIds.has(r.id) && !wordInterleaveBlocked(r));
        data = selectStudyItems(filtered, batchSize, runtime.newRatio, runtime.practiceScope, true, pool);
      }
      for (const it of data) {
        runtime.sessionLoadedIds.add(it.id);
        runtime.sessionSelectionHistoryIds.add(it.id);
      }
      return data;
    } finally {
      runtime.wordFetchInFlight = null;
    }
  })();
  return runtime.wordFetchInFlight;
}
async function fetchSentenceItems(forceResetIfEmpty = true) {
  // Same fix as fetchWordItems, and its OWN flag: sharing one guard
  // between words and sentences/grammar was the second half of the bug
  // — a grammar-module fetch could be starved by an unrelated word fetch.
  if (runtime.sentenceFetchInFlight) return runtime.sentenceFetchInFlight;
  runtime.sentenceFetchInFlight = (async () => {
    try {
      const table = "sentence_pairs";
      let all = await DB.getAll(table, runtime.currentDeck, runtime.currentSetName);
      if (runtime.currentSetName === "__all__" && (runtime.currentGame === "grammar" || runtime.currentGame === "sentences")) {
        all = all.filter(r => setSupportsStudyMode(r.set_name, runtime.currentGame, runtime.currentDeck));
      }
      const useGateSize = Math.min(runtime.gateSize, 50);
      const batchSize = runtime.gateEnabled ? Math.max(useGateSize, 30) : 50;
      let pool = getRowsForScope(all, runtime.gateEnabled, runtime.currentGateIndex, useGateSize);
      let filtered = pool.filter(r => !runtime.sessionLoadedIds.has(r.id));
      let data = selectStudyItems(filtered, batchSize, runtime.newRatio, runtime.practiceScope, !runtime.gateEnabled, pool);
      if (forceResetIfEmpty && data.length === 0 && runtime.sessionLoadedIds.size > 0) {
        runtime.sessionLoadedIds = new Set();
        data = selectStudyItems(pool, batchSize, runtime.newRatio, runtime.practiceScope, !runtime.gateEnabled, pool);
      }
      for (const it of data) runtime.sessionLoadedIds.add(it.id);
      return data;
    } finally {
      runtime.sentenceFetchInFlight = null;
    }
  })();
  return runtime.sentenceFetchInFlight;
}
async function loadCurrentGame(reset = true) {
  resetRecognition();
  if (reset) {
    runtime.sessionLoadedIds = new Set();
    runtime.sessionSelectionHistoryIds = new Set();
  }
  await refreshGateInfo();
  if (recognitionActive()) {
    resetSessionMistakes();
    resetSessionPacing();
    runtime.currentTypingWord = null;
    runtime.currentSentence = null;
    clearTimeout(runtime.wordProgressiveAutoSubmitTimer);
    clearTimeout(runtime.sentenceProgressiveAutoSubmitTimer);
    updateGameUI();
    await loadRecognition();
    return;
  }
  if (runtime.currentGame === "words") await loadWords(reset);else await loadSentences(reset);
  if (typeof checkEmptyState === "function") await checkEmptyState();
}
