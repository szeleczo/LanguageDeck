import { APP_BUILD } from "../config.js";
import { runtime } from "./state.js";
import { BUILTIN_DECK_META, GITHUB_DECK_CACHE_MS, LANGUAGE_MANIFESTS } from "./constants.js";
import { normalizeSetName } from "../engine/schedule.js";
export { cacheBustedUrl, fetchDecksFromGitHubApi, fetchDecksFromIndexJson, loadLanguageRegistry, setSupportsStudyMode };

function cacheBustedUrl(path) {
  const sep = String(path).includes("?") ? "&" : "?";
  return `${path}${sep}v=${encodeURIComponent(APP_BUILD)}`;
}
async function fetchOptionalJson(path) {
  try {
    const r = await fetch(cacheBustedUrl(path), {
      cache: "no-cache"
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (_) {
    return null;
  }
}
function languageConfigFromRegistry(entry, language = {}) {
  const value = {
    ...entry,
    ...language,
    code: entry.code,
    manifest: entry.manifest || language.manifest || `${entry.code}/manifest.json`
  };
  return {
    code: value.code,
    label: value.label || `${(value.sourceLanguage || "en").toUpperCase()} → ${value.name || value.code.toUpperCase()}`,
    shortLabel: value.name || value.nativeName || value.code.toUpperCase(),
    nativeName: value.nativeName || value.name || value.code.toUpperCase(),
    flag: value.flag || "🌐",
    sourceName: value.sourceName || "English",
    leftTitle: value.leftTitle || "English",
    rightTitle: value.name || value.nativeName || value.code.toUpperCase(),
    targetName: value.name || value.nativeName || value.code.toUpperCase(),
    deckFolder: value.code,
    manifest: value.manifest,
    useArticles: !!value.useArticles,
    articles: Array.isArray(value.articles) ? value.articles : [],
    typingPlaceholder: value.typingPlaceholder || "Answer",
    typingHelp: value.typingHelp || `Type the ${value.name || "target-language"} equivalent.`,
    comparison: value.comparison && typeof value.comparison === "object" ? value.comparison : {},
    keyboard: value.keyboard && typeof value.keyboard === "object" ? value.keyboard : {
      mode: "inline",
      rows: []
    },
    articleParsing: value.articleParsing && typeof value.articleParsing === "object" ? value.articleParsing : {
      mode: "none"
    },
    csv: value.csv && typeof value.csv === "object" ? value.csv : {},
    contentTypeSynonyms: value.contentTypeSynonyms && typeof value.contentTypeSynonyms === "object" ? value.contentTypeSynonyms : {},
    capabilities: value.capabilities && typeof value.capabilities === "object" ? value.capabilities : {}
  };
}
async function loadLanguageRegistry() {
  const registry = await fetchOptionalJson("decks/languages.json");
  if (registry && Array.isArray(registry.languages) && registry.languages.length) {
    const available = {};
    for (const entry of registry.languages) {
      if (!entry || !entry.code) continue;
      const language = entry.config ? await fetchOptionalJson(`decks/${entry.config}`) : null;
      available[entry.code] = languageConfigFromRegistry(entry, language || {});
    }
    if (Object.keys(available).length) runtime.DECK_CONFIG = available;
  }
  runtime.SUPPORTED_DECKS = new Set(Object.keys(runtime.DECK_CONFIG));
  LANGUAGE_MANIFESTS.clear();
  BUILTIN_DECK_META.clear();
  await Promise.all(Object.entries(runtime.DECK_CONFIG).map(async ([code, cfg]) => {
    const manifestPath = `decks/${cfg.manifest || `${code}/manifest.json`}`;
    const manifest = await fetchOptionalJson(manifestPath);
    if (!manifest) return;
    LANGUAGE_MANIFESTS.set(code, manifest);
    for (const d of manifest.decks || []) {
      BUILTIN_DECK_META.set(`${code}|${d.id || d.name}`, d);
      BUILTIN_DECK_META.set(`${code}|${String(d.name || "").toLowerCase()}`, d);
    }
  }));
}
function manifestDeckEntries(language = runtime.currentDeck, mode = null) {
  const manifest = LANGUAGE_MANIFESTS.get(language);
  const list = manifest && Array.isArray(manifest.decks) ? manifest.decks : [];
  if (!mode) return list;
  return list.filter(d => d.primaryMode === mode || Array.isArray(d.compatibleModes) && d.compatibleModes.includes(mode));
}
function normalisedSetKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}
function manifestEntryForSet(setName, language = runtime.currentDeck) {
  const key = normalisedSetKey(setName);
  return manifestDeckEntries(language).find(d => {
    const names = [d.name, d.id, d.file && d.file.replace(/\.csv$/i, "").split("/").pop()];
    return names.some(n => normalisedSetKey(n) === key);
  }) || null;
}
function setSupportsStudyMode(setName, mode = runtime.currentGame, language = runtime.currentDeck) {
  const internal = /^(?:Course ·|Grammar Core ·|Grammar Lab ·|Internal ·)/.test(String(setName || ""));
  if (internal && (!runtime.guidedPractice || normalizeSetName(setName) !== runtime.guidedPractice.setName)) return false;
  if (mode === "words") return true;
  if (mode === "text") return false;
  const meta = manifestEntryForSet(setName, language);
  if (!meta) {
    const low = String(setName || "").toLowerCase();
    if (mode === "grammar") return /grammar|pattern|grammatik/.test(low);
    return !/grammar|pattern|grammatik/.test(low);
  }
  return meta.primaryMode === mode || (meta.compatibleModes || []).includes(mode);
}
function isListableDeckPath(filePath) {
  const parts = String(filePath || "").split("/").filter(Boolean);
  if (!parts.length) return false;
  // The first segment is the language code and must be a configured language.
  if (!runtime.SUPPORTED_DECKS.has(parts[0])) return false;
  // Underscore/private files and source/archive folders are not production decks.
  return !parts.some(part => {
    const p = part.toLowerCase();
    return p.startsWith("_") || p === "archive" || p === "archives" || p === "source" || p === "sources" || p === "draft" || p === "drafts" || p === "grammar" || p === "courses" || p === "stories" || p === "texts";
  });
}
function detectGitHubRepo() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/i);
  if (!m) return null;
  const owner = m[1];
  const segs = location.pathname.split("/").filter(Boolean);
  // Project pages live under /<repo>/..., user pages at the root.
  const repo = segs.length > 0 ? segs[0] : `${owner}.github.io`;
  return {
    owner,
    repo
  };
}
function prettifyDeckName(fileName) {
  return fileName.replace(/\.csv$/i, "").split(/[_\-]+/).map(w => w ? w.charAt(0).toUpperCase() + w.slice(1) : w).join(" ");
}
function guessDeckType(fileName) {
  return /sentence|pattern/i.test(fileName) ? "sentences" : "words";
}
async function fetchDecksFromGitHubApi() {
  const repoInfo = detectGitHubRepo();
  if (!repoInfo) return null;
  if (runtime.githubDeckCache && Date.now() - runtime.githubDeckCache.at < GITHUB_DECK_CACHE_MS) {
    return runtime.githubDeckCache.decks;
  }
  const base = `https://api.github.com/repos/${repoInfo.owner}/${repoInfo.repo}/contents`;
  const opts = {
    headers: {
      "Accept": "application/vnd.github+json"
    }
  };
  try {
    const res = await fetch(`${base}/decks`, opts);
    if (!res.ok) return null;
    const entries = await res.json();
    if (!Array.isArray(entries)) return null;
    const dirs = entries.filter(e => e.type === "dir" && runtime.SUPPORTED_DECKS.has(e.name) && isListableDeckPath(e.name));
    const perDir = await Promise.all(dirs.map(async d => {
      try {
        const r = await fetch(`${base}/decks/${encodeURIComponent(d.name)}`, opts);
        if (!r.ok) return [];
        const files = await r.json();
        return Array.isArray(files) ? files : [];
      } catch {
        return [];
      }
    }));
    const decks = [];
    // One extra directory level can represent a combined book unit.
    for (let i = 0; i < dirs.length; i++) {
      const d = dirs[i];
      const subdirs = [];
      for (const f of perDir[i]) {
        if (f.type === "dir") {
          if (isListableDeckPath(`${d.name}/${f.name}`)) subdirs.push(f);
          continue;
        }
        if (f.type !== "file" || !/\.csv$/i.test(f.name)) continue;
        if (!isListableDeckPath(`${d.name}/${f.name}`)) continue;
        decks.push({
          name: prettifyDeckName(f.name),
          file: `${d.name}/${f.name}`,
          deck: d.name,
          type: guessDeckType(f.name),
          source: "github"
        });
      }
      const perSub = await Promise.all(subdirs.map(async sd => {
        try {
          const r = await fetch(`${base}/decks/${encodeURIComponent(d.name)}/${encodeURIComponent(sd.name)}`, opts);
          if (!r.ok) return [];
          const files = await r.json();
          return Array.isArray(files) ? files : [];
        } catch {
          return [];
        }
      }));
      subdirs.forEach((sd, j) => {
        for (const f of perSub[j]) {
          if (f.type !== "file" || !/\.csv$/i.test(f.name)) continue;
          if (!isListableDeckPath(`${d.name}/${sd.name}/${f.name}`)) continue;
          decks.push({
            // The folder is the book unit and the file identifies its role.
            name: `${prettifyDeckName(sd.name)} — ${prettifyDeckName(f.name)}`,
            file: `${d.name}/${sd.name}/${f.name}`,
            deck: d.name,
            type: guessDeckType(f.name),
            source: "github"
          });
        }
      });
    }
    runtime.githubDeckCache = {
      at: Date.now(),
      decks
    };
    return decks;
  } catch {
    return null;
  }
}
async function fetchDecksFromIndexJson() {
  try {
    const res = await fetch(cacheBustedUrl("decks/index.json"), {
      cache: "reload"
    });
    if (!res.ok) return null;
    const data = await res.json();
    const decks = Array.isArray(data) ? data : data.decks || [];
    return decks.map(d => ({
      ...d,
      source: d.source || "json"
    })).filter(d => isListableDeckPath(d.file || `${d.deck || ""}/${d.name || ""}.csv`));
  } catch (err) {
    return null;
  }
}
