export { APP_BUILD, LANG, retiredDecks };

const retiredDecks = new Set(["Grammar Sentences — Learning", "Sentence Patterns", "Der Mann im Nebel", "Der Brief ohne Namen", "Die Tür im Hof", "Ein Skandal · Teil 1 · Wörter", "Ein Skandal · Teil 1 · Sätze", "Ein Skandal · Teil 2 · Wörter", "Ein Skandal · Teil 2 · Sätze", "Ein Skandal · Teil 3 · Wörter", "Ein Skandal · Teil 3 · Sätze", "Ein Skandal Extended · Teil 1", "Ein Skandal Extended · Teil 1 · Wörter", "Ein Skandal Extended · Teil 1 · Sätze", "Ein Skandal Extended · Teil 2", "Ein Skandal Extended · Teil 2 · Wörter", "Ein Skandal Extended · Teil 2 · Sätze", "Ein Skandal Extended · Teil 3", "Ein Skandal Extended · Teil 3 · Wörter", "Ein Skandal Extended · Teil 3 · Sätze"]);
const APP_BUILD = "5.2.0";
const REQUESTED_LANG = (new URLSearchParams(location.search).get('lang') || localStorage.getItem('ld-active-language') || 'de').toLowerCase();
const LANG = /^[a-z]{2,3}$/.test(REQUESTED_LANG) ? REQUESTED_LANG : 'de';
