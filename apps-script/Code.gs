/**
 * QT 달력 위젯 — API (Google Apps Script 웹 앱)
 * 화면은 GitHub Pages(index.html)에 있고, 이 스크립트가 노션 API를 대신 불러요.
 * 노션 토큰은 여기(구글 쪽)에만 두고 깃허브에는 올리지 않아요.
 *
 * 스크립트 속성(프로젝트 설정 ⚙ → 스크립트 속성)에 넣는 값
 *   NOTION_TOKEN  (필수)  노션 통합의 시크릿 (ntn_…)
 *   ACCESS_KEY    (필수)  아무 단어. 노션에 붙이는 위젯 주소 끝에 ?k=그단어 로 들어가요.
 *   NOTE_DS / PASSAGE_DS / TEMPLATE_ID (선택) 아래 기본값을 바꿀 때만
 */

var NOTION_VERSION = '2025-09-03';
var DEFAULTS = {
  NOTE_DS: '6da5ed56-ad75-435b-a4b4-ab379648e5e4',     // 묵상노트 (데이터 소스)
  PASSAGE_DS: '4316860b-8b5e-81aa-a730-000bc705a877',  // QT 본문 (날짜별 페세지)
  TEMPLATE_ID: '4316860b-8b5e-819b-a207-f69efc3c4c15'  // 묵상노트의 'QT 노트' 템플릿
};
// 노션 속성 이름 (노션에서 이름을 바꾸면 여기도 같이 바꿔 주세요)
var NOTE = { title: '범위', date: '날짜', verse: '중심말씀', summary: 'summary', passage: 'QT 본문' };
var PASSAGE = { title: '본문', date: '날짜' };
var TZ = 'Asia/Seoul';

/* ------------------------------------------------------------------ web app (JSON API) */

function doGet() {
  return json_({ ok: true, data: 'QT 달력 API가 작동 중이에요.' });
}

/** 위젯이 보내는 요청: { fn, key, args } (Content-Type: text/plain) */
function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var fns = { apiRange: apiRange, apiNote: apiNote, apiSave: apiSave, apiCreateInNotion: apiCreateInNotion };
    if (!Object.prototype.hasOwnProperty.call(fns, req.fn)) throw new Error('unknown function');
    var data = fns[req.fn].apply(null, [String(req.key || '')].concat(req.args || []));
    return json_({ ok: true, data: data });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------------------------------------- functions the widget calls */

/** 달력 칸 범위(start~end)의 노트와 본문 */
function apiRange(key, start, end) {
  checkKey_(key);
  if (!isYmd_(start) || !isYmd_(end)) throw new Error('날짜 형식이 올바르지 않아요.');
  return loadRange_(start, end);
}

/** 노트 한 개: 속성 + 본문 글 */
function apiNote(key, id) {
  checkKey_(key);
  var page = notion_('get', '/pages/' + cleanId_(id));
  var note = noteSummary_(page);
  note.summary = plain_(page.properties[NOTE.summary]);
  note.blocks = readBlocks_(page.id, 0);
  return note;
}

/**
 * 저장. p.id 가 있으면 기존 노트 수정(중심말씀 변경, 묵상 이어 쓰기),
 * 없으면 새 노트 만들기: 제목 = 본문(예: 신 13:1-18), 날짜, 중심말씀, QT 본문 연결, 묵상 글
 */
function apiSave(key, p) {
  checkKey_(key);
  p = p || {};
  if (p.id) {
    var id = cleanId_(p.id);
    if (typeof p.verse === 'string') {
      var props = {};
      props[NOTE.verse] = { rich_text: rt_(p.verse) };
      notion_('patch', '/pages/' + id, { properties: props });
    }
    if (p.text && String(p.text).trim()) appendBlocks_(id, textBlocks_(p.text));
    return noteSummary_(notion_('get', '/pages/' + id));
  }
  if (!isYmd_(p.date)) throw new Error('날짜가 없어요.');
  var c = conf_();
  var children = [];
  if (p.verse) children.push({ type: 'quote', quote: { rich_text: rt_(p.verse), color: 'green_background' } });
  children = children.concat(textBlocks_(p.text || ''));
  var body = {
    parent: { type: 'data_source_id', data_source_id: c.noteDs },
    icon: { type: 'emoji', emoji: '🗒️' },
    properties: newProps_(p),
    children: children.slice(0, 100)
  };
  var page = notion_('post', '/pages', body);
  if (children.length > 100) appendBlocks_(page.id, children.slice(100));
  return noteSummary_(page);
}

/** '노션에서 쓰기': 'QT 노트' 템플릿으로 노트를 만들고 주소를 돌려줌 */
function apiCreateInNotion(key, p) {
  checkKey_(key);
  p = p || {};
  if (!isYmd_(p.date)) throw new Error('날짜가 없어요.');
  var c = conf_();
  var body = { parent: { type: 'data_source_id', data_source_id: c.noteDs }, properties: newProps_(p) };
  var page;
  if (c.templateId) {
    try {
      page = notion_('post', '/pages', Object.assign({}, body, { template: { type: 'template_id', template_id: c.templateId } }));
    } catch (err) {
      if (!/400|validation/i.test(String(err.message))) throw err;
      page = null; // 템플릿을 못 쓰면 아래에서 빈 노트로 만듦
    }
  }
  if (!page) page = notion_('post', '/pages', Object.assign({}, body, { icon: { type: 'emoji', emoji: '🗒️' } }));
  return { url: page.url, note: noteSummary_(page) };
}

/* ------------------------------------------------------- 설치 점검 (편집기에서 실행) */

/** 편집기 위쪽에서 checkSetup 을 고르고 ▶실행 → 아래 '실행 로그'에 결과가 나와요 */
function checkSetup() {
  var c = conf_();
  Logger.log('토큰: ' + (c.token ? '있음 (' + c.token.slice(0, 7) + '…)' : '없음 ← 스크립트 속성 NOTION_TOKEN 을 넣어 주세요'));
  Logger.log('접근 키: ' + (c.key ? '있음 → 노션 위젯 주소 끝에 ?k=' + c.key : '없음 ← 스크립트 속성 ACCESS_KEY 를 넣어 주세요'));
  [['묵상노트', c.noteDs], ['QT 본문', c.passageDs]].forEach(function (x) {
    try {
      var res = notion_('post', '/data_sources/' + x[1] + '/query', { page_size: 1 });
      Logger.log(x[0] + ': 연결됨 (' + res.results.length + '개 읽음)');
    } catch (err) {
      Logger.log(x[0] + ': 실패 — ' + err.message + '\n  → 노션에서 이 DB가 있는 페이지의 ··· → 연결 → 통합을 추가해 주세요.');
    }
  });
  try {
    var r = gridRange_(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'));
    var d = loadRange_(r.start, r.end);
    Logger.log('이번 달 화면: 노트 ' + d.notes.length + '개, 본문 ' + d.passages.length + '개' + (d.warn ? ' (' + d.warn + ')' : ''));
  } catch (err) {
    Logger.log('이번 달 불러오기 실패 — ' + err.message);
  }
}

/* ------------------------------------------------------------------ data */

function loadRange_(start, end) {
  var c = conf_();
  var notes = queryAll_(c.noteDs, dateFilter_(NOTE.date, start, end), NOTE.date).map(noteSummary_)
    .filter(function (n) { return n.date; });
  var passages = [], warn = '';
  try {
    passages = queryAll_(c.passageDs, dateFilter_(PASSAGE.date, start, end), PASSAGE.date).map(function (p) {
      return { id: p.id, title: plain_(p.properties[PASSAGE.title]), date: dateOf_(p.properties[PASSAGE.date]) };
    }).filter(function (p) { return p.date; });
  } catch (err) {
    warn = 'QT 본문(날짜별 페세지)을 읽지 못했어요. 노트는 그대로 보여요. — ' + err.message;
  }
  return { notes: notes, passages: passages, warn: warn };
}

function noteSummary_(page) {
  var pr = page.properties || {};
  var rel = pr[NOTE.passage] && pr[NOTE.passage].relation || [];
  return {
    id: page.id,
    url: page.url,
    title: plain_(pr[NOTE.title]),
    date: dateOf_(pr[NOTE.date]),
    verse: plain_(pr[NOTE.verse]) || plain_(pr[NOTE.summary]),
    passageIds: rel.map(function (r) { return r.id; })
  };
}

function newProps_(p) {
  var props = {};
  props[NOTE.title] = { title: rt_(String(p.title || '').trim() || '묵상') };
  props[NOTE.date] = { date: { start: p.date } };
  if (p.verse) props[NOTE.verse] = { rich_text: rt_(p.verse) };
  if (p.passageId) props[NOTE.passage] = { relation: [{ id: cleanId_(p.passageId) }] };
  return props;
}

function dateFilter_(prop, start, end) {
  return { and: [{ property: prop, date: { on_or_after: start } }, { property: prop, date: { on_or_before: end } }] };
}

function queryAll_(ds, filter, sortProp) {
  var out = [], cursor = null;
  for (var i = 0; i < 10; i++) {
    var body = { filter: filter, sorts: [{ property: sortProp, direction: 'ascending' }], page_size: 100 };
    if (cursor) body.start_cursor = cursor;
    var res = notion_('post', '/data_sources/' + ds + '/query', body);
    out = out.concat(res.results || []);
    if (!res.has_more) break;
    cursor = res.next_cursor;
  }
  return out.filter(function (p) { return p.object === 'page' && !p.in_trash && !p.archived; });
}

/** 본문 블록을 글자로 (열/토글/콜아웃 안쪽까지 3단계) */
function readBlocks_(id, depth) {
  var out = [], cursor = null;
  for (var i = 0; i < 10; i++) {
    var res = notion_('get', '/blocks/' + id + '/children?page_size=100' + (cursor ? '&start_cursor=' + encodeURIComponent(cursor) : ''));
    (res.results || []).forEach(function (b) {
      var t = b.type, v = b[t] || {};
      if (t === 'divider') { out.push({ type: 'divider' }); return; }
      if (v.rich_text) {
        var text = v.rich_text.map(function (x) { return x.plain_text; }).join('');
        if (text) out.push({ type: t, text: text, checked: !!v.checked });
      }
      var into = ['column_list', 'column', 'toggle', 'callout', 'quote', 'synced_block', 'bulleted_list_item', 'numbered_list_item'];
      if (b.has_children && depth < 3 && into.indexOf(t) >= 0) out = out.concat(readBlocks_(b.id, depth + 1));
    });
    if (!res.has_more) break;
    cursor = res.next_cursor;
  }
  return out;
}

function textBlocks_(text) {
  return String(text || '').split(/\r?\n/).map(function (s) { return s.replace(/\s+$/, ''); })
    .filter(function (s) { return s.trim(); })
    .map(function (s) { return { type: 'paragraph', paragraph: { rich_text: rt_(s) } }; });
}

function appendBlocks_(id, blocks) {
  for (var i = 0; i < blocks.length; i += 100) {
    notion_('patch', '/blocks/' + id + '/children', { children: blocks.slice(i, i + 100) });
  }
}

/* ------------------------------------------------------------------ helpers */

var CONF_ = null;
function conf_() {
  if (CONF_) return CONF_;
  var p = PropertiesService.getScriptProperties();
  return CONF_ = {
    token: (p.getProperty('NOTION_TOKEN') || '').trim(),
    key: (p.getProperty('ACCESS_KEY') || '').trim(),
    noteDs: cleanId_(p.getProperty('NOTE_DS') || DEFAULTS.NOTE_DS),
    passageDs: cleanId_(p.getProperty('PASSAGE_DS') || DEFAULTS.PASSAGE_DS),
    templateId: cleanId_(p.getProperty('TEMPLATE_ID') === null ? DEFAULTS.TEMPLATE_ID : p.getProperty('TEMPLATE_ID'))
  };
}

function checkKey_(key) {
  var c = conf_();
  if (!c.key) throw new Error('ACCESS_KEY 가 설정되지 않았어요.');
  if (key !== c.key) throw new Error('access key mismatch');
}

function notion_(method, path, body) {
  var c = conf_();
  if (!c.token) throw new Error('NOTION_TOKEN 이 없어요 (401). 스크립트 속성에 넣어 주세요.');
  var opt = {
    method: method,
    contentType: 'application/json',
    headers: { 'Authorization': 'Bearer ' + c.token, 'Notion-Version': NOTION_VERSION },
    muteHttpExceptions: true
  };
  if (body) opt.payload = JSON.stringify(body);
  for (var attempt = 1; attempt <= 4; attempt++) {
    var res = UrlFetchApp.fetch('https://api.notion.com/v1' + path, opt);
    var code = res.getResponseCode();
    var txt = res.getContentText();
    if (code >= 200 && code < 300) return txt ? JSON.parse(txt) : {};
    if ((code === 429 || code >= 500) && attempt < 4) { Utilities.sleep(800 * attempt); continue; }
    var msg = txt;
    try { var j = JSON.parse(txt); msg = j.code + ': ' + j.message; } catch (e) {}
    throw new Error('Notion ' + code + ' ' + msg);
  }
}

function rt_(s) {
  s = String(s || '');
  var out = [];
  for (var i = 0; i < s.length; i += 1900) out.push({ type: 'text', text: { content: s.slice(i, i + 1900) } });
  return out.length ? out : [];
}

function plain_(prop) {
  if (!prop) return '';
  var arr = prop.title || prop.rich_text || [];
  return arr.map(function (t) { return t.plain_text || (t.text && t.text.content) || ''; }).join('');
}

function dateOf_(prop) {
  return prop && prop.date && prop.date.start ? String(prop.date.start).slice(0, 10) : '';
}

function gridRange_(ymd) {
  // 2주 보기: 오늘이 있는 주의 일요일부터 14일
  var d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)));
  var start = new Date(d.getTime() - d.getUTCDay() * 86400000);
  var end = new Date(start.getTime() + 13 * 86400000);
  return { start: isoUTC_(start), end: isoUTC_(end) };
}

function isoUTC_(d) { return d.toISOString().slice(0, 10); }
function isYmd_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
function cleanId_(s) {
  s = String(s || '').trim().replace(/^collection:\/\//, '');
  var m = s.replace(/-/g, '').match(/[0-9a-f]{32}/i);
  if (!m) return s;
  var h = m[0].toLowerCase();
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
}
