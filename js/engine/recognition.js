export { ldQuizSafeEnglish, ldRecognitionEntry, ldRecognitionMode, ldRecognitionPreferences, ldRecognitionQuestion, ldRecordRecognitionEvidence };

function ldLexicalGloss(value, compact = false) {
  const s = String(value || '').trim();
  // Sentence/context fallbacks are invalid lexical data. Never surface them as word meanings.
  if (!s || /^(?:context|sentence)\s*:/i.test(s) || /^meaning not supplied\.?$/i.test(s)) return "";
  if (compact) {
    if (s.length > 72) return "";
    const words = s.replace(/[()/]/g, ' ').split(/\s+/).filter(Boolean);
    if (words.length > 10) return "";
  }
  return s;
}
function ldQuizGloss(value, compact = false) {
  return ldLexicalGloss(value, compact);
}
function ldQuizSafeEnglish(value, compact = false) {
  return !!ldLexicalGloss(value, compact);
}
function ldRecognitionMode(mode) {
  return mode === "recognition" || mode === "recognition-reverse";
}
function ldRecognitionPreferences(saved = {}) {
  const direction = ["target_to_english", "english_to_target"].includes(saved.recognitionDirection) ? saved.recognitionDirection : saved.wordMode === "recognition-reverse" || saved.sentenceMode === "recognition-reverse" ? "english_to_target" : "target_to_english";
  return {
    direction,
    wordMode: ldRecognitionMode(saved.wordMode) ? "recognition" : saved.wordMode,
    sentenceMode: ldRecognitionMode(saved.sentenceMode) ? "recognition" : saved.sentenceMode
  };
}
function ldRecognitionKey(value) {
  return String(value || "").normalize("NFKC").toLocaleLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}
function ldRecognitionKeys(value, alternatives = "") {
  const values = [value, ...(Array.isArray(alternatives) ? alternatives : String(alternatives || "").split(/[|;\n]/))];
  return new Set(values.flatMap(v => [v, ...String(v || "").split(/\s*(?:[;|/]|\bor\b)\s*/i)]).map(ldRecognitionKey).filter(Boolean));
}
function ldRecognitionTarget(row) {
  const target = String(row.target || "").trim(),
    article = String(row.article || "").trim();
  return article && !target.toLocaleLowerCase().startsWith(article.toLocaleLowerCase() + " ") ? article + " " + target : target;
}
function ldRecognitionEntry(row, kind = "words") {
  const english = ldQuizGloss(row.english, kind === "words"),
    target = ldRecognitionTarget(row);
  // Focus/selection prompts and unfinished clozes are production tasks, not translation pairs.
  if (!english || !target || ["name", "unknown"].includes(row.kind || row.type) || /^(?:context|sentence)\s*:/i.test(target) || /^meaning not supplied\.?$/i.test(target) || /[_{}<>\[\]]/.test(english + target) || row.task_scope && row.task_scope !== "production" || Boolean(/\.{3}|…/.test(english)) !== Boolean(/\.{3}|…/.test(target))) return null;
  const enKeys = ldRecognitionKeys(english, row.english_alternatives);
  const targetKeys = ldRecognitionKeys(target, row.alternatives);
  if (!enKeys.size || !targetKeys.size) return null;
  // Treat a noun with/without its article as the same meaning for ambiguity checks.
  for (const key of [...targetKeys]) targetKeys.add(key.replace(/^(?:der|die|das|ein|eine|il|lo|la|l|un|una) /, ""));
  return {
    row,
    english,
    target,
    enKeys,
    targetKeys,
    lexeme: row.lexeme_id || ""
  };
}
function ldRecognitionOverlap(a, b) {
  return [...a].some(key => b.has(key));
}
function ldRecognitionQuestion(entry, pool, reverse = false, random = Math.random) {
  const sourceKeys = e => reverse ? e.enKeys : e.targetKeys;
  const answerKeys = e => reverse ? e.targetKeys : e.enKeys;
  const answer = e => reverse ? e.target : e.english;
  const prompt = reverse ? entry.english : entry.target;
  const blocked = new Set(answerKeys(entry));
  const sameMeaning = e => entry.lexeme && e.lexeme === entry.lexeme || ldRecognitionOverlap(sourceKeys(e), sourceKeys(entry));
  // All attested translations of the same prompt are valid, including duplicate CSV rows.
  for (const other of pool) if (sameMeaning(other)) for (const key of answerKeys(other)) blocked.add(key);
  const used = new Set(blocked),
    candidates = pool.filter(e => e !== entry && !sameMeaning(e)).map(e => {
      const sameKind = (e.row.type || e.row.kind || "") === (entry.row.type || entry.row.kind || "");
      const sameArticle = Boolean(e.row.article) === Boolean(entry.row.article);
      const length = Math.abs(answer(e).split(/\s+/).length - answer(entry).split(/\s+/).length);
      const sameSet = e.row.set_name === entry.row.set_name;
      return {
        e,
        score: (sameSet ? 8 : 0) + (sameKind ? 4 : 0) + (sameArticle ? 2 : 0) - Math.min(5, length),
        tie: random()
      };
    }).sort((a, b) => b.score - a.score || a.tie - b.tie);
  const options = [{
    text: answer(entry),
    correct: true
  }];
  for (const {
    e
  } of candidates) {
    if (ldRecognitionOverlap(answerKeys(e), used)) continue;
    options.push({
      text: answer(e),
      correct: false
    });
    for (const key of answerKeys(e)) used.add(key);
    if (options.length === 4) break;
  }
  if (options.length !== 4) return null;
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  return {
    entry,
    prompt,
    options
  };
}
async function ldRecordRecognitionEvidence(row, kind, language, reverse, correct, canonicalize = x => x) {
  const ids = kind === "words" ? [row.lexeme_id].filter(Boolean) : [];
  for (const raw of new Set(ids)) {
    const id = canonicalize(raw),
      knowledge = await window.LanguageDeckKnowledge?.record({
        language,
        lexemeId: id,
        channel: "reading",
        seen: 1,
        correct: correct ? 1 : 0,
        wrong: correct ? 0 : 1,
        strength: correct ? 2 : 0,
        sourceMode: reverse ? "practice-recognition-en-target" : "practice-recognition-target-en"
      });
  }
}
