'use strict';
// Plays a video that runs on your Mac, with the same commands as YouTube's own player. The same picture fills both tab
// rows, so they are always in step and only one video comes over the network.
const Far = (() => {
  let n = 0, st = { s:-1, t:0, d:0, id:'', at:0 }, heard = 0, moved = 0, last = -1, id = '';
  const els = () => [document.getElementById('mac1'), document.getElementById('mac2')];
  const sound = () => els()[0];
  function put(s, t = api.getCurrentTime()){ st = { ...st, s, t, at:Date.now() }; api.onchange(s); }
  function attach(){ for (const e of els()) { if (e.srcObject!==Mac.stream) e.srcObject = Mac.stream; if (Mac.stream) e.play().catch(() => {}); } }
  Mac.onmsg = m => {
    if (typeof m.s!=='number') return; heard = Date.now();
    if (m.n<n || m.id!==id) return;                    // from before the last command
    if (m.t!==last) { moved = Date.now(); last = m.t; }
    const was = st.s; st = { s:m.s, t:m.t, d:m.d || st.d, id, at:Date.now() };
    if (was!==m.s) api.onchange(m.s);
  };
  const order = m => Mac.tell({ ...m, n:++n });
  const api = {
    attach, onchange(){},
    get stuck(){ return !!id && (Date.now()-heard>7000 || (st.s!==2 && st.s!==0 && Date.now()-moved>12000)); },
    loadVideoById(o){ const q = typeof o==='string' ? { videoId:o } : o; id = q.videoId; last = -1; heard = moved = Date.now(); st = { s:3, t:q.startSeconds||0, d:0, id, at:Date.now() }; attach(); order({ load:id, t:st.t }); },
    playVideo(){ attach(); moved = Date.now(); order({ do:'play' }); put(1); }, pauseVideo(){ order({ do:'pause' }); put(2); },
    stopVideo(){ if (id) order({ do:'stop' }); id = ''; for (const e of els()) { e.pause(); e.srcObject = null; } },
    seekTo(t){ if (st.d) t = Math.min(t, st.d-1); moved = Date.now(); order({ do:'seek', t }); st = { ...st, t, at:Date.now() }; },
    getPlayerState:() => st.s, getDuration:() => st.d, getVideoData:() => ({ video_id:id }),
    getCurrentTime:() => st.t + (st.s===1 ? Math.min(3, (Date.now()-st.at)/1000) : 0),
    getVolume:() => Math.round(sound().volume*100), setVolume(v){ sound().volume = v/100; },
    mute(){ sound().muted = true; }, unMute(){ sound().muted = false; }, isMuted:() => sound().muted
  };
  return api;
})();
