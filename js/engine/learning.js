const DAY=86400000;
export const track=reverse=>reverse?'choiceReverse':'choiceForward';
export const channels=['choiceForward','choiceReverse','writtenRecall'];

export function answer(old,correct,now=Date.now()){
  const days=correct ? (old?.days||0)+Number(!old?.days || now-old.credit>=DAY) : 0;
  const credit=days===0?0:days===old?.days?old.credit:now;
  const interval=[0,1,3,7,14,30][Math.min(5,days)];
  return {at:now,credit,days,wrong:(old?.wrong||0)+Number(!correct),
    seen:(old?.seen||0)+1,first:old?.first||now,
    due:correct?credit+interval*DAY:now+5*60000};
}
export function mastered(record){return record?.days>=2}
export function summary(rows,now=Date.now()){
  let seen=0,recent=0,forward=0,reverse=0,written=0;
  for(const r of rows){
    if(r.times_seen||r.last_seen||r.full_recall_at||channels.some(k=>r[k]?.seen))seen++;
    if(channels.some(k=>r[k]?.at>=now-30*DAY))recent++;
    if(mastered(r.choiceForward))forward++;
    if(mastered(r.choiceReverse))reverse++;
    if(mastered(r.writtenRecall))written++;
  }
  return {total:rows.length,seen,recent,forward,reverse,written};
}

export function choiceProgress(rows,reverse,now=Date.now()){
  const key=track(reverse),total=rows.length;
  let stable=0,learning=0,due=0;
  for(const row of rows){
    const x=row[key];
    if(!x)continue;
    if(mastered(x))stable++;else learning++;
    if(x.due<=now)due++;
  }
  const percent=total?Math.round(100*stable/total):0;
  return {total,new:total-stable-learning,learning,stable,mastered:stable,due,percent,depthPercent:percent,recall:0,met:0,learned:0,is_complete:total>0&&stable/total>=.85};
}

// Weighted rounds: due lapses, reviews, new, and occasional early checks.
// Each card appears once per batch. Short retries are managed separately.
export function plan(entries,reverse,now=Date.now()){
  const key=track(reverse),bins=[[],[],[],[]];
  for(const e of entries){
    const x=e.row[key];
    const group=x?(x.due>now?3:x.days===0?0:1):
      e.row.times_seen>0?(e.row.streak>=5?3:e.row.times_wrong>0&&!e.row.streak?0:1):2;
    bins[group].push(e);
  }
  for(const bin of bins)bin.sort((a,b)=>(b.row[key]?.due??Infinity)-(a.row[key]?.due??Infinity));
  const order=[0,1,2,0,1,2,0,1,3,0,1,2,0,1,2,0,1,2,0,3];
  const out=[];
  for(const i of order){
    const e=bins[i].pop()||bins[0].pop()||bins[1].pop()||bins[2].pop()||bins[3].pop();
    if(e)out.push(e);
  }
  return out;
}
