import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const handlers={},scope='https://localhost/LanguageDeck/',stored=new Map(),deleted=[];
const cache={
 async addAll(paths){for(const f of paths) stored.set(new URL(f,scope).href,fs.readFileSync(f==='./'?'index.html':f))},
 async match(req){return stored.get(req.url||req)}
};
vm.runInNewContext(fs.readFileSync('sw.js','utf8'),{
 self:{registration:{scope},location:new URL(scope),clients:{claim(){}},addEventListener:(k,fn)=>handlers[k]=fn,skipWaiting(){}},
 caches:{open:async()=>cache,keys:async()=>['foreign','languagedeck-4-5-26','languagedeck-5.2.2'],delete:async k=>deleted.push(k)},
 fetch:async()=>{throw Error('offline')},URL,Response,Promise
});
for(const k of ['install','activate'])await new Promise((ok,fail)=>handlers[k]({waitUntil:p=>p.then(ok,fail)}));
assert.deepEqual(deleted,['languagedeck-4-5-26']);
async function get(path,mode='cors'){
 const request={url:new URL(path,scope).href,method:'GET',mode};
 return new Promise((ok,fail)=>handlers.fetch({request,respondWith:p=>p.then(ok,fail),waitUntil:p=>p.catch(fail)}));
}
const expected=fs.readdirSync('js',{recursive:true}).filter(f=>f.endsWith('.js')).map(f=>'js/'+f);
for(const f of new Set([...expected,...[...stored.keys()].filter(f=>f!==scope).map(f=>f.slice(scope.length))])){
 assert.deepEqual(await get(f+'?v=5.2.2'),fs.readFileSync(f),f);
}
assert.deepEqual(await get('./?lang=de','navigate'),fs.readFileSync('index.html'));
console.log('Offline cache simulation OK:',stored.size,'URLs');

