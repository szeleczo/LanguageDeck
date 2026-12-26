import { runtime } from "../core/state.js";
import { SETTINGS_KEY, nowIso } from "../core/constants.js";
import { currentMasteredReviewCount, isMastered, leadingConfiguredArticle, masteredDailyQuota, masteredReviewsRemainingToday, normalizeDeck } from "../engine/schedule.js";
import { $, builtinModal, clearBtn, deckSelect, gameSelect, gateDetailModal, gateDetailTitle, gateExpandBtn, gateLabel, gateMetaText, gatePanel, gateProgressFill, gateProgressText, gateSelect, gateStatsText, gdDue, gdMastered, gdNew, gdProgress, hardestList, hardestTitle, importLanguageLabel, learningDoctorGrid, learningDoctorNote, leftColumnTitle, manageDecksModal, modeSelect, modeSummary, nextGateBtn, prevGateBtn, qsBackBtn, qsDeckList, qsLang, qsLangNote, qsModeSeg, qsPrimaryPage, qsSecondaryPage, qsTitle, qsVariantSeg, quickSheet, restartBtn, rightColumnTitle, sentenceContainer, sentenceModeSelect, setSelect, settingsModal, statDue, statNew, statStable, statTotal, statsModal, toastEl, typingHelp, typingInput, visibleCountSelect, wordMatchContainer, wordTypingContainer } from "./elements.js";
import { cancelRecognitionAdvance, nextRecognitionQuestion, recognitionActive, recognitionSurfaceAvailable, recognitionVariantLabel, renderRecognitionQuestion } from "../practice/choices.js";
import { activeLearningPoolLimit, adaptiveWordEngineActive, computeProgress, countLearning, fetchGateRows, loadCurrentGame, mistakeReturnCount } from "../engine/queue.js";
import { ldQuizSafeEnglish, ldRecognitionMode, ldRecognitionQuestion } from "../engine/recognition.js";
import { APP_BUILD } from "../config.js";
import { escapeHtml, isTouchPrimaryDevice } from "../engine/recall.js";
import { renderManageDecks, syncLanguageSelectOptions } from "./decks.js";
import { applySettingsToUI } from "../practice/session.js";
import { DB } from "../core/database.js";
import { setSupportsStudyMode } from "../core/catalog.js";
import { shouldPromptArticle } from "./help.js";
import { hideArticleModal } from "../practice/match.js";
import { guidedProgressForRows } from "../core/import.js";
export { applyColumnOrder, applyDeckUI, applyTheme, articleOf, boolFromSelect, changeSessionDirection, closeGateDetail, closeQuickSheet, closeStats, currentPracticeStateDetail, deckCfg, dispatchPracticeState, hasArticle, keyboardConfig, languageEntries, languageFlag, languageLocaleForDeck, languageLowerForDeck, languageName, loadSettings, openGateDetail, openIntegratedUtility, openQuickSheet, openStats, panel_closeSettings, panel_openSettings, refreshGateInfo, refreshSetOptions, refreshStats, renderQuickSheet, renderSessionControlsSummary, renderSessionDirectionControl, saveSettings, showToast, targetDisplay, targetWordOnly, textNormalize, tryJumpToGate, tryMoveGate, updateGameUI, updateGateUI, updateModeSummary };

function textNormalize(value) {
  return languageLowerForDeck(value).normalize("NFC").replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, "").replace(/\s+/g, " ").trim();
}
function saveSettings() {
  if(runtime.smartRestore)return;
  const s = {
    currentGame: runtime.currentGame,
    currentDeck: runtime.currentDeck,
    currentSetName: runtime.currentSetName,
    importType: runtime.importType,
    wordMode: runtime.wordMode,
    sentenceMode: runtime.sentenceMode,
    practiceScope: runtime.practiceScope,
    repetitionProfile: runtime.repetitionProfile,
    newRatio: runtime.newRatio,
    newItemOrder: runtime.newItemOrder,
    visibleCount: runtime.visibleCount,
    textGoal: runtime.textGoal,
    textTranslationMode: runtime.textTranslationMode,
    gateEnabled: runtime.gateEnabled,
    gateSize: runtime.gateSize,
    currentGateIndex: runtime.currentGateIndex,
    strictGate: runtime.strictGate,
    theme: runtime.theme,
    columnOrder: runtime.columnOrder,
    recognitionDirection: runtime.recognitionDirection
  };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch (_) {}
}
function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}
function applyTheme() {
  const html = document.documentElement;
  if (runtime.theme === "light") html.setAttribute("data-theme", "light");else if (runtime.theme === "dark") html.setAttribute("data-theme", "dark");else html.removeAttribute("data-theme");

  // Keep the browser theme-color meta in sync, so the Android status bar
  // and PWA chrome match the actual rendered background.
  const dark = runtime.theme === "dark" || runtime.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) themeColorMeta.setAttribute("content", dark ? "#0b1120" : "#f8fafc");
}
function applyColumnOrder() {
  document.documentElement.setAttribute("data-col-order", runtime.columnOrder);
}
function deckCfg(deck = runtime.currentDeck) {
  return runtime.DECK_CONFIG[normalizeDeck(deck)] || Object.values(runtime.DECK_CONFIG)[0] || {};
}
function languageLocaleForDeck(deck = runtime.currentDeck) {
  return deckCfg(deck).comparison?.locale || undefined;
}
function languageLowerForDeck(value, deck = runtime.currentDeck) {
  return String(value || "").toLocaleLowerCase(languageLocaleForDeck(deck));
}
function keyboardConfig(deck = runtime.currentDeck) {
  const configured = deckCfg(deck).keyboard || {},
    rows = Array.isArray(configured.rows) ? configured.rows.map(row => Array.from(String(row || "")).map(ch => languageLowerForDeck(ch, deck)).filter(Boolean)).filter(row => row.length) : [];
  if (configured.mode !== "inline" || !rows.length) throw new Error(`The ${languageName(deck)} package needs an in-app keyboard layout.`);
  return {
    mode: "inline",
    rows,
    punctuation: Array.isArray(configured.punctuation) ? configured.punctuation.map(String) : [],
    accentSlots: configured.accentSlots && typeof configured.accentSlots === "object" ? configured.accentSlots : {}
  };
}
function languageEntries() {
  return Object.entries(runtime.DECK_CONFIG).map(([code, cfg]) => ({
    code,
    cfg
  }));
}
function languageName(deck = runtime.currentDeck) {
  return deckCfg(deck).shortLabel || deckCfg(deck).targetName || normalizeDeck(deck).toUpperCase();
}
function languageFullLabel(deck = runtime.currentDeck) {
  return deckCfg(deck).label || `${deckCfg(deck).sourceName || "English"} → ${languageName(deck)}`;
}
function languageFlag(deck = runtime.currentDeck) {
  return deckCfg(deck).flag || "🌐";
}
function boolFromSelect(el) {
  return el.value === "true";
}
function showToast(msg, ms = 2400) {
  toastEl.textContent = msg;
  toastEl.classList.add("visible");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.remove("visible"), ms);
}
function currentPracticeStateDetail() {
  const variantLabels = {
    match: "Match",
    typing: "Type",
    progressive: "Adaptive missing letters",
    recognition: recognitionVariantLabel("recognition"),
    "recognition-reverse": recognitionVariantLabel("recognition-reverse"),
    choice: "Word bank",
    order: "Reorder",
    comprehension: "Reading",
    active: "Deep",
    memorization: "Memorise"
  };
  const modeLabels = {
    words: "Words",
    grammar: "Grammar",
    sentences: "Sentences",
    text: "Text"
  };
  const modeLabel = runtime.currentGame==="words" && recognitionActive() ? "Word Recognition" : modeLabels[runtime.currentGame] || "Words";
  const effectiveWordMode = adaptiveWordEngineActive() ? "progressive" : runtime.wordMode;
  const variant = runtime.currentGame === "words" ? variantLabels[effectiveWordMode] || effectiveWordMode : runtime.currentGame === "text" ? variantLabels[runtime.textGoal] || "Reading" : variantLabels[runtime.sentenceMode] || runtime.sentenceMode;
  const setText = runtime.currentSetName === "__all__" ? runtime.currentGame === "grammar" ? "All grammar decks" : runtime.currentGame === "sentences" ? "All sentence decks" : "All decks" : runtime.currentSetName;
  return {
    mode: runtime.currentGame,
    modeLabel,
    variant,
    deck: runtime.currentDeck,
    languageLabel: languageName(runtime.currentDeck),
    setName: setText,
    wordMode: runtime.wordMode,
    effectiveWordMode,
    sentenceMode: runtime.sentenceMode,
    recognitionDirection: runtime.recognitionDirection,
    columnOrder: runtime.columnOrder,
    order: runtime.newItemOrder,
    gateEnabled: runtime.gateEnabled,
    gateIndex: runtime.currentGateIndex,
    totalGates: runtime.totalGates,
    score: {
      ok: runtime.correctCount,
      ko: runtime.wrongCount
    },
    scoreOk: runtime.correctCount,
    scoreKo: runtime.wrongCount,
    progress: {
      ...runtime.lastPracticeProgress
    },
    pendingWrites: runtime.practicePendingWrites,
    writeErrors: runtime.practiceWriteErrors,
    recallCorrect:runtime.recallLog?.correct.size||0,
    recallPending:runtime.recallLog?.pending.size||0,
    recallMissed:runtime.recallLog?.missed.size||0,
    sessionUnique: runtime.sessionLoadedIds.size,
    mistakeReturns: mistakeReturnCount(),
    sessionNewAnswers: runtime.sessionNewAnswers,
    sessionReviewAnswers: runtime.sessionReviewAnswers,
    sessionArticleReturns: runtime.sessionArticleReturns,
    sessionProgressAdvances: runtime.sessionProgressAdvances,
    sessionReinforcements: runtime.sessionReinforcements,
    sessionMasteryGains: runtime.sessionMasteryGains,
    sessionStableGains: runtime.sessionStableGains,
    requestedNewRatio: runtime.newRatio,
    guided: !!runtime.guidedPractice,
    guidedLabel: runtime.guidedPractice?.label || "",
    guidedTarget: runtime.guidedPractice?.target || ""
  };
}
function renderSessionDirectionControl() {
  const group = $("sessionDirectionControl"),
    label = $("sessionDirectionLabel"),
    select = $("columnOrderSelect"),
    hint = $("sessionDirectionHint");
  const recognition = recognitionActive(),
    match = runtime.currentGame === "words" && runtime.wordMode === "match";
  group.classList.toggle("hidden", !recognition && !match);
  select.disabled = !recognition && !match;
  $("sessionControlsSummary").classList.toggle("hidden", recognition);
  $("sessionPaceControl").classList.toggle("hidden", recognition);
  $("sessionIntakeControl").classList.toggle("hidden", recognition);
  $("sessionPairsControl").classList.toggle("hidden", !match);
  if (!recognition && !match) return;
  const target = languageName(),
    type = recognition ? "translation" : "columns";
  label.textContent = recognition ? "Translation direction" : "Column order";
  const options = recognition ? [["target_first", `${target} → English`], ["english_first", `English → ${target}`]] : [["english_first", "English on the left"], ["target_first", `${target} on the left`]];
  const signature = type + ":" + runtime.currentDeck;
  if (select.dataset.directionType !== signature) {
    select.replaceChildren();
    for (const [value, text] of options) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = text;
      select.appendChild(option);
    }
    select.dataset.directionType = signature;
  }
  select.value = recognition ? runtime.recognitionDirection === "english_to_target" ? "english_first" : "target_first" : runtime.columnOrder;
  hint.textContent = recognition ? "Choose which language is shown and which language you answer in." + (runtime.currentGame==="words" ? " Tap the deck bar for details." : "") : "Choose the order of the two matching columns.";
}
function changeSessionDirection(value) {
  if (!["english_first", "target_first"].includes(value)) return;
  if (recognitionActive()) {
    const direction = value === "english_first" ? "english_to_target" : "target_to_english";
    if (runtime.recognitionDirection === direction) return;
    runtime.recognitionDirection = direction;
    const session = runtime.recognitionSession;
    if (session) {
      const entry = session.current?.entry,
        answered = session.locked;
      cancelRecognitionAdvance();
      session.advanceRemaining = null;
      session.reverse = direction === "english_to_target";
      session.queue=[];session.retries=[];session.batchSize=0;session.done=0;session.retry=false;
      refreshGateInfo();
      if (entry && !answered) renderRecognitionQuestion(session, ldRecognitionQuestion(entry, session.entries, session.reverse));else nextRecognitionQuestion(session);
    }
  } else if (runtime.currentGame === "words" && runtime.wordMode === "match") {
    runtime.columnOrder = value;
    applyColumnOrder();
  } else return;
  if (runtime.guidedPractice) {
    const saved = loadSettings() || {};
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      ...saved,
      recognitionDirection: runtime.recognitionDirection,
      columnOrder: runtime.columnOrder
    }));
  } else saveSettings();
  updateModeSummary();
  renderSessionDirectionControl();
}
function renderSessionControlsSummary() {
  $("appBuildLabel").textContent = `Build ${APP_BUILD}`;
  renderSessionDirectionControl();
  const actualEl = $("sessionActualNewRatio"),
    targetEl = $("sessionRequestedNewRatio"),
    intakeEl = $("sessionIntakeStatus");
  const scopeEl = $("sessionScopeStatus"),
    noteEl = $("sessionControlsExplanation");
  const nextBtn = $("sessionNextGateBtn"),
    wholeBtn = $("sessionWholeTableBtn");
  if (!actualEl || !targetEl || !intakeEl || !scopeEl || !noteEl) return;
  const answered = runtime.sessionNewAnswers + runtime.sessionReviewAnswers;
  const realised = answered ? Math.round(runtime.sessionNewAnswers / answered * 100) : null;
  const requested = Math.round(Math.max(0, Math.min(1, Number(runtime.newRatio) || 0)) * 100);
  actualEl.textContent = realised == null ? "—" : `${realised}%`;
  targetEl.textContent = `${requested}%`;
  const occupied = Number.isFinite(+runtime.lastPracticeProgress.intakeOccupied) ? +runtime.lastPracticeProgress.intakeOccupied : 0;
  const limit = Number.isFinite(+runtime.lastPracticeProgress.intakeLimit) ? +runtime.lastPracticeProgress.intakeLimit : 0;
  intakeEl.textContent = limit ? `${occupied}/${limit}` : "—";
  scopeEl.textContent = runtime.gateEnabled ? `${Math.min(runtime.currentGateIndex + 1, Math.max(1, runtime.totalGates))}/${Math.max(1, runtime.totalGates)} block` : "whole table";
  if (recognitionActive()) noteEl.textContent = "Four-choice recognition rotates the selected scope. New-item intake and Adaptive recall settings apply to recall exercises.";else if (runtime.guidedPractice) noteEl.textContent = "This guided lesson controls its own order and intake.";else if (runtime.currentGame !== "words") noteEl.textContent = "For sentence practice, the percentage shapes each fetched batch. Live answered-card pacing is measured in Words mode.";else if (runtime.gateEnabled && (runtime.lastPracticeProgress.new | 0) === 0) noteEl.textContent = `This block has no unseen items, so the ${requested}% target cannot add new words here. Open the next block or use the whole table.`;else if (limit && occupied >= limit) noteEl.textContent = `All ${limit} learning slots are occupied. New words pause until active words have been recalled correctly twice.`;else if (realised == null) noteEl.textContent = `The ${requested}% value is a target among answered word cards, not a fixed promise. The actual share appears after your first answer.`;else if (realised + 10 < requested) noteEl.textContent = `The current ${realised}% is below the ${requested}% target because due reviews, the current block, or available learning slots took priority.`;else noteEl.textContent = `The current session is tracking the ${requested}% target. Due reviews still keep priority when they need attention.`;
  if (nextBtn) {
    const canShow = !runtime.guidedPractice && runtime.gateEnabled && runtime.currentGateIndex < runtime.totalGates - 1;
    nextBtn.classList.toggle("hidden", !canShow);
    nextBtn.disabled = canShow && runtime.strictGate && !runtime.lastPracticeProgress.is_complete;
    nextBtn.textContent = nextBtn.disabled ? "Next block locked" : "Open next block";
  }
  if (wholeBtn) wholeBtn.classList.toggle("hidden", runtime.guidedPractice || !runtime.gateEnabled);
}
function dispatchPracticeState() {
  renderSessionControlsSummary();
  try {
    window.dispatchEvent(new CustomEvent("ld-practice-state", {
      detail: currentPracticeStateDetail()
    }));
  } catch (_) {}
}
function updateModeSummary() {
  const variantLabels = {
    match: "Match",
    typing: "Type",
    progressive: "Adaptive missing letters",
    recognition: recognitionVariantLabel("recognition"),
    "recognition-reverse": recognitionVariantLabel("recognition-reverse"),
    choice: "Word bank",
    order: "Reorder",
    comprehension: "Reading",
    active: "Deep",
    memorization: "Memorise"
  };
  const modeLabels = {
    words: "Words",
    grammar: "Grammar",
    sentences: "Sentences",
    text: "Text"
  };
  const modeLabel = runtime.currentGame==="words" && recognitionActive() ? "Word Recognition" : modeLabels[runtime.currentGame] || "Words";
  const effectiveWordMode = adaptiveWordEngineActive() ? "progressive" : runtime.wordMode;
  const variant = runtime.currentGame === "words" ? variantLabels[effectiveWordMode] || effectiveWordMode : runtime.currentGame === "text" ? variantLabels[runtime.textGoal] || "Reading" : variantLabels[runtime.sentenceMode] || runtime.sentenceMode;
  const setText = runtime.currentSetName === "__all__" ? runtime.currentGame === "grammar" ? "All grammar decks" : runtime.currentGame === "sentences" ? "All sentence decks" : "All decks" : runtime.currentSetName;
  const lang = deckCfg();
  const liChip = document.getElementById("liModeChip");
  if (liChip) liChip.innerHTML = `<strong>${escapeHtml(languageName())} · ${escapeHtml(modeLabel)}</strong><br>${escapeHtml(setText)}`;
  modeSummary.innerHTML = `
        <span class="chip-language-badge"><span>${escapeHtml(lang.flag || "🌐")}</span><span>${escapeHtml(lang.shortLabel || lang.targetName || runtime.currentDeck.toUpperCase())}</span></span>
        <span class="chip-main"><strong>${escapeHtml(modeLabel)} · ${escapeHtml(variant)}</strong><small>${escapeHtml(setText)}</small></span>
        <span class="chip-caret" aria-hidden="true">▾</span>
      `;
  if (importLanguageLabel) importLanguageLabel.textContent = `Current language: ${languageFullLabel()}. Built-in import shows compatible ${languageName()} decks.`;
  if (quickSheet && quickSheet.classList.contains("active")) renderQuickSheet();
  dispatchPracticeState();
}
function openStats() {
  statsModal.classList.add("active");
  refreshStats();
}
function closeStats() {
  statsModal.classList.remove("active");
}
function openGateDetail() {
  if (!runtime.gateEnabled) return;
  gateDetailModal.classList.add("active");
}
function closeGateDetail() {
  gateDetailModal.classList.remove("active");
}
function panel_openSettings() {
  renderSessionControlsSummary();
  settingsModal.classList.add("active");
}
function panel_closeSettings() {
  settingsModal.classList.remove("active");
  document.getElementById('legacyPracticeRoot')?.removeAttribute('data-utility-view');
  saveSettings();
  if (recognitionActive() && recognitionSurfaceAvailable()) $("recognitionPrompt").focus({
    preventScroll: true
  });
}
async function openIntegratedUtility(tool, language = runtime.currentDeck) {
  const root = document.getElementById('legacyPracticeRoot');
  if (root) root.dataset.utilityView = tool;
  if (tool !== 'session') {
    runtime.currentDeck = normalizeDeck(language);
    syncLanguageSelectOptions();
    applySettingsToUI();
    await refreshSetOptions();
    setSelect.value = runtime.currentSetName;
    applyDeckUI();
    updateGameUI();
    await refreshStats();
    await refreshGateInfo();
    await loadCurrentGame(true);
  } else renderSessionControlsSummary();
  [settingsModal, builtinModal, manageDecksModal].forEach(modal => modal?.classList.remove('active'));
  if (tool === 'manage') {
    manageDecksModal.classList.add('active');
    await renderManageDecks();
    return;
  }
  const wanted = tool === 'import' ? new Set(['import']) : new Set(['practice', 'gates']);
  settingsModal.querySelectorAll('[data-utility-section]').forEach(section => section.open = wanted.has(section.dataset.utilitySection));
  const title = settingsModal.querySelector('.modal-title');
  if (title) title.textContent = tool === 'import' ? 'Import to My library' : 'Session controls';
  settingsModal.classList.add('active');
  settingsModal.scrollTop = 0;
  settingsModal.querySelector('.modal-card')?.scrollTo({
    top: 0
  });
}
function setSelectAndFire(selectEl, value) {
  if (!selectEl || selectEl.value === value) return;
  selectEl.value = value;
  selectEl.dispatchEvent(new Event("change"));
}
function buildSeg(container, options, currentValue, onPick) {
  container.innerHTML = "";
  for (const opt of options) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = opt.label;
    if (opt.value === currentValue) btn.classList.add("on");
    btn.addEventListener("click", async () => {
      await onPick(opt.value);
    });
    container.appendChild(btn);
  }
}
function renderQuickSheet() {
  qsPrimaryPage.classList.toggle("hidden", runtime.quickSheetStep !== 1);
  qsSecondaryPage.classList.toggle("hidden", runtime.quickSheetStep !== 2);
  qsBackBtn.classList.toggle("hidden", runtime.quickSheetStep !== 2);
  qsTitle.textContent = runtime.quickSheetStep === 1 ? "Study" : `${languageName()} · ${{
    words: "Words",
    grammar: "Grammar",
    sentences: "Sentences",
    text: "Text"
  }[runtime.currentGame] || "Study"}`;
  qsLang.innerHTML = "";
  languageEntries().forEach(({
    code,
    cfg
  }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    if (code === runtime.currentDeck) btn.classList.add("on");
    btn.innerHTML = `<span class="qs-lang-flag">${escapeHtml(cfg.flag || "🌐")}</span><span class="qs-lang-copy"><strong>${escapeHtml(cfg.shortLabel || cfg.targetName || code.toUpperCase())}</strong><small>${escapeHtml(cfg.label || code)}</small></span>`;
    btn.addEventListener("click", () => {
      setSelectAndFire(deckSelect, code);
      renderQuickSheet();
    });
    qsLang.appendChild(btn);
  });
  if (qsLangNote) qsLangNote.textContent = `Choose a language, then choose the kind of knowledge you want to practise.`;
  buildSeg(qsModeSeg, [{
    value: "words",
    label: "Words"
  }, {
    value: "sentences",
    label: "Sentences"
  }], runtime.currentGame, async v => {
    setSelectAndFire(gameSelect, v);
    runtime.quickSheetStep = 2;
    renderQuickSheet();
  });
  if (runtime.currentGame === "words") {
    buildSeg(qsVariantSeg, [{
      value: "match",
      label: "Match"
    }, {
      value: "typing",
      label: "Type"
    }, {
      value: "progressive",
      label: "Adaptive"
    }, {
      value: "recognition",
      label: "Word Recognition"
    }], runtime.wordMode, async v => {
      setSelectAndFire(modeSelect, v);
      renderQuickSheet();
    });
  } else {
    buildSeg(qsVariantSeg, [...(runtime.currentGame === "sentences" ? [{
      value: "recognition",
      label: "4 choices"
    }] : []), {
      value: "choice",
      label: "Word bank"
    }, {
      value: "order",
      label: "Reorder"
    }, {
      value: "typing",
      label: "Type"
    }, {
      value: "progressive",
      label: "Adaptive"
    }], runtime.sentenceMode, async v => {
      setSelectAndFire(sentenceModeSelect, v);
      renderQuickSheet();
    });
  }
  qsDeckList.innerHTML = "";
  const opts = Array.from(setSelect.options);
  if (!opts.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.style.padding = "10px";
    empty.textContent = `No compatible ${languageName()} deck is available.`;
    qsDeckList.appendChild(empty);
  }
  opts.forEach(opt => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "qs-deck" + (opt.value === runtime.currentSetName ? " on" : "");
    row.innerHTML = `<span>${escapeHtml(opt.textContent)}</span><span class="qs-check">✓</span>`;
    row.addEventListener("click", () => {
      setSelectAndFire(setSelect, opt.value);
      renderQuickSheet();
    });
    qsDeckList.appendChild(row);
  });
}
function openQuickSheet() {
  runtime.quickSheetStep = 1;
  renderQuickSheet();
  quickSheet.classList.add("active");
}
function closeQuickSheet() {
  quickSheet.classList.remove("active");
  saveSettings();
}
async function refreshSetOptions() {
  setSelect.innerHTML = "";
  const table = runtime.currentGame === "words" ? "word_pairs" : "sentence_pairs";
  let sets = await DB.getSets(table, runtime.currentDeck);
  sets = sets.filter(s => !/^(?:Course ·|Grammar Core ·|Grammar Lab ·|Grammar 4 ·|Internal ·)/.test(String(s.set_name || "")) || runtime.guidedPractice && s.set_name === runtime.guidedPractice.setName);
  if (runtime.currentGame === "grammar" || runtime.currentGame === "sentences") sets = sets.filter(s => setSupportsStudyMode(s.set_name, runtime.currentGame, runtime.currentDeck));
  const allOpt = document.createElement("option");
  allOpt.value = "__all__";
  allOpt.textContent = runtime.currentGame === "grammar" ? "All grammar decks" : runtime.currentGame === "sentences" ? "All sentence decks" : "All decks";
  setSelect.appendChild(allOpt);
  for (const row of sets) {
    const o = document.createElement("option");
    o.value = row.set_name;
    o.textContent = `${row.set_name} (${row.item_count})`;
    setSelect.appendChild(o);
  }
  const exists = [...setSelect.options].some(opt => opt.value === runtime.currentSetName);
  if (!exists) runtime.currentSetName = sets[0] ? sets[0].set_name : "__all__";
  setSelect.value = runtime.currentSetName;
  updateModeSummary();
}
function displayTargetWithoutDuplicateArticle(pair) {
  const target = String(pair.target || "").trim();
  const article = articleOf(pair);
  const leading = leadingConfiguredArticle(target, runtime.currentDeck);
  if (article && leading && leading.article === article && shouldPromptArticle(pair)) {
    return leading.rest;
  }
  return target;
}
function targetDisplay(pair) {
  const article = String(pair.article || "").trim();
  const target = displayTargetWithoutDuplicateArticle(pair);
  if (deckCfg().useArticles && article && shouldPromptArticle(pair)) return `${article} ${target}`;
  return target;
}
function targetWordOnly(pair) {
  return displayTargetWithoutDuplicateArticle(pair);
}
function articleOf(pair) {
  return String(pair.article || "").trim().toLowerCase();
}
function hasArticle(pair) {
  return shouldPromptArticle(pair);
}
function applyDeckUI() {
  if (leftColumnTitle) leftColumnTitle.textContent = deckCfg().leftTitle;
  if (rightColumnTitle) rightColumnTitle.textContent = deckCfg().rightTitle;
  typingHelp.textContent = deckCfg().typingHelp;
  typingInput.placeholder = deckCfg().typingPlaceholder;
  if (!deckCfg().useArticles) hideArticleModal();
  updateModeSummary();
}
function updateGameUI() {
  if (runtime.currentGame === "grammar" && ldRecognitionMode(runtime.sentenceMode)) {
    runtime.sentenceMode = "choice";
    sentenceModeSelect.value = runtime.sentenceMode;
  }
  const isWords = runtime.currentGame === "words";
  const isRecognition = recognitionActive();
  document.documentElement.classList.toggle("recognition-practice-active", isRecognition);
  $("recognitionContainer").classList.toggle("hidden", !isRecognition);
  const isText = runtime.currentGame === "text";
  const isSentenceGame = runtime.currentGame === "sentences" || runtime.currentGame === "grammar";
  const isWordMatch = isWords && runtime.wordMode === "match";
  const isWordTyping = isWords && (runtime.wordMode === "typing" || runtime.wordMode === "progressive");
  wordMatchContainer.classList.toggle("hidden", !isWordMatch);
  wordTypingContainer.classList.toggle("hidden", !isWordTyping);
  sentenceContainer.classList.toggle("hidden", !isSentenceGame || isRecognition);
  document.documentElement.classList.toggle("text-practice-active", isText);
  document.documentElement.classList.toggle("order-practice-active", isSentenceGame && runtime.sentenceMode === "order");
  // Every touch typing surface uses the same docked in-app keyboard. Do
  // not collapse it back into the exercise card merely because the mode
  // is regular Type rather than Adaptive/Progressive. The active input
  // renderer owns activation; this branch only clears the dock when the
  // selected mode cannot use it at all.
  const dockedKeypadMode = keyboardConfig().mode === "inline" && isTouchPrimaryDevice() && (isWords && (runtime.wordMode === "typing" || runtime.wordMode === "progressive") || isSentenceGame && (runtime.sentenceMode === "typing" || runtime.sentenceMode === "progressive"));
  if (!dockedKeypadMode) document.documentElement.classList.remove("keypad-active");
  visibleCountSelect.disabled = !isWordMatch;
  sentenceModeSelect.disabled = !isSentenceGame;
  modeSelect.disabled = !isWords;
  restartBtn.textContent = isText ? "Restart Text unit" : "Restart session";
  clearBtn.textContent = isText ? "Reset Text route" : "Clear deck";
  updateGateUI();
  updateModeSummary();
}
function updateGateUI() {
  gatePanel.classList.toggle("gate-disabled", !runtime.gateEnabled || runtime.currentGame === "text");
  gatePanel.style.display = "";
  updateModeSummary();
}
function renderLearningDoctor(rows, scopeLabel = "current scope") {
  if (!learningDoctorGrid || !learningDoctorNote) return;
  const now = nowIso();
  const total = rows.length;
  const fresh = rows.filter(r => r.next_due == null).length;
  const learning = rows.filter(r => !isMastered(r) && r.next_due != null).length;
  const learningDue = rows.filter(r => !isMastered(r) && r.next_due != null && r.next_due <= now).length;
  const mastered = rows.filter(r => isMastered(r)).length;
  const masteredDue = rows.filter(r => isMastered(r) && r.next_due != null && r.next_due <= now).length;
  const masteredResting = rows.filter(r => isMastered(r) && r.next_due != null && r.next_due > now).length;
  const quota = masteredDailyQuota(mastered);
  const used = currentMasteredReviewCount();
  const remaining = masteredReviewsRemainingToday(mastered);
  const cells = [[fresh, "New"], [`${learningDue}/${learning}`, "Learning due"], [mastered, "Mastered pool"], [masteredResting, "Mastered resting"], [masteredDue, "Mastered due"], [`${used}/${quota}`, "Review quota used"]];
  learningDoctorGrid.innerHTML = cells.map(([value, label]) => `
        <div class="doctor-cell"><span class="value">${escapeHtml(value)}</span><span class="label">${escapeHtml(label)}</span></div>
      `).join("");
  learningDoctorNote.textContent = total ? `${scopeLabel}: ${total} items. Mastered reviews remaining today: ${remaining}. Current session queue has seen ${runtime.sessionLoadedIds.size} unique item ids.` : `${scopeLabel}: no items loaded.`;
}
async function refreshStats() {
  let all = [];
  const table = runtime.currentGame === "words" ? "word_pairs" : "sentence_pairs";
  all = await DB.getAll(table, runtime.currentDeck, runtime.currentSetName);
  if (runtime.currentGame === "words") all = all.filter(r => ldQuizSafeEnglish(r.english, false));
  if (runtime.currentSetName === "__all__" && (runtime.currentGame === "grammar" || runtime.currentGame === "sentences")) all = all.filter(r => setSupportsStudyMode(r.set_name, runtime.currentGame, runtime.currentDeck));
  const now = nowIso();
  const total = all.length,
    newCount = all.filter(r => r.next_due == null).length;
  const due = all.filter(r => r.next_due != null && r.next_due <= now).length;
  const stable = all.filter(r => (r.streak | 0) >= 3).length;
  renderLearningDoctor(all, "current deck");
  statTotal.textContent = total;
  statNew.textContent = newCount;
  statDue.textContent = due;
  statStable.textContent = stable;
  const pressureOf = row => Math.max(row.learning_pressure | 0, row.article_pressure | 0);
  const hardest = all.filter(r => pressureOf(r) > 0).sort((a, b) => pressureOf(b) - pressureOf(a) || (b.diagnostic_total_wrong ?? b.times_wrong ?? 0) - (a.diagnostic_total_wrong ?? a.times_wrong ?? 0) || a.id - b.id).slice(0, 5);
  hardestTitle.textContent = runtime.currentGame === "words" ? "Most-missed words" : runtime.currentGame === "grammar" ? "Most-missed grammar sentences" : "Most-missed sentences";
  if (!hardest.length) {
    hardestList.textContent = "No data yet.";
    return;
  }
  if (runtime.currentGame === "words") hardestList.innerHTML = hardest.map(item => `<div class="hardest-item"><strong>${escapeHtml(item.english)}</strong> — ${escapeHtml(targetDisplay(item))}<div class="meta">deck: ${escapeHtml(item.set_name || "default")} · active pressure: ${pressureOf(item)}/4 · right: ${item.times_correct} · streak: ${item.streak}</div></div>`).join("");else hardestList.innerHTML = hardest.map(item => `<div class="hardest-item"><div><strong>EN:</strong> ${escapeHtml(item.english)}</div><div><strong>${escapeHtml(deckCfg().targetName)}:</strong> ${escapeHtml(item.target)}</div><div class="meta">deck: ${escapeHtml(item.set_name || "default")} · active pressure: ${pressureOf(item)}/4 · right: ${item.times_correct || 0} · streak: ${item.streak || 0}</div></div>`).join("");
}
function rebuildGateSelect() {
  gateSelect.innerHTML = "";
  if (!runtime.gateEnabled) {
    const o = document.createElement("option");
    o.value = "0";
    o.textContent = "All items";
    gateSelect.appendChild(o);
    gateSelect.disabled = true;
    return;
  }
  if (runtime.totalGates === 0) {
    const o = document.createElement("option");
    o.value = "0";
    o.textContent = "No gate";
    gateSelect.appendChild(o);
    gateSelect.disabled = true;
    return;
  }
  gateSelect.disabled = false;
  for (let i = 0; i < runtime.totalGates; i++) {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = `Gate ${i + 1}`;
    if (i === runtime.currentGateIndex) o.selected = true;
    gateSelect.appendChild(o);
  }
}
import {deckOverview} from './progress.js';
import {choiceProgress} from '../engine/learning.js';
async function refreshGateInfo() {
  if (runtime.currentGame === "text") {
    runtime.totalGates = 0;
    gatePanel.classList.add("gate-disabled");
    gateLabel.textContent = "Text";
    gateProgressText.textContent = "—";
    gateProgressFill.style.width = "0%";
    runtime.lastPracticeProgress = {
      total: 0,
      mastered: 0,
      stable: 0,
      new: 0,
      due: 0,
      percent: 0,
      is_complete: true,
      totalGates: 0,
      gateIndex: 0,
      intakeOccupied: 0,
      intakeLimit: 0
    };
    dispatchPracticeState();
    return {
      progress: {
        total: 0,
        mastered: 0,
        stable: 0,
        new: 0,
        due: 0,
        percent: 0,
        is_complete: true
      },
      total_gates: 0,
      gate_index: 0
    };
  }
  const table = runtime.currentGame === "words" ? "word_pairs" : "sentence_pairs";
  let all = await DB.getAll(table, runtime.currentDeck, runtime.currentSetName);
  if (runtime.currentGame === "words") all = all.filter(r => ldQuizSafeEnglish(r.english, false));
  if (runtime.currentSetName === "__all__" && (runtime.currentGame === "grammar" || runtime.currentGame === "sentences")) all = all.filter(r => setSupportsStudyMode(r.set_name, runtime.currentGame, runtime.currentDeck));
  const useGateSize = runtime.currentGame === "words" ? runtime.gateSize : Math.min(runtime.gateSize, 50);
  let total_gates = 0;
  if (runtime.gateEnabled && all.length > 0) total_gates = Math.ceil(all.length / useGateSize);else if (!runtime.gateEnabled && all.length > 0) total_gates = 1;
  runtime.totalGates = total_gates;
  runtime.currentGateIndex = runtime.totalGates > 0 ? Math.min(runtime.currentGateIndex, runtime.totalGates - 1) : 0;
  const rowsForProgress = runtime.gateEnabled ? fetchGateRows(all, runtime.currentGateIndex, useGateSize) : all;
  const choices=recognitionActive();
  const progress = choices?choiceProgress(rowsForProgress,runtime.recognitionDirection==='english_to_target'):runtime.guidedPractice && runtime.currentSetName === runtime.guidedPractice.setName ? guidedProgressForRows(rowsForProgress, runtime.guidedPractice) : computeProgress(rowsForProgress);
  const intakeOccupied = runtime.currentGame === "words" ? countLearning(rowsForProgress) : 0;
  const intakeLimit = runtime.currentGame === "words" ? activeLearningPoolLimit(rowsForProgress) : 0;
  const nextGateReady = !runtime.guidedPractice && runtime.gateEnabled && progress.is_complete && runtime.currentGateIndex < runtime.totalGates - 1;
  const remaining = Math.max(0, progress.total - progress.mastered);
  gateLabel.textContent = runtime.guidedPractice ? "Chapter Study" : runtime.gateEnabled ? `Gate ${runtime.totalGates === 0 ? 0 : runtime.currentGateIndex + 1} / ${runtime.totalGates}${runtime.gateContinuationMode ? " · Review" : nextGateReady ? " · Ready" : ""}` : "All items";
  gateProgressText.textContent = choices ? `${progress.stable}/${progress.total} stable` : `${progress.mastered}/${progress.total} passed`;
  $("gdMasteredLabel").textContent=choices?"Stable":"Mastered";
  $("gdRecognitionNote").hidden=!choices;
  gateStatsText.textContent = choices ? "Stable recognition: "+progress.stable+" / "+progress.total : `Mastered: ${progress.mastered} / ${progress.total}`;
  gateMetaText.textContent = choices?"Two correct answers at least 24 h apart · "+progress.due+" due": runtime.guidedPractice ? `Guided target: ${runtime.guidedPractice.target} · the phase ends at 100%` : `New: ${progress.new} · Due: ${progress.due} · Unlock at 85% · Streak threshold: 2`;
  gateProgressFill.style.width = (progress.total?100*progress.mastered/progress.total:0)+"%";
  $("gateGoal").textContent=!progress.total?"":progress.is_complete?"85% target reached":(Math.ceil(progress.total*.85)-progress.mastered)+" more to reach 85%";
  gateExpandBtn.title = choices ? `${progress.stable} of ${progress.total} stable in this direction. Show gate details.` : nextGateReady ? `Next gate is open. ${progress.mastered} of ${progress.total} learned.` : `${progress.mastered} of ${progress.total} learned; ${remaining} remaining.`;
  gateExpandBtn.setAttribute("aria-label", gateExpandBtn.title);
  gateDetailTitle.textContent = runtime.gateEnabled ? `Gate ${runtime.totalGates === 0 ? 0 : runtime.currentGateIndex + 1} of ${runtime.totalGates}` : "All items";
  gdProgress.textContent = `${progress.percent}%`;
  gdMastered.textContent = `${progress.mastered} / ${progress.total}`;
  gdNew.textContent = `${progress.new}`;
  gdDue.textContent = `${progress.due}`;
  prevGateBtn.disabled = !runtime.gateEnabled || runtime.currentGateIndex <= 0;
  nextGateBtn.disabled = !runtime.gateEnabled || runtime.totalGates === 0 || runtime.currentGateIndex >= runtime.totalGates - 1;
  rebuildGateSelect();
  const liPct = $("liGatePct"),
    liLbl = $("liGateLabel"),
    liFill = $("liProgressFill"),
    liPrev = $("liPrevGateBtn"),
    liNext = $("liNextGateBtn"),
    liArrows = $("liGateArrows");
  if (liPct) liPct.textContent = `${progress.percent}%`;
  if (liLbl) liLbl.textContent = runtime.gateEnabled ? nextGateReady ? "Next gate ready" : `${remaining} remaining` : "All items";
  if (liFill) liFill.style.width = `${progress.percent}%`;
  if (liPrev) liPrev.disabled = prevGateBtn.disabled;
  if (liNext) liNext.disabled = nextGateBtn.disabled;
  if (liArrows) liArrows.classList.toggle("hidden", !runtime.gateEnabled);
  runtime.lastPracticeProgress = {
    ...progress,
    gateRecognition:choices,
    overall:deckOverview(all,recognitionActive(),runtime.recognitionDirection==='english_to_target'),
    totalGates: total_gates,
    gateIndex: runtime.currentGateIndex,
    intakeOccupied,
    intakeLimit
  };
  dispatchPracticeState();
  return {
    progress,
    total_gates,
    gate_index: runtime.currentGateIndex
  };
}
function canMoveToNextGate(gateInfo) {
  if (!runtime.strictGate) return true;
  return Boolean(gateInfo?.progress?.is_complete);
}
async function tryMoveGate(delta) {
  if (!runtime.gateEnabled) return;
  const info = await refreshGateInfo();
  if (runtime.totalGates === 0) return;
  const target = runtime.currentGateIndex + delta;
  if (target < 0 || target >= runtime.totalGates) return;
  if (delta > 0 && !canMoveToNextGate(info)) {
    showToast("Next gate is locked. Practice the current gate more first.");
    return;
  }
  runtime.currentGateIndex = target;
  saveSettings();
  await loadCurrentGame(true);
}
async function tryJumpToGate(target) {
  if (!runtime.gateEnabled) return;
  const info = await refreshGateInfo();
  if (runtime.totalGates === 0) return;
  target = Math.max(0, Math.min(target, runtime.totalGates - 1));
  if (target === runtime.currentGateIndex) return;
  if (target > runtime.currentGateIndex && !canMoveToNextGate(info)) {
    showToast("Next gate is locked.");
    rebuildGateSelect();
    return;
  }
  runtime.currentGateIndex = target;
  saveSettings();
  await loadCurrentGame(true);
}
