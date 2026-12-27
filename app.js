'use strict';
// Channels come from the address: #c=Name~UCxxxx,Name~PLxxxx  (kept out of this public code)
const $ = id => document.getElementById(id);
const DEFAULTS = 'NASA~UCLA_DiR1FfKNvjuUpBHmylQ,Veritasium~UCHnyfMqiRRG1u-2MsSQLbXA,MrBeast~UCX6OQ3DkcsbYNE6H8uQQuVA';
const store = {
  get(k){ try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k,v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
function parse(s){
  return s.split(',').map(x => { const i = x.lastIndexOf('~'); return { name: x.slice(0,i), id: x.slice(i+1) }; })
    .filter(c => c.name && /^[\w-]{10,60}$/.test(c.id));
}
let hash = '';
try { hash = decodeURIComponent((location.hash.match(/(?:^#|&)c=([^&]*)/) || [])[1] || ''); } catch {}
try { Object.keys(localStorage).filter(k => k.startsWith('v:')).forEach(k => localStorage.removeItem(k)); } catch {}   // lists saved by the first version
let channels = parse(hash);
if (channels.length) store.set('channels', hash);
else channels = parse(store.get('channels') || DEFAULTS);

// #k=... is the private key shared with the save page, where recorded clips are sent
const secret = (location.hash.match(/(?:^#|&)k=([\w-]{20,})/) || [])[1] || store.get('key') || '';
if (secret) store.set('key', secret);
channels.unshift({ name:'Clips', id:'clips' }, { name:'Search', id:'search' });
// Signing in happens on Google's own page, in this browser. This page never sees the account; the player just uses it (Premium = no ads).
channels.push({ name:'Sign in', id:'signin' });
const SIGNIN = 'https://accounts.google.com/ServiceLogin?service=youtube&continue=' + encodeURIComponent('https://www.youtube.com/signin?action_handle_signin=true&app=m&next=%2F');

const MAX = 12, FRESH = 30*60*1000;
let player, tube, ready = false, chan = 2, videos = [], row = -1, chip = 2, typing = false, watching = false, playing = -1, job = 0, loaded = false;
const wait = ms => new Promise(r => setTimeout(r, ms));
const note = t => { $('note').textContent = t; };
const clock = s => Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');

function draw(){
  $('chips').replaceChildren(...channels.map((c,i) => {
    const b = document.createElement('button');
    b.className = 'chip' + (i===chan?' on':'') + (row<0&&!typing&&i===chip?' sel':'');
    b.textContent = c.name; b.onclick = () => { row=-1; chip=i; choose(); };
    return b;
  }));
  $('list').classList.toggle('grid', channels[chan].id==='clips');
  $('find').hidden = channels[chan].id!=='search';
  $('list').replaceChildren(...videos.map((v,i) => {
    const b = document.createElement('button'), im = new Image(), s = document.createElement('span');
    b.className = 'vid' + (i===row?' sel':'');
    s.textContent = v.label || v.title;
    if (v.clip) Gallery.tile(b, v.clip);
    else { im.src = `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`; im.alt = ''; b.append(im,s); }
    b.onclick = () => { row=i; choose(); };
    return b;
  }));
  const el = document.querySelector('.sel');
  if (el) { el.scrollIntoView({block:'nearest',inline:'nearest'}); el.focus({preventScroll:true}); }
}

async function details(id){
  try {   // asking for it as a Short also tells us its shape: real Shorts are taller than wide
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/shorts/'+id), { signal: AbortSignal.timeout(4000) });
    if (r.status===401 || r.status===403 || r.status===404) return null;   // private or can't be embedded
    const v = await r.json();
    return v.height > v.width ? null : { id, title: v.title, by: v.author_url };
  } catch { return { id, title: 'Video' }; }
}
let lastList = '';
async function idsFor(listId, mine, tries = 60){
  // The player can report the new list's id while still holding the previous list, so wait for the contents to change
  const before = lastList===listId ? '' : (tube.getPlaylist() || []).join();
  for (let i=0;i<tries;i++){
    if (i%15===0) tube.cuePlaylist({ listType:'playlist', list:listId });   // ask again if YouTube hasn't answered in 3s
    await wait(200);
    if (mine !== job) return null;
    const p = tube.getPlaylistId()===listId && tube.getPlaylist();
    if (p && p.length && p.join()!==before) { lastList = listId; return p; }
  }
  return [];
}
async function videosFor(c, mine){
  const channel = c.id.startsWith('UC'), rest = c.id.slice(2);
  // UULF is a channel's full-length videos; UU is everything, used only if that comes back empty
  let ids = await idsFor(channel ? 'UULF'+rest : c.id, mine, channel ? 30 : 60);
  if (ids && !ids.length && channel) ids = await idsFor('UU'+rest, mine);
  if (!ids) return null;
  const got = [];
  for (let i=0; i<Math.min(ids.length,48) && got.length<MAX; i+=MAX) got.push(...(await Promise.all(ids.slice(i,i+MAX).map(details))).filter(Boolean));
  return got.slice(0,MAX);
}
// Recorded clips are shown as a gallery (gallery.js)
let sending = false;
async function loadClips(i, say){
  const mine = ++job; chan = i; loaded = false;
  const all = await Rec.list().catch(() => null);
  if (mine!==job) return;
  videos = (all || []).map(c => ({ id:c.id, clip:c, title:c.title }));
  if (row>=videos.length) row = videos.length-1;
  loaded = true; draw();
  note(say || (all ? Gallery.hint() : 'This browser can’t store clips.'));
  Gallery.thumbs(videos, () => mine===job && !watching);
}
async function sendClips(v){                // this clip first, then any others not sent yet
  if (sending) return Gallery.say('Already sending');
  sending = true; let say = 'Sent. Check it’s saved before deleting it here.';
  const here = () => channels[chan].id==='clips' && !watching && !document.hidden;
  const tell = t => { if (here()) { note(t); Gallery.say(t, 20000); } };
  try {
    for (const c of [v.clip, ...videos.map(x => x.clip).filter(c => c!==v.clip && !c.sent)]) await Rec.send(c, secret, tell, here);
  } catch (e) { say = e.message.replace(/pinch/i, 'choose Send'); }
  sending = false;
  if (channels[chan].id==='clips' && !watching) { if (Gallery.on) note(say); else await loadClips(chan, say); Gallery.say(say, 8000); }
}
// Search: the box takes voice or typing from the glasses' own text entry
const searching = () => channels[chan].id==='search';
const HINT = 'Pinch the box, then speak or type a song';
function results(){
  const seen = channels.flatMap(c => { const o = store.get('v2:'+c.id); return o && o.v[0] && c.id==='UC'+Search.home ? o.v : []; });
  videos = Search.find($('q').value, seen); row = -1; $('list').scrollTop = 0; draw();
  note(!$('q').value.trim() ? HINT : videos.length ? 'Swipe down to the songs · pinch to play' : 'No song like that. Try fewer words.');
}
async function loadSearch(i){
  const mine = ++job; chan = i; videos = []; row = -1; loaded = true; draw(); type(); note('Loading songs…');
  try { await Search.load(secret); } catch (e) { if (mine===job) note(e.message || 'Couldn’t load the song list.'); return; }
  if (mine===job) { results(); type(); }
}
function type(){ typing = true; row = -1; draw(); $('q').focus(); }
function leave(down){ typing = false; $('q').blur(); row = down && videos.length ? 0 : -1; chip = chan; draw(); }
$('q').addEventListener('input', () => { if (searching()) { results(); $('q').focus(); } });
$('find').addEventListener('submit', e => { e.preventDefault(); if ($('q').value.trim() && videos.length) leave(true); });
async function load(i){
  if (channels[i].id==='search') return loadSearch(i);
  if (channels[i].id==='clips') { videos = []; return loadClips(i); }
  const mine = ++job, c = channels[i], key = 'v2:'+c.id, old = store.get(key);
  chan = i; videos = old ? old.v : []; loaded = false; draw();
  if (old && Date.now()-old.t < FRESH) { loaded = true; return note('Swipe to move · pinch to choose'); }
  note('Loading '+c.name+'…');
  while (!ready) { await wait(100); if (mine!==job) return; }
  const got = await videosFor(c, mine);
  if (!got || mine!==job) return;
  if (got.length) { videos = got; store.set(key,{t:Date.now(),v:got}); if (row>=got.length) row = got.length-1; }
  loaded = true; draw();
  note(videos.length ? 'Swipe to move · pinch to choose' : 'Couldn’t load '+c.name+'. Pinch its name to try again.');
}

function open(i){
  job++;                                   // stop any list still loading in this player
  playing = i; if (!watching) history.pushState({w:1},'');
  watching = true; document.body.classList.add('watching');
  $('title').textContent = videos[i].title; $('state').textContent = 'Starting…'; $('fill').style.width = 0; $('time').textContent = '';
  blocked = false; begin(i);
}
// Play through your Mac when it's reachable (your own YouTube login, so no ads), and from YouTube directly when it isn't
function use(p){
  if (player!==p && player) { if (player===tube) { if (ready) tube.stopVideo(); Second.stop(); } else Far.stopVideo(); }
  player = p; document.body.classList.toggle('mac', p===Far);
}
async function begin(i){
  if (!Mac.ready && store.get('mac')) {      // it worked before, so give it a moment to connect
    if (player!==tube) use(tube); $('state').textContent = 'Connecting to your Mac…'; Mac.look(secret);
    for (let t=0; t<30 && !Mac.ready && watching && playing===i; t++) await wait(100);
    if (!watching || playing!==i) return;
  }
  use(Mac.ready ? Far : tube); pickSize(); fit(); peek(); if (!muted) player.unMute();
  player.loadVideoById(videos[i].id);
}
function lost(){                            // the Mac went away: carry on from the same moment
  if (!watching || player!==Far) return;
  const at = Far.getCurrentTime(), held = Far.getPlayerState()===2; use(tube); fit(); if (muted) tube.mute(); else tube.unMute();
  tube.loadVideoById({ videoId:videos[playing].id, startSeconds:at }); flash('Lost your Mac. Playing from YouTube, so ads may show.', 5000);
}
Mac.onchange = () => { if (Mac.ready) { store.set('mac', 1); if (player===Far) Far.attach(); } else lost(); };
Far.onchange = e => { if (player===Far) changed(e); };
setInterval(() => { if (document.hidden) return; if (!Rec.on && !Rec.starting) Mac.look(secret); if (watching && player===Far && Far.stuck) { lost(); Mac.drop(); } }, 3000);
function changed(s){
  if (!watching) return;
  if (s===1) { btn = 0; if (!Rec.on) flash.until = 0; }
  if (!(flash.until>Date.now()) && !Rec.starting) status(); peek();
  if (s===0 && playing+1<videos.length) open(playing+1);
}
function close(){
  watching = false; document.body.classList.remove('watching'); Rec.stop(); flash.until = 0;
  if (player===Far || ready) player.stopVideo();
  Second.stop();
  row = playing; draw(); if (!loaded) load(chan);
}
addEventListener('popstate', () => { if (watching) close(); else Gallery.back(); });

let asked = 0;
function choose(){
  if (row<0 && channels[chip].id==='signin') {
    if (Date.now()-asked < 15000) { asked = 0; location.href = SIGNIN; return; }
    asked = Date.now(); return note('Opens Google to sign in to YouTube. Pinch again to go. Then close and reopen this app.');
  }
  if (row<0) { load(chip); return; }
  if (videos[row] && videos[row].clip) return Gallery.open(row);
  if (ready && videos[row]) open(row);
}
// Picture size: whole video, medium, filling the display (sides cut off), or guitar tabs
const SIZES = ['Whole video','Medium','Full screen','Tabs, one row','Tabs, big','Tabs, big and dark'];
let size = 2;
const isTab = () => playing>=0 && videos[playing] && /\bTABS?\b/i.test(videos[playing].title);
const sizeKey = () => isTab() ? 'tabs2' : 'size';           // tab videos remember their own size
function pickSize(){ const s = store.get(sizeKey()); size = SIZES[s] ? s : (isTab() ? 4 : 2); }
// Tabs are a strip along the bottom of a 1280x720 picture: 480 down to 720, ending at x=1100 where the chord box starts.
// Show only that strip. The whole width stays, because the notes being played move all the way across it.
const TAB = { top:480, high:240, wide:1100, half:575 };
function fit(){
  const W = $('watch').clientWidth, H = $('watch').clientHeight, full = Math.max(1, H*16/9/W), f = $('frame').style, st = $('stage').style;
  document.body.classList.toggle('tabs', size>=3); st.filter = ''; document.body.classList.toggle('big', size>=4);
  if (size<4) Second.stop();
  if (size<3) { f.cssText = 'width:' + Math.round(W*[1, (1+full)/2, full][size]) + 'px'; return; }
  const cut = (e, from, to, top, high) => {        // show picture columns from..to of the strip as one full-width row
    const x = W/(to-from), y = high/TAB.high;
    e.cssText = `width:1280px;left:0;top:0;transform-origin:0 0;clip-path:inset(${TAB.top}px ${1280-to}px 0 ${from}px);transform:translate(${-from*x}px,${top-TAB.top*y}px) scale(${x},${y})`;
  };
  if (size===3) return cut(f, 0, TAB.wide, H*.22, H*.64);
  const high = (H-44)/2;                              // two rows: left half above, right half below, nearly twice as wide
  cut(f, 0, TAB.half, 6, high); cut($('frame2').style, TAB.wide-TAB.half, TAB.wide, 14+high, high);
  $('wait2').style.cssText = `top:${14+high}px;height:${high}px`;
  if (size===5) st.filter = 'invert(1) hue-rotate(180deg)';   // light notes on black, which is see-through on the glasses
  if (player===Far) document.body.classList.add('row2'); else Second.show();
}
// The lower row is a second, silent player kept in step with the first (a page may not copy another site's picture)
const Second = (() => {
  let p, ok = false, id = '', gaps = [], rest = 0;
  const cover = on => document.body.classList.toggle('row2', !on);
  function show(){
    if (!ready || !watching || !videos[playing]) return;
    if (!p) {
      p = new YT.Player('player2', { width:'100%', height:'100%', playerVars:{ controls:0, disablekb:1, playsinline:1, rel:0, fs:0, mute:1, origin:location.origin },
        events:{ onReady(){ ok = true; p.getIframe().tabIndex = -1; p.mute(); show(); }, onApiChange:nocaptions, onStateChange:nocaptions, onError(){ if (size>=4 && watching) { size = 3; fit(); flash('Second row won’t load, so showing one row', 4000); } } } });
      return cover(true);
    }
    if (!ok || id===videos[playing].id) return;
    id = videos[playing].id; gaps = []; rest = Date.now()+1500; cover(true); p.mute();
    p.loadVideoById({ videoId:id, startSeconds:Math.max(0, player.getVideoData().video_id===id ? player.getCurrentTime() : 0) });
  }
  function stop(){ if (ok && id) { id = ''; p.stopVideo(); } cover(true); }
  setInterval(() => {
    if (!ok || !id || !watching || size<4 || player!==tube) return;
    const a = player.getPlayerState(), b = p.getPlayerState(), gap = player.getCurrentTime()-p.getCurrentTime();
    if (b===1 && a!==1 && a!==3) p.pauseVideo();
    if (a===1 && (b===2 || b===5 || b===0)) p.playVideo();
    const live = b===1 || b===2 || b===3; cover(!live || Math.abs(gap)>1.5);
    if (!live || a===-1 || Date.now()<rest) { gaps = []; return; }
    gaps.push(gap); if (gaps.length<4) return;
    const mid = [...gaps].sort((x,y) => x-y)[1]; gaps = [];
    if (Math.abs(mid)>.3) { p.seekTo(player.getCurrentTime()+(a===1 ? .15 : 0), true); rest = Date.now()+2000; }
  }, 300);
  return { show, stop, get gap(){ return ok && id ? player.getCurrentTime()-p.getCurrentTime() : null; } };
})();
addEventListener('resize', fit);
function peek(){                          // show the title and progress, then clear them away while playing
  const on = player.getPlayerState();
  $('info').classList.remove('hide');
  document.body.classList.toggle('paused', on===2);
  if (on===2) $('help').replaceChildren(...(Rec.on ? ['▶ Play','■ Stop recording'] : Mic.ready ? ['▶ Play','● Record'] : ['▶ Play','● Record','● Record, video muted']).map((t,i) => {
    const b = document.createElement('span'); b.className = 'btn' + (i===btn?' sel':''); b.textContent = t; return b;
  }), document.body.classList.contains('tabs') ? '' : '↑ ↓ size');
  else $('help').textContent = 'Pinch: pause · ← → skip 10s · ↑ ↓ volume';
  clearTimeout(peek.t);
  peek.t = setTimeout(() => { if (player.getPlayerState()===1) $('info').classList.add('hide'); }, 2500);
}
function toggle(){ player.getPlayerState()===1 ? player.pauseVideo() : player.playVideo(); }
let btn = 0;                              // which paused button is picked: play, or record
let muted = false, nomic = store.get('nomic') || 0;      // nomic: this browser can't film with the mic during a video
const unmute = () => { if (muted) { muted = false; player.unMute(); } };
async function record(quiet){
  if (Rec.starting) return;
  if (Rec.on) { await Rec.stop(); return; }
  clearTimeout(flash.t); $('state').textContent = 'Starting camera… Allow it if asked';
  const way = Mic.ready ? 0 : nomic || (quiet ? 1 : 0);
  if (Rec.WAYS[way].mute && !player.isMuted()) { muted = true; player.mute(); }
  const r = await Rec.start(videos[playing].title, way, Mic.track);
  if (!r.ok) unmute();
  if (!watching) { Rec.stop(); return; }
  btn = 0; tick(); peek(); flash(r.text, r.ok ? 3000 : 8000);
  if (r.ok) player.playVideo();
}
Rec.onstop = (t, lost) => {
  btn = 0; tick(); unmute();
  if (lost) {
    const code = `${lost.what}, ${lost.sec}s, way ${lost.way+1}`, early = lost.sec<15;
    if (early && lost.way>0) { nomic = lost.way<Rec.WAYS.length-1 ? lost.way+1 : 0; store.set('nomic', nomic); }
    t = !early ? `Glasses stopped the ${lost.what} (${code}). Clip saved.` : /^recorder/.test(lost.what) ? `Couldn’t make a video file (${code}).` : `Glasses stopped the ${lost.what} (${code}). Try again with the video muted.`;
    if (watching) { btn = early ? 2 : 0; player.pauseVideo(); peek(); flash(t, 60000); return; }
  }
  if (watching) { peek(); flash(t, 4000); } else if (channels[chan].id==='clips') loadClips(chan, t); else note(t + '. Find it under Clips.');
};
Mic.onchange = () => { if (!watching) return; if (Rec.on && !Mic.ready) flash('Phone mic dropped out', 5000); else if (!Rec.on) { btn = 0; if (!(flash.until>Date.now())) status(); peek(); } };
setInterval(() => { if (!document.hidden && !Rec.on && !Rec.starting && !sending) Mic.look(secret); }, 8000);
Mic.look(secret); Mac.look(secret);
function tick(){ document.body.classList.toggle('rec', Rec.on); if (Rec.on) $('rec').textContent = clock(Rec.ms/1000); }
function flash(t, ms = 1200){ $('state').textContent = t; clearTimeout(flash.t); flash.t = setTimeout(() => { flash.t = 0; status(); }, ms); flash.until = Date.now()+ms; }
const sharp = () => { const q = ({small:240,tiny:144,medium:360,large:480,hd720:720,hd1080:1080})[tube.getPlaybackQuality && tube.getPlaybackQuality()]; return q ? ' · ' + q + 'p' : ''; };
let blocked = false;                     // YouTube refused this video, so keep saying so
function status(){ if (blocked) { $('state').textContent = 'YouTube won’t play this one here. Go back and pick another.'; return; } $('state').textContent = ({'-1':'Ad playing, or pinch to start',1:player===Far ? 'Playing from your Mac, no ads' : 'Playing' + sharp(),2:'Paused · ' + (Mic.ready ? 'phone mic connected' : 'glasses mic'),3:'Loading…',0:'Finished'})[player.getPlayerState()] || 'Pinch to play'; }

function act(k){
  if (typing) { if (k==='ArrowDown') leave(true); if (k==='ArrowUp') leave(false); return; }
  if (Gallery.on) return Gallery.key(k);
  if (watching) {
    if (!ready) return;
    const paused = player.getPlayerState()===2;
    if (Rec.starting) return;
    if (k==='Enter') paused && btn>0 ? record(btn===2) : toggle();
    if (paused && (k==='ArrowLeft' || k==='ArrowRight')) btn = Math.max(0,Math.min(Rec.on || Mic.ready ? 1 : 2, btn+(k==='ArrowRight'?1:-1)));
    else if (k==='ArrowLeft' || k==='ArrowRight') { const d = k==='ArrowLeft'?-10:10; player.seekTo(Math.max(0,player.getCurrentTime()+d),true); flash((d>0?'+':'−')+'10 seconds'); }
    if (paused && (k==='ArrowUp' || k==='ArrowDown')) { size = Math.max(0,Math.min(SIZES.length-1,size+(k==='ArrowUp'?1:-1))); store.set(sizeKey(),size); fit(); flash(SIZES[size]); }
    else if (muted && (k==='ArrowUp' || k==='ArrowDown')) flash('Muted while recording');
    else if (k==='ArrowUp' || k==='ArrowDown') { player.unMute(); const v = Math.max(0,Math.min(100,player.getVolume()+(k==='ArrowUp'?10:-10))); player.setVolume(v); flash('Volume '+v+'%'); }
    peek();
    return;
  }
  if (k==='Enter') return choose();
  if (row<0) {
    if (k==='ArrowRight') chip = Math.min(channels.length-1,chip+1);
    if (k==='ArrowLeft') chip = Math.max(0,chip-1);
    if (k==='ArrowDown' && searching()) return type();
    if (k==='ArrowDown' && videos.length) row = 0;
  } else if (videos[row] && videos[row].clip) return Gallery.grid(k);
  else {
    if (k==='ArrowDown') row = Math.min(videos.length-1,row+1);
    if (k==='ArrowUp') { row--; if (row<0) { if (searching()) return type(); chip = chan; } }
    if (k==='ArrowLeft' || k==='ArrowRight') { row = -1; chip = Math.max(0,Math.min(channels.length-1,chan+(k==='ArrowRight'?1:-1))); }
  }
  draw();
}
const KEYS = ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter'];
addEventListener('keydown', e => {
  if (e.key==='Escape' && (watching || Gallery.on)) return history.back();   // desktop stand-in for the back gesture
  if (!KEYS.includes(e.key)) return;
  if (typing && !['ArrowUp','ArrowDown'].includes(e.key)) return;   // let the glasses open their own text entry
  e.preventDefault(); if (e.repeat && e.key==='Enter') return;
  act(e.key);
}, true);
// Fallbacks in case swipes arrive as scrolling or touch instead of arrow keys
let lastWheel = 0;
addEventListener('wheel', e => {
  if (Date.now()-lastWheel<250) return; lastWheel = Date.now();
  act(Math.abs(e.deltaX)>Math.abs(e.deltaY) ? (e.deltaX>0?'ArrowRight':'ArrowLeft') : (e.deltaY>0?'ArrowDown':'ArrowUp'));
}, {passive:true});
let touch;
addEventListener('touchstart', e => { touch = e.touches[0]; }, {passive:true});
addEventListener('touchend', e => {
  const t = e.changedTouches[0]; if (!touch) return;
  const x = t.clientX-touch.clientX, y = t.clientY-touch.clientY; touch = null;
  if (Math.max(Math.abs(x),Math.abs(y))<30) return;
  act(Math.abs(x)>Math.abs(y) ? (x>0?'ArrowRight':'ArrowLeft') : (y>0?'ArrowDown':'ArrowUp'));
}, {passive:true});
$('watch').addEventListener('click', () => { if (watching && ready) act('Enter'); });

// Keep keys coming to this page, never into YouTube's frame
setInterval(() => {
  if (document.activeElement && document.activeElement.tagName==='IFRAME') { document.activeElement.blur(); window.focus(); }
  tick();
  if (!watching || !ready || !player.getDuration) return;
  const d = player.getDuration()||0, t = player.getCurrentTime()||0, f = clock;
  $('fill').style.width = d ? (100*t/d)+'%' : 0; $('time').textContent = d ? f(t)+' / '+f(d) : '';
}, 500);

// YouTube turns captions on by itself for muted videos, which would cover the tabs
function nocaptions(e){ try { e.target.unloadModule('captions'); e.target.setOption('captions', 'track', {}); } catch {} }

window.onYouTubeIframeAPIReady = () => {
  player = tube = new YT.Player('player', {
    width:'100%', height:'100%',
    playerVars:{ controls:0, disablekb:1, playsinline:1, rel:0, fs:0, origin:location.origin },
    events:{
      onReady(){ ready = true; tube.getIframe().tabIndex = -1; },
      onApiChange:nocaptions,
      onStateChange(e){ nocaptions(e); if (player===tube) changed(e.data); },
      onError(e){ if (!watching || player!==tube) return; blocked = true; $('info').classList.remove('hide'); clearTimeout(peek.t); status(); }
    }
  });
};
Gallery.start(); draw(); load(2);
(function youtube(){                       // keep trying: the glasses' connection can take a moment to come back
  const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = () => { s.remove(); note('No internet on the glasses. Trying again…'); setTimeout(youtube, 3000); };
  s.onload = () => { if (!loaded) note('Loading…'); };
  document.head.append(s);
})();
if ('serviceWorker' in navigator) {
  const had = navigator.serviceWorker.controller;            // a new version just arrived: switch to it right away unless busy
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !watching && !Rec.on && !sending && !Gallery.on) location.reload(); });
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
