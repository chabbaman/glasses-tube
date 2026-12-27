'use strict';
// Uses a phone or computer as the microphone: the save page sends its live sound here, and recordings use it
// in place of the glasses' speech mic. Both ends prove they hold the private key before any sound is sent or used.
const Mic = (() => {
  let peer, conn, call, id, key, el, track = null, waiting = null, proof = '', busy = false, timer;
  const print = sdp => (/a=fingerprint:\S+ (\S+)/.exec(sdp || '') || [])[1] || '';
  // Ask for music quality: stereo, high bitrate, no cutting out in quiet moments
  const hifi = sdp => { const pt = (/a=rtpmap:(\d+) opus/i.exec(sdp) || [])[1]; return pt ? sdp.replace(new RegExp('(a=fmtp:' + pt + ' [^\\r\\n]*)'), '$1;stereo=1;sprop-stereo=1;maxaveragebitrate=256000;usedtx=0') : sdp; };
  const ready = () => !!(track && track.readyState==='live' && !track.muted);
  function drop(){
    clearTimeout(timer); const was = ready(); track = waiting = null; proof = ''; busy = false;
    if (call) { call.close(); call = null; } if (conn) { const c = conn; conn = null; c.close(); }
    if (el) el.srcObject = null; if (was) api.onchange();
  }
  function accept(){                                   // use the sound only if it comes from the page that holds the key
    if (!waiting || !proof || !call) return;
    if (print(call.peerConnection.remoteDescription.sdp)!==proof) return drop();
    el ||= new Audio(); el.muted = true; el.srcObject = waiting; el.play().catch(() => {});   // browsers only decode it if something plays it
    track = waiting.getAudioTracks()[0]; waiting = null; clearTimeout(timer);
    for (const e of ['mute','unmute','ended']) track.addEventListener(e, () => api.onchange());
    api.onchange();
  }
  async function look(secret){                         // cheap to call often: does nothing if already connected
    if (!secret || !window.RTCPeerConnection || conn || busy) return;
    busy = true;
    try { await Link.load(); id ||= await Link.idFor(secret); key ||= await Link.keyFor(secret); } catch { busy = false; return; }
    if (peer && !peer.destroyed && !peer.disconnected) return dial();
    if (peer) peer.destroy();
    peer = new Peer();
    peer.on('open', dial); peer.on('error', drop); peer.on('disconnected', () => { if (!ready()) drop(); });
    peer.on('call', c => {
      if (c.peer!==id || !conn) return c.close();
      if (call) call.close(); call = c; waiting = null;
      c.on('stream', s => { if (c===call) { waiting = s; accept(); } }); c.on('close', () => { if (c===call) { call = null; track = null; proof = ''; api.onchange(); } });
      c.answer(undefined, { sdpTransform:hifi });
    });
    timer = setTimeout(drop, 12000);
  }
  function dial(){
    clearTimeout(timer); timer = setTimeout(() => { if (!conn || !conn.open) drop(); }, 9000);
    const c = conn = peer.connect(id, { label:'mic', reliable:true, serialization:'raw' });
    c.on('open', async () => { clearTimeout(timer); busy = false; try { c.dataChannel.send(await Link.seal(key, 0, { mic:'hello' })); } catch {} });
    c.on('data', async d => { try { const { msg } = await Link.unseal(key, d); if (c!==conn || !msg) return; if (msg.mic==='on') { proof = msg.print; accept(); } if (msg.mic==='off') { track = null; proof = ''; api.onchange(); } } catch {} });
    c.on('close', () => { if (c===conn) drop(); }); c.on('error', () => { if (c===conn) drop(); });
  }
  const api = { look, hifi, print, onchange(){}, get ready(){ return ready(); }, get track(){ return ready() ? track : null; } };
  return api;
})();
