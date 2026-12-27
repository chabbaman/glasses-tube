'use strict';
// A live link from the save page on a phone or computer. It sends its microphone, already cleaned up and turned up, and
// is told about new clips. Both ends prove they hold the private key before any sound is sent or used.
const Mic = (() => {
  let peer, conn, call, id, key, el, stream = null, waiting = null, proof = '', busy = false, timer;
  const track = () => stream && stream.getAudioTracks()[0];
  const ready = () => { const t = track(); return !!(t && t.readyState==='live' && !t.muted); };
  function quiet(){ const was = ready(); stream = waiting = null; proof = ''; if (was) api.onchange(); }
  function drop(){
    clearTimeout(timer); busy = false;
    const a = call, c = conn; call = conn = null; if (a) a.close(); if (c) c.close();
    if (el) el.srcObject = null; quiet();
  }
  function accept(){                                   // use the stream only if it comes from the page that holds the key
    if (!waiting || !proof || !call) return;
    if (print(call.peerConnection.remoteDescription.sdp)!==proof) return drop();
    el ||= new Audio(); el.muted = true; el.srcObject = waiting; el.play().catch(() => {});   // browsers only decode it if something plays it
    stream = waiting; waiting = null; clearTimeout(timer);
    for (const e of ['mute','unmute','ended']) track().addEventListener(e, () => api.onchange());
    api.onchange();
  }
  async function look(secret){                         // cheap to call often: does nothing if already connected
    if (!secret || !window.RTCPeerConnection || conn || busy) return;
    busy = true;
    try { await Link.load(); id ||= await Link.idFor(secret); key ||= await Link.keyFor(secret); } catch { busy = false; return; }
    if (peer && !peer.destroyed && !peer.disconnected) return dial();
    if (peer) peer.destroy();
    peer = new Peer();
    peer.on('open', dial); peer.on('error', drop); peer.on('disconnected', () => { if (!conn || !conn.open) drop(); });
    peer.on('call', c => {
      if (c.peer!==id || !conn) return c.close();
      if (call) call.close(); call = c; waiting = null;
      c.on('stream', s => { if (c===call && s!==stream) { waiting = s; accept(); } }); c.on('close', () => { if (c===call) { call = null; quiet(); } });
      c.answer(undefined, { sdpTransform:hifi });
    });
    timer = setTimeout(drop, 12000);
  }
  function dial(){
    clearTimeout(timer); timer = setTimeout(() => { if (!conn || !conn.open) drop(); }, 9000);
    const c = conn = peer.connect(id, { label:'mic', reliable:true, serialization:'raw' });
    c.on('open', () => { clearTimeout(timer); busy = false; tell({ mic:'hello' }); api.onlink(); });
    c.on('data', async d => { try {
      const { msg } = await Link.unseal(key, d); if (c!==conn || !msg) return;
      if (msg.mic==='on') { proof = msg.print; accept(); } else if (msg.mic==='off') quiet(); else api.onmsg(msg);
    } catch {} });
    c.on('close', () => { if (c===conn) drop(); }); c.on('error', () => { if (c===conn) drop(); });
  }
  let line = Promise.resolve();                        // messages arrive in the order they were sent
  const tell = m => line = line.then(async () => { const c = conn; if (!c || !c.open) return; c.dataChannel.send(await Link.seal(key, 0, m)); }).catch(() => {});
  const print = sdp => (/a=fingerprint:\S+ (\S+)/.exec(sdp || '') || [])[1] || '';
  // Ask for music quality: stereo, high bitrate, no cutting out in quiet moments
  const hifi = sdp => { const pt = (/a=rtpmap:(\d+) opus/i.exec(sdp) || [])[1]; return pt ? sdp.replace(new RegExp('(a=fmtp:' + pt + ' [^\\r\\n]*)'), '$1;stereo=1;sprop-stereo=1;maxaveragebitrate=256000;usedtx=0') : sdp; };
  const api = { look, tell, hifi, print, onchange(){}, onmsg(){}, onlink(){}, get linked(){ return !!(conn && conn.open); }, get ready(){ return ready(); }, get track(){ return ready() ? track() : null; } };
  return api;
})();
