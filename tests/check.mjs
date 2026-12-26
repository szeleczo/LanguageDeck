import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const read=f=>fs.readFileSync(f,'utf8'),json=f=>JSON.parse(read(f));
const html=read('index.html'),ids=new Map(),storage=new Map();
class Element {
 get lastElementChild(){return this.children.at(-1)}
 after(){}before(){}prepend(){}
 get textContent(){return this.txt} set textContent(t){this.txt=t}
 constructor(id){this.id=id;this.dataset={};this.style={setProperty(){},removeProperty(){}};this.children=[];this.options=this.children;const c=new Set();this.classList={add:(...args)=>args.forEach(k=>c.add(k)),remove:(...args)=>args.forEach(k=>c.delete(k)),toggle:(x,y)=>y?c.add(x):c.delete(x),contains:k=>c.has(k)};this.value='';this.textContent='';this.parentElement=this}
 set innerHTML(v){this.children.length=0;this.html=v;scan(v)}
 get innerHTML(){return this.html||''}
 getBoundingClientRect(){return {width:340,height:50,top:0,bottom:50}}
 appendChild(e){this.children.push(e);if(e.id)ids.set(e.id,e);return e}
 append(...args){args.forEach(e=>this.appendChild(e))}
 replaceChildren(...args){this.children.length=0;this.append(...args)}
 closest(){return this}querySelector(){return new Element()} querySelectorAll(){return []}
 insertBefore(e){this.appendChild(e)} addEventListener(){} removeEventListener(){} focus(){}blur(){}setAttribute(){}removeAttribute(){}scrollIntoView(){}remove(){}contains(){return false}
}
function scan(s){for(let [,id] of s.matchAll(/\bid="([^"]+)"/g))if(!ids.has(id))ids.set(id,new Element(id))}
scan(html);
const doc=new Element();Object.assign(doc,{documentElement:new Element(),body:new Element(),createElement:()=>new Element(),createDocumentFragment:()=>new Element(),getElementById:id=>ids.get(id)||null});
Object.assign(globalThis,{window:globalThis,location:new URL('https://localhost/LanguageDeck/'),localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},document:doc,Node:Element,HTMLElement:Element,screen:{},innerWidth:390,innerHeight:820,addEventListener(){},removeEventListener(){},dispatchEvent(){},requestAnimationFrame:()=>1,cancelAnimationFrame(){},matchMedia:()=>({matches:false,addEventListener(){}}),MutationObserver:class{observe(){}disconnect(){}},fetch:async url=>new Response(read(String(url).split('?')[0]))});
const shell=vm.runInNewContext(read('sw.js')+'\nAPP_SHELL',{self:{addEventListener(){}}});
for(let f of shell)assert(fs.existsSync(f),f);
assert(!shell.some(x=>/\/(grammar|texts|stories|courses)\//.test(x)));
const initialDB=(await import('../js/core/database.js')).DB;
initialDB.getAll=async()=>[];
await import('../js/app.js');
await new Promise(r=>setTimeout(r,30));
assert(ids.get('practiceLibrary').innerHTML.includes('Word Recognition'));
const {DB}=await import('../js/core/database.js'),{runtime}=await import('../js/core/state.js');
const tables={word_pairs:[],sentence_pairs:[],reading_items:[],reading_patterns:[],reading_units:[]};
Object.assign(DB,{open:async()=>{},getAllRecords:async t=>structuredClone(tables[t]),getAll:async(t,d,s)=>tables[t].filter(r=>r.deck===d&&(s==='__all__'||s===r.set_name)),getById:async(t,id)=>structuredClone(tables[t].find(x=>x.id===id)),getSets:async(t,d)=>[...new Set(tables[t].filter(x=>x.deck===d).map(x=>x.set_name))].map(set_name=>({set_name})),deleteWhere:async()=>0,bulkInsert:async(t,rows)=>rows.forEach(row=>tables[t].push({...row,id:tables[t].length+1})),update:async(t,r)=>{tables[t][r.id-1]=structuredClone(r)}});
let count=0;
for(let language of ['de','it'])for(let pkg of json('decks/'+language+'/manifest.json').catalogPackages)for(let a of pkg.actions){
 const {startCatalogIntegrated}=await import('../js/ui/shell.js');await startCatalogIntegrated({...a,language});const q=LanguageDeckPractice.snapshot();assert.equal(q.mode,a.mode);assert.equal(q.deck??q.language,language);
 if(a.variant==='recognition'){assert.equal(runtime.recognitionSession.current.options.length,4);assert(runtime.recognitionSession.current.prompt)}
 await ids.get('practiceBackBtn').onclick(); count++;
}
console.log(count,'catalog launches OK');
const {answer,summary,plan,choiceProgress}=await import('../js/engine/learning.js');
const now=Date.now(),day=86400000;
const once=answer(null,true,now-day);
const twice=answer(once,true,now);
assert.equal(answer(once,true,now-1).days,1);
assert.equal(twice.days,2);assert.equal(answer(twice,false).days,0);
const samples=[{choiceForward:twice},{choiceReverse:twice},{writtenRecall:twice},{streak:8,times_seen:12}];
assert.deepEqual(summary(samples,now),{seen:4,total:4,forward:1,reverse:1,written:1,recent:3});
assert.equal(choiceProgress(samples,true).stable,1);
const inputs=Array.from({length:80},(_,i)=>({row:{id:i,choiceForward:[answer(null,false,now-day),once,null,twice][i%4]}}));
let planned=plan(inputs,false,now);assert.equal(new Set(planned).size,20);
assert.deepEqual([0,1,2,3].map(i=>planned.filter(e=>e.row.id%4===i).length),[7,6,5,2]);
const {recordProgressiveAnswer,buildProgressiveChallenge}=await import('../js/engine/recall.js');
const {syncWordRowsWithGlobal}=await import('../js/core/lexicon.js');
const {applyProgressSyncState,applyPendingProgressTransfers}=await import('../js/core/progress.js');
const {createDeltaWire,stateFromDeltaWire}=LanguageDeckPractice.liveSyncDiagnostics;
runtime.currentDeck='de';runtime.currentGame='words';runtime.wordMode='progressive';
for(const word of ['zustimmen','sterben','glauben']){
 const m=buildProgressiveChallenge(word,{times_seen:5,progressive_level:3,progressive_assist_next:true});
 assert(m.missing.length>1,word);
}
DB.getRecord=async(t,k)=>tables[t].find(x=>x.key===k);
DB.putRecord=async(t,r)=>{tables[t]=tables[t].filter(x=>x.key!==r.key).concat(r)};
runtime.gateEnabled=true;runtime.newItemOrder='csv';runtime.recognitionDirection='english_to_target';
const previousSettings=storage.get('languagedeck_settings_v1');
await ids.get('smartStart').onclick();
assert.equal(runtime.currentSetName,'__all__');assert.equal(runtime.gateEnabled,false);
assert.equal(runtime.recognitionDirection,'target_to_english');
let session=runtime.recognitionSession;
assert(session.prompts.length>2900);
const clicked=session.current.entry.row;
await ids.get('recognitionOptions').children[session.current.options.findIndex(x=>!x.correct)].onclick();
assert.equal(runtime.practiceWriteErrors,0);assert.equal(clicked.choiceForward.wrong,1);
assert.equal(clicked.choiceReverse,undefined);assert.equal(clicked.writtenRecall,undefined);
assert.equal(session.retries.length,1);
const {updatePracticeShell}=await import('../js/ui/shell.js');
const snapshot=LanguageDeckPractice.snapshot();
updatePracticeShell(snapshot);
assert.equal(ids.get('practiceStudyTitle').textContent,'Word Recognition');
assert.equal(ids.get('roundMeter').hidden,false);
assert.equal(ids.get('roundCells').children.length,20);
assert.equal(ids.get('roundCells').children[0].className,'miss');
assert.equal((await LanguageDeckPractice.dataCheck()).progress.learning,1);
let roundtrip=stateFromDeltaWire(await createDeltaWire());
assert(roundtrip.practice.some(i=>i.state.choiceForward?.wrong===1));
const {nextRecognitionQuestion,recognitionSurfaceAvailable}=await import('../js/practice/choices.js');
ids.get('progressDialog').open=true;
assert.equal(recognitionSurfaceAvailable(),false);
ids.get('progressDialog').open=false;
for(let i=2;i<=21;i++){
 nextRecognitionQuestion(session);
 await ids.get('recognitionOptions').children[session.current.options.findIndex(x=>x.correct)].onclick();
 updatePracticeShell(LanguageDeckPractice.snapshot());
 assert.equal(ids.get('roundCount').textContent,((i-1)%20+1)+' / 20');
 assert.equal(ids.get('roundName').textContent,'Smart · Round '+Math.ceil(i/20));
 if(i===4){
  assert.equal(session.round[3],'recovered');
  assert.equal(session.pendingMistakes.size,0);
 }
 if(i===20)assert.equal(ids.get('roundHint').textContent,'Round complete');
}
assert.equal(ids.get('roundCells').children[1].className,'next');
assert.equal(ids.get('roundResult').textContent,'1 correct');
assert.match(ids.get('progressBreakdown').innerHTML,/20 \/ 21/);
updatePracticeShell({...snapshot,wordMode:'typing'});
assert.equal(ids.get('roundMeter').hidden,true);
await ids.get('practiceBackBtn').onclick();
assert.equal(runtime.gateEnabled,true);assert.equal(runtime.newItemOrder,'csv');
assert.equal(runtime.recognitionDirection,'english_to_target');
assert.equal(storage.get('languagedeck_settings_v1'),previousSettings);
console.log('Smart launch, persistence, independent tracks, sync and weighted batch OK');
tables.reading_items=[];
runtime.wordMode='progressive';
const row={id:1,deck:'de',set_name:'Test',target:'sterben',english:'to die',lexeme_id:'test1',progressive_level:4,streak:5,times_seen:6,times_correct:5};
tables.word_pairs=[row];tables.sentence_pairs=[];
let missed=await recordProgressiveAnswer('word_pairs',1,false,'normal');
assert.equal(missed.progressive_level,3);assert.equal(missed.streak,2);
tables.reading_items[0].activeRecallStrength=5;
await syncWordRowsWithGlobal([missed]);assert.equal(missed.streak,2);assert.equal(missed.progressive_level,3);
tables.word_pairs[0].last_seen='2026-12-01T10:00:00.789Z';tables.word_pairs[0].full_recall_at=1796119200123;
let delta=stateFromDeltaWire(await createDeltaWire());let item=delta.practice[0];
assert.equal(item.setName,'Test');assert.equal(item.state.last_seen,tables.word_pairs[0].last_seen);
const send=practice=>applyProgressSyncState({practice,shared:{},local:{}});
await send([{...item,setName:'missing'}]);assert.equal((await send([])).pending,1);
tables.word_pairs.push({...row,id:2,set_name:'missing'});
assert.equal((await applyPendingProgressTransfers()).pending,0);
assert.equal(tables.word_pairs[1].full_recall_at,1796119200123);
runtime.currentSentence={id:1,streak:23};
await send([{...item,state:{last_seen:'2026-12-02T00:00:00Z',streak:7}}]);
assert.equal(tables.word_pairs[0].streak,7);assert.equal(runtime.currentSentence.streak,23);
assert.equal((await send([{...item,setName:'',target:'',english:''}])).pending,1);
assert.equal(tables.word_pairs[0].streak,7);
const {recordAnswer}=await import('../js/engine/queue.js');
await recordAnswer('word_pairs',1,true,'normal',{fullAttempt:true,independent:false});
assert.equal(tables.word_pairs[0].writtenRecall,undefined);
await recordAnswer('word_pairs',1,true,'normal',{fullAttempt:true,independent:true});
assert.equal(tables.word_pairs[0].writtenRecall.days,1);
const {makeBackup}=await import('../js/core/backup.js');const backup=await makeBackup();assert.equal(backup.stores.word_pairs.length,2);
console.log('Adaptive masks, lapse, sync pending, ambiguity, milliseconds and separate IDs OK');
