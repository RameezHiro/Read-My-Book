'use strict';
/* Readora demo: in-browser extraction + sentence-highlighted playback.
   Sarvam TTS is used only via POST /api/tts when the server has SARVAM_API_KEY
   (see api/tts.js); otherwise the browser Basic voice is used — free, unlimited. */

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const todayStr=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const DUR_HINT=900; // ~chars per spoken minute (plan.md 10.4)

/* ---------- sample book (original demo text, no login needed) ---------- */
const SAMPLE={
  id:'sample', title:'The Girl Who Read', format:'Sample', createdAt:0,
  chapters:[{id:'s1',title:'Chapter 1',sentences:[
    'In a world where stories never truly end, there was a girl who found solace in the written word.',
    'Books were more than just pages to her — they were windows, bridges, and sometimes, a second home.',
    'And so, she read. Not because she had to, but because she wanted to.',
    'Because in every story, she found a little piece of herself.',
    'And perhaps, in the end... that was enough.',
    'That evening, the rain tapped softly against the library window while she turned the last page.',
    'She closed the book gently, smiled, and whispered: tomorrow, another story.',
  ]}]
};

/* ---------- voices (Sarvam presets from plan.md candidate list) ---------- */
const VOICES=[
  {id:'hana', name:'Cute Anime Girl', short:'Hana', desc:'Soft · Warm · Friendly', face:'🌸', cls:'v-girl', pitch:1.25, rate:1.0, speaker:'sanchita_en_companion', unlockMin:0},
  {id:'ren', name:'Cool Anime Boy', short:'Ren', desc:'Calm · Deep · Confident', face:'⚔', cls:'v-boy', pitch:0.72, rate:0.96, speaker:'shubh_enhi_companion', unlockMin:0},
  {id:'mio', name:'Bright Mio', short:'Mio', desc:'Bright · Energetic', face:'✦', cls:'v-mio', pitch:1.35, rate:1.06, speaker:'aparna_en_companion', unlockMin:15},
  {id:'kaito', name:'Cheerful Kaito', short:'Kaito', desc:'Cheerful · Playful', face:'☀', cls:'v-kaito', pitch:0.9, rate:1.04, speaker:'varun_en_suspense', unlockDays:3},
];
const ACH=[
  {id:'first', icon:'📖', name:'First Page', rule:'Play your first sentence', test:s=>s.totalSentences>0, prog:s=>Math.min(s.totalSentences,1), max:1},
  {id:'bookworm', icon:'♛', name:'Bookworm', rule:'60 total minutes listened', test:s=>s.totalMinutes>=60, prog:s=>Math.min(s.totalMinutes,60), max:60},
  {id:'seven', icon:'🔥', name:'Seven Days', rule:'7-day streak', test:s=>longestStreak(s.days)>=7, prog:s=>Math.min(longestStreak(s.days),7), max:7},
  {id:'finisher', icon:'🎓', name:'Finisher', rule:'Finish a book', test:s=>!!s.finished, prog:s=>s.finished?1:0, max:1},
  {id:'memory', icon:'🧠', name:'Good Memory', rule:'10 recall answers correct', test:s=>s.recallCorrect>=10, prog:s=>Math.min(s.recallCorrect,10), max:10},
];

/* ---------- IndexedDB (books) + localStorage (stats/prefs) ---------- */
function idb(){return new Promise((res,rej)=>{const r=indexedDB.open('readora',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('books',{keyPath:'id'});
  r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
async function dbAll(){const d=await idb();return new Promise((res,rej)=>{const t=d.transaction('books').objectStore('books').getAll();t.onsuccess=()=>res(t.result||[]);t.onerror=()=>rej(t.error);});}
async function dbPut(b){const d=await idb();return new Promise((res,rej)=>{const t=d.transaction('books','readwrite').objectStore('books').put(b);t.onsuccess=()=>res();t.onerror=()=>rej(t.error);});}
async function dbDel(id){const d=await idb();return new Promise((res,rej)=>{const t=d.transaction('books','readwrite').objectStore('books').delete(id);t.onsuccess=()=>res();t.onerror=()=>rej(t.error);});}

let stats={totalMinutes:0,totalSentences:0,xp:0,recallCorrect:0,finished:false,days:{},heard:{}};
let prefs={name:'Reader',goal:5,speed:1,textScale:1,recall:true,demo:false,voice:'hana'};
try{Object.assign(stats,JSON.parse(localStorage.getItem('readora-stats')||'{}'));}catch(e){}
try{Object.assign(prefs,JSON.parse(localStorage.getItem('readora-prefs')||'{}'));}catch(e){}
const saveStats=()=>localStorage.setItem('readora-stats',JSON.stringify(stats));
const savePrefs=()=>localStorage.setItem('readora-prefs',JSON.stringify(prefs));

function longestStreak(days){let best=0,cur=0,prev=null;for(const d of Object.keys(days).sort()){const t=new Date(d+'T00:00:00');cur=(prev&&((t-prev)/864e5)===1)?cur+1:1;best=Math.max(best,cur);prev=t;}return best;}
function currentStreak(days){let n=0,d=new Date();if(!days[todayStr()])d.setDate(d.getDate()-1);while(days[(d.getFullYear(),fmt(d))]){n++;d.setDate(d.getDate()-1);}return n;}
const fmt=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function voiceUnlocked(v){if(prefs.demo)return true;if(v.unlockMin)return stats.totalMinutes>=v.unlockMin;if(v.unlockDays)return longestStreak(stats.days)>=v.unlockDays;return true;}

/* ---------- text cleanup + sentence splitting (plan.md 8.3) ---------- */
function cleanText(t){return t.normalize('NFKC').replace(/ﬁ/g,'fi').replace(/ﬂ/g,'fl').replace(/(\w)-\n(\w)/g,'$1$2').replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n');}
function splitSentences(text){
  text=text.replace(/\s*\n\s*/g,' ').trim(); if(!text)return[];
  let parts=[];
  try{const seg=new Intl.Segmenter('en',{granularity:'sentence'});parts=[...seg.segment(text)].map(s=>s.segment.trim());}
  catch(e){parts=text.match(/[^.!?।…]+[.!?।…]+["”)]?|[^.!?।…]+$/g)||[];}
  const out=[];
  for(let p of parts.filter(Boolean)){while(p.length>400){const cut=Math.max(p.lastIndexOf(', ',380),p.lastIndexOf('; ',380));if(cut<80)break;out.push(p.slice(0,cut+1).trim());p=p.slice(cut+1).trim();}
    if(out.length&&p.length<30&&!/[.!?।]["”)]?$/.test(p))out[out.length-1]+=' '+p;else if(p)out.push(p);}
  return out;
}
function toChapters(title,text){
  text=cleanText(text);
  const blocks=text.split(/\n\s*\n/).map(b=>b.trim()).filter(Boolean);
  const chapters=[];let cur={id:uid(),title:'Chapter 1',paragraphs:[]};
  const head=/^(chapter|part|bab|अध्याय)\s+[\dIVXLivxl]+.*$/i;
  for(const b of blocks){if(head.test(b)&&b.length<80){chapters.push(cur);cur={id:uid(),title:b,paragraphs:[]};continue;}
    cur.paragraphs.push(b);}
  chapters.push(cur);
  return chapters.filter(c=>c.paragraphs.length).map(c=>({...c,sentences:c.paragraphs.flatMap(p=>splitSentences(p))}));
}

/* ---------- extractors (all on-device) ---------- */
async function extractTxt(f){return await f.text();}
async function extractPdf(f,setp){
  if(!window.pdfjsLib)throw new Error('PDF reader failed to load. Check your connection and try again.');
  const buf=await f.arrayBuffer(); const pdf=await pdfjsLib.getDocument({data:buf}).promise;
  let pages='',empty=0;
  for(let i=1;i<=pdf.numPages;i++){setp(i,pdf.numPages);
    const page=await pdf.getPage(i); const tc=await page.getTextContent();
    let s=tc.items.map(it=>it.str).join(' ');
    if(s.trim().length<50)empty++; pages+='\n\n'+s;}
  if(!pages.trim())throw new Error('no-text');
  if(empty)console.info(`${empty} scanned page(s) without a text layer — OCR needs a Sarvam key (see README).`);
  return pages;
}
async function extractDocx(f){
  if(!window.mammoth)throw new Error('DOCX reader failed to load. Check your connection and try again.');
  const r=await mammoth.extractRawText({arrayBuffer:await f.arrayBuffer()}); return r.value;
}
async function extractEpub(f){
  if(!window.JSZip)throw new Error('EPUB reader failed to load. Check your connection and try again.');
  const zip=await JSZip.loadAsync(f);
  const cont=await zip.file('META-INF/container.xml').async('text');
  const opfPath=(cont.match(/full-path="([^"]+)"/)||[])[1]; if(!opfPath)throw new Error('bad-epub');
  const opf=await zip.file(opfPath).async('text');
  const dir=opfPath.includes('/')?opfPath.slice(0,opfPath.lastIndexOf('/')+1):'';
  const spine=[...opf.matchAll(/<itemref[^>]*idref="([^"]+)"/g)].map(m=>m[1]);
  const idHref={}; for(const m of opf.matchAll(/<item\s[^>]*id="([^"]+)"[^>]*href="([^"]+)"/g))idHref[m[1]]=m[2];
  const doc=new DOMParser(); let out='';
  for(const id of spine){const href=idHref[id]; if(!href)continue;
    const file=zip.file(dir+decodeURIComponent(href))||zip.file(decodeURIComponent(href)); if(!file)continue;
    const x=await file.async('text'); const d=doc.parseFromString(x,'text/html');
    out+='\n\n'+(d.body?d.body.textContent:'');}
  if(!out.trim())throw new Error('bad-epub'); return out;
}

/* ---------- books ---------- */
let books=[];
async function loadBooks(){try{books=await dbAll();}catch(e){books=[];}renderLibrary();renderContinue();}
async function handleFile(file){
  const errBox=$('#uploadError'); errBox.classList.add('hidden');
  const fail=msg=>{errBox.textContent=msg;errBox.classList.remove('hidden');hideProg();};
  if(!file)return;
  const ext=(file.name.split('.').pop()||'').toLowerCase();
  const ok={txt:'TXT',pdf:'PDF',epub:'EPUB',docx:'DOCX',jpg:'JPG',jpeg:'JPG'}[ext];
  if(!ok)return fail("This file type isn't supported. Use TXT, PDF, EPUB, DOCX or JPG.");
  const max=ext.startsWith('jp')?10*1024*1024:25*1024*1024;
  if(file.size>max)return fail(`That file is over ${ext.startsWith('jp')?'10':'25'} MB.`);
  showProg('Checking…',5);
  try{
    let text='';
    if(ext==='txt')text=await extractTxt(file);
    else if(ext==='pdf')text=await extractPdf(file,(i,n)=>showProg(`Reading pages (${i} of ${n})…`,5+90*i/n));
    else if(ext==='docx')text=await extractDocx(file);
    else if(ext==='epub')text=await extractEpub(file);
    else if(ext.startsWith('jp'))return fail('We couldn’t find text here. Photo OCR needs a Sarvam key — see the README “Enabling Sarvam” section. You can still add TXT/PDF/EPUB/DOCX.');
    if(!text.trim())return fail("We couldn't find text here. If this is a scan, OCR needs a Sarvam key (see README).");
    showProg('Finding chapters…',97);
    const title=file.name.replace(/\.[^.]+$/,'').replace(/[-_]+/g,' ').trim()||'Untitled book';
    const book={id:uid(),title,format:ok,createdAt:Date.now(),lastOpened:Date.now(),pos:{chapter:0,sentence:0},chapters:toChapters(title,text)};
    if(!book.chapters.length)return fail("We couldn't find readable text in this file.");
    await dbPut(book); books.unshift(book);
    showProg('Saved ✓',100); setTimeout(hideProg,600);
    toast(`“${book.title}” added to your library.`); renderLibrary(); openBook(book.id);
  }catch(e){console.error(e);
    if(e.message==='no-text')fail("We couldn't find text here. This PDF may be scanned images — OCR needs a Sarvam key (see README).");
    else if(e.message==='bad-epub')fail("This book is copy protected, so we can't read it.");
    else if(e.name==='PasswordException')fail('This PDF is password protected. Upload an unlocked copy.');
    else fail('Couldn’t read that file. Try another copy, or a TXT export.');}
}
function showProg(t,p){$('#uploadProgress').classList.remove('hidden');$('#uploadText').textContent=t;$('#uploadBar').style.width=p+'%';}
function hideProg(){$('#uploadProgress').classList.add('hidden');$('#uploadBar').style.width='0';}

/* ---------- player ---------- */
let current=null; // {book, chapterIdx, sentIdx, playing, utterance}
let audioEl=new Audio(), audioCache={}, heardSession=new Set(), minuteTimer=null, secAcc=0;
function flatSentences(book,ci){return book.chapters[ci].sentences;}
function savePos(){if(!current)return;const b=current.book;b.pos={chapter:current.chapterIdx,sentence:current.sentIdx};b.lastOpened=Date.now();dbPut(b).catch(()=>{});if(books.find(x=>x.id===b.id)===b)renderContinue();}
function speak(text,voice){
  return new Promise(async(resolve)=>{
    // Sarvam path: server-held key, one sentence at a time, cached by the browser.
    try{
      const keyOnServer=sessionStorage.getItem('readora-sarvam')==='1';
      if(keyOnServer){
        const r=await fetch('/api/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,voicePreset:voice.id,lang:'en-IN'})});
        if(r.ok){const d=await r.json(); audioEl.src='data:audio/wav;base64,'+d.audio;
          audioEl.onended=()=>resolve('ended'); audioEl.onerror=()=>resolve('error');
          await audioEl.play().catch(()=>resolve('error')); return;}
      }
    }catch(e){}
    // Basic voice fallback (browser TTS)
    if(!('speechSynthesis' in window))return resolve('error');
    const clean=text.replace(/[*_#`>]/g,'');
    const u=new SpeechSynthesisUtterance(clean);
    const vs=speechSynthesis.getVoices();
    const en=vs.find(v=>/en[-_]/i.test(v.lang)&&(/female|zira|aria|jenny|samantha|google uk english female/i.test(v.name)))||vs.find(v=>/^en/i.test(v.lang));
    if(en)u.voice=en;
    u.pitch=voice.pitch; u.rate=voice.rate*(+prefs.speed||1);
    u.onend=()=>resolve('ended'); u.onerror=e=>resolve(e.error==='interrupted'||e.error==='canceled'?'stopped':'error');
    speechSynthesis.speak(u);
  });
}
let playToken=0;
async function playFrom(book,ci,si){
  stopSpeaking(false);
  const token=++playToken;
  current={book,chapterIdx:ci,sentIdx:si,playing:true};
  const voice=VOICES.find(v=>v.id===prefs.voice)||VOICES[0];
  const sents=flatSentences(book,ci);
  highlight(si); savePos();
  if(si>=sents.length){finishChapter();return;}
  updatePlayerUI();
  const res=await speak(sents[si],voice);
  if(token!==playToken||!current||!current.playing)return;
  if(res==='error'){toast('Couldn’t voice this sentence. Retry.');current.playing=false;updatePlayerUI();return;}
  // count this sentence once per day toward minutes (plan.md 13.1)
  heardSession.add(sents[si]); markHeard(sents[si]);
  stats.totalSentences++; saveStats(); renderStats();
  current.sentIdx++;
  if(current.sentIdx>=sents.length){finishChapter();current.playing=false;updatePlayerUI();savePos();return;}
  if(current.playing)playFrom(book,ci,current.sentIdx);
}
function markHeard(sent){
  const key=todayStr()+':'+sent.slice(0,80);
  if(stats.heard[key])return; stats.heard[key]=1;
  // estimate listened seconds from characters (~900/min)
  secAcc+=Math.round(sent.length/DUR_HINT*60);
  if(secAcc>=60){const mins=Math.floor(secAcc/60);secAcc%=60;
    stats.totalMinutes+=mins; stats.xp+=mins*10;
    const d=todayStr(); stats.days[d]=(stats.days[d]||0)+mins;
    saveStats(); renderStats();}
}
function stopSpeaking(clearCurrent=true){
  playToken++;
  if('speechSynthesis' in window)speechSynthesis.cancel();
  audioEl.pause();
  if(current)current.playing=false;
  if(clearCurrent){/* keep position */}
  updatePlayerUI();
}
function togglePlay(){
  if(!current){openBook(SAMPLE.id);return;}
  if(current.playing){stopSpeaking();savePos();return;}
  playFrom(current.book,current.chapterIdx,current.sentIdx);
}
function finishChapter(){
  const b=current.book; const pct=Math.round((current.chapterIdx+1)/b.chapters.length*100);
  if(current.chapterIdx>=b.chapters.length-1){stats.finished=true;saveStats();}
  stats.xp+=100; saveStats(); renderStats();
  toast(`Chapter finished · +100 XP${prefs.recall?' — try the Recall check!':''}`);
  if(prefs.recall)setTimeout(()=>openRecall(),700);
}
function highlight(i){
  $$('#readerText .sent').forEach((el,j)=>el.classList.toggle('current',j===i));
  const el=$$('#readerText .sent')[i];
  if(el){el.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});$('#backToPos').classList.add('hidden');}
  const sents=current?flatSentences(current.book,current.chapterIdx):SAMPLE.chapters[0].sentences;
  const total=sents.length||1; $('#pTrack').style.width=Math.min(100,(i+1)/total*100)+'%';
  const chars=sents.reduce((a,s)=>a+s.length,0), left=Math.max(0,Math.round(sents.slice(i).join(' ').length/DUR_HINT));
  const done=sents.slice(0,i).join(' ').length;
  $('#pTime').textContent=`${fmtTime(done/DUR_HINT*60)} / ~${fmtTime(chars/DUR_HINT*60)} · ~${left} min left`;
  $('#sampleTrack').style.width=Math.min(100,(i+1)/total*100)+'%';
  $('#sampleTime').textContent=`${i+1} / ${total}`;
}
const fmtTime=s=>{s=Math.round(s);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};

/* ---------- reader rendering ---------- */
function renderSentences(container,sents){
  container.innerHTML=sents.map((s,i)=>`<span class="sent" data-i="${i}" tabindex="0">${esc(s)}</span>`).join(' ');
}
function openBook(id){
  const book=id===SAMPLE.id?SAMPLE:books.find(b=>b.id===id); if(!book)return;
  if(id!==SAMPLE.id){book.lastOpened=Date.now();dbPut(book).catch(()=>{});}
  const ci=book.pos?book.pos.chapter||0:0, si=book.pos?book.pos.sentence||0:0;
  current={book,chapterIdx:ci,sentIdx:si,playing:false};
  $('#readerTitle').textContent=book.title;
  const totalChars=book.chapters.flatMap(c=>c.sentences).join(' ').length;
  $('#readerMeta').textContent=`${book.format} · ${book.chapters.length} chapter(s) · ~${Math.max(1,Math.round(totalChars/DUR_HINT))} min listening`;
  const sel=$('#chapterSel'); sel.innerHTML=book.chapters.map((c,i)=>`<option value="${i}">${esc(c.title)}</option>`).join('');
  sel.value=ci; sel.onchange=()=>{stopSpeaking();current.chapterIdx=+sel.value;current.sentIdx=0;renderReader();};
  renderReader();
  showView('reader'); window.scrollTo(0,0);
  const vSel=$('#pVoice'); vSel.innerHTML=VOICES.map(v=>`<option value="${v.id}" ${!voiceUnlocked(v)?'disabled':''}>${v.short}${voiceUnlocked(v)?'':' 🔒'}</option>`).join(''); vSel.value=prefs.voice;
  savePos(); renderLibrary(); renderContinue();
}
function renderReader(){
  if(!current)return;
  renderSentences($('#readerText'),flatSentences(current.book,current.chapterIdx));
  $('#readerText').querySelectorAll('.sent').forEach(el=>{
    const go=()=>playFrom(current.book,current.chapterIdx,+el.dataset.i);
    el.addEventListener('click',go);
    el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go();}});
  });
  highlight(current.sentIdx||0);
}
function updatePlayerUI(){
  const playing=current&&current.playing;
  $('#pPlay').textContent=playing?'❚❚':'▶';
  $('#samplePlay').textContent=playing?'❚❚':'▶';
  $('#pPlay').setAttribute('aria-label',playing?'Pause':'Play');
}

/* ---------- recall check (local cloze preview; Sarvam 105B via /api/recall when configured) ---------- */
function makeRecall(sents){
  const pool=sents.filter(s=>s.split(/\s+/).length>=10);
  const picked=pool.sort(()=>Math.random()-.5).slice(0,3);
  return picked.map(sent=>{
    const words=sent.replace(/[^\w\s]/g,'').split(/\s+/).filter(w=>w.length>=6);
    const answer=words.sort((a,b)=>b.length-a.length)[0]||'story';
    const distractors=(words.filter(w=>w!==answer).slice(0,3));
    while(distractors.length<3)distractors.push(['window','morning','garden','journey','letter','silence'][distractors.length]);
    const opts=[answer,...distractors].sort(()=>Math.random()-.5);
    return {q:sent.replace(new RegExp('\\b'+answer+'\\b','i'),'_____'),options:opts,answer,sentence:sent};
  });
}
async function openRecall(){
  if(!current){toast('Open a book first, then take the recall check.');return;}
  const sents=flatSentences(current.book,current.chapterIdx);
  let qs=null;
  try{const r=await fetch('/api/recall',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sentences:sents.slice(Math.max(0,current.sentIdx-30),current.sentIdx+1)})});
    if(r.ok)qs=(await r.json()).questions;}catch(e){}
  if(!qs)qs=makeRecall(sents);
  $('#recallModal').classList.remove('hidden');
  const body=$('#recallBody'); let score=0,idx=0;
  function show(){
    if(idx>=qs.length){body.innerHTML=`<p><strong>${score} of ${qs.length} correct.</strong> Wrong answers are never punished — hearing that part again is free.</p>
      <button class="btn secondary small" id="recallAgain">↺ Hear that part again</button>`;
      $('#recallAgain').onclick=()=>{$('#recallModal').classList.add('hidden');playFrom(current.book,current.chapterIdx,Math.max(0,current.sentIdx-3))||0;};
      return;}
    const q=qs[idx];
    body.innerHTML=`<p class="muted">Question ${idx+1} of ${qs.length}</p><p style="font-size:1.1rem">${esc(q.q)}</p>`+
      q.options.map(o=>`<button class="opt" data-o="${esc(o)}">${esc(o)}</button>`).join('');
    body.querySelectorAll('.opt').forEach(b=>b.onclick=()=>{
      const ok=b.dataset.o===q.answer;
      b.classList.add(ok?'right':'wrong');
      if(ok){score++;stats.recallCorrect++;stats.xp+=20;saveStats();renderStats();}
      body.querySelectorAll('.opt').forEach(x=>{if(x.dataset.o===q.answer)x.classList.add('right');x.disabled=true;});
      setTimeout(()=>{idx++;show();},900);
    });
  }
  show();
}
$('#recallClose').onclick=()=>$('#recallModal').classList.add('hidden');

/* ---------- views / nav ---------- */
function showView(name){
  if(name==='reader'){$$('.view').forEach(v=>v.classList.toggle('active',v.id==='view-reader'));}
  else{$$('.view').forEach(v=>v.classList.toggle('active',v.id==='view-'+name));
    if(name!=='home'&&name!=='reader')stopSpeaking();}
  $$('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===name));
  $$('.bottom-nav button').forEach(b=>b.classList.toggle('active',b.dataset.view===name));
  if(name==='library')renderLibrary();
  if(name==='achievements')renderAchievements();
  if(name==='rewards')renderRewards();
}
$$('[data-view]').forEach(b=>b.addEventListener('click',()=>showView(b.dataset.view)));
$$('[data-goto]').forEach(b=>b.addEventListener('click',()=>showView(b.dataset.goto)));

/* ---------- rendering: voices, stats, library ---------- */
function renderVoiceCards(){
  const wrap=$('#voiceCards');
  wrap.innerHTML=VOICES.map(v=>{
    const open=voiceUnlocked(v);
    return `<button class="voice-card ${prefs.voice===v.id?'selected':''} ${open?'':'locked'}" data-voice="${v.id}">
      <span class="voice-face ${v.cls}" aria-hidden="true">${v.face}</span>
      <span><strong>${v.name}</strong><small>${v.desc}${open?'':' · 🔒 '+unlockLabel(v)}</small></span>
      ${prefs.voice===v.id?'<span class="vcheck">✓</span>':''}</button>`;}).join('');
  wrap.querySelectorAll('[data-voice]').forEach(b=>b.onclick=()=>{
    const v=VOICES.find(x=>x.id===b.dataset.voice);
    if(!voiceUnlocked(v)){toast(`Locked — ${v.short}: ${unlockLabel(v)}.`);return;}
    prefs.voice=v.id; savePrefs(); renderVoiceCards(); renderUnlocks();
    const pv=$('#pVoice'); if(pv)pv.value=v.id;
    previewVoice(v);
  });
  const pv=$('#pVoice'); if(pv)pv.innerHTML=VOICES.map(v=>`<option value="${v.id}" ${voiceUnlocked(v)?'':'disabled'}>${v.short}${voiceUnlocked(v)?'':' 🔒'}</option>`).join('');
}
function unlockLabel(v){return v.unlockMin?`${Math.floor(stats.totalMinutes)} of ${v.unlockMin} minutes`:v.unlockDays?`${longestStreak(stats.days)} of ${v.unlockDays} days streak`:'';}
function previewVoice(v){
  if(!('speechSynthesis' in window))return; speechSynthesis.cancel();
  const u=new SpeechSynthesisUtterance('Hello! I would love to read with you today.'); u.pitch=v.pitch; u.rate=v.rate; speechSynthesis.speak(u);
}
function renderStats(){
  const streak=currentStreak(stats.days);
  $('#streakDays').textContent=streak+(streak===1?' Day':' Days');
  const past7=[...Array(7)].map((_,i)=>{const d=new Date();d.setDate(d.getDate()-(6-i));const m=stats.days[fmt(d)]||0;return {m,today:i===6};});
  const max=Math.max(5,...past7.map(p=>p.m));
  $('#streakBars').innerHTML=past7.map(p=>`<i class="${p.today?'today':''}" style="height:${Math.max(6,p.m/max*44)}px"></i>`).join('');
  $('#streakHint').textContent=streak?'Keep going!':'Listen for 5 minutes to start a streak.';
  $('#todayMins').textContent=`Today: ${stats.days[todayStr()]||0} of ${prefs.goal} min goal · ${Math.floor(stats.totalMinutes)} total minutes`;
  $('#xpChip').textContent=`✦ ${stats.xp} XP`;
  $('#sideCount').textContent=books.length;
  $('#avatar').textContent=(prefs.name||'R').trim().charAt(0).toUpperCase()||'R';
  renderAchievements(true); renderUnlocks();
}
function renderUnlocks(){
  const row=$('#unlockRow');
  row.innerHTML=VOICES.map(v=>{const open=voiceUnlocked(v);return `<span class="unlock-face ${open?'open':'locked'} ${v.cls}" title="${v.short} — ${open?'unlocked':unlockLabel(v)}">${open?v.face:'🔒'}</span>`;}).join('');
  const next=VOICES.find(v=>!voiceUnlocked(v));
  $('#nextUnlock').textContent=next?`Next: ${next.short} — ${unlockLabel(next)}`:'All starter characters unlocked. Nice work!';
  $('#rewardsMins').textContent=`${Math.floor(stats.totalMinutes)} minutes listened · ${stats.recallCorrect} recall answers correct`;
  $('#rewardsXp').textContent=`${stats.xp} XP`;
}
function renderAchievements(mini){
  const html=ACH.map(a=>{const got=a.test(stats);const cl=mini?'':'';return `<div class="hex ${a.id==='bookworm'&&got?'gold':a.id==='seven'&&got?'indigo':''} ${got?'':'locked'}" title="${a.name}">${a.icon}</div>`;}).join('');
  $('#miniBadges').innerHTML=html;
  if(!mini||!$('#achGrid'))return;
  $('#achGrid').innerHTML=ACH.map(a=>{const got=a.test(stats);const p=Math.round(a.prog(stats)/a.max*100);
    return `<div class="ach ${got?'':'locked'}"><div class="hex ${got?'':'locked'}">${a.icon}</div><strong>${a.name}</strong><p class="muted">${a.rule}</p>
    <p class="muted">${got?'Earned ✓':`${a.prog(stats)} of ${a.max}`}</p><div class="prog"><span style="width:${p}%"></span></div></div>`;}).join('');
}
function renderRewards(){
  $('#voiceList').innerHTML=VOICES.map(v=>{const open=voiceUnlocked(v);
    return `<div style="display:flex;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid var(--rule)">
    <span class="voice-face ${v.cls}">${open?v.face:'🔒'}</span><span><strong>${v.name}</strong><br><small class="muted">${open?'Unlocked':'Locked — '+unlockLabel(v)}</small></span></div>`;}).join('');
  renderUnlocks();
}
const COVERS=['#AE1F36','#403A66','#861529','#6B4E71','#2F5233','#8A5A2B'];
function renderLibrary(){
  const grid=$('#libraryGrid'), empty=$('#libraryEmpty');
  const sorted=[...books].sort((a,b)=>$('#sortSel').value==='title'?a.title.localeCompare(b.title):(b.lastOpened||0)-(a.lastOpened||0));
  empty.classList.toggle('hidden',books.length>0); grid.innerHTML='';
  sorted.forEach((b,i)=>{
    const total=b.chapters.reduce((a,c)=>a+c.sentences.length,0);
    const done=b.chapters.slice(0,b.pos?.chapter||0).reduce((a,c)=>a+c.sentences.length,0)+(b.pos?.sentence||0);
    const pct=total?Math.round(done/total*100):0;
    const div=document.createElement('div');div.className='book-card';
    div.innerHTML=`<div class="book-cover" style="background:${COVERS[i%COVERS.length]}">${esc(b.title)}</div>
      <div class="book-body"><strong>${esc(b.title)}</strong><br><span class="muted">${b.format} · ${pct}% read · ${b.lastOpened?new Date(b.lastOpened).toLocaleDateString():''}</span>
      <div class="prog"><span style="width:${pct}%"></span></div>
      <div class="actions"><button class="btn primary small" data-open="${b.id}">▶ Open</button>
      <button class="btn secondary small" data-rename="${b.id}">Rename</button>
      <button class="btn danger-ghost small" data-del="${b.id}">Delete</button></div></div>`;
    grid.appendChild(div);
  });
  grid.querySelectorAll('[data-open]').forEach(x=>x.onclick=()=>openBook(x.dataset.open));
  grid.querySelectorAll('[data-del]').forEach(x=>x.onclick=async()=>{if(confirm('Delete this book from this device?')){await dbDel(x.dataset.del);books=books.filter(b=>b.id!==x.dataset.del);renderLibrary();renderContinue();}});
  grid.querySelectorAll('[data-rename]').forEach(x=>x.onclick=async()=>{const b=books.find(y=>y.id===x.dataset.rename);const t=prompt('New title',b.title);if(t){b.title=t;await dbPut(b);renderLibrary();renderContinue();}});
  $('#sideCount').textContent=books.length;
}
function renderContinue(){
  const b=[...books].sort((x,y)=>(y.lastOpened||0)-(x.lastOpened||0))[0];
  const card=$('#continueCard');
  if(!b){card.classList.add('hidden');return;}
  card.classList.remove('hidden');
  $('#continueTitle').textContent=b.title;
  const ch=b.pos?.chapter||0; $('#continueMeta').textContent=`${esc(b.chapters[ch]?.title||'')}`;
  $('#continueBtn').onclick=()=>openBook(b.id);
}

/* ---------- toast ---------- */
let toastT;function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.remove('hidden');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.add('hidden'),4000);}

/* ---------- wiring ---------- */
$('#fileInput').addEventListener('change',e=>handleFile(e.target.files[0]));
$('#fileInput2').addEventListener('change',e=>handleFile(e.target.files[0]));
const dz=$('#dropzone');
['dragenter','dragover'].forEach(ev=>dz.addEventListener(ev,e=>{e.preventDefault();dz.classList.add('drag');}));
['dragleave','drop'].forEach(ev=>dz.addEventListener(ev,e=>{e.preventDefault();dz.classList.remove('drag');}));
dz.addEventListener('drop',e=>handleFile(e.dataTransfer.files[0]));
dz.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('#fileInput').click();}});
document.addEventListener('dragover',e=>e.preventDefault());document.addEventListener('drop',e=>e.preventDefault());

const playSample=()=>{
  if(current&&current.book.id===SAMPLE.id&&current.playing){togglePlay();return;}
  const wasReader=current&&$('#view-reader').classList.contains('active');
  if(!wasReader){openBook(SAMPLE.id);}
  setTimeout(()=>playFrom(SAMPLE,0,current&&current.book.id===SAMPLE.id?current.sentIdx||0:0),wasReader?0:60);
};
$('#samplePlay').onclick=playSample; $('#trySampleHero').onclick=()=>{openBook(SAMPLE.id);setTimeout(()=>playFrom(SAMPLE,0,0),80);};
$('#openSample').onclick=()=>openBook(SAMPLE.id);
$('#samplePrev').onclick=()=>{const i=Math.max(0,(current?.sentIdx||renderSampleIdx())-1);if(current)playFrom(current.book,current.chapterIdx,i);};
$('#sampleNext').onclick=()=>{const i=(current?.sentIdx||0)+1;if(current)playFrom(current.book,current.chapterIdx,Math.min(i,flatSentences(current.book,current.chapterIdx).length-1));};
function renderSampleIdx(){return current?current.sentIdx:0;}

$('#pPlay').onclick=togglePlay;
$('#pPrev').onclick=()=>{if(current)playFrom(current.book,current.chapterIdx,Math.max(0,current.sentIdx-1));};
$('#pNext').onclick=()=>{if(current)playFrom(current.book,current.chapterIdx,Math.min(current.sentIdx+1,flatSentences(current.book,current.chapterIdx).length-1));};
$('#pSpeed').onchange=e=>{prefs.speed=+e.target.value;savePrefs();audioEl.playbackRate=prefs.speed;if(current&&current.playing)playFrom(current.book,current.chapterIdx,current.sentIdx);};
$('#pVoice').onchange=e=>{const v=VOICES.find(x=>x.id===e.target.value);if(v&&voiceUnlocked(v)){prefs.voice=v.id;savePrefs();renderVoiceCards();if(current&&current.playing)playFrom(current.book,current.chapterIdx,current.sentIdx);}};
$('#pRecall').onclick=openRecall;
$('#pDone').onclick=()=>{stopSpeaking();savePos();toast(`Done for today · ${stats.days[todayStr()]||0} of ${prefs.goal} minutes`);showView('home');};
$('#readerBack').onclick=()=>{stopSpeaking();savePos();showView('library');};
$('#readerText').addEventListener('scroll',()=>{$('#backToPos').classList.remove('hidden');},true);
$('#backToPos').onclick=()=>highlight(current?current.sentIdx:0);
document.addEventListener('keydown',e=>{
  if(!$('#view-reader').classList.contains('active')||/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName||''))return;
  if(e.code==='Space'){e.preventDefault();togglePlay();}
  if(e.key==='ArrowRight')$('#pNext').click(); if(e.key==='ArrowLeft')$('#pPrev').click();
});
window.addEventListener('beforeunload',()=>{stopSpeaking();savePos();});

$('#sortSel').onchange=renderLibrary;
$('#bellBtn').onclick=()=>toast(`Streak: ${currentStreak(stats.days)} day(s) · Goal ${prefs.goal} min/day`);
$('#settingsForm').addEventListener('submit',e=>{e.preventDefault();
  prefs.name=$('#setName').value.trim()||'Reader'; prefs.goal=+$('#setGoal').value; prefs.speed=+$('#setSpeed').value;
  prefs.textScale=+$('#setTextSize').value; prefs.recall=$('#setRecall').checked; prefs.demo=$('#setDemo').checked;
  document.documentElement.style.setProperty('--read-scale',prefs.textScale);
  savePrefs(); renderStats(); renderVoiceCards(); toast('Settings saved.');});
$('#clearData').onclick=async()=>{if(!confirm('Remove all books and progress from this device?'))return;
  for(const b of books)await dbDel(b.id); books=[]; stats={totalMinutes:0,totalSentences:0,xp:0,recallCorrect:0,finished:false,days:{},heard:{}}; saveStats();
  renderLibrary();renderStats();renderContinue();toast('Local data cleared.');};

/* ---------- init ---------- */
function initPrefs(){
  $('#setName').value=prefs.name; $('#setGoal').value=String(prefs.goal); $('#setSpeed').value=String(prefs.speed);
  $('#setTextSize').value=String(prefs.textScale); $('#setRecall').checked=!!prefs.recall; $('#setDemo').checked=!!prefs.demo;
  $('#pSpeed').value=String(prefs.speed); document.documentElement.style.setProperty('--read-scale',prefs.textScale);
  if('speechSynthesis' in window)speechSynthesis.getVoices();
}
renderSentences($('#sampleText'),SAMPLE.chapters[0].sentences);
$('#sampleText').addEventListener('click',e=>{const s=e.target.closest('.sent');if(s){openBook(SAMPLE.id);setTimeout(()=>playFrom(SAMPLE,0,+s.dataset.i),60);}});
initPrefs(); renderVoiceCards(); renderStats(); renderRewards();
loadBooks().then(()=>{renderStats();renderContinue();});
// detect a configured Sarvam server (free probe once — no credits spent)
fetch('/api/tts',{method:'OPTIONS'}).then(r=>{if(r.ok)sessionStorage.setItem('readora-sarvam','1');}).catch(()=>{});
