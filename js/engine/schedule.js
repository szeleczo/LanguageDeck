import { runtime } from "../core/state.js";
import { MASTERED_REVIEW_DAYS_PER_CYCLE, MASTERED_REVIEW_MAX_PER_DAY, MASTERED_REVIEW_MIN_PER_DAY, MASTERY_STREAK, PROGRESSIVE_LEVELS, nowIso } from "../core/constants.js";
import { progressiveLevelIndex } from "./recall.js";
import { deckCfg, languageLowerForDeck } from "../ui/controls.js";
export { calcMasteredProgressiveDue, calcNextDue, calcWrongDue, csvTargetHeaderCandidates, currentMasteredReviewCount, findHeader, isMastered, isRestingMasteredProgressive, lapsedStreak, leadingConfiguredArticle, loadMasteredReviewLog, masteredDailyQuota, masteredReviewsRemainingToday, normTxt, normalizeDeck, normalizeSetName, noteMasteredReviewServed, optionalCsvValue, parseOptionalBool, splitArticleFromTarget };

function normalizeDeck(deck) {
  const fallback = runtime.SUPPORTED_DECKS.values().next().value || Object.keys(runtime.DECK_CONFIG)[0] || "de";
  const d = (deck || fallback).toString().trim().toLowerCase();
  return runtime.SUPPORTED_DECKS.has(d) ? d : fallback;
}
function normalizeSetName(name) {
  const v = (name || "default").toString().trim();
  return v || "default";
}
function getIntervalMinutes(streak, profile = "normal") {
  const profiles = {
    easy: [10, 1440, 4320, 10080, 20160, 43200],
    normal: [5, 720, 2880, 10080, 20160, 43200],
    hard: [2, 120, 1440, 4320, 10080, 20160]
  };
  const steps = profiles[profile] || profiles.normal;
  if (streak <= 0) return 5;
  const idx = Math.min(streak - 1, steps.length - 1);
  return steps[idx];
}
function lapsedStreak(streak) {
  return Math.max(0, Math.floor(Math.max(0, streak | 0) / 2));
}
function calcNextDue(streak, difficulty = 1.0, profile = "normal") {
  const minutes = getIntervalMinutes(streak, profile);
  const adjusted = Math.max(1, Math.round(minutes * difficulty));
  const d = new Date();
  d.setMinutes(d.getMinutes() + adjusted);
  return d.toISOString();
}
function stableHash(value) {
  let h = 2166136261;
  for (const ch of String(value || "")) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function calcWrongDue(profile = "normal", pressure = 1, seed = "") {
  const steps = {
    easy: [10, 30, 90, 240],
    normal: [5, 15, 45, 120],
    hard: [2, 7, 20, 60]
  };
  const level = Math.max(1, Math.min(4, pressure | 0));
  const minutes = (steps[profile] || steps.normal)[level - 1];
  const jitterSeconds = stableHash(seed) % 91 - 45;
  return new Date(Date.now() + minutes * 60000 + jitterSeconds * 1000).toISOString();
}
function calcMasteredProgressiveDue(streak, difficulty = 1.0, profile = "normal") {
  const bonus = profile === "hard" ? 1 : profile === "easy" ? 3 : 2;
  return calcNextDue(Math.max(1, (streak | 0) + bonus), Math.max(1, difficulty || 1.0), profile);
}
function isFutureDue(row, now = nowIso()) {
  return !!(row && row.next_due && row.next_due > now);
}
function isRestingMasteredProgressive(row, now = nowIso()) {
  if (!row || !isFutureDue(row, now)) return false;
  const maxLevel = Math.max(0, PROGRESSIVE_LEVELS.length - 1);
  return progressiveLevelIndex(row) >= maxLevel && (row.streak | 0) >= 4;
}
function masteredDailyQuota(masteredCount) {
  const n = Math.max(0, masteredCount | 0);
  if (n === 0) return 0;
  const scaled = Math.ceil(n / MASTERED_REVIEW_DAYS_PER_CYCLE);
  return Math.min(MASTERED_REVIEW_MAX_PER_DAY, Math.max(MASTERED_REVIEW_MIN_PER_DAY, scaled));
}
function isMastered(row) {
  return row && (row.streak | 0) >= MASTERY_STREAK;
}
function todayKey(now = new Date()) {
  return now.toISOString().slice(0, 10); // YYYY-MM-DD, device-local enough for daily pacing
}
function masteredReviewScopeKey() {
  const gatePart = runtime.gateEnabled ? `gate:${runtime.currentGateIndex}` : "all-gates";
  return [runtime.currentGame || "words", runtime.currentDeck || "de", runtime.currentSetName || "__all__", gatePart].join("|");
}
function normalizeMasteredReviewLog(rawLog) {
  const day = todayKey();
  if (!rawLog || typeof rawLog !== "object") return {
    day,
    scopes: {}
  };
  if (rawLog.day !== day) return {
    day,
    scopes: {}
  };
  const scopes = {};
  // Accept the v74 key-array form; drop older numeric-count entries (v69/v70),
  // which only grants a one-time fresh budget on the upgrade day.
  const raw = rawLog.scopes && typeof rawLog.scopes === "object" ? rawLog.scopes : {};
  for (const [k, v] of Object.entries(raw)) {
    if (Array.isArray(v)) scopes[k] = v.slice(0, MASTERED_REVIEW_MAX_PER_DAY * 4);
  }
  return {
    day,
    scopes
  };
}
function loadMasteredReviewLog() {
  try {
    const raw = localStorage.getItem("ld_mastered_review_log");
    runtime.masteredReviewLog = normalizeMasteredReviewLog(raw ? JSON.parse(raw) : null);
  } catch (_) {
    runtime.masteredReviewLog = {
      day: todayKey(),
      scopes: {}
    };
  }
}
function currentMasteredReviewCount() {
  runtime.masteredReviewLog = normalizeMasteredReviewLog(runtime.masteredReviewLog);
  const served = runtime.masteredReviewLog.scopes[masteredReviewScopeKey()];
  return Array.isArray(served) ? served.length : 0;
}
function masteredReviewsRemainingToday(masteredCount) {
  runtime.masteredReviewLog = normalizeMasteredReviewLog(runtime.masteredReviewLog);
  return Math.max(0, masteredDailyQuota(masteredCount) - currentMasteredReviewCount());
}
function noteMasteredReviewServed(table, itemId) {
  runtime.masteredReviewLog = normalizeMasteredReviewLog(runtime.masteredReviewLog);
  const scope = masteredReviewScopeKey();
  const key = `${table}:${itemId}`;
  const served = runtime.masteredReviewLog.scopes[scope] || (runtime.masteredReviewLog.scopes[scope] = []);
  if (served.includes(key)) return;
  served.push(key);
  try {
    localStorage.setItem("ld_mastered_review_log", JSON.stringify(runtime.masteredReviewLog));
  } catch (_) {}
}
function normTxt(v) {
  return String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
}
function normalizeHeaderName(v) {
  return String(v || "").trim().toLowerCase().replace(/^\uFEFF/, "").replace(/[\s\-]+/g, "_");
}
function findHeader(headers, candidates) {
  const normalized = headers.map(h => normalizeHeaderName(h));
  const wanted = candidates.map(c => normalizeHeaderName(c));
  for (const name of wanted) {
    const idx = normalized.indexOf(name);
    if (idx !== -1) return headers[idx];
  }
  return null;
}
function optionalCsvValue(obj, key) {
  if (!key) return "";
  return String(obj[key] ?? "").trim();
}
function isTruthyCsvValue(v) {
  const x = normTxt(v);
  return ["1", "true", "yes", "y", "on", "igen", "ja"].includes(x);
}
function isFalsyCsvValue(v) {
  const x = normTxt(v);
  return ["0", "false", "no", "n", "off", "nem", "nein"].includes(x);
}
function parseOptionalBool(v) {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  if (isTruthyCsvValue(v)) return true;
  if (isFalsyCsvValue(v)) return false;
  return null;
}
function normalizeConfiguredArticle(v, deck = runtime.currentDeck) {
  const article = normTxt(v);
  return (deckCfg(deck).articles || []).map(x => normTxt(x)).includes(article) ? article : null;
}
function leadingConfiguredArticle(targetValue, deck = runtime.currentDeck) {
  const target = String(targetValue || "").trim();
  const lower = languageLowerForDeck(target, deck);
  for (const article of deckCfg(deck).articles || []) {
    const candidate = `${languageLowerForDeck(article, deck)} `;
    if (lower.startsWith(candidate)) {
      return {
        article: String(article).trim(),
        rest: target.slice(candidate.length).trim()
      };
    }
  }
  return null;
}
function looksLikeStandaloneNoun(rest, deck = runtime.currentDeck) {
  const s = String(rest || "").trim();
  if (!s) return false;
  // Do not treat full sentences or comma-separated clauses as noun targets.
  if (/[.!?;:=]/.test(s) || s.includes(",")) return false;
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length > 2) return false;
  if (deckCfg(deck).articleParsing?.nounStartsUppercase !== true) return false;
  return /^\p{Lu}/u.test(words[0] || "");
}
function shouldStripArticleFromImportedTarget(targetValue, articleValue, typeValue, articlePromptValue, deck = runtime.currentDeck) {
  if (deckCfg(deck).articleParsing?.mode !== "separate-leading-article") return false;
  const leading = leadingConfiguredArticle(targetValue, deck);
  if (!leading) return false;
  const explicitArticle = normalizeConfiguredArticle(articleValue, deck);
  if (explicitArticle && explicitArticle !== leading.article) return false;
  const t = normTxt(typeValue || "");
  const explicitPrompt = parseOptionalBool(articlePromptValue);
  if (t === "noun" || explicitPrompt === true) return true;
  if (["phrase", "expression", "chunk", "sentence", "idiom", "pattern", "grammar", "register_pair", "professional", "verb"].includes(t)) return false;
  return looksLikeStandaloneNoun(leading.rest, deck);
}
function splitArticleFromTarget(targetValue, articleValue, typeValue, articlePromptValue, deck = runtime.currentDeck) {
  const explicitArticle = normalizeConfiguredArticle(articleValue, deck);
  const target = String(targetValue || "").trim();
  const leading = leadingConfiguredArticle(target, deck);
  if (shouldStripArticleFromImportedTarget(target, articleValue, typeValue, articlePromptValue, deck)) {
    return [explicitArticle || leading.article, leading.rest];
  }
  return [explicitArticle || null, target];
}
function csvTargetHeaderCandidates(deck) {
  const configured = deckCfg(deck).csv?.targetHeaders;
  return Array.isArray(configured) && configured.length ? configured : ["target", "translation", "answer"];
}
