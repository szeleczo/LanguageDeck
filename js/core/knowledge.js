import { KNOWLEDGE_CHANNELS, KNOWLEDGE_LOCKS, KNOWLEDGE_SCHEMA_VERSION, dbAll, dbDelete, dbGet, dbPut } from "./constants.js";
import { LANG } from "../config.js";
export { activeRecallStrength, decorateKnowledgeRow, migrateSharedKnowledge, recordKnowledgeEvidence };

function emptyKnowledgeChannel() {
  return {
    seen: 0,
    correct: 0,
    wrong: 0,
    lastAt: 0
  };
}
function normalizeKnowledgeEvidence(value) {
  const out = {};
  for (const channel of KNOWLEDGE_CHANNELS) {
    const src = value?.[channel] || {};
    out[channel] = {
      seen: +src.seen || 0,
      correct: +src.correct || 0,
      wrong: +src.wrong || 0,
      lastAt: +src.lastAt || 0
    };
  }
  return out;
}
function activeRecallStrength(row) {
  return Math.max(0, Math.min(5, +row?.activeRecallStrength || 0));
}
function recognitionStrength(row) {
  return Math.max(0, Math.min(4, Math.max(+row?.recognitionStrength || 0, +row?.storyState?.lvl || 0)));
}
function sharedKnowledgeStrength(row) {
  return Math.max(+(row?.strength || 0), +(row?.lvl || 0), recognitionStrength(row), Math.min(4, activeRecallStrength(row)));
}
function decorateKnowledgeRow(row, language, id) {
  const src = row || {},
    story = src.storyState || {},
    evidence = normalizeKnowledgeEvidence(src.evidence),
    active = activeRecallStrength(src),
    recognition = Math.max(recognitionStrength(src), +story.lvl || 0),
    strength = Math.max(sharedKnowledgeStrength(src), recognition, Math.min(4, active));
  if ((+story.lvl || 0) > 0) {
    evidence.reading.seen = Math.max(evidence.reading.seen, 1);
    evidence.reading.correct = Math.max(evidence.reading.correct, (+story.lvl || 0) >= 2 ? 1 : 0);
    evidence.reading.wrong = Math.max(evidence.reading.wrong, +story.readingMisses || 0);
    evidence.reading.lastAt = Math.max(evidence.reading.lastAt, +src.lastSeen || 0);
  }
  return {
    ...src,
    key: `${language}|${id}`,
    schemaVersion: KNOWLEDGE_SCHEMA_VERSION,
    language,
    itemKey: id,
    lexeme_id: id,
    kind: "word",
    recognitionStrength: recognition,
    activeRecallStrength: active,
    strength,
    lvl: strength,
    evidence,
    storyState: {
      ...story,
      lvl: Math.max(+story.lvl || 0, recognition)
    }
  };
}
async function withKnowledgeLock(key, work) {
  const previous = KNOWLEDGE_LOCKS.get(key) || Promise.resolve(),
    current = previous.catch(() => {}).then(work);
  KNOWLEDGE_LOCKS.set(key, current);
  try {
    return await current;
  } finally {
    if (KNOWLEDGE_LOCKS.get(key) === current) KNOWLEDGE_LOCKS.delete(key);
  }
}
async function recordKnowledgeEvidence({
  language = LANG,
  lexemeId,
  channel = "words",
  seen = 0,
  correct = 0,
  wrong = 0,
  lastAt = Date.now(),
  strength = 0,
  sourceMode = "",
  absolute = false,
  storyState = null,
  strengthMode = "max"
}) {
  if (!lexemeId || !KNOWLEDGE_CHANNELS.includes(channel)) return null;
  const key = `${language}|${lexemeId}`;
  return withKnowledgeLock(key, async () => {
    const prev = decorateKnowledgeRow(await dbGet("reading_items", key), language, lexemeId),
      evidence = normalizeKnowledgeEvidence(prev.evidence),
      slot = evidence[channel] || emptyKnowledgeChannel();
    slot.seen = absolute ? Math.max(slot.seen, +seen || 0) : slot.seen + (+seen || 0);
    slot.correct = absolute ? Math.max(slot.correct, +correct || 0) : slot.correct + (+correct || 0);
    slot.wrong = absolute ? Math.max(slot.wrong, +wrong || 0) : slot.wrong + (+wrong || 0);
    slot.lastAt = Math.max(slot.lastAt, +lastAt || 0);
    evidence[channel] = slot;
    let active = activeRecallStrength(prev),
      recognition = recognitionStrength(prev);
    if (channel === "words" && +strength > 0) active = strengthMode === "exact" ? Math.max(0, Math.min(5, +strength || 0)) : Math.max(active, Math.max(0, Math.min(5, +strength || 0)));
    if (channel === "reading" && +strength > 0) recognition = Math.max(recognition, Math.max(0, Math.min(4, +strength || 0)));
    const previousStory = prev.storyState || {},
      mergedStory = storyState ? {
        ...previousStory,
        ...storyState,
        lvl: Math.max(+previousStory.lvl || 0, +(storyState.lvl || 0), recognition),
        fullRecallAt: Math.max(+previousStory.fullRecallAt || 0, +storyState.fullRecallAt || 0),
        explicitUnknownAt: Math.max(+previousStory.explicitUnknownAt || 0, +storyState.explicitUnknownAt || 0)
      } : previousStory,
      level = Math.max(sharedKnowledgeStrength(prev), recognition, Math.min(4, active)),
      row = decorateKnowledgeRow({
        ...prev,
        evidence,
        recognitionStrength: recognition,
        activeRecallStrength: active,
        activeRecallUpdatedAt: channel === "words" ? Math.max(+prev.activeRecallUpdatedAt || 0, +lastAt || 0) : +prev.activeRecallUpdatedAt || 0,
        recognitionUpdatedAt: channel === "reading" ? Math.max(+prev.recognitionUpdatedAt || 0, +lastAt || 0) : +prev.recognitionUpdatedAt || 0,
        strength: level,
        lvl: level,
        lastSeen: Math.max(+prev.lastSeen || 0, +lastAt || 0),
        sourceMode: sourceMode || prev.sourceMode || "",
        storyState: mergedStory
      }, language, lexemeId);
    await dbPut("reading_items", row);
    return row;
  });
}
async function migrateSharedKnowledge(language = LANG, canonicalize = id => id) {
  const rows = (await dbAll("reading_items")).filter(row => row.language === language || String(row.key || "").startsWith(language + "|"));
  for (const rawRow of rows) {
    const raw = rawRow.lexeme_id || rawRow.itemKey || String(rawRow.key || "").slice(language.length + 1),
      id = canonicalize(raw);
    if (!id) continue;
    const row = decorateKnowledgeRow(rawRow, language, id);
    await dbPut("reading_items", row);
    if (rawRow.key && rawRow.key !== row.key) await dbDelete("reading_items", rawRow.key);
  }
  const marker = `ld-shared-knowledge-v4:${language}`;
  if (localStorage.getItem(marker) === "done") return;
  const wordRows = (await dbAll("word_pairs")).filter(row => row.deck === language && row.lexeme_id),
    wordTotals = new Map();
  for (const row of wordRows) {
    const id = canonicalize(row.lexeme_id);
    if (!id) continue;
    const cur = wordTotals.get(id) || {
      seen: 0,
      correct: 0,
      wrong: 0,
      strength: 0,
      lastAt: 0
    };
    cur.seen += +row.times_seen || 0;
    cur.correct += +row.times_correct || 0;
    cur.wrong += +row.times_wrong || 0;
    const stored = row.progressive_level !== undefined && row.progressive_level !== null && row.progressive_level !== "" ? Math.max(1, Math.min(5, (+row.progressive_level || 0) + 1)) : 0,
      legacy = (row.streak | 0) >= 5 ? 5 : (row.streak | 0) >= 3 ? 4 : (row.times_correct | 0) > 0 ? 2 : (row.times_seen | 0) > 0 ? 1 : 0;
    cur.strength = Math.max(cur.strength, stored, legacy);
    cur.lastAt = Math.max(cur.lastAt, Date.parse(row.last_seen || "") || 0);
    wordTotals.set(id, cur);
  }
  for (const [id, total] of wordTotals) await recordKnowledgeEvidence({
    language,
    lexemeId: id,
    channel: "words",
    ...total,
    absolute: true,
    sourceMode: "migration-v4"
  });
  const sentenceRows = (await dbAll("sentence_pairs")).filter(row => row.deck === language && (row.lexeme_refs || row.lexemeRefs));
  for (const row of sentenceRows) {
    const refs = Array.isArray(row.lexemeRefs) ? row.lexemeRefs : String(row.lexeme_refs || row.lexemeRefs || "").split("|");
    for (const raw of refs.map(x => String(x).trim()).filter(Boolean)) {
      const id = canonicalize(raw);
      await recordKnowledgeEvidence({
        language,
        lexemeId: id,
        channel: "grammar_context",
        seen: +row.times_seen || 0,
        correct: +row.times_correct || 0,
        wrong: +row.times_wrong || 0,
        lastAt: Date.parse(row.last_seen || "") || 0,
        strength: 0,
        absolute: true,
        sourceMode: "migration-v4"
      });
    }
  }
  localStorage.setItem(marker, "done");
}
function wordKnowledgeLevel(row) {
  return Math.max(+(row?.lvl || 0), +(row?.storyState?.lvl || 0));
}
