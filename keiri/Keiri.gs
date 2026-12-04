/**
 * クリーンモア経理管理スペース（保存用プログラム）
 *
 * このプログラムは「経理管理スペース」専用の新しいスプレッドシートにだけ書き込みます。
 * 元の「月次売上管理表」などには一切書き込みません。
 *
 * シート
 *   案件     … 1行＝1案件
 *   ルール   … 手数料率・報酬率など（適用開始日つき。過去の行は消さずに残す）
 *   変更履歴 … 追加・編集・削除・ルール変更の記録（いつ・誰が・何を）
 *   設定     … 報酬対象スタッフなど
 */

var SHEETS = { cases: '案件', rules: 'ルール', history: '変更履歴', settings: '設定' };

// 見出し（日本語｜内部名）。スプレッドシートで見ても分かるように日本語を前に付けています
var CASE_COLS = [
  ['ID','id'],['事業','biz'],['施工日','date'],['お客様名','customer'],['地域','area'],['施工店','sekou'],['案件元','moto'],
  ['媒体','media'],['決済方法','payment'],['売上','sales'],['アップセル','upsell'],['担当','staff'],
  ['口コミ','chkReview'],['LINE','chkLine'],['インスタ','chkInsta'],
  ['交通費','transport'],['駐車場代','parking'],['諸手当','allowance'],
  ['受取者','receiver'],['精算','settle'],['入金確認','deposit'],
  ['手数料(個別)','feeOverride'],['CM取り分%(個別)','shareOverride'],['報酬(スプシ)','rewardOverride'],
  ['備考','memo'],['チェックリスト','checklist'],['削除','deleted'],['作成日時','createdAt'],['更新日時','updatedAt']
];
var RULE_COLS = [['ID','id'],['項目','key'],['値','value'],['適用開始日','from'],['メモ','memo'],['要確認','pending'],['取消','deleted'],['登録日時','createdAt'],['理由','reason']];
var HIST_COLS = [['日時','at'],['操作した人','user'],['内容','type'],['対象ID','id'],['概要','summary'],['変更前','before'],['変更後','after']];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('クリーンモア経理管理スペース')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** 最初に1回だけ実行：シートを作ります */
function setup() {
  sheet_(SHEETS.cases, CASE_COLS);
  sheet_(SHEETS.rules, RULE_COLS);
  sheet_(SHEETS.history, HIST_COLS);
  var s = sheet_(SHEETS.settings, [['項目','key'],['値','value']]);
  if (s.getLastRow() < 2) s.appendRow(['cmStaff', JSON.stringify(['菅 良太'])]);
}

// ---------- 画面から呼ばれる関数 ----------
function apiLoad() {
  setup();
  return {
    cases: readAll_(SHEETS.cases, CASE_COLS),
    rules: readAll_(SHEETS.rules, RULE_COLS),
    history: readAll_(SHEETS.history, HIST_COLS).reverse().slice(0, 200),
    settings: readSettings_()
  };
}

function apiInitRules(defaults) {
  return withLock_(function () {
    if (readAll_(SHEETS.rules, RULE_COLS).length) return 'skip';
    var now = new Date().toISOString();
    defaults.forEach(function (r, i) {
      var x = JSON.parse(JSON.stringify(r)); x.id = 'r' + (i + 1); x.createdAt = now;
      upsert_(SHEETS.rules, RULE_COLS, x);
    });
    log_('ルール初期登録', '-', '基本ルール ' + defaults.length + '件', null, null);
    return 'ok';
  });
}

function apiSaveCase(c) {
  return withLock_(function () {
    var before = findById_(SHEETS.cases, CASE_COLS, c.id);
    c.updatedAt = new Date().toISOString();
    if (!c.createdAt) c.createdAt = c.updatedAt;
    upsert_(SHEETS.cases, CASE_COLS, c);
    log_(c.deleted ? '案件削除' : (before ? '案件編集' : '案件追加'), c.id, (c.date || '') + ' ' + (c.customer || ''), before, c);
    return c;
  });
}

function apiSaveRule(r) {
  return withLock_(function () {
    var before = findById_(SHEETS.rules, RULE_COLS, r.id);
    if (!r.createdAt) r.createdAt = new Date().toISOString();
    upsert_(SHEETS.rules, RULE_COLS, r);
    log_(before ? (r.deleted ? 'ルール取消' : 'ルール修正') : 'ルール追加', r.id,
      r.key + ' = ' + r.value + '（' + r.from + '施工分から）' + (r.memo ? ' ' + r.memo : ''), before, r);
    return r;
  });
}

function apiSaveSettings(s) {
  return withLock_(function () {
    var before = readSettings_();
    var sh = sheet_(SHEETS.settings, [['項目','key'],['値','value']]);
    Object.keys(s).forEach(function (k) {
      var vals = sh.getDataRange().getValues(), done = false;
      for (var i = 1; i < vals.length; i++) {
        if (vals[i][0] === k) { sh.getRange(i + 1, 2).setValue(JSON.stringify(s[k])); done = true; }
      }
      if (!done) sh.appendRow([k, JSON.stringify(s[k])]);
    });
    log_('設定変更', 'settings', JSON.stringify(s), before, s);
    return s;
  });
}

// ---------- 内部の道具 ----------
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function sheet_(name, cols) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.appendRow(cols.map(function (c) { return c[0] + '｜' + c[1]; }));
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, cols.length).setFontWeight('bold').setBackground('#e6f4f2');
    // 数字を勝手に日付などに変えないよう、すべて「書式なしテキスト」で保存
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
  } else {
    // あとから増えた項目があれば、右端に見出しを足します（既存のデータはそのまま）
    var have = header_(sh);
    cols.forEach(function (c) {
      if (have.indexOf(c[1]) < 0) {
        var col = sh.getLastColumn() + 1;
        sh.getRange(1, col).setValue(c[0] + '｜' + c[1]).setFontWeight('bold').setBackground('#e6f4f2');
        sh.getRange(1, col, sh.getMaxRows(), 1).setNumberFormat('@');
        have.push(c[1]);
      }
    });
  }
  return sh;
}

function header_(sh) {
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) {
    var p = String(h).split('｜'); return p[p.length - 1];
  });
}

// 文字で保存し、読むときに元の型（数字・はい/いいえ・空欄）に戻します。空欄＝未入力、0＝0円
function enc_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}
var NUM_KEYS = { sales:1, upsell:1, transport:1, parking:1, allowance:1, feeOverride:1, shareOverride:1, rewardOverride:1, value:1 };
var BOOL_KEYS = { chkReview:1, chkLine:1, chkInsta:1, deleted:1, pending:1 };
function dec_(k, v) {
  v = (v === null || v === undefined) ? '' : String(v);
  if (k === 'checklist') { try { return v ? JSON.parse(v) : {}; } catch (e) { return {}; } }
  if (BOOL_KEYS[k]) return v === 'TRUE' || v === 'true';
  if (NUM_KEYS[k]) return v === '' ? '' : Number(v);
  return v;
}

function readAll_(name, cols) {
  var sh = sheet_(name, cols);
  if (sh.getLastRow() < 2) return [];
  var keys = header_(sh);
  return sh.getRange(2, 1, sh.getLastRow() - 1, keys.length).getValues().map(function (row) {
    var o = {}; keys.forEach(function (k, i) { o[k] = dec_(k, row[i]); }); return o;
  });
}

function findById_(name, cols, id) {
  if (!id) return null;
  var all = readAll_(name, cols);
  for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
  return null;
}

function upsert_(name, cols, obj) {
  var sh = sheet_(name, cols);
  var keys = header_(sh);
  var row = keys.map(function (k) { return enc_(obj[k]); });
  var last = sh.getLastRow();
  if (last >= 2) {
    var ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === String(obj.id)) { sh.getRange(i + 2, 1, 1, row.length).setValues([row]); return; }
    }
  }
  sh.appendRow(row);
}

function log_(type, id, summary, before, after) {
  var sh = sheet_(SHEETS.history, HIST_COLS);
  var user = Session.getActiveUser().getEmail() || '不明';
  sh.appendRow([new Date().toISOString(), user, type, id, summary,
    before ? JSON.stringify(before) : '', after ? JSON.stringify(after) : '']);
}

function readSettings_() {
  var sh = sheet_(SHEETS.settings, [['項目','key'],['値','value']]);
  var out = { cmStaff: ['菅 良太'] };
  if (sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    try { out[r[0]] = JSON.parse(r[1]); } catch (e) {}
  });
  return out;
}
