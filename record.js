'use strict';
// Films with the glasses' camera while the video plays. Only the camera is recorded, never the display.
const Rec = (() => {
  const TYPES = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2','video/mp4;codecs=avc1.42E01F,opus','video/mp4','video/webm;codecs=vp8,opus','video/webm'];
  let db, stream, rec, clip, tail = Promise.resolve(), starting = false, stopping = null, lock, problem = '';

  // Saved clips live on the glasses in small parts, so a crash loses only the last second or two
  const open = () => db ||= new Promise((ok, no) => {
    const r = indexedDB.open('clips', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('clips', {keyPath:'id'}); r.result.createObjectStore('parts'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => { db = null; no(r.error); };
  });
  async function tx(stores, mode, fn){
    const d = await open();
    return new Promise((ok, no) => {
      const t = d.transaction(stores, mode), q = fn(...stores.map(s => t.objectStore(s)));
      t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error || new Error('Storage failed'));
    });
  }
  const list = async () => (await tx(['clips'],'readonly', c => c.getAll())).filter(c => c.parts).sort((a,b) => b.id-a.id);
  const part = (id, n) => tx(['parts'],'readonly', p => p.get([id,n]));
  const update = c => tx(['clips'],'readwrite', s => { s.put(c); });
  const remove = id => tx(['clips','parts'],'readwrite', (c,p) => { c.delete(id); p.delete(IDBKeyRange.bound([id,0],[id,Infinity])); });

  const why = e => ({
    NotFoundError: 'No camera for this app. Turn on Developer Mode, then add the app again.',
    NotAllowedError: 'Camera is blocked. Allow camera and microphone in the app menu, under Permissions.',
    NotReadableError: 'Camera is busy. End any call or recording, then try again.'
  })[e && e.name] || 'Couldn’t start the camera' + (e && e.name ? ' (' + e.name + ')' : '') + '.';

  // The glasses may shut the camera or mic off once a video plays. Each failed try moves on to the next way of filming.
  const WAYS = [{mic:true,mute:false}, {mic:true,mute:true,label:'video muted'}, {mic:false,mute:true,label:'no mic'}, {mic:false,mute:true,low:true,label:'no mic, small'}];
  async function camera(way){
    const m = navigator.mediaDevices;
    if (!m || !m.getUserMedia || !window.MediaRecorder) throw new DOMException('', 'NotFoundError');
    const video = way.low ? { width:{ideal:480}, height:{ideal:640}, frameRate:{ideal:15} } : { width:{ideal:720}, height:{ideal:1280}, frameRate:{ideal:30} };
    if (!way.mic) return await m.getUserMedia({ video });
    // The mic is tuned for speech; ask for plain sound so the guitar isn't filtered out (the glasses may ignore this)
    const audio = { echoCancellation:{ideal:false}, noiseSuppression:{ideal:false}, autoGainControl:{ideal:false} };
    try { return await m.getUserMedia({ video, audio }); }
    catch (e) { if (e.name==='NotAllowedError') throw e; return await m.getUserMedia({ video }); }   // mic missing or busy: film without sound
  }
  const release = s => s && s.getTracks().forEach(t => t.stop());

  async function start(title, n = 0){
    if (starting || rec) return { ok:false, text:'Already recording' };
    starting = true; problem = '';
    let s;
    try {
      const way = WAYS[n]; s = await camera(way);
      if (document.hidden) throw new DOMException('', 'AbortError');
      const type = TYPES.find(t => MediaRecorder.isTypeSupported(t));
      const r = new MediaRecorder(s, { ...(type && {mimeType:type}), videoBitsPerSecond:5e6, audioBitsPerSecond:128e3 });
      const c = clip = { id:Date.now(), title, type:r.mimeType || type || 'video/mp4', parts:0, bytes:0, ms:0, sent:false };
      await update(c);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      r.ondataavailable = e => {
        if (!e.data.size) return;
        const ms = Date.now()-c.id;
        tail = tail.then(async () => {
          if (c.full) return;
          const buf = await e.data.arrayBuffer(), next = { ...c, parts:c.parts+1, bytes:c.bytes+buf.byteLength, ms };
          await tx(['clips','parts'],'readwrite', (cs,ps) => { ps.put(buf,[c.id,c.parts]); cs.put(next); });
          Object.assign(c, next);
        }).catch(() => { c.full = true; stop('Storage is full, so recording stopped. Send and delete old clips.'); });
      };
      const lost = what => { if (stream===s) stop('', { what, way:n, sec:Math.round((Date.now()-c.id)/100)/10 }); };
      r.onerror = e => lost('recorder ' + ((e.error && e.error.name) || 'error'));
      s.getVideoTracks()[0].addEventListener('ended', () => lost('camera'));
      s.getAudioTracks().forEach(t => t.addEventListener('ended', () => { if (n===0) lost('mic'); }));   // later ways keep filming without sound
      stream = s; rec = r; r.start(1000);
      navigator.wakeLock && navigator.wakeLock.request('screen').then(l => { rec ? lock = l : l.release(); }).catch(() => {});
      return { ok:true, text: s.getAudioTracks().length ? 'Recording' : 'Recording without sound' };
    } catch (e) {
      release(s); stream = rec = null;
      if (clip) remove(clip.id).catch(() => {});
      clip = null;
      return { ok:false, text: why(e) };
    } finally { starting = false; }
  }
  function stop(reason = '', lost = null){
    if (!rec) return stopping || Promise.resolve(null);
    const r = rec, s = stream, c = clip;
    rec = stream = clip = null; problem = reason;
    if (lock) { lock.release().catch(() => {}); lock = null; }
    return stopping = (async () => {
      if (r.state!=='inactive') await new Promise(ok => { r.addEventListener('stop', ok, {once:true}); setTimeout(ok, 4000); try { r.stop(); } catch { ok(); } });
      release(s); await tail;
      if (!c.parts) await remove(c.id).catch(() => {});
      stopping = null; api.onstop(problem || (c.parts ? 'Clip saved' : 'Nothing was recorded'), lost);
      return c;
    })();
  }
  addEventListener('visibilitychange', () => { if (document.hidden) stop('Recording stopped when the app closed. The clip is saved.'); });
  addEventListener('pagehide', () => stop());

  // Sends one clip to the save page, and resolves once that page confirms it has every byte
  async function send(c, secret, say, alive){
    if (!secret) throw new Error('This app address has no save key. Add the app again with the new address.');
    if (!window.RTCPeerConnection) throw new Error('These glasses can’t send clips from the browser.');
    await Link.load();
    const key = await Link.keyFor(secret), id = await Link.idFor(secret), peer = new Peer();
    let done, fail; const result = new Promise((ok,no) => { done = ok; fail = no; }); result.catch(() => {});
    const timer = setTimeout(() => fail(new Error('Save page not found. Open it on your phone or computer, then pinch to retry.')), 25000);
    const watch = setInterval(() => { if (!alive()) fail(new Error('Paused. Pinch to send again.')); }, 500);
    const dropped = () => fail(new Error('Connection dropped. Pinch to send again.'));
    peer.on('error', e => fail(new Error(e.type==='peer-unavailable' ? 'Open the save page on your phone or computer, then pinch to retry.' : 'Couldn’t connect (' + e.type + '). Pinch to retry.')));
    peer.on('open', () => {
      const conn = peer.connect(id, { reliable:true, serialization:'raw' });
      conn.on('close', dropped); conn.on('error', dropped);
      let ready, last = Date.now(); const hello = new Promise(ok => ready = ok);
      conn.on('data', async d => {
        try { const { msg } = await Link.unseal(key, d); last = Date.now(); if (msg.ready) ready(); if (msg.saved===c.id) done(); if (msg.failed===c.id) fail(new Error('The save page missed part of it. Pinch to send again.')); } catch {}
      });
      conn.on('open', async () => {
        try {
          const dc = conn.dataChannel, put = async (k,b) => {
            const sealed = await Link.seal(key,k,b);
            while (dc.bufferedAmount > 2e6) { if (!alive() || dc.readyState!=='open') throw new Error('Connection dropped. Pinch to send again.'); await new Promise(r => setTimeout(r,20)); }
            dc.send(sealed);
          };
          await put(0, { clip:{ id:c.id, title:c.title, type:c.type, bytes:c.bytes, ms:c.ms } });
          await hello; clearTimeout(timer);
          let sent = 0;
          for (let n=0; n<c.parts; n++) {
            const buf = await part(c.id, n);
            for (let i=0; i<buf.byteLength; i+=Link.PIECE) await put(1, buf.slice(i, i+Link.PIECE));
            sent += buf.byteLength; say('Sending ' + Math.floor(100*sent/c.bytes) + '%');
          }
          await put(0, { end:c.id });
          say('Finishing…');
          setTimeout(() => fail(new Error('The save page didn’t answer. Pinch to send again.')), 30000);
        } catch (e) { fail(e); }
      });
    });
    say('Connecting…');
    try { await result; c.sent = true; await update(c); }
    finally { clearTimeout(timer); clearInterval(watch); peer.destroy(); }
  }
  const api = { WAYS, start, stop, list, remove, send, onstop(){}, get on(){ return !!rec; }, get starting(){ return starting; }, get ms(){ return clip ? Date.now()-clip.id : 0; } };
  return api;
})();
