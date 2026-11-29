/* Save'N'Spend: login, accounts, UPI scan + intent, bank-message verification, daily check, profile, boot.
   Loaded after app.js (shares its globals). */
'use strict';

/* ================= helpers ================= */
const $$=s=>[...document.querySelectorAll(s)];
const UPI_APPS=[['any','Ask my phone each time'],['gpay','Google Pay'],['phonepe','PhonePe'],['paytm','Paytm'],['bhim','BHIM']];
const appName=k=>(UPI_APPS.find(a=>a[0]===k)||UPI_APPS[0])[1];
const PAY_CATS=[...CATS.filter(c=>c!=='Bills'),'Other'];
const acctLabel=a=>a?a.bank+(a.last4?' ••'+a.last4:''):'No account';
const acctOpts=sel=>state.accounts.map(a=>`<option value="${esc(a.id)}"${a.id===sel?' selected':''}>${esc(acctLabel(a))}</option>`).join('');
const nowTs=()=>Date.now();
const hhmm=()=>{const d=new Date();return pad2(d.getHours())+':'+pad2(d.getMinutes())};
const isoOfTs=ts=>{const d=new Date(ts);return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate())};
const daysAgoISO=n=>{const d=new Date(TODAY+'T00:00:00');d.setDate(d.getDate()-n);return iso(d)};
const val=id=>{const e=document.getElementById(id);return e?e.value:''};
const setHTML=(id,h)=>{document.getElementById(id).innerHTML=h};
const NEEDS_BANK=t=>t.status==='paid'&&t.via!=='Cash'&&t.via!=='Offline'&&t.cat!=='Adjustment';

/* ================= secret hashing & lockout ================= */
const hex=u8=>[...u8].map(b=>b.toString(16).padStart(2,'0')).join('');
const unhex=h=>new Uint8Array((h.match(/../g)||[]).map(x=>parseInt(x,16)));
function randHex(n){const a=new Uint8Array(n);(window.crypto||{getRandomValues:x=>x.forEach((_,i)=>x[i]=Math.random()*256)}).getRandomValues(a);return hex(a)}
async function kdf(secret,saltHex,iters){
  if(window.crypto&&crypto.subtle&&iters>0){
    const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),'PBKDF2',false,['deriveBits']);
    const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:unhex(saltHex),iterations:iters},key,256);
    return hex(new Uint8Array(bits));
  }
  /* very old browsers: weak fallback, still better than plain text */
  const s=saltHex+':'+secret;let h=5381;for(let i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))|0;return 'x'+(h>>>0).toString(16);
}
async function makeAuth(type,secret){
  const iters=(window.crypto&&crypto.subtle)?150000:0,salt=randHex(16);
  return {type,salt,iters,hash:await kdf(secret,salt,iters),fails:0,until:0,autolock:60};
}
const lockLeft=()=>state.auth&&state.auth.until>nowTs()?Math.ceil((state.auth.until-nowTs())/1000):0;
/* returns 'ok' | 'bad' | 'locked' */
async function checkSecret(secret){
  const a=state.auth;if(!a)return 'ok';
  if(lockLeft())return 'locked';
  const ok=(await kdf(secret,a.salt,a.iters))===a.hash;
  if(ok){a.fails=0;a.until=0;save();return 'ok'}
  a.fails++;
  if(a.fails>=5)a.until=nowTs()+Math.min(900,30*Math.pow(2,a.fails-5))*1000;
  save();return lockLeft()?'locked':'bad';
}
const validSecret=(type,s)=>type==='pin'?/^\d{4,6}$/.test(s):s.length>=8;
const secretHint=type=>type==='pin'?'4 to 6 digits':'at least 8 characters';
function secretInput(id,type,extra=''){
  return type==='pin'
   ?`<input id="${id}" class="pin" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]*" autocomplete="off" placeholder="••••" ${extra}>`
   :`<input id="${id}" type="password" autocomplete="current-password" placeholder="Password" ${extra}>`;
}

/* ================= lock screen ================= */
let locked=false;
function showAuth(){
  locked=true;ui.revealed=false;$('.app').hidden=true;$('nav').hidden=true;$('#pin').hidden=true;
  const el=$('#auth'),a=state.auth;el.hidden=false;
  el.innerHTML=`<form class="authbox" id="auth-form" autocomplete="off">
    <div class="coin sm" aria-hidden="true">₹</div>
    <h1>Save'N'Spend</h1>
    <p class="muted small">${state.profile.name?'Welcome back, '+esc(state.profile.name.split(' ')[0])+'.':'Welcome back.'} Enter your ${a.type==='pin'?'PIN':'password'} to open.</p>
    <label class="sr" for="auth-in">${a.type==='pin'?'PIN':'Password'}</label>
    ${secretInput('auth-in',a.type,'autofocus')}
    <p class="err" id="auth-msg" role="alert"></p>
    <button class="btn" type="submit" id="auth-go" style="width:100%">Unlock</button>
    <p class="small muted" style="margin-top:14px">Your data stays on this device. This screen keeps other people out of the app.</p>
  </form>`;
  tickLock();setTimeout(()=>{const i=$('#auth-in');i&&i.focus()},50);
}
let lockT=null;
function tickLock(){
  clearInterval(lockT);
  const m=$('#auth-msg'),b=$('#auth-go');if(!m)return;
  const upd=()=>{const l=lockLeft();if(l){m.textContent='Too many tries. Wait '+l+' seconds.';b.disabled=true}else{if(b.disabled)m.textContent='';b.disabled=false;clearInterval(lockT)}};
  upd();if(lockLeft())lockT=setInterval(upd,1000);
}
async function submitAuth(){
  const i=$('#auth-in'),m=$('#auth-msg'),r=await checkSecret(i.value);
  if(r==='ok'){locked=false;$('#auth').hidden=true;$('#auth').innerHTML='';enter();return}
  i.value='';
  if(r==='locked')tickLock();
  else m.textContent='That is not right. '+(5-state.auth.fails)+' tries left before a short wait.';
  i.focus();
}
function lockNow(){if(!state.auth||locked)return;clearTimeout(ui.timer);ui.flipped=false;showAuth()}

/* ================= reveal-balance dialog (same secret) ================= */
function openPin(after){
  if(!state.auth){ui.revealed=true;revealTimer();refresh();after&&after();return}
  ui.afterPin=after||null;ui.lastFocus=document.activeElement;
  const t=state.auth.type;
  $('#pin-t').textContent='Enter your '+(t==='pin'?'PIN':'password');
  const w=$('#pin-in-wrap');w.innerHTML=secretInput('pin-in',t);
  $('#pin-msg').textContent=lockLeft()?'Too many tries. Wait '+lockLeft()+' seconds.':'';
  $('#pin').hidden=false;$('#pin-in').focus();
}
function closePin(){$('#pin').hidden=true;ui.afterPin=null;const l=ui.lastFocus;if(l&&l.focus)l.focus()}
function revealTimer(){clearTimeout(ui.timer);ui.timer=setTimeout(hideBalance,20000)}
document.addEventListener('submit',async e=>{
  if(e.target.id!=='pin-form')return;
  e.preventDefault();
  const r=await checkSecret($('#pin-in').value),m=$('#pin-msg');
  if(r==='ok'){const f=ui.afterPin;closePin();ui.revealed=true;revealTimer();refresh();if(f)f()}
  else{$('#pin-in').value='';m.textContent=r==='locked'?'Too many tries. Wait '+lockLeft()+' seconds.':'That is not right.'}
});
document.addEventListener('click',e=>{if(e.target.id==='pin-x')closePin()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#pin').hidden)closePin()});

/* ================= onboarding ================= */
const ob={step:0,name:'',mobile:'',upi:'',type:'pin',bank:'',last4:'',bal:'',app:'any'};
function onboardView(){
  const box=$('#onboard');box.hidden=false;$('.app').hidden=true;$('nav').hidden=true;
  const dots=`<div class="dots" aria-label="Step ${ob.step+1} of 3">${[0,1,2].map(i=>`<i class="${i<=ob.step?'on':''}"></i>`).join('')}</div>`;
  let body='';
  if(ob.step===0)body=`<h2>Let's set you up</h2>
    <p class="muted small">Save'N'Spend tracks your money and tells you what is safe to spend. It does not move money. Everything stays on this phone.</p>
    <div class="field"><label for="o-name">Your name</label><input id="o-name" type="text" maxlength="40" autocomplete="name" value="${esc(ob.name)}"></div>
    <div class="field"><label for="o-mobile">Mobile number (optional)</label><input id="o-mobile" type="tel" inputmode="numeric" maxlength="14" value="${esc(ob.mobile)}"></div>
    <div class="field"><label for="o-upi">Your UPI ID (optional)</label><input id="o-upi" type="text" autocapitalize="none" placeholder="name@bank" value="${esc(ob.upi)}"></div>`;
  else if(ob.step===1)body=`<h2>Protect the app</h2>
    <p class="muted small">Choose how you will unlock it. This keeps other people out; it does not encrypt the data on your phone. If you forget it, your only way back in is a backup file you saved earlier.</p>
    <div class="seg" role="group" aria-label="Unlock method"><button type="button" class="chip" data-x="obtype:pin" aria-pressed="${ob.type==='pin'}">PIN</button><button type="button" class="chip" data-x="obtype:password" aria-pressed="${ob.type==='password'}">Password</button></div>
    <div class="field" style="margin-top:14px"><label for="o-s1">Choose a ${ob.type==='pin'?'PIN':'password'} (${secretHint(ob.type)})</label>${secretInput('o-s1',ob.type).replace('current-password','new-password')}</div>
    <div class="field"><label for="o-s2">Type it again</label>${secretInput('o-s2',ob.type).replace('current-password','new-password')}</div>`;
  else body=`<h2>Add your main bank account</h2>
    <p class="muted small">Type your balance as your bank shows it today. You can add more accounts later in Profile. The last 4 digits help match bank messages to the right account.</p>
    <div class="field"><label for="o-bank">Bank</label><input id="o-bank" type="text" maxlength="30" placeholder="e.g. HDFC Bank" value="${esc(ob.bank)}"></div>
    <div class="two"><div class="field"><label for="o-last4">Last 4 digits</label><input id="o-last4" type="text" inputmode="numeric" maxlength="4" placeholder="1234" value="${esc(ob.last4)}"></div>
    <div class="field"><label for="o-bal">Balance today (₹)</label><input id="o-bal" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(ob.bal)}"></div></div>
    <div class="field"><label for="o-app">Which app do you pay with?</label><select id="o-app">${optSel(UPI_APPS,ob.app)}</select></div>`;
  box.innerHTML=`<form class="onb" id="onb-form" autocomplete="off">${dots}${body}<p class="err" id="o-err" role="alert"></p>
    <div class="btnrow">${ob.step>0?'<button class="btn ghost" type="button" data-x="obback">Back</button>':''}<button class="btn" type="submit" style="flex:1">${ob.step<2?'Continue':'Start using Save\'N\'Spend'}</button></div></form>`;
  const f=box.querySelector('input,select');f&&f.focus({preventScroll:true});
}
function obRead(){
  const g=id=>{const e=document.getElementById(id);return e?e.value:null};
  if(g('o-name')!==null){ob.name=g('o-name').trim();ob.mobile=g('o-mobile').trim();ob.upi=g('o-upi').trim()}
  if(g('o-bank')!==null){ob.bank=g('o-bank').trim();ob.last4=g('o-last4').trim();ob.bal=g('o-bal');ob.app=g('o-app')}
}
document.addEventListener('submit',async e=>{
  if(e.target.id!=='onb-form')return;
  e.preventDefault();obRead();const err=$('#o-err');
  if(ob.step===0){
    if(!ob.name){err.textContent='Please enter your name.';return}
    if(ob.upi&&!/^[\w.\-]{2,}@[A-Za-z]{2,}$/.test(ob.upi)){err.textContent='That UPI ID does not look right. It looks like name@bank.';return}
    ob.step=1;onboardView();return;
  }
  if(ob.step===1){
    const a=val('o-s1'),b=val('o-s2');
    if(!validSecret(ob.type,a)){err.textContent='Use '+secretHint(ob.type)+'.';return}
    if(a!==b){err.textContent='The two entries do not match.';return}
    ob.secret=a;ob.step=2;onboardView();return;
  }
  const bal=parseFloat(ob.bal);
  if(!ob.bank){err.textContent='Enter the bank name.';return}
  if(ob.last4&&!/^\d{4}$/.test(ob.last4)){err.textContent='Last 4 digits must be 4 numbers.';return}
  if(!(bal>=0)){err.textContent='Enter your balance (0 is fine).';return}
  err.textContent='Saving…';
  state.auth=await makeAuth(ob.type,ob.secret);
  state.profile={name:ob.name,mobile:ob.mobile,upi:ob.upi};
  state.accounts=[{id:'a'+(nextId++),bank:ob.bank,last4:ob.last4,balance:bal,primary:true}];
  state.settings.upiApp=ob.app;state.onboarded=true;state.created=todayISO();
  ob.secret='';save();$('#onboard').hidden=true;$('#onboard').innerHTML='';
  enter(true);
});

/* ================= UPI links, scanner ================= */
function parseUpi(text){
  text=String(text||'').trim();
  if(!/^upi:\/\/pay/i.test(text))return null;
  try{
    const qs=text.slice(text.indexOf('?')+1),q=new URLSearchParams(qs);
    const vpa=q.get('pa');if(!vpa)return null;
    const am=parseFloat(q.get('am'));
    return {vpa,name:q.get('pn')||'',amt:am>0?am:'',note:q.get('tn')||'',raw:qs};
  }catch(e){return null}
}
async function decodePhoto(file){
  const bmp=await createImageBitmap(file);
  const sc=Math.min(1,1400/Math.max(bmp.width,bmp.height));
  const cv=document.createElement('canvas');cv.width=Math.round(bmp.width*sc);cv.height=Math.round(bmp.height*sc);
  const cx=cv.getContext('2d',{willReadFrequently:true});cx.drawImage(bmp,0,0,cv.width,cv.height);
  if('BarcodeDetector' in window){try{const r=await new BarcodeDetector({formats:['qr_code']}).detect(cv);if(r.length)return r[0].rawValue}catch(e){}}
  if(window.jsQR){const im=cx.getImageData(0,0,cv.width,cv.height);const r=jsQR(im.data,im.width,im.height);if(r)return r.data}
  return null;
}
const decodeQr=decodePhoto;
function upiLink(appKey,s,amt,note){
  const q=new URLSearchParams(s.raw||'');
  q.set('pa',s.vpa);if(!q.get('pn')&&s.name)q.set('pn',s.name);q.set('cu','INR');
  if(amt>0)q.set('am',(+amt).toFixed(2));
  if(note)q.set('tn',note.slice(0,50));
  const base={any:'upi://pay',gpay:'tez://upi/pay',phonepe:'phonepe://pay',paytm:'paytmmp://pay',bhim:'upi://pay'}[appKey]||'upi://pay';
  return base+'?'+q.toString();
}
let cam={stream:null,raf:0,det:null,cv:null,on:false,last:0};
function scanView(){
  setHTML('v-scan',`<div class="col">
    <div class="head"><h2>Scan to pay</h2><button class="btn small ghost" data-x="scanmanual">Enter details</button></div>
    <div class="scanbox"><video id="cam" playsinline muted></video><div class="frame"></div><div class="scanmsg" id="scan-msg" role="status">Starting camera…</div></div>
    <div class="btnrow"><button class="btn ghost" style="flex:1" data-x="scanphoto">Use a photo of the QR</button><button class="btn ghost" style="flex:1" data-x="scanpaste">Paste a UPI link</button></div>
    <form class="card" id="paste-form" hidden><div class="field"><label for="paste-in">UPI link (starts with upi://pay)</label><input id="paste-in" type="text" autocapitalize="none"></div><button class="btn small" type="submit">Use this link</button></form>
    <div class="small muted">Point the camera at a UPI QR code. Save'N'Spend reads who you are paying and how much, notes your intent, then opens ${state.settings.upiApp==='any'?'your phone\'s UPI app chooser':esc(appName(state.settings.upiApp))} so you can pay there. Nothing is sent anywhere else.</div>
  </div>`);
  startCamera();
}
async function startCamera(){
  stopCamera();
  const msg=$('#scan-msg'),v=$('#cam');if(!msg)return;
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){msg.textContent='This browser cannot open the camera. Use a photo or enter details.';return}
  try{cam.stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false})}
  catch(e){msg.textContent='Camera access was blocked. Allow it in browser settings, or use a photo.';return}
  if(ui.tab!=='scan'){cam.stream.getTracks().forEach(t=>t.stop());cam.stream=null;return}
  v.srcObject=cam.stream;try{await v.play()}catch(e){}
  cam.on=true;msg.textContent='Point at a UPI QR code';
  if('BarcodeDetector' in window){try{cam.det=new BarcodeDetector({formats:['qr_code']})}catch(e){cam.det=null}}
  cam.cv=document.createElement('canvas');
  const tick=async t=>{
    if(!cam.on)return;cam.raf=requestAnimationFrame(tick);
    if(t-cam.last<200||v.readyState<2)return;cam.last=t;
    let text=null;
    try{
      if(cam.det){const r=await cam.det.detect(v);if(r.length)text=r[0].rawValue}
      else if(window.jsQR){
        const w=Math.min(640,v.videoWidth),h=Math.round(v.videoHeight*w/v.videoWidth);cam.cv.width=w;cam.cv.height=h;
        const cx=cam.cv.getContext('2d',{willReadFrequently:true});cx.drawImage(v,0,0,w,h);
        const r=jsQR(cx.getImageData(0,0,w,h).data,w,h);if(r)text=r.data;
      }
    }catch(e){}
    if(text)onScanText(text);
  };
  cam.raf=requestAnimationFrame(tick);
}
function stopCamera(){
  cam.on=false;cancelAnimationFrame(cam.raf);
  if(cam.stream){cam.stream.getTracks().forEach(t=>t.stop());cam.stream=null}
  const v=document.getElementById('cam');if(v)v.srcObject=null;
}
function onScanText(text){
  const u=parseUpi(text);
  if(!u){const m=$('#scan-msg');if(m)m.textContent='That QR code is not a UPI payment code. Try another.';return false}
  stopCamera();ui.scan=u;ui.payBill=null;ui.payMode='out';go('pay');toast('Scanned '+(u.name||u.vpa));return true;
}
document.addEventListener('change',async e=>{
  if(e.target.id==='qr-in'){
    const f=e.target.files&&e.target.files[0];e.target.value='';if(!f)return;
    let t=null;try{t=await decodePhoto(f)}catch(_){}
    if(!t||!onScanText(t)){const m=$('#scan-msg');if(m)m.textContent=t?'That QR code is not a UPI payment code.':'No QR code found in that photo. Try a clearer one.'}
  }
  if(e.target.id==='restore-in'){
    const f=e.target.files&&e.target.files[0];e.target.value='';if(!f)return;
    try{
      const s=JSON.parse(await f.text());if(!s||s.v!==1||!Array.isArray(s.accounts))throw 0;
      localStorage.setItem(LS_KEY,JSON.stringify(s));location.reload();
    }catch(_){toast('That file is not a Save\'N\'Spend backup.')}
  }
});
document.addEventListener('submit',e=>{
  if(e.target.id!=='paste-form')return;e.preventDefault();
  if(!onScanText(val('paste-in')))toast('That is not a UPI payment link.');
});

/* ================= payments: record intent, hand off ================= */
function pay(){
  const inn=ui.payMode==='in',b=ui.payBill?state.bills.find(x=>x.id===ui.payBill):null,s=ui.scan;
  const open=state.bills.filter(x=>!x.paid&&!x.offline);
  const billAmt=x=>x.kind==='card'?(calc().plans[x.id]||{amt:x.amt}).amt:x.amt;
  const acct0=(b&&b.acct)||(primaryAcct()||{}).id;
  setHTML('v-pay',`<div class="col">
    <div class="head"><h2>${inn?'Money received':'Pay'}</h2><button class="btn small" data-go="scan">Scan UPI QR</button></div>
    <div class="seg" role="group" aria-label="Payment type"><button class="chip" data-x="mode:out" aria-pressed="${!inn}">I'm paying</button><button class="chip" data-x="mode:in" aria-pressed="${inn}">I received</button></div>
    ${!inn&&s?`<div class="verdict good"><b>${esc(s.name||'UPI payee')}</b><br><span class="small">UPI ID ${esc(s.vpa)}. Check this is who you mean to pay.</span></div>`:''}
    <form class="card" id="pay-form" autocomplete="off">
      ${inn?`
      <div class="field"><label for="p-name">Received from</label><input id="p-name" type="text" maxlength="40" placeholder="e.g. Salary, Ravi"></div>
      <div class="field"><label for="p-amt">Amount (₹)</label><input id="p-amt" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="0"></div>
      <div class="field"><label for="p-acct">Into account</label><select id="p-acct">${acctOpts(acct0)}</select></div>
      <div class="field"><label for="p-note">Note (optional)</label><input id="p-note" type="text" maxlength="120"></div>`
      :`
      <div class="field"><label for="p-who">Paying</label><select id="p-who"><option value="">A shop or a person</option>${open.map(x=>`<option value="${esc(x.id)}"${b&&b.id===x.id?' selected':''}>${esc(x.name)} (bill, ${fmt(billAmt(x))})</option>`).join('')}</select></div>
      <div id="p-free">
        <div class="field"><label for="p-name">Name</label><input id="p-name" type="text" maxlength="40" placeholder="e.g. Corner grocery" value="${s?esc(s.name||''):''}"></div>
        <div class="field"><label for="p-vpa">UPI ID</label><input id="p-vpa" type="text" autocapitalize="none" placeholder="name@bank" value="${s?esc(s.vpa):''}"></div>
        <div class="field"><label for="p-phone">Phone (optional)</label><input id="p-phone" type="tel" inputmode="numeric" maxlength="14"></div>
      </div>
      <div class="two">
        <div class="field"><label for="p-amt">Amount (₹)</label><input id="p-amt" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="0" value="${b?billAmt(b):(s&&s.amt?s.amt:'')}"></div>
        <div class="field" id="p-cat-w"><label for="p-cat">Category</label><select id="p-cat">${PAY_CATS.map(c=>`<option>${c}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label for="p-acct">Pay from</label><select id="p-acct">${acctOpts(acct0)}</select></div>
      <div class="field"><label for="p-note">Note (optional)</label><input id="p-note" type="text" maxlength="120" value="${s?esc(s.note||''):''}"></div>
      <div id="p-out" class="verdict plain"></div>`}
      <p class="err" id="p-err" role="alert"></p>
      <div class="btnrow">
        ${inn?'<button class="btn" type="submit" style="flex:1">Record money received</button>'
          :`<button class="btn" type="submit" data-how="app" style="flex:1" id="p-app">Note intent &amp; open ${state.settings.upiApp==='any'?'UPI app':esc(appName(state.settings.upiApp))}</button><button class="btn ghost" type="submit" data-how="done" id="p-done">I already paid</button>`}
      </div>
    </form>
    <div class="small muted">${inn?'This adds the amount to the account you pick. A bank message can later mark it verified.':'Save\'N\'Spend only records. The amount leaves your balance once you confirm you paid, or a bank message confirms it.'}</div>
  </div>`);
  if(inn)return;
  const who=$('#p-who'),amt=$('#p-amt'),cat=$('#p-cat'),from=$('#p-acct');
  const upd=()=>{
    const bill=state.bills.find(x=>x.id===who.value);
    if(bill){amt.value=billAmt(bill);cat.value=PAY_CATS[0];if(bill.acct)from.value=bill.acct}
    $('#p-free').hidden=!!bill;$('#p-cat-w').hidden=!!bill;
    const a=parseFloat(amt.value),o=$('#p-out');
    const [k,m]=judge(a,bill?'Bills':cat.value,bill?bill.id:null);o.className='verdict '+k;o.textContent=m;
    const vp=$('#p-vpa').value.trim();$('#p-app').hidden=!(bill?true:!!vp);
  };
  [who,amt,cat,from,$('#p-vpa')].forEach(e=>e.addEventListener('input',upd));upd();
}
let payHow='app';
document.addEventListener('click',e=>{const b=e.target.closest('#pay-form button[type=submit]');if(b)payHow=b.dataset.how||'app'});
document.addEventListener('submit',e=>{
  if(e.target.id!=='pay-form')return;e.preventDefault();
  const err=$('#p-err');err.textContent='';
  const a=parseFloat(val('p-amt')),ac=acctOf(val('p-acct')),note=val('p-note').trim();
  if(!ac){err.textContent='Add a bank account in Profile first.';return}
  if(!(a>0)){err.textContent='Enter the amount.';return}
  if(ui.payMode==='in'){
    const t=addTx({name:val('p-name').trim()||'Money received',cat:'Income',amt:a,kind:'in',via:'UPI',acct:ac.id,status:'paid'});
    ac.balance+=a;if(note)state.notes[t.id]=note;
    toast('Added '+fmt(a)+' to '+ac.bank);go('home');return;
  }
  const bill=state.bills.find(x=>x.id===val('p-who')),vpa=val('p-vpa').trim();
  if(!bill&&vpa&&!/^[\w.\-]{2,}@[A-Za-z]{2,}$/.test(vpa)){err.textContent='That UPI ID does not look right. It looks like name@bank.';return}
  if(!bill&&!val('p-name').trim()&&!vpa){err.textContent='Enter who you are paying.';return}
  if(a>ac.balance){err.textContent='This is more than the balance recorded in '+ac.bank+'. Update it in Profile if it is out of date.';return}
  const name=bill?bill.name:(val('p-name').trim()||vpa);
  const t=addTx({name,cat:bill?'Bills':val('p-cat'),amt:a,via:'UPI',acct:ac.id,status:'intent',intentAt:nowTs(),vpa:bill?undefined:vpa||undefined,phone:bill?undefined:val('p-phone').trim()||undefined,billId:bill?bill.id:undefined,appUsed:state.settings.upiApp});
  if(note)state.notes[t.id]=note;
  const s=ui.scan||{vpa,name,raw:''};s.vpa=vpa||s.vpa;
  ui.payBill=null;
  if(payHow==='done'){confirmIntent(t.id,true);ui.scan=null;go('home');return}
  if(!bill&&vpa){
    const link=upiLink(state.settings.upiApp,{...s,vpa,name:s.name||name},a,note);ui.scan=null;
    save();toast('Intent noted. Opening '+appName(state.settings.upiApp)+'…');go('home');
    setTimeout(()=>{location.href=link},350);
    return;
  }
  ui.scan=null;save();toast('Intent noted. Pay it in your bank or UPI app, then confirm here.');go('home');
});
/* intent -> paid (balance moves now) */
function confirmIntent(id,quiet){
  const t=state.tx.find(x=>x.id===id);if(!t||t.status!=='intent')return;
  const a=acctOf(t.acct);if(a)a.balance+=t.kind==='in'?t.amt:-t.amt;
  t.status='paid';t.paidAt=nowTs();
  const b=t.billId&&state.bills.find(x=>x.id===t.billId);
  if(b&&!b.paid)settle(b,b.kind==='card'?t.amt:undefined);
  if(!quiet)toast('Recorded '+fmt(t.amt)+' to '+t.name);
}
function cancelIntent(id){state.tx=state.tx.filter(x=>x.id!==id);delete state.notes[id]}

/* ================= bank-message (SMS) parsing ================= */
const BANKS=['HDFC','SBI','ICICI','Axis','Kotak','PNB','Bank of Baroda','BOB','Canara','IDFC','Yes Bank','IndusInd','Federal','Union Bank','IDBI','Indian Bank','Bandhan','AU Small','RBL','Paytm Payments','Airtel Payments'];
function parseSms(raw){
  const text=String(raw||'').replace(/\s+/g,' ').trim();if(text.length<15)return null;
  if(/\b(otp|one[- ]time password|verification code|cvv|do not share|never share)\b/i.test(text)&&!/\b(debited|credited)\b/i.test(text))return null;
  const card=/credit card|cc\b/i.test(text);
  const t=text.replace(/credit card/ig,'card');
  const d=t.search(/\b(debited|debit|spent|withdrawn|sent|paid|purchase|dr\b)/i);
  const c=t.search(/\b(credited|credit|received|deposited|cr\b)/i);
  if(d<0&&c<0)return null;
  const dir=(d>=0&&(c<0||d<c))?'debit':'credit';
  let amt=null;
  for(const m of t.matchAll(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/ig)){
    const before=t.slice(Math.max(0,m.index-22),m.index);
    if(/bal|avl|available|limit|outstanding/i.test(before))continue;
    amt=parseFloat(m[1].replace(/,/g,''));break;
  }
  if(!(amt>0))return null;
  const bm=t.match(/(?:avl\.?\s*bal(?:ance)?|available\s*bal(?:ance)?|bal(?:ance)?)\s*(?:is|:|-)?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const lm=t.match(/(?:a\/c|acct?|account|card)\.?\s*(?:no\.?|number)?\s*(?:ending(?:\s+with|\s+in)?)?\s*[:\-]?\s*(?:[xX*•.]+)?\s*(\d{4})\b/i);
  const vm=t.match(/([a-z0-9._-]{2,}@[a-z][a-z0-9]{1,})/i);
  const rm=t.match(/(?:ref(?:erence)?(?:\s*(?:no|number|id))?\.?|upi\s*ref|rrn|utr)\s*[:.\-]?\s*(\d{9,12})/i)||t.match(/\b(\d{12})\b/);
  const nm=t.match(/\b(?:to|from|by|trf to|paid to|received from)\s+(?:vpa\s+)?([A-Za-z][A-Za-z0-9 .&'_-]{1,28}?)(?=\s+(?:on|ref|upi|via|avl|vpa|a\/c|bal|\d)|[.,;(]|$)/i);
  const bank=BANKS.find(b=>new RegExp('\\b'+b+'\\b','i').test(t))||'';
  let name=nm?nm[1].trim():'';if(vm&&name.includes('@'))name='';
  return {dir,amt,bal:bm?parseFloat(bm[1].replace(/,/g,'')):null,last4:lm?lm[1]:'',vpa:vm?vm[1]:'',ref:rm?rm[1]:'',name,bank,card};
}
function acctFromSms(p){
  if(p.last4){const a=state.accounts.find(x=>x.last4===p.last4);if(a)return a}
  if(p.bank){const l=state.accounts.filter(x=>x.bank.toLowerCase().includes(p.bank.toLowerCase())||p.bank.toLowerCase().includes(x.bank.toLowerCase().split(' ')[0]));if(l.length===1)return l[0]}
  return state.accounts.length===1?state.accounts[0]:null;
}
/* Returns a short result string for the UI: matched | queued | skipped | duplicate | consent */
function processSms(raw,meta){
  if(!state.settings.smsConsent)return {ok:false,result:'consent'};
  const p=parseSms(raw);if(!p)return {ok:true,result:'skipped'};
  state.smsSeen=state.smsSeen||[];
  const key=(p.ref||'')+'|'+p.dir+'|'+p.amt+'|'+(p.last4||'')+'|'+(p.ref?'':String(raw).replace(/\s+/g,'').slice(0,60));
  if(state.smsSeen.includes(key))return {ok:true,result:'duplicate'};
  state.smsSeen.push(key);if(state.smsSeen.length>300)state.smsSeen.shift();
  const a=p.card?null:acctFromSms(p);
  if(a&&p.bal!=null)a.smsBal={amt:p.bal,ts:nowTs()};
  const kind=p.dir==='debit'?'out':'in',cutoff=daysAgoISO(3);
  const cand=state.tx.filter(t=>t.kind===kind&&(t.status==='intent'||t.status==='paid')&&Math.abs(t.amt-p.amt)<0.5&&t.iso>=cutoff&&(!a||!t.acct||t.acct===a.id)&&t.via!=='Cash'&&t.via!=='Offline');
  cand.sort((x,y)=>((y.vpa&&p.vpa&&y.vpa.toLowerCase()===p.vpa.toLowerCase())-(x.vpa&&p.vpa&&x.vpa.toLowerCase()===p.vpa.toLowerCase()))||(y.intentAt||y.paidAt||0)-(x.intentAt||x.paidAt||0));
  const m=cand[0];
  if(m){
    if(m.status==='intent')confirmIntent(m.id,true);
    m.status='verified';m.verifiedAt=nowTs();m.verifiedBy='sms';if(p.ref)m.ref=p.ref;
    save();return {ok:true,result:'matched',tx:m};
  }
  state.inbox.unshift({id:'m'+(nextId++),dir:p.dir,amt:p.amt,acct:a?a.id:null,name:p.name||p.vpa||(p.dir==='debit'?'Bank debit':'Bank credit'),vpa:p.vpa,ref:p.ref,card:p.card,iso:TODAY,ts:nowTs(),raw:String(raw).slice(0,400),src:(meta&&meta.src)||'paste'});
  save();return {ok:true,result:'queued'};
}
window.ingestSms=(text,meta)=>{const r=processSms(text,meta);if(ui.tab==='home'||ui.tab==='recon'||ui.tab==='profile')refresh();return r};
function ingestMany(blob,src){
  if(!state.settings.smsConsent){toast('Turn on bank message reading first.');return}
  const parts=String(blob).split(/\n\s*\n+/).map(x=>x.trim()).filter(Boolean);
  const n={matched:0,queued:0,skipped:0,duplicate:0};
  (parts.length?parts:[blob]).forEach(x=>{const r=processSms(x,{src});if(n[r.result]!=null)n[r.result]++});
  const bits=[];
  if(n.matched)bits.push(n.matched+' verified');if(n.queued)bits.push(n.queued+' to review');if(n.duplicate)bits.push(n.duplicate+' already seen');if(n.skipped)bits.push(n.skipped+' ignored (not a bank debit or credit)');
  toast(bits.join(', ')||'Nothing found in that text.');
  refresh();
}
function addFromInbox(id){
  const i=state.inbox.find(x=>x.id===id);if(!i)return;
  const a=acctOf(i.acct);
  addTx({name:i.name,cat:i.dir==='debit'?'Other':'Income',amt:i.amt,kind:i.dir==='debit'?'out':'in',via:'UPI',acct:a&&a.id,status:'verified',verifiedBy:'sms',vpa:i.vpa||undefined,ref:i.ref||undefined,iso:i.iso});
  if(a&&!i.card)a.balance+=i.dir==='debit'?-i.amt:i.amt;
  state.inbox=state.inbox.filter(x=>x.id!==id);
}

/* ================= verification queue & daily check ================= */
const unverified=()=>state.tx.filter(NEEDS_BANK);
const reconTimeNow=()=>hhmm()>=state.settings.reconTime;
function missedDays(){
  const from=state.created>daysAgoISO(7)?state.created:daysAgoISO(7),out=[];
  for(let d=from;d<TODAY;){if(!state.recon[d])out.push(d);const x=new Date(d+'T00:00:00');x.setDate(x.getDate()+1);d=iso(x)}
  return out;
}
const doneToday=()=>!!(state.recon[TODAY]&&state.recon[TODAY].done);
const checkDue=()=>!doneToday()&&reconTimeNow();
function streak(){
  let n=0,d=doneToday()?TODAY:daysAgoISO(1);
  while(state.recon[d]&&state.recon[d].done){n++;const x=new Date(d+'T00:00:00');x.setDate(x.getDate()-1);d=iso(x)}
  return n;
}
function homeAlerts(){
  let h='';
  state.tx.filter(t=>t.status==='intent').slice(0,3).forEach(t=>{
    const stale=(nowTs()-(t.intentAt||0))>6*3600e3;
    h+=`<div class="card alert"><div class="name">Did you pay ${esc(t.name)}?</div>
      <div class="small muted">${fmt(t.amt)} from ${esc(acctLabel(acctOf(t.acct)))} · noted ${stale?'a while ago':'just now'}. Your balance changes only once you confirm.</div>
      <div class="btnrow" style="margin-top:10px"><button class="btn small" data-act="intentyes:${t.id}">Yes, I paid</button><button class="btn small ghost" data-act="intentno:${t.id}">No, cancel</button></div></div>`;
  });
  const inbox=state.inbox.length,unv=unverified().length;
  if(inbox)h+=`<button class="card alert linkcard" data-go="recon"><div class="name">${inbox} bank message${inbox>1?'s':''} to review</div><div class="small muted">Money moved that is not in your records yet. Tap to add or ignore.</div></button>`;
  if(checkDue())h+=`<button class="card alert linkcard" data-go="recon"><div class="name">End-of-day check${missedDays().length?' ('+missedDays().length+' earlier day'+(missedDays().length>1?'s':'')+' missed)':''}</div><div class="small muted">Compare your bank statement with the app so ${esc(monthName())}'s numbers stay right.</div></button>`;
  else if(unv)h+=`<button class="card alert linkcard" data-go="recon"><div class="name">${unv} payment${unv>1?'s':''} not yet verified</div><div class="small muted">Confirm them against a bank message or statement.</div></button>`;
  return h?`<div class="col" style="gap:10px">${h}</div>`:'';
}
ACTS.intentyes=id=>{confirmIntent(+id);refresh()};
ACTS.intentno=id=>{cancelIntent(+id);toast('Cancelled. Nothing was recorded.');refresh()};

const rc={vals:{},stage:'enter',fix:null};
function reconView(){
  const inbox=state.inbox,unv=unverified(),done=doneToday(),miss=missedDays();
  const inboxH=inbox.length?`<div class="card"><h2>Bank messages to review</h2>${inbox.map(i=>`<div class="row"><div class="grow"><div class="name">${esc(i.name)}</div><div class="small muted">${i.dir==='debit'?'Debited':'Credited'} · ${esc(acctLabel(i.acct?acctOf(i.acct):null))}${i.card?' (card)':''} · ${dateLabel(i.iso)}${i.ref?' · ref '+esc(i.ref):''}</div></div><span class="amt${i.dir==='credit'?' tx-in':''}">${i.dir==='credit'?'+':'−'}${fmt(i.amt)}</span></div>
      <div class="btnrow" style="padding:0 0 10px"><button class="btn small" data-act="inboxadd:${i.id}">Add to records</button><button class="btn small ghost" data-act="inboxno:${i.id}">Ignore</button></div>`).join('')}</div>`:'';
  const unvH=unv.length?`<div class="card"><h2>Needs verification</h2><p class="small muted" style="margin-bottom:8px">Tick these off when you see them in a bank message or statement. If no message arrived, check your bank app.</p>${unv.slice(0,30).map(t=>`<div class="row"><div class="grow"><div class="name">${esc(t.name)}</div><div class="small muted">${dateLabel(t.iso)} · ${esc(acctLabel(acctOf(t.acct)))}</div></div><span class="amt${t.kind==='in'?' tx-in':''}">${t.kind==='in'?'+':'−'}${fmt(t.amt)}</span></div>
      <div class="btnrow" style="padding:0 0 10px"><button class="btn small" data-act="verify:${t.id}">I see it in my bank</button>${t.billId?'':`<button class="btn small ghost" data-act="unrec:${t.id}">It did not happen</button>`}</div>`).join('')}${unv.length>30?'<p class="small muted">Showing the 30 most recent.</p>':''}</div>`:'';
  const accs=state.accounts;
  let checkH='';
  if(done){
    const r=state.recon[TODAY];
    checkH=`<div class="verdict good"><b>Today's check is done.</b><br><span class="small">${r.n||0} account${(r.n||0)===1?'':'s'} checked at ${esc(r.at||'')}. Streak: ${streak()} day${streak()===1?'':'s'}.</span></div><button class="btn ghost" data-x="rcredo">Check again</button>`;
  }else{
    checkH=`<div class="card"><h2>Compare with your bank</h2>
      <p class="small muted" style="margin-bottom:12px">Open your bank app or statement and type the balance it shows right now for each account.${miss.length?' This also covers '+miss.length+' earlier day'+(miss.length>1?'s':'')+' you missed.':''}</p>
      <form id="rc-form" autocomplete="off">${accs.map(a=>{
        const sb=a.smsBal&&isoOfTs(a.smsBal.ts)===TODAY?a.smsBal.amt:null;
        return `<div class="field"><label for="rc-${esc(a.id)}">${esc(acctLabel(a))}</label><input id="rc-${esc(a.id)}" data-rc="${esc(a.id)}" type="number" inputmode="decimal" step="0.01" placeholder="Balance in bank (₹)" value="${rc.vals[a.id]??''}">${sb!=null?`<div class="small muted">Latest bank message says ${fmt(sb)}. <button type="button" class="linkbtn" data-x="rcfill:${esc(a.id)}:${sb}">Use it</button></div>`:''}</div>`}).join('')}
      <p class="err" id="rc-err" role="alert"></p><button class="btn" type="submit">Compare</button></form></div>
      ${rc.stage==='result'?rcResult():''}`;
  }
  setHTML('v-recon',`<div class="col"><div class="head"><h2>Daily check</h2><button class="btn small ghost" data-go="home">Back</button></div>
    <div class="small muted">Each evening, compare your bank with the app so nothing is missing. ${state.settings.reconTime?'Your reminder time is '+esc(state.settings.reconTime)+'.':''}</div>
    ${inboxH}${unvH}${checkH}</div>`);
}
function rcResult(){
  const rows=state.accounts.map(a=>{
    const v=rc.vals[a.id];if(v===''||v==null||isNaN(v))return '';
    const diff=Math.round((v-a.balance)*100)/100;
    if(Math.abs(diff)<0.5)return `<div class="row"><div class="grow"><div class="name">${esc(acctLabel(a))}</div><div class="small good-text">Matches. Bank ${fmt(v)}.</div></div><span class="pill good">Match</span></div>`;
    const fx=rc.fix===a.id;
    return `<div class="rcdiff"><div class="name">${esc(acctLabel(a))}</div>
      <div class="small">App says ${fmt(a.balance)}, bank says ${fmt(v)}. ${diff<0?'Bank is '+fmt(-diff)+' lower: a payment may be missing from the app.':'Bank is '+fmt(diff)+' higher: money received may be missing.'}</div>
      ${fx?`<form class="noteform" data-fixform="${esc(a.id)}"><div class="field"><label for="fx-name">${diff<0?'Paid to':'Received from'}</label><input id="fx-name" type="text" maxlength="40" placeholder="${diff<0?'Shop or person':'Who sent it'}"></div>
        <div class="field"><label for="fx-amt">Amount (₹)</label><input id="fx-amt" type="number" step="0.01" inputmode="decimal" value="${Math.abs(diff)}"></div>
        <div class="btnrow"><button class="btn small" type="submit">Add it</button><button class="btn small ghost" type="button" data-x="rcfix:">Cancel</button></div></form>`
      :`<div class="btnrow" style="margin-top:8px"><button class="btn small" data-x="rcfix:${esc(a.id)}">Add the missing ${diff<0?'payment':'receipt'}</button><button class="btn small ghost" data-x="rcadj:${esc(a.id)}">Just set balance to ${fmt(v)}</button></div>`}</div>`;
  }).join('');
  const clear=state.accounts.every(a=>{const v=rc.vals[a.id];return v===''||v==null||isNaN(v)||Math.abs(v-a.balance)<0.5});
  return `<div class="card"><h2>Result</h2>${rows}${clear?`<button class="btn" style="margin-top:12px" data-x="rcfinish">Mark today's check done</button>`:'<p class="small muted" style="margin-top:10px">Fix each difference above, then finish the check.</p>'}</div>`;
}
function rcReadVals(){state.accounts.forEach(a=>{const e=document.getElementById('rc-'+a.id);if(e)rc.vals[a.id]=e.value===''?'':parseFloat(e.value)})}
document.addEventListener('submit',e=>{
  if(e.target.id==='rc-form'){
    e.preventDefault();rcReadVals();
    if(!state.accounts.some(a=>rc.vals[a.id]!==''&&rc.vals[a.id]!=null&&!isNaN(rc.vals[a.id]))){$('#rc-err').textContent='Enter at least one bank balance.';return}
    rc.stage='result';rc.fix=null;reconView();return;
  }
  if(e.target.dataset&&e.target.dataset.fixform){
    e.preventDefault();
    const a=acctOf(e.target.dataset.fixform),v=rc.vals[a.id],diff=Math.round((v-a.balance)*100)/100,amt=parseFloat(val('fx-amt'));
    if(!(amt>0)){toast('Enter an amount.');return}
    const out=diff<0;
    addTx({name:val('fx-name').trim()||(out?'Payment found at bank':'Received found at bank'),cat:out?'Other':'Income',amt,kind:out?'out':'in',via:'Bank check',acct:a.id,status:'verified',verifiedBy:'check'});
    a.balance+=out?-amt:amt;rc.fix=null;reconView();
  }
});
function finishCheck(){
  rcReadVals();
  const n=state.accounts.filter(a=>rc.vals[a.id]!==''&&rc.vals[a.id]!=null&&!isNaN(rc.vals[a.id])).length;
  miss=missedDays();
  miss.forEach(d=>{state.recon[d]={done:false,skipped:true,by:TODAY}});
  state.recon[TODAY]={done:true,at:hhmm(),n};
  rc.vals={};rc.stage='enter';rc.fix=null;
  toast('Daily check done. Streak '+streak()+' day'+(streak()===1?'':'s')+'.');
  reconView();
}
var miss;
ACTS.inboxadd=id=>{addFromInbox(id);toast('Added to your records');refresh()};
ACTS.inboxno=id=>{state.inbox=state.inbox.filter(x=>x.id!==id);refresh()};
ACTS.verify=id=>{const t=state.tx.find(x=>String(x.id)===id);if(t){t.status='verified';t.verifiedBy='manual';t.verifiedAt=nowTs()}refresh()};
ACTS.unrec=id=>{
  const t=state.tx.find(x=>String(x.id)===id);if(!t)return;
  const a=acctOf(t.acct);if(a)a.balance+=t.kind==='in'?-t.amt:t.amt;
  state.tx=state.tx.filter(x=>x!==t);delete state.notes[t.id];toast('Removed. Balance put back.');refresh();
};

/* ================= profile ================= */
function acctRows(){
  return state.accounts.map(a=>{
    const key='acct:'+a.id;
    const front=`<div class="row"><div class="grow"><div class="name">${esc(a.bank)}${a.primary?' <span class="pill plain">Main</span>':''}</div><div class="small muted">${a.last4?'Ending '+esc(a.last4):'No digits saved'}</div></div><span class="amt">${mask(a.balance)}</span>${chev(key,a.bank)}</div>`;
    const acts=actBtn('edit','acctedit:'+a.id,'Edit')+(a.primary?'':actBtn('edit','acctmain:'+a.id,'Make main'))+(state.accounts.length>1?actBtn('del','acctrm:'+a.id,ui.rm===key?'Confirm':'Remove'):'');
    return swipeWrap(key,1+(a.primary?0:1)+(state.accounts.length>1?1:0),front,acts,false);
  }).join('');
}
function acctForm(){
  const ea=ui.editAcct?state.accounts.find(x=>x.id===ui.editAcct):null;
  if(!ui.acctForm&&!ea)return '';
  const canBal=!ea||ui.revealed;
  return `<form class="card" id="acct-form" autocomplete="off"><h2>${ea?'Edit account':'Add account'}</h2>
    <div class="field"><label for="ac-bank">Bank</label><input id="ac-bank" type="text" maxlength="30" value="${ea?esc(ea.bank):''}"></div>
    <div class="two"><div class="field"><label for="ac-last4">Last 4 digits</label><input id="ac-last4" type="text" inputmode="numeric" maxlength="4" value="${ea?esc(ea.last4||''):''}"></div>
    ${canBal?`<div class="field"><label for="ac-bal">Balance (₹)</label><input id="ac-bal" type="number" inputmode="decimal" step="0.01" value="${ea?ea.balance:''}"></div>`:`<div class="field"><label>Balance</label><button type="button" class="btn ghost small" data-info>Confirm it's you to edit</button></div>`}</div>
    <p class="err" id="ac-err" role="alert"></p><div class="btnrow"><button class="btn" type="submit">${ea?'Save':'Add account'}</button><button class="btn ghost" type="button" data-act="acctclose">Cancel</button></div></form>`;
}
ACTS.acctadd=()=>{ui.acctForm=true;ui.editAcct=null;refresh()};
ACTS.acctclose=()=>{ui.acctForm=false;ui.editAcct=null;refresh()};
ACTS.acctedit=id=>{ui.editAcct=id;ui.acctForm=false;ui.openRow=null;refresh();window.scrollTo(0,0)};
ACTS.acctmain=id=>{state.accounts.forEach(a=>a.primary=a.id===id);ui.openRow=null;refresh()};
ACTS.acctrm=id=>{
  const key='acct:'+id;
  if(ui.rm===key){
    state.accounts=state.accounts.filter(a=>a.id!==id);if(!state.accounts.some(a=>a.primary))state.accounts[0].primary=true;
    state.bills.forEach(b=>{if(b.acct===id)b.acct=primaryAcct().id});ui.rm=null;ui.openRow=null;toast('Account removed')
  }else ui.rm=key;
  refresh();
};
document.addEventListener('submit',e=>{
  if(e.target.id!=='acct-form')return;e.preventDefault();
  const bank=val('ac-bank').trim(),l4=val('ac-last4').trim(),err=$('#ac-err'),ea=ui.editAcct?state.accounts.find(x=>x.id===ui.editAcct):null;
  if(!bank){err.textContent='Enter the bank name.';return}
  if(l4&&!/^\d{4}$/.test(l4)){err.textContent='Last 4 digits must be 4 numbers.';return}
  const balEl=document.getElementById('ac-bal'),bal=balEl?parseFloat(balEl.value):null;
  if(balEl&&!(bal>=0||bal<0)){err.textContent='Enter the balance.';return}
  if(ea){ea.bank=bank;ea.last4=l4;if(balEl)ea.balance=bal;ui.editAcct=null;toast('Account updated')}
  else{state.accounts.push({id:'a'+(nextId++),bank,last4:l4,balance:bal||0,primary:!state.accounts.length});ui.acctForm=false;toast(bank+' added')}
  refresh();
});

function profileView(){
  const p=state.profile,s=state.settings,a=state.auth;
  setHTML('v-profile',`<div class="col">
    <h2 style="font-size:22px">Profile</h2>
    <form class="card" id="prof-form" autocomplete="off"><h2>You</h2>
      <div class="field"><label for="pf-name">Name</label><input id="pf-name" type="text" maxlength="40" value="${esc(p.name)}"></div>
      <div class="two"><div class="field"><label for="pf-mobile">Mobile</label><input id="pf-mobile" type="tel" inputmode="numeric" maxlength="14" value="${esc(p.mobile)}"></div>
      <div class="field"><label for="pf-upi">Your UPI ID</label><input id="pf-upi" type="text" autocapitalize="none" value="${esc(p.upi)}"></div></div>
      <div class="field"><label for="pf-app">Favourite payment app</label><select id="pf-app">${optSel(UPI_APPS,s.upiApp)}</select></div>
      <button class="btn small" type="submit">Save</button></form>

    <div class="card"><div class="head" style="margin-bottom:6px"><h2 style="margin:0">Bank accounts</h2><button class="btn small" data-act="acctadd">Add</button></div>
      <p class="small muted" style="margin-bottom:8px">Balances are entered by you and kept up to date by your payments and the daily check. Tap the eye on Home to see totals.</p>${acctRows()}</div>
    ${acctForm()}

    <div class="card"><h2>Bank messages</h2>
      <p class="small muted">Banks text you for every debit and credit. With your permission, Save'N'Spend reads those messages to mark payments verified and to catch money you forgot to record. Only text you give it here is read, and it never leaves this phone. Web apps cannot read your inbox on their own, so you share or paste the messages (details below).</p>
      <div class="row" style="border-top:0"><div class="grow"><div class="name">Read bank messages</div><div class="small muted">${s.smsConsent?'On. Messages you share or paste are read.':'Off. Nothing is read.'}</div></div><button class="btn small ${s.smsConsent?'ghost':''}" data-x="smstoggle">${s.smsConsent?'Turn off':'Allow'}</button></div>
      ${s.smsConsent?`<div class="field" style="margin-top:8px"><label for="sms-in">Paste one or more bank messages (separate with a blank line)</label><textarea id="sms-in" rows="4" placeholder="Rs.450.00 debited from A/c XX1234 on 29-11-26 to VPA shop@ybl. UPI Ref 123456789012."></textarea></div>
      <div class="btnrow"><button class="btn small" data-x="smsread">Read messages</button><button class="btn small ghost" data-x="smsclip">Paste from clipboard</button></div>
      <p class="small muted" style="margin-top:10px"><b>Easiest on Android:</b> install the app, then in your messages app long-press a bank SMS, choose Share, and pick Save'N'Spend. It is read straight away.</p>`:''}
      <div class="row"><div class="grow"><div class="name">To review</div><div class="small muted">${state.inbox.length} message${state.inbox.length===1?'':'s'} · ${unverified().length} unverified payment${unverified().length===1?'':'s'}</div></div><button class="btn small ghost" data-go="recon">Open</button></div>
    </div>

    <div class="card"><h2>Daily check</h2>
      <p class="small muted" style="margin-bottom:10px">An evening nudge to compare your bank with the app. Streak: ${streak()} day${streak()===1?'':'s'}.</p>
      <div class="two"><div class="field"><label for="rt">Check time</label><input id="rt" type="time" value="${esc(s.reconTime)}"></div>
      <div class="field"><label>Reminder</label><button class="btn small ${s.remind?'':'ghost'}" type="button" data-x="remind">${s.remind?'On':'Off'}</button></div></div>
      <p class="small muted">Reminders only appear while the app is open or running in the background of your phone. A web app cannot wake itself up when closed, so the Home screen also shows a card when your check is due.</p>
      <button class="btn small ghost" data-go="recon" style="margin-top:8px">Do the check now</button></div>

    <div class="card"><h2>Security</h2>
      <p class="small muted" style="margin-bottom:10px">You unlock with a ${a.type==='pin'?'PIN':'password'}. The app locks itself after it has been in the background.</p>
      <div class="field"><label for="al">Lock after leaving the app for</label><select id="al">${optSel([[0,'Immediately'],[60,'1 minute'],[300,'5 minutes'],[900,'15 minutes']],a.autolock)}</select></div>
      <div class="btnrow"><button class="btn small ghost" data-x="lockme">Lock now</button><button class="btn small ghost" data-x="chsecret">Change ${a.type==='pin'?'PIN':'password'}</button></div>
      ${ui.chSecret?`<form id="ch-form" class="noteform" autocomplete="off"><div class="field"><label for="ch-old">Current</label>${secretInput('ch-old',a.type)}</div><div class="field"><label for="ch-new">New (${secretHint(a.type)})</label>${secretInput('ch-new',a.type).replace('current-password','new-password')}</div><p class="err" id="ch-err" role="alert"></p><button class="btn small" type="submit">Save</button></form>`:''}
    </div>

    <div class="card"><h2>Your data</h2>
      <p class="small muted" style="margin-bottom:10px">Everything is stored only in this browser on this phone. Clearing browser data or uninstalling can erase it, so save a backup now and then.</p>
      <div class="btnrow"><button class="btn small" data-x="backup">Save a backup</button><button class="btn small ghost" data-x="restore">Restore backup</button>${ui.installEvt?'<button class="btn small ghost" data-x="install">Install app</button>':''}</div>
      <button class="btn small ghost" style="margin-top:10px;color:var(--crit)" data-x="erase">${ui.eraseArm?'Tap again to erase everything':'Erase all data'}</button>
    </div>
    <div class="small muted" style="text-align:center">Save'N'Spend prototype · tracks money, never moves it</div>
  </div>`);
}
document.addEventListener('submit',async e=>{
  if(e.target.id==='prof-form'){
    e.preventDefault();const u=val('pf-upi').trim();
    if(u&&!/^[\w.\-]{2,}@[A-Za-z]{2,}$/.test(u)){toast('That UPI ID does not look right.');return}
    state.profile={name:val('pf-name').trim()||state.profile.name,mobile:val('pf-mobile').trim(),upi:u};
    state.settings.upiApp=val('pf-app');toast('Saved');refresh();
  }
  if(e.target.id==='ch-form'){
    e.preventDefault();const t=state.auth.type,err=$('#ch-err'),n=val('ch-new');
    if(!validSecret(t,n)){err.textContent='Use '+secretHint(t)+'.';return}
    const r=await checkSecret(val('ch-old'));
    if(r!=='ok'){err.textContent=r==='locked'?'Too many tries. Wait a moment.':'Current '+(t==='pin'?'PIN':'password')+' is not right.';return}
    const keep=state.auth.autolock;state.auth=await makeAuth(t,n);state.auth.autolock=keep;ui.chSecret=false;toast('Changed');refresh();
  }
});
document.addEventListener('change',e=>{
  if(e.target.id==='rt'){state.settings.reconTime=e.target.value||'21:00';save()}
  if(e.target.id==='al'){state.auth.autolock=+e.target.value;save()}
  if(e.target.id==='pf-app'){}
});

/* ================= generic [data-x] actions ================= */
const X={
  obtype:v=>{obRead();ob.type=v;onboardView()},
  obback:()=>{obRead();ob.step=Math.max(0,ob.step-1);onboardView()},
  mode:v=>{ui.payMode=v;ui.payBill=null;ui.scan=v==='in'?null:ui.scan;pay()},
  scanmanual:()=>{ui.scan=null;ui.payBill=null;ui.payMode='out';go('pay')},
  scanphoto:()=>$('#qr-in').click(),
  scanpaste:()=>{const f=$('#paste-form');f.hidden=!f.hidden;if(!f.hidden)$('#paste-in').focus()},
  smstoggle:()=>{state.settings.smsConsent=!state.settings.smsConsent;toast(state.settings.smsConsent?'Bank message reading is on':'Bank message reading is off');refresh()},
  smsread:()=>{const t=val('sms-in');if(!t.trim()){toast('Paste a message first.');return}ingestMany(t,'paste')},
  smsclip:async()=>{try{const t=await navigator.clipboard.readText();if(!t.trim()){toast('Clipboard is empty.');return}ingestMany(t,'clipboard')}catch(e){toast('Your browser did not allow clipboard access. Paste into the box instead.')}},
  remind:async()=>{
    const s=state.settings;
    if(!s.remind){
      if(!('Notification' in window)){toast('This browser cannot show notifications.');return}
      const r=Notification.permission==='granted'?'granted':await Notification.requestPermission();
      if(r!=='granted'){toast('Notifications were not allowed.');return}
    }
    s.remind=!s.remind;refresh();
  },
  lockme:()=>lockNow(),
  chsecret:()=>{ui.chSecret=!ui.chSecret;refresh()},
  backup:()=>{
    const blob=new Blob([JSON.stringify(state)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='savenspend-backup-'+TODAY+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
    toast('Backup saved. Keep it somewhere safe; it contains your data.');
  },
  restore:()=>$('#restore-in').click(),
  install:async()=>{const ev=ui.installEvt;if(!ev)return;ev.prompt();try{await ev.userChoice}catch(_){}ui.installEvt=null;refresh()},
  erase:()=>{
    if(!ui.eraseArm){ui.eraseArm=true;refresh();setTimeout(()=>{ui.eraseArm=false},5000);return}
    try{localStorage.removeItem(LS_KEY)}catch(_){}location.reload();
  },
  rcfill:v=>{const [id,amt]=v.split(':');rcReadVals();rc.vals[id]=parseFloat(amt);reconView()},
  rcfix:v=>{rc.fix=v||null;reconView()},
  rcadj:v=>{
    const a=acctOf(v),bank=rc.vals[v],diff=Math.round((bank-a.balance)*100)/100;
    addTx({name:'Balance adjustment',cat:'Adjustment',amt:Math.abs(diff),kind:diff>0?'in':'out',via:'Bank check',acct:a.id,status:'verified',verifiedBy:'check'});
    a.balance=bank;reconView();
  },
  rcfinish:()=>finishCheck(),
  rcredo:()=>{state.recon[TODAY]=null;delete state.recon[TODAY];rc.stage='enter';reconView()},
};
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-x]');if(!t)return;
  const d=t.dataset.x,i=d.indexOf(':'),k=i<0?d:d.slice(0,i),v=i<0?'':d.slice(i+1);
  if(X[k])X[k](v);
});
document.addEventListener('input',e=>{if(e.target.dataset&&e.target.dataset.rc)rc.vals[e.target.dataset.rc]=e.target.value===''?'':parseFloat(e.target.value)});

/* ================= reminders (only while the app is open) ================= */
setInterval(()=>{
  try{
    if(locked||!state.onboarded||!state.settings.remind||!('Notification' in window)||Notification.permission!=='granted')return;
    if(checkDue()&&state.lastNote!==TODAY){
      state.lastNote=TODAY;save();
      const n=new Notification('Save\'N\'Spend: end-of-day check',{body:'Compare your bank balance with the app.',tag:'daily-check'});
      n.onclick=()=>{window.focus();go('recon')};
    }
  }catch(_){}
},60000);

/* ================= small display patches ================= */
window.vbadge=t=>{
  if(t.status==='intent')return ' · <span class="vb wait">Pending</span>';
  if(!t.status||t.via==='Cash'||t.via==='Offline'||t.cat==='Adjustment')return '';
  return t.status==='verified'?' · <span class="vb ok">Verified</span>':t.status==='paid'?' · <span class="vb">Unverified</span>':'';
};

/* ================= boot ================= */
Object.assign(views,{pay,profile:profileView,scan:scanView,recon:reconView});
function takeShare(){
  try{
    const q=new URLSearchParams(location.search),t=[q.get('title'),q.get('text'),q.get('url')].filter(Boolean).join('\n');
    if(!t)return;history.replaceState(null,'',location.pathname);
    if(!state.settings.smsConsent){toast('Shared text received. Turn on bank message reading in Profile, then share it again.');return}
    ingestMany(t,'share');
  }catch(_){}
}
function enter(first){
  $('.app').hidden=false;$('nav').hidden=false;
  processDue();takeShare();save();
  go(first?'home':'home');
  if(first)toast('You are set up. Add your bills from Home.');
}
function boot(){
  if(!state.onboarded){onboardView();return}
  if(state.auth)showAuth();else enter();
}
document.addEventListener('submit',e=>{if(e.target.id==='auth-form'){e.preventDefault();submitAuth()}});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){ui.hiddenAt=nowTs();save();return}
  if(!state.onboarded||locked)return;
  const lim=state.auth?state.auth.autolock:null;
  if(state.auth&&ui.hiddenAt&&(nowTs()-ui.hiddenAt)/1000>=lim){lockNow();return}
  processDue();refresh();
});
window.addEventListener('pagehide',save);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();ui.installEvt=e;if(ui.tab==='profile'&&!locked)refresh()});
if('serviceWorker' in navigator&&location.protocol!=='file:'){window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}))}
boot();
