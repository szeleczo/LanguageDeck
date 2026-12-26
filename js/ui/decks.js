import { runtime } from "../core/state.js";
import { DB } from "../core/database.js";
import { languageEntries, languageFlag, languageName, panel_closeSettings, refreshGateInfo, refreshSetOptions, refreshStats, showToast } from "./controls.js";
import { loadCurrentGame } from "../engine/queue.js";
import { builtinList, builtinModal, builtinTitle, deckSelect, manageDecksList, setSelect } from "./elements.js";
import { escapeHtml } from "../engine/recall.js";
import { cacheBustedUrl, fetchDecksFromGitHubApi, fetchDecksFromIndexJson } from "../core/catalog.js";
import { normalizeDeck } from "../engine/schedule.js";
import { importSentencesFromCsv, importWordsFromCsv } from "../core/import.js";
export { loadBuiltinList, renderManageDecks, syncLanguageSelectOptions };

async function collectInstalledDecks() {
  const out = [];
  for (const deck of Object.keys(runtime.DECK_CONFIG)) {
    for (const [table, kind] of [["word_pairs", "words"], ["sentence_pairs", "sentences"]]) {
      const sets = await DB.getSets(table, deck);
      for (const s of sets) {
        if (s.set_name === "__all__" || /^(?:Course ·|Grammar Core ·|Grammar Lab ·|Internal ·)/.test(String(s.set_name || ""))) continue;
        out.push({
          deck,
          table,
          kind,
          set_name: s.set_name,
          count: s.item_count
        });
      }
    }
  }
  out.sort((a, b) => a.deck.localeCompare(b.deck) || a.kind.localeCompare(b.kind) || String(a.set_name).localeCompare(String(b.set_name)));
  return out;
}
async function deleteInstalledDeck(entry) {
  const n = await DB.clear(entry.table, entry.deck, entry.set_name);
  // If the deck we just deleted was the active one, fall back to "All decks".
  if (entry.deck === runtime.currentDeck && entry.set_name === runtime.currentSetName) {
    runtime.currentSetName = "__all__";
    runtime.currentGateIndex = 0;
    runtime.sessionLoadedIds = new Set();
    runtime.wordQueue = [];
    runtime.sentenceQueue = [];
    runtime.sentencePool = [];
    await refreshSetOptions();
    await refreshStats();
    await refreshGateInfo();
    await loadCurrentGame(true);
  }
  return n;
}
async function renderManageDecks() {
  manageDecksList.innerHTML = "Loading…";
  const decks = await collectInstalledDecks();
  if (decks.length === 0) {
    manageDecksList.innerHTML = `<em style="color:var(--text-faint);">No decks installed on this device yet.</em>`;
    return;
  }
  manageDecksList.innerHTML = "";
  let lastGroup = null;
  decks.forEach(entry => {
    const group = `${entry.deck.toUpperCase()} · ${entry.kind}`;
    if (group !== lastGroup) {
      const header = document.createElement("div");
      header.style.cssText = "font-size:11px;font-weight:700;color:var(--text-faint);text-transform:uppercase;letter-spacing:0.06em;margin:8px 0 2px;";
      header.textContent = group;
      manageDecksList.appendChild(header);
      lastGroup = group;
    }
    const wrap = document.createElement("div");
    wrap.className = "builtin-item";
    wrap.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px;";
    const info = document.createElement("div");
    info.style.minWidth = "0";
    info.innerHTML = `<strong style="word-break:break-word;">${escapeHtml(entry.set_name)}</strong>` + `<div class="builtin-item-meta">${entry.count} ${entry.kind}${entry.set_name === runtime.currentSetName && entry.deck === runtime.currentDeck ? " · active" : ""}</div>`;
    const btn = document.createElement("button");
    btn.className = "danger";
    btn.textContent = "Delete";
    btn.style.flex = "0 0 auto";
    btn.addEventListener("click", async () => {
      const ok = confirm(`Delete "${entry.set_name}" (${entry.count} ${entry.kind}) from this device? This cannot be undone. The file on GitHub is not affected.`);
      if (!ok) return;
      btn.disabled = true;
      const n = await deleteInstalledDeck(entry);
      showToast(`Deleted "${entry.set_name}" (${n} items).`);
      await renderManageDecks();
    });
    wrap.appendChild(info);
    wrap.appendChild(btn);
    manageDecksList.appendChild(wrap);
  });
}
async function loadBuiltinList() {
  if (builtinTitle) builtinTitle.textContent = `${languageFlag()} ${languageName()} built-in decks`;
  builtinList.innerHTML = "";
  const [ghDecks, jsonDecks] = await Promise.all([fetchDecksFromGitHubApi(), fetchDecksFromIndexJson()]);
  const meta = new Map((jsonDecks || []).filter(d => d.file).map(d => [d.file, d]));
  let base = ghDecks && ghDecks.length ? ghDecks.map(d => ({
    ...d,
    ...(meta.get(d.file) || {})
  })) : jsonDecks || [];
  const decks = base.filter(d => {
    if (!d.file || d.type === "text" || normalizeDeck(d.deck || runtime.currentDeck) !== runtime.currentDeck) return false;
    const mode = d.mode || ((d.type || "words") === "sentences" ? "sentences" : "words");
    return mode === runtime.currentGame || Array.isArray(d.compatibleModes) && d.compatibleModes.includes(runtime.currentGame);
  }).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const note = document.createElement("div");
  note.style.cssText = "font-size:11px;color:var(--text-faint);margin-bottom:6px;line-height:1.35;";
  note.textContent = `Showing ${runtime.currentGame} decks compatible with ${languageName()}.`;
  builtinList.appendChild(note);
  if (!decks.length) {
    builtinList.innerHTML += `<em>No compatible built-in decks found.</em>`;
    return;
  }
  for (const d of decks) {
    const type = (d.type || "words") === "sentences" ? "sentences" : "words";
    const setName = d.name || d.file.replace(/\.csv$/i, "").replace(/^[^/]+\//, "");
    const wrap = document.createElement("div");
    wrap.className = "builtin-item";
    const title = document.createElement("div");
    title.innerHTML = `<strong>${escapeHtml(setName)}</strong>`;
    const sub = document.createElement("div");
    sub.className = "builtin-item-meta";
    sub.textContent = `${languageName(d.deck || runtime.currentDeck)} · ${runtime.currentGame} · ${type}`;
    const btn = document.createElement("button");
    btn.textContent = "Import";
    btn.style.marginTop = "6px";
    const table = type === "sentences" ? "sentence_pairs" : "word_pairs";
    const installed = (await DB.getSets(table, d.deck || runtime.currentDeck)).find(x => x.set_name === setName);
    if (installed) btn.textContent = "Re-import";
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "Importing…";
      try {
        const r = await fetch(cacheBustedUrl(`decks/${d.file}`), {
          cache: "reload"
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const text = await r.text();
        if (installed) await DB.clear(table, d.deck || runtime.currentDeck, setName);
        if (type === "sentences") await importSentencesFromCsv(text, d.deck || runtime.currentDeck, setName);else await importWordsFromCsv(text, d.deck || runtime.currentDeck, setName);
        runtime.currentDeck = d.deck || runtime.currentDeck;
        runtime.currentSetName = setName;
        deckSelect.value = runtime.currentDeck;
        runtime.currentGateIndex = 0;
        await refreshSetOptions();
        setSelect.value = runtime.currentSetName;
        await refreshStats();
        await refreshGateInfo();
        await loadCurrentGame(true);
        builtinModal.classList.remove("active");
        panel_closeSettings();
        showToast(`Imported ${setName}.`);
      } catch (err) {
        showToast(`Import failed: ${err.message || err}`);
        btn.disabled = false;
        btn.textContent = installed ? "Re-import" : "Import";
      }
    });
    wrap.appendChild(title);
    wrap.appendChild(sub);
    wrap.appendChild(btn);
    if (installed) {
      const del = document.createElement("button");
      del.className = "danger";
      del.textContent = "Delete";
      del.style.margin = "6px 0 0 6px";
      del.addEventListener("click", async () => {
        if (!confirm(`Delete ${setName} from this device?`)) return;
        await DB.clear(table, d.deck || runtime.currentDeck, setName);
        await loadBuiltinList();
        await refreshSetOptions();
      });
      wrap.appendChild(del);
    }
    builtinList.appendChild(wrap);
  }
}
function syncLanguageSelectOptions() {
  if (!deckSelect) return;
  deckSelect.innerHTML = "";
  languageEntries().forEach(({
    code,
    cfg
  }) => {
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = cfg.label || `${cfg.sourceName || "English"} → ${cfg.targetName || code.toUpperCase()}`;
    if (code === runtime.currentDeck) opt.selected = true;
    deckSelect.appendChild(opt);
  });
}
