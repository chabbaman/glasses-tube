'use strict';
// A private link between the glasses and the save page. Both hold the same secret key (from the address, #k=...).
// Clips are encrypted with it before they leave, so the service that introduces the two pages can't read them.
const Link = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder(), PIECE = 60000;
  const sha = async t => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(t)));
  const idFor = async k => 'gt-' + [...(await sha('id:'+k)).slice(0,16)].map(b => b.toString(16).padStart(2,'0')).join('');
  const keyFor = async k => crypto.subtle.importKey('raw', await sha('key:'+k), 'AES-GCM', false, ['encrypt','decrypt']);
  let lib;
  const load = () => lib ||= new Promise((ok, no) => {
    if (window.Peer) return ok();
    const s = document.createElement('script'); s.src = 'peerjs.min.js'; s.onload = ok;
    s.onerror = () => { lib = null; no(new Error('Couldn’t load the sender. Check the connection.')); };
    document.head.append(s);
  });
  async function seal(key, kind, body){          // kind 0 = message, 1 = video data
    const b = kind ? new Uint8Array(body) : enc.encode(JSON.stringify(body)), plain = new Uint8Array(b.length+1);
    plain[0] = kind; plain.set(b,1);
    const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, plain));
    const out = new Uint8Array(12+c.length); out.set(iv); out.set(c,12); return out.buffer;
  }
  async function unseal(key, data){
    const d = data instanceof ArrayBuffer ? data : await new Blob([data]).arrayBuffer();
    const p = new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:d.slice(0,12)}, key, d.slice(12)));
    return p[0] ? { data: p.slice(1).buffer } : { msg: JSON.parse(dec.decode(p.slice(1))) };
  }
  return { idFor, keyFor, load, seal, unseal, PIECE };
})();
