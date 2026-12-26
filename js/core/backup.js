import {DB} from './database.js';
import {APP_BUILD} from '../config.js';

export async function makeBackup(){
  await window.LanguageDeckPractice.flush();
  const names=['word_pairs','sentence_pairs','reading_items','reading_patterns','reading_units'];
  const stores=Object.fromEntries(await Promise.all(names.map(async name=>[name,await DB.getAllRecords(name)])));
  const settings={};
  for(let i=0;i<localStorage.length;i++){
    const key=localStorage.key(i);
    if(/^(?:languagedeck_|ld-(?:progress-pending|active-|story-|chapter-study-|prep-session-|adaptive-|learning-))/.test(key))
      settings[key]=localStorage.getItem(key);
  }
  return {format:'LanguageDeck-local-snapshot',version:1,build:APP_BUILD,createdAt:new Date().toISOString(),stores,settings};
}
export async function downloadBackup(){
  const data=await makeBackup();
  const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;
  link.download='LanguageDeck-progress-'+data.createdAt.slice(0,10)+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
