/* 설정 전 미리보기용 예시 데이터 (실제 노트는 들어 있지 않아요) */
window.QT_DEMO = (function () {
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function day(offset) { var d = new Date(); d.setDate(d.getDate() + offset); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  var refs = ['시 23:1-6', '시 27:1-14', '요 15:1-11', '롬 8:28-39', '빌 4:4-13', '사 40:27-31', '마 6:25-34', '시 46:1-11', '요 14:1-14', '고후 4:7-18', '시 121:1-8', '히 12:1-13', '약 1:2-8', '벧전 5:6-11', '살전 5:16-24'];
  var passages = [], notes = [], bodies = {}, seq = 0;
  for (var i = -10; i <= 14; i++) passages.push({ id: 'p' + i, title: refs[(i + 30) % refs.length], date: day(i) });
  function add(offset, verse, lines) {
    var id = 'demo' + (++seq), p = passages.filter(function (x) { return x.date === day(offset); })[0];
    notes.push({ id: id, url: '#', title: p ? p.title : '묵상', date: day(offset), verse: verse });
    bodies[id] = lines.map(function (t) { return { type: 'paragraph', text: t }; });
  }
  add(-3, '주의 말씀은 내 발에 등이요 내 길에 빛이니이다', ['예시 노트예요. 설정을 마치면 노션 묵상노트의 내용이 여기에 보여요.']);
  add(-1, '오늘 마음에 남은 한 구절을 이 메모에 적어요', ['메모를 누르면 이렇게 펼친 노트로 볼 수 있어요.', '‘이어 쓰기’로 묵상을 덧붙일 수 있어요.']);
  function wait(v, ms) { return new Promise(function (r) { setTimeout(function () { r(JSON.parse(JSON.stringify(v))); }, ms || 300); }); }
  function inRange(d, s, e) { return d >= s && d <= e; }
  function lines(t) { return String(t || '').split('\n').filter(function (x) { return x.trim(); }).map(function (x) { return { type: 'paragraph', text: x }; }); }
  return {
    apiRange: function (s, e) { return wait({ notes: notes.filter(function (n) { return inRange(n.date, s, e); }), passages: passages.filter(function (p) { return inRange(p.date, s, e); }) }); },
    apiNote: function (id) { var n = notes.filter(function (x) { return x.id === id; })[0]; return wait(Object.assign({}, n, { blocks: bodies[id] || [] })); },
    apiSave: function (p) {
      if (p.id) {
        var n = notes.filter(function (x) { return x.id === p.id; })[0];
        if (typeof p.verse === 'string') n.verse = p.verse;
        bodies[p.id] = (bodies[p.id] || []).concat(lines(p.text));
        return wait(n);
      }
      var note = { id: 'demo' + (++seq), url: '#', title: p.title, date: p.date, verse: p.verse };
      notes.push(note); bodies[note.id] = (p.verse ? [{ type: 'quote', text: p.verse }] : []).concat(lines(p.text));
      return wait(note);
    },
    apiCreateInNotion: function (p) { var note = { id: 'demo' + (++seq), url: '#', title: p.title, date: p.date, verse: p.verse }; notes.push(note); return wait({ url: '#', note: note }); }
  };
})();
