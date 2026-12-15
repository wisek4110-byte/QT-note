/* 설정 전 미리보기용 예시 데이터 (실제 노트는 들어 있지 않아요) */
window.QT_DEMO = (function () {
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function day(offset) { var d = new Date(); d.setDate(d.getDate() + offset); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  var refs = ['시 23:1-6', '시 27:1-14', '요 15:1-11', '롬 8:28-39', '빌 4:4-13', '사 40:27-31', '마 6:25-34', '시 46:1-11', '요 14:1-14', '고후 4:7-18', '시 121:1-8', '히 12:1-13', '약 1:2-8', '벧전 5:6-11', '살전 5:16-24'];
  var passages = [], notes = [], bodies = {}, seq = 0, library = [], placed = [], hidden = [], prefs = {}, bgs = [];
  for (var i = -10; i <= 14; i++) passages.push({ id: 'p' + i, title: refs[(i + 30) % refs.length], date: day(i) });
  // 노트 본문 = 'QT 노트' 템플릿 칸 (Today's Word / Meditation / Apply / Prayer)
  function add(offset, verse, sec) {
    var id = 'demo' + (++seq), p = passages.filter(function (x) { return x.date === day(offset); })[0];
    notes.push({ id: id, url: '#', title: sec.title || (p ? p.title : '묵상'), date: day(offset), verse: verse, verse2: sec.verse2 || '' });
    bodies[id] = { verse: verse, verse2: sec.verse2 || '', meditation: sec.meditation || [], apply: sec.apply || [], prayer: sec.prayer || '' };
  }
  function blocksOf(b) {
    if (!b) return [];
    return [{ type: 'section', name: 'today' }, { type: 'quote', text: b.verse || '' },
      { type: 'section', name: 'meditation' }].concat(b.meditation.map(function (t) { return { type: 'paragraph', text: t, e: 1 }; }),
      [{ type: 'section', name: 'apply' }], b.apply.map(function (t) { return { type: 'to_do', text: t, checked: false, e: 1 }; }),
      [{ type: 'section', name: 'prayer' }, { type: 'callout', text: b.prayer || '주님,', e: 1 }]);
  }
  add(-3, '주의 말씀은 내 발에 등이요 내 길에 빛이니이다', { verse2: '주의 말씀을 지켜 자기의 행실을 깨끗하게 할 것이니이다', meditation: ['예시 노트예요. 설정을 마치면 노션 묵상노트의 내용이 여기에 보여요.'], apply: ['하루 한 구절 소리 내어 읽기'], prayer: '주님, 오늘 걸음을 비춰 주세요.' });
  add(-1, '오늘 마음에 남은 한 구절을 이 메모에 적어요', { meditation: ['메모를 누르면 이렇게 펼친 노트로 볼 수 있어요.', '‘이어 쓰기’로 칸마다 덧붙일 수 있어요.'], apply: [], prayer: '' });
  add(-1, '여호와는 나의 목자시니 내게 부족함이 없으리로다', { title: '시 23편', meditation: ['같은 날 따로 묵상한 노트예요. 달력 아래 ‹ › 로 넘겨 봐요.'], apply: [], prayer: '' });
  placed.push({ id: 's1', date: day(-3), src: 'builtin:daisy', x: 82, y: 78, r: -12, s: 1 }, { id: 's2', date: day(-1), src: 'builtin:sparkle', x: 18, y: 30, r: 8, s: 0.8 });
  function wait(v, ms) { return new Promise(function (r) { setTimeout(function () { r(JSON.parse(JSON.stringify(v))); }, ms || 300); }); }
  function inRange(d, s, e) { return d >= s && d <= e; }
  function lines(t) { return String(t || '').split('\n').filter(function (x) { return x.trim(); }); }
  return {
    apiRange: function (s, e) { return wait({ notes: notes.filter(function (n) { return inRange(n.date, s, e); }), passages: passages.filter(function (p) { return inRange(p.date, s, e); }), stickers: placed.filter(function (x) { return inRange(x.date, s, e); }), bgs: bgs.filter(function (x) { return inRange(x.date, s, e); }), library: library, hidden: hidden, prefs: prefs, sections: ['meditation', 'apply', 'prayer'] }); },
    apiSetCellBg: function (b) {
      if (b.id && !b.date) { var g = bgs.filter(function (x) { return x.id === b.id; })[0]; if (g) { g.o = b.o; g.y = b.y == null ? 50 : b.y; } return wait(Object.assign({}, g), 200); }
      bgs = bgs.filter(function (x) { return x.date !== b.date; });
      var item = { id: 'bg' + (++seq), date: b.date, src: b.data ? 'photo' : b.src, url: b.data ? 'data:' + b.type + ';base64,' + b.data : '', o: b.o || 0.6, y: 50 };
      bgs.push(item); return wait(Object.assign({}, item), 400);
    },
    apiSetPrefs: function (p) { prefs = Object.assign({}, prefs, p); return wait(prefs, 200); },
    apiPurgeSticker: function (src) {
      var n = placed.filter(function (x) { return x.src === src; }).length + bgs.filter(function (x) { return x.src === src; }).length;
      placed = placed.filter(function (x) { return x.src !== src; }); bgs = bgs.filter(function (x) { return x.src !== src; });
      library = library.filter(function (l) { return l.id !== src; }); hidden = hidden.filter(function (h) { return h !== src; });
      return wait({ id: src, removed: n });
    },
    apiSetHidden: function (src, hide) { hidden = hidden.filter(function (h) { return h !== src; }); if (hide) hidden.push(src); return wait(hidden.slice(), 200); },
    apiUploadSticker: function (f) { var item = { id: 'lib' + (++seq), name: f.name, url: 'data:' + f.type + ';base64,' + f.data }; library.push(item); return wait(item, 500); },
    apiPlaceSticker: function (x) { var it = Object.assign({ id: 'st' + (++seq) }, x); placed.push(it); return wait(it); },
    apiUpdateSticker: function (x) { placed.forEach(function (p) { if (p.id === x.id) Object.assign(p, x); }); return wait({ id: x.id }); },
    apiRemoveSticker: function (id) { bgs = bgs.filter(function (x) { return x.id !== id; }); placed = placed.filter(function (p) { return p.id !== id; }); library = library.filter(function (l) { return l.id !== id; }); return wait({ id: id }); },
    apiEditNote: function (p) {
      var n = notes.filter(function (x) { return x.id === p.id; })[0], b = bodies[p.id] = bodies[p.id] || { verse: '', meditation: [], apply: [], prayer: '' };
      if (typeof p.verse === 'string') { n.verse = p.verse; b.verse = p.verse; }
      if (typeof p.verse2 === 'string') { b.verse2 = p.verse2; n.verse2 = p.verse2; }
      if (typeof p.meditation === 'string') b.meditation = lines(p.meditation);
      if (typeof p.apply === 'string') b.apply = lines(p.apply);
      if (typeof p.prayer === 'string') b.prayer = p.prayer.trim();
      return wait(n);
    },
    apiNote: function (id) { var n = notes.filter(function (x) { return x.id === id; })[0]; return wait(Object.assign({}, n, { verse2: (bodies[id] && bodies[id].verse2) || '', blocks: blocksOf(bodies[id]) })); },
    apiSave: function (p) {
      if (p.id) {
        var n = notes.filter(function (x) { return x.id === p.id; })[0], b = bodies[p.id] = bodies[p.id] || { verse: '', meditation: [], apply: [], prayer: '' };
        if (typeof p.verse === 'string') { n.verse = p.verse; b.verse = p.verse; }
        b.meditation = b.meditation.concat(lines(p.meditation != null ? p.meditation : p.text));
        b.apply = b.apply.concat(lines(p.apply));
        if ((p.prayer || '').trim()) b.prayer = b.prayer && !/^주님,?$/.test(b.prayer) ? b.prayer + '\n' + p.prayer.trim() : p.prayer.trim();
        return wait(n);
      }
      var note = { id: 'demo' + (++seq), url: '#', title: p.title, date: p.date, verse: p.verse, verse2: p.verse2 || '' };
      notes.push(note); bodies[note.id] = { verse: p.verse || '', verse2: p.verse2 || '', meditation: lines(p.meditation), apply: lines(p.apply), prayer: (p.prayer || '').trim() };
      return wait(note);
    },
    apiCreateInNotion: function (p) { var note = { id: 'demo' + (++seq), url: '#', title: p.title, date: p.date, verse: p.verse }; notes.push(note); bodies[note.id] = { verse: p.verse || '', verse2: p.verse2 || '', meditation: lines(p.meditation), apply: lines(p.apply), prayer: (p.prayer || '').trim() }; return wait({ url: '#', note: note }); }
  };
})();
