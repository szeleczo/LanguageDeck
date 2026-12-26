import { runtime } from "./state.js";
import { PROGRESSIVE_LEVELS, nowIso, sharedLexiconPromises } from "./constants.js";
import { cacheBustedUrl } from "./catalog.js";
import { csvToObjects } from "./import.js";
import { textNormalize } from "../ui/controls.js";
import { DB } from "./database.js";
import { progressiveLevelIndex } from "../engine/recall.js";
import { lapsedStreak } from "../engine/schedule.js";
import { appendAdaptiveDiagnosticEvent, earliestDue } from "../engine/queue.js";
import { activeRecallStrength } from "./knowledge.js";
import { syncRowIntoLiveItems } from "../practice/match.js";
export { sharedLexiconIndex, syncSentenceContextToGlobal, syncWordAnswerToGlobal, syncWordRowsWithGlobal };

async function sharedLexiconIndex() {
  const language = runtime.currentDeck;
  if (sharedLexiconPromises.has(language)) return sharedLexiconPromises.get(language);
  const promise = (async () => {
    const [lexRaw, aliasRaw] = await Promise.all([fetch(cacheBustedUrl(`decks/${runtime.currentDeck}/lexicon.csv`), {
      cache: "no-cache"
    }).then(r => r.ok ? r.text() : "").catch(() => ""), fetch(cacheBustedUrl(`decks/${runtime.currentDeck}/aliases.csv`), {
      cache: "no-cache"
    }).then(r => r.ok ? r.text() : "").catch(() => "")]);
    const lex = csvToObjects(lexRaw).items || [],
      aliases = csvToObjects(aliasRaw).items || [];
    const aliasMap = new Map(aliases.filter(x => x.old_lexeme_id && x.canonical_lexeme_id).map(x => [x.old_lexeme_id, x.canonical_lexeme_id]));
    const canon = id => {
      let x = id || "",
        seen = new Set();
      while (aliasMap.has(x) && !seen.has(x)) {
        seen.add(x);
        x = aliasMap.get(x);
      }
      return x;
    };
    const byTarget = new Map();
    for (const r of lex) {
      const k = textNormalize(r.target);
      if (!byTarget.has(k)) byTarget.set(k, []);
      byTarget.get(k).push(r);
    }
    return {
      lex,
      aliasMap,
      canon,
      byTarget
    };
  })();
  sharedLexiconPromises.set(language, promise);
  return promise;
}
async function resolveWordLexemeId(row) {
  const idx = await sharedLexiconIndex();
  if (row.lexeme_id) return idx.canon(row.lexeme_id);
  const candidates = idx.byTarget.get(textNormalize(row.target)) || [];
  if (!candidates.length) return "";
  let pool = candidates;
  if (row.article) {
    const sameArticle = pool.filter(x => textNormalize(x.article) === textNormalize(row.article));
    if (!sameArticle.length) return "";
    pool = sameArticle;
  }
  if (pool.length !== 1) return "";
  row.lexeme_id = pool[0].lexeme_id;
  return row.lexeme_id;
}
async function syncWordRowsWithGlobal(rows) {
  if (!rows || !rows.length) return rows || [];
  const records = await DB.getAllRecords("reading_items");
  const global = new Map();
  for (const r of records) {
    if (r.language !== runtime.currentDeck && !String(r.key || "").startsWith(`${runtime.currentDeck}|`)) continue;
    const id = r.itemKey || String(r.key || "").slice(runtime.currentDeck.length + 1);
    global.set(id, r);
  }
  const changed = [];
  for (const row of rows) {
    const id = await resolveWordLexemeId(row);
    if (!id) continue;
    const rec = global.get(id);
    const state = rec?.storyState || rec || {},
      explicitAt = +(state.explicitUnknownAt || 0),
      fullRecallAt = +(state.fullRecallAt || 0);
    if (explicitAt > Math.max(fullRecallAt, Date.parse(row.last_seen || "") || 0) && +(row.explicit_unknown_at || 0) < explicitAt) {
      const beforeLevel = progressiveLevelIndex(row),
        beforeStreak = row.streak | 0;
      const afterLevel = Math.max(0, beforeLevel - 1),
        afterStreak = lapsedStreak(beforeStreak),
        dueNow = nowIso();
      row.lexeme_id = id;
      row.explicit_unknown_at = explicitAt;
      row.guided_full_recall_at = null;
      row.progressive_level = afterLevel;
      row.progressive_assist_next = false;
      row.progressive_assist_reason = "";
      row.progressive_wrong_run = 0;
      row.progressive_recovery_session = "";
      row.streak = afterStreak;
      row.learning_pressure = Math.max(1, row.learning_pressure | 0);
      row.word_next_due = dueNow;
      row.next_due = earliestDue(row.word_next_due, row.article_next_due);
      appendAdaptiveDiagnosticEvent(row, "shared-unknown", {
        source: state.explicitUnknownSource || "legacy-unknown-source",
        beforeLevel,
        afterLevel,
        beforeStreak,
        afterStreak,
        explicitUnknownAt: explicitAt,
        sharedFullRecallAt: fullRecallAt
      });
      changed.push(row);
      continue;
    }
    const active = activeRecallStrength(rec);
    if (!rec || active <= 0) {
      if (!row.lexeme_id) {
        row.lexeme_id = id;
        changed.push(row);
      }
      continue;
    }
    // Seed only a new local card. The local lapse and its schedule take precedence.
    if (row.times_seen > 0 || row.last_seen || row.explicit_unknown_at || row.progressive_level > 0 || row.streak > 0) continue;
    const targetLevel = Math.max(0, Math.min(PROGRESSIVE_LEVELS.length - 1, active - 1));
    const targetStreak = active >= 5 ? 5 : active >= 4 ? 3 : active >= 2 ? 1 : 0;
    let dirty = false;
    if (row.lexeme_id !== id) {
      row.lexeme_id = id;
      dirty = true;
    }
    if (progressiveLevelIndex(row) < targetLevel) {
      row.progressive_level = targetLevel;
      dirty = true;
    }
    if ((row.streak | 0) < targetStreak) {
      row.streak = targetStreak;
      dirty = true;
    }
    if (row.next_due == null) {
      const days = active >= 5 ? 30 : active >= 4 ? 7 : 0;
      row.next_due = new Date(Date.now() + days * 86400000).toISOString();
      dirty = true;
    }
    if (dirty) changed.push(row);
  }
  for (const row of changed) {
    await DB.update("word_pairs", row);
    syncRowIntoLiveItems(row);
  }
  return rows;
}
async function syncWordAnswerToGlobal(row, correct = null, adaptive = false) {
  if (!row || !row.lexeme_id) return;
  const idx = await sharedLexiconIndex(),
    id = idx.canon(row.lexeme_id);
  const srsStrength = (row.streak | 0) >= 5 ? 4 : (row.streak | 0) >= 3 ? 3 : (row.times_correct | 0) > 0 ? 2 : 0;
  // Shared Story readiness reflects the FINAL Adaptive level. A clean
  // first-contact success now advances L1 to L2, so the same evidence is
  // immediately visible to Story/Library instead of creating split states.
  const adaptiveStrength = Math.max(1, Math.min(5, progressiveLevelIndex(row) + 1));
  const inferred = adaptive ? adaptiveStrength : srsStrength;
  const knowledge = await window.LanguageDeckKnowledge.record({
    language: row.deck || runtime.currentDeck,
    lexemeId: id,
    channel: "words",
    seen: +row.times_seen || 0,
    correct: +row.times_correct || 0,
    wrong: +(row.diagnostic_total_wrong ?? row.times_wrong) || 0,
    lastAt: Date.parse(row.last_seen || "") || Date.now(),
    strength: inferred,
    strengthMode: adaptive ? "exact" : "max",
    sourceMode: adaptive ? "words-adaptive" : "words",
    absolute: true,
    storyState: {
      collected: true,
      fullRecallAt: +row.full_recall_at || 0
    }
  });
}
async function syncSentenceContextToGlobal(row, correct) {
  if (!row || !(row.lexeme_refs || row.lexemeRefs)) return;
  const idx = await sharedLexiconIndex(),
    refs = Array.isArray(row.lexemeRefs) ? row.lexemeRefs : String(row.lexeme_refs || row.lexemeRefs || "").split("|");
  for (const raw of refs.map(value => String(value).trim()).filter(Boolean)) {
    const id = idx.canon(raw);
    if (!id) continue;
    // A correct article/case/word-order answer proves that the lexeme was
    // encountered in context, not that the learner can recall the word.
    await window.LanguageDeckKnowledge.record({
      language: row.deck || runtime.currentDeck,
      lexemeId: id,
      channel: "grammar_context",
      seen: 1,
      correct: correct ? 1 : 0,
      wrong: correct ? 0 : 1,
      strength: 0,
      sourceMode: "grammar"
    });
  }
}
