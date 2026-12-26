import assert from 'node:assert/strict';
globalThis.location={search:''};globalThis.localStorage={getItem:()=>null};
const {DB}=await import('../js/core/database.js');
const req=result=>{let r={result};setImmediate(()=>r.onsuccess());return r};
const db={transaction:()=>({objectStore:table=>({indexNames:{contains:()=>false},
 getAll:()=>req([{id:1,deck:'de',target:table,set_name:'Core 3000'},{id:2,deck:'de',set_name:'Grammar Lab · A'},{id:3,deck:'de',set_name:'Course · B'}]),
 put:r=>req(r.id)
})})};
globalThis.indexedDB={open(name,v){assert.equal(name,'languagedeck');assert.equal(v,3);return req(db)}};
const words=await DB.getAll('word_pairs','de','__all__'),sentences=await DB.getAll('sentence_pairs','de','__all__');
assert.equal(words.length,1);assert.equal(sentences.length,1);
assert.equal((await DB.getAllRecords('word_pairs')).length,3);
await DB.update('word_pairs',{...words[0],streak:3});
assert.equal(words[0].streak,3);assert.equal(sentences[0].target,'sentence_pairs');assert.equal(sentences[0].streak,undefined);
console.log('v3 storage adapter, hidden decks and isolated caches OK');
