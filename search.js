'use strict';
// Song search. The list of songs is stored encrypted (search.bin) and only opens with the private key in the address.
// Speaking or typing is handled by the glasses' own text entry, because this is an ordinary text box.
const Search = (() => {
  let songs = null, busy = null;
  const plain = t => t.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const SKIP = new Set('the a an by of to and play song video tab tabs guitar fingerstyle cover please search find for'.split(' '));
  const label = t => t.split(/\s*[|｜]\s*/)[0].replace(/\s*[-–(]?\s*fingerstyle guitar.*$/i,'').trim() || t;
  const load = secret => songs ? Promise.resolve(songs) : busy ||= (async () => {
    if (!secret) throw new Error('This app address has no key, so search is off.');
    const r = await fetch('search.bin'); if (!r.ok) throw new Error('Couldn’t load the song list.');
    const { msg } = await Link.unseal(await Link.keyFor(secret), await r.arrayBuffer());
    api.home = msg.home;                              // the channel these songs come from, so its newest videos can be added
    return songs = msg.songs.map(([id,title]) => make(id,title));
  })().finally(() => { busy = null; });
  const make = (id, title) => ({ id, title, label:label(title), words:plain(label(title)).split(' ') });
  const pairs = w => { const s = new Set(); for (let i=0;i<w.length-1;i++) s.add(w.slice(i,i+2)); return s; };
  function close(a, b){                                // how alike two words sound on paper, for misheard dictation
    if (a.length<4 || b.length<4) return 0;
    const x = pairs(a), y = pairs(b); let n = 0; for (const p of x) if (y.has(p)) n++;
    return 2*n/(x.size+y.size);
  }
  function find(q, extra = [], most = 30){
    const known = new Set(songs.map(s => s.id)), all = [...extra.filter(v => !known.has(v.id)).map(v => make(v.id,v.title)), ...songs];
    let want = plain(q).split(' ').filter(Boolean); const core = want.filter(w => !SKIP.has(w)); if (core.length) want = core;
    if (!want.length) return all.slice(0,most);
    const got = [];
    for (const s of all) {
      let sum = 0, hit = 0; const joined = s.words.join(''), text = s.words.join(' ');
      for (const w of want) {
        let best = 0;
        for (const x of s.words) best = Math.max(best, x===w ? 3 : x.startsWith(w) ? 2.2 : (w.length>3 && w.startsWith(x) && x.length>3) ? 1.6 : close(w,x)>=.6 ? 1.3*close(w,x) : 0);
        if (!best && w.length>2 && joined.includes(w)) best = 1.2;
        if (best) hit++; sum += best;
      }
      if (hit/want.length < .5) continue;
      if (text.includes(want.join(' '))) sum += 3;
      got.push([sum*hit/want.length - s.words.length*.02, s]);
    }
    return got.sort((a,b) => b[0]-a[0]).slice(0,most).map(g => g[1]);
  }
  const api = { load, find, home:'' };
  return api;
})();
