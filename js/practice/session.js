import { LANGUAGE_MANIFESTS, PHONE_MATCH_DEFAULT_MARKER } from "../core/constants.js";
import { runtime } from "../core/state.js";
import { applyColumnOrder, applyDeckUI, applyTheme, loadSettings, refreshGateInfo, refreshSetOptions, refreshStats, renderSessionDirectionControl, saveSettings, showToast, updateGameUI, updateGateUI, updateModeSummary } from "../ui/controls.js";
import { deckSelect, emptyState, gameSelect, gateEnabledCheckbox, gatePanel, gateSizeSelect, importTypeSelect, modeSelect, newItemOrderSelect, newRatioSelect, profileSelect, scopeSelect, sentenceContainer, sentenceModeSelect, setSelect, statusEl, strictGateCheckbox, visibleCountSelect, wordMatchContainer, wordTypingContainer } from "../ui/elements.js";
import { updateImportControls } from "../ui/events.js";
import { ldRecognitionMode, ldRecognitionPreferences } from "../engine/recognition.js";
import { cacheBustedUrl, loadLanguageRegistry, setSupportsStudyMode } from "../core/catalog.js";
import { loadMasteredReviewLog, normalizeDeck } from "../engine/schedule.js";
import { syncLanguageSelectOptions } from "../ui/decks.js";
import { DB } from "../core/database.js";
import { importSentencesFromCsv, importWordsFromCsv, migrateLearningEngineV440, removeRetiredCore3000MetaCardsV433 } from "../core/import.js";
import { applyPendingProgressTransfers, repairNumericPracticeDatesV4511 } from "../core/progress.js";
import { updateScore } from "./match.js";
import { loadCurrentGame } from "../engine/queue.js";
export { applySettingsToUI, checkEmptyState, endGuidedPractice, ensureIntegratedDefault, init, restartIntegratedPractice, startCatalogPractice };

function applyPhoneMatchDefaultV442() {
  let isPhone = false;
  try {
    isPhone = window.matchMedia("(pointer: coarse)").matches && Math.min(window.innerWidth || 9999, window.innerHeight || 9999) <= 600;
  } catch (_) {}
  if (!isPhone || localStorage.getItem(PHONE_MATCH_DEFAULT_MARKER)) return false;
  if (runtime.visibleCount > 4) runtime.visibleCount = 4;
  try {
    localStorage.setItem(PHONE_MATCH_DEFAULT_MARKER, "1");
  } catch (_) {}
  saveSettings();
  return true;
}
function applySettingsToUI() {
  gameSelect.value = runtime.currentGame;
  deckSelect.value = runtime.currentDeck;
  // setSelect value applied later in refreshSetOptions
  modeSelect.value = runtime.wordMode;
  sentenceModeSelect.value = runtime.sentenceMode;
  scopeSelect.value = runtime.practiceScope;
  profileSelect.value = runtime.repetitionProfile;
  newRatioSelect.value = String(runtime.newRatio);
  if (newItemOrderSelect) newItemOrderSelect.value = runtime.newItemOrder;
  visibleCountSelect.value = String(runtime.visibleCount);
  gateEnabledCheckbox.value = runtime.gateEnabled ? "true" : "false";
  gateSizeSelect.value = String(runtime.gateSize);
  strictGateCheckbox.value = runtime.strictGate ? "true" : "false";
  importTypeSelect.value = runtime.importType;
  updateImportControls();
  const themeSel = document.getElementById("themeSelect");
  if (themeSel) themeSel.value = runtime.theme;
  renderSessionDirectionControl();
}
async function init(requestedModeOverride = null) {
  const saved = loadSettings();
  if (saved) {
    runtime.currentGame = saved.currentGame ?? runtime.currentGame;
    runtime.currentDeck = saved.currentDeck ?? runtime.currentDeck;
    runtime.currentSetName = saved.currentSetName ?? runtime.currentSetName;
    runtime.importType = saved.importType === "sentences" ? "sentences" : "words";
    runtime.wordMode = saved.wordMode ?? runtime.wordMode;
    runtime.sentenceMode = saved.sentenceMode ?? runtime.sentenceMode;
    runtime.textGoal = saved.textGoal ?? runtime.textGoal;
    runtime.textTranslationMode = saved.textTranslationMode ?? runtime.textTranslationMode;
    runtime.practiceScope = saved.practiceScope ?? runtime.practiceScope;
    runtime.repetitionProfile = saved.repetitionProfile ?? runtime.repetitionProfile;
    runtime.newRatio = saved.newRatio ?? runtime.newRatio;
    runtime.newItemOrder = saved.newItemOrder ?? runtime.newItemOrder;
    runtime.visibleCount = saved.visibleCount ?? runtime.visibleCount;
    runtime.gateEnabled = saved.gateEnabled ?? runtime.gateEnabled;
    runtime.gateSize = saved.gateSize ?? runtime.gateSize;
    runtime.currentGateIndex = saved.currentGateIndex ?? 0;
    runtime.strictGate = saved.strictGate ?? runtime.strictGate;
    runtime.theme = saved.theme ?? runtime.theme;
    runtime.columnOrder = saved.columnOrder ?? runtime.columnOrder;
  }
  const recognitionPreferences = ldRecognitionPreferences(saved || {});
  runtime.recognitionDirection = recognitionPreferences.direction;
  runtime.wordMode = recognitionPreferences.wordMode || runtime.wordMode;
  runtime.sentenceMode = recognitionPreferences.sentenceMode || runtime.sentenceMode;
  applyPhoneMatchDefaultV442();
  const requestedMode = requestedModeOverride || new URLSearchParams(location.search).get("mode");
  if (["words", "sentences"].includes(requestedMode)) runtime.currentGame = requestedMode;
  await loadLanguageRegistry();
  if (!["words", "sentences"].includes(runtime.currentGame)) runtime.currentGame = "words";
  runtime.currentDeck = normalizeDeck(runtime.currentDeck);
  syncLanguageSelectOptions();
  applyTheme();
  applyColumnOrder();
  applySettingsToUI();
  loadMasteredReviewLog();
  try {
    await DB.open();
  } catch (err) {
    statusEl.textContent = "Database error: " + err.message;
    return;
  }
  try {
    const removed = await removeRetiredCore3000MetaCardsV433();
    if (removed) console.info(`LanguageDeck 4.3.3: removed ${removed} grammar meta-cards from the Core 3000 word deck.`);
  } catch (err) {
    console.warn("LanguageDeck 4.3.3 Core 3000 cleanup deferred:", err);
  }
  try {
    const migrated = await migrateLearningEngineV440();
    if (migrated) console.info(`LanguageDeck 4.4.0: migrated ${migrated} learning records to separate word/article scheduling.`);
  } catch (err) {
    console.warn("LanguageDeck 4.4.0 learning-engine migration deferred:", err);
  }
  try {
    const repaired = await repairNumericPracticeDatesV4511();
    if (repaired) console.info(`LanguageDeck 4.5.11: repaired ${repaired} practice rows imported with numeric date fields.`);
  } catch (err) {
    console.warn("LanguageDeck 4.5.11 date repair deferred:", err);
  }
  await refreshSetOptions();
  applyDeckUI();
  updateGameUI();
  updateScore();
  updateModeSummary();
  await refreshStats();
  await refreshGateInfo();
  await loadCurrentGame(true);
  await checkEmptyState();
  try {
    const msg = sessionStorage.getItem("ld-progress-merge-toast-v1");
    if (msg) {
      sessionStorage.removeItem("ld-progress-merge-toast-v1");
      showToast(msg);
    }
  } catch (_) {}
}
async function checkEmptyState() {
  let isEmpty = false;
  const table = runtime.currentGame === "words" ? "word_pairs" : "sentence_pairs";
  let all = await DB.getAll(table, runtime.currentDeck, "__all__");
  if (runtime.currentGame === "grammar" || runtime.currentGame === "sentences") all = all.filter(r => setSupportsStudyMode(r.set_name, runtime.currentGame, runtime.currentDeck));
  isEmpty = all.length === 0;
  emptyState.classList.toggle("hidden", !isEmpty);
  if (isEmpty) {
    wordMatchContainer.classList.add("hidden");
    wordTypingContainer.classList.add("hidden");
    sentenceContainer.classList.add("hidden");
    document.documentElement.classList.remove("order-practice-active");
    document.documentElement.classList.remove("text-practice-active");
    gatePanel.classList.add("gate-disabled");
    statusEl.textContent = "Import a compatible deck to start.";
  } else updateGameUI();
}
async function ensureIntegratedDefault(mode) {
  const table = mode === "words" ? "word_pairs" : "sentence_pairs";
  const manifest = LANGUAGE_MANIFESTS.get(runtime.currentDeck);
  const entries = manifest && Array.isArray(manifest.decks) ? manifest.decks : [];
  const entry = entries.find(d => d.primaryMode === mode) || entries.find(d => Array.isArray(d.compatibleModes) && d.compatibleModes.includes(mode));
  if (!entry || !entry.file) return false;
  const setName = entry.name || entry.id || entry.file.split("/").pop().replace(/\.csv$/i, "");
  const rows = await DB.getAll(table, runtime.currentDeck, "__all__");
  const alreadyInstalled = rows.some(r => r.set_name === setName);
  if (alreadyInstalled) {
    runtime.currentSetName = setName;
    runtime.currentGateIndex = 0;
    saveSettings();
    return false;
  }
  const response = await fetch(cacheBustedUrl(`decks/${runtime.currentDeck}/${entry.file}`), {
    cache: "reload"
  });
  if (!response.ok) throw new Error(`Could not load built-in ${mode} deck: HTTP ${response.status}`);
  const text = await response.text();
  if (table === "word_pairs") await importWordsFromCsv(text, runtime.currentDeck, setName);else await importSentencesFromCsv(text, runtime.currentDeck, setName);
  runtime.currentSetName = setName;
  runtime.currentGateIndex = 0;
  saveSettings();
  return true;
}
function catalogSessionIsCurrent(token) {
  return token === runtime.catalogSessionSerial;
}
function catalogSessionRequest(spec = {}) {
  const mode = ["words", "sentences"].includes(spec.mode) ? spec.mode : "words";
  const language = normalizeDeck(spec.language || "de");
  const variant = ldRecognitionMode(spec.variant) ? "recognition" : spec.variant || (mode === "words" ? "progressive" : "order");
  const deckId = String(spec.deckId || "").trim();
  const deckPrefix = deckId.split("-")[0].toLowerCase();
  if (runtime.SUPPORTED_DECKS.has(deckPrefix) && deckPrefix !== language) {
    throw new Error(`The ${deckId} deck belongs to ${deckPrefix.toUpperCase()}, not ${language.toUpperCase()}.`);
  }
  return {
    mode,
    language,
    variant,
    deckId,
    recognitionDirection: spec.variant === "recognition-reverse" ? "english_to_target" : runtime.recognitionDirection
  };
}
function applyCatalogSession(session, setName) {
  runtime.guidedPractice = null;
  runtime.currentDeck = session.language;
  runtime.currentGame = session.mode;
  runtime.currentSetName = setName;
  runtime.practiceScope = "all";
  runtime.currentGateIndex = session.lastSet===setName ? session.gateIndex : 0;
  runtime.strictGate = false;
  runtime.correctCount = 0;
  runtime.wrongCount = 0;
  runtime.sessionLoadedIds = new Set();
  runtime.wordQueue = [];
  runtime.sentenceQueue = [];
  runtime.sentencePool = [];
  if (ldRecognitionMode(session.variant)) runtime.recognitionDirection = session.recognitionDirection;
  if (session.mode === "words") runtime.wordMode = session.variant;else runtime.sentenceMode = session.variant;
}
function catalogSessionMatches(session, setName) {
  const activeVariant = session.mode === "words" ? runtime.wordMode : runtime.sentenceMode;
  return runtime.currentDeck === session.language && runtime.currentGame === session.mode && runtime.currentSetName === setName && activeVariant === session.variant;
}
async function restartIntegratedPractice(options = {}) {
  if (options.order === 'csv' || options.order === 'smart') runtime.newItemOrder = options.order;
  if (typeof options.gateEnabled === 'boolean') runtime.gateEnabled = options.gateEnabled;
  runtime.currentGateIndex = 0;
  runtime.sessionLoadedIds = new Set();
  runtime.wordQueue = [];
  runtime.sentenceQueue = [];
  runtime.sentencePool = [];
  if (newItemOrderSelect) newItemOrderSelect.value = runtime.newItemOrder;
  gateEnabledCheckbox.value = runtime.gateEnabled ? 'true' : 'false';
  saveSettings();
  updateGateUI();
  updateModeSummary();
  await refreshGateInfo();
  await loadCurrentGame(true);
  await checkEmptyState();
  return window.LanguageDeckPractice.snapshot();
}
async function startCatalogPractice(spec = {}) {
  const launch = ++runtime.catalogSessionSerial;
  const requested = ["words", "sentences"].includes(spec.mode) ? spec.mode : "words";
  if (!runtime.integratedInitialized) {
    await init(requested);
    runtime.integratedInitialized = true;
  }
  if (!catalogSessionIsCurrent(launch)) return window.LanguageDeckPractice.snapshot();
  const session = catalogSessionRequest(spec);
  session.gateIndex=!spec.smart && runtime.currentDeck===session.language ? runtime.currentGateIndex:0;
  session.lastSet=runtime.currentSetName;
  if(spec.smart){
    runtime.smartRestore=Object.fromEntries(['currentGame','currentSetName','currentDeck','currentGateIndex','gateEnabled','newItemOrder','strictGate','wordMode','recognitionDirection','practiceScope'].map(k=>[k,runtime[k]]));
    session.recognitionDirection='target_to_english';
    runtime.newItemOrder='smart';
    runtime.gateEnabled=false;
    document.documentElement.classList.add('smart-run');
  }
  await endGuidedPractice();
  if (!catalogSessionIsCurrent(launch)) return window.LanguageDeckPractice.snapshot();
  const manifest = LANGUAGE_MANIFESTS.get(session.language),
    entry = (manifest?.decks || []).find(d => d.id === session.deckId);
  if (!entry || !entry.file) throw new Error(`Standalone deck not found: ${session.deckId || "missing id"}`);
  const table = session.mode === "words" ? "word_pairs" : "sentence_pairs",
    setName = entry.name || entry.id || entry.file.split("/").pop().replace(/\.csv$/i, "");
  const existing = await DB.getAll(table, session.language, "__all__");
  if (!catalogSessionIsCurrent(launch)) return window.LanguageDeckPractice.snapshot();
  if (!existing.some(r => r.set_name === setName)) {
    const response = await fetch(cacheBustedUrl(`decks/${session.language}/${entry.file}`), {
      cache: "reload"
    });
    if (!response.ok) throw new Error(`Could not load ${setName}: HTTP ${response.status}`);
    const csv = await response.text();
    if (!catalogSessionIsCurrent(launch)) return window.LanguageDeckPractice.snapshot();
    if (table === "word_pairs") await importWordsFromCsv(csv, session.language, setName);else await importSentencesFromCsv(csv, session.language, setName);
  }
  if (!catalogSessionIsCurrent(launch)) return window.LanguageDeckPractice.snapshot();
  await applyPendingProgressTransfers();
  applyCatalogSession(session, spec.smart?'__all__':setName);
  syncLanguageSelectOptions();
  applySettingsToUI();
  await refreshSetOptions();
  if (!catalogSessionIsCurrent(launch)) return window.LanguageDeckPractice.snapshot();
  applyCatalogSession(session, spec.smart?'__all__':setName);
  syncLanguageSelectOptions();
  applySettingsToUI();
  setSelect.value = runtime.currentSetName;
  applyDeckUI();
  updateGameUI();
  updateScore();
  updateModeSummary();
  await refreshStats();
  await refreshGateInfo();
  await loadCurrentGame(true);
  await checkEmptyState();
  if (!catalogSessionIsCurrent(launch)) return window.LanguageDeckPractice.snapshot();
  if (!catalogSessionMatches(session, spec.smart?'__all__':setName)) throw new Error("The catalog session was changed while it was loading.");
  saveSettings();
  return window.LanguageDeckPractice.snapshot();
}
async function endGuidedPractice() {
  clearTimeout(runtime.guidedCompletionTimer);
  runtime.guidedCompletionTimer = null;
  if (!runtime.guidedPractice) return;
  runtime.guidedPractice = null;
  if (runtime.guidedSavedSettings) {
    runtime.currentGame = runtime.guidedSavedSettings.currentGame;
    runtime.currentDeck = runtime.guidedSavedSettings.currentDeck;
    runtime.currentSetName = runtime.guidedSavedSettings.currentSetName;
    runtime.wordMode = runtime.guidedSavedSettings.wordMode;
    runtime.sentenceMode = runtime.guidedSavedSettings.sentenceMode;
    runtime.practiceScope = runtime.guidedSavedSettings.practiceScope;
    runtime.repetitionProfile = runtime.guidedSavedSettings.repetitionProfile;
    runtime.newRatio = runtime.guidedSavedSettings.newRatio;
    runtime.newItemOrder = runtime.guidedSavedSettings.newItemOrder;
    runtime.visibleCount = runtime.guidedSavedSettings.visibleCount;
    runtime.gateEnabled = runtime.guidedSavedSettings.gateEnabled;
    runtime.gateSize = runtime.guidedSavedSettings.gateSize;
    runtime.currentGateIndex = runtime.guidedSavedSettings.currentGateIndex;
    runtime.strictGate = runtime.guidedSavedSettings.strictGate;
    runtime.guidedSavedSettings = null;
    applySettingsToUI();
  }
}
