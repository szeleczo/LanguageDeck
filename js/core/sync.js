import { KNOWLEDGE_CHANNELS, KNOWLEDGE_SCHEMA_VERSION, LIVE_SYNC_CHUNK, LIVE_SYNC_CURSOR_OVERLAP_MS, LIVE_SYNC_DEBOUNCE_MS, LIVE_SYNC_HEARTBEAT_MS, LIVE_SYNC_MIN_SEND_MS, LIVE_SYNC_PROTOCOL, LIVE_SYNC_SIGNAL_PREFIX, PROGRESS_DEVICE_KEY, PROGRESS_LOCAL_PREFIXES, PROGRESS_PEERS_KEY, PROGRESS_STATE_FIELDS, QR_JSQR_CACHE_KEY, QR_JSQR_GIT_BLOB, QR_JSQR_LOCAL, QR_JSQR_REMOTE, QR_WIRE_FORMAT, QR_WIRE_TIME_FIELDS, QR_WIRE_VERSION } from "./constants.js";
import { applyProgressSyncState, collectProgressLocalStorage, progressPracticeRecord, progressRowActivity, progressTimestamp } from "./progress.js";
import { LANG } from "../config.js";
import { flushPracticeWrites } from "../engine/queue.js";
import { DB } from "./database.js";
import { runtime } from "./state.js";
import { $ } from "../ui/elements.js";
export { cancelLiveSyncPairing, createProgressDeltaWire, liveSyncCandidateStats, liveSyncMarkDirty, progressDeviceId, progressSyncStateFromDeltaWire, scanLiveSyncAnswer, startLiveSyncHost, startLiveSyncJoin, stopLiveSyncPeer, stopQrCamera };

function progressDeviceId() {
  let id = localStorage.getItem(PROGRESS_DEVICE_KEY) || "";
  if (!id) {
    const b = new Uint8Array(9);
    crypto.getRandomValues(b);
    id = qrBytesToB64(b);
    localStorage.setItem(PROGRESS_DEVICE_KEY, id);
  }
  return id;
}
function progressPeerCursors() {
  try {
    const x = JSON.parse(localStorage.getItem(PROGRESS_PEERS_KEY) || "{}");
    return x && typeof x === "object" ? x : {};
  } catch (_) {
    return {};
  }
}
function saveProgressPeerCursor(sourceId, at) {
  if (!sourceId || sourceId === progressDeviceId()) return;
  const peers = progressPeerCursors(),
    value = Math.max(+peers[sourceId] || 0, +at || 0);
  peers[sourceId] = value;
  const entries = Object.entries(peers).sort((a, b) => (+b[1] || 0) - (+a[1] || 0)).slice(0, 12);
  localStorage.setItem(PROGRESS_PEERS_KEY, JSON.stringify(Object.fromEntries(entries)));
}
function qrBytesToB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function qrB64ToBytes(s) {
  s = String(s || "").replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const raw = atob(s),
    out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
async function qrTransform(bytes, kind) {
  const ctor = kind === "gzip" ? globalThis.CompressionStream : globalThis.DecompressionStream;
  if (!ctor) throw new Error(`${kind} compression is not available in this browser.`);
  const stream = new Blob([bytes]).stream().pipeThrough(new ctor("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function qrPackBytes(value) {
  const raw = new TextEncoder().encode(JSON.stringify(value));
  if (globalThis.CompressionStream) {
    try {
      return {
        alg: "g",
        bytes: await qrTransform(raw, "gzip")
      };
    } catch (_) {}
  }
  return {
    alg: "r",
    bytes: raw
  };
}
async function qrUnpackBytes(bytes, alg) {
  const raw = alg === "g" ? await qrTransform(bytes, "gunzip") : bytes;
  return JSON.parse(new TextDecoder().decode(raw));
}
async function qrDigest(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return qrBytesToB64(hash).slice(0, 22);
}
function qrTransferId() {
  const b = new Uint8Array(6);
  crypto.getRandomValues(b);
  return qrBytesToB64(b);
}
function qrWireTime(value) {
  const ms = progressTimestamp(value);
  return ms ? ms / 1000 : 0;
}
function qrUnwireTime(value) {
  return +value > 0 ? Math.round(+value * 1000) : 0;
}
function qrUnwireIsoTime(value) {
  const ms = qrUnwireTime(value);
  return ms ? new Date(ms).toISOString() : null;
}
function qrWireState(state = {}) {
  const out = [];
  PROGRESS_STATE_FIELDS.forEach((field, index) => {
    if (!Object.prototype.hasOwnProperty.call(state, field)) return;
    let value = state[field];
    if (value === undefined || value === null || value === "") return;
    if (QR_WIRE_TIME_FIELDS.has(field)) value = qrWireTime(value);
    out.push(index, value);
  });
  return out;
}
function qrUnwireState(values = []) {
  const out = {};
  for (let i = 0; i + 1 < values.length; i += 2) {
    const field = PROGRESS_STATE_FIELDS[+values[i]];
    if (!field) continue;
    let value = values[i + 1];
    if (QR_WIRE_TIME_FIELDS.has(field)) value = qrUnwireIsoTime(value);
    out[field] = value;
  }
  return out;
}
function qrSharedActivity(row = {}) {
  let at = Math.max(progressTimestamp(row.lastSeen), progressTimestamp(row.lastOpened), +row.activeRecallUpdatedAt || 0, +row.recognitionUpdatedAt || 0, +row.updatedAt || 0);
  for (const ev of Object.values(row.evidence || {})) at = Math.max(at, +ev?.lastAt || 0);
  const st = row.storyState || {};
  return Math.max(at, +st.explicitUnknownAt || 0, +st.fullRecallAt || 0);
}
function qrLocalActivity(raw) {
  try {
    const o = JSON.parse(raw || "null") || {};
    return Math.max(progressTimestamp(o.updatedAt), progressTimestamp(o.lastOpened), progressTimestamp(o.completedAt), progressTimestamp(o.lastReviewAt));
  } catch (_) {
    return 0;
  }
}
function qrWireEvidence(evidence = {}) {
  return KNOWLEDGE_CHANNELS.map(ch => {
    const x = evidence[ch] || {};
    return [+x.seen || 0, +x.correct || 0, +x.wrong || 0, qrWireTime(x.lastAt)];
  });
}
function qrUnwireEvidence(rows = []) {
  const out = {};
  KNOWLEDGE_CHANNELS.forEach((ch, i) => {
    const x = rows[i] || [];
    out[ch] = {
      seen: +x[0] || 0,
      correct: +x[1] || 0,
      wrong: +x[2] || 0,
      lastAt: qrUnwireTime(x[3])
    };
  });
  return out;
}
function qrWireReadingItem(row) {
  return [row.key || "", +row.recognitionStrength || 0, +row.activeRecallStrength || 0, qrWireTime(row.activeRecallUpdatedAt), qrWireTime(row.recognitionUpdatedAt), +row.strength || 0, +row.lvl || 0, qrWireTime(row.lastSeen), qrWireEvidence(row.evidence), row.storyState || {}, row.sourceMode || ""];
}
function qrUnwireReadingItem(x) {
  const key = String(x?.[0] || ""),
    parts = key.split("|"),
    language = parts.shift() || LANG,
    id = parts.join("|");
  return {
    key,
    itemKey: id,
    lexeme_id: id,
    language,
    kind: "word",
    schemaVersion: KNOWLEDGE_SCHEMA_VERSION,
    recognitionStrength: +x[1] || 0,
    activeRecallStrength: +x[2] || 0,
    activeRecallUpdatedAt: qrUnwireTime(x[3]),
    recognitionUpdatedAt: qrUnwireTime(x[4]),
    strength: +x[5] || 0,
    lvl: +x[6] || 0,
    lastSeen: qrUnwireTime(x[7]),
    evidence: qrUnwireEvidence(x[8]),
    storyState: x[9] || {},
    sourceMode: x[10] || ""
  };
}
function qrWirePractice(item, dict) {
  const table = item.table === "sentence_pairs" ? 1 : 0,
    deck = dict.deck(item.deck || ""),
    identity = table ? item.skillId || "" : item.lexemeId || "";
  // Append card context. Older peers still read the first four fields.
  return [table, deck, identity, qrWireState(item.state || {}), dict.set(item.setName || ""), item.english || "", item.target || ""];
}
function qrUnwirePractice(x, decks, sets) {
  const table = +x[0] === 1 ? "sentence_pairs" : "word_pairs",
    identity = x[2] || "",
    out = {
      table,
      deck: decks[+x[1]] || "",
      setName: "",
      english: "",
      target: "",
      lexemeId: "",
      skillId: "",
      state: qrUnwireState(x[3] || [])
    };
  if (identity) {
    if (table === "sentence_pairs") out.skillId = identity;else out.lexemeId = identity;
    if (x.length >= 7) Object.assign(out, {setName:sets[+x[4]] || "",english:x[5]||"",target:x[6]||""});
    return out;
  }
  out.setName = sets[+x[4]] || "";
  out.english = x[5] || "";
  out.target = x[6] || "";
  return out;
}
function qrDictionary() {
  const decks = [],
    sets = [],
    deckMap = new Map(),
    setMap = new Map();
  const index = (map, arr, value) => {
    if (!map.has(value)) {
      map.set(value, arr.length);
      arr.push(value);
    }
    return map.get(value);
  };
  return {
    decks,
    sets,
    deck: value => index(deckMap, decks, value),
    set: value => index(setMap, sets, value)
  };
}
async function createProgressDeltaWire(since = 0, receiverId = "") {
  await flushPracticeWrites();
  const createdAt = Date.now(),
    sourceId = progressDeviceId(),
    dict = qrDictionary();
  const [words, sentences, items, patterns, units] = await Promise.all([DB.getAllRecords("word_pairs"), DB.getAllRecords("sentence_pairs"), DB.getAllRecords("reading_items"), DB.getAllRecords("reading_patterns"), DB.getAllRecords("reading_units")]);
  const practice = [...words.filter(r => progressRowActivity(r) > since || !since && (progressRowActivity(r) || (+r.times_seen || 0) > 0 || r.next_due != null)).map(r => progressPracticeRecord("word_pairs", r)), ...sentences.filter(r => progressRowActivity(r) > since || !since && (progressRowActivity(r) || (+r.times_seen || 0) > 0 || r.next_due != null)).map(r => progressPracticeRecord("sentence_pairs", r))];
  const changedItems = items.filter(r => qrSharedActivity(r) > since || !since),
    changedPatterns = patterns.filter(r => qrSharedActivity(r) > since || !since),
    changedUnits = units.filter(r => qrSharedActivity(r) > since || !since),
    local = [];
  for (const [key, raw] of Object.entries(collectProgressLocalStorage())) if (qrLocalActivity(raw) > since || !since) local.push([key, raw]);
  const wire = {
    f: QR_WIRE_FORMAT,
    v: QR_WIRE_VERSION,
    s: sourceId,
    r: receiverId || "",
    c: Math.floor(createdAt / 1000),
    b: Math.floor((+since || 0) / 1000),
    d: null
  };
  const p = practice.map(item => qrWirePractice(item, dict));
  wire.d = {
    k: [dict.decks, dict.sets],
    p,
    i: changedItems.map(qrWireReadingItem),
    g: changedPatterns,
    u: changedUnits,
    l: local
  };
  wire.n = {
    w: practice.filter(x => x.table === "word_pairs").length,
    s: practice.filter(x => x.table === "sentence_pairs").length,
    i: changedItems.length,
    g: changedPatterns.length,
    u: changedUnits.length,
    l: local.length
  };
  return wire;
}
function progressSyncStateFromDeltaWire(wire) {
  if (!wire || wire.f !== QR_WIRE_FORMAT || +wire.v !== QR_WIRE_VERSION || !wire.d) throw new Error("This is not a supported LanguageDeck live-sync delta.");
  const decks = wire.d.k?.[0] || [],
    sets = wire.d.k?.[1] || [],
    practice = (wire.d.p || []).map(x => qrUnwirePractice(x, decks, sets)),
    items = (wire.d.i || []).map(qrUnwireReadingItem),
    createdAt = qrUnwireTime(wire.c);
  const state = {
    createdAt: new Date(createdAt || Date.now()).toISOString(),
    practice,
    shared: {
      reading_items: items,
      reading_patterns: wire.d.g || [],
      reading_units: wire.d.u || []
    },
    local: Object.fromEntries(wire.d.l || [])
  };
  state.__deltaMeta = {
    sourceId: wire.s || "",
    receiverId: wire.r || "",
    createdAt: createdAt || Date.now(),
    baseSince: qrUnwireTime(wire.b)
  };
  return state;
}
function liveSyncElement(id) {
  return document.getElementById(id);
}
function liveSyncStatus(message, state = "") {
  const el = liveSyncElement("liveSyncStatus");
  if (el) {
    el.textContent = message;
    el.classList.toggle("connected", state === "connected");
    el.classList.toggle("connecting", state === "connecting");
  }
  const host = liveSyncElement("liveSyncHostBtn"),
    join = liveSyncElement("liveSyncJoinBtn"),
    disconnect = liveSyncElement("liveSyncDisconnectBtn"),
    busy = runtime.liveSyncActive || runtime.liveSyncConnecting;
  if (host) host.disabled = busy;
  if (join) join.disabled = busy;
  if (disconnect) disconnect.classList.toggle("hidden", !busy);
}
function liveSyncProgressLocalSignature() {
  const parts = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !PROGRESS_LOCAL_PREFIXES.some(prefix => key.startsWith(prefix))) continue;
    const raw = localStorage.getItem(key) || "";
    parts.push(`${key}:${raw.length}:${qrLocalActivity(raw)}`);
  }
  parts.sort();
  return parts.join("|");
}
function liveSyncStopTimers() {
  if (runtime.liveSyncSendTimer) {
    clearTimeout(runtime.liveSyncSendTimer);
    runtime.liveSyncSendTimer = null;
  }
  if (runtime.liveSyncWatchTimer) {
    clearInterval(runtime.liveSyncWatchTimer);
    runtime.liveSyncWatchTimer = null;
  }
  if (runtime.liveSyncHeartbeatTimer) {
    clearInterval(runtime.liveSyncHeartbeatTimer);
    runtime.liveSyncHeartbeatTimer = null;
  }
}
function liveSyncReset(message = "Not connected.") {
  liveSyncStopTimers();
  runtime.liveSyncActive = false;
  runtime.liveSyncConnecting = false;
  runtime.liveSyncRole = "";
  runtime.liveSyncPeerId = "";
  runtime.liveSyncPeerSeenMeAt = 0;
  runtime.liveSyncLastSendAt = 0;
  runtime.liveSyncLastReceiveAt = 0;
  runtime.liveSyncLastMessageAt = 0;
  runtime.liveSyncDirty = false;
  runtime.liveSyncSendBusy = false;
  runtime.liveSyncSendQueued = false;
  runtime.liveSyncRemoteApplyDepth = 0;
  runtime.liveSyncIncoming = null;
  runtime.liveSyncReceivedDeltas = 0;
  runtime.liveSyncSentDeltas = 0;
  runtime.liveSyncLocalSignature = liveSyncProgressLocalSignature();
  liveSyncStatus(message);
}
function liveSyncTotalRecords(wire) {
  const n = wire?.n || {};
  return (+n.w || 0) + (+n.s || 0) + (+n.i || 0) + (+n.g || 0) + (+n.u || 0) + (+n.l || 0);
}
function liveSyncMarkDirty(reason = "change") {
  if (!runtime.liveSyncActive || runtime.liveSyncRemoteApplyDepth > 0) return;
  runtime.liveSyncDirty = true;
  if (runtime.liveSyncSendTimer) return;
  const elapsed = Date.now() - runtime.liveSyncLastSendAt,
    delay = Math.max(LIVE_SYNC_DEBOUNCE_MS, LIVE_SYNC_MIN_SEND_MS - Math.max(0, elapsed));
  runtime.liveSyncSendTimer = setTimeout(() => {
    runtime.liveSyncSendTimer = null;
    liveSyncSendDelta(reason);
  }, delay);
}
async function liveSyncSelectedPairSummary(pc) {
  try {
    const stats = await pc.getStats();
    let pair = null;
    for (const x of stats.values()) if (x.type === "transport" && x.selectedCandidatePairId) pair = stats.get(x.selectedCandidatePairId);
    if (!pair) for (const x of stats.values()) if (x.type === "candidate-pair" && x.state === "succeeded" && x.nominated) {
      pair = x;
      break;
    }
    if (!pair) return "local peer path";
    const a = stats.get(pair.localCandidateId),
      b = stats.get(pair.remoteCandidateId),
      type = x => x?.candidateType || "unknown",
      protocol = (a?.protocol || b?.protocol || "").toUpperCase();
    return `${type(a)} ↔ ${type(b)}${protocol ? ` · ${protocol}` : ""}`;
  } catch (_) {
    return "local peer path";
  }
}
async function liveSyncSendDelta(reason = "change") {
  if (!runtime.liveSyncActive || !runtime.liveSyncChannel || runtime.liveSyncChannel.readyState !== "open" || !runtime.liveSyncPeerId) return;
  if (runtime.liveSyncSendBusy) {
    runtime.liveSyncSendQueued = true;
    return;
  }
  runtime.liveSyncSendBusy = true;
  runtime.liveSyncDirty = false;
  try {
    const since = Math.max(0, (+runtime.liveSyncPeerSeenMeAt || 0) - LIVE_SYNC_CURSOR_OVERLAP_MS),
      wire = await createProgressDeltaWire(since, runtime.liveSyncPeerId),
      count = liveSyncTotalRecords(wire);
    runtime.liveSyncLastSendAt = Date.now();
    if (!count) return;
    const packed = await qrPackBytes(wire),
      hash = await qrDigest(packed.bytes),
      id = qrTransferId();
    runtime.liveSyncChannel.send(JSON.stringify({
      t: "live-meta",
      v: LIVE_SYNC_PROTOCOL,
      id,
      alg: packed.alg,
      hash,
      size: packed.bytes.length,
      sourceId: wire.s,
      receiverId: wire.r,
      createdAt: qrUnwireTime(wire.c),
      count
    }));
    for (let i = 0; i < packed.bytes.length; i += LIVE_SYNC_CHUNK) {
      await liveSyncWaitBuffered(runtime.liveSyncChannel);
      runtime.liveSyncChannel.send(packed.bytes.slice(i, i + LIVE_SYNC_CHUNK));
    }
    await liveSyncWaitBuffered(runtime.liveSyncChannel, 64 * 1024);
    runtime.liveSyncChannel.send(JSON.stringify({
      t: "live-end",
      id
    }));
    runtime.liveSyncSentDeltas++;
    liveSyncStatus(`Connected · sent ${count} changed record${count === 1 ? "" : "s"} · ${runtime.liveSyncReceivedDeltas} incoming batch${runtime.liveSyncReceivedDeltas === 1 ? "" : "es"}.`, "connected");
  } catch (err) {
    stopLiveSyncPeer(`Live sync send failed: ${err.message || err}. Pair again to resume.`);
  } finally {
    runtime.liveSyncSendBusy = false;
    if (runtime.liveSyncSendQueued || runtime.liveSyncDirty) {
      runtime.liveSyncSendQueued = false;
      liveSyncMarkDirty("queued");
    }
  }
}
async function liveSyncFinishIncoming() {
  const incoming = runtime.liveSyncIncoming;
  if (!incoming || incoming.bytes < incoming.size) return;
  const bytes = new Uint8Array(incoming.size);
  let offset = 0;
  for (const chunk of incoming.chunks) {
    const part = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk),
      take = Math.min(part.length, bytes.length - offset);
    if (take <= 0) break;
    bytes.set(part.subarray(0, take), offset);
    offset += take;
  }
  if (offset !== incoming.size) throw new Error("Live sync length mismatch.");
  if ((await qrDigest(bytes)) !== incoming.hash) throw new Error("Live sync checksum failed.");
  const wire = await qrUnpackBytes(bytes, incoming.alg),
    state = progressSyncStateFromDeltaWire(wire),
    meta = state.__deltaMeta || {};
  if (meta.receiverId && meta.receiverId !== progressDeviceId()) throw new Error("This live delta was prepared for a different device.");
  runtime.liveSyncRemoteApplyDepth++;
  let res;
  try {
    res = await applyProgressSyncState(state, {
      notify: false
    });
  } finally {
    runtime.liveSyncRemoteApplyDepth = Math.max(0, runtime.liveSyncRemoteApplyDepth - 1);
  }
  if (meta.sourceId) saveProgressPeerCursor(meta.sourceId, meta.createdAt);
  runtime.liveSyncPeerId = meta.sourceId || runtime.liveSyncPeerId;
  runtime.liveSyncLastReceiveAt = Date.now();
  runtime.liveSyncReceivedDeltas++;
  runtime.liveSyncLocalSignature = liveSyncProgressLocalSignature();
  runtime.liveSyncIncoming = null;
  runtime.liveSyncChannel?.send(JSON.stringify({
    t: "live-ack",
    v: LIVE_SYNC_PROTOCOL,
    sourceId: meta.sourceId || "",
    at: meta.createdAt || Date.now()
  }));
  const changed = (res.practiceUpdated || 0) + (res.sharedUpdated || 0) + (res.localUpdated || 0);
  liveSyncStatus(`Connected · merged ${changed} row${changed === 1 ? "" : "s"} from peer · ${runtime.liveSyncSentDeltas} outgoing batch${runtime.liveSyncSentDeltas === 1 ? "" : "es"}.`, "connected");
  if (changed) try {
    window.dispatchEvent(new CustomEvent("languagedeck:progress-imported", {
      detail: {
        ...res,
        liveSync: true
      }
    }));
  } catch (_) {}
}
async function liveSyncHandleMessage(channel, ev) {
  if (channel !== runtime.liveSyncChannel) return;
  runtime.liveSyncLastMessageAt = Date.now();
  try {
    if (typeof ev.data === "string") {
      const msg = JSON.parse(ev.data || "{}");
      if (msg.t === "live-hello" && +msg.v === LIVE_SYNC_PROTOCOL && msg.id && msg.id !== progressDeviceId()) {
        runtime.liveSyncPeerId = msg.id;
        runtime.liveSyncPeerSeenMeAt = Math.max(runtime.liveSyncPeerSeenMeAt, +msg.p?.[progressDeviceId()] || 0);
        runtime.liveSyncActive = true;
        runtime.liveSyncConnecting = false;
        runtime.liveSyncLocalSignature = liveSyncProgressLocalSignature();
        const path = await liveSyncSelectedPairSummary(runtime.liveSyncPeer);
        liveSyncStatus(`Connected to ${String(runtime.liveSyncPeerId).slice(0, 8)}… · ${path}. Changes sync both ways while both apps stay open.`, "connected");
        stopQrCamera();
        liveSyncElement("qrTransferModal")?.classList.remove("active");
        liveSyncMarkDirty("initial");
        return;
      }
      if (msg.t === "live-meta" && +msg.v === LIVE_SYNC_PROTOCOL) {
        runtime.liveSyncIncoming = {
          id: msg.id,
          alg: msg.alg,
          hash: msg.hash,
          size: +msg.size || 0,
          bytes: 0,
          chunks: [],
          sourceId: msg.sourceId || "",
          createdAt: +msg.createdAt || 0,
          count: +msg.count || 0
        };
        return;
      }
      if (msg.t === "live-end") {
        if (runtime.liveSyncIncoming && (!msg.id || msg.id === runtime.liveSyncIncoming.id)) await liveSyncFinishIncoming();
        return;
      }
      if (msg.t === "live-ack" && msg.sourceId === progressDeviceId()) {
        runtime.liveSyncPeerSeenMeAt = Math.max(runtime.liveSyncPeerSeenMeAt, +msg.at || 0);
        return;
      }
      if (msg.t === "live-ping") {
        channel.send(JSON.stringify({
          t: "live-pong",
          at: msg.at || Date.now()
        }));
        return;
      }
      if (msg.t === "live-pong") return;
      return;
    }
    if (!runtime.liveSyncIncoming) return;
    const buf = ev.data instanceof Blob ? await ev.data.arrayBuffer() : ev.data,
      part = new Uint8Array(buf);
    runtime.liveSyncIncoming.chunks.push(part);
    runtime.liveSyncIncoming.bytes += part.length;
    if (runtime.liveSyncIncoming.bytes >= runtime.liveSyncIncoming.size) await liveSyncFinishIncoming();
  } catch (err) {
    liveSyncStatus(`Live sync receive failed: ${err.message || err}`);
  }
}
function liveSyncStartWatchers() {
  liveSyncStopTimers();
  runtime.liveSyncLocalSignature = liveSyncProgressLocalSignature();
  runtime.liveSyncWatchTimer = setInterval(() => {
    if (!runtime.liveSyncActive) return;
    const sig = liveSyncProgressLocalSignature();
    if (sig !== runtime.liveSyncLocalSignature) {
      runtime.liveSyncLocalSignature = sig;
      liveSyncMarkDirty("local-state");
    }
  }, 1800);
  runtime.liveSyncHeartbeatTimer = setInterval(() => {
    if (!runtime.liveSyncActive || !runtime.liveSyncChannel || runtime.liveSyncChannel.readyState !== "open") return;
    if (Date.now() - runtime.liveSyncLastMessageAt > LIVE_SYNC_HEARTBEAT_MS) try {
      runtime.liveSyncChannel.send(JSON.stringify({
        t: "live-ping",
        at: Date.now()
      }));
    } catch (_) {}
  }, LIVE_SYNC_HEARTBEAT_MS);
}
function liveSyncInstallChannel(channel, role) {
  runtime.liveSyncChannel = channel;
  runtime.liveSyncRole = role;
  channel.binaryType = "arraybuffer";
  channel.addEventListener("message", ev => liveSyncHandleMessage(channel, ev));
  channel.addEventListener("open", async () => {
    runtime.liveSyncConnecting = true;
    runtime.liveSyncLastMessageAt = Date.now();
    liveSyncStartWatchers();
    const peers = progressPeerCursors();
    channel.send(JSON.stringify({
      t: "live-hello",
      v: LIVE_SYNC_PROTOCOL,
      id: progressDeviceId(),
      p: peers,
      at: Date.now()
    }));
    liveSyncStatus("Direct channel open · exchanging progress watermarks…", "connecting");
  }, {
    once: true
  });
  channel.addEventListener("close", () => {
    if (channel !== runtime.liveSyncChannel) return;
    runtime.liveSyncChannel = null;
    const peer = runtime.liveSyncPeer;
    runtime.liveSyncPeer = null;
    try {
      peer?.close();
    } catch (_) {}
    liveSyncReset("Live sync disconnected. Pair again to resume.");
  });
  channel.addEventListener("error", () => {
    if (channel === runtime.liveSyncChannel) liveSyncStatus("Live sync channel error. Pair again if the connection closes.");
  });
}
function liveSyncSetPairingView(kind) {
  $("qrSendView").classList.toggle("hidden", kind !== "send");
  $("qrScanView").classList.toggle("hidden", kind !== "scan");
}
function liveSyncClearConnectTimer() {
  if (runtime.liveSyncConnectTimer) {
    clearTimeout(runtime.liveSyncConnectTimer);
    runtime.liveSyncConnectTimer = null;
  }
}
function stopLiveSyncPeer(reason = "Not connected.") {
  liveSyncClearConnectTimer();
  const channel = runtime.liveSyncChannel,
    peer = runtime.liveSyncPeer;
  runtime.liveSyncChannel = null;
  runtime.liveSyncPeer = null;
  try {
    channel?.close();
  } catch (_) {}
  try {
    peer?.close();
  } catch (_) {}
  liveSyncReset(reason);
}
function liveSyncPeerConfig() {
  return {
    iceServers: [],
    iceTransportPolicy: "all",
    iceCandidatePoolSize: 2
  };
}
function liveSyncCandidateStats(description) {
  const lines = String(description?.sdp || "").split(/\r?\n/).filter(x => x.startsWith("a=candidate:"));
  const hostLines = lines.filter(x => /\styp host\b/.test(x));
  const host = hostLines.length,
    srflx = lines.filter(x => /\styp srflx\b/.test(x)).length,
    relay = lines.filter(x => /\styp relay\b/.test(x)).length,
    mdns = hostLines.filter(x => /\.local(?:\s|$)/i.test(x)).length;
  const rawHost = Math.max(0, host - mdns);
  return {
    count: lines.length,
    host,
    srflx,
    relay,
    mdns,
    rawHost
  };
}
function liveSyncCandidateSummary(stats) {
  const x = stats || {
    count: 0,
    host: 0,
    mdns: 0,
    rawHost: 0
  };
  if (!x.count) return "0 ICE candidates";
  return `${x.count} ICE candidate${x.count === 1 ? "" : "s"} · ${x.rawHost || 0} direct host · ${x.mdns || 0} privacy-obscured`;
}
async function liveSyncWaitIce(pc, timeout = 12000) {
  if (pc.iceGatheringState === "complete") return true;
  return await new Promise(resolve => {
    let done = false;
    const finish = value => {
      if (done) return;
      done = true;
      pc.removeEventListener("icegatheringstatechange", check);
      clearTimeout(timer);
      resolve(value);
    };
    const check = () => pc.iceGatheringState === "complete" && finish(true);
    const timer = setTimeout(() => finish(pc.iceGatheringState === "complete"), timeout);
    pc.addEventListener("icegatheringstatechange", check);
  });
}
function liveSyncFailPairing(reason) {
  stopLiveSyncPeer(reason);
  const status = $("qrTransferStatus");
  if (status) status.textContent = reason;
}
function liveSyncArmConnectTimeout(pc, ms = 16000) {
  liveSyncClearConnectTimer();
  runtime.liveSyncConnectTimer = setTimeout(() => {
    if (pc !== runtime.liveSyncPeer || pc.connectionState === "connected") return;
    liveSyncFailPairing("Live sync connection timed out. Keep both devices on the same local network and pair again.");
  }, ms);
}
async function liveSyncEncodeSignal(kind, description) {
  const packed = await qrPackBytes({
    f: LIVE_SYNC_SIGNAL_PREFIX,
    v: 1,
    k: kind,
    d: {
      type: description.type,
      sdp: description.sdp
    }
  });
  return `${LIVE_SYNC_SIGNAL_PREFIX}:${packed.alg}:${qrBytesToB64(packed.bytes)}`;
}
async function liveSyncDecodeSignal(raw) {
  const text = String(raw || "");
  if (!text.startsWith(LIVE_SYNC_SIGNAL_PREFIX + ":")) return null;
  const parts = text.split(":", 3);
  if (parts.length !== 3 || !(parts[1] === "g" || parts[1] === "r")) return null;
  try {
    const x = await qrUnpackBytes(qrB64ToBytes(parts[2]), parts[1]);
    return x?.f === LIVE_SYNC_SIGNAL_PREFIX && x?.d?.sdp ? x : null;
  } catch (_) {
    return null;
  }
}
function liveSyncConnectionStatus(pc) {
  let handledFailure = false;
  const update = () => {
    const state = pc.connectionState,
      ice = pc.iceConnectionState;
    if (state === "connected") {
      liveSyncClearConnectTimer();
      $("qrTransferStatus").textContent = "Local peer connected · opening live sync channel…";
      return;
    }
    if (!handledFailure && (state === "failed" || ice === "failed")) {
      handledFailure = true;
      liveSyncFailPairing(`Live sync connection failed on this local network (${liveSyncCandidateSummary(liveSyncCandidateStats(pc.localDescription))}).`);
    }
  };
  pc.addEventListener("connectionstatechange", update);
  pc.addEventListener("iceconnectionstatechange", update);
}
async function liveSyncWaitBuffered(channel, max = 256 * 1024) {
  if (channel.bufferedAmount <= max) return;
  channel.bufferedAmountLowThreshold = 64 * 1024;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Direct transfer stalled."));
    }, 10000);
    const low = () => {
      cleanup();
      resolve();
    };
    const cleanup = () => {
      clearTimeout(timer);
      channel.removeEventListener("bufferedamountlow", low);
    };
    channel.addEventListener("bufferedamountlow", low, {
      once: true
    });
  });
}
function stopQrCamera() {
  if (runtime.qrTransferScanTimer) {
    clearTimeout(runtime.qrTransferScanTimer);
    runtime.qrTransferScanTimer = null;
  }
  if (runtime.qrTransferStream) {
    for (const t of runtime.qrTransferStream.getTracks()) t.stop();
    runtime.qrTransferStream = null;
  }
  const v = $("qrTransferVideo");
  if (v) {
    try {
      v.pause();
    } catch (_) {}
    v.srcObject = null;
  }
}
async function startLiveSyncHost() {
  stopQrCamera();
  stopLiveSyncPeer("Not connected.");
  runtime.liveSyncConnecting = true;
  liveSyncStatus("Preparing local live-sync connection…", "connecting");
  $("qrTransferModal").classList.add("active");
  liveSyncSetPairingView("send");
  $("qrTransferTitle").textContent = "Start live sync";
  $("qrTransferScanReplyBtn").classList.remove("hidden");
  $("qrTransferScanReplyBtn").textContent = "Scan join reply";
  $("qrTransferFrame").textContent = "Preparing live-sync request…";
  $("qrTransferSendNote").textContent = "On the other device choose Join live sync and scan this QR. Then scan its reply here.";
  if (!globalThis.RTCPeerConnection) {
    liveSyncFailPairing("Live sync is not supported by this browser.");
    return;
  }
  try {
    $("qrTransferStatus").textContent = "Requesting camera access before local peer discovery…";
    await ensureQrCameraStream();
    const pc = runtime.liveSyncPeer = new RTCPeerConnection(liveSyncPeerConfig());
    liveSyncConnectionStatus(pc);
    const channel = pc.createDataChannel("languagedeck-live", {
      ordered: true
    });
    liveSyncInstallChannel(channel, "host");
    await pc.setLocalDescription(await pc.createOffer());
    await liveSyncWaitIce(pc);
    const stats = liveSyncCandidateStats(pc.localDescription),
      raw = await liveSyncEncodeSignal("offer", pc.localDescription);
    drawQr(raw, 500);
    $("qrTransferFrame").textContent = "Live sync connection QR";
    $("qrTransferStatus").textContent = stats.count ? `Live offer ready · ${liveSyncCandidateSummary(stats)}.` : "No usable local ICE candidate was exposed. This browser/network may not support serverless live sync.";
  } catch (err) {
    stopQrCamera();
    liveSyncFailPairing(`Could not prepare live sync: ${err.message || err}`);
  }
}
async function startLiveSyncJoin() {
  stopQrCamera();
  stopLiveSyncPeer("Not connected.");
  runtime.liveSyncConnecting = true;
  liveSyncStatus("Scan the other device's live-sync QR…", "connecting");
  $("qrTransferModal").classList.add("active");
  liveSyncSetPairingView("scan");
  $("qrTransferTitle").textContent = "Join live sync";
  $("qrTransferScanReplyBtn").classList.add("hidden");
  $("qrTransferStatus").textContent = "Scan the live-sync connection QR shown on the other device.";
  if (!globalThis.RTCPeerConnection) {
    liveSyncFailPairing("Live sync is not supported by this browser.");
    return;
  }
  try {
    await startQrCamera(async raw => {
      const signal = await liveSyncDecodeSignal(raw);
      if (!signal || signal.k !== "offer") return false;
      stopQrCamera();
      const remoteStats = liveSyncCandidateStats(signal.d);
      if (!remoteStats.count) {
        liveSyncFailPairing("The host exposed no usable local ICE candidate. Serverless live sync cannot start on this network.");
        return true;
      }
      const pc = runtime.liveSyncPeer = new RTCPeerConnection(liveSyncPeerConfig());
      liveSyncConnectionStatus(pc);
      pc.addEventListener("datachannel", ev => liveSyncInstallChannel(ev.channel, "join"));
      await pc.setRemoteDescription(signal.d);
      await pc.setLocalDescription(await pc.createAnswer());
      await liveSyncWaitIce(pc);
      const localStats = liveSyncCandidateStats(pc.localDescription);
      if (!localStats.count) {
        liveSyncFailPairing("This device exposed no usable local ICE candidate. Serverless live sync cannot start on this network.");
        return true;
      }
      const reply = await liveSyncEncodeSignal("answer", pc.localDescription);
      liveSyncSetPairingView("send");
      $("qrTransferSendNote").textContent = "Show this reply QR to the device that started live sync. Keep both LanguageDeck apps open after pairing.";
      drawQr(reply, 500);
      $("qrTransferFrame").textContent = "Live sync reply QR";
      $("qrTransferStatus").textContent = `Waiting for the other device to scan this reply… ${liveSyncCandidateSummary(localStats)}.`;
      return true;
    }, "Scan the live-sync connection QR.");
  } catch (err) {
    stopQrCamera();
    liveSyncFailPairing(`Could not join live sync: ${err.message || err}`);
  }
}
async function scanLiveSyncAnswer() {
  if (!runtime.liveSyncPeer || !runtime.liveSyncConnecting) {
    $("qrTransferStatus").textContent = "Start live sync first.";
    return;
  }
  stopQrCamera();
  liveSyncSetPairingView("scan");
  $("qrTransferTitle").textContent = "Start live sync";
  $("qrTransferScanStatus").textContent = "Starting camera…";
  $("qrTransferStatus").textContent = "Scan the join reply QR.";
  try {
    await startQrCamera(async raw => {
      const signal = await liveSyncDecodeSignal(raw);
      if (!signal || signal.k !== "answer") return false;
      stopQrCamera();
      const stats = liveSyncCandidateStats(signal.d);
      if (!stats.count) {
        liveSyncFailPairing("The joining device exposed no usable local ICE candidate. Serverless live sync cannot start on this network.");
        return true;
      }
      await runtime.liveSyncPeer.setRemoteDescription(signal.d);
      $("qrTransferScanStatus").textContent = "Reply accepted.";
      $("qrTransferStatus").textContent = `Connecting live sync… ${liveSyncCandidateSummary(stats)}.`;
      liveSyncArmConnectTimeout(runtime.liveSyncPeer, 16000);
      return true;
    }, "Scan the live-sync reply QR.");
  } catch (err) {
    stopQrCamera();
    liveSyncFailPairing(`Live sync reply scan failed: ${err.message || err}`);
  }
}
function cancelLiveSyncPairing() {
  stopQrCamera();
  $("qrTransferModal").classList.remove("active");
  if (!runtime.liveSyncActive) stopLiveSyncPeer("Not connected.");
}
async function gitBlobSha1(text) {
  const body = new TextEncoder().encode(text),
    head = new TextEncoder().encode(`blob ${body.length}\0`),
    all = new Uint8Array(head.length + body.length);
  all.set(head);
  all.set(body, head.length);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", all));
  return [...hash].map(x => x.toString(16).padStart(2, "0")).join("");
}
function evalJsQrSource(source, label) {
  (0, eval)(`${source}\n//# sourceURL=${label}`);
  if (typeof globalThis.jsQR !== "function") throw new Error("QR decoder did not initialise.");
}
async function loadJsQrSource() {
  if (typeof globalThis.jsQR === "function") return globalThis.jsQR;
  const cached = localStorage.getItem(QR_JSQR_CACHE_KEY);
  if (cached) {
    try {
      if ((await gitBlobSha1(cached)) === QR_JSQR_GIT_BLOB) {
        evalJsQrSource(cached, "languagedeck-jsqr-cache.js");
        return globalThis.jsQR;
      }
    } catch (_) {}
    localStorage.removeItem(QR_JSQR_CACHE_KEY);
  }
  let source = "";
  for (const url of [QR_JSQR_LOCAL, QR_JSQR_REMOTE]) {
    try {
      const r = await fetch(url, {
        cache: "force-cache"
      });
      if (!r.ok) continue;
      source = await r.text();
      if ((await gitBlobSha1(source)) !== QR_JSQR_GIT_BLOB) {
        source = "";
        continue;
      }
      break;
    } catch (_) {}
  }
  if (!source) throw new Error("QR decoding is not available. Reload or update LanguageDeck so the local QR decoder can be installed.");
  try {
    localStorage.setItem(QR_JSQR_CACHE_KEY, source);
  } catch (_) {}
  evalJsQrSource(source, "languagedeck-jsqr.js");
  return globalThis.jsQR;
}
async function createCameraDecoder(video) {
  if (globalThis.BarcodeDetector) {
    try {
      const formats = BarcodeDetector.getSupportedFormats ? await BarcodeDetector.getSupportedFormats() : ["qr_code"];
      if (!formats.length || formats.includes("qr_code")) {
        const detector = new BarcodeDetector({
          formats: ["qr_code"]
        });
        return async () => {
          const codes = await detector.detect(video);
          return (codes || []).map(x => x.rawValue).filter(Boolean);
        };
      }
    } catch (_) {}
  }
  const jsqr = await loadJsQrSource(),
    canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d", {
      willReadFrequently: true
    });
  return async () => {
    if (video.readyState < 2 || !video.videoWidth) return [];
    const max = 720,
      scale = Math.min(1, max / video.videoWidth),
      w = Math.max(2, Math.round(video.videoWidth * scale)),
      h = Math.max(2, Math.round(video.videoHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.drawImage(video, 0, 0, w, h);
    const image = ctx.getImageData(0, 0, w, h),
      res = jsqr(image.data, w, h, {
        inversionAttempts: "attemptBoth"
      });
    return res?.data ? [res.data] : [];
  };
}
function qrCameraConstraints() {
  const coarse = matchMedia?.("(pointer:coarse)")?.matches;
  return {
    video: {
      facingMode: coarse ? {
        ideal: "environment"
      } : undefined,
      width: {
        ideal: 1280
      },
      height: {
        ideal: 720
      }
    },
    audio: false
  };
}
async function ensureQrCameraStream() {
  if (runtime.qrTransferStream && runtime.qrTransferStream.getVideoTracks().some(t => t.readyState === "live")) return runtime.qrTransferStream;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access is unavailable here. Open LanguageDeck over HTTPS or use the installed PWA.");
  runtime.qrTransferStream = await navigator.mediaDevices.getUserMedia(qrCameraConstraints());
  return runtime.qrTransferStream;
}
async function startQrCamera(onRaw, statusText = "Point the camera at the QR code.") {
  const status = $("qrTransferScanStatus"),
    video = $("qrTransferVideo");
  status.textContent = "Starting camera…";
  // Reuse a stream primed before ICE gathering when available. On the
  // desktop receiver this asks for camera/local-media permission BEFORE the
  // offer is created, which gives Chromium/Brave its best local-host path.
  await ensureQrCameraStream();
  video.srcObject = runtime.qrTransferStream;
  await video.play();
  status.textContent = statusText;
  const decode = await createCameraDecoder(video);
  let busy = false;
  const loop = async () => {
    if (!runtime.qrTransferStream) return;
    if (!busy && video.readyState >= 2) {
      busy = true;
      try {
        for (const raw of await decode()) if ((await onRaw(raw)) === true) return;
      } catch (err) {
        stopQrCamera();
        status.textContent = "QR scan stopped.";
        $("qrTransferStatus").textContent = err.message || String(err);
        return;
      } finally {
        busy = false;
      }
    }
    runtime.qrTransferScanTimer = setTimeout(loop, 150);
  };
  loop();
}
function drawQr(raw, size) {
  if (!window.LanguageDeckQRCode) throw new Error("QR encoder did not load.");
  const visual = $("qrTransferVisual"),
    q = window.LanguageDeckQRCode.make(String(raw || ""), "L"),
    n = q.getModuleCount(),
    quiet = 4,
    total = n + quiet * 2;
  if (!n || n < 1) throw new Error("QR encoder returned an empty code.");
  let dark = 0,
    path = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) {
    dark++;
    path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  }
  if (!dark) throw new Error("QR encoder returned no visible modules.");
  const ns = "http://www.w3.org/2000/svg",
    svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${total} ${total}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("aria-hidden", "true");
  const bg = document.createElementNS(ns, "rect");
  bg.setAttribute("width", String(total));
  bg.setAttribute("height", String(total));
  bg.setAttribute("fill", "#fff");
  svg.appendChild(bg);
  const modules = document.createElementNS(ns, "path");
  modules.setAttribute("d", path);
  modules.setAttribute("fill", "#000");
  svg.appendChild(modules);
  visual.replaceChildren(svg);
  visual.style.width = `min(${Math.min(size || 520, Math.max(260, innerWidth - 52))}px, 90vw)`;
  return {
    modules: n,
    dark
  };
}
