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

import {track,mastered} from '../engine/learning.js';
import {GATE_MASTERY_STREAK} from '../core/constants.js';

// Count each installed row once. A gate is never the denominator here.
export function deckOverview(rows,recognition,reverse){
  let seen=0,solid=0,written=0;
  for(const row of rows){
    const value=row[track(reverse)];
    const passed=recognition?mastered(value):row.streak>=GATE_MASTERY_STREAK;
    if(passed)solid++;
    if(passed || (recognition ? value?.seen>0 : row.times_seen>0 || row.next_due!=null))seen++;
    if(mastered(row.writtenRecall))written++;
  }
  return {total:rows.length,seen,solid,written,recognition,reverse};
}

export function renderRound(detail,session,smart){
  const p=detail.progress||{}, data=p.overall;
  const {seen=0,total=0,solid=0,recognition=false,written=0}=data||{};
  const scope=smart||detail.setName==='All decks'?'All decks':'Full deck';
  const label=recognition?'stable':'passed';
  const percent=total?100*seen/total:0;
  const pct=!total?'—':seen===total?'100%':!seen?'0%':percent<1?'<1%':percent>99?'>99%':Math.round(percent)+'%';
  $('deckScope').textContent=scope;
  $('deckFraction').textContent=data?seen+' / '+total+' tried':'Loading…';
  $('deckPct').textContent=pct;
  $('deckSeen').style.width=percent+'%';
  $('deckStrong').style.width=(seen?solid/seen*100:0)+'%';
  $('deckSolid').textContent=solid+' '+label;
  $('deckLearning').textContent=(seen-solid)+' learning';
  $('deckLeft').textContent=(total-seen)+' new';
  $('roundMeter').setAttribute('aria-label',scope+': '+seen+' of '+total+' tried, '+solid+' '+label+', '+(total-seen)+' new. Show progress details.');
  const hits=detail.scoreOk||0, misses=detail.scoreKo||0, count=hits+misses;
  const line=(label,num)=>'<div class="breakLine"><span>'+label+'</span><b>'+num+'</b></div>';
  $('progressTitle').textContent=scope+' · '+pct+' tried';
  $('progressBreakdown').innerHTML=
    '<h3>'+ (recognition?'Recognition · current direction':'Recall · shared across exercises')+'</h3>'+
    line('Cards tried',seen+' / '+total)+
    line(recognition?'Stable':'Passed',solid)+line('Learning',seen-solid)+line('Not tried yet',total-seen)+
    '<p>'+(recognition?'Stable means two correct answers at least 24 hours apart without a miss in this direction.':'Passed means a streak of at least '+GATE_MASTERY_STREAK+'. Match, typing and other recall exercises share this history.')+
    ' Repeating a card does not increase coverage.</p>'+
    (detail.mode==='words'?line('Written from memory',written+' / '+total)+'<p>Two unaided spelling successes at least 24 hours apart without a miss.</p>':'')+
    (detail.gateEnabled?'<h3>Current gate · '+(detail.gateIndex+1)+' / '+detail.totalGates+'</h3>'+
     line(p.gateRecognition?'Stable':'Passed',p.mastered+' / '+p.total)+
     (p.total && detail.gateIndex+1<detail.totalGates?'<p>'+(p.is_complete?'85% target reached.':(Math.ceil(p.total*.85)-p.mastered)+' more to reach the 85% gate target.')+'</p>':''):'')+
    '<h3>This session</h3>'+line('Correct',hits+' / '+count+(count?' · '+Math.round(100*hits/count)+'%':''))+line('Missed answers',misses);
  const s=recognition?session:null;
  const missed=s?s.missed.size:detail.recallMissed||0;
  const pending=s?s.pendingMistakes.size:detail.recallPending||0;
  const done=s?s.done:detail.recallCorrect||0;
  const target=s?s.batchSize:Math.min(total||10,Math.max(10,Math.ceil(done/10)*10));
  const goal=(s?'Round '+s.batch:'Goal')+' · '+done+'/'+target;
  const repair=missed?(missed-pending)+'/'+missed+' recovered':hits+' correct';
  $('sessionGoal').textContent=goal;
  $('sessionRepair').textContent=repair;
  $('goalFill').style.width=(target?Math.min(100,100*done/target):0)+'%';
  $('roundMeter').setAttribute('aria-label',scope+': '+seen+' of '+total+' tried, '+solid+' '+label+'. '+goal+', '+repair+'. Show details.');
  $('progressBreakdown').innerHTML+=line(s?'Planned cards':'Distinct cards correct',done+' / '+target)+
    line('Recovered after a miss',missed-pending+' / '+missed)+line('Still to correct',pending)+
    '<p>'+(s?'Retries do not advance the round. Each card and direction counts once for recovery.':'The goal advances in tens of different cards answered correctly this session.')+' Recovered means the most recent attempt was correct.</p>';
}
