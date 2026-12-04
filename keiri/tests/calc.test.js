// 計算ロジックのテスト（架空データ）。実行：node keiri/tests/calc.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const code = html.match(/<script id="calc-js">([\s\S]*?)<\/script>/)[1];
const ctx = { module: {} };
vm.runInNewContext(code, ctx);
const K = ctx.module.exports;

const rules = K.DEFAULT_RULES.map((r, i) => Object.assign({ id: 'r' + i, createdAt: '2026-01-01' }, r));
const settings = { cmStaff: ['菅 良太'] };
const CM = 'クリーンモア';
const base = { area: '九州', sekou: CM, moto: CM, staff: '菅　良太', transport: 0, parking: 0, allowance: 0 };
const calc = (c, rs = rules) => K.calcCase(Object.assign({}, base, c), rs, settings);

let n = 0;
function test(name, fn) { fn(); n++; console.log('✓ ' + name); }

test('ミツモア：2026/10/31施工は22%、11/1施工から25%', () => {
  const a = calc({ date: '2026-10-31', media: 'ミツモア', sales: 10000 });
  const b = calc({ date: '2026-11-01', media: 'ミツモア', sales: 10000 });
  assert.strictEqual(a.fee, 2200);
  assert.strictEqual(b.fee, 2500);
});

test('くらしのマーケット20%（菅さん以外の担当）、ホームページ0%、ユアマイスターは引かない', () => {
  assert.strictEqual(calc({ date: '2026-12-01', media: 'くらしのマーケット', staff: '', sales: 10000 }).fee, 2000);
  assert.strictEqual(calc({ date: '2026-12-01', media: 'ホームページ', sales: 10000 }).fee, 0);
  assert.strictEqual(calc({ date: '2026-12-01', media: 'ユアマイスター', sales: 6837 }).fee, 0);
});

test('報酬：スプレッドシート10月分と一致（16,000円・チェック2つ → 6,160円）', () => {
  const r = calc({ date: '2026-10-24', media: 'ユアマイスター', moto: 'エアコンクリーニングさわやか', sales: 16000, chkLine: true, chkInsta: true });
  assert.strictEqual(Math.round(r.reward), 6160);
});

test('報酬：スプレッドシート9月分と一致（3件合計 15,263円）', () => {
  const s = K.summarize([
    Object.assign({}, base, { id: 'a', date: '2026-09-04', customer: '架空A', media: 'おうちにプロ', moto: 'エアコンクリーニングさわやか', sales: 11500, chkLine: true, chkInsta: true }),
    Object.assign({}, base, { id: 'b', date: '2026-09-04', customer: '架空B', media: 'おうちにプロ', moto: 'エアコンクリーニングさわやか', sales: 11000, chkLine: true, chkInsta: true }),
    Object.assign({}, base, { id: 'c', date: '2026-09-11', customer: '架空C', media: 'ユアマイスター', moto: 'エアコンクリーニングさわやか', sales: 16000, chkReview: true, chkLine: true, chkInsta: true }),
  ], rules.concat([{ id: 'x', key: 'fee.おうちにプロ', value: 0, from: '2000-01-01' }]), settings, { month: '2026-09' });
  assert.strictEqual(s.reward, 15263);
});

test('報酬：手数料を引く前の売上が基準。3つ達成で売上の41.25%、0個で33%', () => {
  assert.strictEqual(calc({ date: '2026-12-01', media: 'ミツモア', sales: 10000, chkReview: true, chkLine: true, chkInsta: true }).reward, 4125);
  assert.strictEqual(Math.round(calc({ date: '2026-12-01', media: 'ミツモア', sales: 10000 }).reward), 3300);
});

test('報酬：ホームページ案件は60%、アップセルは100%', () => {
  assert.strictEqual(calc({ date: '2026-12-01', media: 'ホームページ', sales: 33800 }).reward, 20280);
  assert.strictEqual(calc({ date: '2026-12-01', media: 'ホームページ', sales: 13800, upsell: 3800 }).reward, 6000 + 3800);
});

test('報酬：ミツモアのアップセルは手数料を引いた残りを支給', () => {
  // 25,000円のうちアップセル4,000円・LINEのみ・12月（手数料25%）→ 21,000×55%×65% + 4,000×75%
  const r = calc({ date: '2026-12-01', media: 'ミツモア', sales: 25000, upsell: 4000, chkLine: true });
  assert.strictEqual(Math.round(r.reward), Math.round(21000 * 0.55 * 0.65 + 3000)); // 10,508円
});

test('宮崎くらしのマーケット：菅さん70%、手数料は菅さん負担、アップセル100%', () => {
  const r = calc({ date: '2026-12-01', media: 'くらしのマーケット', sales: 10000, upsell: 2000, chkLine: true });
  assert.strictEqual(r.fee, 0);
  assert.strictEqual(r.reward, 8000 * 0.7 + 2000);
  assert.strictEqual(r.cmIncome, 10000);
  assert.strictEqual(r.profit, 2400); // 売上の残り30%（アップセル除く）
});

test('報酬：スプレッドシートの金額を入れたらそちらを優先し、差を警告', () => {
  const r = calc({ date: '2026-12-01', media: 'ホームページ', sales: 10000, rewardOverride: 5000 });
  assert.strictEqual(r.reward, 5000);
  assert.ok(r.warnings.some(w => w.msg.includes('スプレッドシート')));
});

test('他社間：クリーンモア施工・他社案件元は売上の60%（手数料は案件元が負担）', () => {
  const r = calc({ date: '2026-12-15', media: 'ミツモア', moto: '笑がお吉日', sales: 10000 });
  assert.strictEqual(r.type, 'cm-sekou');
  assert.strictEqual(r.fee, 0);
  assert.strictEqual(r.cmIncome, 6000);
  assert.strictEqual(r.reward, 3300); // 報酬は売上全額が基準
});

test('手数料率が未登録の媒体でも、他社が案件元なら計算できる（手数料は案件元負担）', () => {
  const r = calc({ date: '2026-11-15', media: 'おうちにプロ', moto: 'ACY', sales: 10000 });
  assert.strictEqual(r.cmIncome, 6000);
});

test('他社間：クリーンモア案件元・他社施工は施工元へ60%を払い、手数料はクリーンモア負担', () => {
  const r = calc({ date: '2026-12-05', media: 'ミツモア', sekou: 'タスカル', staff: '他社スタッフ', sales: 10000 });
  assert.strictEqual(r.type, 'cm-moto');
  assert.strictEqual(r.fee, 2500);
  assert.strictEqual(r.partnerAmt, 6000); // 売上×60%
  assert.strictEqual(r.cmIncome, 1500); // 10000-2500-6000
  assert.strictEqual(r.reward, 0); // 他社スタッフには報酬を払わない
});

test('他社間：ユアマイスターは5:5、スタッフには売上の約4割', () => {
  const r = calc({ date: '2026-11-20', media: 'ユアマイスター', moto: '笑がお吉日', sales: 6837, chkReview: true, chkLine: true, chkInsta: true });
  assert.strictEqual(r.cmIncome, 3419);
  assert.strictEqual(Math.round(r.reward), Math.round(6837 * 0.4125));
});

test('ACY：クリーンモア施工のACY案件は手数料を引かずに売上の60%', () => {
  const r = calc({ date: '2026-12-02', media: 'ミツモア', moto: 'ACY', sales: 10000 });
  assert.strictEqual(r.cmIncome, 6000);
});

test('ACY：クリーンモア案件元・ACY施工なら、ACYが施工元60%', () => {
  const r = calc({ date: '2026-12-02', media: 'ミツモア', sekou: 'ACY', staff: 'ACYスタッフ', sales: 10000 });
  assert.strictEqual(r.partnerAmt, 6000);
  assert.strictEqual(r.cmIncome, 1500);
});

test('利益がマイナスの案件は警告', () => {
  const r = calc({ date: '2026-12-02', media: 'ミツモア', moto: 'ACY', sales: 10000, chkReview: true, chkLine: true, chkInsta: true, parking: 2000 });
  assert.strictEqual(r.profit, 6000 - 4125 - 2000);
  assert.strictEqual(r.warnings[0].lv, 'bad');
});

test('未入力と0円を区別する', () => {
  const blank = calc({ date: '2026-12-03', media: 'ミツモア', sales: '' });
  const zero = calc({ date: '2026-12-03', media: 'ホームページ', sales: 0 });
  assert.strictEqual(blank.sales, null);
  assert.ok(blank.profit == null); // 計算しない
  assert.ok(blank.warnings.some(w => w.msg.includes('未入力')));
  assert.strictEqual(zero.sales, 0);
  assert.strictEqual(zero.profit, 0);
});

test('手数料率が登録されていない媒体は推測せず「計算不可」', () => {
  const r = calc({ date: '2026-12-03', media: 'その他', sales: 10000 });
  assert.strictEqual(r.cmIncome, null);
  assert.ok(r.warnings.some(w => w.msg.includes('未登録')));
});

test('ルールを追加しても、開始日より前の月の計算は変わらない', () => {
  const c = { date: '2026-11-10', media: 'くらしのマーケット', staff: '', sales: 10000 };
  const before = calc(c).fee;
  const newRules = rules.concat([{ id: 'n', key: 'fee.くらしのマーケット', value: 0.3, from: '2027-01-01', createdAt: '2026-12-04' }]);
  assert.strictEqual(calc(c, newRules).fee, before);
  assert.strictEqual(calc({ date: '2027-01-05', media: 'くらしのマーケット', staff: '', sales: 10000 }, newRules).fee, 3000);
});

test('二重計上の疑い（同じ日・お客様・金額）を警告', () => {
  const c = Object.assign({}, base, { date: '2026-12-01', customer: '重複テスト', media: 'ホームページ', sales: 5000 });
  const s = K.summarize([Object.assign({ id: '1' }, c), Object.assign({ id: '2' }, c)], rules, settings, { month: '2026-12' });
  assert.ok(s.rows.every(x => x.r.warnings.some(w => w.msg.includes('二重計上'))));
});

test('月次集計：店舗・媒体の絞り込み', () => {
  const cs = [
    Object.assign({}, base, { id: '1', date: '2026-12-01', customer: 'あ', media: 'ホームページ', sales: 1000 }),
    Object.assign({}, base, { id: '2', date: '2026-12-02', customer: 'い', media: 'くらしのマーケット', sales: 2000 }),
    Object.assign({}, base, { id: '3', date: '2026-12-02', customer: 'う', media: 'ミツモア', sekou: 'ACY', staff: 'x', sales: 4000 }),
    Object.assign({}, base, { id: '4', date: '2026-11-30', customer: 'え', media: 'ホームページ', sales: 8000 }),
  ];
  assert.strictEqual(K.summarize(cs, rules, settings, { month: '2026-12' }).sales, 7000);
  assert.strictEqual(K.summarize(cs, rules, settings, { month: '2026-12', media: 'ホームページ' }).sales, 1000);
  assert.strictEqual(K.summarize(cs, rules, settings, { month: '2026-12', store: 'ACY' }).sales, 4000);
});

test('受け取った人：現金はスタッフ、九州のくらしのマーケットは菅さんの口座', () => {
  assert.strictEqual(K.receiver(Object.assign({}, base, { payment: '現金', media: 'ミツモア' }), settings), 'スタッフ（現金）');
  assert.strictEqual(K.receiver(Object.assign({}, base, { payment: 'クレジットカード', media: 'くらしのマーケット' }), settings), 'スタッフ口座');
  assert.strictEqual(K.receiver(Object.assign({}, base, { payment: 'クレジットカード', media: 'ミツモア' }), settings), 'クリーンモア');
});

test('長崎：おうちにプロ25%、代表（本部）担当なので報酬なし・警告なし', () => {
  const r = calc({ date: '2026-12-03', area: '長崎', media: 'おうちにプロ', sales: 12000, staff: '代表（本部）' });
  assert.strictEqual(r.fee, 3000);
  assert.strictEqual(r.reward, 0);
  assert.strictEqual(r.profit, 9000);
  assert.ok(!r.warnings.some(w => w.msg.includes('報酬対象')));
  assert.strictEqual(K.receiver({ area: '長崎', sekou: CM, moto: CM, payment: '現金', staff: '代表（本部）' }, settings), CM);
});

test('長崎のユアマイスター（業務委託料）は手数料なしでそのまま実入り', () => {
  const r = calc({ date: '2026-12-03', area: '長崎', media: 'ユアマイスター', sales: 9000, staff: '代表（本部）' });
  assert.strictEqual(r.cmIncome, 9000);
});

test('宮崎・長崎はクリーンモア、それ以外の地域は「ありがとう」に分けて集計', () => {
  const cs = [
    Object.assign({}, base, { id: '1', date: '2026-12-01', area: '宮崎', customer: 'あ', media: 'ホームページ', sales: 1000 }),
    Object.assign({}, base, { id: '2', date: '2026-12-01', area: '長崎', customer: 'い', media: 'ホームページ', sales: 2000, staff: '代表（本部）' }),
    Object.assign({}, base, { id: '3', date: '2026-12-02', area: '関東', customer: 'う', media: 'ミツモア', sekou: 'ACY', moto: 'ありがとう', staff: 'x', sales: 10000 }),
  ];
  assert.strictEqual(K.summarize(cs, rules, settings, { month: '2026-12', biz: CM }).sales, 3000);
  const ar = K.summarize(cs, rules, settings, { month: '2026-12', biz: 'ありがとう' });
  assert.strictEqual(ar.sales, 10000);
  assert.strictEqual(ar.rows[0].r.type, 'cm-moto'); // ありがとうが案件元、ACYが施工元60%
  assert.strictEqual(ar.rows[0].r.cmIncome, 10000 - 2500 - 6000);
});

test('他社間請求：現金10,000円（CMが施工元）→ 請求6,000円・預かり金10,000円・差額4,000円をCMが払う（マニュアル例の正しい計算）', () => {
  const cs = [Object.assign({}, base, { id: 'x1', date: '2026-08-15', area: '宮崎', customer: '田中', sekou: CM, moto: 'ACY', media: 'ミツモア', payment: '現金', sales: 10000 })];
  const g = K.interBill(cs, rules, settings, '2026-08', CM)[0];
  assert.strictEqual(g.partner, 'ACY');
  assert.strictEqual(g.out.C[0].amount, 6000);
  assert.strictEqual(g.out.total, 6000);
  assert.strictEqual(g.out.cash, 10000);
  assert.strictEqual(g.net, -4000);
});

test('他社間請求：A（ユアマ5:5）・B（カード6:4）・C（現金）に分かれ、両方向の差額で精算（事業を手で同じにした場合）', () => {
  const cs = [
    Object.assign({}, base, { id: 'a', date: '2026-10-02', customer: 'A1', sekou: CM, moto: 'ACY', media: 'ユアマイスター', payment: 'クレジットカード', sales: 16200 }),
    Object.assign({}, base, { id: 'b', date: '2026-10-03', customer: 'B1', sekou: CM, moto: 'ACY', media: 'ミツモア', payment: 'クレジットカード', sales: 14000 }),
    Object.assign({}, base, { id: 'c', date: '2026-10-04', customer: 'C1', sekou: CM, moto: 'ACY', media: 'ミツモア', payment: '現金', sales: 18500 }),
    Object.assign({}, base, { id: 'd', date: '2026-10-05', customer: 'D1', sekou: 'ACY', moto: CM, biz: CM, media: 'ミツモア', payment: 'クレジットカード', sales: 12000, staff: 'x' }),
    Object.assign({}, base, { id: 'e', date: '2026-10-06', customer: 'E1', sekou: 'ACY', moto: CM, biz: CM, media: 'ミツモア', payment: '現金', sales: 5000, staff: 'x' }),
    Object.assign({}, base, { id: 'f', date: '2026-10-07', customer: 'F1', sekou: CM, moto: 'ACY', media: 'ミツモア', payment: '', sales: 9000 }),
  ];
  const g = K.interBill(cs, rules, settings, '2026-10', CM)[0];
  assert.strictEqual(g.out.A[0].amount, 8100);
  assert.strictEqual(g.out.B[0].amount, 8400);
  assert.strictEqual(g.out.C[0].amount, 11100);
  assert.strictEqual(g.out.total, 27600); // ACY 10月の請求額と同じ組み立て
  assert.strictEqual(g['in'].B[0].amount, 7200);
  assert.strictEqual(g['in'].C[0].amount, 3000);
  assert.strictEqual(g['in'].total, 10200);
  assert.strictEqual(g.problems.length, 1); // 決済方法が未入力のものは推測で入れない
  // 受け取る 27,600 + ACYの預かり現金 5,000 ／ 払う 10,200 + CMの預かり現金 18,500
  assert.strictEqual(g.net, 27600 + 5000 - 10200 - 18500);
});

test('他社間請求：スプシと同じく1件ごとに丸めず合計で円にする（ユアマ6,837円×2件→6,837円）', () => {
  const mk = (id, d) => Object.assign({}, base, { id, date: d, customer: id, sekou: CM, moto: '笑がお吉日', media: 'ユアマイスター', payment: 'クレジットカード', sales: 6837 });
  const g = K.interBill([mk('p', '2026-11-01'), mk('q', '2026-11-02')], rules, settings, '2026-11', CM)[0];
  assert.strictEqual(g.out.total, 6837);
  assert.strictEqual(g.out.A[0].area, '九州');
});

test('他社に振った案件は、宮崎のクリーンモア案件でも「ありがとう」（11/28 高山様の例）', () => {
  assert.strictEqual(K.bizOf({ area: '九州', sekou: 'ACY', moto: CM }), 'ありがとう');
  assert.strictEqual(K.bizOf({ area: '宮崎', sekou: CM, moto: 'ACY' }), CM); // 他社の案件をクリーンモアが施工 → クリーンモア
  assert.strictEqual(K.bizOf({ area: '長崎', sekou: CM, moto: CM }), CM);
  assert.strictEqual(K.bizOf({ area: '関東', sekou: 'ACY', moto: CM }), 'ありがとう');
});

test('他社に振った案件（事業は自動）は「ありがとう」の他社間請求に入る', () => {
  const cs = [Object.assign({}, base, { id: 'z', date: '2026-11-28', area: '九州', customer: '高山', sekou: 'ACY', moto: CM, media: 'ミツモア', payment: '現金', sales: 9500, staff: 'x' })];
  const g = K.interBill(cs, rules, settings, '2026-11', '')[0];
  assert.strictEqual(g.biz, 'ありがとう');
  assert.strictEqual(g['in'].C[0].amount, 5700);
  assert.strictEqual(K.interBill(cs, rules, settings, '2026-11', CM).length, 0);
});

console.log('\nすべて成功：' + n + '件');
