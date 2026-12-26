import {DB} from '../core/database.js';
import {summary} from '../engine/learning.js';
import {LANG} from '../config.js';
import {$} from './elements.js';

let revision=0;
export async function refreshProgress(){
  const request=++revision, box=$('wordProgress');
  if(!box)return;
  try {
    const rows=await DB.getAll('word_pairs',LANG,'__all__');
    if(request!==revision)return;
    const s=summary(rows),code=LANG.toUpperCase();
    if(!s.total){box.textContent='Start a word deck to see your progress.';return}
    const metrics=[['Seen',s.seen],[code+' → EN',s.forward],['EN → '+code,s.reverse],['Written',s.written]];
    box.innerHTML='<div class="ld-metrics">'+metrics.map(([label,count])=>
      '<div><b>'+count+'</b>'+label+'<progress max="'+s.total+'" value="'+count+'"></progress></div>'
    ).join('')+'</div><details><summary>'+s.total+' installed word cards · '+s.recent+' active in 30 days</summary>'+
    '<p>Each direction and unaided full spelling count separately after two correct answers at least 24 hours apart. A miss restarts that track. Seen includes earlier recorded attempts. The three tracks and recent activity start in 5.2. Different decks may contain the same word.</p></details>';
  }catch(e){box.textContent='Progress unavailable. Your stored data was not reset.';console.error(e)}
}
