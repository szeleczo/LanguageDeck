import { csvTargetHeaderCandidates, findHeader, normalizeDeck, normalizeSetName, optionalCsvValue, parseOptionalBool, splitArticleFromTarget } from "../engine/schedule.js";
import { deckCfg } from "../ui/controls.js";
import { DB } from "./database.js";
import { RETIRED_CORE_3000_META_LEXEMES_V433, RETIRED_CORE_3000_META_PROMPTS_V433 } from "./constants.js";
import { runtime } from "./state.js";
export { csvToObjects, guidedProgressForRows, guidedRowDone, guidedRowHasEvidence, importSentencesFromCsv, importWordsFromCsv, migrateLearningEngineV440, pruneCompletedGuidedQueue, removeRetiredCore3000MetaCardsV433 };

function parseCSV(text) {
  // Strip BOM
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = "";
  let i = 0,
    inQuotes = false;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    } else {
      if (c === '"') {
        inQuotes = true;
        i++;
        continue;
      }
      if (c === ',') {
        row.push(field);
        field = "";
        i++;
        continue;
      }
      if (c === '\r') {
        i++;
        continue;
      }
      if (c === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
        i++;
        continue;
      }
      field += c;
      i++;
    }
  }
  // last field
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // remove empty trailing rows
  while (rows.length && rows[rows.length - 1].every(v => v === "")) rows.pop();
  return rows;
}
function csvToObjects(text) {
  const rows = parseCSV(text);
  if (rows.length === 0) return {
    headers: [],
    items: []
  };
  const headers = rows[0].map(h => (h || "").trim());
  const items = [];
  for (let i = 1; i < rows.length; i++) {
    const obj = {};
    for (let j = 0; j < headers.length; j++) obj[headers[j]] = rows[i][j] ?? "";
    items.push(obj);
  }
  return {
    headers,
    items
  };
}
async function importWordsFromCsv(text, deck, setName) {
  deck = normalizeDeck(deck);
  setName = normalizeSetName(setName);
  const {
    headers,
    items
  } = csvToObjects(text);
  const englishKey = findHeader(headers, ["english", "en", "source", "prompt", "cue"]);
  const targetKey = findHeader(headers, csvTargetHeaderCandidates(deck));
  if (!englishKey || !targetKey) throw new Error("CSV needs an English/source column and a target column accepted by the selected language package.");
  const articleKey = findHeader(headers, ["article", "gender", "der_die_das"]);
  const pluralKey = findHeader(headers, ["plural", "plural_de", "plural_form"]);
  const typeKey = findHeader(headers, ["type", "kind", "part_of_speech", "pos"]);
  const registerKey = findHeader(headers, ["register", "style", "tone"]);
  const tagsKey = findHeader(headers, ["tags", "tag", "topic", "category"]);
  const hintKey = findHeader(headers, ["hint"]);
  const noteKey = findHeader(headers, ["note", "notes", "comment"]);
  const articlePromptKey = findHeader(headers, ["article_prompt", "ask_article", "test_article"]);
  const levelKey = findHeader(headers, ["level", "cefr", "difficulty_level"]);
  const exampleEnKey = findHeader(headers, ["example_en", "english_example", "example_english"]);
  const exampleTargetKey = findHeader(headers, ["example_target", ...(deckCfg(deck).csv?.exampleTargetHeaders || [])]);
  const alternativesKey = findHeader(headers, ["alternatives", "alt", "accepted", "accepted_answers"]);
  const sourceKey = findHeader(headers, ["source", "source_sentence", "sentence", "from_sentence"]);
  const sourceIdKey = findHeader(headers, ["source_id", "sentence_id", "source_sentence_id", "from_sentence_id"]);
  const lexemeIdKey = findHeader(headers, ["lexeme_id", "lexeme", "canonical_id"]);
  const rows = [];
  for (const it of items) {
    const english = optionalCsvValue(it, englishKey);
    const targetRaw = optionalCsvValue(it, targetKey);
    const articleRaw = optionalCsvValue(it, articleKey);
    const typeRaw = optionalCsvValue(it, typeKey);
    const articlePromptRaw = optionalCsvValue(it, articlePromptKey);
    if (!english || !targetRaw) continue;
    let article = null;
    let target = targetRaw;
    [article, target] = splitArticleFromTarget(targetRaw, articleRaw, typeRaw, articlePromptRaw, deck);
    const row = {
      deck,
      set_name: setName,
      english,
      target,
      article: article || null,
      times_seen: 0,
      times_correct: 0,
      times_wrong: 0,
      streak: 0,
      last_seen: null,
      next_due: null,
      difficulty: 1.0
    };
    const optionalFields = {
      plural: optionalCsvValue(it, pluralKey),
      type: typeRaw,
      register: optionalCsvValue(it, registerKey),
      tags: optionalCsvValue(it, tagsKey),
      hint: optionalCsvValue(it, hintKey),
      note: optionalCsvValue(it, noteKey),
      level: optionalCsvValue(it, levelKey),
      example_en: optionalCsvValue(it, exampleEnKey),
      example_target: optionalCsvValue(it, exampleTargetKey),
      alternatives: optionalCsvValue(it, alternativesKey),
      source: optionalCsvValue(it, sourceKey),
      source_id: optionalCsvValue(it, sourceIdKey),
      lexeme_id: optionalCsvValue(it, lexemeIdKey)
    };
    for (const [k, v] of Object.entries(optionalFields)) if (v) row[k] = v;
    const promptArticle = parseOptionalBool(articlePromptRaw);
    if (promptArticle !== null) row.article_prompt = promptArticle;
    rows.push(row);
  }
  if (rows.length === 0) throw new Error("No valid word pairs found in the file.");
  await DB.bulkInsert("word_pairs", rows);
  return rows.length;
}
async function removeRetiredCore3000MetaCardsV433() {
  const marker = "ld-content-migration-4.3.3-core-3000-meta-cards";
  if (localStorage.getItem(marker) === "done") return 0;
  const removed = await DB.deleteWhere("word_pairs", row => row.deck === "de" && row.set_name === "Core 3000" && (RETIRED_CORE_3000_META_LEXEMES_V433.has(String(row.lexeme_id || "").trim()) || RETIRED_CORE_3000_META_PROMPTS_V433.has(String(row.english || "").trim())));
  localStorage.setItem(marker, "done");
  return removed;
}
async function migrateLearningEngineV440() {
  const marker = "ld-learning-engine-migration-4.4.0";
  if (localStorage.getItem(marker) === "done") return 0;
  let changed = 0;
  for (const table of ["word_pairs", "sentence_pairs"]) {
    for (const deck of Object.keys(runtime.DECK_CONFIG)) {
      const rows = await DB.getAll(table, deck, "__all__");
      for (const row of rows) {
        let dirty = false;
        if (row.diagnostic_total_wrong == null) {
          row.diagnostic_total_wrong = row.times_wrong | 0;
          dirty = true;
        }
        if (row.learning_pressure == null) {
          row.learning_pressure = Math.min(3, Math.max(0, row.times_wrong | 0));
          dirty = true;
        } else {
          const pressure = Math.max(0, Math.min(4, row.learning_pressure | 0));
          if (pressure !== row.learning_pressure) {
            row.learning_pressure = pressure;
            dirty = true;
          }
        }
        if (row.word_next_due == null && row.next_due != null) {
          row.word_next_due = row.next_due;
          dirty = true;
        }
        if (table === "word_pairs") {
          for (const field of ["article_pressure", "article_streak"]) {
            if (row[field] == null) {
              row[field] = 0;
              dirty = true;
            }
          }
          if (row.article_next_due === undefined) {
            row.article_next_due = null;
            dirty = true;
          }
        }
        // Retire the old all-or-nothing recovery mechanism entirely.
        if (Object.prototype.hasOwnProperty.call(row, "recovery_progress")) {
          delete row.recovery_progress;
          dirty = true;
        }
        if (dirty) {
          await DB.update(table, row);
          changed++;
        }
      }
    }
  }
  localStorage.setItem(marker, "done");
  return changed;
}
async function importSentencesFromCsv(text, deck, setName) {
  deck = normalizeDeck(deck);
  setName = normalizeSetName(setName);
  const {
    headers,
    items
  } = csvToObjects(text);
  const englishKey = findHeader(headers, ["english", "en", "source", "prompt", "cue"]);
  const targetKey = findHeader(headers, csvTargetHeaderCandidates(deck));
  if (!englishKey || !targetKey) throw new Error("CSV needs an English/source column and a target column accepted by the selected language package.");
  const registerKey = findHeader(headers, ["register", "style", "tone"]);
  const tagsKey = findHeader(headers, ["tags", "tag", "topic", "category"]);
  const hintKey = findHeader(headers, ["hint"]);
  const noteKey = findHeader(headers, ["note", "notes", "comment"]);
  const explanationKey = findHeader(headers, ["explanation", "explain", "why", "grammar_explanation", "long_hint"]);
  const levelKey = findHeader(headers, ["level", "cefr", "difficulty_level"]);
  const alternativesKey = findHeader(headers, ["alternatives", "alt", "accepted", "accepted_answers"]);
  const sentenceIdKey = findHeader(headers, ["sentence_id", "id", "source_id"]);
  const rows = [];
  for (const it of items) {
    const english = optionalCsvValue(it, englishKey);
    const target = optionalCsvValue(it, targetKey);
    if (!english || !target) continue;
    const row = {
      deck,
      set_name: setName,
      english,
      target,
      times_seen: 0,
      times_correct: 0,
      times_wrong: 0,
      streak: 0,
      last_seen: null,
      next_due: null,
      difficulty: 1.0
    };
    const optionalFields = {
      register: optionalCsvValue(it, registerKey),
      tags: optionalCsvValue(it, tagsKey),
      hint: optionalCsvValue(it, hintKey),
      note: optionalCsvValue(it, noteKey),
      explanation: optionalCsvValue(it, explanationKey),
      level: optionalCsvValue(it, levelKey),
      alternatives: optionalCsvValue(it, alternativesKey),
      sentence_id: optionalCsvValue(it, sentenceIdKey)
    };
    for (const [k, v] of Object.entries(optionalFields)) if (v) row[k] = v;
    rows.push(row);
  }
  if (rows.length === 0) throw new Error("No valid sentence pairs found in the file.");
  await DB.bulkInsert("sentence_pairs", rows);
  return rows.length;
}
function guidedRowHasEvidence(row) {
  return +(row.guided_success_at || 0) > +(row.explicit_unknown_at || 0);
}
function guidedSkillKey(row) {
  return String(row?.skill_id || row?.guided_key || row?.id || "");
}
function guidedSkillGroups(rows) {
  const groups = new Map();
  for (const row of rows || []) {
    const key = guidedSkillKey(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}
function guidedSkillDone(skillRows, spec = runtime.guidedPractice) {
  if (!skillRows?.length) return true;
  const needed = Math.max(1, +(spec?.evidencePerSkill || 1));
  // Sum each row's own consecutive-correct streak, capping each row's
  // contribution at `needed`. A skill covered by a single row now
  // genuinely requires that row to be answered correctly `needed` times
  // IN A ROW (a wrong answer resets that row's streak to 0, per the
  // existing scoring code) rather than just once, ever. A skill spread
  // across several rows can also be evidenced by different rows each
  // being answered correctly on separate occasions.
  const evidenced = skillRows.reduce((n, row) => n + Math.min(+(row.streak || 0), needed), 0);
  if (evidenced < needed) return false;
  // Never make a guided phase mathematically impossible. Well-formed
  // grammar specs contain transfer rows (enforced by the curriculum
  // adapter and integrity tests). If an older/imported spec does not,
  // the required evidence count still closes the phase instead of
  // repeating the same cards forever.
  const transferRows = skillRows.filter(row => row.skill_stage === "transfer");
  if (spec?.requireTransfer && transferRows.length && !transferRows.some(guidedRowHasEvidence)) return false;
  return true;
}
function guidedRowDone(row, spec = runtime.guidedPractice, allRows = null) {
  if (!spec) return false;
  const streak = row.streak | 0,
    correct = row.times_correct | 0;
  if (spec.target === "grammar_skill") {
    const rows = allRows || [row];
    return guidedSkillDone(guidedSkillGroups(rows).get(guidedSkillKey(row)) || [row], spec);
  }
  if (spec.target === "recognition") return correct >= 1;
  if (spec.target === "book_adaptive") return +(row.guided_success_at || 0) >= (+spec.reviewCutoff || 0);
  if (["memorise", "grammar_recall"].includes(spec.target)) return +(row.guided_full_recall_at || 0) > +(row.explicit_unknown_at || 0);
  if (spec.target === "grammar") return streak >= 2 && correct >= 2;
  if (spec.target === "sentence") return streak >= 3 && correct >= 3;
  if (spec.target === "review") {
    const seen = row.last_seen ? Date.parse(row.last_seen) : 0;
    return seen >= (+spec.reviewCutoff || 0) && streak > 0;
  }
  return streak >= 2;
}
function guidedProgressForRows(rows, spec = runtime.guidedPractice) {
  if (spec?.target === "grammar_skill") {
    const groups = [...guidedSkillGroups(rows).values()];
    const total = groups.length,
      mastered = groups.filter(group => guidedSkillDone(group, spec)).length;
    return {
      total,
      mastered,
      new: Math.max(0, total - mastered),
      due: Math.max(0, total - mastered),
      percent: total ? Math.round(mastered / total * 100) : 100,
      is_complete: total === 0 || mastered === total
    };
  }
  const total = rows.length,
    mastered = rows.filter(r => guidedRowDone(r, spec, rows)).length;
  return {
    total,
    mastered,
    new: Math.max(0, total - mastered),
    due: Math.max(0, total - mastered),
    percent: total ? Math.round(mastered / total * 100) : 100,
    is_complete: total === 0 || mastered === total
  };
}
async function pruneCompletedGuidedQueue(table, queue) {
  if (!runtime.guidedPractice || runtime.currentSetName !== runtime.guidedPractice.setName || !queue?.length) return queue || [];
  const rows = await DB.getAll(table, runtime.currentDeck, runtime.currentSetName);
  return queue.filter(row => !guidedRowDone(row, runtime.guidedPractice, rows));
}
