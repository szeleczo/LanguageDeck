import { runtime } from "../core/state.js";
import { deckCfg, languageLocaleForDeck, showToast, targetDisplay, updateGameUI, updateModeSummary } from "../ui/controls.js";
import { DB } from "../core/database.js";
import { sentenceContainer, sentenceHelp, sentenceMeta, setSelect, statusEl, typingClue, typingHelp, typingInlineKeypad, typingInput, typingLevelDots, typingPrompt, typingResult, wordMatchContainer, wordTypingContainer } from "../ui/elements.js";
import { normTxt } from "../engine/schedule.js";
import { COMBINED_SENTENCE_MASTERY_LEVEL, COMBINED_SENTENCE_MASTERY_STREAK, grammarPracticeHu } from "../core/constants.js";
import { bindSlotInputSurface, buildProgressiveChallenge, clueHtml, focusPracticeInput, fullTypingSlotsHtml, isTouchPrimaryDevice, levelDotsHtml, maybeAutoSubmitProgressiveWord, progressiveHelpText, progressiveLevelIndex, renderFullTypingSlots, renderInlineMissingKeypad, setAdaptiveGapHintSurface } from "../engine/recall.js";
import { selectStudyItems } from "../engine/queue.js";
import { setPromptWithHintDot } from "./typing.js";
import { hintTextOf } from "../ui/help.js";
import { updateTypingActionButtons } from "./match.js";
import { prepareSentenceData, renderSentence } from "./sentences.js";
export { loadNextCombinedTask };

function contentTypeTerms(type, deck = runtime.currentDeck) {
  const generic = type === "sentences" ? ["sentences", "sentence"] : ["words", "word", "vocab", "vocabulary"];
  const configured = deckCfg(deck).contentTypeSynonyms?.[type];
  return [...new Set([...generic, ...(Array.isArray(configured) ? configured : [])].map(value => String(value).trim()).filter(Boolean))];
}
function contentTypeRegex(type, deck = runtime.currentDeck) {
  const terms = contentTypeTerms(type, deck).map(value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?:${terms.join("|")})`, "i");
}
function combinedBaseName(name, deck = runtime.currentDeck) {
  const raw = String(name || "").trim()
  // The import UI often receives the original filename as deck name.
  .replace(/\.(csv|tsv|txt)$/i, "");
  return raw
  // Existing supported forms:
  //   "Book — Sentences", "Book - Words", "Book (sentences)"
  .replace(new RegExp(`\\s+[—–-]\\s+${contentTypeRegex("sentences", deck).source}\\s*$`, "i"), "").replace(new RegExp(`\\s+[—–-]\\s+${contentTypeRegex("words", deck).source}\\s*$`, "i"), "").replace(new RegExp(`\\s+\\((?:${contentTypeRegex("sentences", deck).source}|${contentTypeRegex("words", deck).source})\\)\\s*$`, "i"), "")
  // New robust forms produced by AI/content pipelines:
  //   "Book_sentences", "Book_words", "Book-sentences", "Book words"
  .replace(new RegExp(`[\\s_—–-]+(?:${contentTypeRegex("sentences", deck).source}|${contentTypeRegex("words", deck).source})\\s*$`, "i"), "").trim();
}
function combinedBaseKey(name, deck = runtime.currentDeck) {
  return combinedBaseName(name, deck).normalize("NFKC").toLocaleLowerCase(languageLocaleForDeck(deck)).replace(/[\s_—–-]+/g, "_").replace(/^_+|_+$/g, "");
}
function sentenceSetLooksLikeBook(name, deck = runtime.currentDeck) {
  return new RegExp(`(^|[\\s_—–-])${contentTypeRegex("sentences", deck).source}(\\.|$|[\\s_—–-])`, "i").test(String(name || ""));
}
function wordSetLooksLikeBook(name, deck = runtime.currentDeck) {
  return new RegExp(`(^|[\\s_—–-])${contentTypeRegex("words", deck).source}(\\.|$|[\\s_—–-])`, "i").test(String(name || ""));
}
async function collectCombinedDeckPairs(deck = runtime.currentDeck) {
  const [sentenceSets, wordSets] = await Promise.all([DB.getSets("sentence_pairs", deck), DB.getSets("word_pairs", deck)]);
  const map = new Map();
  const ensure = (base, key) => {
    if (!map.has(key)) map.set(key, {
      key,
      base,
      sentenceSetName: null,
      wordSetName: null,
      sentenceCount: 0,
      wordCount: 0
    });
    return map.get(key);
  };
  for (const s of sentenceSets) {
    if (!s.set_name || s.set_name === "__all__") continue;
    const base = combinedBaseName(s.set_name, deck);
    const key = combinedBaseKey(s.set_name, deck);
    if (!base || !key) continue;
    const p = ensure(base, key);
    if (!p.sentenceSetName || sentenceSetLooksLikeBook(s.set_name, deck)) {
      p.sentenceSetName = s.set_name;
      p.sentenceCount = s.item_count;
    }
  }
  for (const s of wordSets) {
    if (!s.set_name || s.set_name === "__all__") continue;
    const base = combinedBaseName(s.set_name, deck);
    const key = combinedBaseKey(s.set_name, deck);
    if (!base || !key) continue;
    const p = ensure(base, key);
    if (!p.wordSetName || wordSetLooksLikeBook(s.set_name, deck)) {
      p.wordSetName = s.set_name;
      p.wordCount = s.item_count;
    }
  }
  return [...map.values()].filter(p => p.sentenceSetName && p.wordSetName).sort((a, b) => a.base.localeCompare(b.base));
}
async function getCombinedBundle(allowFallback = true) {
  const pairs = await collectCombinedDeckPairs(runtime.currentDeck);
  if (pairs.length === 0) return null;
  const wantedKey = combinedBaseKey(runtime.currentSetName);
  let pair = pairs.find(p => p.key === wantedKey) || pairs.find(p => p.sentenceSetName === runtime.currentSetName || p.wordSetName === runtime.currentSetName);
  if (!pair && allowFallback) pair = pairs[0];
  if (!pair) return null;
  runtime.combinedPair = pair;
  runtime.currentSetName = pair.base;
  if (setSelect && setSelect.value !== runtime.currentSetName && [...setSelect.options].some(o => o.value === runtime.currentSetName)) setSelect.value = runtime.currentSetName;
  const [sentences, words] = await Promise.all([DB.getAll("sentence_pairs", runtime.currentDeck, pair.sentenceSetName), DB.getAll("word_pairs", runtime.currentDeck, pair.wordSetName)]);
  return {
    pair,
    sentences,
    words
  };
}
function combinedSentenceSourceKeys(sentence) {
  return [sentence && sentence.sentence_id, sentence && sentence.source_id, sentence && sentence.target, sentence && sentence.english].map(normTxt).filter(Boolean);
}
function combinedWordSourceKeys(word) {
  return [word && word.source_id, word && word.sentence_id, word && word.source, word && word.source_sentence, word && word.sentence].map(normTxt).filter(Boolean);
}
function orderedCombinedSentences(sentences) {
  return (sentences || []).slice().sort((a, b) => (a.id || 0) - (b.id || 0));
}
function isCombinedSentenceMastered(sentence) {
  if (!sentence) return false;
  // Combined is deliberately stricter than the normal gate: the learner
  // must recall the sentence repeatedly, and must also have progressed
  // through the adaptive missing-letter scaffold far enough that the clue
  // is no longer just recognition-level.
  return (sentence.streak | 0) >= COMBINED_SENTENCE_MASTERY_STREAK && progressiveLevelIndex(sentence) >= COMBINED_SENTENCE_MASTERY_LEVEL;
}
function combinedReadingState(sentences) {
  const ordered = orderedCombinedSentences(sentences);
  const total = ordered.length;
  const currentIndex = ordered.findIndex(s => !isCombinedSentenceMastered(s));
  const complete = total > 0 && currentIndex === -1;
  const mastered = ordered.filter(isCombinedSentenceMastered).length;
  return {
    ordered,
    total,
    mastered,
    complete,
    currentIndex,
    current: currentIndex >= 0 ? ordered[currentIndex] : null,
    percent: total ? Math.round(mastered / total * 100) : 0
  };
}
function unlockedCombinedWords(words, sentences) {
  const masteredSources = new Set();
  orderedCombinedSentences(sentences).filter(isCombinedSentenceMastered).forEach(sentence => {
    for (const key of combinedSentenceSourceKeys(sentence)) masteredSources.add(key);
  });
  return (words || []).filter(w => {
    const wordKeys = combinedWordSourceKeys(w);
    // If a legacy/manual word deck has no source column, do not block it
    // forever: let it enter once the learner has mastered at least one
    // sentence in the paired set.
    if (!wordKeys.length) return masteredSources.size > 0;
    return wordKeys.some(key => masteredSources.has(key));
  });
}
function pickOneStudyItem(rows, label) {
  if (!rows || rows.length === 0) return null;
  const selected = selectStudyItems(rows, Math.min(8, Math.max(1, rows.length)), runtime.newRatio, runtime.practiceScope, false, rows);
  if (!selected || selected.length === 0) return null;
  const avoidKey = runtime.combinedLastTaskKey;
  return selected.find(it => `${label}:${it.id}` !== avoidKey) || selected[0];
}
function pickCombinedReviewSentence(sentences) {
  return pickOneStudyItem(orderedCombinedSentences(sentences), "s");
}
async function loadNextCombinedTask() {
  clearTimeout(runtime.wordProgressiveAutoSubmitTimer);
  clearTimeout(runtime.sentenceProgressiveAutoSubmitTimer);
  const bundle = await getCombinedBundle(true);
  if (!bundle) {
    runtime.combinedCurrentType = null;
    wordMatchContainer.classList.add("hidden");
    wordTypingContainer.classList.add("hidden");
    sentenceContainer.classList.add("hidden");
    statusEl.textContent = "No paired book decks installed. Import a Sentences deck and its matching Words deck.";
    return;
  }
  const {
    pair,
    sentences,
    words
  } = bundle;
  const reading = combinedReadingState(sentences);
  runtime.sentencePool = reading.ordered.slice();
  runtime.wordQueue = words.slice();
  const unlockedWords = unlockedCombinedWords(words, reading.ordered);
  const wordItem = pickOneStudyItem(unlockedWords, "w");

  // Toast newly unlocked vocabulary once, instead of a permanent counter
  // in the UI chrome.
  if (unlockedWords.length > runtime.combinedLastUnlockedCount && runtime.combinedLastUnlockedCount >= 0) {
    const gained = unlockedWords.length - runtime.combinedLastUnlockedCount;
    if (gained > 0 && runtime.combinedLastUnlockedCount > 0) showToast(`+${gained} words unlocked.`);
  }
  runtime.combinedLastUnlockedCount = unlockedWords.length;

  // Reading pass: sentences stay in original order and the story only
  // advances when the current sentence reaches Combined mastery. BUT the
  // current sentence is never served twice IN A ROW when an alternative
  // exists — recalling it across a gap is real recall; typing it three
  // times back-to-back is short-term echo. The interleave prefers an
  // unlocked word, falling back to a review of a recently mastered
  // sentence.
  if (!reading.complete && reading.current) {
    const currentKey = `s:${reading.current.id}`;
    let interleave = null;
    if (runtime.combinedLastTaskKey === currentKey) {
      if (wordItem) {
        interleave = {
          kind: "word",
          item: wordItem
        };
      } else {
        const recent = reading.ordered.filter(isCombinedSentenceMastered).slice(-3).filter(x => `s:${x.id}` !== runtime.combinedLastTaskKey);
        if (recent.length) {
          interleave = {
            kind: "sentence",
            item: recent[Math.floor(Math.random() * recent.length)]
          };
        }
      }
    }
    if (interleave && interleave.kind === "word") {
      showCombinedWord(interleave.item, unlockedWords.length, pair, reading);
      runtime.combinedLastTaskKey = `w:${interleave.item.id}`;
    } else if (interleave) {
      showCombinedSentence(interleave.item, unlockedWords.length, pair, reading);
      runtime.combinedLastTaskKey = `s:${interleave.item.id}`;
    } else {
      showCombinedSentence(reading.current, unlockedWords.length, pair, reading);
      runtime.combinedLastTaskKey = currentKey;
    }
    updateGameUI();
    updateModeSummary();
    return;
  }

  // Review pass: once the story unit has been read/mastered in order, the
  // mode becomes a normal SRS maintenance mix over the same text.
  const reviewSentence = pickCombinedReviewSentence(reading.ordered);
  const preferWord = !!wordItem && (!reviewSentence || !runtime.combinedLastTaskKey.startsWith("w:"));
  if (preferWord) {
    showCombinedWord(wordItem, unlockedWords.length, pair, reading);
    runtime.combinedLastTaskKey = `w:${wordItem.id}`;
  } else if (reviewSentence) {
    showCombinedSentence(reviewSentence, unlockedWords.length, pair, reading);
    runtime.combinedLastTaskKey = `s:${reviewSentence.id}`;
  } else if (wordItem) {
    showCombinedWord(wordItem, unlockedWords.length, pair, reading);
    runtime.combinedLastTaskKey = `w:${wordItem.id}`;
  } else {
    runtime.combinedCurrentType = null;
    wordMatchContainer.classList.add("hidden");
    wordTypingContainer.classList.add("hidden");
    sentenceContainer.classList.add("hidden");
    statusEl.textContent = `Combined · ${pair.base}: reading complete. Reviews will appear when items are due again.`;
    return;
  }
  updateGameUI();
  updateModeSummary();
}
function showCombinedWord(item, unlockedCount, pair, reading = null) {
  runtime.combinedCurrentType = "word";
  runtime.currentTypingWord = item;
  runtime.currentTypingChallenge = buildProgressiveChallenge(targetDisplay(runtime.currentTypingWord), runtime.currentTypingWord);
  runtime.wordTypingAwaitingContinue = false;
  runtime.wordAttemptHadError = false;
  runtime.usedWordHint=false;
  wordMatchContainer.classList.add("hidden");
  sentenceContainer.classList.add("hidden");
  wordTypingContainer.classList.remove("hidden");
  setPromptWithHintDot(typingPrompt, runtime.currentTypingWord.english, !!hintTextOf(runtime.currentTypingWord));
  const hasMask = !!(runtime.currentTypingChallenge && runtime.currentTypingChallenge.masked);
  // Standard instruction in the help slot, like everywhere else. The
  // combined context lives in the status line, once.
  typingHelp.textContent = hasMask ? "Type only the missing letters, in order." : "Type the full answer.";
  typingLevelDots.classList.remove("hidden");
  typingLevelDots.innerHTML = levelDotsHtml(runtime.currentTypingWord);
  typingClue.classList.remove("hidden");
  setAdaptiveGapHintSurface(typingClue, hasMask);
  typingClue.innerHTML = hasMask ? clueHtml(runtime.currentTypingChallenge.masked, "", runtime.currentTypingChallenge.missing || "", false, true) : fullTypingSlotsHtml(targetDisplay(runtime.currentTypingWord), "");
  typingInput.placeholder = grammarPracticeHu() ? hasMask ? "Csak a hiányzó betűk" : "Teljes válasz" : hasMask ? "Missing letters only" : isTouchPrimaryDevice() ? "Use app keyboard" : "Full answer";
  typingInput.value = "";
  bindSlotInputSurface(typingClue, typingInput);
  typingResult.textContent = "";
  renderInlineMissingKeypad(typingInlineKeypad, typingInput, runtime.currentTypingChallenge, value => {
    if (runtime.currentTypingChallenge && runtime.currentTypingChallenge.masked) {
      typingClue.innerHTML = clueHtml(runtime.currentTypingChallenge.masked, value, runtime.currentTypingChallenge.missing || "", false, true);
      typingResult.textContent = "";
      maybeAutoSubmitProgressiveWord();
    } else {
      renderFullTypingSlots(typingClue, targetDisplay(runtime.currentTypingWord), value);
      typingResult.textContent = "";
    }
    updateTypingActionButtons();
  });
  updateTypingActionButtons();
  focusPracticeInput(typingInput);
  statusEl.textContent = combinedStatusText(pair, reading);
}
function combinedStatusText(pair, reading) {
  if (reading && !reading.complete) {
    const pos = Math.min(reading.currentIndex + 1, reading.total);
    return `${pair.base} · ${pos}/${reading.total} (${reading.percent}%)`;
  }
  return `${pair.base} · Review`;
}
function showCombinedSentence(item, unlockedCount, pair, reading = null) {
  runtime.combinedCurrentType = "sentence";
  runtime.currentSentence = item;
  runtime.currentSentenceData = prepareSentenceData(runtime.currentSentence);
  runtime.activeBlankIndex = 0;
  wordMatchContainer.classList.add("hidden");
  wordTypingContainer.classList.add("hidden");
  sentenceContainer.classList.remove("hidden");
  renderSentence();

  // Standard instruction; the level dots already show the scaffold, the
  // status line already shows the position — no "recall 2/3 · scaffold
  // 1/3" jargon repeated on every card.
  sentenceHelp.textContent = progressiveHelpText(runtime.currentSentence, `${deckCfg().targetName} sentence`);
  sentenceMeta.innerHTML = `<span class="level-dots" style="display:inline-flex;margin:0;vertical-align:middle;">${levelDotsHtml(runtime.currentSentence)}</span>`;
  statusEl.textContent = combinedStatusText(pair, reading);
}
