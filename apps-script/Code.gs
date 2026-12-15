/**
 * QT 달력 위젯 — API (Google Apps Script 웹 앱)
 * 화면은 GitHub Pages(index.html)에 있고, 이 스크립트가 노션 API를 대신 불러요.
 * 노션 토큰은 여기(구글 쪽)에만 두고 깃허브에는 올리지 않아요.
 *
 * 스크립트 속성(프로젝트 설정 ⚙ → 스크립트 속성)에 넣는 값
 *   NOTION_TOKEN  (필수)  노션 통합의 시크릿 (ntn_…)
 *   ACCESS_KEY    (필수)  아무 단어. 노션에 붙이는 위젯 주소 끝에 ?k=그단어 로 들어가요.
 *   NOTE_DS / PASSAGE_DS / STICKER_DS / TEMPLATE_ID / ASSET_BASE (선택) 아래 기본값을 바꿀 때만
 *
 * 코드를 고친 뒤에는: 배포 → 배포 관리 → ✏️ → 버전: 새 버전 → 배포 (주소는 그대로)
 */

var NOTION_VERSION = '2025-09-03';
var DEFAULTS = {
  NOTE_DS: '6da5ed56-ad75-435b-a4b4-ab379648e5e4',     // 묵상노트 (데이터 소스)
  PASSAGE_DS: '4316860b-8b5e-81aa-a730-000bc705a877',  // QT 본문 (날짜별 페세지)
  STICKER_DS: '4316860b-8b5e-81fb-821b-000b53633248',  // QT 스티커
  TEMPLATE_ID: '4316860b-8b5e-819b-a207-f69efc3c4c15', // 묵상노트의 'QT 노트' 템플릿
  ASSET_BASE: 'https://wisek4110-byte.github.io/QT-note/assets/'
};
// 노션 속성 이름 (노션에서 이름을 바꾸면 여기도 같이 바꿔 주세요)
var NOTE = { title: '범위', date: '날짜', verse: '중심말씀', verse2: '중심말씀2', summary: 'summary', passage: 'QT 본문', paper: '메모지' };
var PASSAGE = { title: '본문', date: '날짜' };
var STICKER = { title: '이름', image: '이미지', kind: '종류', date: '날짜', place: '배치', src: '원본' };
// 위젯의 종이 순서와 같아야 해요 (index.html 의 VARIANTS)
var PAPERS = ['memo_sage.svg', 'memo_kraft.svg', 'memo_sagegrid.svg', 'memo_ivory.svg', 'memo_olive.svg', 'memo_ivorygrid.svg'];
var TZ = 'Asia/Seoul';

/* ------------------------------------------------------------------ web app (JSON API) */

function doGet() {
  return json_({ ok: true, data: 'QT 달력 API가 작동 중이에요.' });
}

/** 위젯이 보내는 요청: { fn, key, args } (Content-Type: text/plain) */
function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var fns = {
      apiRange: apiRange, apiNote: apiNote, apiSave: apiSave, apiCreateInNotion: apiCreateInNotion,
      apiUploadSticker: apiUploadSticker, apiPlaceSticker: apiPlaceSticker,
      apiUpdateSticker: apiUpdateSticker, apiRemoveSticker: apiRemoveSticker, apiSetHidden: apiSetHidden, apiSetPrefs: apiSetPrefs, apiSetCellBg: apiSetCellBg, apiPurgeSticker: apiPurgeSticker,
      apiEditNote: apiEditNote
    };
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

/** 달력 칸 범위(start~end)의 노트, 본문, 스티커 */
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
  var entries = walk_(page.id), memos = memoQuotes_(entries);
  note.verse2 = memoText_(memos[1]);
  syncVerse2_(page, note.verse2);
  note.blocks = entries.map(function (x) {
    if (x.section) return { type: 'section', name: x.section };
    if (x.divider) return { type: 'divider' };
    var o = { type: x.block.type, text: x.text, checked: !!(x.block[x.block.type] || {}).checked };
    if (x.editable) o.e = 1;
    if (memos.indexOf(x) >= 0) o.m = 1;      // 메모지로 보여 주는 인용 (오른쪽 쪽엔 안 보여요)
    return o;
  });
  return note;
}

/**
 * 노트 고치기: 메모(Today's Word)와 묵상·적용·기도·노트 칸의 글을 통째로 바꿔요.
 * p = { id, verse?, meditation?, apply?, prayer?, notes? } — 보낸 칸만 고쳐요.
 * 바뀐 줄만 고치고(체크 표시·서식은 그대로), 새 줄은 그 자리에 넣고, 지운 줄은 휴지통으로.
 */
function apiEditNote(key, p) {
  checkKey_(key);
  p = p || {};
  if (!p.id) throw new Error('고칠 노트가 없어요.');
  var id = cleanId_(p.id);
  var page = notion_('get', '/pages/' + id);
  var verse = typeof p.verse === 'string' ? p.verse.trim() : null;
  var oldVerse = plain_(page.properties[NOTE.verse]);
  if (verse !== null && verse !== oldVerse) {
    var props = {};
    props[NOTE.verse] = { rich_text: rt_(verse) };
    page = notion_('patch', '/pages/' + id, { properties: props });
  }
  if (typeof p.verse2 === 'string') { editMemo2_(id, p.verse2.trim()); page = syncVerse2_(page, p.verse2.trim()); }
  var names = ['meditation', 'apply', 'prayer', 'notes'].filter(function (n) { return typeof p[n] === 'string'; });
  if (verse !== null || names.length) {
    var top = listChildren_(id);
    var slots = slotsFrom_(id, top);
    if (verse !== null && slots.labels.today && slots.quote && blockText_(slots.quote) !== verse) patchText_(slots.quote, verse || '본문을 읽고 마음에 닿은 구절을 옮겨 적어요');
    if (names.length) {
      var groups = groupUnits_(walk_(id, top), verse !== null ? verse : oldVerse);
      names.forEach(function (n) { editSection_(id, slots, n, groups[n] || [], p[n]); });
    }
  }
  return noteSummary_(notion_('get', '/pages/' + id));
}

/**
 * 저장. 템플릿 칸 그대로:
 *   verse = Today's Word (메모지·중심말씀), meditation = Meditation, apply = Apply (줄마다 체크박스), prayer = Prayer
 * p.id 가 있으면 기존 노트에 이어 쓰기(각 칸 끝에 덧붙임)·메모 고치기,
 * 없으면 'QT 노트' 템플릿으로 새 노트 (제목 = 본문, 날짜, 중심말씀, QT 본문 연결, 메모지).
 */
function apiSave(key, p) {
  checkKey_(key);
  p = p || {};
  var sec = sections_(p);
  if (p.id) {
    var id = cleanId_(p.id);
    if (typeof p.verse === 'string') {
      var props = {};
      props[NOTE.verse] = { rich_text: rt_(p.verse) };
      notion_('patch', '/pages/' + id, { properties: props });
    }
    if (typeof p.verse === 'string' || hasContent_(sec)) {
      var slots = readSlots_(id);
      if (typeof p.verse === 'string' && slots.labels.today && slots.quote) patchText_(slots.quote, p.verse);
      sec.verse = '';
      writeSections_(id, slots, sec, false);
    }
    return noteSummary_(notion_('get', '/pages/' + id));
  }
  if (!isYmd_(p.date)) throw new Error('날짜가 없어요.');
  return noteSummary_(createNote_(p, true));
}

/** '노션에서 쓰기': 'QT 노트' 템플릿으로 노트를 만들고(적어 둔 글이 있으면 칸에 넣고) 주소를 돌려줌 */
function apiCreateInNotion(key, p) {
  checkKey_(key);
  p = p || {};
  if (!isYmd_(p.date)) throw new Error('날짜가 없어요.');
  var page = createNote_(p, hasContent_(sections_(p)) || !!p.verse || !!p.verse2);
  return { url: page.url, note: noteSummary_(page) };
}

/** 스티커 이미지 올리기 → QT 스티커 DB의 '보관함' */
function apiUploadSticker(key, f) {
  checkKey_(key);
  f = f || {};
  var c = conf_();
  if (!c.stickerDs) throw new Error('STICKER_DS 가 없어요.');
  var up = uploadImage_(f, 'sticker');
  var props = {};
  props[STICKER.title] = { title: rt_(up.name) };
  props[STICKER.kind] = { select: { name: '보관함' } };
  props[STICKER.image] = up.files;
  var page = notion_('post', '/pages', { parent: { type: 'data_source_id', data_source_id: c.stickerDs }, properties: props });
  return libItem_(page);
}

/** 그림 파일을 노션에 올리고 files 속성 값으로 돌려줘요 */
function uploadImage_(f, fallbackName) {
  var types = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
  var type = types[f.type] ? f.type : 'image/png';
  var bytes = Utilities.base64Decode(String(f.data || '').replace(/^data:[^,]*,/, ''));
  if (!bytes.length) throw new Error('이미지가 비어 있어요.');
  if (bytes.length > 4.5 * 1024 * 1024) throw new Error('이미지가 너무 커요 (4MB 이하).');
  var name = String(f.name || fallbackName).replace(/\.[a-z0-9]+$/i, '').replace(/[^\w가-힣 .-]/g, '').trim().slice(0, 40) || fallbackName;
  var filename = name + '.' + types[type];
  var fu = notion_('post', '/file_uploads', { mode: 'single_part', filename: filename, content_type: type });
  notionSend_(fu.upload_url || ('https://api.notion.com/v1/file_uploads/' + fu.id + '/send'), Utilities.newBlob(bytes, type, filename));
  return { name: name, files: { files: [{ type: 'file_upload', file_upload: { id: fu.id }, name: filename }] } };
}

/**
 * 날짜 칸 꾸미기: 칸 배경 그림 (메모·스티커 뒤에 깔려요) → QT 스티커 DB의 '배경'
 *   { date, src: 올린 이미지 id }  보관함 그림으로
 *   { date, data, type, name }    갤러리 사진으로 (이 칸에만 쓰여요)
 *   { id, o, y }                  진하기·위치만 바꾸기
 * 한 날짜에 배경은 하나라서, 새로 깔면 전에 있던 건 노션 휴지통으로 가요.
 */
function apiSetCellBg(key, b) {
  checkKey_(key);
  b = b || {};
  var c = conf_();
  if (!c.stickerDs) throw new Error('STICKER_DS 가 없어요.');
  var props = {};
  props[STICKER.place] = { rich_text: rt_(JSON.stringify(bgPlace_(b))) };
  if (b.id && !b.date) {
    return bgItem_(notion_('patch', '/pages/' + cleanId_(b.id), { properties: props }));
  }
  if (!isYmd_(b.date)) throw new Error('날짜가 없어요.');
  props[STICKER.kind] = { select: { name: '배경' } };
  props[STICKER.date] = { date: { start: b.date } };
  if (b.data) {
    var up = uploadImage_(b, 'photo');
    props[STICKER.title] = { title: rt_('배경 ' + b.date) };
    props[STICKER.image] = up.files;
    props[STICKER.src] = { rich_text: rt_('photo') };
  } else if (b.src) {
    props[STICKER.title] = { title: rt_('배경 ' + b.date) };
    props[STICKER.src] = { rich_text: rt_(String(b.src).slice(0, 200)) };
  } else {
    throw new Error('배경으로 쓸 그림이 없어요.');
  }
  var page = notion_('post', '/pages', { parent: { type: 'data_source_id', data_source_id: c.stickerDs }, properties: props });
  queryAll_(c.stickerDs, { and: [{ property: STICKER.kind, select: { equals: '배경' } }, { property: STICKER.date, date: { equals: b.date } }] }, null)
    .forEach(function (old) { if (old.id !== page.id) notion_('patch', '/pages/' + old.id, { in_trash: true }); });
  return bgItem_(page);
}
function bgPlace_(b) {
  var n = function (v, lo, hi, d) { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v * 100) / 100)) : d; };
  return { o: n(b.o, 0.15, 1, 0.6), y: n(b.y, 0, 100, 50) };
}
function bgItem_(page) {
  var pl = {};
  try { pl = JSON.parse(plain_(page.properties[STICKER.place]) || '{}'); } catch (e) {}
  var o = bgPlace_(pl), f = ((page.properties[STICKER.image] || {}).files || [])[0];
  o.id = page.id;
  o.date = dateOf_(page.properties[STICKER.date]);
  o.src = plain_(page.properties[STICKER.src]);
  o.url = f ? (f.file && f.file.url) || (f.external && f.external.url) || '' : '';
  return o;
}

/** 달력에 스티커 붙이기 → QT 스티커 DB의 '붙임' */
function apiPlaceSticker(key, s) {
  checkKey_(key);
  s = s || {};
  var c = conf_();
  if (!isYmd_(s.date)) throw new Error('날짜가 없어요.');
  if (!s.src) throw new Error('스티커가 없어요.');
  var props = {};
  props[STICKER.title] = { title: rt_(String(s.src).indexOf('builtin:') === 0 ? String(s.src).slice(8) : '스티커') };
  props[STICKER.kind] = { select: { name: '붙임' } };
  props[STICKER.date] = { date: { start: s.date } };
  props[STICKER.place] = { rich_text: rt_(JSON.stringify(placement_(s))) };
  props[STICKER.src] = { rich_text: rt_(String(s.src).slice(0, 200)) };
  var page = notion_('post', '/pages', { parent: { type: 'data_source_id', data_source_id: c.stickerDs }, properties: props });
  return placeItem_(page);
}

/** 붙인 스티커 옮기기·돌리기·크기 */
function apiUpdateSticker(key, s) {
  checkKey_(key);
  s = s || {};
  if (!s.id) throw new Error('스티커가 없어요.');
  var props = {};
  props[STICKER.place] = { rich_text: rt_(JSON.stringify(placement_(s))) };
  if (isYmd_(s.date)) props[STICKER.date] = { date: { start: s.date } };
  notion_('patch', '/pages/' + cleanId_(s.id), { properties: props });
  return { id: s.id };
}

/** 붙인 스티커 떼기, 또는 보관함 스티커 지우기 (노션 휴지통으로) */
function apiRemoveSticker(key, id) {
  checkKey_(key);
  notion_('patch', '/pages/' + cleanId_(id), { in_trash: true });
  return { id: id };
}

/**
 * 올린 스티커 완전 삭제: 보관함 그림 + 그 그림으로 달력에 붙인 스티커 + 그 그림으로 꾸민 칸 배경을
 * 모두 노션 휴지통으로 보내고, 숨긴 목록에서도 빼요. (노션 API로는 휴지통까지만 보낼 수 있고,
 * 노션이 휴지통을 30일 뒤 자동으로 비워요. 바로 비우려면 노션 휴지통에서 '영구 삭제')
 */
function apiPurgeSticker(key, src) {
  checkKey_(key);
  src = String(src || '');
  if (!src || src.indexOf('builtin:') === 0) throw new Error('기본 스티커는 지울 수 없어요.');
  var c = conf_();
  if (!c.stickerDs) throw new Error('STICKER_DS 가 없어요.');
  var lib = null;
  try { lib = notion_('get', '/pages/' + cleanId_(src)); } catch (err) { lib = null; }
  var norm = function (x) { return String(x || '').replace(/-/g, ''); };
  var pds = lib && lib.parent && lib.parent.data_source_id;
  if (pds && norm(pds) !== norm(c.stickerDs)) throw new Error('QT 스티커 보관함의 그림이 아니에요.');
  var uses = queryAll_(c.stickerDs, { property: STICKER.src, rich_text: { equals: src } }, null);
  uses.forEach(function (p) { notion_('patch', '/pages/' + p.id, { in_trash: true }); });
  if (lib && !lib.in_trash) notion_('patch', '/pages/' + lib.id, { in_trash: true });
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var list = hiddenList_().filter(function (h) { return h !== src; });
    PropertiesService.getScriptProperties().setProperty('HIDDEN_STICKERS', JSON.stringify(list));
  } finally {
    lock.releaseLock();
  }
  return { id: src, removed: uses.length };
}

/** 스티커 목록에서 빼기 / 다시 꺼내기 (기본 스티커·올린 스티커 모두). 이미 붙인 스티커는 그대로예요. */
function apiSetHidden(key, src, hide) {
  checkKey_(key);
  src = String(src || '').slice(0, 200);
  if (!src) throw new Error('스티커가 없어요.');
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var list = hiddenList_().filter(function (h) { return h !== src; });
    if (hide) list.push(src);
    PropertiesService.getScriptProperties().setProperty('HIDDEN_STICKERS', JSON.stringify(list.slice(-500)));
    return list;
  } finally {
    lock.releaseLock();
  }
}

/**
 * 위젯 꾸미기 설정 (테마 등). 브라우저가 아니라 Apps Script 에 저장해서
 * 시크릿 모드·다른 브라우저·다른 기기에서도 똑같이 유지돼요.
 */
var PREF_KEYS = { theme: ['auto', 'light', 'dark'] };
function apiSetPrefs(key, p) {
  checkKey_(key);
  p = p || {};
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var cur = prefs_();
    Object.keys(PREF_KEYS).forEach(function (k) {
      if (p[k] !== undefined) {
        if (PREF_KEYS[k].indexOf(p[k]) < 0) throw new Error('알 수 없는 설정값이에요: ' + k);
        cur[k] = p[k];
      }
    });
    PropertiesService.getScriptProperties().setProperty('WIDGET_PREFS', JSON.stringify(cur));
    return cur;
  } finally {
    lock.releaseLock();
  }
}
function prefs_() {
  try {
    var v = JSON.parse(PropertiesService.getScriptProperties().getProperty('WIDGET_PREFS') || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch (e) { return {}; }
}

function hiddenList_() {
  try {
    var v = JSON.parse(PropertiesService.getScriptProperties().getProperty('HIDDEN_STICKERS') || '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch (e) { return []; }
}

/* ------------------------------------------------------- 설치 점검 (편집기에서 실행) */

/** 편집기 위쪽에서 checkSetup 을 고르고 ▶실행 → 아래 '실행 로그'에 결과가 나와요 */
function checkSetup() {
  var c = conf_();
  Logger.log('토큰: ' + (c.token ? '있음 (' + c.token.slice(0, 7) + '…)' : '없음 ← 스크립트 속성 NOTION_TOKEN 을 넣어 주세요'));
  Logger.log('접근 키: ' + (c.key ? '있음 → 노션 위젯 주소 끝에 ?k=' + c.key : '없음 ← 스크립트 속성 ACCESS_KEY 를 넣어 주세요'));
  [['묵상노트', c.noteDs], ['QT 본문', c.passageDs], ['QT 스티커', c.stickerDs]].forEach(function (x) {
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
    Logger.log('이번 2주 화면: 노트 ' + d.notes.length + '개, 본문 ' + d.passages.length + '개, 붙인 스티커 ' + d.stickers.length + '개, 보관함 ' + d.library.length + '개' + (d.warn ? ' (' + d.warn + ')' : ''));
  } catch (err) {
    Logger.log('이번 2주 불러오기 실패 — ' + err.message);
  }
}

/* ------------------------------------------------------------------ notes */

function loadRange_(start, end) {
  var c = conf_();
  var notes = queryAll_(c.noteDs, dateFilter_(NOTE.date, start, end), NOTE.date).map(noteSummary_)
    .filter(function (n) { return n.date; });
  var passages = [], stickers = [], library = [], bgs = [], warn = [];
  try {
    passages = queryAll_(c.passageDs, dateFilter_(PASSAGE.date, start, end), PASSAGE.date).map(function (p) {
      return { id: p.id, title: plain_(p.properties[PASSAGE.title]), date: dateOf_(p.properties[PASSAGE.date]) };
    }).filter(function (p) { return p.date; });
  } catch (err) {
    warn.push('QT 본문(날짜별 페세지)을 읽지 못했어요. — ' + err.message);
  }
  if (c.stickerDs) {
    try {
      library = queryAll_(c.stickerDs, { property: STICKER.kind, select: { equals: '보관함' } }, null)
        .map(libItem_).filter(function (x) { return x.url; });
      var onCal = queryAll_(c.stickerDs, { and: [{ or: [{ property: STICKER.kind, select: { equals: '붙임' } }, { property: STICKER.kind, select: { equals: '배경' } }] }].concat(dateFilter_(STICKER.date, start, end).and) }, null);
      var kindOf = function (p) { var k = p.properties[STICKER.kind]; return k && k.select ? k.select.name : ''; };
      stickers = onCal.filter(function (p) { return kindOf(p) === '붙임'; }).map(placeItem_).filter(function (x) { return x.date && x.src; });
      bgs = onCal.filter(function (p) { return kindOf(p) === '배경'; }).map(bgItem_).filter(function (x) { return x.date && (x.url || x.src); });
    } catch (err) {
      warn.push('QT 스티커를 읽지 못했어요. — ' + err.message);
    }
  }
  return { notes: notes, passages: passages, stickers: stickers, bgs: bgs, library: library, hidden: hiddenList_(), prefs: prefs_(), sections: templateSections_(), warn: warn.join(' / ') };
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
    verse2: plain_(pr[NOTE.verse2]),
    passageIds: rel.map(function (r) { return r.id; })
  };
}

function newProps_(p) {
  var c = conf_(), props = {};
  props[NOTE.title] = { title: rt_(String(p.title || '').trim() || '묵상') };
  props[NOTE.date] = { date: { start: p.date } };
  if (p.verse && hasProp_(c.noteDs, NOTE.verse)) props[NOTE.verse] = { rich_text: rt_(p.verse) };
  if (String(p.verse2 || '').trim() && hasProp_(c.noteDs, NOTE.verse2)) props[NOTE.verse2] = { rich_text: rt_(String(p.verse2).trim()) };
  if (p.passageId && hasProp_(c.noteDs, NOTE.passage)) props[NOTE.passage] = { relation: [{ id: cleanId_(p.passageId) }] };
  if (c.assetBase && hasProp_(c.noteDs, NOTE.paper)) {
    var file = paperFor_(p.date + (p.slot > 0 ? '#' + p.slot : ''));
    props[NOTE.paper] = { files: [{ name: file, type: 'external', external: { url: c.assetBase + file } }] };
  }
  return props;
}

/** 위젯 달력과 같은 종이 (같은 날짜 → 같은 종이) */
function paperFor_(date) {
  var h = 2166136261;
  for (var i = 0; i < date.length; i++) { h ^= date.charCodeAt(i); h = Math.imul(h, 16777619); }
  return PAPERS[(h >>> 0) % PAPERS.length];
}

/** 템플릿으로 노트 만들기. fill 이면 적은 글을 템플릿 칸에 넣어요. 템플릿을 못 쓰면 일반 노트로. */
function createNote_(p, fill) {
  var c = conf_();
  var props = newProps_(p);
  var body = { parent: { type: 'data_source_id', data_source_id: c.noteDs }, properties: props };
  var sec = fill ? sections_(p) : null;
  var page = null;
  if (c.templateId) {
    try {
      page = notion_('post', '/pages', assign_({}, body, { template: { type: 'template_id', template_id: c.templateId } }));
    } catch (err) {
      if (!/ 400 |validation/i.test(String(err.message))) throw err;
      page = null;
    }
  }
  if (!page) {
    var children = sec ? plainBlocks_(sec) : [];
    page = notion_('post', '/pages', assign_({}, body, { icon: { type: 'emoji', emoji: '🗒️' }, children: children.slice(0, 100) }));
    if (children.length > 100) appendBlocks_(page.id, children.slice(100));
    return page;
  }
  var top = waitTemplate_(page.id);
  if (sec) {
    if (top) writeSections_(page.id, slotsFrom_(page.id, top), sec, true);
    else appendBlocks_(page.id, plainBlocks_(sec));
  }
  // 템플릿 속성(메모지 등)이 덮어썼을 수 있으니 우리 값을 다시 넣어요
  var keep = {};
  [NOTE.title, NOTE.date, NOTE.verse, NOTE.verse2, NOTE.passage, NOTE.paper].forEach(function (k) { if (props[k]) keep[k] = props[k]; });
  return notion_('patch', '/pages/' + page.id, { properties: keep });
}

/** 템플릿 내용이 페이지에 생길 때까지 기다려요 (최대 약 10초) */
function waitTemplate_(pageId) {
  var top = null;
  for (var i = 0; i < 14; i++) {
    var list = notion_('get', '/blocks/' + pageId + '/children?page_size=100').results || [];
    if (list.length) {
      top = list;
      if (list.some(function (b) { return b.type === 'column_list'; }) || i >= 4) break;
    }
    Utilities.sleep(i < 4 ? 500 : 900);
  }
  return top;
}

/** 위젯에서 보낸 글을 칸별로 정리 */
function sections_(p) {
  var lines = function (t) { return String(t || '').split(/\r?\n/).map(function (s) { return s.replace(/\s+$/, ''); }).filter(function (s) { return s.trim(); }); };
  return {
    verse: String(p.verse || '').trim(),
    verse2: String(p.verse2 || '').trim(),
    meditation: lines(p.meditation != null ? p.meditation : p.text),
    apply: lines(p.apply),
    prayer: String(p.prayer || '').trim()
  };
}
function hasContent_(sec) { return !!(sec.meditation.length || sec.apply.length || sec.prayer); }

/** 템플릿이 아닐 때: 인용·문단·체크박스·콜아웃으로 */
function plainBlocks_(sec) {
  var out = [];
  if (sec.verse) out.push(quoteBlock_(sec.verse));
  if (sec.verse2) out.push(quoteBlock_(sec.verse2));
  sec.meditation.forEach(function (t) { out.push(paraBlock_(t)); });
  sec.apply.forEach(function (t) { out.push(todoBlock_(t)); });
  if (sec.prayer) out.push(calloutBlock_(sec.prayer));
  return out;
}

/**
 * 칸에 글 넣기. fresh = 방금 템플릿으로 만든 노트 (안내 문구를 바꿔 씀)
 *   Today's Word 인용 ← verse, Meditation 안내 문구 아래 ← 묵상,
 *   Apply 체크박스 ← 적용(줄마다), Prayer 콜아웃 ← 기도. 칸이 없으면 페이지 끝에 붙여요.
 */
function writeSections_(pageId, f, sec, fresh) {
  var tail = [];
  if (sec.verse) {
    if (f.quote) patchText_(f.quote, sec.verse); else tail.push(quoteBlock_(sec.verse));
  }
  if (sec.verse2) {   // 두 번째 메모 = Today's Word 의 두 번째 인용
    if (f.quoteW) insertAfter_(f.quoteW.parent, f.quote.id, [quoteBlock_(sec.verse2)]); else tail.push(quoteBlock_(sec.verse2));
  }
  if (sec.meditation.length) {
    var paras = sec.meditation.map(paraBlock_);
    if (f.anchor) insertAfter_(f.anchor.parent, lastFilled_(f.anchor), paras); else tail = tail.concat(paras);
  }
  if (sec.apply.length) {
    var items = sec.apply.slice(), labA = f.labels && f.labels.apply;
    var todo = labA ? findIn_(labA, 'to_do') : f.todo;          // Apply 칸 안의 체크박스
    if (todo) {
      if (isTodoPlaceholder_(todo.block)) patchText_(todo.block, items.shift());
      if (items.length) insertAfter_(todo.parent, lastOfType_(todo, 'to_do'), items.map(todoBlock_));
    } else if (labA) {
      insertAfter_(labA.parent, lastFilled_(labA), items.map(todoBlock_));
    } else {
      tail = tail.concat(items.map(todoBlock_));
    }
  }
  if (sec.prayer) {
    var labP = f.labels && f.labels.prayer, co = labP ? findIn_(labP, 'callout') : (f.callout ? { block: f.callout } : null);
    if (co) {
      var old = blockText_(co.block);
      patchText_(co.block, fresh || /^\s*주님,?\s*$/.test(old) || !old.trim() ? sec.prayer : old + '\n' + sec.prayer);
    } else if (labP) {
      insertAfter_(labP.parent, lastFilled_(labP), [calloutBlock_(sec.prayer)]);
    } else {
      tail.push(calloutBlock_(sec.prayer));
    }
  }
  if (tail.length) appendBlocks_(pageId, tail);
}

/** 페이지 안의 템플릿 칸 찾기 */
function readSlots_(pageId) {
  return slotsFrom_(pageId, listChildren_(pageId));
}
function slotsFrom_(pageId, top) {
  var f = { labels: {}, quote: null, quoteW: null, anchor: null, todo: null, callout: null };
  findSlots_(pageId, top, 0, f);
  return f;
}
function findSlots_(parentId, blocks, depth, f) {
  blocks.forEach(function (b, i) {
    var text = blockText_(b), where = { block: b, parent: parentId, siblings: blocks, index: i };
    if (b.type === 'image') { var lab = imageLabel_(b); if (lab && !f.labels[lab]) f.labels[lab] = where; }
    if (!f.quote && b.type === 'quote') { f.quote = b; f.quoteW = where; }
    if (!f.anchor && b.type === 'paragraph' && /어떤 분이신가요/.test(text)) f.anchor = where;
    if (!f.todo && b.type === 'to_do') f.todo = where;
    if (!f.callout && b.type === 'callout') f.callout = b;
    if (b.has_children && depth < 3 && (b.type === 'column_list' || b.type === 'column')) findSlots_(b.id, listChildren_(b.id), depth + 1, f);
  });
  if (!f.anchor && f.labels.meditation && f.labels.meditation.parent === parentId) f.anchor = f.labels.meditation; // 안내 문구를 지운 템플릿
}
/** 안내 문구 뒤로 이어지는 같은 칸의 마지막 글 (다음 라벨 그림 전까지) */
function lastFilled_(w) {
  var last = w.block.id;
  for (var j = w.index + 1; j < w.siblings.length; j++) {
    var b = w.siblings[j];
    if (b.type === 'image') break;
    if (blockText_(b).trim()) last = b.id;
  }
  return last;
}
function lastOfType_(w, type) {
  var last = w.block.id;
  for (var j = w.index + 1; j < w.siblings.length && w.siblings[j].type === type; j++) last = w.siblings[j].id;
  return last;
}
/** 라벨 그림 아래(다음 그림 전까지)에서 처음 나오는 그 종류의 블록 */
function findIn_(w, type) {
  for (var j = w.index + 1; j < w.siblings.length && w.siblings[j].type !== 'image'; j++) {
    if (w.siblings[j].type === type) return { block: w.siblings[j], parent: w.parent, siblings: w.siblings, index: j };
  }
  return null;
}
function isTodoPlaceholder_(b) { return /^\s*(오늘 붙잡고 살아갈 한 가지)?\s*$/.test(blockText_(b)); }
function imageLabel_(b) {
  var im = b.image || {}, url = (im.file && im.file.url) || (im.external && im.external.url) || '';
  var name = (im.name || '') + ' ' + (im.caption || []).map(function (x) { return x.plain_text || ''; }).join('') + ' ' + decodeURIComponent(String(url).split('?')[0]);
  var m = name.match(/label_(today|meditation|apply|prayer)\.svg/);
  return m ? m[1] : '';
}

/* ------------------------------------------------------------------ stickers */

function libItem_(page) {
  var f = (page.properties[STICKER.image] && page.properties[STICKER.image].files || [])[0];
  var url = f ? (f.file && f.file.url) || (f.external && f.external.url) || '' : '';
  return { id: page.id, name: plain_(page.properties[STICKER.title]), url: url };
}

function placeItem_(page) {
  var pl = {};
  try { pl = JSON.parse(plain_(page.properties[STICKER.place]) || '{}'); } catch (e) {}
  var o = placement_(pl);
  o.id = page.id;
  o.date = dateOf_(page.properties[STICKER.date]);
  o.src = plain_(page.properties[STICKER.src]);
  return o;
}

function placement_(s) {
  var n = function (v, lo, hi, d) { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v * 10) / 10)) : d; };
  return { x: n(s.x, -20, 120, 50), y: n(s.y, -20, 120, 50), r: n(s.r, -180, 180, 0), s: n(s.s, 0.3, 3, 1) };
}

/* ------------------------------------------------------------------ blocks */

/** 본문 블록을 글자로 (열/토글/콜아웃 안쪽까지 3단계) */
/**
 * 노트 본문을 위에서 아래로 한 줄로 펼쳐요. 라벨 그림은 칸 표시(section)가 되고,
 * 2단(column) 다음에 오는 페이지 아래쪽 글은 '노트' 칸이에요.
 * editable = 위젯에서 고칠 수 있는 글 (페이지나 2단 안에 바로 있는, 하위 블록 없는 글 블록)
 */
var EDIT_TYPES = ['paragraph', 'to_do', 'bulleted_list_item', 'numbered_list_item', 'quote', 'callout', 'heading_1', 'heading_2', 'heading_3'];
var PLACEHOLDERS = [/^본문을 읽고 마음에 닿은 구절을 옮겨 적어요$/, /^하나님은 어떤 분이신가요/, /^오늘 붙잡고 살아갈 한 가지$/, /^주님,?$/];
function walk_(pageId, top) {
  var out = [];
  function go(parentId, list, depth, nested) {
    list.forEach(function (b, i) {
      var t = b.type;
      if (t === 'divider') { out.push({ divider: true }); return; }
      if (t === 'image') { var lab = imageLabel_(b); if (lab) out.push({ section: lab }); return; }
      var v = b[t] || {};
      if (v.rich_text) {
        var text = blockText_(b);
        if (text) out.push({ block: b, text: text, parent: parentId, siblings: list, index: i, editable: !nested && !b.has_children && EDIT_TYPES.indexOf(t) >= 0 });
      }
      var into = ['column_list', 'column', 'toggle', 'callout', 'quote', 'synced_block', 'bulleted_list_item', 'numbered_list_item'];
      if (b.has_children && depth < 3 && into.indexOf(t) >= 0) {
        go(b.id, listChildren_(b.id), depth + 1, nested || (t !== 'column_list' && t !== 'column'));
      }
      if (t === 'column_list' && depth === 0) out.push({ section: 'notes' });
    });
  }
  go(pageId, top || listChildren_(pageId), 0, false);
  return out;
}
/**
 * 메모지로 쓰는 인용들: 템플릿 노트는 Today's Word 칸의 인용, 예전 노트는 페이지의 인용.
 * 첫째 = 중심말씀(달력 메모), 둘째 = 두 번째 메모. 노션에 더 있어도 위젯은 위의 두 장만 보여요.
 */
function memoQuotes_(entries) {
  var marked = entries.some(function (x) { return x.section && x.section !== 'notes'; }), cur = 'notes', out = [];
  entries.forEach(function (x) {
    if (x.section) { cur = x.section; return; }
    if (!x.block || x.block.type !== 'quote' || !x.editable) return;
    if (marked ? cur === 'today' : true) out.push(x);
  });
  return out;
}
function memoText_(x) {
  var t = x ? x.text.trim() : '';
  return PLACEHOLDERS.some(function (r) { return r.test(t); }) ? '' : t;
}
/** 달력에 두 번째 메모를 보여 주려고 '중심말씀2' 속성에도 같은 글을 둬요 (노션에서 인용을 고쳐도 노트를 열면 맞춰져요) */
function syncVerse2_(page, text) {
  var c = conf_();
  if (!hasProp_(c.noteDs, NOTE.verse2)) return page;
  if (plain_((page.properties || {})[NOTE.verse2]) === (text || '')) return page;
  var props = {};
  props[NOTE.verse2] = { rich_text: rt_(text || '') };
  try { return notion_('patch', '/pages/' + page.id, { properties: props }); } catch (err) { return page; }
}
/** 두 번째 메모 고치기: 있으면 고치고(비우면 지우고), 없으면 첫 메모 다음에 넣어요 */
function editMemo2_(pageId, text) {
  var top = listChildren_(pageId), memos = memoQuotes_(walk_(pageId, top));
  if (memos[1]) {
    if (!text) notion_('delete', '/blocks/' + memos[1].block.id);
    else if (memos[1].text.trim() !== text) patchText_(memos[1].block, text);
    return;
  }
  if (!text) return;
  if (memos[0]) { insertAfter_(memos[0].parent, memos[0].block.id, [quoteBlock_(text)]); return; }
  var f = slotsFrom_(pageId, top);
  if (f.labels.today) insertAfter_(f.labels.today.parent, f.labels.today.block.id, [quoteBlock_(text)]);
  else appendBlocks_(pageId, [quoteBlock_(text)]);
}

/** 위젯의 상세 보기와 똑같은 규칙으로 칸별 '고칠 수 있는 글'을 모아요 */
function groupUnits_(entries, verse) {
  var cur = 'notes', out = { today: [], meditation: [], apply: [], prayer: [], notes: [] }, memos = memoQuotes_(entries);
  var marked = entries.some(function (x) { return x.section; });
  verse = String(verse || '').trim();
  entries.forEach(function (x) {
    if (x.section) { cur = x.section; return; }
    if (x.divider) return;
    var t = x.text.trim(), type = x.block.type;
    if (!t || PLACEHOLDERS.some(function (r) { return r.test(t); })) return;
    if (type === 'quote' && verse && t === verse) return;
    if (memos.indexOf(x) >= 0) return;
    var k = marked ? cur : (type === 'to_do' ? 'apply' : type === 'callout' ? 'prayer' : type === 'quote' ? 'today' : 'meditation');
    if (x.editable && out[k]) out[k].push(x);
  });
  return out;
}
/** 한 칸 고치기: 원래 줄과 새 줄을 맞춰 보고(LCS) 바뀐 것만 고쳐요 */
function editSection_(pageId, slots, name, units, text) {
  text = String(text || '');
  var lines = text.split(/\r?\n/).map(function (l) { return l.replace(/\s+$/, ''); }).filter(function (l) { return l.trim(); });
  // 기도 콜아웃처럼 한 블록뿐이면 여러 줄을 그 블록에 그대로
  if (units.length === 1 && /^(callout|quote)$/.test(units[0].block.type)) {
    var whole = text.trim();
    if (whole !== units[0].text.trim()) patchText_(units[0].block, whole || (name === 'prayer' ? '주님,' : ''));
    return;
  }
  if (!units.length) {
    if (!lines.length) return;
    var sec = { verse: '', meditation: [], apply: [], prayer: '' };
    if (name === 'prayer') sec.prayer = lines.join('\n');
    else if (name === 'apply') sec.apply = lines;
    else if (name === 'meditation') sec.meditation = lines;
    else { appendBlocks_(pageId, lines.map(paraBlock_)); return; }
    writeSections_(pageId, slots, sec, false);
    return;
  }
  var olds = units.map(function (u) { return u.text.replace(/\s+$/, ''); });
  var n = olds.length, m = lines.length, L = [], a, b;
  for (a = 0; a <= n; a++) { L.push([]); for (b = 0; b <= m; b++) L[a].push(0); }
  for (a = n - 1; a >= 0; a--) for (b = m - 1; b >= 0; b--) L[a][b] = olds[a] === lines[b] ? L[a + 1][b + 1] + 1 : Math.max(L[a + 1][b], L[a][b + 1]);
  var runs = [], ro = [], rn = [], keep = [];
  a = 0; b = 0;
  while (a < n || b < m) {
    if (a < n && b < m && olds[a] === lines[b]) { runs.push({ old: ro, add: rn, then: units[a] }); ro = []; rn = []; a++; b++; }
    else if (b < m && (a >= n || L[a][b + 1] >= L[a + 1][b])) { rn.push(lines[b]); b++; }
    else { ro.push(units[a]); a++; }
  }
  runs.push({ old: ro, add: rn, then: null });
  var prev = null, newType = name === 'apply' ? todoBlock_ : paraBlock_;
  var toTrash = [];
  runs.forEach(function (r) {
    var k = Math.min(r.old.length, r.add.length);
    for (var i = 0; i < k; i++) { patchText_(r.old[i].block, r.add[i]); prev = r.old[i]; }
    var extra = r.add.slice(k);
    if (extra.length) {
      var anchor = prev || r.old[0] || r.then;
      var after = prev ? prev.block.id : (anchor.index > 0 ? anchor.siblings[anchor.index - 1].id : anchor.block.id);
      insertAfter_(anchor.parent, after, extra.map(newType));
    }
    r.old.slice(k).forEach(function (u) { toTrash.push(u); });
    if (r.then) prev = r.then;
  });
  // 적용 칸을 다 지우면 체크박스 한 개는 빈 칸으로 남겨요 (템플릿 모양 유지)
  if (name === 'apply' && toTrash.length === units.length && !lines.length) { patchText_(toTrash[0].block, ''); toTrash.shift(); }
  toTrash.forEach(function (u) { notion_('delete', '/blocks/' + u.block.id); });
}

/** 'QT 노트' 템플릿에 남아 있는 칸 (라벨 그림 기준). 노션에서 템플릿을 고치면 몇 분 안에 위젯도 따라가요 */
function templateSections_() {
  var c = conf_();
  if (!c.templateId) return null;
  var cache = CacheService.getScriptCache(), hit = cache.get('tpl_sections_' + c.templateId);
  if (hit) return hit === '-' ? null : JSON.parse(hit);
  var found = null;
  try {
    var list = [], any = false;
    walk_(cleanId_(c.templateId)).forEach(function (x) {
      if (!x.section || x.section === 'notes') return;
      any = true;
      if (x.section !== 'today' && list.indexOf(x.section) < 0) list.push(x.section);
    });
    found = any ? list : null;   // 라벨 그림이 하나도 없으면(못 읽으면) 네 칸 모두
  } catch (err) {
    found = null;
  }
  cache.put('tpl_sections_' + c.templateId, found ? JSON.stringify(found) : '-', 180);
  return found;
}

function quoteBlock_(text) {
  return { type: 'quote', quote: { rich_text: rt_(text), color: 'green_background' } };
}
function paraBlock_(text) { return { type: 'paragraph', paragraph: { rich_text: rt_(text) } }; }
function todoBlock_(text) { return { type: 'to_do', to_do: { rich_text: rt_(text), checked: false } }; }
function calloutBlock_(text) { return { type: 'callout', callout: { rich_text: rt_(text), icon: { type: 'emoji', emoji: '🕊️' }, color: 'brown_background' } }; }
function blockText_(b) {
  var v = b[b.type] || {};
  return (v.rich_text || []).map(function (x) { return x.plain_text || (x.text && x.text.content) || ''; }).join('');
}
function patchText_(b, text) {
  var body = {};
  body[b.type] = { rich_text: rt_(text) };
  return notion_('patch', '/blocks/' + b.id, body);
}
function listChildren_(id) {
  var out = [], cursor = null;
  for (var i = 0; i < 5; i++) {
    var res = notion_('get', '/blocks/' + id + '/children?page_size=100' + (cursor ? '&start_cursor=' + encodeURIComponent(cursor) : ''));
    out = out.concat(res.results || []);
    if (!res.has_more) break;
    cursor = res.next_cursor;
  }
  return out;
}
function insertAfter_(parentId, afterId, blocks) {
  var after = afterId;
  for (var j = 0; j < blocks.length; j += 100) {
    var made = notion_('patch', '/blocks/' + parentId + '/children', { children: blocks.slice(j, j + 100), after: after }).results || [];
    if (made.length) after = made[made.length - 1].id;
  }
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
  var get = function (k) { var v = p.getProperty(k); return v === null ? DEFAULTS[k] : v; };
  return CONF_ = {
    token: (p.getProperty('NOTION_TOKEN') || '').trim(),
    key: (p.getProperty('ACCESS_KEY') || '').trim(),
    noteDs: cleanId_(get('NOTE_DS')),
    passageDs: cleanId_(get('PASSAGE_DS')),
    stickerDs: cleanId_(get('STICKER_DS')),
    templateId: cleanId_(get('TEMPLATE_ID')),
    assetBase: String(get('ASSET_BASE') || '').trim()
  };
}

function checkKey_(key) {
  var c = conf_();
  if (!c.key) throw new Error('ACCESS_KEY 가 설정되지 않았어요.');
  if (key !== c.key) throw new Error('access key mismatch');
}

/** 데이터 소스에 그 속성이 있는지 (10분 캐시). 확인을 못 하면 있다고 봐요. */
function hasProp_(ds, name) {
  var cache = CacheService.getScriptCache(), k = 'schema:' + ds, hit = cache.get(k), map = null;
  if (hit) map = JSON.parse(hit);
  else {
    try {
      var d = notion_('get', '/data_sources/' + ds);
      map = {};
      Object.keys(d.properties || {}).forEach(function (n) { map[n] = 1; });
      cache.put(k, JSON.stringify(map), 600);
    } catch (e) { return true; }
  }
  return Object.prototype.hasOwnProperty.call(map, name);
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
  return fetchRetry_('https://api.notion.com/v1' + path, opt);
}

/** 파일 업로드의 두 번째 단계 (multipart) */
function notionSend_(url, blob) {
  var c = conf_();
  return fetchRetry_(url, {
    method: 'post',
    headers: { 'Authorization': 'Bearer ' + c.token, 'Notion-Version': NOTION_VERSION },
    payload: { file: blob },
    muteHttpExceptions: true
  });
}

function fetchRetry_(url, opt) {
  for (var attempt = 1; attempt <= 4; attempt++) {
    var res = UrlFetchApp.fetch(url, opt);
    var code = res.getResponseCode();
    var txt = res.getContentText();
    if (code >= 200 && code < 300) return txt ? JSON.parse(txt) : {};
    if ((code === 429 || code >= 500) && attempt < 4) { Utilities.sleep(800 * attempt); continue; }
    var msg = txt;
    try { var j = JSON.parse(txt); msg = j.code + ': ' + j.message; } catch (e) {}
    throw new Error('Notion ' + code + ' ' + msg);
  }
}

function assign_(t) {
  for (var i = 1; i < arguments.length; i++) for (var k in arguments[i]) t[k] = arguments[i][k];
  return t;
}

function rt_(s) {
  s = String(s || '');
  var out = [];
  for (var i = 0; i < s.length; i += 1900) out.push({ type: 'text', text: { content: s.slice(i, i + 1900) } });
  return out;
}

function plain_(prop) {
  if (!prop) return '';
  var arr = prop.title || prop.rich_text || [];
  return arr.map(function (t) { return t.plain_text || (t.text && t.text.content) || ''; }).join('');
}

function dateOf_(prop) {
  return prop && prop.date && prop.date.start ? String(prop.date.start).slice(0, 10) : '';
}

function dateFilter_(prop, start, end) {
  return { and: [{ property: prop, date: { on_or_after: start } }, { property: prop, date: { on_or_before: end } }] };
}

function queryAll_(ds, filter, sortProp) {
  var out = [], cursor = null;
  for (var i = 0; i < 10; i++) {
    var body = { filter: filter, page_size: 100,
      sorts: (sortProp ? [{ property: sortProp, direction: 'ascending' }] : []).concat([{ timestamp: 'created_time', direction: 'ascending' }]) };
    if (cursor) body.start_cursor = cursor;
    var res = notion_('post', '/data_sources/' + ds + '/query', body);
    out = out.concat(res.results || []);
    if (!res.has_more) break;
    cursor = res.next_cursor;
  }
  return out.filter(function (p) { return p.object === 'page' && !p.in_trash && !p.archived; });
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
