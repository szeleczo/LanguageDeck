import { PROGRESS_COUNTER_FIELDS, PROGRESS_DATE_STATE_FIELDS, PROGRESS_LOCAL_PREFIXES, PROGRESS_PENDING_KEY, PROGRESS_STATE_FIELDS } from "./constants.js";
import { normTxt } from "../engine/schedule.js";
import { DB } from "./database.js";
import { syncRowIntoLiveItems } from "../practice/match.js";
import { flushPracticeWrites } from "../engine/queue.js";
import { runtime } from "./state.js";
export { applyPendingProgressTransfers, applyProgressSyncState, collectProgressLocalStorage, progressPracticeRecord, progressRowActivity, progressTimestamp, repairNumericPracticeDatesV4511 };

function progressTimestamp(value) {
  if (value == null || value === "") return 0;
  if (typeof value === "number" || /^\d{10,13}$/.test(value)) {
    const t = +value;
    return Number.isFinite(t) && Math.abs(t) <= 8640000000000000 ? t : 0;
  }
  const n = Date.parse(value);
  return Number.isFinite(n) ? n : 0;
}
import {channels} from "../engine/learning.js";
function progressRowActivity(state = {}) {
  return Math.max(recallActivity(state),...channels.map(k=>progressTimestamp(state[k]?.at)));
}
function recallActivity(state){
  return Math.max(progressTimestamp(state.guided_last_answer_at), progressTimestamp(state.full_recall_at), progressTimestamp(state.explicit_unknown_at), progressTimestamp(state.last_seen), progressTimestamp(state.article_last_seen), progressTimestamp(state.last_correct), progressTimestamp(state.last_wrong), progressTimestamp(state.first_seen));
}
function progressRowState(row) {
  const out = {};
  for (const key of PROGRESS_STATE_FIELDS) if (Object.prototype.hasOwnProperty.call(row || {}, key)) out[key] = row[key];
  return out;
}
function progressPracticeRecord(table, row) {
  return {
    table,
    deck: row.deck || "",
    setName: row.set_name || "",
    english: row.english || "",
    target: row.target || "",
    lexemeId: row.lexeme_id || row.lexemeId || "",
    skillId: row.skill_id || row.skillId || "",
    state: progressRowState(row)
  };
}
function progressPracticeKey(item, loose = false) {
  const identity = item.lexemeId || item.skillId || "";
  const set = loose ? "" : normTxt(item.setName || "");
  return [item.table, item.deck || "", set, normTxt(identity), normTxt(item.english || ""), normTxt(item.target || "")].join("|");
}
function progressLocalRowKeys(table, row) {
  const item = progressPracticeRecord(table, row);
  const keys = [progressPracticeKey(item, false), progressPracticeKey(item, true)];
  if (item.lexemeId || item.skillId) keys.push([table, item.deck || "", "id", normTxt(item.lexemeId || item.skillId)].join("|"));
  return [...new Set(keys)];
}
function normalizePracticeStateDates(state = {}) {
  const out = {
    ...state
  };
  for (const field of PROGRESS_DATE_STATE_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(out, field)) continue;
    const value = out[field];
    if (value == null || value === "") continue;
    if (field.startsWith("guided_") || field === "explicit_unknown_at" || field === "full_recall_at") {
      out[field] = progressTimestamp(value);
    } else if (typeof value === "number" || /^\d{10,13}$/.test(value)) {
      const t = progressTimestamp(value);
      if (t) out[field] = new Date(t).toISOString();else delete out[field];
    }
  }
  return out;
}
function mergePracticeState(row, incomingState = {}) {
  incomingState = normalizePracticeStateDates(incomingState);
  row = {
    ...row,
    ...normalizePracticeStateDates(progressRowState(row))
  };
  const localState = progressRowState(row),
    incomingActivity = recallActivity(incomingState),
    localActivity = recallActivity(localState);
  const incomingSeen = +incomingState.times_seen || 0,
    localSeen = +localState.times_seen || 0;
  const incomingNewer = incomingActivity > localActivity || incomingActivity === localActivity && incomingSeen > localSeen;
  const merged = {
    ...row
  };
  for (const field of PROGRESS_STATE_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(incomingState, field)) continue;
    if(channels.includes(field)){
      const x=incomingState[field];
      if(x?.at>(merged[field]?.at||0))merged[field]=x;
      continue;
    }
    if (PROGRESS_COUNTER_FIELDS.has(field)) merged[field] = Math.max(+merged[field] || 0, +incomingState[field] || 0);else if (incomingNewer || !Object.prototype.hasOwnProperty.call(merged, field)) merged[field] = incomingState[field];
  }
  return {
    row: merged,
    changed: JSON.stringify(progressRowState(merged)) !== JSON.stringify(localState),
    incomingNewer
  };
}
function mergeEvidence(local = {}, incoming = {}) {
  const out = {};
  for (const channel of new Set([...Object.keys(local || {}), ...Object.keys(incoming || {})])) {
    const a = local[channel] || {},
      b = incoming[channel] || {};
    out[channel] = {
      seen: Math.max(+a.seen || 0, +b.seen || 0),
      correct: Math.max(+a.correct || 0, +b.correct || 0),
      wrong: Math.max(+a.wrong || 0, +b.wrong || 0),
      lastAt: Math.max(+a.lastAt || 0, +b.lastAt || 0)
    };
  }
  return out;
}
function mergeStoryKnowledgeState(local = {}, incoming = {}, incomingNewer = false) {
  const base = incomingNewer ? {
    ...local,
    ...incoming
  } : {
    ...incoming,
    ...local
  };
  for (const key of ["lvl", "readingMisses", "fullRecallAt", "explicitUnknownAt", "lastTapBlock"]) base[key] = Math.max(+local[key] || 0, +incoming[key] || 0);
  for (const key of ["collected", "excluded", "handedOff"]) base[key] = !!local[key] || !!incoming[key];
  return base;
}
function mergeReadingItem(local, incoming) {
  if (!local) return incoming;
  const localAt = progressTimestamp(local.lastSeen),
    incomingAt = progressTimestamp(incoming.lastSeen),
    incomingNewer = incomingAt > localAt;
  const base = incomingNewer ? {
    ...local,
    ...incoming
  } : {
    ...incoming,
    ...local
  };
  base.evidence = mergeEvidence(local.evidence, incoming.evidence);
  base.recognitionStrength = Math.max(+local.recognitionStrength || 0, +incoming.recognitionStrength || 0, +local.storyState?.lvl || 0, +incoming.storyState?.lvl || 0);
  const localActiveAt = +local.activeRecallUpdatedAt || 0,
    incomingActiveAt = +incoming.activeRecallUpdatedAt || 0;
  base.activeRecallStrength = incomingActiveAt > localActiveAt ? +incoming.activeRecallStrength || 0 : localActiveAt > incomingActiveAt ? +local.activeRecallStrength || 0 : Math.max(+local.activeRecallStrength || 0, +incoming.activeRecallStrength || 0);
  base.activeRecallUpdatedAt = Math.max(localActiveAt, incomingActiveAt);
  base.recognitionUpdatedAt = Math.max(+local.recognitionUpdatedAt || 0, +incoming.recognitionUpdatedAt || 0);
  base.strength = Math.max(+local.strength || 0, +incoming.strength || 0, +local.lvl || 0, +incoming.lvl || 0, base.recognitionStrength, Math.min(4, base.activeRecallStrength));
  base.lvl = base.strength;
  base.storyState = mergeStoryKnowledgeState(local.storyState, incoming.storyState, incomingNewer);
  base.storyState.lvl = Math.max(+base.storyState.lvl || 0, base.recognitionStrength);
  base.lastSeen = Math.max(+local.lastSeen || 0, +incoming.lastSeen || 0) || (incomingNewer ? incoming.lastSeen : local.lastSeen);
  return base;
}
function mergeGenericKnowledge(local, incoming) {
  if (!local) return incoming;
  const localAt = progressTimestamp(local.lastSeen || local.lastOpened),
    incomingAt = progressTimestamp(incoming.lastSeen || incoming.lastOpened),
    incomingNewer = incomingAt > localAt;
  const base = incomingNewer ? {
    ...local,
    ...incoming
  } : {
    ...incoming,
    ...local
  };
  if (Object.prototype.hasOwnProperty.call(local, "lvl") || Object.prototype.hasOwnProperty.call(incoming, "lvl")) base.lvl = Math.max(+local.lvl || 0, +incoming.lvl || 0);
  if (local.storyState || incoming.storyState) base.storyState = mergeStoryKnowledgeState(local.storyState, incoming.storyState, incomingNewer);
  return base;
}
function progressLocalStateScore(obj = {}) {
  return [+(obj.blockClock || obj.clock || 0), +(obj.position || 0), Array.isArray(obj.completedScenes) ? obj.completedScenes.length : 0].reduce((n, x) => n + x, 0);
}
function progressLocalUpdatedAt(obj = {}) {
  return +(obj.updatedAt || obj.lastOpened || 0);
}
function mergeLocalProgressValue(localRaw, incomingRaw) {
  let a = null,
    b = null;
  try {
    a = localRaw ? JSON.parse(localRaw) : null;
  } catch (_) {}
  try {
    b = incomingRaw ? JSON.parse(incomingRaw) : null;
  } catch (_) {}
  if (!b) return localRaw;
  if (!a) return incomingRaw;
  const aAt = progressLocalUpdatedAt(a),
    bAt = progressLocalUpdatedAt(b);
  if (bAt !== aAt) return bAt > aAt ? incomingRaw : localRaw;
  return progressLocalStateScore(b) > progressLocalStateScore(a) ? incomingRaw : localRaw;
}
function collectProgressLocalStorage() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !PROGRESS_LOCAL_PREFIXES.some(prefix => key.startsWith(prefix))) continue;
    out[key] = localStorage.getItem(key);
  }
  return out;
}
async function savePendingProgress(items) {
  if (!items.length) {
    localStorage.removeItem(PROGRESS_PENDING_KEY);
    return;
  }
  localStorage.setItem(PROGRESS_PENDING_KEY, JSON.stringify({
    version: 1,
    updatedAt: Date.now(),
    items
  }));
}
async function mergeProgressPracticeItems(items = [], retainUnmatched = true) {
  const localWords = await DB.getAllRecords("word_pairs"),
    localSentences = await DB.getAllRecords("sentence_pairs"),
    index = new Map();
  for (const [table, rows] of [["word_pairs", localWords], ["sentence_pairs", localSentences]]) for (const row of rows) for (const key of progressLocalRowKeys(table, row)) {
    const bucket = index.get(key) || [];
    bucket.push(row);
    index.set(key, bucket);
  }
  const unique = key => {
    const rows = key ? index.get(key) || [] : [];
    return rows.length === 1 ? rows[0] : null;
  };
  let updated = 0,
    keptLocal = 0;
  const unmatched = [];
  for (const item of items) {
    const exact = progressPracticeKey(item, false),
      loose = progressPracticeKey(item, true),
      idKey = item.lexemeId || item.skillId ? [item.table, item.deck || "", "id", normTxt(item.lexemeId || item.skillId)].join("|") : "";
    const row = index.has(exact) ? unique(exact) : item.setName ? null : index.has(loose) ? unique(loose) : unique(idKey);
    if (!row) {
      if (retainUnmatched) unmatched.push(item);
      continue;
    }
    const merged = mergePracticeState(row, item.state || {});
    if (merged.changed) {
      await DB.update(item.table, merged.row);
      Object.assign(row, merged.row);
      syncRowIntoLiveItems(row, item.table);
      updated++;
    } else keptLocal++;
  }
  return {
    updated,
    keptLocal,
    unmatched
  };
}
async function mergeProgressShared(shared = {}) {
  let updated = 0;
  for (const incoming of shared.reading_items || []) {
    if (!incoming?.key) continue;
    const local = await DB.getRecord("reading_items", incoming.key);
    const merged = mergeReadingItem(local, incoming);
    await DB.putRecord("reading_items", merged);
    updated++;
  }
  for (const incoming of shared.reading_patterns || []) {
    if (!incoming?.key) continue;
    const local = await DB.getRecord("reading_patterns", incoming.key);
    await DB.putRecord("reading_patterns", mergeGenericKnowledge(local, incoming));
    updated++;
  }
  for (const incoming of shared.reading_units || []) {
    if (!incoming?.key) continue;
    const local = await DB.getRecord("reading_units", incoming.key);
    await DB.putRecord("reading_units", mergeGenericKnowledge(local, incoming));
    updated++;
  }
  return updated;
}
function mergeProgressLocal(local = {}) {
  let updated = 0;
  for (const [key, incomingRaw] of Object.entries(local || {})) {
    if (!PROGRESS_LOCAL_PREFIXES.some(prefix => key.startsWith(prefix))) continue;
    const existing = localStorage.getItem(key),
      merged = mergeLocalProgressValue(existing, incomingRaw);
    if (merged && merged !== existing) {
      localStorage.setItem(key, merged);
      updated++;
    }
  }
  return updated;
}
async function mergeTransfer(state, {
  retainUnmatched = true,
  notify = true
} = {}) {
  if (!state || !Array.isArray(state.practice) || !state.shared || typeof state.local !== "object") throw new Error("Live sync state is incomplete or damaged.");
  await flushPracticeWrites();
  const pending = readPending();
  const practice = await mergeProgressPracticeItems(state.practice, retainUnmatched);
  const sharedUpdated = await mergeProgressShared(state.shared);
  const localUpdated = mergeProgressLocal(state.local);
  const combined = [...new Map([...pending, ...practice.unmatched].map(item => [JSON.stringify(item), item])).values()];
  await savePendingProgress(combined);
  if (notify) {
    try {
      window.dispatchEvent(new CustomEvent("languagedeck:progress-imported", {
        detail: {
          practiceUpdated: practice.updated,
          sharedUpdated,
          localUpdated,
          pending: combined.length
        }
      }));
    } catch (_) {}
  }
  return {
    practiceUpdated: practice.updated,
    keptLocal: practice.keptLocal,
    sharedUpdated,
    localUpdated,
    pending: combined.length
  };
}
async function retryTransfer() {
  const pending = {
    items: readPending()
  };
  if (!pending?.items?.length) return {
    updated: 0,
    pending: 0
  };
  const res = await mergeProgressPracticeItems(pending.items, true);
  await savePendingProgress(res.unmatched);
  return {
    updated: res.updated,
    pending: res.unmatched.length
  };
}
async function repairNumericPracticeDatesV4511() {
  const marker = "ld-repair-practice-dates-5.0.0";
  if (localStorage.getItem(marker) === "done") return 0;
  let changed = 0;
  for (const table of ["word_pairs", "sentence_pairs"]) {
    const rows = await DB.getAllRecords(table);
    for (const row of rows) {
      let dirty = false;
      for (const field of PROGRESS_DATE_STATE_FIELDS) {
        if (row[field] == null || row[field] === "") continue;
        if (field.startsWith("guided_") || field === "explicit_unknown_at" || field === "full_recall_at") {
          const ms=progressTimestamp(row[field]);
          if (ms && row[field] !== ms) { row[field]=ms; dirty=true; }
        } else if (typeof row[field] === "number" && progressTimestamp(row[field])) {
          row[field] = new Date(row[field]).toISOString();
          dirty = true;
        }
      }
      if (dirty) {
        await DB.update(table, row);
        changed++;
      }
    }
  }
  localStorage.setItem(marker, "done");
  return changed;
}
function runTransfer(fn) {
  const job = runtime.transferTail.then(fn);
  runtime.transferTail = job.catch(() => {});
  return job;
}
function readPending() {
  const data = JSON.parse(localStorage.getItem(PROGRESS_PENDING_KEY) || "{\"items\":[]}");
  if (!Array.isArray(data.items)) throw Error("Invalid pending sync data");
  return data.items;
}
function applyProgressSyncState(...args) {
  return runTransfer(() => mergeTransfer(...args));
}
function applyPendingProgressTransfers() {
  return runTransfer(retryTransfer);
}
