'use strict';
// A live link from another of your devices to the glasses. Two are used:
//   Mic: the save page on a phone or computer. Sends its microphone, and is told about new clips.
//   Mac: the YouTube tab on your Mac. Sends its picture and sound (see mac-player.js).
// Both ends prove they hold the private key before anything is sent or used.
const Live = (label, prefix = '') => {
  let peer, conn, call, id, key, el, stream = null, waiting = null, proof = '', busy = false, timer;
  const track = () => stream && stream.getAudioTracks()[0];
  const ready = () => { const t = track(); return !!(t && t.readyState==='live' && (label==='mac' || !t.muted)); };
  function quiet(){ const was = ready(); stream = waiting = null; proof = ''; if (was) api.onchange(); }
  function drop(){
    clearTimeout(timer); busy = false;
    const a = call, c = conn; call = conn = null; if (a) a.close(); if (c) c.close();
    if (el) el.srcObject = null; quiet();
  }
  function accept(){                                   // use the stream only if it comes from the page that holds the key
    if (!waiting || !proof || !call) return;
    if (Live.print(call.peerConnection.remoteDescription.sdp)!==proof) return drop();
    if (label==='mic') { el ||= new Audio(); el.muted = true; el.srcObject = waiting; el.play().catch(() => {}); }   // browsers only decode it if something plays it
    stream = waiting; waiting = null; clearTimeout(timer);
    for (const e of ['mute','unmute','ended']) track().addEventListener(e, () => api.onchange());
    api.onchange();
  }
  async function look(secret){                         // cheap to call often: does nothing if already connected
    if (!secret || !window.RTCPeerConnection || conn || busy) return;
    busy = true;
    try { await Link.load(); id ||= await Link.idFor(prefix+secret); key ||= await Link.keyFor(secret); } catch { busy = false; return; }
    if (peer && !peer.destroyed && !peer.disconnected) return dial();
    if (peer) peer.destroy();
    peer = new Peer();
    peer.on('open', dial); peer.on('error', drop); peer.on('disconnected', () => { if (!conn || !conn.open) drop(); });
    peer.on('call', c => {
      if (c.peer!==id || !conn) return c.close();
      if (call) call.close(); call = c; waiting = null;
      c.on('stream', s => { if (c===call && s!==stream) { waiting = s; accept(); } }); c.on('close', () => { if (c===call) { call = null; quiet(); } });
      c.answer(undefined, { sdpTransform:Live.hifi });
    });
    timer = setTimeout(drop, 12000);
  }
  function dial(){
    clearTimeout(timer); timer = setTimeout(() => { if (!conn || !conn.open) drop(); }, 9000);
    const c = conn = peer.connect(id, { label, reliable:true, serialization:'raw' });
    c.on('open', () => { clearTimeout(timer); busy = false; tell({ [label]:'hello' }); api.onlink(); });
    c.on('data', async d => { try {
      const { msg } = await Link.unseal(key, d); if (c!==conn || !msg) return;
      if (msg[label]==='on') { proof = msg.print; accept(); } else if (msg[label]==='off') quiet(); else api.onmsg(msg);
    } catch {} });
    c.on('close', () => { if (c===conn) drop(); }); c.on('error', () => { if (c===conn) drop(); });
  }
  let line = Promise.resolve();                        // messages arrive in the order they were sent
  const tell = m => line = line.then(async () => { const c = conn; if (!c || !c.open) return; c.dataChannel.send(await Link.seal(key, 0, m)); }).catch(() => {});
  const api = { look, drop, tell, onchange(){}, onmsg(){}, onlink(){}, get linked(){ return !!(conn && conn.open); }, get ready(){ return ready(); }, get stream(){ return ready() ? stream : null; }, get track(){ return ready() ? track() : null; } };
  return api;
};
Live.print = sdp => (/a=fingerprint:\S+ (\S+)/.exec(sdp || '') || [])[1] || '';
// Ask for music-quality sound (stereo, high bitrate, no cutting out in quiet moments) and a picture that starts sharp
Live.hifi = sdp => {
  const add = (pt, more) => { const line = new RegExp('(a=fmtp:' + pt + ' [^\\r\\n]*)'); sdp = line.test(sdp) ? sdp.replace(line, '$1;' + more) : sdp.replace(new RegExp('(a=rtpmap:' + pt + ' [^\\r\\n]*)'), '$1\r\na=fmtp:' + pt + ' ' + more); };
  const opus = (/a=rtpmap:(\d+) opus/i.exec(sdp) || [])[1];
  if (opus) add(opus, 'stereo=1;sprop-stereo=1;maxaveragebitrate=256000;usedtx=0');
  for (const m of [...sdp.matchAll(/a=rtpmap:(\d+) (?:H264|VP8|VP9)\/90000/gi)]) add(m[1], 'x-google-start-bitrate=4000;x-google-max-bitrate=8000');
  const h264 = [...sdp.matchAll(/a=rtpmap:(\d+) H264\/90000/gi)].map(m => m[1]);        // the glasses' chip decodes H.264 by itself
  return sdp.replace(/(m=video \S+ \S+ )([\d ]+)/, (_, a, b) => { const all = b.trim().split(' '); return a + [...all.filter(p => h264.includes(p)), ...all.filter(p => !h264.includes(p))].join(' '); });
};
const Mic = Live('mic'), Mac = Live('mac', 'mac:');
