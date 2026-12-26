import {plan,track,answer,mastered} from "../engine/learning.js";
import { runtime } from "../core/state.js";
import { ldQuizSafeEnglish, ldRecognitionEntry, ldRecognitionMode, ldRecognitionQuestion, ldRecordRecognitionEvidence } from "../engine/recognition.js";
import { $, statusEl } from "../ui/elements.js";
import { DB } from "../core/database.js";
import { setSupportsStudyMode } from "../core/catalog.js";
import { sharedLexiconIndex } from "../core/lexicon.js";
import { fetchGateRows, queuePracticeWrite } from "../engine/queue.js";
import { updateScore } from "./match.js";
import { dispatchPracticeState, refreshGateInfo } from "../ui/controls.js";
import { activeElementIsTextInput, shuffleArr } from "../engine/recall.js";
import { RECOGNITION_FEEDBACK_MS } from "../core/constants.js";
export { cancelRecognitionAdvance, handleRecognitionShortcut, loadRecognition, nextRecognitionQuestion, recognitionActive, recognitionSurfaceAvailable, recognitionVariantLabel, renderRecognitionQuestion, resetRecognition, syncRecognitionAdvance };

function recognitionActive() {
  return (runtime.currentGame === "words" || runtime.currentGame === "sentences") && ldRecognitionMode(runtime.currentGame === "words" ? runtime.wordMode : runtime.sentenceMode);
}
function recognitionDirectionLabel(reverse = runtime.recognitionDirection === "english_to_target") {
  const target = runtime.currentDeck.toUpperCase();
  return reverse ? `EN → ${target}` : `${target} → EN`;
}
function recognitionVariantLabel() {
  return runtime.currentGame==="words" ? recognitionDirectionLabel() : `4 choices · ${recognitionDirectionLabel()}`;
}
function cancelRecognitionAdvance() {
  if (runtime.recognitionAdvanceTimer !== null) clearTimeout(runtime.recognitionAdvanceTimer);
  runtime.recognitionAdvanceTimer = null;
}
function recognitionSurfaceAvailable() {
  return recognitionActive() && !document.hidden && document.documentElement.classList.contains("integrated-practice-active") && !$("progressDialog").open && !$("practiceStudyHost").classList.contains("hidden") && !document.querySelector(".modal-backdrop.active,.sheet-backdrop:not(.hidden)");
}
function syncRecognitionAdvance() {
  const session = runtime.recognitionSession;
  if (!session?.locked || session.advanceRemaining == null) return;
  if (!recognitionSurfaceAvailable()) {
    if (runtime.recognitionAdvanceTimer !== null) {
      session.advanceRemaining = Math.max(0, session.advanceDue - Date.now());
      cancelRecognitionAdvance();
    }
    return;
  }
  if (runtime.recognitionAdvanceTimer !== null) return;
  session.advanceDue = Date.now() + session.advanceRemaining;
  runtime.recognitionAdvanceTimer = setTimeout(() => {
    runtime.recognitionAdvanceTimer = null;
    if (session !== runtime.recognitionSession || !recognitionActive()) return;
    if (!recognitionSurfaceAvailable()) {
      session.advanceRemaining = 0;
      return;
    }
    session.advanceRemaining = null;
    nextRecognitionQuestion(session);
  }, session.advanceRemaining);
}
function resetRecognition() {
  cancelRecognitionAdvance();
  runtime.recognitionSerial++;
  runtime.recognitionSession = null;
  $("recognitionContainer").classList.add("hidden");
}
async function loadRecognition() {
  cancelRecognitionAdvance();
  const token = ++runtime.recognitionSerial,
    kind = runtime.currentGame,
    language = runtime.currentDeck;
  const reverse = runtime.recognitionDirection === "english_to_target";
  runtime.recognitionSession = null;
  $("recognitionOptions").replaceChildren();
  $("recognitionPrompt").textContent = "Loading…";
  $("recognitionFeedback").textContent = "";
  $("recognitionNext").hidden = true;
  const table = kind === "words" ? "word_pairs" : "sentence_pairs";
  let rows = await DB.getAll(table, language, runtime.currentSetName);
  if (token !== runtime.recognitionSerial || !recognitionActive()) return;
  if (runtime.currentSetName === "__all__") rows = rows.filter(r => setSupportsStudyMode(r.set_name, kind, language));
  const index = kind === "words" ? await sharedLexiconIndex() : null;
  if (token !== runtime.recognitionSerial || !recognitionActive()) return;
  if (kind === "words") rows = rows.filter(r => ldQuizSafeEnglish(r.english, false));
  const metadata = new Map((index?.lex || []).map(r => [index.canon(r.lexeme_id), r]));
  const entries = rows.map(r => {
    const id = index?.canon(r.lexeme_id || "") || r.lexeme_id || "",
      lexeme = metadata.get(id);
    return ldRecognitionEntry({
      ...r,
      lexeme_id: id,
      type: r.type || r.kind || lexeme?.pos || ""
    }, kind);
  }).filter(Boolean);
  const gateRows = runtime.gateEnabled ? fetchGateRows(rows, runtime.currentGateIndex, kind === "words" ? runtime.gateSize : Math.min(runtime.gateSize, 50)) : rows;
  const ids = new Set(gateRows.map(r => r.id));
  const prompts = entries.filter(e => ids.has(e.row.id) && (runtime.practiceScope !== "wrong" || (+e.row.times_wrong || 0) > 0 || e.row[track(reverse)]?.wrong > 0));
  const session = {
    token,
    kind,
    language,
    reverse,
    entries,
    prompts,
    queue: [],
    retries: [],
    answered: 0,
    missed:new Set(), pendingMistakes:new Set(), batch:0, batchSize:0, done:0,
    recent: [],
    current: null,
    locked: false,
    busy: false,
    advanceRemaining: null
  };
  runtime.recognitionSession = session;
  runtime.correctCount = 0;
  runtime.wrongCount = 0;
  updateScore();
  $("recognitionHelp").textContent = "Choose the matching translation · 1–4";
  $("recognitionBoundary").textContent = "Recognition practice · Adaptive level and recall progress stay unchanged.";
  nextRecognitionQuestion(session);
}
function renderRecognitionQuestion(session, question) {
  cancelRecognitionAdvance();
  session.advanceRemaining = null;
  session.current = question;
  session.locked = false;
  const options = $("recognitionOptions");
  options.replaceChildren();
  $("recognitionFeedback").textContent = "";
  $("recognitionNext").hidden = true;
  if(session.kind==="words")$("recognitionBoundary").textContent="Recognition · "+session.prompts.filter(e=>mastered(e.row[track(session.reverse)])).length+" / "+session.prompts.length+" stable in this direction";
  $("recognitionDirection").textContent = recognitionDirectionLabel(session.reverse);
  if (!question) {
    $("recognitionPrompt").textContent = "No four-choice question available";
    $("recognitionFeedback").textContent = "This scope needs a translation and three distinct, unambiguous alternatives. Try another gate, Whole table, or another deck.";
    return;
  }
  const state=question.entry.row[track(session.reverse)];
  const reason=session.pendingMistakes.has(track(session.reverse)+':'+question.entry.row.id)?'Retry':!state?'New in this direction':state.due<=Date.now()?'Review due':mastered(state)?'Reinforcement':'Learning';
  $("recognitionDirection").textContent+='  ·  '+reason;
  $("recognitionPrompt").textContent = question.prompt;
  $("recognitionPrompt").lang = session.reverse ? "en" : session.language;
  $("recognitionContainer").classList.toggle("recognition-long", question.options.some(o => o.text.length > 52));
  question.options.forEach((option, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "recognition-option";
    button.lang = session.reverse ? session.language : "en";
    const number = document.createElement("span");
    number.className = "recognition-number";
    number.textContent = String(index + 1);
    number.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.textContent = option.text;
    button.append(number, text);
    button.onclick = () => answerRecognition(index, session, question);
    options.appendChild(button);
  });
  if (recognitionSurfaceAvailable()) $("recognitionPrompt").focus({
    preventScroll: true
  });
  statusEl.textContent = "Choose one translation.";
  dispatchPracticeState();
}
function nextRecognitionQuestion(session = runtime.recognitionSession) {
  if (!session || session !== runtime.recognitionSession || session.busy || !recognitionActive()) return;
  let entry = null,
    question = null;
  const retryIndex = session.retries.findIndex(r => r.after <= session.answered && !session.recent.includes(r.entry.row.id));
  if (retryIndex >= 0) entry = session.retries.splice(retryIndex, 1)[0].entry;
  if (entry) question = ldRecognitionQuestion(entry, session.entries, session.reverse);
  session.retry=!!question;
  if (!session.queue.length) {
    session.queue = session.prompts.filter(e=>!session.retries.some(r=>r.entry.row.id===e.row.id));
    if(!session.queue.length)session.queue=session.prompts.slice();
    if (runtime.newItemOrder !== "csv") {
      session.queue = shuffleArr(session.queue);
      if(session.kind==="words")session.queue=plan(session.queue,session.reverse);
    }
    session.queue.sort((a, b) => Number(session.recent.includes(a.row.id)) - Number(session.recent.includes(b.row.id)));
  }
  if(!question && (!session.batchSize || session.done>=session.batchSize)){
    session.batch++;
    session.batchSize=session.queue.length;
    session.done=0;
  }
  while (!question && session.queue.length) {
    entry = session.queue.shift();
    question = ldRecognitionQuestion(entry, session.entries, session.reverse);
    if(!question)session.batchSize--;
  }
  if (question) {
    if(session.retry && session.queue.includes(entry) && session.done<session.batchSize)session.batchSize--;
    session.queue=session.queue.filter(x=>x.row.id!==entry.row.id);
    session.recent.push(entry.row.id);
    session.recent = session.recent.slice(-2);
    session.retries = session.retries.filter(r => r.entry.row.id !== entry.row.id);
    runtime.sessionLoadedIds.add(entry.row.id);
  }
  renderRecognitionQuestion(session, question);
}
async function answerRecognition(index, session = runtime.recognitionSession, expectedQuestion = session?.current) {
  if (!session || session !== runtime.recognitionSession || session.locked || !recognitionActive() || expectedQuestion !== session.current || !session.current?.options[index]) return;
  session.locked = true;
  const question = session.current,
    correct = question.options[index].correct,
    reverse = session.reverse;
  const buttons = [...$("recognitionOptions").children];
  buttons.forEach((button, i) => {
    button.disabled = true;
    if (question.options[i].correct) {
      button.classList.add("recognition-correct");
      button.lastElementChild.textContent += " ✓";
    } else if (i === index) {
      button.classList.add("recognition-wrong");
      button.lastElementChild.textContent += " ✗";
    }
  });
  const identity=track(reverse)+':'+question.entry.row.id;
  if(!session.retry && session.done<session.batchSize)session.done++;
  if(correct)session.pendingMistakes.delete(identity);
  else {session.missed.add(identity);session.pendingMistakes.add(identity)}
  session.answered++;
  if (correct) runtime.correctCount++;else {
    runtime.wrongCount++;
    session.retries.push({
      entry: question.entry,
      after: session.answered + 2
    });
  }
  $("recognitionFeedback").textContent = correct ? "Correct ✓" : `Correct translation: ${question.entry.target} = ${question.entry.english}`;
  updateScore();
  session.advanceRemaining = correct ? RECOGNITION_FEEDBACK_MS.correct : RECOGNITION_FEEDBACK_MS.wrong;
  syncRecognitionAdvance();
  // Saving remains serialized and flushable, but does not slow down the next card.
  await queuePracticeWrite(async () => {
    try {
      {
        const table=session.kind==="words"?"word_pairs":"sentence_pairs";
        const id=question.entry.row.id, key=track(reverse);
        const row=await DB.getById(table,id);
        if(!row)throw Error("Card no longer installed");
        row[key]=answer(row[key],correct);
        await DB.update(table,row);
        question.entry.row[key]=row[key];
        if(session===runtime.recognitionSession)await refreshGateInfo();
      }
      await ldRecordRecognitionEvidence(question.entry.row, session.kind, session.language, reverse, correct);
    } catch (error) {
      if (session === runtime.recognitionSession && session.current === question) {
        cancelRecognitionAdvance();
        session.advanceRemaining = null;
        $("recognitionFeedback").textContent += " Progress could not be saved on this device.";
        $("recognitionNext").hidden = false;
      }
      throw error;
    }
  });
}
function handleRecognitionShortcut(event) {
  if (!recognitionActive()) return false;
  if (!recognitionSurfaceAvailable() || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || activeElementIsTextInput()) return true;
  if (/^[1-4]$/.test(event.key)) {
    event.preventDefault();
    answerRecognition(Number(event.key) - 1);
  }
  return true;
}
