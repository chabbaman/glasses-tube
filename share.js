'use strict';
// Keeps the save page's clip list up to date, and sends it the clips it asks for
const Share = (() => {
  let want = [], told = new Map(), timer, tries = 0, current = 0, rest = 0;
  const news = () => { clearTimeout(timer); timer = setTimeout(tellAll, 300); };
  async function tellAll(){
    if (!Mic.linked) return;
    const all = (await Rec.list().catch(() => [])).filter(c => c.id!==Rec.id);
    for (const c of all) {
      const sum = [c.sent, !!c.thumb, c.bytes].join();
      if (told.get(c.id)===sum) continue;
      told.set(c.id, sum); Mic.tell({ clip:{ id:c.id, title:c.title, ms:c.ms, bytes:c.bytes, sent:c.sent, thumb:c.thumb || '' } });
    }
    Mic.tell({ clips:all.map(c => c.id), rec:Rec.on });
    const bare = all.find(c => !c.thumb && !c.nothumb);           // a picture for the newest clip without one
    if (bare && !Rec.on) { const t = await Gallery.picture(bare).catch(() => ''); if (t) bare.thumb = t; else bare.nothumb = true; await Rec.update(bare).catch(() => {}); }
  }
  // Sending uses the same Wi-Fi as the video, so unless you tapped "Get it now" it waits until nothing is playing
  const free = now => !Rec.on && !Rec.starting && !document.hidden && (now || !((watching && [1,3,-1].includes(player.getPlayerState())) || (Gallery.on && !document.getElementById('clip').paused)));
  async function pump(){
    if (sending || current || Date.now()<rest || !Mic.linked) return;
    const w = want.find(w => free(w.now)); if (!w) return;
    const c = (await Rec.list().catch(() => [])).find(c => c.id===w.id);
    if (!c) { want = want.filter(x => x!==w); return; }
    if (sending || current) return;
    current = w.id; sending = true; let ok = false;
    try { await Rec.send(c, secret, () => {}, () => free(w.now)); ok = true; } catch {}
    current = 0; sending = false;
    if (ok) { want = want.filter(x => x!==w); tries = 0; }
    else if (free(w.now) && ++tries>=4) { want = want.filter(x => x!==w); tries = 0; Mic.tell({ failed:w.id }); }
    else rest = Date.now()+2000;
    if (ok && channels[chan].id==='clips' && !watching) { for (const v of videos) if (v.clip && v.clip.id===c.id) v.clip.sent = true; if (!Gallery.on) draw(); }
  }
  Mic.onlink = () => { told.clear(); news(); };
  Mic.onmsg = m => { if (typeof m.want==='number') { const w = want.find(w => w.id===m.want); if (w) w.now ||= !!m.now; else want.push({ id:m.want, now:!!m.now }); rest = 0; pump(); } };
  Rec.onlist = news; setInterval(pump, 1000);
  return { news };
})();
