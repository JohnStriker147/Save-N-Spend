const pad2=n=>String(n).padStart(2,'0');
const todayISO=()=>{const d=new Date();return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate())};
let TODAY=todayISO();const MAXD=365;
const monthName=()=>new Date(TODAY+'T00:00:00').toLocaleDateString('en-IN',{month:'long'});
const monthH=()=>{const d=new Date(TODAY+'T00:00:00');return new Date(d.getFullYear(),d.getMonth()+1,0).getDate()-d.getDate()}; /* days left in this month */
const CATS=['Food','Transport','Shopping','Fun','Health','Bills'];
const GOAL_TYPES=['Personal','Appliance','Vacation','Emergency','Other'];
const LS_KEY='savenspend.v1';
const blank=()=>({v:1,onboarded:false,created:TODAY,seq:100,auth:null,profile:{name:'',mobile:'',upi:''},accounts:[],goals:[],bills:[],tx:[],income:[],notes:{},inbox:[],recon:{},
  settings:{upiApp:'any',smsConsent:false,reconTime:'21:00',remind:false},burnMode:'auto',burnManual:0,incomeOn:false});
let storageOk=true;
const primaryAcct=s=>(s||state).accounts.find(a=>a.primary)||(s||state).accounts[0];
function bindBalance(s){Object.defineProperty(s,'balance',{configurable:true,enumerable:false,get(){return s.accounts.reduce((t,a)=>t+(+a.balance||0),0)},set(v){const d=v-s.balance,a=primaryAcct(s);if(a)a.balance+=d}});return s}
function load(){
  try{const raw=localStorage.getItem(LS_KEY);if(raw){const s=JSON.parse(raw);if(s&&s.v===1){const b=blank();return bindBalance({...b,...s,settings:{...b.settings,...(s.settings||{})}})}}}catch(e){storageOk=false}
  return bindBalance(blank());
}
let state=load();
function save(){try{state.seq=nextId;localStorage.setItem(LS_KEY,JSON.stringify(state))}catch(e){if(storageOk){storageOk=false;toast('This browser cannot save data. Changes will be lost when you close the app.')}}}
const ui={openRow:null,editBill:null,editGoal:null,releaseGoal:null,topGoal:null,dragged:false,scan:null,tab:'home',filter:'All',payBill:null,reserveForm:false,billType:'bill',acc:{hist:false,rec:false},hMonth:+TODAY.slice(5,7)-1,hYear:+TODAY.slice(0,4),hMonOpen:false,hYrOpen:false,hView:'line',noteTx:null,recPeriod:'year',recTypes:[],recPerOpen:false,recTypeOpen:false,revealed:false,flipped:false,timer:null,goalForm:false,billForm:false,rm:null,lastFocus:null};
const normRep=x=>{if(typeof x.repeat==='string'){if(x.repeat==='monthly'){x.every=1;x.unit='month'}else{x.every=0;x.unit='month'}x.times=null;delete x.repeat}};
let nextId=state.seq||100;
state.bills.forEach(normRep);state.income.forEach(normRep);

const $=s=>document.querySelector(s);
const fmt=n=>(n<0?'−':'')+'₹'+Math.round(Math.abs(n)).toLocaleString('en-IN');
const mask=n=>ui.revealed?fmt(n):'•••••';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const daysTo=iso=>Math.round((new Date(iso+'T00:00:00')-new Date(TODAY+'T00:00:00'))/864e5);
const dateLabel=iso=>new Date(iso+'T00:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short'});
const addDays=n=>{const d=new Date(TODAY+'T00:00:00');d.setDate(d.getDate()+n);return d.toLocaleDateString('en-IN',{day:'numeric',month:'short'})};
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
/* Next due date after one repeat step. */
function addStep(due,every,unit){
  const d=new Date(due+'T00:00:00');
  if(unit==='day')d.setDate(d.getDate()+every);else if(unit==='week')d.setDate(d.getDate()+7*every);
  else{
    const day=d.getDate();d.setDate(1);
    if(unit==='month')d.setMonth(d.getMonth()+every);else d.setFullYear(d.getFullYear()+every);
    d.setDate(Math.min(day,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()));
  }
  return iso(d);
}
const repeats=b=>b.every>0&&(b.times==null||b.times>1);
function repLabel(b){
  if(!(b.every>0))return null;
  const u=b.unit,n=b.every;
  const base=n===1?({day:'Daily',week:'Weekly',month:'Monthly',year:'Yearly'})[u]:'Every '+n+' '+u+'s';
  return b.times!=null?base+' · '+b.times+' left':base;
}
/* Day offsets (from today) on which a bill leaves the account. Steps use 30-day months for the projection. */
function occ(b,skipFirst){
  const out=[];let dt=b.due,left=b.times==null?Infinity:b.times;
  for(let i=0,n=0;left>0&&n<1000;n++){
    let d=daysTo(dt);
    if(i===0)d=Math.max(1,d);
    else if(d<1){dt=addStep(dt,b.every,b.unit);left--;i++;continue}
    if(d>MAXD)break;
    if(!(skipFirst&&i===0))out.push(d);
    left--;i++;
    if(!(b.every>0))break;
    dt=addStep(dt,b.every,b.unit);
  }
  return out;
}
const floorOf=()=>state.goals.reduce((s,g)=>s+g.saved,0);
const PERIOD={day:1,week:7,month:30,year:365}, PER_LABEL={day:'day',week:'week',month:'month',year:'year'};
/* Automatic saving: [day offset, amount] pairs, one per period, until the end date or until the goal is full. */
function deposits(g){
  const out=[];if(!g.auto)return out;
  if(!g.next)g.next=addStep(TODAY,1,g.auto.freq);
  let dt=g.next,rem=g.target-g.saved;
  for(let n=0;rem>0&&n<800;n++){
    const d=daysTo(dt);if(d>MAXD)break;
    if(g.date&&dt>g.date)break;
    if(d>=1){const a=Math.min(g.auto.amt,rem);out.push([d,a]);rem-=a}
    dt=addStep(dt,1,g.auto.freq);
  }
  return out;
}

/* Day offset on which a goal matures: its end date, or the day it reaches its target when there is no end date. */
function matureDay(g){
  if(g.done)return null;
  if(g.kind==='reserve'&&!g.date)return null;
  if(g.date)return Math.max(0,daysTo(g.date));
  if(g.saved>=g.target)return 0;
  let t=g.saved;for(const[d,a] of deposits(g)){t+=a;if(t>=g.target)return d}
  return null;
}
const matureAmt=(g,md)=>g.saved+deposits(g).filter(x=>x[0]<=md).reduce((t,x)=>t+x[1],0);
/* Goals that have already matured: money either returns to the spend balance or stays in savings, as chosen when the goal was started. */
function matureNow(){
  const msgs=[];
  state.goals.slice().forEach(g=>{
    if(matureDay(g)!==0)return;
    if(g.release){const a=g.saved;state.goals=state.goals.filter(x=>x!==g);msgs.push(g.name+' matured. '+fmt(a)+' is back in your spend balance.')}
    else{g.done=true;g.auto=null;msgs.push(g.name+' matured. The money stays in savings.')}
  });
  if(msgs.length)setTimeout(()=>toast(msgs.join(' ')),400);
}
/* ---- Credit cards ----
   Smart pay = minimum due + a month's interest on the balance + fees + an extra amount you choose, so the balance actually shrinks.
   Auto picks, in order: pay in full, smart pay, minimum, then whatever your spend balance still allows. */
const cardInterest=c=>c.amt*c.apr/1200;
const cardSmart=c=>Math.min(c.amt,Math.ceil((Math.min(c.min,c.amt)+cardInterest(c)+(c.fees||0)+(c.extra||0))/10)*10);
const defExtra=amt=>Math.max(500,Math.round(amt*0.05/100)*100);
function cardPick(c,av){
  const full=c.amt,smart=cardSmart(c),min=Math.min(c.min,full);
  if(c.route==='full')return{route:'full',amt:full,auto:false};
  if(c.route==='smart')return{route:'smart',amt:smart,auto:false};
  if(c.route==='min')return{route:'min',amt:min,auto:false};
  if(c.route==='custom')return{route:'custom',amt:Math.min(full,Math.max(0,c.custom||0)),auto:false};
  if(av>=full)return{route:'full',amt:full,auto:true};
  if(smart<full&&av>=smart)return{route:'smart',amt:smart,auto:true};
  if(av>=min)return{route:'min',amt:min,auto:true};
  return{route:'any',amt:Math.max(0,Math.floor(av)),auto:true};
}
/* Months to clear the card, and interest paid, if you keep to one route every month. */
function payoff(c,route){
  let b=c.amt,pay=route==='smart'?cardSmart(c):route==='min'?Math.min(c.min,b):Math.min(b,c.custom||0),months=0,int=0;
  const ratio=c.amt>0?Math.min(c.min,c.amt)/c.amt:0.05;
  while(months<600&&b>0.5){
    pay=Math.min(b,pay);const rest=b-pay,i=rest>0?rest*c.apr/1200:0;int+=i;b=rest+i;months++;
    if(b<=0.5)break;
    const mn=Math.min(b,Math.max(200,b*ratio));
    pay=route==='smart'?Math.min(b,mn+b*c.apr/1200+(c.extra||0)):route==='min'?mn:Math.min(b,c.custom||0);
  }
  return b>0.5?null:{months,interest:int};
}
const moLabel=n=>n<12?n+' month'+(n===1?'':'s'):(n/12).toFixed(1)+' years';
function cardLine(b,pl){
  if(!pl)return '';
  const pre=pl.auto?'Auto: ':'Your choice: ';let t,risk=false;
  if(pl.route==='full')t='paying the full '+fmt(pl.amt)+', no interest.';
  else if(pl.route==='smart')t='smart pay '+fmt(pl.amt)+' (minimum + interest + fees + '+fmt(b.extra||0)+' extra).';
  else if(pl.route==='min'){t='minimum '+fmt(pl.amt)+'. Interest builds on the rest.';risk=true}
  else if(pl.route==='custom'){t='paying '+fmt(pl.amt)+(pl.amt<b.min?', below the minimum of '+fmt(b.min)+'.':'.');risk=pl.amt<b.amt}
  else{t=pl.amt>0?'paying '+fmt(pl.amt)+', below the minimum of '+fmt(b.min)+'. Late fees likely.':'no spend balance is free to pay this yet.';risk=true}
  return `<div class="small" style="margin-top:6px;${risk?'color:var(--warn)':'color:var(--muted)'}">${pre}${t}</div>`;
}
/* Liquidity runway: today's balance minus average daily spend and each bill on its due date, until cash falls to the savings floor. No income is assumed. */
function calc(extra=0,billId=null,discretionary=true){
  const floor=floorOf();
  const win=Math.min(30,Math.max(7,-daysTo(state.created)+1)),since=iso(new Date(new Date(TODAY+'T00:00:00').getTime()-win*864e5));
  const nonBill=state.tx.filter(t=>t.kind!=='in'&&t.cat!=='Bills'&&t.cat!=='Adjustment'&&t.status!=='intent'&&t.status!=='failed'&&(t.iso||'')>since).reduce((s,t)=>s+t.amt,0)+(!billId&&discretionary?extra:0);
  const burn=state.burnMode==='manual'?state.burnManual:nonBill/win;
  const out={},inc={};
  state.bills.filter(b=>!b.paid&&b.kind!=='card').forEach(b=>occ(b,b.id===billId).forEach(d=>{out[d]=(out[d]||0)+b.amt}));
  if(state.incomeOn)state.income.forEach(i=>occ(i,false).forEach(d=>{inc[d]=(inc[d]||0)+i.amt}));
  const sv={};state.goals.forEach(g=>deposits(g).forEach(([d,a])=>{sv[d]=(sv[d]||0)+a}));
  const rel={};state.goals.forEach(g=>{if(!g.release)return;const m=matureDay(g);if(m>=1&&m<=MAXD)rel[m]=(rel[m]||0)+matureAmt(g,m)});
  const plans={};
  {
    const H0=monthH(),sumTo=(m,h)=>{let t=0;for(const d in m)if(+d<=h)t+=m[d];return t};
    const cards=state.bills.filter(b=>!b.paid&&b.kind==='card'&&b.id!==billId).sort((a,b)=>a.due.localeCompare(b.due));
    const put=(c,pk)=>{const d=Math.max(1,daysTo(c.due));plans[c.id]=pk;if(d<=MAXD)out[d]=(out[d]||0)+pk.amt};
    cards.filter(c=>c.route!=='auto').forEach(c=>put(c,cardPick(c,0)));
    cards.filter(c=>c.route==='auto').forEach(c=>{
      const hz=Math.max(H0,Math.max(1,daysTo(c.due)));
      put(c,cardPick(c,state.balance-extra-sumTo(out,hz)-floor-sumTo(sv,hz)+sumTo(inc,hz)+sumTo(rel,hz)));
    });
  }
  let bal=state.balance-extra,fl=floor; const series=[bal],floors=[fl]; let runway=null;
  for(let d=1;d<=MAXD;d++){bal+=(inc[d]||0)-burn-(out[d]||0);fl+=(sv[d]||0)-(rel[d]||0);series.push(bal);floors.push(fl);if(runway===null&&bal<fl)runway=d-1}
  const H=monthH();
  let billsRes=0,incRes=0,autoRes=0;for(const d in sv)if(+d<=H)autoRes+=sv[d];for(const d in out)if(+d<=H)billsRes+=out[d];for(const d in inc)if(+d<=H)incRes+=inc[d];let relRes=0;for(const d in rel)if(+d<=H)relRes+=rel[d];
  const safe=state.balance-extra-billsRes-floor-autoRes+incRes+relRes;
  return {plans,floor,floors,autoRes,burn,series,runway:runway===null?MAXD:runway,capped:runway===null,billsRes,safe,perDay:safe/Math.max(1,H)};
}
const rw=c=>c.capped?'365+ days':c.runway+' days';
function status(c){
  if(c.safe<0)return['crit','Acquire funds to recover balance'];
  return['good','All bills and savings covered for '+monthName()];
}
function judge(amt,cat,billId){
  if(!(amt>0))return['plain','Enter an amount to see how it affects your safe-to-spend and runway.'];
  if(amt>state.balance)return['crit','This is more than your available balance.'];
  const c0=calc(),c1=calc(amt,billId,cat!=='Bills');
  if(billId)return['good','This bill is already set aside. Safe to spend stays at '+fmt(c1.safe)+' and runway stays at '+rw(c1)+'.'];
  const head='Safe to spend becomes '+fmt(c1.safe)+' ('+fmt(c1.perDay)+' a day). Runway goes from '+rw(c0)+' to '+rw(c1)+'.';
  if(c1.safe<0)return['crit','This takes you '+fmt(-c1.safe)+' past safe to spend, into money set aside for bills or savings. Runway drops to '+rw(c1)+'.'];
  if(c1.runway<monthH())return['warn',head+' That runs out before the end of '+monthName()+'.'];
  return['good',head];
}

function chart(c){
  const H=monthH();
  const N=Math.min(120,Math.max(H,c.capped?H:c.runway+10));
  const s=c.series.slice(0,N+1);
  const fs=c.floors.slice(0,N+1),hi=Math.max(...s,...fs),lo=Math.min(...s,...fs);
  const W=320,Ht=110,pl=4,pr=4,pt=8,pb=18;
  const x=d=>pl+d/N*(W-pl-pr),y=v=>pt+(hi-v)/((hi-lo)||1)*(Ht-pt-pb);
  const pts=s.map((v,d)=>x(d).toFixed(1)+','+y(v).toFixed(1)).join(' ');
  const area=pts+' '+x(N).toFixed(1)+','+(Ht-pb)+' '+x(0).toFixed(1)+','+(Ht-pb);
  const hx=x(Math.min(H,N));
  return `<svg class="chart" viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Projected cash for the next ${N} days against your savings floor">
    <polygon points="${area}" style="fill:var(--accent);opacity:.12"/>
    <polyline points="${pts}" style="fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round"/>
    <polyline points="${fs.map((v,d)=>x(d).toFixed(1)+','+y(v).toFixed(1)).join(' ')}" style="fill:none;stroke:var(--goals);stroke-width:1.4;stroke-dasharray:4 3"/>
    <line x1="${hx.toFixed(1)}" x2="${hx.toFixed(1)}" y1="${pt}" y2="${Ht-pb}" style="stroke:var(--muted);stroke-width:1;stroke-dasharray:2 3"/>
    <text x="${pl}" y="${Ht-4}">Today</text>
    <text x="${hx.toFixed(1)}" y="${Ht-4}" text-anchor="${hx>W-50?'end':'middle'}">End of ${monthName().slice(0,3)}</text>
    <text x="${W-pr}" y="${(y(fs[N])-3).toFixed(1)}" text-anchor="end">Savings</text>
  </svg>`;
}

const infoIcon='<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".6"/></svg>';

function home(){
  const c=calc(),[cls,lab]=status(c);
  $('#v-home').innerHTML=`<div class="col">
    <div class="flipcard${ui.flipped?' on':''}" id="flipcard">
      <div class="flipin">
        <button class="face front checkface" data-flip aria-label="Check balance"${ui.flipped?' inert aria-hidden="true"':''}>
          <svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
          <b>Check Balance</b><span>Tap to see what you can spend</span>
        </button>
        <div class="face bk hero"${ui.flipped?'':' inert aria-hidden="true"'}>
          <div class="label">${ui.revealed?'Total balance':'Spend balance'}</div>
          <div class="big num">${ui.revealed?fmt(state.balance):fmt(c.safe)}<button class="info" data-info aria-label="${ui.revealed?'Hide total balance':'Show total balance, PIN required'}">${infoIcon}</button></div>
          <div style="margin-top:6px"><span class="pill ${cls}">${lab}</span></div>
          <button class="hide-bal" data-flip>Hide balance</button>
        </div>
      </div>
    </div>
    ${homeAlerts()}
    <div class="tiles">
      <button class="tile" data-go="activity"><svg viewBox="0 0 24 24"><path d="M3 17l5-6 4 3 5-8 4 5"/><path d="M3 21h18"/></svg><b>Activity</b></button>
      <button class="tile" data-go="savings"><svg viewBox="0 0 24 24"><path d="M8 3h8M7 6h10v13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z"/><path d="M10 13h4"/></svg><b>Savings</b></button>
      <button class="tile" data-go="bills"><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg><b>Bills</b></button>
    </div>
    ${(()=>{const ps=frequentPayees();return ps.length?`<div class="card">
      <h2>Frequent payees</h2>
      <div class="payees" role="list">${ps.map(p=>`<button class="payee" role="listitem" data-payee="${esc(p.vpa)}" aria-label="Pay ${esc(p.name)}"><span class="avatar sm" aria-hidden="true">${esc(initials(p.name))}</span><b>${esc(p.name)}</b></button>`).join('')}</div>
    </div>`:''})()}
    <div class="card">
      <h2>Recent payments</h2>
      ${outTx().length?`<div class="payees" role="list">${outTx().slice(0,12).map(t=>`<button class="payee" role="listitem" data-recent="${t.id}" aria-label="Pay ${esc(t.name)} again"><span class="avatar sm" aria-hidden="true">${esc(initials(t.name))}</span><b>${esc(t.name)}</b></button>`).join('')}</div>`:'<div class="muted">No payments yet.</div>'}
    </div>
  </div>`;
}
const initials=n=>n.split(/\s+/).filter(Boolean).map(w=>w[0]).join('').slice(0,2).toUpperCase();
/* Favourite UPI payees: most paid first, newest first when tied. */
const outTx=()=>state.tx.filter(t=>t.kind!=='in'&&t.status!=='failed'&&t.status!=='intent');
function frequentPayees(){
  const m=new Map();
  outTx().filter(t=>t.vpa).forEach(t=>{const e=m.get(t.vpa);if(e)e.count++;else m.set(t.vpa,{vpa:t.vpa,name:t.name,count:1})});
  return [...m.values()].sort((a,b)=>b.count-a.count).slice(0,5);
}

/* Recurring Expenses: built from the bill payments you record this year, one type per bill name. */
let REC=[];
function buildRec(){
  const yr=+TODAY.slice(0,4),by={};
  state.tx.filter(t=>t.cat==='Bills'&&t.kind!=='in'&&t.status!=='failed'&&t.status!=='intent'&&t.iso&&+t.iso.slice(0,4)===yr).forEach(t=>{
    const k=t.name.trim().toLowerCase(),e=by[k]||(by[k]={n:t.name,tot:0,v:Array(12).fill(null)}),m=+t.iso.slice(5,7)-1;e.v[m]=(e.v[m]||0)+t.amt;e.tot+=t.amt});
  const arr=Object.values(by).sort((a,b)=>b.tot-a.tot).slice(0,7);
  arr.forEach((e,i)=>{e.id='r'+i;e.k=i+1;const b=state.bills.find(x=>x.name.trim().toLowerCase()===e.n.trim().toLowerCase());e.cad=b?(repLabel(b)||'One-off').split(' · ')[0]:'Bill'});
  return arr;
}
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const PERIODS=[['year','This year, by month'],['quarter','This year, by quarter'],['6m','Last 6 months'],['3m','Last 3 months']];
const kfmt=v=>v>=100000?(v/100000).toFixed(1).replace('.0','')+'L':v>=1000?(v/1000).toFixed(v>=10000?0:1).replace('.0','')+'k':String(Math.round(v));
const chevSvg='<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>';
function recData(){
  REC=buildRec();
  const cm=new Date(TODAY+'T00:00:00').getMonth(),per=ui.recPeriod;
  const sel=REC.filter(t=>!ui.recTypes.length||ui.recTypes.includes(t.id));
  let bk;
  if(per==='quarter')bk=[0,1,2,3].map(q=>({label:'Q'+(q+1)+(Math.floor(cm/3)===q&&cm%3!==2?'*':''),idx:[q*3,q*3+1,q*3+2]}));
  else{const n=per==='6m'?6:per==='3m'?3:12,st=per==='year'?0:Math.max(0,cm-n+1),cnt=per==='year'?12:cm-st+1;bk=Array.from({length:cnt},(_,i)=>({label:MON[st+i],idx:[st+i]}))}
  bk.forEach(b=>{b.future=b.idx.every(i=>i>cm);b.parts=sel.map(t=>b.idx.reduce((a,i)=>a+(i<=cm?(t.v[i]||0):0),0));b.total=b.parts.reduce((a,x)=>a+x,0)});
  return {sel,bk,cm};
}
function recChart(d){
  const W=320,H=190,pl=34,pr=6,pt=16,pb=22,max=Math.max(...d.bk.map(b=>b.total),1);
  const e=Math.pow(10,Math.floor(Math.log10(max))),f=max/e,top=(f<=1?1:f<=2?2:f<=5?5:10)*e;
  const n=d.bk.length,slot=(W-pl-pr)/n,bw=Math.min(40,slot*.66),y=v=>pt+(1-v/top)*(H-pt-pb);
  let g='';
  [0,top/2,top].forEach(t=>{g+=`<line x1="${pl}" x2="${W-pr}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="var(--line)" stroke-width="1"/><text x="${pl-4}" y="${(y(t)+3).toFixed(1)}" text-anchor="end">${kfmt(t)}</text>`});
  d.bk.forEach((b,i)=>{
    const x=pl+slot*i+(slot-bw)/2;let acc=0;
    b.parts.forEach((v,j)=>{if(v<=0)return;const y1=y(acc+v),h=y(acc)-y1;acc+=v;g+=`<rect class="k${d.sel[j].k}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0,h).toFixed(1)}" stroke="var(--surface)" stroke-width="1"><title>${b.label}: ${d.sel[j].n} ${fmt(v)}</title></rect>`});
    if(n<=6&&b.total>0)g+=`<text class="tot" x="${(x+bw/2).toFixed(1)}" y="${(y(b.total)-4).toFixed(1)}" text-anchor="middle">${kfmt(b.total)}</text>`;
    g+=`<text x="${(x+bw/2).toFixed(1)}" y="${H-7}" text-anchor="middle" ${b.future?'opacity=".55"':''}>${b.label}</text>`;
  });
  const done=d.bk.filter(b=>!b.future),tot=done.reduce((a,b)=>a+b.total,0);
  return `<svg class="rchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Recurring expenses, ${PERIODS.find(x=>x[0]===ui.recPeriod)[1].toLowerCase()}: ${fmt(tot)} in total across ${d.sel.map(t=>t.n).join(', ')}">${g}</svg>`;
}
function recCard(){
  REC=buildRec();
  if(!REC.length)return `<div class="card"><b style="font:600 17px/1.25 var(--font-display)">Recurring Expenses</b><div class="small muted" style="margin-top:4px">Pay a few bills this year and their monthly totals will show up here.</div></div>`;
  const d=recData(),open=ui.acc.rec,done=d.bk.filter(b=>!b.future&&b.total>0);
  const tot=done.reduce((a,b)=>a+b.total,0),per=PERIODS.find(x=>x[0]===ui.recPeriod),isQ=ui.recPeriod==='quarter';
  const mths=ui.recPeriod==='quarter'?d.bk.reduce((a,b)=>a+b.idx.filter(i=>i<=d.cm).length,0):done.length||1;
  const hi=done.slice().sort((a,b)=>b.total-a.total)[0];
  const typeVal=!ui.recTypes.length?'All types':ui.recTypes.length===1?REC.find(t=>t.id===ui.recTypes[0]).n:ui.recTypes.length+' types';
  const sub=per[1]+' · '+typeVal;
  let body='';
  if(open){
    body=`<div class="accbody">
      <div><button class="dd" data-recsub="recPerOpen" aria-expanded="${ui.recPerOpen}"><span class="l">Time period</span><span class="v">${per[1]}</span>${chevSvg}</button>
        ${ui.recPerOpen?`<div class="opts" role="radiogroup" aria-label="Time period" style="margin-top:8px">${PERIODS.map(x=>`<button class="opt rd" role="radio" aria-checked="${x[0]===ui.recPeriod}" data-recper="${x[0]}"><span class="mk"></span>${x[1]}</button>`).join('')}</div>`:''}</div>
      <div><button class="dd" data-recsub="recTypeOpen" aria-expanded="${ui.recTypeOpen}"><span class="l">Expense type</span><span class="v">${typeVal}</span>${chevSvg}</button>
        ${ui.recTypeOpen?`<div class="opts" role="group" aria-label="Expense type" style="margin-top:8px"><button class="opt" role="checkbox" aria-checked="${!ui.recTypes.length}" data-rectype="all"><span class="mk"></span>All types</button>${REC.map(t=>`<button class="opt" role="checkbox" aria-checked="${ui.recTypes.includes(t.id)}" data-rectype="${t.id}"><span class="mk"></span>${t.n}<small>${t.cad}</small></button>`).join('')}</div>`:''}</div>
      ${recChart(d)}
      <div class="small muted">${isQ&&d.bk.some(b=>b.label.endsWith('*'))?'* This quarter is not finished yet. ':''}Total <b style="color:var(--ink)">${fmt(tot)}</b> · average <b style="color:var(--ink)">${fmt(tot/mths)}</b> a month${hi?' · highest '+hi.label.replace('*','')+' <b style="color:var(--ink)">'+fmt(hi.total)+'</b>':''}. ${d.cm<11?MON[d.cm]+' is what is due now; later months are blank.':''}</div>
      <div class="rows">${d.sel.map((t,j)=>{const v=d.bk.reduce((a,b)=>a+b.parts[j],0);return `<div class="row"><span class="kdot bk${t.k}"></span><span class="grow">${t.n}<div class="small muted">${t.cad}${tot>0?' · '+Math.round(v/tot*100)+'% of the total':''}</div></span><span class="amt">${fmt(v)}</span></div>`}).join('')}</div>
    </div>`;
  }
  return `<div class="card"><button class="accb" data-acc="rec" aria-expanded="${open}"><span class="t"><b>Recurring Expenses</b><span>${sub}</span></span>${chevSvg}</button>${body}</div>`;
}
/* Transaction history: pick a month and year, see daily spending, tap the chart for a category pie, then the payments day by day.
   Months other than the current one use made-up sample payments, since the prototype has no real history. */
const CATK={Food:1,Transport:2,Shopping:3,Fun:4,Health:5,Bills:7,Other:6};
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
function monthTx(y,m){
  return state.tx.filter(t=>t.iso&&+t.iso.slice(0,4)===y&&+t.iso.slice(5,7)-1===m&&t.status!=='failed'&&t.status!=='intent').map(t=>({id:'t'+t.id,name:t.name,cat:t.cat,amt:t.amt,day:+t.iso.slice(8,10),via:t.via,vpa:t.vpa,phone:t.phone,kind:t.kind,status:t.status,raw:t}));
}
function pieSvg(rows,total){
  const R=70,r=42,cx=90,cy=90;let a0=-Math.PI/2,g='';
  const pt=(rad,a)=>[(cx+rad*Math.cos(a)).toFixed(2),(cy+rad*Math.sin(a)).toFixed(2)];
  rows.forEach(x=>{
    const sw=x.v/total*Math.PI*2;
    if(rows.length===1){g+=`<circle class="k${x.k}" cx="${cx}" cy="${cy}" r="${(R+r)/2}" fill="none" stroke-width="${R-r}" style="stroke:var(--k${x.k})"><title>${x.c} ${fmt(x.v)}</title></circle>`;return}
    const a1=a0+sw,big=sw>Math.PI?1:0,p1=pt(R,a0),p2=pt(R,a1),p3=pt(r,a1),p4=pt(r,a0);
    g+=`<path class="k${x.k}" d="M${p1} A${R} ${R} 0 ${big} 1 ${p2} L${p3} A${r} ${r} 0 ${big} 0 ${p4}Z" stroke="var(--surface)" stroke-width="1.5"><title>${x.c} ${fmt(x.v)}</title></path>`;a0=a1;
  });
  return `<svg class="rchart" viewBox="0 0 180 180" style="max-width:220px;margin:0 auto" role="img" aria-label="Where ${fmt(total)} went: ${rows.map(x=>x.c+' '+fmt(x.v)).join(', ')}">${g}<text x="90" y="86" text-anchor="middle" style="font-size:10px">Spent</text><text x="90" y="104" text-anchor="middle" style="font-size:15px;font-weight:700;fill:var(--ink)">${fmt(total)}</text></svg>`;
}
function dailySvg(days,dim,upTo){
  const W=320,H=150,pl=34,pr=8,pt=14,pb=20,max=Math.max(...days.slice(0,upTo),1);
  const e=Math.pow(10,Math.floor(Math.log10(max))),f=max/e,top=(f<=1?1:f<=2?2:f<=5?5:10)*e;
  const x=d=>pl+(d-1)/Math.max(1,dim-1)*(W-pl-pr),y=v=>pt+(1-v/top)*(H-pt-pb);
  let g='';[0,top/2,top].forEach(t=>{g+=`<line x1="${pl}" x2="${W-pr}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="var(--line)"/><text x="${pl-4}" y="${(y(t)+3).toFixed(1)}" text-anchor="end">${kfmt(t)}</text>`});
  [1,8,15,22,dim].forEach(d=>{g+=`<text x="${x(d).toFixed(1)}" y="${H-5}" text-anchor="${d===1?'start':d===dim?'end':'middle'}">${d}</text>`});
  const pts=days.slice(0,upTo).map((v,i)=>x(i+1).toFixed(1)+','+y(v).toFixed(1));
  if(upTo>1)g+=`<polygon points="${pts.join(' ')} ${x(upTo).toFixed(1)},${y(0)} ${x(1).toFixed(1)},${y(0)}" style="fill:var(--accent);opacity:.12"/><polyline points="${pts.join(' ')}" style="fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round"/>`;
  days.slice(0,upTo).forEach((v,i)=>{if(v>0)g+=`<circle cx="${x(i+1).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.6" style="fill:var(--accent)"><title>Day ${i+1}: ${fmt(v)}</title></circle>`});
  return g;
}
const txKey=id=>'tx:'+id;
const vbadge=t=>{if(!t.status||t.via==='Cash'||t.via==='Offline')return '';return t.status==='verified'?' · <span class="vb ok">Verified</span>':t.status==='paid'?' · <span class="vb">Unverified</span>':''};
function txRow(t){
  const note=(state.notes||{})[t.id],key=txKey(t.id),editing=ui.noteTx===t.id;
  const front=`<div class="row"><div class="grow"><div class="name">${esc(t.name)}</div><div class="small muted">${t.kind==='in'?'Received':t.cat==='Bills'?'Bill payment':t.cat==='Other'?'Sent to a person':t.cat} · ${t.via}${vbadge(t)}</div>${t.vpa||t.phone?`<div class="small muted txid">${esc([t.vpa,t.phone].filter(Boolean).join(' · '))}</div>`:''}${note&&!editing?`<div class="small txnote"><span class="pill plain">Note</span> ${esc(note)}</div>`:''}</div><span class="amt${t.kind==='in'?' tx-in':''}">${t.kind==='in'?'+':'−'}${fmt(t.amt)}</span>${chev(key,t.name)}</div>${editing?`<form id="note-form" data-tx="${t.id}" class="noteform" autocomplete="off"><label class="sr" for="tx-note">Note for ${esc(t.name)}</label><input id="tx-note" type="text" maxlength="120" placeholder="e.g. Dinner split with Ravi" value="${esc(note||'')}"><div class="btnrow"><button class="btn small" type="submit">Save note</button><button class="btn small ghost" type="button" data-act="txcancel">Cancel</button></div></form>`:''}`;
  const acts=actBtn('edit','txnote:'+t.id,note?'Edit note':'Add note')+(note?actBtn('del','txclear:'+t.id,'Clear'):'');
  return swipeWrap(key,note?2:1,front,acts,false);
}
function histCard(){
  const open=ui.acc.hist,y=ui.hYear,m=ui.hMonth,allTx=monthTx(y,m),tx=allTx.filter(t=>t.kind!=='in'),dim=new Date(y,m+1,0).getDate();
  const nowY=+TODAY.slice(0,4),nowM=+TODAY.slice(5,7)-1,nowD=+TODAY.slice(8,10);
  const upTo=(y===nowY&&m===nowM)?nowD:dim,total=tx.reduce((a,t)=>a+t.amt,0);
  const days=Array(dim).fill(0);tx.forEach(t=>{if(t.day>=1&&t.day<=dim)days[t.day-1]+=t.amt});
  let body='';
  if(open){
    const first=state.tx.reduce((a,t)=>Math.min(a,t.iso?+t.iso.slice(0,4):a),nowY),years=[];for(let v=first;v<=nowY;v++)years.push(v);
    const mo=`<div><button class="dd" data-hsub="hMonOpen" aria-expanded="${ui.hMonOpen}"><span class="l">Month</span><span class="v">${MON[m]}</span>${chevSvg}</button>
      ${ui.hMonOpen?`<div class="opts" role="radiogroup" aria-label="Month" style="margin-top:8px;max-height:260px;overflow-y:auto">${MONTHS.map((n,i)=>`<button class="opt rd" role="radio" aria-checked="${i===m}" data-hmon="${i}"><span class="mk"></span>${n}${(y>nowY||(y===nowY&&i>nowM))?'<small>No data yet</small>':''}</button>`).join('')}</div>`:''}</div>`;
    const yr=`<div><button class="dd" data-hsub="hYrOpen" aria-expanded="${ui.hYrOpen}"><span class="l">Year</span><span class="v">${y}</span>${chevSvg}</button>
      ${ui.hYrOpen?`<div class="opts" role="radiogroup" aria-label="Year" style="margin-top:8px">${years.map(v=>`<button class="opt rd" role="radio" aria-checked="${v===y}" data-hyr="${v}"><span class="mk"></span>${v}</button>`).join('')}</div>`:''}</div>`;
    let viz='';
    if(!allTx.length)viz='<div class="muted">No payments recorded for '+MONTHS[m]+' '+y+'.</div>';
    else if(!tx.length)viz='<div class="muted">Only money received this month.</div>';
    else if(ui.hView==='pie'){
      const by={};tx.forEach(t=>{by[t.cat]=(by[t.cat]||0)+t.amt});
      const rows=Object.keys(by).map(c=>({c,v:by[c],k:CATK[c]||6})).sort((a,b)=>b.v-a.v);
      viz=`<button class="gview" data-hview aria-label="Showing where money went. Tap to switch to daily spending.">${pieSvg(rows,total)}</button>
        <div class="small muted" style="text-align:center">Tap the chart to see daily spending</div>
        <div class="rows">${rows.map(x=>`<div class="row"><span class="kdot bk${x.k}"></span><span class="grow">${x.c}<div class="small muted">${Math.round(x.v/total*100)}% of the month</div></span><span class="amt">${fmt(x.v)}</span></div>`).join('')}</div>`;
    }else{
      const mx=days.indexOf(Math.max(...days.slice(0,upTo)))+1;
      viz=`<button class="gview" data-hview aria-label="Daily spending in ${MONTHS[m]} ${y}. Tap to switch to where money went."><svg class="rchart" viewBox="0 0 320 150" role="img" aria-label="Daily spending in ${MONTHS[m]} ${y}, ${fmt(total)} in total, highest on day ${mx}">${dailySvg(days,dim,upTo)}</svg></button>
        <div class="small muted">Tap the chart to see where it went. Total <b style="color:var(--ink)">${fmt(total)}</b> · biggest day ${mx} <b style="color:var(--ink)">${fmt(days[mx-1])}</b>.</div>`;
    }
    const byDay={};allTx.forEach(t=>{(byDay[t.day]=byDay[t.day]||[]).push(t)});
    const dl=Object.keys(byDay).map(Number).sort((a,b)=>b-a).map(d=>{
      const wd=new Date(y,m,d).toLocaleDateString('en-IN',{weekday:'short'}),sum=byDay[d].reduce((a,t)=>a+t.amt,0);
      return `<div class="dayhead"><span>${wd}, ${d} ${MON[m]}</span><span>${fmt(sum)}</span></div>`+byDay[d].map(txRow).join('');
    }).join('');
    body=`<div class="accbody"><div class="two">${mo}${yr}</div>${viz}${dl?`<div class="rows">${dl}</div>`:''}</div>`;
  }
  return `<div class="card"><button class="accb" data-acc="hist" aria-expanded="${open}"><span class="t"><b>Transaction history</b><span>${MONTHS[m]} ${y} · ${tx.length} payment${tx.length===1?'':'s'}${tx.length?' · '+fmt(total):''}</span></span>${chevSvg}</button>${body}</div>`;
}
function activity(){
  const c=calc(),bal=state.balance||1,H=monthH();
  const pc=v=>Math.max(0,v)/bal*100;
  const nb=state.bills.filter(b=>!b.paid&&daysTo(b.due)<=H).length;
  const list=state.tx.filter(t=>ui.filter==='All'||t.cat===ui.filter);
  $('#v-activity').innerHTML=`<div class="col">
    <button class="back" data-go="home">← Home</button>
    <h2 style="font-size:22px">Activity</h2>
    <div class="card">
      <h2>Where your balance goes</h2>
      <div class="stack" role="img" aria-label="Balance split into safe to spend, bills and savings">
        <span style="width:${pc(c.safe)}%;background:var(--accent)"></span>
        <span style="width:${pc(c.billsRes)}%;background:var(--bills)"></span>
        <span style="width:${pc(c.floor+c.autoRes)}%;background:var(--goals)"></span>
      </div>
      <div class="rows">
        <div class="row"><span class="dot" style="background:var(--accent)"></span><span class="grow">Safe to spend</span><span class="amt">${fmt(c.safe)}</span></div>
        <div class="row"><span class="dot" style="background:var(--bills)"></span><span class="grow">Bills due in ${monthName()}<div class="small muted">${nb} unpaid</div></span><span class="amt">${fmt(c.billsRes)}</span></div>
        <div class="row"><span class="dot" style="background:var(--goals)"></span><span class="grow">Set aside in savings<div class="small muted">${c.autoRes>0?'Includes '+fmt(c.autoRes)+' scheduled for '+monthName():'No automatic saving due'}</div></span><span class="amt">${fmt(c.floor+c.autoRes)}</span></div>
      </div>
    </div>
    <div class="card">
      <div class="runway-top">
        <div><div class="small muted">Cash runway at your current pace</div><div class="runway-big num">${rw(c)}</div></div>
        <div class="small muted" style="text-align:right">${c.capped?'Lasts beyond a year':'Reaches your savings floor around<br><b style="color:var(--ink)">'+addDays(c.runway)+'</b>'}</div>
      </div>
      ${chart(c)}
      <div class="small muted" style="margin-top:10px">You spend about <b style="color:var(--ink)">${fmt(c.burn)}</b> a day outside bills (${state.burnMode==='manual'?'set by you':'average since 1 Nov'}). The runway recalculates as you pay and spend. ${state.incomeOn?'Expected income is included.':'Income is counted only once it arrives.'}</div>
    </div>
    ${recCard()}
    ${histCard()}
  </div>`;
}

const chev=(key,name)=>`<button class="swipe-t" data-open="${key}" aria-label="Show actions for ${esc(name)}" aria-expanded="${ui.openRow===key}"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>`;
const actBtn=(cls,act,label)=>`<button class="sa ${cls}" data-act="${act}">${label}</button>`;
const swipeWrap=(key,n,front,actions,boxed)=>`<div class="swipe${boxed?' boxed':''}${ui.openRow===key?' open':''}" data-swipe="${key}" style="--aw:${n*76}px"><div class="swipe-actions">${actions}</div><div class="swipe-front">${front}</div></div>`;
const optSel=(opts,val)=>opts.map(o=>`<option value="${o[0]}" ${String(o[0])===String(val)?'selected':''}>${o[1]}</option>`).join('');

function savings(){
  const total=floorOf();
  const eg=ui.editGoal?state.goals.find(x=>x.id===ui.editGoal):null;
  const egR=!!eg&&eg.kind==='reserve',showGoal=ui.goalForm||(!!eg&&!egR),showRes=ui.reserveForm||egR,showForm=showGoal||showRes;
  const modeTabs=m=>`<div class="modes" role="group" aria-label="What do you want to add?"><button type="button" class="mode" data-act="newmode:reserve" aria-pressed="${m==='reserve'}"><b>Set aside</b><span>A one-off sum in reserve</span></button><button type="button" class="mode" data-act="newmode:goal" aria-pressed="${m==='goal'}"><b>Savings</b><span>A goal built up over time</span></button></div>`;
  const gc=state.goals.filter(x=>x.kind!=='reserve').length,rc=state.goals.length-gc;
  const fa=eg?(eg.auto||{amt:'',freq:'none'}):{amt:'',freq:'month'};
  const tc=`<div class="card"><div class="muted small">Set aside across ${gc} goal${gc===1?'':'s'}${rc?' and '+rc+' reserve'+(rc===1?'':'s'):''}</div>
      <div class="num" style="font-size:28px;font-weight:700">${fmt(total)}</div>
      <div class="small muted" style="margin-top:4px">Money in savings is protected and never counted as safe to spend. Swipe a goal left for options, including releasing part of it.</div></div>`;
  $('#v-savings').innerHTML=`<div class="col">
    <button class="back" data-go="home">← Home</button>
    <div class="head"><h2>Savings</h2>${showForm?'<button class="btn small" data-act="closegoal">Close</button>':'<button class="btn small" data-act="opennew">New</button>'}</div>
    ${showForm?'':tc}
    ${showRes?`<form class="card" id="reserve-form" autocomplete="off">
      ${egR?'':modeTabs('reserve')}
      <h2>${egR?'Edit set-aside':'Set money aside'}</h2>
      <div class="small muted" style="margin-bottom:12px">For a one-off sum, like a bonus or winnings. It is held in reserve, out of your spend balance, until you release it.</div>
      <div class="field"><label for="r-name">What is it for?</label><input id="r-name" type="text" maxlength="40" placeholder="e.g. Diwali bonus, lottery win" value="${egR?esc(eg.name):''}"></div>
      <div class="two">
        <div class="field"><label for="r-amt">Amount (₹)</label>${egR?`<input id="r-amt" type="text" value="${fmt(eg.saved)}" disabled>`:'<input id="r-amt" type="number" inputmode="numeric" min="1" placeholder="25000">'}</div>
        <div class="field"><label for="r-date">Release on (optional)</label><input id="r-date" type="date" ${egR?'':'min="'+TODAY+'"'} value="${egR?eg.date:''}"></div>
      </div>
      <div class="small muted" style="margin:-4px 0 12px">With a date, the money returns to your spend balance by itself that day. Without one, it stays until you release it. You can release part or all of it any time by swiping.</div>
      <p class="err" id="r-err" role="alert"></p>
      <button class="btn" type="submit">${egR?'Save changes':'Set aside'}</button>
    </form>`:''}
    ${showGoal?`<form class="card" id="goal-form" autocomplete="off">
      ${eg?'':modeTabs('goal')}
      <h2>${eg?'Edit savings goal':'New savings goal'}</h2>
      <div class="field"><label for="g-name">What are you saving for?</label><input id="g-name" type="text" maxlength="40" placeholder="e.g. Laptop, Ladakh trip" value="${eg?esc(eg.name):''}"></div>
      <div class="two">
        <div class="field"><label for="g-type">Type</label><select id="g-type">${optSel(GOAL_TYPES.map(t=>[t,t]),eg?eg.type:'Personal')}</select></div>
        <div class="field"><label for="g-target">Target (₹)</label><input id="g-target" type="number" inputmode="numeric" min="1" placeholder="30000" value="${eg?eg.target:''}"></div>
      </div>
      <div class="two">
        <div class="field"><label for="g-freq">Automatic saving</label><select id="g-freq">${optSel([['none','Not automatic'],['day','Every day'],['week','Every week'],['month','Every month'],['year','Every year']],fa.freq)}</select></div>
        <div class="field" id="g-amt-wrap"${fa.freq==='none'?' hidden':''}><label for="g-amt">Amount each time (₹)</label><input id="g-amt" type="number" inputmode="numeric" min="1" placeholder="2000" value="${fa.amt}"></div>
      </div>
      <div class="two">
        <div class="field"><label for="g-date">Until (optional)</label><input id="g-date" type="date" ${eg?'':'min="'+TODAY+'"'} value="${eg?eg.date:''}"></div>
        ${eg?`<div class="field"><label for="g-saved-ro">Saved so far</label><input id="g-saved-ro" type="text" value="${fmt(eg.saved)}" disabled></div>`:`<div class="field"><label for="g-saved">Set aside now (₹)</label><input id="g-saved" type="number" inputmode="numeric" min="0" value="0"></div>`}
      </div>
      <label class="tog" for="g-release"><span>Release to spend balance when it matures</span><input type="checkbox" role="switch" id="g-release" ${eg&&eg.release?'checked':''}></label>
      <div class="small muted" style="margin:-2px 0 12px">A goal matures on its end date, or when it reaches its target if you set no end date. Off: the money stays in savings until you release it yourself. Leave automatic saving off to set aside a one-off amount.</div>
      <div class="small muted" id="g-prev" style="margin:-4px 0 12px">Saving stops at the date you choose, or when the target is reached.</div>
      <p class="err" id="g-err" role="alert"></p>
      <button class="btn" type="submit">${eg?'Save changes':'Add goal'}</button>
    </form>`:''}
    ${showForm?tc:''}
    ${state.goals.length?state.goals.map(g=>{
      const p=g.target?Math.min(g.saved/g.target,1):0, left=g.target-g.saved;
      const dep=deposits(g),tot=dep.reduce((s,x)=>s+x[1],0);
      let need='';
      if(left<=0)need='Goal reached.';
      else if(!g.auto)need=fmt(left)+' to go.';
      else if(tot>=left)need='At this rate you reach the target around '+addDays(dep[dep.length-1][0])+'.';
      else need='Saving stops '+(g.date?'on '+dateLabel(g.date):'after a year')+' with '+fmt(g.saved+tot)+' saved ('+Math.round((g.saved+tot)/g.target*100)+'% of target).';
      if(g.done)need='Matured. The money stays in savings.';
      {const md=matureDay(g);if(g.release&&md){const ma=matureAmt(g,md);need+=' On '+addDays(md)+' about '+fmt(ma)+' moves to your spend balance.'}}
      const plan=(g.auto?'<span class="pill plain">Saves '+fmt(g.auto.amt)+' a '+PER_LABEL[g.auto.freq]+(g.date?' until '+dateLabel(g.date):'')+'</span>':'<span class="pill plain">Manual savings'+(g.date?' · ends '+dateLabel(g.date):'')+'</span>')+(g.release&&!g.done?' <span class="pill plain">Releases at maturity</span>':'');
      const key='goal:'+g.id;
      const isR=g.kind==='reserve',room=isR?Infinity:Math.max(0,g.target-g.saved),cap=Math.max(0,Math.min(room,Math.floor(calc().safe)));
      const topup=ui.topGoal===g.id?`<div class="rel">
        <div class="small muted">Move money from your spend balance into ${esc(g.name)}, on top of any automatic saving. You can add up to ${fmt(cap)} now${!isR&&cap<room?' (limited by your spend balance)':''}.</div>
        <div class="chips" style="margin:8px 0">${[500,1000,2000].filter(x=>x<cap).map(x=>`<button class="chip" type="button" data-toppct="${x}" data-gid="${g.id}">${fmt(x)}</button>`).join('')}<button class="chip" type="button" data-toppct="${cap}" data-gid="${g.id}">Max</button></div>
        <div class="addrow"><label class="sr" for="top-amt">Amount to add to ${esc(g.name)}</label><input id="top-amt" type="number" inputmode="numeric" min="1" max="${cap}" placeholder="Amount (₹)">
          <button class="btn small" type="button" data-act="dotop:${g.id}">Add</button><button class="btn small ghost" type="button" data-act="closetop:${g.id}">Cancel</button></div>
        <p class="err" id="top-err" role="alert"></p></div>`:'';
      const rel=ui.releaseGoal===g.id?`<div class="rel">
        <div class="small muted">How much do you need? This moves money from ${esc(g.name)} back to your spend balance. You have ${fmt(g.saved)} saved.</div>
        <div class="chips" style="margin:8px 0">${[25,50,100].map(x=>`<button class="chip" type="button" data-relpct="${x}" data-gid="${g.id}">${x===100?'All':x+'%'}</button>`).join('')}</div>
        <div class="addrow"><label class="sr" for="rel-amt">Amount to release from ${esc(g.name)}</label><input id="rel-amt" type="number" inputmode="numeric" min="1" max="${g.saved}" placeholder="Amount (₹)">
          <button class="btn small" type="button" data-act="dorelease:${g.id}">Release</button><button class="btn small ghost" type="button" data-act="closerel:${g.id}">Cancel</button></div>
        <p class="err" id="rel-err" role="alert"></p></div>`:'';
      if(isR){
        const fr=`<div class="head"><h3 style="font-size:16px">${esc(g.name)}</h3><span style="display:flex;gap:6px;align-items:center"><span class="pill plain">Set aside</span>${chev(key,g.name)}</span></div>
        <div class="num" style="font-size:24px;font-weight:700;margin-top:6px">${fmt(g.saved)}</div>
        <div class="small muted" style="margin-top:6px">${g.date?'Returns to your spend balance on '+dateLabel(g.date)+'.':'Held until you release it.'}</div>${topup}${rel}`;
        return swipeWrap(key,4,fr,actBtn('edit','editgoal:'+g.id,'Edit')+actBtn('pay','addfunds:'+g.id,'Add')+actBtn('rls','release:'+g.id,'Release')+actBtn('del','rmgoal:'+g.id,ui.rm===key?'Confirm':'Remove'),true);
      }
      const front=`<div class="head"><h3 style="font-size:16px">${esc(g.name)}</h3><span style="display:flex;gap:6px;align-items:center"><span class="pill plain">${esc(g.type)}</span>${chev(key,g.name)}</span></div>
        <div class="bar" role="img" aria-label="${Math.round(p*100)} percent saved"><i style="width:${p*100}%"></i></div>
        <div class="head small"><span><b class="num">${fmt(g.saved)}</b> <span class="muted">of ${fmt(g.target)}</span></span><span class="muted">${Math.round(p*100)}%</span></div>
        <div class="small muted" style="margin-top:6px">${need}</div>
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">${plan}</div>${topup}${rel}`;
      const acts=actBtn('edit','editgoal:'+g.id,'Edit')+actBtn('pay','addfunds:'+g.id,'Add')+actBtn('rls','release:'+g.id,'Release')+actBtn('del','rmgoal:'+g.id,ui.rm===key?'Confirm':'Remove');
      return swipeWrap(key,4,front,acts,true);
    }).join(''):'<div class="card muted">No goals yet. Add one for a purchase, a trip or anything you want to save for.</div>'}
  </div>`;
}

function bills(){
  const H=monthH();
  const rows=[...state.bills].sort((a,b)=>a.due.localeCompare(b.due));
  const cc=calc();
  const resv=state.bills.filter(b=>!b.paid&&daysTo(b.due)<=H).reduce((s,b)=>s+(b.kind==='card'?(cc.plans[b.id]?cc.plans[b.id].amt:0):b.amt),0);
  const eb=ui.editBill?state.bills.find(x=>x.id===ui.editBill):null;
  const showForm=ui.billForm||!!eb;
  const isC=eb?eb.kind==='card':ui.billType==='card',ec=eb&&eb.kind==='card'?eb:null;
  const rep=eb?eb.every>0:true;
  const dc=`<div class="card"><div class="muted small">Due in ${monthName()}</div><div class="num" style="font-size:28px;font-weight:700">${fmt(resv)}</div>
      <div class="small muted" style="margin-top:4px">Bills further out still reduce your runway on their due dates. Swipe a bill left to edit, remove or pay it.</div></div>`;
  $('#v-bills').innerHTML=`<div class="col">
    <button class="back" data-go="home">← Home</button>
    <div class="head"><h2>Bills</h2><button class="btn small" data-act="${showForm?'closebill':'openbill'}">${showForm?'Close':'Add a bill'}</button></div>
    ${showForm?'':dc}
    ${showForm?`<form class="card" id="bill-form" autocomplete="off">
      <h2>${eb?'Edit bill':'Add your own bill'}</h2>
      ${eb?'':'<div class="small muted" style="margin:-4px 0 12px">For bills you cannot pay or see online, such as rent in cash, a maid, tuition or society dues.</div>'}
      ${eb?'':`<div class="field"><label for="b-type">Type of bill</label><select id="b-type">${optSel([['bill','Regular bill'],['card','Credit card']],ui.billType)}</select></div>`}
      <div class="field"><label for="b-name" id="b-name-l">${isC?'Card name':'Bill name'}</label><input id="b-name" type="text" maxlength="40" placeholder="e.g. Maid salary" value="${eb?esc(eb.name):''}"></div>
      <div class="two">
        <div class="field"><label for="b-amt" id="b-amt-l">${isC?'Full statement amount (₹)':'Amount (₹)'}</label><input id="b-amt" type="number" inputmode="numeric" min="1" placeholder="3500" value="${eb?eb.amt:''}"></div>
        <div class="field"><label for="b-due" id="b-due-l">${isC?'Payment due date':'Due date'}</label><input id="b-due" type="date" ${eb?'':'min="'+TODAY+'"'} value="${eb?eb.due:''}"></div>
      </div>
      <div id="b-reg"${isC?' hidden':''}>
      <div class="field"><label for="b-rep">Repeats</label><select id="b-rep">${optSel([['no','Does not repeat'],['yes','Repeats']],rep?'yes':'no')}</select></div>
      <div id="b-custom">
        <div class="two">
          <div class="field"><label for="b-every">Repeat every</label><input id="b-every" type="number" inputmode="numeric" min="1" max="99" value="${eb&&eb.every>0?eb.every:1}"></div>
          <div class="field"><label for="b-unit">Unit</label><select id="b-unit">${optSel([['day','Days'],['week','Weeks'],['month','Months'],['year','Years']],eb?eb.unit:'month')}</select></div>
        </div>
        <div class="field"><label for="b-times">Number of payments (optional)</label><input id="b-times" type="number" inputmode="numeric" min="2" max="999" placeholder="Leave empty to repeat until you stop it" value="${eb&&eb.times?eb.times:''}"></div>
      </div>
      <div class="small muted" id="b-prev" style="margin:-4px 0 12px"></div>
      <div class="field"><label for="b-pay">How do you pay it?</label><select id="b-pay">${optSel([['self','I pay it myself, online'],['auto','Autopay is set up'],['offline','I pay it offline (cash, cheque or in person)']],eb?(eb.offline?'offline':eb.autopay?'auto':'self'):'offline')}</select></div>
      </div>
      <div id="b-card"${isC?'':' hidden'}>
        <div class="two">
          <div class="field"><label for="c-min">Minimum due (₹)</label><input id="c-min" type="number" inputmode="numeric" min="1" placeholder="1240" value="${ec?ec.min:''}"></div>
          <div class="field"><label for="c-apr">Interest (% a year)</label><input id="c-apr" type="number" inputmode="decimal" min="0" max="100" step="0.1" placeholder="42" value="${ec?ec.apr:''}"></div>
        </div>
        <div class="two">
          <div class="field"><label for="c-fees">Fees due (₹, optional)</label><input id="c-fees" type="number" inputmode="numeric" min="0" placeholder="0" value="${ec&&ec.fees?ec.fees:''}"></div>
          <div class="field"><label for="c-extra">Smart pay extra (₹)</label><input id="c-extra" type="number" inputmode="numeric" min="0" placeholder="1000" value="${ec?ec.extra:''}"></div>
        </div>
        <div class="field"><label for="c-route">How do you want to pay it?</label><select id="c-route">${optSel([['auto','Auto (recommended)'],['full','Pay in full'],['smart','Smart pay'],['min','Minimum due only'],['custom','Another amount']],ec?ec.route:'auto')}</select></div>
        <div class="field" id="c-custom-wrap"${ec&&ec.route==='custom'?'':' hidden'}><label for="c-custom">Amount to pay (₹)</label><input id="c-custom" type="number" inputmode="numeric" min="1" value="${ec&&ec.custom?ec.custom:''}"></div>
        <div class="small muted" id="c-prev" style="margin:-4px 0 12px"></div>
      </div>
      <div class="field"><label for="b-acct">Paid from</label><select id="b-acct">${state.accounts.map(a=>`<option value="${esc(a.id)}"${(eb&&eb.acct||primaryAcct()&&primaryAcct().id)===a.id?' selected':''}>${esc(a.bank)}${a.last4?' ••'+esc(a.last4):''}</option>`).join('')}</select></div>
      <p class="err" id="b-err" role="alert"></p>
      <button class="btn" type="submit">${eb?'Save changes':'Add bill'}</button>
    </form>`:''}
    ${showForm?dc:''}
    <div class="card"><div class="rows">
    ${rows.map(b=>{
      const d=daysTo(b.due),key='bill:'+b.id;
      const pill=b.paid?['plain','Paid']:d<0?['crit','Overdue']:d>H?['plain','Due '+dateLabel(b.due)+' (later)']:d<=3?['warn','Due in '+d+' days']:['good','Due '+dateLabel(b.due)];
      const front=`<div class="row"><div class="grow"><div class="name">${esc(b.name)}</div><div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap"><span class="pill ${pill[0]}">${pill[1]}</span>${b.autopay?'<span class="pill plain">Autopay</span>':''}${b.offline?'<span class="pill plain">Offline</span>':''}${repLabel(b)?'<span class="pill plain">'+repLabel(b)+'</span>':''}${b.kind==='card'?'<span class="pill plain">Credit card</span>':''}</div>${b.kind==='card'&&!b.paid?cardLine(b,cc.plans[b.id]):''}</div>
        <span class="amt">${fmt(b.amt)}</span>${chev(key,b.name)}</div>`;
      const canPay=!b.paid&&!b.autopay;
      const acts=actBtn('edit','editbill:'+b.id,'Edit')+(canPay?actBtn('pay',(b.offline?'markpaid:':'paybill:')+b.id,b.offline?'Mark paid':'Pay'):'')+actBtn('del','rmbill:'+b.id,ui.rm===key?'Confirm':'Remove');
      return swipeWrap(key,canPay?3:2,front,acts,false);
    }).join('')}
    </div></div>
  </div>`;
  billPrev();
}

function settle(b,paid){
  b.paid=true;
  if(b.kind==='card'){
    const rest=Math.max(0,b.amt-(paid==null?b.amt:paid));if(rest<=0.5)return;
    const nb=Math.round(rest+rest*b.apr/1200),ratio=b.amt>0?Math.min(b.min,b.amt)/b.amt:0.05;
    state.bills.push({...b,id:'b'+(nextId++),paid:false,due:addStep(b.due,1,'month'),amt:nb,min:Math.min(nb,Math.max(200,Math.round(nb*ratio/10)*10)),fees:0,custom:0});
    return;
  }
  if(repeats(b))state.bills.push({...b,id:'b'+(nextId++),paid:false,due:addStep(b.due,b.every,b.unit),times:b.times==null?null:b.times-1});
}

function toast(m){const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>t.hidden=true,2800)}
const views={home,activity,savings,bills};
function go(t){
  TODAY=todayISO();
  if(ui.tab==='scan'&&t!=='scan'&&typeof stopCamera==='function')stopCamera();
  if(t==='home'&&ui.tab!=='home')ui.flipped=false;
  ui.tab=t;ui.openRow=null;ui.rm=null;
  for(const k in views)$('#v-'+k).hidden=k!==t;
  views[t]();
  const navKey=t==='scan'?'pay':['home','pay','profile'].includes(t)?t:'home';
  document.querySelectorAll('.tab').forEach(b=>b.dataset.tab===navKey?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  window.scrollTo(0,0);save();
}
/* Balance card: flips to the balance, then flips back by itself after a few seconds */
function setFlip(v,focus=true){
  ui.flipped=v;clearTimeout(ui.flipT);
  if(!v&&ui.revealed){hideBalance();return}
  const fc=$('#flipcard');if(!fc||ui.tab!=='home')return;
  fc.classList.toggle('on',v);
  const f=fc.querySelector('.front'),k=fc.querySelector('.bk');
  f.toggleAttribute('inert',v);f.setAttribute('aria-hidden',v);k.toggleAttribute('inert',!v);k.setAttribute('aria-hidden',!v);
  if(focus)(v?fc.querySelector('.hide-bal'):f).focus({preventScroll:true});
  if(v)armFlip();
}
function armFlip(ms=6000){
  clearTimeout(ui.flipT);if(!ui.flipped)return;
  ui.flipT=setTimeout(()=>{
    if(!ui.flipped||ui.tab!=='home')return;
    if(!$('#pin').hidden||ui.revealed){armFlip(3000);return} /* wait while the PIN is open or the total is showing */
    setFlip(false,false);
  },ms);
}
const refresh=()=>{const y=window.scrollY;views[ui.tab]();window.scrollTo(0,y);save()};

function hideBalance(){ui.revealed=false;clearTimeout(ui.timer);refresh();armFlip(4000)}

document.addEventListener('click',e=>{
  const t=e.target.closest('[data-hsub],[data-hmon],[data-hyr],[data-hview],[data-acc],[data-recsub],[data-recper],[data-rectype],[data-flip],[data-tab],[data-go],[data-filter],[data-paybill],[data-info],[data-toggle],[data-scan],[data-payee],[data-recent],[data-act],[data-open],[data-relpct],[data-toppct]');
  if(ui.dragged){ui.dragged=false;return}
  if(!e.target.closest('.swipe')&&ui.openRow){ui.openRow=null;applyOpen()}
  if(!t){const f=e.target.closest('.swipe-front');if(f&&ui.openRow&&!e.target.closest('button,input,select,a')){ui.openRow=null;applyOpen()}return}
  const d=t.dataset;
  if(d.tab){if(d.tab==='pay'){ui.payBill=null;ui.scan=null;go('scan')}else go(d.tab)}
  else if(d.scan!==undefined){ui.scan=null;go('scan')}
  else if(d.recent!==undefined){const t=state.tx.find(z=>String(z.id)===d.recent);ui.scan={vpa:t.vpa||'',name:t.name,amt:'',note:''};ui.payBill=null;go('pay')}
  else if(d.payee){const p=frequentPayees().find(x=>x.vpa===d.payee);ui.scan={vpa:p.vpa,name:p.name,amt:'',note:''};ui.payBill=null;go('pay')}
  else if(d.open){ui.openRow=ui.openRow===d.open?null:d.open;applyOpen()}
  else if(d.toppct){$('#top-amt').value=d.toppct}
  else if(d.relpct){const g=state.goals.find(x=>x.id===d.gid);$('#rel-amt').value=Math.round(g.saved*d.relpct/100)}
  else if(d.act){doAct(d.act)}
  else if(d.go){ui.payBill=null;go(d.go)}
  else if(d.hsub){const o=ui[d.hsub];ui.hMonOpen=false;ui.hYrOpen=false;ui[d.hsub]=!o;refresh()}
  else if(d.hmon){ui.hMonth=+d.hmon;ui.hMonOpen=false;refresh()}
  else if(d.hyr){ui.hYear=+d.hyr;ui.hYrOpen=false;refresh()}
  else if(d.hview!==undefined){ui.hView=ui.hView==='line'?'pie':'line';refresh()}
  else if(d.acc){ui.acc[d.acc]=!ui.acc[d.acc];refresh()}
  else if(d.recsub){const o=ui[d.recsub];ui.recPerOpen=false;ui.recTypeOpen=false;ui[d.recsub]=!o;refresh()}
  else if(d.recper){ui.recPeriod=d.recper;ui.recPerOpen=false;refresh()}
  else if(d.rectype){
    if(d.rectype==='all')ui.recTypes=[];
    else{const a=ui.recTypes,k=d.rectype;ui.recTypes=a.includes(k)?a.filter(x=>x!==k):[...a,k];if(ui.recTypes.length===REC.length)ui.recTypes=[]}
    refresh();
  }
  else if(d.filter){ui.filter=d.filter;activity()}
  else if(d.paybill){ui.payBill=d.paybill;go('pay')}
  else if(d.flip!==undefined){setFlip(!ui.flipped)}
  else if(d.info!==undefined){ui.revealed?hideBalance():openPin()}
  else if(d.toggle){ui[d.toggle]=!ui[d.toggle];refresh()}
});
function applyOpen(){
  document.querySelectorAll('.swipe').forEach(el=>el.classList.toggle('open',el.dataset.swipe===ui.openRow));
  document.querySelectorAll('.swipe-t').forEach(b=>b.setAttribute('aria-expanded',String(b.dataset.open===ui.openRow)));
}
const acctOf=id=>state.accounts.find(a=>a.id===id)||primaryAcct();
function addTx(o){const t={id:nextId++,iso:TODAY,kind:'out',...o};state.tx.unshift(t);return t}
function recordBill(b,via,date,accId){
  const a=acctOf(accId||b.acct);if(a)a.balance-=b.amt;
  addTx({name:b.name,cat:'Bills',amt:b.amt,iso:date||TODAY,via,acct:a&&a.id,status:'paid',billId:b.id});
  settle(b);
}
function markPaid(id){
  const b=state.bills.find(x=>x.id===id);if(!b)return;
  const a=acctOf(b.acct);if(a&&b.amt>a.balance){toast('This is more than the balance recorded in '+a.bank+'.');return}
  recordBill(b,b.offline?'Offline':'Manual');toast(b.name+' marked paid');refresh();
}
/* Runs on open and whenever the app wakes: autopay bills that fell due are recorded (unverified until the bank confirms), and automatic savings deposits that fell due are applied. */
function processDue(){
  TODAY=todayISO();let n=0;
  for(let g=0;g<500;g++){
    const b=state.bills.find(x=>!x.paid&&x.autopay&&!x.offline&&x.due<=TODAY);
    if(!b)break;recordBill(b,'Autopay',b.due);n++;
  }
  state.goals.forEach(g=>{
    if(g.auto&&!g.next)g.next=addStep(TODAY,1,g.auto.freq);
    for(let k=0;g.auto&&g.next&&g.next<=TODAY&&g.saved<g.target&&(!g.date||g.next<=g.date)&&k<800;k++){
      g.saved=Math.min(g.target,g.saved+g.auto.amt);g.next=addStep(g.next,1,g.auto.freq);n++;
    }
  });
  matureNow();
  return n;
}
const ACTS={};
function featureAct(k,id){const f=ACTS[k];if(!f)return false;f(id);return true}
function doAct(act){
  const i=act.indexOf(':'),k=i<0?act:act.slice(0,i),id=i<0?'':act.slice(i+1);
  if(featureAct(k,id))return;
  const keep=k==='rmbill'||k==='rmgoal';
  if(!keep)ui.rm=null;
  if(k==='txnote'){ui.noteTx=id;ui.openRow=null;refresh();setTimeout(()=>{const i=$('#tx-note');if(i){i.focus();i.select()}},30)}
  else if(k==='txclear'){delete state.notes[id];ui.openRow=null;toast('Note removed');refresh()}
  else if(k==='txcancel'){ui.noteTx=null;refresh()}
  else if(k==='openbill'){ui.billType='bill';ui.billForm=true;ui.editBill=null;ui.openRow=null;refresh()}
  else if(k==='closebill'){ui.billForm=false;ui.editBill=null;refresh()}
  else if(k==='editbill'){ui.editBill=id;ui.billForm=false;ui.openRow=null;refresh();window.scrollTo(0,0)}
  else if(k==='paybill'){ui.openRow=null;ui.payBill=id;go('pay')}
  else if(k==='markpaid'){ui.openRow=null;markPaid(id)}
  else if(k==='rmbill'){
    const key='bill:'+id;
    if(ui.rm===key){const b=state.bills.find(x=>x.id===id);state.bills=state.bills.filter(x=>x.id!==id);ui.rm=null;ui.openRow=null;toast('Removed '+b.name)}
    else ui.rm=key;
    refresh();
  }
  else if(k==='opennew'){ui.reserveForm=false;ui.goalForm=true;ui.editGoal=null;ui.openRow=null;refresh()}
  else if(k==='newmode'){ui.reserveForm=id==='reserve';ui.goalForm=id==='goal';refresh()}
  else if(k==='openreserve'){ui.reserveForm=true;ui.goalForm=false;ui.editGoal=null;ui.openRow=null;refresh()}
  else if(k==='opengoal'){ui.reserveForm=false;ui.goalForm=true;ui.editGoal=null;ui.openRow=null;refresh()}
  else if(k==='closegoal'){ui.goalForm=false;ui.reserveForm=false;ui.editGoal=null;refresh()}
  else if(k==='editgoal'){ui.editGoal=id;ui.goalForm=false;ui.openRow=null;refresh();window.scrollTo(0,0)}
  else if(k==='release'){const g=state.goals.find(x=>x.id===id);if(g.saved<=0){ui.openRow=null;refresh();toast('Nothing saved in '+g.name+' yet.');return}ui.releaseGoal=id;ui.topGoal=null;ui.openRow=null;refresh()}
  else if(k==='addfunds'){const g=state.goals.find(x=>x.id===id);if(g.kind!=='reserve'&&g.saved>=g.target){ui.openRow=null;refresh();toast(g.name+' has already reached its target.');return}if(calc().safe<1){ui.openRow=null;refresh();toast('No spend balance available to add.');return}ui.topGoal=id;ui.releaseGoal=null;ui.openRow=null;refresh()}
  else if(k==='closetop'){ui.topGoal=null;refresh()}
  else if(k==='dotop'){
    const g=state.goals.find(x=>x.id===id),a=parseFloat($('#top-amt').value),err=$('#top-err'),safe=Math.floor(calc().safe);
    if(!(a>0)){err.textContent='Enter how much to add.';return}
    if(g.kind!=='reserve'&&a>g.target-g.saved){err.textContent='This goal needs only '+fmt(g.target-g.saved)+' more.';return}
    if(a>safe){err.textContent='Your spend balance is '+fmt(Math.max(0,safe))+'. You cannot move more than that without touching money set aside for bills.';return}
    g.saved+=a;if(g.kind==='reserve')g.target=g.saved;ui.topGoal=null;matureNow();
    toast('Added '+fmt(a)+' to '+g.name+'. Spend balance is now '+fmt(calc().safe)+'.');refresh();
  }
  else if(k==='closerel'){ui.releaseGoal=null;refresh()}
  else if(k==='dorelease'){
    const g=state.goals.find(x=>x.id===id),a=parseFloat($('#rel-amt').value),err=$('#rel-err');
    if(!(a>0)){err.textContent='Enter how much to release.';return}
    if(a>g.saved){err.textContent='You only have '+fmt(g.saved)+' saved in this goal.';return}
    g.saved-=a;ui.releaseGoal=null;if(g.kind==='reserve'){g.target=g.saved;if(g.saved<=0)state.goals=state.goals.filter(x=>x!==g)}
    toast('Released '+fmt(a)+' from '+g.name+'. Spend balance is now '+fmt(calc().safe)+'.');refresh();
  }
  else if(k==='rmgoal'){
    const key='goal:'+id;
    if(ui.rm===key){const g=state.goals.find(x=>x.id===id);state.goals=state.goals.filter(x=>x.id!==id);ui.rm=null;ui.openRow=null;toast('Removed '+g.name+'. '+(g.saved>0?fmt(g.saved)+' is spendable again.':''))}
    else ui.rm=key;
    refresh();
  }
}

/* Swipe a row left to reveal its actions (mouse and touch). The arrow button does the same for keyboard users. */
(()=>{
  let st=null;
  document.addEventListener('pointerdown',e=>{
    const f=e.target.closest&&e.target.closest('.swipe-front');
    if(!f||e.target.closest('button,input,select,a,textarea'))return;
    const w=f.closest('.swipe');
    st={f,w,x:e.clientX,y:e.clientY,id:e.pointerId,aw:parseFloat(w.style.getPropertyValue('--aw'))||152,base:w.classList.contains('open')?1:0,drag:false};
  });
  document.addEventListener('pointermove',e=>{
    if(!st||e.pointerId!==st.id)return;
    const dx=e.clientX-st.x,dy=e.clientY-st.y;
    if(!st.drag){
      if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){st=null;return}
      if(Math.abs(dx)<8)return;
      st.drag=true;st.w.classList.add('dragging');try{st.f.setPointerCapture(e.pointerId)}catch(_){}
    }
    const base=st.base?-st.aw:0;
    st.f.style.transform='translateX('+Math.max(-st.aw,Math.min(0,base+dx))+'px)';
  });
  const end=e=>{
    if(!st||e.pointerId!==st.id)return;
    const{f,w,aw,base,drag}=st;st=null;
    if(!drag)return;
    const m=f.style.transform.match(/-?[\d.]+/);const pos=m?parseFloat(m[0]):0;
    f.style.transform='';w.classList.remove('dragging');
    ui.openRow=pos<-aw/2?w.dataset.swipe:(ui.openRow===w.dataset.swipe?null:ui.openRow);
    if(pos<-aw/2)ui.openRow=w.dataset.swipe;else if(base)ui.openRow=null;
    applyOpen();ui.dragged=true;setTimeout(()=>{ui.dragged=false},60);
  };
  document.addEventListener('pointerup',end);document.addEventListener('pointercancel',end);
})();

function cardPrev(){
  const pv=$('#c-prev');if(!pv)return;
  const eb=ui.editBill?state.bills.find(x=>x.id===ui.editBill):null;
  const amt=parseFloat($('#b-amt').value),min=parseFloat($('#c-min').value),apr=parseFloat($('#c-apr').value),r=$('#c-route').value;
  $('#c-custom-wrap').hidden=r!=='custom';
  if(!(amt>0&&min>0&&apr>=0)){pv.textContent='Enter the statement amount, minimum due and interest to compare your options.';return}
  const ex=$('#c-extra').value===''?defExtra(amt):(parseFloat($('#c-extra').value)||0);
  const c={amt,min:Math.min(min,amt),apr,fees:parseFloat($('#c-fees').value)||0,extra:ex,custom:parseFloat($('#c-custom').value)||0,route:r};
  const row=(t,a,po)=>`<div style="margin-top:6px"><b>${t} ${fmt(a)}</b> · ${po===undefined?'clears the card, no interest':po?'clears in about '+moLabel(po.months)+', about '+fmt(po.interest)+' interest':'never clears at this rate'}</div>`;
  let h='<div>Your options at '+(apr)+'% a year:</div>'+row('Full',amt)+row('Smart',cardSmart(c),payoff(c,'smart'))+row('Minimum',c.min,payoff(c,'min'));
  if(r==='custom'&&c.custom>0)h+=row('Your amount',Math.min(c.custom,amt),payoff(c,'custom'));
  if(r==='auto'){
    const cur=eb&&eb.kind==='card'?calc().plans[eb.id]:null;
    const av=calc().safe+(cur&&eb&&Math.max(1,daysTo(eb.due))<=monthH()?cur.amt:0);
    const pk=cardPick(c,av),nm={full:'pay in full',smart:'smart pay',min:'the minimum',any:'what you can afford'}[pk.route];
    h+='<div style="margin-top:8px">With your spend balance today, auto would choose <b>'+nm+' ('+fmt(pk.amt)+')</b>. It re-checks as your balance changes.</div>';
  }
  h+='<div style="margin-top:8px;color:var(--warn)">Smart pay includes a month of interest, so the balance really goes down. The minimum alone can take years.</div>';
  pv.innerHTML=h;
}
function billPrev(){
  const ty=$('#b-type');if(ty)ui.billType=ty.value;
  if($('#b-card')){
    const isC=ui.editBill?(state.bills.find(x=>x.id===ui.editBill)||{}).kind==='card':ui.billType==='card';
    $('#b-reg').hidden=isC;$('#b-card').hidden=!isC;
    $('#b-name-l').textContent=isC?'Card name':'Bill name';$('#b-amt-l').textContent=isC?'Full statement amount (₹)':'Amount (₹)';$('#b-due-l').textContent=isC?'Payment due date':'Due date';
    if(isC){cardPrev();return}
  }
  const pv=$('#b-prev');if(!pv)return;
  const rep=$('#b-rep').value==='yes';$('#b-custom').hidden=!rep;
  const due=$('#b-due').value,amt=parseFloat($('#b-amt').value);
  if(!rep){pv.textContent=due?'One payment on '+dateLabel(due)+'.':'One payment.';return}
  const n=parseInt($('#b-every').value,10)||1,u=$('#b-unit').value,t=parseInt($('#b-times').value,10);
  const every=n===1?'every '+u:'every '+n+' '+u+'s';
  pv.textContent=(due?'First on '+dateLabel(due)+', then ':'Then ')+every+(t>=2?', '+t+' payments in total'+(amt>0?' ('+fmt(amt*t)+')':''):', until you stop it')+'.';
}
document.addEventListener('input',e=>{if(e.target.closest&&e.target.closest('#bill-form'))billPrev()});
document.addEventListener('change',e=>{if(e.target.closest&&e.target.closest('#bill-form'))billPrev()});
document.addEventListener('change',e=>{if(e.target.id==='g-freq'){const w=$('#g-amt-wrap');if(w)w.hidden=e.target.value==='none'}});
document.addEventListener('submit',e=>{
  if(e.target.id==='note-form'){
    e.preventDefault();const id=e.target.dataset.tx,v=$('#tx-note').value.trim();
    if(v)state.notes[id]=v;else delete state.notes[id];
    ui.noteTx=null;toast(v?'Note saved':'Note removed');refresh();return;
  }
  if(e.target.id==='reserve-form'){
    e.preventDefault();
    const eg=ui.editGoal?state.goals.find(x=>x.id===ui.editGoal):null,name=$('#r-name').value.trim(),date=$('#r-date').value,err=$('#r-err');
    if(!name){err.textContent='Say what this is for.';return}
    if(date&&daysTo(date)<1){err.textContent='Pick a release date after today.';return}
    if(eg){Object.assign(eg,{name,date,release:!!date});ui.editGoal=null;toast(name+' updated');matureNow();refresh();return}
    const amt=parseFloat($('#r-amt').value);
    if(!(amt>0)){err.textContent='Enter the amount to set aside.';return}
    if(amt>Math.floor(calc().safe)){err.textContent='Your spend balance is '+fmt(Math.max(0,calc().safe))+'. You cannot set aside more than that without touching money kept for bills.';return}
    state.goals.push({id:'g'+(nextId++),name,type:'Set aside',kind:'reserve',target:amt,saved:amt,date,auto:null,release:!!date});
    ui.reserveForm=false;toast(fmt(amt)+' set aside for '+name+'. Spend balance is now '+fmt(calc().safe)+'.');refresh();return;
  }
  if(e.target.id==='goal-form'){
    e.preventDefault();
    const eg=ui.editGoal?state.goals.find(x=>x.id===ui.editGoal):null;
    const name=$('#g-name').value.trim(),target=parseFloat($('#g-target').value),amt=parseFloat($('#g-amt').value),date=$('#g-date').value,freq=$('#g-freq').value,err=$('#g-err');
    const saved=eg?eg.saved:(parseFloat($('#g-saved').value)||0);
    if(!name){err.textContent='Give the goal a name.';return}
    if(!(target>0)){err.textContent='Enter a target amount.';return}
    const manual=freq==='none',release=$('#g-release').checked;
    if(!manual&&!(amt>0)){err.textContent='Enter how much to save each time.';return}
    if(manual&&!eg&&!(saved>0)){err.textContent='Enter the amount to set aside now, or choose an automatic saving.';return}
    if(saved>=target){err.textContent=eg?'The target must be more than the '+fmt(saved)+' already saved. Raise it or release some money first.':'The starting amount already reaches the target.';return}
    if(date&&daysTo(date)<(manual?1:PERIOD[freq])){err.textContent=manual?'Pick an end date after today.':'The end date is before the first saving. Pick a later date or a shorter period.';return}
    if(eg){
      const old={...eg,auto:eg.auto&&{...eg.auto}};
      Object.assign(eg,{name,type:$('#g-type').value,target,date,release,auto:manual?null:{amt,freq}});if(!old.auto||manual||old.auto.freq!==freq)eg.next=null;
      if(calc().safe<0){Object.assign(eg,old);err.textContent='This plan would put you '+fmt(-calc().safe)+' past safe to spend before the end of '+monthName()+'. Lower the amount or save less often.';return}
      ui.editGoal=null;toast(name+' updated');matureNow();refresh();return;
    }
    const g={id:'g'+(nextId++),name,type:$('#g-type').value,target,saved,date,release,auto:manual?null:{amt,freq}};
    if(saved>calc().safe){err.textContent='The starting amount is more than is safe to set aside right now.';return}
    state.goals.push(g);
    const c=calc();
    if(c.safe<0){state.goals.pop();err.textContent='This plan would put you '+fmt(-c.safe)+' past safe to spend before the end of '+monthName()+'. Lower the amount or save less often.';return}
    ui.goalForm=false;toast(manual?'Goal added. '+fmt(saved)+' is set aside.':'Goal added. '+fmt(amt)+' a '+PER_LABEL[freq]+' is now set aside.');matureNow();refresh();
  }
  if(e.target.id==='bill-form'){
    e.preventDefault();
    const ebx=ui.editBill?state.bills.find(x=>x.id===ui.editBill):null;
    if(ebx?ebx.kind==='card':($('#b-type')&&$('#b-type').value==='card')){
      const err=$('#b-err'),name=$('#b-name').value.trim(),amt=parseFloat($('#b-amt').value),due=$('#b-due').value,min=parseFloat($('#c-min').value),apr=parseFloat($('#c-apr').value),fees=parseFloat($('#c-fees').value)||0,route=$('#c-route').value,custom=parseFloat($('#c-custom').value);
      const extra=$('#c-extra').value===''?defExtra(amt||0):(parseFloat($('#c-extra').value)||0);
      if(!name){err.textContent='Give the card a name.';return}
      if(!(amt>0)){err.textContent='Enter the full statement amount.';return}
      if(!due){err.textContent='Choose the payment due date.';return}
      if(!(min>0)){err.textContent='Enter the minimum due.';return}
      if(!(apr>=0&&apr<=100)){err.textContent='Enter the yearly interest rate, between 0 and 100.';return}
      if(route==='custom'&&!(custom>0&&custom<=amt)){err.textContent='Enter an amount up to the full statement amount.';return}
      const f={name,amt,due,kind:'card',min:Math.min(min,amt),apr,fees,extra,route,custom:route==='custom'?custom:0,every:0,unit:'month',times:null,offline:false,autopay:false,acct:$('#b-acct').value||undefined};
      if(ebx){Object.assign(ebx,f);ui.editBill=null;toast(name+' updated')}
      else{state.bills.push({id:'b'+(nextId++),paid:false,...f});ui.billForm=false;toast(name+' added. Its payment is now set aside.')}
      refresh();return;
    }
    const name=$('#b-name').value.trim(),amt=parseFloat($('#b-amt').value),due=$('#b-due').value,err=$('#b-err');
    if(!name){err.textContent='Give the bill a name.';return}
    if(!(amt>0)){err.textContent='Enter the amount.';return}
    if(!due){err.textContent='Choose a due date.';return}
    const rep=$('#b-rep').value==='yes',every=parseInt($('#b-every').value,10),times=parseInt($('#b-times').value,10),pm=$('#b-pay').value;
    if(rep&&!(every>=1)){err.textContent='Repeat every must be 1 or more.';return}
    if(rep&&$('#b-times').value&&!(times>=2)){err.textContent='Number of payments must be 2 or more. Choose "Does not repeat" for a single payment.';return}
    const f={name,amt,due,every:rep?every:0,unit:$('#b-unit').value,times:rep&&times>=2?times:null,offline:pm==='offline',autopay:pm==='auto',acct:$('#b-acct').value||undefined};
    if(ui.editBill){Object.assign(state.bills.find(x=>x.id===ui.editBill),f);ui.editBill=null;toast(name+' updated')}
    else{state.bills.push({id:'b'+(nextId++),paid:false,...f});ui.billForm=false;toast(name+' added. It is now set aside.')}
    refresh();
  }
});

(function(){var sp=document.getElementById('splash');if(!sp)return;var rm=window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches,done=false;
function hide(){if(done)return;done=true;sp.classList.add('out');setTimeout(function(){sp.remove()},rm?0:600)}
sp.addEventListener('click',hide);setTimeout(hide,rm?1500:3000)})();
