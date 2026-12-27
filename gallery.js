'use strict';
// Recorded clips as a photo gallery: a grid of thumbnails, a full-screen player, swipe between clips, delete and send.
const Gallery = (() => {
  const COLS = 3, el = id => document.getElementById(id);
  let on = false, at = -1, btn = 0, asking = false, turn = 0, url = '', msg = '', msgT, hideT;
  const v = () => el('clip'), playing = () => !v().paused && !v().ended;
  const when = id => {
    const d = new Date(id), days = Math.round((new Date().setHours(0,0,0,0) - new Date(id).setHours(0,0,0,0)) / 864e5);
    return (days===0 ? 'Today' : days===1 ? 'Yesterday' : d.toLocaleDateString([], {month:'short',day:'numeric'})) + ', ' + d.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
  };

  function tile(b, c){
    b.className += ' tile'; b.setAttribute('aria-label', 'Clip, ' + when(c.id));
    if (c.thumb) { const im = new Image(); im.src = c.thumb; im.alt = ''; b.append(im); }
    const t = document.createElement('span'); t.textContent = (c.sent ? '✓ ' : '') + clock(c.ms/1000); b.append(t);
  }
  // A picture for each clip, made once from its first second and kept with it
  async function thumbs(list, still){
    for (const x of list) {
      if (x.clip.thumb || !still()) continue;
      const t = await picture(x.clip).catch(() => '');
      if (!t) continue;
      x.clip.thumb = t; await Rec.update(x.clip).catch(() => {});
      if (still()) draw();
    }
  }
  async function picture(c){
    const u = URL.createObjectURL(await Rec.blob(c, 3)), p = document.createElement('video');
    const got = (e, ms) => new Promise(ok => { p.addEventListener(e, () => ok(true), {once:true}); setTimeout(() => ok(false), ms); });
    try {
      p.muted = p.playsInline = true; p.preload = 'auto'; p.src = u;
      if (!await got('loadeddata', 5000)) return '';
      const s = got('seeked', 1500); p.currentTime = 0.5; await s;
      const k = document.createElement('canvas'), W = k.width = 270, H = k.height = 360, z = Math.max(W/p.videoWidth, H/p.videoHeight);
      k.getContext('2d').drawImage(p, (W-p.videoWidth*z)/2, (H-p.videoHeight*z)/2, p.videoWidth*z, p.videoHeight*z);
      return k.toDataURL('image/jpeg', .75);
    } finally { p.removeAttribute('src'); p.load(); URL.revokeObjectURL(u); }
  }

  function open(i){
    if (!on) history.pushState({v:1}, '');
    on = true; document.body.classList.add('viewing'); show(i);
  }
  async function show(i){
    const mine = ++turn, c = videos[i].clip;
    at = row = i; btn = 0; asking = false; msg = ''; unload();
    el('vwhen').textContent = when(c.id); el('vcount').textContent = (i+1) + ' of ' + videos.length;
    v().poster = c.thumb || ''; panel();
    try {
      const b = await Rec.blob(c); if (mine!==turn || !on) return;
      v().src = url = URL.createObjectURL(b); await v().play();
    } catch (e) { if (mine===turn && on && e.name!=='AbortError') say(e.name==='NotAllowedError' ? 'Pinch to play' : 'The glasses can’t play this clip. Send it to your phone or Mac.', 9000); }
    if (mine===turn) panel();
  }
  function unload(){ v().pause(); v().removeAttribute('src'); v().load(); if (url) URL.revokeObjectURL(url); url = ''; }
  function close(){
    on = false; asking = false; turn++; unload(); clearTimeout(hideT);
    document.body.classList.remove('viewing'); draw(); if (!sending) note(hint());
  }
  const hint = () => videos.length ? videos.length + (videos.length===1 ? ' clip' : ' clips') + ' · pinch to open' : 'No clips yet. Pause a video, then choose Record.';
  function back(){                                    // the back gesture: leave the delete question first, then the clip
    if (!on) return;
    if (asking) { asking = false; btn = 0; history.pushState({v:1}, ''); return panel(); }
    close();
  }
  function say(t, ms = 3000){ msg = t; clearTimeout(msgT); msgT = setTimeout(() => { msg = ''; if (on) panel(); }, ms); if (on) panel(); }

  function panel(){
    if (!on || !videos[at]) return;
    const c = videos[at].clip, go = playing(), box = el('vbtns');
    el('vbar').classList.remove('hide'); el('view').classList.toggle('asking', asking);
    el('vmsg').textContent = asking ? 'Delete this clip?' + (c.sent ? '' : ' It hasn’t been sent anywhere yet.') : msg || (go ? '' : c.sound || '');
    const names = asking ? ['Cancel','Delete'] : go ? [] : [v().ended ? '↻ Replay' : '▶ Play', c.sent ? 'Send again' : 'Send', 'Delete'];
    box.replaceChildren(...names.map((t,i) => { const b = document.createElement('span'); b.className = 'btn' + (i===btn?' sel':'') + (asking&&i===1?' red':''); b.textContent = t; return b; }));
    clearTimeout(hideT); if (go && !msg) hideT = setTimeout(() => { if (playing()) el('vbar').classList.add('hide'); }, 2000);
  }
  function key(k){
    const go = playing(), side = k==='ArrowRight' ? 1 : k==='ArrowLeft' ? -1 : 0;
    if (asking) {
      if (side) btn = side>0 ? 1 : 0;
      if (k==='Enter') { if (btn===1) return erase(); asking = false; btn = 0; }
    } else if (go) {                                  // playing: swipe between clips, pinch to pause
      if (side && videos[at+side]) return show(at+side);
      if (side) say(side>0 ? 'Last clip' : 'First clip', 1200);
      if (k==='Enter') { v().pause(); btn = 0; }
      if (k==='ArrowUp' || k==='ArrowDown') { v().volume = Math.max(0, Math.min(1, Math.round(v().volume*10 + (k==='ArrowUp'?1:-1))/10)); say('Volume ' + Math.round(v().volume*100) + '%', 1200); }
    } else {                                          // paused: swipe picks a button, up and down change clip
      if (side) btn = Math.max(0, Math.min(2, btn+side));
      if (k==='ArrowDown' && videos[at+1]) return show(at+1);
      if (k==='ArrowUp' && videos[at-1]) return show(at-1);
      if (k==='Enter') {
        if (btn===0) v().play().catch(() => {});
        if (btn===1) sendClips(videos[at]);
        if (btn===2) { if (sending) say('Wait for sending to finish'); else { asking = true; btn = 0; } }
      }
    }
    panel();
  }
  async function erase(){
    const c = videos[at].clip; asking = false;
    try { await Rec.remove(c.id); } catch { return say('Couldn’t delete it. Try again.'); }
    videos.splice(at, 1);
    if (videos.length) { show(Math.min(at, videos.length-1)); say('Deleted', 1500); } else { row = -1; history.back(); }
  }
  function grid(k){                                   // moving around the thumbnails
    if (k==='ArrowRight') row = Math.min(videos.length-1, row+1);
    if (k==='ArrowLeft') row = Math.max(0, row-1);
    if (k==='ArrowDown' && Math.floor(row/COLS) < Math.floor((videos.length-1)/COLS)) row = Math.min(videos.length-1, row+COLS);
    else if (k==='ArrowUp') { row -= COLS; if (row<0) { row = -1; chip = chan; } }
    draw();
  }
  function start(){
    for (const e of ['play','pause','ended']) v().addEventListener(e, () => { if (e==='ended') btn = 0; panel(); });
    v().addEventListener('timeupdate', () => { const c = on && videos[at] && videos[at].clip; if (!c) return; const s = c.ms/1000, t = v().ended ? s : Math.min(s, v().currentTime); el('vfill').style.width = (s ? 100*t/s : 0) + '%'; el('vtime').textContent = clock(t) + ' / ' + clock(s); });
    el('view').addEventListener('click', () => key('Enter'));
  }
  return { tile, thumbs, picture, open, back, say, key, grid, hint, start, get on(){ return on; } };
})();
