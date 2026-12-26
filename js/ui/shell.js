import { APP_BUILD, LANG } from "../config.js";
import { runtime } from "../core/state.js";
import { SHARED_SETTINGS_KEY, dbAll } from "../core/constants.js";
import { $ } from "./elements.js";
import { ldRecognitionMode } from "../engine/recognition.js";
export { startCatalogIntegrated, applyCourseTheme, boot, clearAppCache, closeSettings, copyPracticeDiagnostics, ensureLiveSyncPortalMounted, exitIntegratedPractice, installArchitectureShells, openLiveSyncModalGlobal, openSettings, readSharedSettings, refreshDataCheck, refreshPracticeDiagnostics, saveCourseTheme, showSettingsView, syncPracticeDock, updateNetworkState, updatePracticeShell };

function languageLocaleFor(code = LANG) {
  return runtime.LANGUAGE_CATALOG.find(x => x.code === code)?.comparison?.locale || undefined;
}
function languageLower(value, code = LANG) {
  return String(value || "").toLocaleLowerCase(languageLocaleFor(code));
}
function parseShellCSV(text) {
  const rows = [];
  let row = [],
    cell = "",
    q = false,
    s = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;else cell += c;
    } else if (c === '"') q = true;else if (c === ',') {
      row.push(cell);
      cell = "";
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
function objects(text) {
  const r = parseShellCSV(text);
  if (!r.length) return [];
  const h = r[0].map(x => x.trim());
  return r.slice(1).filter(x => x.some(v => String(v).trim())).map(x => Object.fromEntries(h.map((k, i) => [k, x[i] || ""])));
}
async function fetchText(url, required = true) {
  try {
    const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'v=' + APP_BUILD, {
      cache: 'no-cache'
    });
    if (!r.ok) throw Error(`HTTP ${r.status}: ${url}`);
    return await r.text();
  } catch (e) {
    if (required) throw e;
    return "";
  }
}
async function fetchJSON(url) {
  return JSON.parse(await fetchText(url));
}
function esc(s) {
  return String(s || "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}
function readSharedSettings() {
  try {
    return JSON.parse(localStorage.getItem(SHARED_SETTINGS_KEY) || "{}");
  } catch (_) {
    return {};
  }
}
function saveCourseTheme(value) {
  const x = readSharedSettings();
  x.theme = value;
  try {
    localStorage.setItem(SHARED_SETTINGS_KEY, JSON.stringify(x));
  } catch (_) {}
  runtime.COURSE_THEME = value;
  runtime.theme = value;
  applyCourseTheme();
}
function applyCourseTheme() {
  const html = document.documentElement;
  if (runtime.COURSE_THEME === "light" || runtime.COURSE_THEME === "dark") html.dataset.theme = runtime.COURSE_THEME;else delete html.dataset.theme;
  const dark = runtime.COURSE_THEME === "dark" || runtime.COURSE_THEME === "system" && matchMedia("(prefers-color-scheme: dark)").matches;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#101318" : "#f4f5f7");
  document.querySelectorAll('[data-theme-choice]').forEach(b => b.classList.toggle('on', b.dataset.themeChoice === runtime.COURSE_THEME));
}
function showSettingsView(which) {
  $('settingsMainView').classList.toggle('hidden', which !== 'main');
  $('dataCheckView').classList.toggle('hidden', which !== 'data');
  $('diagnosticsView')?.classList.toggle('hidden', which !== 'diagnostics');
  if (which === 'data') refreshDataCheck();
  if (which === 'diagnostics') refreshPracticeDiagnostics();
}
function openSettings(which = 'main') {
  applyCourseTheme();
  $('courseBuildLabel').textContent = `${APP_BUILD}`;
  $('settingsBackdrop').classList.remove('hidden');
  renderCurrentPracticeSettings();
  showSettingsView(which);
}
function closeSettings() {
  $('settingsBackdrop').classList.add('hidden');
  showSettingsView('main');
}
async function refreshDataCheck() {
  const box = $("dataCheckBody");
  try {
    const rows = await dbAll("reading_items");
    const p = await window.LanguageDeckPractice.dataCheck();
    box.textContent = LANG.toUpperCase() + " · " + rows.filter(r => r.language === LANG).length + " vocabulary records. " + (runtime.ACTIVE_PRACTICE_MODE ? p.deckTotal + " cards in current deck." : "Open a practice deck to inspect it.");
  } catch (e) {
    box.textContent = e.message;
  }
}
async function refreshPracticeDiagnostics() {
  const out = $('diagnosticsOutput'),
    state = $('diagnosticsCopyState');
  if (!out) return;
  out.value = 'Reading practice history…';
  if (state) state.textContent = '';
  try {
    out.value = (await window.LanguageDeckPractice?.diagnostics?.()) || 'The practice engine is not available.';
  } catch (e) {
    out.value = `Diagnostics failed: ${e.message || e}`;
  }
}
async function copyPracticeDiagnostics() {
  const out = $('diagnosticsOutput'),
    state = $('diagnosticsCopyState');
  if (!out) return;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(out.value);else {
      out.focus();
      out.select();
      document.execCommand('copy');
    }
    if (state) state.textContent = 'Copied. Paste this text into the conversation.';
  } catch (e) {
    if (state) state.textContent = 'Copy failed. Select the text and copy it manually.';
  }
}
function updateNetworkState() {
  const off = !navigator.onLine;
  $('networkPill').classList.toggle('hidden', !off);
}
async function clearAppCache() {
  if (!('caches' in window)) return;
  if (!navigator.onLine) return alert("Connect before clearing cache.");
  for (const k of await caches.keys()) if (k.startsWith("languagedeck-")) await caches.delete(k);
  if (navigator.serviceWorker?.controller) navigator.serviceWorker.controller.postMessage({
    type: 'SKIP_WAITING'
  });
  alert('App cache cleared. Learning data was not changed. Reloading now.');
  location.reload();
}
function installDiagnosticsShell() {
  const main = $('settingsMainView')?.querySelector('.settings-list'),
    dataRow = $('openDataCheckBtn')?.closest('.settings-row'),
    sheet = $('settingsBackdrop')?.querySelector('.settings-sheet');
  if (main && dataRow && !$('openDiagnosticsBtn')) {
    const row = document.createElement('div');
    row.className = 'settings-row';
    row.innerHTML = '<button class="settings-row-button" id="openDiagnosticsBtn"><div><h3>Learning diagnostics</h3><p>Copy factual repetition, error-type and scheduling data.</p></div><span>›</span></button>';
    main.insertBefore(row, dataRow);
  }
  if (sheet && !$('diagnosticsView')) {
    const view = document.createElement('div');
    view.className = 'settings-view hidden';
    view.id = 'diagnosticsView';
    view.innerHTML = '<div class="sheet-head"><button class="settings-back" id="diagnosticsBack">←</button><div><h2>Learning diagnostics</h2><p>Read-only report. No learning data is changed.</p></div><button aria-label="Close settings" class="close" id="diagnosticsClose">×</button></div><p class="diagnostics-note">The report contains deck words and answer statistics, but no account or device identifier. Error types are separated from build 4.3.2 onward.</p><textarea class="diagnostics-output" id="diagnosticsOutput" readonly spellcheck="false"></textarea><div class="diagnostics-actions"><button class="secondary" id="refreshDiagnosticsBtn">Refresh</button><button class="primary" id="copyDiagnosticsBtn">Copy report</button></div><p class="diagnostics-copy-state" id="diagnosticsCopyState"></p>';
    sheet.appendChild(view);
  }
}
function installArchitectureShells() {
  installDiagnosticsShell();
  const top = document.querySelector('#browseShell > .appbar .top-actions');
  if (top && !$('languageBtn')) {
    const b = document.createElement('button');
    b.className = 'language-chip';
    b.id = 'languageBtn';
    b.type = 'button';
    b.setAttribute('aria-label', 'Choose learning language');
    b.innerHTML = '<span id="languageFlag">🇩🇪</span><span><b id="languageLabel">German</b><small>Learning language</small></span><span aria-hidden="true">⌄</span>';
    top.insertBefore(b, $('settingsBtn'));
  }
  if (!$('languageBackdrop')) {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-backdrop hidden';
    wrap.id = 'languageBackdrop';
    wrap.innerHTML = '<section class="sheet"><div class="sheet-head"><div><h2>Learning language</h2><p>Choose your practice language.</p></div><button class="close" id="languageClose" aria-label="Close language selector">×</button></div><div class="language-list" id="languageList"></div></section>';
    document.body.appendChild(wrap);
  }
}
async function loadGlobalLanguageCatalog() {
  const data = await fetchJSON('decks/languages.json'),
    entries = Array.isArray(data.languages) ? data.languages : [];
  runtime.LANGUAGE_CATALOG = await Promise.all(entries.filter(x => x?.code).map(async entry => {
    if (!entry.config) return entry;
    try {
      return {
        ...entry,
        ...(await fetchJSON(`decks/${entry.config}`)),
        code: entry.code,
        config: entry.config,
        manifest: entry.manifest || `${entry.code}/manifest.json`
      };
    } catch (e) {
      console.warn(`Language configuration unavailable for ${entry.code}`, e);
      return entry;
    }
  }));
  const active = runtime.LANGUAGE_CATALOG.find(x => x.code === LANG);
  if (!active && runtime.LANGUAGE_CATALOG[0]) {
    localStorage.setItem('ld-active-language', runtime.LANGUAGE_CATALOG[0].code);
    const u = new URL(location.href);
    u.searchParams.set('lang', runtime.LANGUAGE_CATALOG[0].code);
    location.replace(u);
    return false;
  }
  if (active) {
    $('languageFlag').textContent = active.flag || '🌐';
    $('languageLabel').textContent = active.name || active.nativeName || active.code.toUpperCase();
  }
  $('languageList').innerHTML = runtime.LANGUAGE_CATALOG.map(x => `<button class="language-choice ${x.code === LANG ? 'on' : ''}" data-language="${esc(x.code)}"><span class="flag">${esc(x.flag || '🌐')}</span><span><b>${esc(x.name || x.nativeName || x.code.toUpperCase())}</b><small>${esc(x.label || x.nativeName || x.code.toUpperCase())}</small></span></button>`).join('');
  document.querySelectorAll('[data-language]').forEach(b => b.onclick = () => {
    const code = b.dataset.language;
    if (code === LANG) {
      $('languageBackdrop').classList.add('hidden');
      return;
    }
    localStorage.setItem('ld-active-language', code);
    const u = new URL(location.href);
    u.searchParams.set('lang', code);
    location.assign(u);
  });
  return true;
}
async function loadPackageManifest() {
  if (!runtime.PACKAGE_MANIFEST) {
    const cfg = runtime.LANGUAGE_CATALOG.find(x => x.code === LANG) || {},
      path = cfg.manifest || `${LANG}/manifest.json`;
    runtime.PACKAGE_MANIFEST = await fetchJSON(`decks/${path}`);
  }
  return runtime.PACKAGE_MANIFEST;
}
function catalogVariant(action = {}) {
  const mode = ["words", "sentences"].includes(action.mode) ? action.mode : "words";
  return ldRecognitionMode(action.variant) ? "recognition" : action.variant || (mode === "words" ? "progressive" : "order");
}
function catalogLaunchMatches(snapshot, action, language) {
  const mode = ["words", "sentences"].includes(action.mode) ? action.mode : "words",
    variant = catalogVariant(action),
    activeVariant = mode === "words" ? snapshot.wordMode : snapshot.sentenceMode;
  return snapshot.deck === language && snapshot.mode === mode && activeVariant === variant;
}
async function startCatalogIntegrated(action) {
  if (!window.LanguageDeckPractice?.startCatalog) throw Error('The standalone deck engine did not initialise.');
  const launch = ++runtime.CATALOG_LAUNCH_SERIAL,
    language = String(action.language || LANG).toLowerCase(),
    request = {
      ...action,
      language
    };
  runtime.PRACTICE_RETURN_VIEW = 'practice';
  runtime.ACTIVE_PRACTICE_MODE = request.mode;
  runtime.PRACTICE_PENDING_OPTIONS = null;
  $('browseShell').classList.add('hidden');
  $('practiceStudyHost').classList.remove('hidden');
  document.documentElement.classList.add('integrated-practice-active');
  const snapshot = await window.LanguageDeckPractice.startCatalog(request);
  if (launch !== runtime.CATALOG_LAUNCH_SERIAL) return;
  if (!catalogLaunchMatches(snapshot, request, language)) {
    await exitIntegratedPractice('practice');
    throw Error('The selected language, deck and exercise mode did not start together. Please try again.');
  }
  updatePracticeShell(snapshot);
  runtime.PRACTICE_DOCK_OBSERVER?.disconnect();
  runtime.PRACTICE_DOCK_OBSERVER = new MutationObserver(() => requestAnimationFrame(syncPracticeDock));
  runtime.PRACTICE_DOCK_OBSERVER.observe($('legacyPracticeRoot'), {
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
    childList: true
  });
  syncPracticeDock();
}
function ensureLiveSyncPortalMounted() {
  for (const id of ['liveSyncModal', 'qrTransferModal']) {
    const modal = document.getElementById(id);
    if (!modal) continue;
    modal.classList.add('live-sync-global-modal');
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
  }
}
function openLiveSyncModalGlobal() {
  ensureLiveSyncPortalMounted();
  const modal = document.getElementById('liveSyncModal');
  if (!modal) return;
  modal.classList.add('active');
  requestAnimationFrame(() => {
    try {
      modal.querySelector('#liveSyncHostBtn,#liveSyncJoinBtn,#liveSyncDisconnectBtn:not(.hidden)')?.focus({
        preventScroll: true
      });
    } catch (_) {}
  });
}
async function startPracticeUtility(tool) {
  if (tool === 'sync') {
    openLiveSyncModalGlobal();
    return;
  }
  await startIntegratedPractice('words', 'practice');
  await window.LanguageDeckPractice?.openUtility?.(tool, LANG);
}
import {refreshProgress,renderRound} from './progress.js';
async function renderPracticeLibrary() {
  const host = $('practiceLibrary');
  if (!host) return;
  host.classList.remove('loading');
  let manifest;
  try {
    manifest = await loadPackageManifest();
  } catch (e) {
    host.innerHTML = `<article class="error-state"><h2>Practice library unavailable</h2><p>${esc(e.message || e)}</p></article>`;
    return;
  }
  const packages = manifest.catalogPackages || [];
  const smart=$('smartStart');
  smart.textContent='Smart Practice · '+LANG.toUpperCase()+' → EN';
  smart.onclick=async()=>{
    smart.disabled=true;
    try{await startCatalogIntegrated({mode:'words',variant:'recognition',deckId:LANG+'-core-3000',language:LANG,smart:true})}
    catch(e){await exitIntegratedPractice();alert(e.message)}
    finally{smart.disabled=false}
  };
  refreshProgress();
  window.addEventListener('languagedeck:progress-imported',refreshProgress);
  host.innerHTML = `<section><div class="practice-domain-head"><h2>Practice decks</h2><span></span></div><div class="standalone-grid">${packages.map(p => `<article class="practice-domain-card"><h3>${esc(p.title)}</h3><p>${esc(p.description || 'Independent practice package.')}</p><div class="practice-domain-meta">${esc(p.level || 'All levels')}</div><div class="practice-domain-actions">${(p.actions || []).map((a, i) => `<button class="${i === 0 ? 'primary-action' : ''}" data-catalog-package="${esc(p.id)}" data-catalog-action="${i}" data-catalog-language="${esc(LANG)}">${esc(a.mode==='words' && a.variant==='recognition' ? 'Word Recognition' : a.label || practiceModeLabel(a.mode))}</button>`).join('')}</div></article>`).join('')}</div></section><section><div class="practice-domain-head"><h2>My library</h2><span>device tools</span></div><article class="practice-domain-card"><h3>Personal decks and progress</h3><p>Import your own material, manage installed decks, or keep two open LanguageDeck devices in live sync.</p><div class="practice-tools"><button class="practice-tool" data-practice-tool="import"><b>Import</b><span>CSV word or sentence deck</span></button><button class="practice-tool" data-practice-tool="manage"><b>Installed decks</b><span>Review and remove local deck copies</span></button><button class="practice-tool" data-practice-tool="sync"><b>Live sync</b><span>Pair two open devices with QR and sync progress while connected</span></button></div></article></section>`;
  host.querySelectorAll('[data-catalog-package]').forEach(b => b.onclick = () => {
    const p = packages.find(x => x.id === b.dataset.catalogPackage),
      a = p?.actions?.[+b.dataset.catalogAction];
    if (a) startCatalogIntegrated({
      ...a,
      language: b.dataset.catalogLanguage
    }).catch(async e => {
      await exitIntegratedPractice();
      alert(e.message);
    });
  });
  host.querySelectorAll('[data-practice-tool]').forEach(b => b.onclick = () => startPracticeUtility(b.dataset.practiceTool));
}
function practiceModeLabel(mode) {
  return {
    words: 'Words',

    sentences: 'Sentences'
  }[mode] || 'Practice';
}
function labelPracticeControls() {
  const hint = 'Hint',
    why = 'Why';
  for (const id of ['typingHintBtn', 'sentenceHintBtn']) {
    const button = $(id);
    if (button) {
      button.title = hint;
      button.setAttribute('aria-label', hint);
    }
  }
  const explain = $('sentenceExplainBtn');
  if (explain) {
    explain.textContent = why;
    explain.title = why;
    explain.setAttribute('aria-label', why);
  }
  $('practiceSettingsBtn').title = 'App settings';
  $('practiceSettingsBtn').setAttribute('aria-label', $('practiceSettingsBtn').title);
}
function updatePracticeShell(detail = {}) {
  runtime.LAST_PRACTICE_DETAIL = detail;
  const mode = detail.mode || runtime.ACTIVE_PRACTICE_MODE || 'words',
    p = detail.progress || {
      total: 0,
      mastered: 0,
      stable: 0,
      new: 0,
      due: 0,
      percent: 0
    },


    languageLabel = detail.languageLabel || detail.deck?.toUpperCase() || '';
  const recognition = mode === 'words' && ldRecognitionMode(detail.wordMode);
  const canShowSession = mode === 'words' && !ldRecognitionMode(detail.wordMode);
  if (!canShowSession) runtime.PRACTICE_PROGRESS_VIEW = 'deck';
  $('practiceStudyTitle').textContent = recognition ? 'Word Recognition' : [practiceModeLabel(mode), detail.variant].filter(Boolean).join(' · ');
  $('practiceStudySub').textContent = detail.guided ? detail.guidedLabel || [languageLabel, detail.setName].filter(Boolean).join(' · ') : [languageLabel, detail.setName].filter(Boolean).join(' · ') || ('Standalone deck');
  $('integratedPracticeSettingsLabel').textContent = `${languageLabel ? languageLabel + ' · ' : ''}${practiceModeLabel(mode)}${detail.setName ? ' · ' + detail.setName : ''}`;
  const stable = Math.max(0, p.stable ?? p.mastered ?? 0),
    recall = Math.max(0, p.recall || 0),
    learned = Math.max(0, p.learned || 0),
    learning = Math.max(0, p.learning ?? (p.total || 0) - (p.new || 0) - stable),
    met = Math.max(0, p.met || 0),
    total = Math.max(0, p.total || 0),
    depthPercent = Math.max(0, Math.min(100, p.depthPercent ?? p.percent ?? 0));
  const sessionNew = Math.max(0, detail.sessionNewAnswers || 0),
    sessionReview = Math.max(0, detail.sessionReviewAnswers || 0),
    articleReturns = Math.max(0, detail.sessionArticleReturns || 0);
  const sessionAdvanced = Math.max(0, detail.sessionProgressAdvances || 0),
    sessionReinforced = Math.max(0, detail.sessionReinforcements || 0),
    sessionMastered = Math.max(0, detail.sessionMasteryGains || 0),
    sessionStable = Math.max(0, detail.sessionStableGains || 0);
  const sessionProgressTotal = sessionAdvanced + sessionReinforced,
    sessionGoal = 30;
  const sessionView = canShowSession && runtime.PRACTICE_PROGRESS_VIEW === 'session';
  const remaining = Math.max(0, total - (p.mastered || 0)),
    gateReady = detail.gateEnabled !== false && !!p.is_complete && (detail.gateIndex || 0) < Math.max(0, (detail.totalGates || 0) - 1);
  $('practiceProgressScope').textContent = sessionView ? 'This session' : detail.guided ? 'Learning goal' : detail.gateEnabled === false ? 'Whole table' : `Gate ${(detail.gateIndex || 0) + 1}/${detail.totalGates || 0}${gateReady ? ' · ready' : ''}`;
  $('practiceProgressCounts').textContent = sessionView ? `${Math.min(sessionGoal, sessionProgressTotal)}/${sessionGoal} useful · ${sessionAdvanced} advanced · ${sessionReinforced} reinforced` : detail.guided ? `${p.mastered || 0} / ${p.total || 0} mastered` : detail.gateEnabled === false ? `${p.new || 0} new · ${depthPercent}% depth · ${stable} stable` : `${p.new || 0} new · ${depthPercent}% depth · ${gateReady ? 'next block open' : `${remaining} to learn`}`;

  const score = $('practiceProgressScore');
  score.textContent = `${detail.scoreOk || 0} ✓ · ${detail.scoreKo || 0} ✗`;
  score.title = canShowSession ? `${sessionAdvanced} answers moved learning forward; ${sessionReinforced} reinforced already learned material.` : '';
  score.setAttribute('aria-label', canShowSession ? `${detail.scoreOk || 0} correct, ${sessionAdvanced} advanced, ${sessionReinforced} reinforced, ${detail.scoreKo || 0} wrong` : `${detail.scoreOk || 0} correct, ${detail.scoreKo || 0} wrong`);
  if (sessionAdvanced > runtime.LAST_SESSION_ADVANCE_RENDERED) {
    score.classList.remove('progress-earned');
    void score.offsetWidth;
    score.classList.add('progress-earned');
    setTimeout(() => score.classList.remove('progress-earned'), 450);
  }
  runtime.LAST_SESSION_ADVANCE_RENDERED = sessionAdvanced;
  const sessionAdvancedShown = Math.min(sessionGoal, sessionAdvanced),
    sessionReinforcedShown = Math.min(Math.max(0, sessionGoal - sessionAdvancedShown), sessionReinforced);
  const stablePct = sessionView ? sessionAdvancedShown / sessionGoal * 100 : total ? stable / total * 100 : 0;
  const recallPct = sessionView ? 0 : total ? recall / total * 100 : 0;
  const learnedPct = sessionView ? 0 : total ? learned / total * 100 : 0;
  const learningPct = sessionView ? sessionReinforcedShown / sessionGoal * 100 : total ? learning / total * 100 : 0;
  const metPct = sessionView ? 0 : total ? met / total * 100 : 0;
  $('practiceProgressStable').style.width = `${stablePct}%`;
  $('practiceProgressRecall').style.width = `${recallPct}%`;
  $('practiceProgressLearned').style.width = `${learnedPct}%`;
  $('practiceProgressLearning').style.width = `${learningPct}%`;
  $('practiceProgressMet').style.width = `${metPct}%`;
  $('practiceProgressDepth').style.width = `${sessionView ? Math.min(100, sessionProgressTotal / sessionGoal * 100) : depthPercent}%`;
  const toggle = $('practiceProgressToggle');
  toggle.disabled = !canShowSession;
  toggle.setAttribute('aria-label', sessionView ? 'Show deck progress' : 'Show session progress');
  toggle.title = canShowSession ? sessionView ? 'Session goal: useful correct answers. Tap for deck progress.' : `Stable ${stable} · recall ${recall} · learned ${learned} · first success ${learning} · met ${met} · new ${p.new || 0}. Tap for session progress.` : 'Progress';
  $('practiceProgressStrip').classList.toggle('hidden',recognition);
  $('roundMeter').hidden=!recognition;
  if(recognition)renderRound(detail,runtime.recognitionSession,!!runtime.smartRestore);
  else {
    if($('progressDialog').open)$('progressDialog').close();
    if(toggle.disabled)toggle.setAttribute('aria-label',$('practiceProgressCounts').textContent);
  }
  $('practiceSetupBtn').disabled = false;
  $('practiceSetupBtn').title = 'Session options';
  $('practiceBackBtn').title = 'Back';
  labelPracticeControls();
  if (!$('settingsBackdrop').classList.contains('hidden')) renderCurrentPracticeSettings();
  syncPracticeDock();
}
function renderCurrentPracticeSettings() {
  const box = $('integratedPracticeSettings');
  if (!runtime.ACTIVE_PRACTICE_MODE || !window.LanguageDeckPractice) {
    box.classList.add('hidden');
    runtime.PRACTICE_PENDING_OPTIONS = null;
    return;
  }
  box.classList.remove('hidden');
  $('openPracticeSetupBtn').classList.add('hidden');
  const live = window.LanguageDeckPractice.snapshot();
  if (live.guided) {
    runtime.PRACTICE_PENDING_OPTIONS = null;
    document.querySelectorAll('[data-practice-order],[data-practice-gate]').forEach(b => {
      b.classList.remove('on');
      b.disabled = true;
      b.onclick = null;
    });
    $('morePracticeOptionsBtn').disabled = true;
    $('restartPracticeBtn').disabled = true;
    $('practiceOptionsNote').textContent = 'This learning domain controls order and scope for the current goal.';
    return;
  }
  document.querySelectorAll('[data-practice-order],[data-practice-gate]').forEach(b => b.disabled = false);
  $('morePracticeOptionsBtn').disabled = false;
  $('restartPracticeBtn').disabled = false;
  if (!runtime.PRACTICE_PENDING_OPTIONS || runtime.PRACTICE_PENDING_OPTIONS.mode !== live.mode) runtime.PRACTICE_PENDING_OPTIONS = {
    mode: live.mode,
    order: live.order || 'smart',
    gateEnabled: live.gateEnabled !== false
  };
  document.querySelectorAll('[data-practice-order]').forEach(b => {
    b.classList.toggle('on', b.dataset.practiceOrder === runtime.PRACTICE_PENDING_OPTIONS.order);
    b.onclick = () => {
      runtime.PRACTICE_PENDING_OPTIONS.order = b.dataset.practiceOrder === 'csv' ? 'csv' : 'smart';
      renderCurrentPracticeSettings();
    };
  });
  document.querySelectorAll('[data-practice-gate]').forEach(b => {
    const value = b.dataset.practiceGate === 'true';
    b.classList.toggle('on', value === runtime.PRACTICE_PENDING_OPTIONS.gateEnabled);
    b.onclick = () => {
      runtime.PRACTICE_PENDING_OPTIONS.gateEnabled = value;
      renderCurrentPracticeSettings();
    };
  });
  const changed = runtime.PRACTICE_PENDING_OPTIONS.order !== (live.order || 'smart') || runtime.PRACTICE_PENDING_OPTIONS.gateEnabled !== (live.gateEnabled !== false);
  $('practiceOptionsNote').textContent = changed ? 'Restart session to apply these changes.' : 'Current session uses these settings.';
}
function syncPracticeDock() {
  const root = $('legacyPracticeRoot'),
    fallback = $('practiceDockFallback');
  if (!root || !fallback) return;
  const actions = root.querySelector('#wordTypingContainer:not(.hidden) .typing-actions, #sentenceContainer:not(.hidden) .sentence-actions');
  fallback.classList.toggle('hidden', !!actions);
  const recognition = root.querySelector('#recognitionContainer:not(.hidden)');
  fallback.querySelector('span').textContent = recognition ? 'Answers advance automatically.' : 'Tap matching cards to continue.';
}
async function startIntegratedPractice(mode, returnView = 'practice', guidedSpec = null) {
  if (!window.LanguageDeckPractice) throw Error('The integrated practice engine did not initialise.');
  runtime.PRACTICE_RETURN_VIEW = returnView;
  runtime.PRACTICE_PROGRESS_VIEW = 'deck';
  runtime.ACTIVE_PRACTICE_MODE = mode;
  runtime.PRACTICE_PENDING_OPTIONS = null;
  $('browseShell').classList.add('hidden');
  $('practiceStudyHost').classList.remove('hidden');
  document.documentElement.classList.add('integrated-practice-active');
  await window.LanguageDeckPractice.start(mode);
  updatePracticeShell(window.LanguageDeckPractice.snapshot());
  runtime.PRACTICE_DOCK_OBSERVER?.disconnect();
  runtime.PRACTICE_DOCK_OBSERVER = new MutationObserver(() => requestAnimationFrame(syncPracticeDock));
  runtime.PRACTICE_DOCK_OBSERVER.observe($('legacyPracticeRoot'), {
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
    childList: true
  });
  syncPracticeDock();
}
async function exitIntegratedPractice() {
  ++runtime.CATALOG_LAUNCH_SERIAL;
  await window.LanguageDeckPractice?.flush?.();
  window.LanguageDeckPractice?.save?.();
  await window.LanguageDeckPractice?.endGuided?.();
  runtime.PRACTICE_DOCK_OBSERVER?.disconnect();
  runtime.PRACTICE_DOCK_OBSERVER = null;
  runtime.PRACTICE_PENDING_OPTIONS = null;
  document.documentElement.classList.remove('integrated-practice-active', 'keypad-active', 'order-practice-active', 'recognition-practice-active', 'keyboard-open');
  $('practiceStudyHost').classList.add('hidden');
  runtime.ACTIVE_PRACTICE_MODE = null;
  closeSettings();
  if(runtime.smartRestore){
    Object.assign(runtime,runtime.smartRestore);
    runtime.smartRestore=null;
    document.documentElement.classList.remove('smart-run');
  }
  $('browseShell').classList.remove('hidden');
  await refreshProgress();
}
async function boot() {
  updateNetworkState();
  if (!(await loadGlobalLanguageCatalog())) return;
  runtime.ALIASES = new Map(objects(await fetchText('decks/' + LANG + '/aliases.csv', false)).map(r => [r.old_lexeme_id, r.canonical_lexeme_id]));
  await renderPracticeLibrary();
}
