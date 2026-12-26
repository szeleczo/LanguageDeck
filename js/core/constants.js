import { DB } from "./database.js";
import { runtime } from "./state.js";
export { ACTIVE_POOL_LIMITS, ADAPTIVE_DIAGNOSTIC_EVENT_LIMIT, BUILTIN_DECK_META, COMBINED_SENTENCE_MASTERY_LEVEL, COMBINED_SENTENCE_MASTERY_STREAK, DIAGNOSTIC_EVENT_LIMIT, DIAGNOSTIC_KINDS, GATE_MASTERY_STREAK, GATE_UNLOCK_RATIO, GITHUB_DECK_CACHE_MS, INTAKE_RELEASE_STREAK, KNOWLEDGE_CHANNELS, KNOWLEDGE_LOCKS, KNOWLEDGE_SCHEMA_VERSION, LANGUAGE_MANIFESTS, LEARNING_ACCURACY_WINDOW, LIVE_SYNC_CHUNK, LIVE_SYNC_CURSOR_OVERLAP_MS, LIVE_SYNC_DEBOUNCE_MS, LIVE_SYNC_HEARTBEAT_MS, LIVE_SYNC_MIN_SEND_MS, LIVE_SYNC_PROTOCOL, LIVE_SYNC_SIGNAL_PREFIX, MASTERED_REVIEW_DAYS_PER_CYCLE, MASTERED_REVIEW_MAX_PER_DAY, MASTERED_REVIEW_MIN_PER_DAY, MASTERED_REVIEW_SLOTS_PER_BATCH, MASTERY_STREAK, MATCH_CORRECT_FLASH_MS, MATCH_ROUND_ADVANCE_MS, MATCH_WRONG_FLASH_MS, MAX_LEARNING_PRESSURE, ORDER_DENSITY, ORDER_DENSITY_SEQUENCE, PHONE_MATCH_DEFAULT_MARKER, PRACTICE_RUNTIME_ID, PROGRESSIVE_FIRST_CONTACT_LEVEL, PROGRESSIVE_LEVELS, PROGRESS_COUNTER_FIELDS, PROGRESS_DATE_STATE_FIELDS, PROGRESS_DEVICE_KEY, PROGRESS_LOCAL_PREFIXES, PROGRESS_PEERS_KEY, PROGRESS_PENDING_KEY, PROGRESS_STATE_FIELDS, QR_JSQR_CACHE_KEY, QR_JSQR_GIT_BLOB, QR_JSQR_LOCAL, QR_JSQR_REMOTE, QR_WIRE_FORMAT, QR_WIRE_TIME_FIELDS, QR_WIRE_VERSION, RECOGNITION_FEEDBACK_MS, RETIRED_CORE_3000_META_LEXEMES_V433, RETIRED_CORE_3000_META_PROMPTS_V433, SENTENCE_PROGRESSIVE_LEVELS, SESSION_ARTICLE_MAX_RETURNS, SESSION_MISTAKE_MAX_RETURNS, SESSION_WORD_TRANSITION, SETTINGS_KEY, SHARED_SETTINGS_KEY, WORD_MIN_INTERLEAVE_ANSWERS, dbAll, dbDelete, dbGet, dbPut, grammarPracticeHu, nowIso, practiceUiText, sharedLexiconPromises };

const dbAll = t => DB.getAllRecords(t);
const dbGet = (t, k) => DB.getRecord(t, k);
const dbPut = (t, r) => DB.putRecord(t, r);
const dbDelete = (t, k) => DB.deleteRecord(t, k);
const KNOWLEDGE_SCHEMA_VERSION = 4;
const KNOWLEDGE_CHANNELS = ["reading", "words", "grammar_context"];
const KNOWLEDGE_LOCKS = new Map();
const SHARED_SETTINGS_KEY = "languagedeck_settings_v1";
const LANGUAGE_MANIFESTS = new Map();
const BUILTIN_DECK_META = new Map();
const GATE_MASTERY_STREAK = 2;
const GATE_UNLOCK_RATIO = 0.85;
const nowIso = () => new Date().toISOString();
const MASTERY_STREAK = 5;
const MASTERED_REVIEW_SLOTS_PER_BATCH = 1;
const MASTERED_REVIEW_DAYS_PER_CYCLE = 24;
const MASTERED_REVIEW_MIN_PER_DAY = 2;
const MASTERED_REVIEW_MAX_PER_DAY = 60;
const HINT_HOLD_MS = 350;
const PROGRESSIVE_LEVELS = [{
  label: "Guided recall",
  shortLabel: "about 30% hidden",
  kind: "ratio",
  ratio: 0.30,
  minHidden: 2,
  minHiddenFrom: 4,
  protectFirstFrom: 4,
  protectLastFrom: 7
}, {
  label: "Partial recall",
  shortLabel: "about 45% hidden",
  kind: "ratio",
  ratio: 0.45,
  minHidden: 2,
  minHiddenFrom: 4,
  protectFirstFrom: 5
}, {
  label: "Deep recall",
  shortLabel: "about 60% hidden",
  kind: "ratio",
  ratio: 0.60,
  minHidden: 2,
  minHiddenFrom: 4,
  protectFirstFrom: 6
}, {
  label: "Minimal clue",
  shortLabel: "about 75% hidden",
  kind: "ratio",
  ratio: 0.75,
  minHidden: 3,
  minHiddenFrom: 5,
  protectFirstFrom: 2
}, {
  label: "Full typing",
  shortLabel: "no clue",
  kind: "full"
}];
const SENTENCE_PROGRESSIVE_LEVELS = [{
  label: "1 letter hidden",
  shortLabel: "1 missing letter per word",
  kind: "one"
}, {
  label: "Light mask",
  shortLabel: "about 25% hidden",
  kind: "ratio",
  ratio: 0.25,
  keepEdges: true
}, {
  label: "Medium mask",
  shortLabel: "about 45% hidden",
  kind: "ratio",
  ratio: 0.45,
  keepEdges: true
}, {
  label: "Skeleton clue",
  shortLabel: "mostly hidden",
  kind: "skeleton",
  ratio: 0.65,
  keepEdges: false
}, {
  label: "Full typing",
  shortLabel: "no clue",
  kind: "full"
}];
const PROGRESSIVE_FIRST_CONTACT_LEVEL = Object.freeze({
  label: "First contact",
  shortLabel: "1 missing letter per word",
  kind: "one",
  assisted: true
});
const RETIRED_CORE_3000_META_LEXEMES_V433 = new Set(["de.lex.dativ-vor-akkusativ-bei-nomen", "de.lex.das-verb-steht-immer-an-zweiter-stelle", "de.lex.im-nebensatz-verb-geht-ans-ende", "de.lex.trennbares-praefix-am-ende-des-hauptsatzes", "de.lex.zeit-art-und-weise-ort-tekamolo", "de.lex.nach-weil-verb-ans-ende-ich-komme-weil-ich-zeit-habe", "de.lex.nach-obwohl-verb-ans-ende-obwohl-es-regnet-gehe-ich-raus", "de.lex.mask-neutr-im-genitiv-e-s", "de.lex.dativ-plural-immer-n-den-maennern-den-kindern", "de.lex.n-deklination-mask-bekommt-e-n-in-akk-dat-gen", "de.lex.perfekt-mit-sein-bewegung-oder-zustandsaenderung", "de.lex.perfekt-mit-haben-die-meisten-anderen-verben", "de.lex.komparativ-er-anhaengen-groesser-schneller", "de.lex.superlativ-am-sten-am-groessten", "de.lex.umlaut-im-komparativ-alt-aelter-warm-waermer", "de.lex.dativ-dem-m-n-der-f-den-n-pl", "de.lex.genitiv-des-m-n-der-f-der-pl", "de.lex.unbestimmter-artikel-m-akk-einen", "de.lex.negation-m-akk-keinen", "de.lex.reflexiv-3-pers-sich-er-waescht-sich"]);
const RETIRED_CORE_3000_META_PROMPTS_V433 = new Set(["Dative before Accusative (nouns)", "Verb always in second position", "Subordinate clause: verb goes to end", "Separable prefix at end of main clause", "Time – Manner – Place order", "after 'weil': verb at end", "after 'obwohl': verb at end", "Genitiv -s: des Mannes, des Hauses", "Dative plural always -n", "n-Declension: der Junge → den Jungen", "Perfekt with sein: movement/change", "Perfekt with haben: most other verbs", "Comparative: add -er → größer", "Superlative: am ...sten → am größten", "Umlaut in comparatives: alt → älter", "der/die/das → dem/der/dem (Dativ)", "der/die/das → des/der/des (Genitiv)", "ein → einen (m, Akkusativ)", "kein → keinen (m, Akkusativ)", "Reflexivpronomen: sich (er/sie/es/Sie)"]);
const ACTIVE_POOL_LIMITS = Object.freeze({
  struggling: 8,
  steady: 12,
  strong: 16
});
const LEARNING_ACCURACY_WINDOW = 30;
const INTAKE_RELEASE_STREAK = 2;
const MAX_LEARNING_PRESSURE = 4;
const DIAGNOSTIC_EVENT_LIMIT = 180;
const ADAPTIVE_DIAGNOSTIC_EVENT_LIMIT = 240;
const PRACTICE_RUNTIME_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const DIAGNOSTIC_KINDS = new Set(["match", "article", "typing", "progressive", "sentence", "grammar", "solution"]);
const grammarPracticeHu = () => runtime.guidedPractice?.target === "grammar_skill";
const practiceUiText = (english, hungarian) => grammarPracticeHu() ? hungarian : english;
const SESSION_WORD_TRANSITION = Symbol("sessionWordTransition");
const COMBINED_SENTENCE_MASTERY_STREAK = 3;
const COMBINED_SENTENCE_MASTERY_LEVEL = 3;
let fetchingMore = false;
const MATCH_CORRECT_FLASH_MS = 120;
const MATCH_WRONG_FLASH_MS = 150;
const MATCH_ROUND_ADVANCE_MS = 160;
const SESSION_MISTAKE_MAX_RETURNS = 2;
const SESSION_ARTICLE_MAX_RETURNS = 1;
const WORD_MIN_INTERLEAVE_ANSWERS = 2;
const SETTINGS_KEY = "languagedeck_settings_v1";
const sharedLexiconPromises = new Map();
const RECOGNITION_FEEDBACK_MS = Object.freeze({
  correct: 240,
  wrong: 1400
});
const ORDER_DENSITY = {
  normal: {
    charW: 8.5,
    extraBank: 34,
    extraBuild: 30,
    minW: 54,
    chipH: 42,
    gap: 6,
    buildPad: 20,
    bankPad: 4,
    minBuild: 64,
    minBank: 86
  },
  compact: {
    charW: 7.7,
    extraBank: 28,
    extraBuild: 26,
    minW: 48,
    chipH: 37,
    gap: 5,
    buildPad: 18,
    bankPad: 4,
    minBuild: 58,
    minBank: 72
  },
  dense: {
    charW: 6.9,
    extraBank: 22,
    extraBuild: 20,
    minW: 42,
    chipH: 33,
    gap: 4,
    buildPad: 16,
    bankPad: 4,
    minBuild: 52,
    minBank: 60
  },
  micro: {
    charW: 6.0,
    extraBank: 16,
    extraBuild: 16,
    minW: 34,
    chipH: 28,
    gap: 3,
    buildPad: 12,
    bankPad: 2,
    minBuild: 40,
    minBank: 46
  },
  nano: {
    charW: 5.6,
    extraBank: 14,
    extraBuild: 14,
    minW: 30,
    chipH: 26,
    gap: 2,
    buildPad: 10,
    bankPad: 2,
    minBuild: 36,
    minBank: 40
  },
  pico: {
    charW: 5.0,
    extraBank: 12,
    extraBuild: 12,
    minW: 26,
    chipH: 23,
    gap: 2,
    buildPad: 8,
    bankPad: 2,
    minBuild: 30,
    minBank: 34
  },
  atto: {
    charW: 4.6,
    extraBank: 10,
    extraBuild: 10,
    minW: 23,
    chipH: 21,
    gap: 1,
    buildPad: 6,
    bankPad: 1,
    minBuild: 27,
    minBank: 30
  }
};
const ORDER_DENSITY_SEQUENCE = ["normal", "compact", "dense", "micro", "nano", "pico", "atto"];
const GITHUB_DECK_CACHE_MS = 5 * 60 * 1000;
const PROGRESS_PENDING_KEY = "ld-progress-pending-v1";
const PROGRESS_LOCAL_PREFIXES = ["ld-story-study-v3:", "ld-chapter-study-v1:", "ld-prep-session-v1:"];
const PROGRESS_COUNTER_FIELDS = new Set(["times_seen", "times_correct", "times_wrong", "diagnostic_total_wrong", "article_times_seen", "article_times_correct", "article_times_wrong"]);
const PROGRESS_STATE_FIELDS = ["streak", "next_due", "word_next_due", "learning_pressure", "article_pressure", "article_streak", "article_next_due", "article_last_seen", "article_times_seen", "article_times_correct", "article_times_wrong", "times_seen", "times_correct", "times_wrong", "diagnostic_total_wrong", "progressive_level", "last_seen", "last_correct", "last_wrong", "first_seen", "progressive_wrong_run", "progressive_last_session", "progressive_rescue_reason", "mastered_at", "review_count", "difficulty", "ease", "interval", "stage", "guided_attempts", "guided_last_answer_at", "guided_success_at", "guided_full_recall_at", "explicit_unknown_at", "full_recall_at", "choiceForward", "choiceReverse", "writtenRecall"];
const PROGRESS_DATE_STATE_FIELDS = new Set(["next_due", "word_next_due", "article_next_due", "article_last_seen", "last_seen", "last_correct", "last_wrong", "first_seen", "mastered_at", "guided_last_answer_at", "guided_success_at", "guided_full_recall_at", "explicit_unknown_at", "full_recall_at"]);
const PROGRESS_DEVICE_KEY = "ld-progress-device-v1";
const PROGRESS_PEERS_KEY = "ld-progress-peer-cursors-v1";
const QR_JSQR_CACHE_KEY = "ld-jsqr-source-v1";
const QR_JSQR_LOCAL = "vendor/jsqr.js";
const QR_JSQR_REMOTE = "https://raw.githubusercontent.com/cozmo/jsQR/8e6a036beafa7053dd44b1b76ac578d22b1b3311/dist/jsQR.js";
const QR_JSQR_GIT_BLOB = "99ea9df26907009e5553233ffe03c529c1521739";
const QR_WIRE_FORMAT = "LanguageDeckDelta";
const QR_WIRE_VERSION = 1;
const QR_WIRE_TIME_FIELDS = new Set(["next_due", "word_next_due", "article_next_due", "article_last_seen", "last_seen", "last_correct", "last_wrong", "first_seen", "mastered_at", "guided_last_answer_at", "guided_success_at", "guided_full_recall_at", "explicit_unknown_at", "full_recall_at"]);
const LIVE_SYNC_SIGNAL_PREFIX = "LDS1";
const LIVE_SYNC_CHUNK = 16384;
const LIVE_SYNC_PROTOCOL = 1;
const LIVE_SYNC_DEBOUNCE_MS = 1800;
const LIVE_SYNC_MIN_SEND_MS = 4000;
const LIVE_SYNC_HEARTBEAT_MS = 12000;
const LIVE_SYNC_CURSOR_OVERLAP_MS = 1500;
const PHONE_MATCH_DEFAULT_MARKER = "ld-match-phone-default-v4.4.2";
