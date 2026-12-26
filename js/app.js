import { runtime } from "./core/state.js";
import { KNOWLEDGE_SCHEMA_VERSION, nowIso } from "./core/constants.js";
import { decorateKnowledgeRow, migrateSharedKnowledge, recordKnowledgeEvidence } from "./core/knowledge.js";
import { applyCourseTheme, boot, clearAppCache, closeSettings, copyPracticeDiagnostics, ensureLiveSyncPortalMounted, exitIntegratedPractice, installArchitectureShells, openLiveSyncModalGlobal, openSettings, readSharedSettings, refreshDataCheck, refreshPracticeDiagnostics, saveCourseTheme, showSettingsView, syncPracticeDock, updateNetworkState, updatePracticeShell } from "./ui/shell.js";
import { $, articleButtons, browseBuiltinBtn, builtinModal, clearBtn, closeBuiltinBtn, closeGateDetailBtn, closeManageDecksBtn, closeSettingsBtn, closeStatsBtn, columnOrderSelectEl, deckSelect, emptyStateBrowseBtn, fileInput, forceUpdateBtn, gameSelect, gateDetailModal, gateEnabledCheckbox, gateExpandBtn, gateSelect, gateSizeSelect, importTypeSelect, installBanner, installBtn, liModeChip, liNextBtn, liPrevBtn, liveSyncDisconnectBtn, liveSyncHostBtn, liveSyncJoinBtn, liveSyncModal, liveSyncOpenBtn, manageDecksBtn, manageDecksModal, modeSelect, modeSummary, newItemOrderSelect, newRatioSelect, newSetNameInput, nextGateBtn, prevGateBtn, profileSelect, qsBackBtn, qsDoneBtn, quickSheet, restartBtn, scopeSelect, sentenceCheckBtn, sentenceEnglish, sentenceExplainBtn, sentenceHintBtn, sentenceModeSelect, sentenceResetBtn, sentenceRevealBtn, sessionNextGateBtn, sessionWholeTableBtn, setSelect, settingsBtnTop, settingsFab, settingsModal, statsBtn, statsModal, statusEl, strictGateCheckbox, themeSelectEl, typingClue, typingHintBtn, typingInput, typingPrompt, typingResult, typingRevealBtn, typingSubmitBtn, uploadBtn, urlImportBtn, urlInput, visibleCountSelect } from "./ui/elements.js";
import { LANG } from "./config.js";
import { explanationTextOf, hintTextOf, renderSentenceLearningTools, renderTypingLearningTools } from "./ui/help.js";
import { applyDeckUI, applyTheme, boolFromSelect, changeSessionDirection, closeGateDetail, closeQuickSheet, closeStats, currentPracticeStateDetail, openGateDetail, openIntegratedUtility, openQuickSheet, openStats, panel_closeSettings, panel_openSettings, refreshGateInfo, refreshSetOptions, refreshStats, renderQuickSheet, renderSessionControlsSummary, saveSettings, showToast, targetDisplay, tryJumpToGate, tryMoveGate, updateGameUI, updateGateUI, updateModeSummary } from "./ui/controls.js";
import { handleRecognitionShortcut, nextRecognitionQuestion, resetRecognition, syncRecognitionAdvance } from "./practice/choices.js";
import { cancelLiveSyncPairing, createProgressDeltaWire, liveSyncCandidateStats, liveSyncMarkDirty, progressDeviceId, progressSyncStateFromDeltaWire, scanLiveSyncAnswer, startLiveSyncHost, startLiveSyncJoin, stopLiveSyncPeer, stopQrCamera } from "./core/sync.js";
import { clearSelections, clearSentenceShortcut, clearWordTypingShortcut, handleChoiceSentenceKeyboard, handleOrderSentenceKeyboard, keyToIndex, practiceShortcutModifier, removeLastOrderWord, selectLeftByIndex, selectRightByIndex } from "./ui/keyboard.js";
import { submitTypingWordAnswer } from "./practice/typing.js";
import { continueAfterOrderFeedback, continueAfterSentenceFeedback, isOrderSentenceComplete, resetSentenceInputs, submitSentenceAnswer } from "./practice/sentences.js";
import { activeElementIsTextInput, clueHtml, focusPracticeInput, maybeAutoSubmitProgressiveWord, renderFullTypingSlots } from "./engine/recall.js";
import { continueAfterTypingFeedback, handleArticleChoice, updateScore, updateTypingActionButtons } from "./practice/match.js";
import { loadBuiltinList, renderManageDecks } from "./ui/decks.js";
import { guidedProgressForRows, importSentencesFromCsv, importWordsFromCsv } from "./core/import.js";
import { adaptiveWordEngineActive, computeProgress, fetchGateRows, flushPracticeWrites, loadCurrentGame } from "./engine/queue.js";
import { forceAppUpdate, updateImportControls } from "./ui/events.js";
import { DB } from "./core/database.js";
import { lockPortraitOrientation, updateVh } from "./ui/device.js";
import { checkEmptyState, endGuidedPractice, ensureIntegratedDefault, init, restartIntegratedPractice, startCatalogPractice } from "./practice/session.js";
import { applyPendingProgressTransfers, applyProgressSyncState } from "./core/progress.js";
import {choiceProgress} from './engine/learning.js';
import { ldRecognitionMode, ldQuizSafeEnglish } from "./engine/recognition.js";
import { setSupportsStudyMode } from "./core/catalog.js";
import { buildPracticeDiagnostics } from "./core/diagnostics.js";

runtime.ALIASES = new Map();
window.LanguageDeckKnowledge = {
  schemaVersion: KNOWLEDGE_SCHEMA_VERSION,
  decorate: decorateKnowledgeRow,
  record: recordKnowledgeEvidence,
  migrate: migrateSharedKnowledge
};
runtime.COURSE_THEME = "system";
runtime.COURSE_THEME = readSharedSettings().theme || "system";
applyCourseTheme();
try {
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (runtime.COURSE_THEME === "system") applyCourseTheme();
  });
} catch (_) {}
runtime.LANGUAGE_CATALOG = [];
runtime.PACKAGE_MANIFEST = null;
runtime.CATALOG_LAUNCH_SERIAL = 0;
runtime.ACTIVE_PRACTICE_MODE = null;
runtime.PRACTICE_RETURN_VIEW = 'practice';
runtime.PRACTICE_DOCK_OBSERVER = null;
runtime.PRACTICE_PENDING_OPTIONS = null;
runtime.PRACTICE_PROGRESS_VIEW = 'deck';
runtime.LAST_PRACTICE_DETAIL = {};
runtime.LAST_SESSION_ADVANCE_RENDERED = 0;
window.addEventListener('ld-practice-state', e => updatePracticeShell(e.detail || {}));
installArchitectureShells();
$('practiceProgressToggle').onclick = () => {
  if ($('practiceProgressToggle').disabled) return;
  runtime.PRACTICE_PROGRESS_VIEW = runtime.PRACTICE_PROGRESS_VIEW === 'deck' ? 'session' : 'deck';
  updatePracticeShell(window.LanguageDeckPractice?.snapshot?.() || runtime.LAST_PRACTICE_DETAIL);
};
$('practiceCommandPill').onclick = () => !runtime.smartRestore && window.LanguageDeckPractice?.openSetup?.();
$('practiceBackBtn').onclick = () => exitIntegratedPractice();
$('practiceDockEndBtn').onclick = () => exitIntegratedPractice();
$('practiceSetupBtn').onclick = () => window.LanguageDeckPractice?.openUtility?.('session', LANG);
$('practiceSettingsBtn').onclick = () => openSettings('main');
$('morePracticeOptionsBtn').onclick = () => {
  closeSettings();
  window.LanguageDeckPractice?.openUtility?.('session', LANG);
};
$('restartPracticeBtn').onclick = async () => {
  if (window.LanguageDeckPractice?.snapshot?.().guided) return;
  await window.LanguageDeckPractice?.restartWithOptions?.(runtime.PRACTICE_PENDING_OPTIONS || {});
  runtime.PRACTICE_PENDING_OPTIONS = null;
  updatePracticeShell(window.LanguageDeckPractice?.snapshot?.() || {});
  closeSettings();
  syncPracticeDock();
};
import { downloadBackup } from './core/backup.js';
$('exportBackupBtn').onclick=()=>downloadBackup().catch(e=>alert(e.message));
$('settingsBtn').onclick = () => openSettings('main');
$('settingsClose').onclick = closeSettings;
$('dataCheckClose').onclick = closeSettings;
$('diagnosticsClose').onclick = closeSettings;
$('settingsBackdrop').onclick = e => {
  if (e.target === $('settingsBackdrop')) closeSettings();
};
$('openDiagnosticsBtn').onclick = () => showSettingsView('diagnostics');
$('diagnosticsBack').onclick = () => showSettingsView('main');
$('refreshDiagnosticsBtn').onclick = refreshPracticeDiagnostics;
$('copyDiagnosticsBtn').onclick = copyPracticeDiagnostics;
$('openDataCheckBtn').onclick = () => showSettingsView('data');
$('dataCheckBack').onclick = () => showSettingsView('main');
$('refreshDataCheckBtn').onclick = refreshDataCheck;
$('clearCacheBtn').onclick = clearAppCache;
$('refreshCourseBtn').onclick = () => location.reload();
document.querySelectorAll('[data-theme-choice]').forEach(b => b.onclick = () => {
  saveCourseTheme(b.dataset.themeChoice);
  applyCourseTheme();
});
$('languageBtn').onclick = () => $('languageBackdrop').classList.remove('hidden');
$('languageClose').onclick = () => $('languageBackdrop').classList.add('hidden');
$('languageBackdrop').onclick = e => {
  if (e.target === $('languageBackdrop')) $('languageBackdrop').classList.add('hidden');
};
window.addEventListener('languagedeck:open-session-options', () => window.LanguageDeckPractice?.openUtility?.('session', LANG));
window.addEventListener('online', updateNetworkState);
window.addEventListener('offline', updateNetworkState);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', {
  scope: './',
  updateViaCache: 'none'
}).catch(console.error);
boot().catch(e => {
  $('practiceLibrary').textContent = e.message;
  console.error(e);
});
runtime.DECK_CONFIG = {};
runtime.SUPPORTED_DECKS = new Set(Object.keys(runtime.DECK_CONFIG));
runtime.masteredReviewLog = {
  day: "",
  scopes: {}
};
runtime.typingHintVisible = false;
runtime.currentGame = "words";
runtime.currentDeck = "de";
runtime.currentSetName = "__all__";
runtime.importType = "words";
runtime.wordMode = "match";
runtime.sentenceMode = "choice";
runtime.practiceScope = "all";
runtime.repetitionProfile = "normal";
runtime.newRatio = 0.4;
runtime.newItemOrder = "smart";
runtime.visibleCount = 4;
runtime.gateEnabled = true;
runtime.gateSize = 50;
runtime.guidedPractice = null;
runtime.guidedSavedSettings = null;
runtime.guidedCompletionTimer = null;
runtime.currentGateIndex = 0;
runtime.totalGates = 0;
runtime.strictGate = true;
runtime.theme = "system";
runtime.recognitionDirection = "target_to_english";
runtime.columnOrder = "english_first";
runtime.selectedLeft = null;
runtime.selectedRight = null;
runtime.matchedIds = new Set();
runtime.locked = false;
runtime.pendingArticlePairId = null;
runtime.correctCount = 0;
runtime.wrongCount = 0;
runtime.sessionNewAnswers = 0;
runtime.sessionReviewAnswers = 0;
runtime.sessionArticleReturns = 0;
runtime.sessionProgressAdvances = 0;
runtime.sessionReinforcements = 0;
runtime.sessionMasteryGains = 0;
runtime.sessionStableGains = 0;
runtime.sessionLoadedIds = new Set();
runtime.sessionSelectionHistoryIds = new Set();
runtime.wordQueue = [];
runtime.currentWordRoundPairs = [];
runtime.rightOrder = [];
runtime.currentTypingWord = null;
runtime.currentTypingChallenge = null;
runtime.wordTypingAwaitingContinue = false;
runtime.wordProgressiveAutoSubmitTimer = null;
runtime.sentenceProgressiveAutoSubmitTimer = null;
runtime.wordAttemptHadError = false;
runtime.sentenceQueue = [];
runtime.sentencePool = [];
runtime.currentSentence = null;
runtime.currentSentenceData = null;
runtime.activeBlankIndex = 0;
runtime.combinedCurrentType = null;
runtime.combinedPair = null;
runtime.combinedLastTaskKey = "";
runtime.combinedLastUnlockedCount = 0;
runtime.wordFetchInFlight = null;
runtime.sentenceFetchInFlight = null;
runtime.practiceWriteChain = Promise.resolve();
runtime.practicePendingWrites = 0;
runtime.practiceWriteErrors = 0;
runtime.sessionMistakeReturns = new Map();
runtime.sessionArticleBlockedIds = new Set();
runtime.wordInterleaveCooldown = new Map();
runtime.deferredWordReturns = new Map();
runtime.gateContinuationMode = false;
runtime.gateContinuationSeenIds = new Set();
runtime.lastPracticeProgress = {
  total: 0,
  mastered: 0,
  stable: 0,
  new: 0,
  due: 0,
  percent: 0,
  is_complete: false,
  totalGates: 0,
  gateIndex: 0,
  intakeOccupied: 0,
  intakeLimit: 0
};
if (typingHintBtn) typingHintBtn.addEventListener("click", () => {
  runtime.typingHintVisible = !runtime.typingHintVisible;
  if(runtime.typingHintVisible)runtime.usedWordHint=true;
  typingHintBtn.blur();
  renderTypingLearningTools();
});
if (sentenceHintBtn) sentenceHintBtn.addEventListener("click", () => {
  if (!runtime.currentSentenceData) return;
  const next = !runtime.currentSentenceData.showHint;
  runtime.currentSentenceData.showHint = next;
  if (next) runtime.currentSentenceData.showExplanation = false;
  sentenceHintBtn.blur();
  renderSentenceLearningTools();
});
if (sentenceExplainBtn) sentenceExplainBtn.addEventListener("click", () => {
  if (!runtime.currentSentenceData) return;
  const next = !runtime.currentSentenceData.showExplanation;
  runtime.currentSentenceData.showExplanation = next;
  if (next) runtime.currentSentenceData.showHint = false;
  sentenceExplainBtn.blur();
  renderSentenceLearningTools();
});
if (typingPrompt) typingPrompt.addEventListener("click", () => {
  if (!runtime.currentTypingWord || !hintTextOf(runtime.currentTypingWord)) return;
  runtime.typingHintVisible = !runtime.typingHintVisible;
  if(runtime.typingHintVisible)runtime.usedWordHint=true;
  renderTypingLearningTools();
});
if (sentenceEnglish) sentenceEnglish.addEventListener("click", () => {
  if (!runtime.currentSentenceData) return;
  const hasHint = !!hintTextOf(runtime.currentSentence);
  const hasExpl = !!explanationTextOf(runtime.currentSentence);
  if (!hasHint && !hasExpl) return;
  if (hasHint) {
    const next = !runtime.currentSentenceData.showHint;
    runtime.currentSentenceData.showHint = next;
    if (next) runtime.currentSentenceData.showExplanation = false;
  } else {
    runtime.currentSentenceData.showExplanation = !runtime.currentSentenceData.showExplanation;
  }
  renderSentenceLearningTools();
});
runtime.textGoal = "comprehension";
runtime.textTranslationMode = "onDemand";
try {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (runtime.theme === "system") applyTheme();
  });
} catch (_) {/* old browsers */}
runtime.quickSheetStep = 1;
if (qsBackBtn) qsBackBtn.addEventListener("click", () => {
  runtime.quickSheetStep = 1;
  renderQuickSheet();
});
runtime.recognitionSession = null;
runtime.recognitionSerial = 0;
runtime.recognitionAdvanceTimer = null;
const recognitionOverlayObserver = new MutationObserver(syncRecognitionAdvance);
for (const node of document.querySelectorAll(".modal-backdrop,.sheet-backdrop,#practiceStudyHost")) {
  recognitionOverlayObserver.observe(node, {
    attributes: true,
    attributeFilter: ["class"]
  });
}
document.addEventListener("visibilitychange", syncRecognitionAdvance);
$("recognitionNext").onclick = () => nextRecognitionQuestion();
Object.defineProperty(statusEl, "textContent", function () {
  const proto = Object.getPrototypeOf(statusEl);
  const desc = Object.getOwnPropertyDescriptor(proto, "textContent") || Object.getOwnPropertyDescriptor(Node.prototype, "textContent");
  return {
    configurable: true,
    get() {
      return desc.get.call(this);
    },
    set(v) {
      desc.set.call(this, v);
      const li = document.getElementById("liStatus");
      if (li) li.textContent = v || "";
    }
  };
}());
runtime.orderViewportFitFrame = 0;
runtime.sentenceViewportFitFrame = 0;
document.addEventListener("keydown", async event => {
  if($("progressDialog").open)return;
  if (event.key === "Escape") {
    if (settingsModal.classList.contains("active")) {
      panel_closeSettings();
      return;
    }
    if (quickSheet.classList.contains("active")) {
      closeQuickSheet();
      return;
    }
    if (statsModal.classList.contains("active")) {
      closeStats();
      return;
    }
    if (gateDetailModal.classList.contains("active")) {
      closeGateDetail();
      return;
    }
    if (builtinModal.classList.contains("active")) {
      builtinModal.classList.remove("active");
      return;
    }
    if ($("qrTransferModal")?.classList.contains("active")) {
      cancelLiveSyncPairing();
      return;
    }
    if ($("liveSyncModal")?.classList.contains("active")) {
      $("liveSyncModal").classList.remove("active");
      return;
    }
  }
  if (handleRecognitionShortcut(event)) return;
  const modifier = practiceShortcutModifier(event);
  if (modifier && event.key === "Enter") {
    if (runtime.currentGame === "words" && runtime.currentTypingWord) {
      event.preventDefault();
      await submitTypingWordAnswer(true);
      return;
    }
    if ((runtime.currentGame === "sentences" || runtime.currentGame === "grammar") && runtime.currentSentence) {
      event.preventDefault();
      await submitSentenceAnswer(true);
      return;
    }
  }
  if (modifier && (event.key === "Backspace" || event.key === "Delete")) {
    if (runtime.currentGame === "words" && clearWordTypingShortcut()) {
      event.preventDefault();
      return;
    }
    if ((runtime.currentGame === "sentences" || runtime.currentGame === "grammar") && clearSentenceShortcut()) {
      event.preventDefault();
      return;
    }
  }
  const isContinueKey = event.key === "Enter" || event.key === " ";
  if (isContinueKey && !activeElementIsTextInput()) {
    if (runtime.currentGame === "words" && runtime.wordTypingAwaitingContinue) {
      event.preventDefault();
      await continueAfterTypingFeedback();
      return;
    }
    if ((runtime.currentGame === "sentences" || runtime.currentGame === "grammar") && runtime.currentSentenceData?.feedbackAwaitingContinue) {
      event.preventDefault();
      await continueAfterSentenceFeedback();
      return;
    }
    if ((runtime.currentGame === "sentences" || runtime.currentGame === "grammar") && runtime.sentenceMode === "order" && runtime.currentSentenceData?.orderAwaitingContinue) {
      event.preventDefault();
      continueAfterOrderFeedback();
      return;
    }
  }
  if (event.target === typingInput) return;
  if (event.target === urlInput || event.target === newSetNameInput) return;
  if ((runtime.currentGame === "sentences" || runtime.currentGame === "grammar") && event.target.classList && event.target.classList.contains("blank-input")) return;
  if (runtime.currentGame === "words") {
    if (runtime.pendingArticlePairId !== null) {
      if (event.key === "1") {
        event.preventDefault();
        await handleArticleChoice("der");
      } else if (event.key === "2") {
        event.preventDefault();
        await handleArticleChoice("die");
      } else if (event.key === "3") {
        event.preventDefault();
        await handleArticleChoice("das");
      }
      return;
    }
    if (runtime.wordMode !== "match") return;
    if (event.key === "Escape") {
      event.preventDefault();
      clearSelections();
      return;
    }
    const i = keyToIndex(event.key);
    if (i === null) return;
    event.preventDefault();
    if (runtime.selectedLeft === null) selectLeftByIndex(i);else selectRightByIndex(i);
    return;
  }
  if ((runtime.currentGame === "sentences" || runtime.currentGame === "grammar") && runtime.sentenceMode === "order") {
    if (event.key === "Backspace" || event.key === "Delete") {
      if (removeLastOrderWord()) event.preventDefault();
      return;
    }
    if (event.key === "Enter") {
      if (runtime.currentSentenceData?.orderAwaitingContinue) {
        event.preventDefault();
        continueAfterOrderFeedback();
        return;
      }
      if (isOrderSentenceComplete()) {
        event.preventDefault();
        await submitSentenceAnswer(false);
      }
      return;
    }
    const i = keyToIndex(event.key);
    if (i !== null && handleOrderSentenceKeyboard(i)) event.preventDefault();
    return;
  }
  if ((runtime.currentGame === "sentences" || runtime.currentGame === "grammar") && runtime.sentenceMode === "choice") {
    const i = keyToIndex(event.key);
    if (i !== null) {
      event.preventDefault();
      handleChoiceSentenceKeyboard(i);
    }
  }
});
runtime.githubDeckCache = null;
runtime.qrTransferStream = null;
runtime.qrTransferScanTimer = null;
runtime.liveSyncPeer = null;
runtime.liveSyncChannel = null;
runtime.liveSyncConnectTimer = null;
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
runtime.liveSyncSendTimer = null;
runtime.liveSyncWatchTimer = null;
runtime.liveSyncHeartbeatTimer = null;
runtime.liveSyncRemoteApplyDepth = 0;
runtime.liveSyncLocalSignature = "";
runtime.liveSyncIncoming = null;
runtime.liveSyncReceivedDeltas = 0;
runtime.liveSyncSentDeltas = 0;
globalThis.LanguageDeckLiveSync = {
  markDirty: liveSyncMarkDirty,
  isConnected: () => runtime.liveSyncActive,
  disconnect: () => stopLiveSyncPeer("Live sync disconnected.")
};
settingsBtnTop.addEventListener("click", panel_openSettings);
if (settingsFab) settingsFab.addEventListener("click", panel_openSettings);
closeSettingsBtn.addEventListener("click", panel_closeSettings);
settingsModal.addEventListener("click", e => {
  if (e.target === settingsModal) panel_closeSettings();
});
modeSummary.addEventListener("click", openQuickSheet);
qsDoneBtn.addEventListener("click", closeQuickSheet);
quickSheet.addEventListener("click", e => {
  if (e.target === quickSheet) closeQuickSheet();
});
if (liModeChip) liModeChip.addEventListener("click", openQuickSheet);
statsBtn.addEventListener("click", openStats);
closeStatsBtn.addEventListener("click", closeStats);
statsModal.addEventListener("click", e => {
  if (e.target === statsModal) closeStats();
});
gateExpandBtn.addEventListener("click", openGateDetail);
closeGateDetailBtn.addEventListener("click", closeGateDetail);
gateDetailModal.addEventListener("click", e => {
  if (e.target === gateDetailModal) closeGateDetail();
});
emptyStateBrowseBtn.addEventListener("click", () => {
  builtinModal.classList.add("active");
  loadBuiltinList();
});
closeBuiltinBtn.addEventListener("click", () => builtinModal.classList.remove("active"));
builtinModal.addEventListener("click", e => {
  if (e.target === builtinModal) builtinModal.classList.remove("active");
});
browseBuiltinBtn.addEventListener("click", () => {
  builtinModal.classList.add("active");
  loadBuiltinList();
});
if (manageDecksBtn) manageDecksBtn.addEventListener("click", () => {
  manageDecksModal.classList.add("active");
  renderManageDecks();
});
ensureLiveSyncPortalMounted();
if (liveSyncOpenBtn) {
  liveSyncOpenBtn.addEventListener("click", openLiveSyncModalGlobal);
  $("closeLiveSyncBtn").addEventListener("click", () => liveSyncModal.classList.remove("active"));
  liveSyncModal.addEventListener("click", e => {
    if (e.target === liveSyncModal) liveSyncModal.classList.remove("active");
  });
  liveSyncHostBtn?.addEventListener("click", startLiveSyncHost);
  liveSyncJoinBtn?.addEventListener("click", startLiveSyncJoin);
  liveSyncDisconnectBtn?.addEventListener("click", () => {
    stopQrCamera();
    $("qrTransferModal").classList.remove("active");
    stopLiveSyncPeer("Live sync disconnected.");
  });
  $("qrTransferScanReplyBtn").addEventListener("click", scanLiveSyncAnswer);
  $("qrTransferCloseBtn").addEventListener("click", cancelLiveSyncPairing);
  $("qrTransferModal").addEventListener("click", e => {
    if (e.target === $("qrTransferModal")) cancelLiveSyncPairing();
  });
}
if (closeManageDecksBtn) closeManageDecksBtn.addEventListener("click", () => manageDecksModal.classList.remove("active"));
manageDecksModal.addEventListener("click", e => {
  if (e.target === manageDecksModal) manageDecksModal.classList.remove("active");
});
uploadBtn.addEventListener("click", async () => {
  const file = fileInput.files[0];
  if (!file) {
    showToast("Pick a CSV file first.");
    return;
  }
  const setName = (newSetNameInput.value || "").trim() || "default";
  try {
    const text = await file.text();
    const n = runtime.importType === "words" ? await importWordsFromCsv(text, runtime.currentDeck, setName) : await importSentencesFromCsv(text, runtime.currentDeck, setName);
    showToast(`Imported ${n} ${runtime.importType === "words" ? "words" : "sentences"} into "${setName}".`);
    fileInput.value = "";
    runtime.currentSetName = setName;
    runtime.currentGateIndex = 0;
    await refreshSetOptions();
    await refreshStats();
    await loadCurrentGame(true);
    panel_closeSettings();
  } catch (err) {
    showToast("Error: " + err.message);
  }
});
urlImportBtn.addEventListener("click", async () => {
  const url = (urlInput.value || "").trim();
  if (!url) {
    showToast("Paste a CSV URL first.");
    return;
  }
  const setName = (newSetNameInput.value || "").trim() || "default";
  try {
    const r = await fetch(url, {
      cache: "no-cache"
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const text = await r.text();
    const n = runtime.importType === "words" ? await importWordsFromCsv(text, runtime.currentDeck, setName) : await importSentencesFromCsv(text, runtime.currentDeck, setName);
    showToast(`Imported ${n} ${runtime.importType === "words" ? "words" : "sentences"} into "${setName}".`);
    urlInput.value = "";
    runtime.currentSetName = setName;
    runtime.currentGateIndex = 0;
    await refreshSetOptions();
    await refreshStats();
    await loadCurrentGame(true);
    panel_closeSettings();
  } catch (err) {
    showToast("Error: " + err.message);
  }
});
forceUpdateBtn.addEventListener("click", forceAppUpdate);
restartBtn.addEventListener("click", async () => {
  await loadCurrentGame(true);
  panel_closeSettings();
});
clearBtn.addEventListener("click", async () => {
  const tt = runtime.importType;
  const scopeLabel = runtime.currentSetName === "__all__" ? `ALL ${runtime.currentDeck.toUpperCase()}` : `deck ${runtime.currentSetName}`;
  const ok = confirm(`Really clear ${scopeLabel} ${tt === "words" ? "words" : "sentences"}? This cannot be undone.`);
  if (!ok) return;
  const table = tt === "words" ? "word_pairs" : "sentence_pairs";
  const n = await DB.clear(table, runtime.currentDeck, runtime.currentSetName);
  showToast(`Cleared ${n} items.`);
  runtime.sessionLoadedIds = new Set();
  runtime.wordQueue = [];
  runtime.sentenceQueue = [];
  runtime.sentencePool = [];
  runtime.currentGateIndex = 0;
  runtime.totalGates = 0;
  await refreshSetOptions();
  await refreshStats();
  await refreshGateInfo();
  await loadCurrentGame(true);
  panel_closeSettings();
});
gameSelect.addEventListener("change", async () => {
  runtime.currentGame = gameSelect.value;
  runtime.currentGateIndex = 0;
  runtime.sessionLoadedIds = new Set();
  saveSettings();
  await refreshSetOptions();
  updateGameUI();
  await refreshStats();
  await refreshGateInfo();
  await loadCurrentGame(true);
});
deckSelect.addEventListener("change", async () => {
  runtime.currentDeck = deckSelect.value;
  runtime.currentGateIndex = 0;
  runtime.sessionLoadedIds = new Set();
  saveSettings();
  await refreshSetOptions();
  applyDeckUI();
  updateGameUI();
  await refreshStats();
  await refreshGateInfo();
  await loadCurrentGame(true);
});
setSelect.addEventListener("change", async () => {
  runtime.currentSetName = setSelect.value;
  runtime.currentGateIndex = 0;
  runtime.sessionLoadedIds = new Set();
  saveSettings();
  updateModeSummary();
  await refreshStats();
  await refreshGateInfo();
  await loadCurrentGame(true);
});
importTypeSelect.addEventListener("change", () => {
  runtime.importType = importTypeSelect.value;
  saveSettings();
  updateModeSummary();
  updateImportControls();
});
modeSelect.addEventListener("change", async () => {
  runtime.wordMode = modeSelect.value;
  saveSettings();
  updateGameUI();
  if (runtime.currentGame === "words") await loadCurrentGame(true);
});
sentenceModeSelect.addEventListener("change", async () => {
  runtime.sentenceMode = sentenceModeSelect.value;
  saveSettings();
  updateGameUI();
  if (runtime.currentGame === "sentences" || runtime.currentGame === "grammar") await loadCurrentGame(true);
});
scopeSelect.addEventListener("change", async () => {
  runtime.practiceScope = scopeSelect.value;
  saveSettings();
  await loadCurrentGame(true);
});
profileSelect.addEventListener("change", async () => {
  runtime.repetitionProfile = profileSelect.value;
  saveSettings();
  await loadCurrentGame(true);
});
newRatioSelect.addEventListener("change", async () => {
  runtime.newRatio = parseFloat(newRatioSelect.value);
  saveSettings();
  await loadCurrentGame(true);
});
if (newItemOrderSelect) {
  newItemOrderSelect.addEventListener("change", async () => {
    runtime.newItemOrder = newItemOrderSelect.value === "csv" ? "csv" : "smart";
    runtime.sessionLoadedIds = new Set();
    saveSettings();
    await loadCurrentGame(true);
  });
}
visibleCountSelect.addEventListener("change", async () => {
  runtime.visibleCount = parseInt(visibleCountSelect.value, 10);
  saveSettings();
  if (runtime.currentGame === "words" && runtime.wordMode === "match") await loadCurrentGame(true);
});
gateEnabledCheckbox.addEventListener("change", async () => {
  runtime.gateEnabled = boolFromSelect(gateEnabledCheckbox);
  runtime.currentGateIndex = 0;
  runtime.sessionLoadedIds = new Set();
  saveSettings();
  updateGateUI();
  await loadCurrentGame(true);
});
gateSizeSelect.addEventListener("change", async () => {
  runtime.gateSize = parseInt(gateSizeSelect.value, 10);
  runtime.currentGateIndex = 0;
  saveSettings();
  await loadCurrentGame(true);
});
strictGateCheckbox.addEventListener("change", async () => {
  runtime.strictGate = boolFromSelect(strictGateCheckbox);
  saveSettings();
  updateModeSummary();
  await refreshGateInfo();
});
if (themeSelectEl) {
  themeSelectEl.addEventListener("change", () => {
    runtime.theme = themeSelectEl.value;
    applyTheme();
    saveSettings();
  });
}
if (columnOrderSelectEl) {
  columnOrderSelectEl.addEventListener("change", () => {
    changeSessionDirection(columnOrderSelectEl.value);
  });
}
prevGateBtn.addEventListener("click", () => tryMoveGate(-1));
nextGateBtn.addEventListener("click", () => tryMoveGate(1));
if (sessionNextGateBtn) sessionNextGateBtn.addEventListener("click", async () => {
  await tryMoveGate(1);
  renderSessionControlsSummary();
});
if (sessionWholeTableBtn) sessionWholeTableBtn.addEventListener("click", () => {
  gateEnabledCheckbox.value = "false";
  gateEnabledCheckbox.dispatchEvent(new Event("change"));
});
if (liPrevBtn) liPrevBtn.addEventListener("click", () => tryMoveGate(-1));
if (liNextBtn) liNextBtn.addEventListener("click", () => tryMoveGate(1));
gateSelect.addEventListener("change", async () => {
  const t = parseInt(gateSelect.value, 10);
  if (!Number.isNaN(t)) await tryJumpToGate(t);
});
articleButtons.forEach(b => {
  b.addEventListener("click", async () => {
    await handleArticleChoice(b.dataset.article || "");
  });
});
typingSubmitBtn.addEventListener("click", () => submitTypingWordAnswer(false));
typingRevealBtn.addEventListener("click", () => submitTypingWordAnswer(true));
typingClue.addEventListener("click", () => {
  if (typingInput.classList.contains("slot-answer-input-hidden") || typingInput.classList.contains("desktop-masked-input-hidden")) focusPracticeInput(typingInput);
});
typingInput.addEventListener("input", () => {
  // One shared visual model: masked levels and full typing both keep their
  // character slots on screen while typed characters fill them live.
  if (adaptiveWordEngineActive() && runtime.currentTypingChallenge && runtime.currentTypingChallenge.masked) {
    typingClue.innerHTML = clueHtml(runtime.currentTypingChallenge.masked, typingInput.value, runtime.currentTypingChallenge.missing || "", false, true);
    typingResult.textContent = "";
    maybeAutoSubmitProgressiveWord();
  } else if (runtime.currentTypingWord) {
    renderFullTypingSlots(typingClue, targetDisplay(runtime.currentTypingWord), typingInput.value);
    typingResult.textContent = "";
  }
  updateTypingActionButtons();
});
typingInput.addEventListener("keydown", async e => {
  if (practiceShortcutModifier(e) && e.key === "Enter") {
    e.preventDefault();
    e.stopPropagation();
    await submitTypingWordAnswer(true);
    return;
  }
  if (practiceShortcutModifier(e) && (e.key === "Backspace" || e.key === "Delete")) {
    e.preventDefault();
    e.stopPropagation();
    clearWordTypingShortcut();
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    e.stopPropagation();
    await submitTypingWordAnswer(false);
  }
});
sentenceCheckBtn.addEventListener("click", () => submitSentenceAnswer(false));
sentenceResetBtn.addEventListener("click", resetSentenceInputs);
sentenceRevealBtn.addEventListener("click", () => submitSentenceAnswer(true));
runtime.deferredPrompt = null;
window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault();
  runtime.deferredPrompt = e;
  installBanner.classList.add("visible");
});
installBtn.addEventListener("click", async () => {
  if (!runtime.deferredPrompt) return;
  installBanner.classList.remove("visible");
  runtime.deferredPrompt.prompt();
  try {
    await runtime.deferredPrompt.userChoice;
  } catch (_) {}
  runtime.deferredPrompt = null;
});
window.addEventListener("appinstalled", () => {
  installBanner.classList.remove("visible");
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flushPracticeWrites();
});
window.addEventListener("pagehide", () => {
  flushPracticeWrites();
});
(function setupIosInstallHint() {
  const iosBanner = document.getElementById("iosInstallBanner");
  const dismissBtn = document.getElementById("iosInstallDismissBtn");
  if (!iosBanner || !dismissBtn) return;
  const ua = window.navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  const isStandalone = window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  const dismissedKey = "languagedeck_ios_install_dismissed";
  const wasDismissed = localStorage.getItem(dismissedKey) === "1";
  if (isIos && !isStandalone && !wasDismissed) {
    iosBanner.classList.add("visible");
  }
  dismissBtn.addEventListener("click", () => {
    iosBanner.classList.remove("visible");
    try {
      localStorage.setItem(dismissedKey, "1");
    } catch (_) {}
  });
})();
lockPortraitOrientation();
window.addEventListener("load", lockPortraitOrientation);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) lockPortraitOrientation();
});
runtime.stableViewportHeight = Math.max(window.innerHeight || 0, window.visualViewport && window.visualViewport.height || 0);
updateVh();
window.addEventListener("resize", updateVh);
window.addEventListener("focusin", () => setTimeout(updateVh, 0));
window.addEventListener("focusout", () => setTimeout(updateVh, 120));
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", updateVh);
  window.visualViewport.addEventListener("scroll", updateVh);
}
window.addEventListener("orientationchange", () => {
  // Orientation change fires before innerHeight settles; sample twice and
  // reset the stable baseline for the new orientation.
  runtime.stableViewportHeight = Math.max(window.innerHeight || 0, window.visualViewport && window.visualViewport.height || 0);
  updateVh();
  setTimeout(() => {
    runtime.stableViewportHeight = Math.max(window.innerHeight || 0, window.visualViewport && window.visualViewport.height || 0);
    updateVh();
  }, 100);
  setTimeout(updateVh, 400);
});
window.addEventListener("load", updateVh);
runtime.integratedInitialized = false;
runtime.catalogSessionSerial = 0;
window.LanguageDeckPractice = {
  async startCatalog(spec) {
    return startCatalogPractice(spec);
  },
  async openUtility(tool, language) {
    return openIntegratedUtility(tool, language);
  },
  async endGuided() {
    resetRecognition();
    return endGuidedPractice();
  },
  async start(mode = "words") {
    const requested = ["words", "sentences"].includes(mode) ? mode : "words";
    if (!runtime.integratedInitialized) {
      await init(requested);
      runtime.integratedInitialized = true;
    } else {
      runtime.currentGame = requested;
      gameSelect.value = requested;
      await refreshSetOptions();
      applyDeckUI();
      updateGameUI();
      updateScore();
      updateModeSummary();
      await refreshStats();
      await refreshGateInfo();
      await loadCurrentGame(true);
      await checkEmptyState();
    }
    if (await ensureIntegratedDefault(requested)) {
      await refreshSetOptions();
      setSelect.value = runtime.currentSetName;
      applyDeckUI();
      updateGameUI();
      updateScore();
      updateModeSummary();
      await refreshStats();
      await refreshGateInfo();
      await loadCurrentGame(true);
      await checkEmptyState();
    }
    try {
      await applyPendingProgressTransfers();
    } catch (_) {}
    updateModeSummary();
    return this.snapshot();
  },
  openSetup() {
    openQuickSheet();
  },
  save() {
    if (!runtime.guidedPractice) saveSettings();
  },
  async restart() {
    return restartIntegratedPractice({});
  },
  async restartWithOptions(options = {}) {
    return restartIntegratedPractice(options);
  },
  snapshot() {
    return currentPracticeStateDetail();
  },
  async flush() {
    await flushPracticeWrites();
  },
  async dataCheck() {
    const pendingAtOpen = runtime.practicePendingWrites;
    await flushPracticeWrites();
    const table = runtime.currentGame === "words" ? "word_pairs" : "sentence_pairs";
    let all = await DB.getAll(table, runtime.currentDeck, runtime.currentSetName);
    if (runtime.currentGame === "words") all = all.filter(r => ldQuizSafeEnglish(r.english, false));
    if (runtime.currentSetName === "__all__" && (runtime.currentGame === "grammar" || runtime.currentGame === "sentences")) all = all.filter(r => setSupportsStudyMode(r.set_name, runtime.currentGame, runtime.currentDeck));
    const useGateSize = runtime.currentGame === "words" ? runtime.gateSize : Math.min(runtime.gateSize, 50);
    const scopeRows = runtime.gateEnabled ? fetchGateRows(all, runtime.currentGateIndex, useGateSize) : all;
    const recognition=runtime.currentGame==='words' && ldRecognitionMode(runtime.wordMode);
    const measure=rows=>recognition?choiceProgress(rows,runtime.recognitionDirection==='english_to_target'):runtime.guidedPractice?guidedProgressForRows(rows,runtime.guidedPractice):computeProgress(rows);
    const progress=measure(scopeRows), deckProgress=measure(all),
      now = nowIso();
    return {
      ...currentPracticeStateDetail(),
      progress,
      pendingAtOpen,
      deckTotal: all.length,
      deckMastered: deckProgress.mastered,
      deckDue: recognition ? deckProgress.due : all.filter(r => r.next_due != null && r.next_due <= now).length,
      deckNew: all.filter(r => r.next_due == null).length,
      wrongMarked: all.filter(r => Math.max(r.learning_pressure | 0, r.article_pressure | 0) > 0).length,
      totalGates: runtime.totalGates,
      gateIndex: runtime.currentGateIndex
    };
  },
  async diagnostics() {
    return buildPracticeDiagnostics();
  },
  async retryPendingProgress() {
    return applyPendingProgressTransfers();
  },
  liveSyncDiagnostics: {
    deviceId: () => progressDeviceId(),
    createDeltaWire: (since = 0, receiverId = "") => createProgressDeltaWire(since, receiverId),
    stateFromDeltaWire: wire => progressSyncStateFromDeltaWire(wire),
    mergeState: state => applyProgressSyncState(state),
    candidateStats: description => liveSyncCandidateStats(description),
    isConnected: () => runtime.liveSyncActive
  }
};
runtime.transferTail = Promise.resolve();
$('roundMeter').onclick=()=>{
  $('progressDialog').showModal();
  syncRecognitionAdvance();
};
$('progressDialog').addEventListener('close',()=>{
  syncRecognitionAdvance();
  if(!$('roundMeter').hidden)$('roundMeter').focus({preventScroll:true});
});
