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
    const metrics=[['Seen',s.seen],[code+' → EN',s.forward],['EN → '+code,s.reverse],['Written from memory',s.written]];
    box.innerHTML='<div class="vocabHeading"><strong>Vocabulary</strong><span>'+s.total+' cards</span></div>'+metrics.map(([label,count])=>
      '<div class="vocabLine"><span>'+label+'</span><progress aria-label="'+label+' cards" max="'+s.total+'" value="'+count+'"></progress><b>'+count+'</b></div>'
    ).join('')+'<details><summary>'+s.recent+' active in 30 days · How it works</summary>'+
    '<p>Each direction and unaided full spelling count separately after two correct answers at least 24 hours apart. A miss restarts that track. Seen includes earlier recorded attempts. The three tracks and recent activity start in 5.2. Different decks may contain the same word.</p></details>';
  }catch(e){box.textContent='Progress unavailable. Your stored data was not reset.';console.error(e)}
}

export function renderRound(detail,session,smart){
  const marks=session?.round||[], done=marks.length;
  const n=Math.max(1,Math.ceil((session?.answered||0)/20));
  const ok=marks.filter(x=>x!=='miss').length;
  const p=detail.progress||{}, total=p.total||0, stable=p.stable||0;
  const seen=Math.max(0,total-(p.new||0));
  const scope=detail.gateEnabled?'Gate '+(1+(detail.gateIndex||0)):smart?'All decks':'Deck';
  const name=(smart?'Smart · ':'')+'Round '+n;
  const left=20-done;
  $('roundName').textContent=name;
  $('roundCount').textContent=done+' / 20';
  $('roundResult').textContent=ok+' correct';
  const cells=$('roundCells');
  if(cells.children.length!==20){
    cells.replaceChildren(...Array.from({length:20},()=>document.createElement('i')));
  }
  for(let i=0;i<20;i++)cells.children[i].className=marks[i]||(i===done?'next':'');
  const hint=!left?'Round complete':marks.at(-1)==='recovered'?'Got it this time':left+' left';
  $('roundHint').textContent=hint;
  $('roundStable').textContent=stable+' / '+total+' stable';
  $('roundMeter').setAttribute('aria-label',name+', '+done+' answers, '+ok+' correct. '+hint+'. '+stable+' of '+total+' stable. Open progress details.');
  const hits=detail.scoreOk||0, misses=detail.scoreKo||0, count=hits+misses;
  const target=Math.ceil(total*.85);
  const direction=detail.recognitionDirection==='english_to_target'?'EN → '+LANG.toUpperCase():LANG.toUpperCase()+' → EN';
  const milestone=detail.gateEnabled && total && detail.gateIndex+1<detail.totalGates
    ? (stable>=target?'Next gate target reached.':(target-stable)+' more stable cards to reach the 85% gate target.'):'';
  const line=(label,num)=>'<div class="breakLine"><span>'+label+'</span><b>'+num+'</b></div>';
  $('progressBreakdown').innerHTML=
    '<h3>'+name+' · '+done+'/20</h3>'+
    line('<i class="hit"></i>Correct · regular',ok-marks.filter(x=>x==='recovered').length)+
    line('<i class="recovered"></i>Correct after a miss',marks.filter(x=>x==='recovered').length)+
    line('<i class="miss"></i>Missed',done-ok)+
    '<h3>This session</h3>'+line('Correct',hits+' / '+count+(count?' · '+Math.round(100*hits/count)+'%':''))+
    line('Missed answers',misses)+line('Unresolved cards · both directions',session?.pendingMistakes.size||0)+
    '<p>Green marks the first success after a miss on the same card in the same direction. Every attempt counts. A later success keeps the original miss visible.</p>'+
    '<h3>'+scope+' · '+direction+'</h3>'+
    '<progress aria-label="Stable recognition" max="'+(total||1)+'" value="'+stable+'"></progress>'+
    line('Stable',stable+' / '+total)+line('In practice',Math.max(0,seen-stable))+line('Not tried yet',total-seen)+
    '<p>'+milestone+' Stable means two correct answers at least 24 hours apart without a miss in this direction. Spelling is measured separately.</p>';
}
