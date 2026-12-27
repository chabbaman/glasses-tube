// The Mac's half of "play through my Mac". Runs in one YouTube tab (opened with #glasses) in your own browser, where you are
// already signed in, and sends that tab's picture and sound to the glasses. Your sign-in never leaves the browser.
// Built into a userscript with link.js, mic.js and peerjs.min.js; SECRET is filled in there.
(() => {
  if (window.top!==window) return;
  try { if (location.hash==='#glasses') sessionStorage.setItem('glasses-tube', '1'); if (!sessionStorage.getItem('glasses-tube')) return; } catch { return; }
  let pl, v, peer, key, id, now = null, own = null, n = 0, ended = false, retry;
  const log = t => { document.documentElement.dataset.glassesTube = t; };

  // Something to send before a video is loaded. The real picture and sound replace it.
  const blank = document.createElement('canvas'); blank.width = 1280; blank.height = 720; blank.getContext('2d').fillRect(0,0,1280,720);
  const base = new MediaStream([...blank.captureStream(1).getVideoTracks(), ...new AudioContext().createMediaStreamDestination().stream.getAudioTracks()]);

  function find(){                                     // the player's video, kept silent on the Mac without the player noticing
    pl = document.querySelector('#movie_player'); const e = pl && pl.querySelector('video');
    if (!e || !pl.loadVideoById || e===v) return;
    v = e; v.muted = true;
    Object.defineProperty(v, 'muted', { configurable:true, get:() => false, set(){} });
    own = v.captureStream(); own.addEventListener('addtrack', wire);
    v.addEventListener('resize', wire);
    v.addEventListener('loadeddata', () => { wire(); if (!now || !now.want) v.pause(); });
    v.addEventListener('playing', () => { if (!now || !now.want) v.pause(); });
    v.addEventListener('timeupdate', () => { if (now && v.duration>5 && v.duration-v.currentTime<.5 && !ended) { ended = true; pl.pauseVideo(); state(); } });   // stop before YouTube moves on by itself
    for (const x of ['playing','pause','waiting','seeked']) v.addEventListener(x, () => state());
    if (!now) v.pause();
    wire();
  }
  function wire(){
    if (!now || !now.call || !own) return;
    for (const s of now.call.peerConnection.getSenders()) {
      const kind = s.track ? s.track.kind : '', t = own.getTracks().filter(t => t.kind===kind && t.readyState==='live').pop();
      if (t && s.track!==t) s.replaceTrack(t).catch(() => {});
      try {
        const p = s.getParameters(); if (!p.encodings || !p.encodings[0]) continue;
        if (kind==='video') { p.encodings[0].maxBitrate = 8e6; p.encodings[0].scaleResolutionDownBy = Math.max(1, (v.videoHeight || 720)/720); p.degradationPreference = 'maintain-resolution'; } else p.encodings[0].maxBitrate = 256e3;
        s.setParameters(p).catch(() => {});
      } catch {}
    }
  }
  let line = Promise.resolve();
  const tell = m => { const c = now; line = line.then(async () => { if (c && c.open) c.dataChannel.send(await Link.seal(key, 0, m)); }).catch(() => {}); };
  function state(){
    if (!now || !v || !now.want) return;
    const d = pl.getVideoData && pl.getVideoData();
    tell({ n, id:d && d.video_id, s:ended ? 0 : pl.getPlayerState(), t:v.currentTime, d:v.duration || 0 });
  }
  function obey(m){
    find(); if (!pl) return; n = m.n; window._lact = Date.now();       // counts as being here, so YouTube doesn't pause to ask
    if (m.load && /^[\w-]{11}$/.test(m.load)) { now.want = m.load; ended = false; pl.loadVideoById(m.load, +m.t || 0); }
    if (m.do==='play') { if (ended) { ended = false; pl.seekTo(0, true); } pl.playVideo(); }
    if (m.do==='pause') pl.pauseVideo();
    if (m.do==='seek') { ended = false; pl.seekTo(Math.max(0, +m.t || 0), true); }
    if (m.do==='stop') { now.want = ''; pl.pauseVideo(); }
    setTimeout(state, 50);
  }
  async function hello(c){
    if (now && now!==c) { const old = now; now = null; if (old.call) old.call.close(); old.close(); }
    now = c; log('connected');
    const call = c.call = peer.call(c.peer, base, { sdpTransform:Live.hifi });
    for (let i=0; i<50 && !(call.peerConnection.localDescription && Live.print(call.peerConnection.localDescription.sdp)); i++) await new Promise(r => setTimeout(r,100));
    tell({ mac:'on', print:Live.print(call.peerConnection.localDescription.sdp) });
    find(); wire(); call.on('stream', wire);
    call.peerConnection.addEventListener('connectionstatechange', () => { if (call.peerConnection.connectionState==='connected') wire(); });
  }
  function gone(c){ if (now!==c) return; if (c.call) c.call.close(); now = null; if (pl && pl.pauseVideo) pl.pauseVideo(); log('ready'); }
  function connect(){
    clearTimeout(retry); if (peer) peer.destroy();
    const me = peer = new Peer(id), again = () => { if (me!==peer || (now && now.open)) return; log('reconnecting'); clearTimeout(retry); retry = setTimeout(connect, 5000); };
    me.on('open', () => log('ready'));
    me.on('connection', c => {
      if (c.label!=='mac') return c.close();
      c.on('data', async d => { try { const { msg } = await Link.unseal(key, d); if (!msg) return; if (msg.mac==='hello') await hello(c); else if (c===now) obey(msg); } catch {} });   // anything not made with our key is ignored
      c.on('close', () => { gone(c); if (me.disconnected) again(); });
    });
    me.on('disconnected', () => { try { if (me===peer && !me.destroyed) me.reconnect(); } catch {} setTimeout(() => { if (me.disconnected) again(); }, 4000); });
    me.on('error', again);
  }
  (async () => {
    key = await Link.keyFor(SECRET); id = await Link.idFor('mac:' + SECRET);
    setInterval(() => { find(); if (now) state(); document.title = 'Glasses Tube player'; }, 500);
    connect();
  })();
})();
