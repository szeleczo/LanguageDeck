# LanguageDeck 5.3.0 – Practice progress

Full-deck coverage, separate gate target, recognition rounds and session recovery. Tap the meter for detail.

# LanguageDeck 5.2.2 – Progress

One mark per answer, grouped by five. Blue: correct. Amber: missed. Green: a previously missed card answered correctly in the same direction during this session. Tap to inspect the round, session and long-term progress. No database changes.

# LanguageDeck 5.2.1 – Word Recognition

The top meter counts all answers in groups of 20, including retries. Tap to see coverage for the current gate or deck in the selected direction. Session scores span rounds. The stable threshold and schedule are unchanged.

## LanguageDeck 5.2.0 – Practice

A csomag a 4.5.26 webalkalmazásból készült. A korábbi offline fájllista szerinti alkalmazás külön ZIP-ben található; nem Git-előzmény és nem személyes mentés.

A Practice az új nyitóoldal. A régi #course és #book link is ide érkezik. A történetek, a hozzájuk tartozó olvasási Library és a Grammar tanfolyamok nincsenek az aktív kínálatban. A korábbi adatok és a megosztott szókincs tárolói megmaradnak. A Match, gépelés, Adaptive, 4 Choices, mondatépítés és a saját CSV-k kezelése megmaradt.

Az 5.1-es Words / 4 Choices motor Smart shuffle esetén a kiválasztott halmazon belül dolgozik. Táblázatsorrendben nem rendezi át a kérdéseket. A külön Smart Practice a Core 3000 és az adott nyelv valamennyi telepített szópaklijából kérdez angol jelentést, Gate nélkül. A választási lehetőségek nehézsége nem változott. A húszas adagok célja 7 hibás, 6 ismétlő, 5 új és 2 ellenőrző kártya, a rendelkezésre álló anyaghoz igazítva. Rövid hibajavító ismétlés külön jár. Az ütemezés nem zárja ki a még nem esedékes szavakat.

Az 5.2-es számlálók a ténylegesen telepített szókártyákra vonatkoznak, nem egyedi szótári alakokra. A két felismerési irány és a teljes, segítség nélküli gépelés külön mérőszám. Két jó válasz között legalább 24 óra szükséges, hiba után csak az érintett számláló sorozata indul újra. A 30 napos aktivitás az új csatornákban megválaszolt különböző kártyákat számolja. A korábbi adatokból nem állítunk elő utólag irány szerinti eredményt. Két eszközön az új mérőszámokhoz mindkettőt frissítsd; azonos csatornán a legfrissebb állapot nyer.

A meglévő tanulási adatokhoz ugyanaz a böngészőprofil és webes eredet kell. Ne töröld a webhelyadatokat. Frissítés előtt készíts böngészőprofil-mentést. Az 5.0 beállításaiban a Save local backup a készülék öt adatbázistábláját és kapcsolódó beállításait JSON-ba menti. Tartsd privát helyen, ne kerüljön a GitHubra. Ez archiválás, nincs automatikus JSON-visszatöltő felület.

## Frissítés

Tiszta, helyi 4.5.26 Git-másolatban futtasd a külső PowerShell-fájlt a github-update ZIP-pel. Node.js 22.18+ vagy 24 és Git szükséges. A telepítő ellenőrzi a forrást, ideiglenes másolaton tesztel, külön helyi ágat készít, majd csak az azonosított alkalmazásfájlokat változtatja meg. Nem commitol és nem pushol. Nézd át a git status eredményét, különösen az új fájlokat és az archivált paklik törléseit. Más, az alkalmazás fájllistáján kívüli repófájlok megmaradnak.

## Ellenőrzés

A teljes csomag gyökeréből: node tests/check.mjs, node tests/storage.mjs, node tests/offline.mjs.
A tesztek szimulált DOM-ot, adattárat és gyorsítótárat használnak. A helyi ellenőrzéshez HTTP-szerver kell (például python -m http.server 8000), nem file://. Tesztprofilban a régi változattal kezdj, gyakorolj, majd ugyanazon a címen cseréld a kiszolgált fájlokat az új kiadásra. Zárd be és nyisd újra az oldalt. Ellenőrizd a korábbi haladást, a Gate kapcsolót, a szó- és mondatmódokat, a helyi exportot és hálózat nélkül az újranyitást. A QR-szinkront két tesztprofillal próbáld ki. Élesítés előtt ezeket valódi böngészőben is ellenőrizd.

## Szerkezet

Az index.html tartalmazza a felület vázát. js/app.js indít és eseményeket köt, js/core az adattárolás és szinkron, js/engine az ütemezés és felidézés, js/practice a feladatok és js/ui a vezérlők helye. A közös munkamenet állapota a js/core/state.js modulban van. A régebbi adatokhoz szükséges mezők és egyes kompatibilitási ágak megmaradtak. A service worker fájllistáját új moduloknál frissíteni kell. Nincs fordítási lépés.
