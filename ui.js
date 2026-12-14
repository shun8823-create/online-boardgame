'use strict';
/* ===== UI ===== */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let screen = 'cards';
const MOB = () => window.matchMedia && window.matchMedia('(max-width:700px)').matches;
const PCV = () => !MOB() && window.innerWidth > 1000; // パソコン表示（操作を減らす専用UI）
let ONL = null, LOB = null;
const VW = () => (ONL ? ONL.me : G.active);
let userDecks = [];
/* ===== 保存層 Store（localStorage の薄い包み。失敗を検知して警告し、同一セッション内はメモリにも保持する） ===== */
/* プレイヤー名：ブラウザ保存（localStorage）。デッキ・戦績・セーブデータとは別のキーで保存する */
const PNAME_KEY = 'bg_playerName_v1', PNAME_MAX = 12;
const cleanName = s => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, PNAME_MAX).trim();
const playerName = () => { try { return cleanName(Store.get(PNAME_KEY)); } catch (e) { return ''; } };
const Store = (() => {
  const mem = {}; let failed = false, warned = false;
  const warn = () => { failed = true; if (warned) return; warned = true; try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('⚠ ブラウザへの保存に失敗しました（容量不足・プライベートモード等）。このままだと閉じるとデータが消えます。「バックアップ」で書き出してください。'); } catch (e) { } };
  return {
    get(k) { if (k in mem) return mem[k]; try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); delete mem[k]; return true; } catch (e) { mem[k] = v; warn(); return false; } },
    remove(k) { delete mem[k]; try { localStorage.removeItem(k); return true; } catch (e) { return false; } },
    getJSON(k, def) { try { const v = this.get(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    setJSON(k, o) { return this.set(k, JSON.stringify(o)); },
    keys(prefix) { const r = new Set(Object.keys(mem)); try { for (let i = 0; i < localStorage.length; i++) r.add(localStorage.key(i)); } catch (e) { } return [...r].filter(k => !prefix || k.startsWith(prefix)); },
    failed: () => failed,
    available() { try { const k = '__bg_probe'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return true; } catch (e) { return false; } },
  };
})();
try { userDecks = JSON.parse(Store.get('bgDecks_v1') || '[]'); } catch (e) { }
const saveDecks = () => { Store.set('bgDecks_v1', JSON.stringify(userDecks)); };
const allDecks = () => PRESETS.concat(userDecks);
/* デッキの種類：マイデッキ＝所持中のカードだけで組んだデッキ／フリーデッキ＝所持状況に関係なく作れるデッキ。
   保存済みデッキの kind が 'free' ならフリー。それ以外（未設定の旧デッキ・標準デッキを含む）は、中身が全て所持中ならマイ、そうでなければフリー */
const ownedNow = id => (typeof begOwned === 'function' ? begOwned(id) : true);
const unownedIn = list => Object.keys(list || {}).filter(k => list[k] > 0 && !ownedNow(k)).sort(cardSort);
const deckKind = d => (d && d.kind !== 'free' && !unownedIn(d.list).length ? 'my' : 'free');
const kindTag = d => (deckKind(d) === 'my' ? 'マイ' : 'フリー');
const deckUsable = d => !(typeof begDeckLocked === 'function' && begDeckLocked(d.id));   // クエストで開放されるまで使えないデッキ（ゴブリンデッキ＝S3クリアで開放）
const usableDecks = () => allDecks().filter(deckUsable);
const decksForRule = rule => (rule === 'my' ? allDecks().filter(d => deckKind(d) === 'my') : usableDecks());   // フリーデッキルールはマイデッキも使える
const RULE_NAME = { free: 'フリーデッキルール', my: 'マイデッキルール' };
const CARD_IDS = Object.keys(CARDS).filter(k => k !== 'avatar');
const DECK_IDS = CARD_IDS.filter(k => !CARDS[k].token);
const RACES = [...new Set(CARD_IDS.map(k => CARDS[k].race).filter(Boolean))];
const KIND_ORDER = { char: 0, spell: 1, item: 2, tech: 3, curse: 4 };
const F = { kind: 'all', rank: 'all', race: 'all', attr: 'all', q: '', own: 'all', view: (() => { try { return localStorage.getItem('bg_cardView_v1') === 'sm' ? 'sm' : 'full'; } catch (e) { return 'full'; } })() };
const B = { id: null, name: '新しいデッキ', kind: 'my', list: {}, F: { kind: 'all', rank: 'all', race: 'all', attr: 'all', q: '', own: 'all' } };
const PREP = { a: 'p_oudo', b: 'p_gob', me: 'p_oudo', ai: 'p_gob', seat: 0 };
const STATUS_ICON = { burn: '🔥', chill: '❄', frost: '🧊', poison: '☠', venom: '☠☠', petrify: '🪨', paralyze: '⚡' };
const STATUS_DESC = { paralyze: 'まひ：1ターンにSCを1つしか使えない（2回行動でも2回目の行動はできない）', burn: 'やけど：回復効果のLP増加が750減る', chill: 'しもやけ：回復効果のLP増加が500減る', frost: '凍傷：回復効果のLP増加が1000減り、LPが2000下がる（ターン終了時に回復しない）', poison: '毒：LP-500・SC-1（ターン終了時に回復しない）。重ねがけするごとに、LPの減少値が500ずつ増える（2重でLP-1000、3重でLP-1500…）。SCの減少値は変わらない（SC-1のまま）', venom: '猛毒：LP-1500・SC-2（ターン終了時に回復しない）', petrify: '石化：SC・SpCを消費する行動や効果を使えない' };

// カードの並び順（カード一覧・デッキ構築・デッキ表示で共通）：種類 → ランク → 名前。
// 天使（ランク外）はランク3の次にAC（天使コスト）の小さい順。さらに下記の「並びの調整」を適用する。
const ORDER_MOVES = [   // [動かすカード, 'after'|'before', 基準カード]（記載順に適用）
  ['killerTiger', 'after', 'blackWolf'], ['sahagin', 'before', 'merfolk'], ['hobGob', 'after', 'normalGob'], ['gobWiz', 'after', 'hobGob'],
  ['vetRanger', 'after', 'rookieMage'], ['vetAdv', 'after', 'vetRanger'], ['vetMage', 'after', 'vetAdv'], ['fightSpirit', 'after', 'fairyDance'], ['recon', 'before', 'fairyDance']];
let _cardPos = null;
function cardPos() {
  if (_cardPos) return _cardPos;
  const rk = c => c.angel ? 3.5 : c.rank;
  const base = (a, b) => { const A = CARDS[a], Bc = CARDS[b]; return KIND_ORDER[A.kind] - KIND_ORDER[Bc.kind] || rk(A) - rk(Bc) || (A.angel && Bc.angel ? (A.ac || 0) - (Bc.ac || 0) : 0) || A.name.localeCompare(Bc.name, 'ja'); };
  const arr = Object.keys(CARDS).sort(base);
  ORDER_MOVES.forEach(([x, w, y]) => { const xi = arr.indexOf(x), yi0 = arr.indexOf(y); if (xi < 0 || yi0 < 0) return; arr.splice(xi, 1); const yi = arr.indexOf(y); arr.splice(w === 'after' ? yi + 1 : yi, 0, x); });
  _cardPos = {}; arr.forEach((k, i) => _cardPos[k] = i); return _cardPos;
}
function cardSort(a, b) { const P = cardPos(); return P[a] - P[b]; }
function filterIds(f, deck) {
  return (deck ? DECK_IDS : CARD_IDS).filter(id => {
    const c = CARDS[id];
    if (f.kind !== 'all' && c.kind !== f.kind) return false;
    if (f.rank !== 'all' && String(c.rank) !== f.rank) return false;
    if (f.race !== 'all' && c.race !== f.race) return false;
    if (f.own === 'own' && typeof begOwned === 'function' && !begOwned(id)) return false;   // 所持中（クエストで開放済み）のみ
    if (f.attr && f.attr !== 'all' && !cardAttrs(id).includes(f.attr)) return false;
    if (f.q && !(c.name + c.txt.join('') + (c.cond || '') + (c.cat || '') + (c.race || '') + cardAttrs(id).join('') + '属性').includes(f.q)) return false;
    return true;
  }).sort(cardSort);
}
/* 「」つきの効果（キーワード能力）：カード面には名前だけを出し、タップで詳しい解説を見られる */
const KEYWORDS = ['庇護', '生贄', '狂乱', '魔法耐性', '超魔法耐性', '焼却', '飛翔', '再生', '超再生', '潜伏', '弓使い', '警戒', '月光', '投擲', '超範囲', 'カウンター', 'スペルドロー', 'スペルコレクト', 'ハンティング', 'アサシン', 'ふいうち', '装甲値', '剣士', '光属性', '水棲', 'エレメンタルコレクト', 'ヒール', 'キュア・ディジーズ', 'ホーリーメール', '魔法耐性2', 'エンジェル', 'エンジェルカウント', 'エンジェルポイント'];
function kwOf(t) {
  const r = /^([^：（]{1,10})(（[^）]*）)?：/.exec(t);
  return r && KEYWORDS.includes(r[1]) ? r[1] + (r[2] || '') : null;
}
function showStatus(k) {
  if (!STATUS_DESC[k]) return;
  let el = document.getElementById('kwpop'); if (!el) { el = document.createElement('div'); el.id = 'kwpop'; document.body.appendChild(el); }
  const d = STATUS_DESC[k], i = d.indexOf('：');
  el.innerHTML = `<div class="kwbox"><div class="kwt">${STATUS_ICON[k]} 状態異常「${esc(STATUS_NAME[k])}」</div><div class="kwd">${esc(i >= 0 ? d.slice(i + 1) : d)}</div><div class="note">（どこかをタップして閉じる）</div></div>`;
  el.style.display = 'flex'; el.onclick = () => { el.style.display = 'none'; };
}
function showKeyword(ref) {
  const [cid, i] = ref.split('|'), t = CARDS[cid] && CARDS[cid].txt[+i]; if (!t) return;
  const k = kwOf(t), body = t.slice(t.indexOf('：') + 1);
  let el = document.getElementById('kwpop'); if (!el) { el = document.createElement('div'); el.id = 'kwpop'; document.body.appendChild(el); }
  el.innerHTML = `<div class="kwbox"><div class="kwt">「${esc(k)}」</div><div class="kwd">${esc(body)}</div><div class="note">${esc(CARDS[cid].name)}　（どこかをタップして閉じる）</div></div>`;
  el.style.display = 'flex'; el.onclick = () => { el.style.display = 'none'; };
}
const ST_WORDS = { 'やけど': 'burn', 'しもやけ': 'chill', '凍傷': 'frost', '猛毒': 'venom', '毒': 'poison', '石化': 'petrify', 'まひ': 'paralyze' };
const stTxt = s => s.replace(/「(やけど|しもやけ|凍傷|猛毒|毒|石化|まひ)」/g, (m, w) => `<button type="button" class="kw stk" data-st="${ST_WORDS[w]}">「${w}」</button>`);
const GLOSS_WORDS = ['超魔法耐性', '魔法耐性', '焼却', '剣士', '解呪'];
const inlKw = s => s.replace(/「([^」<]{1,12})」/g, (m, w) => (!(w in ST_WORDS) && (GLOSS_WORDS.includes(w) || (KEYWORDS.includes(w) && glossBody(w).length)) ? `<button type="button" class="kw stk" data-kg="${w}">「${w}」</button>` : m)).replace(/光属性/g, '<button type="button" class="kw stk" data-kg="光属性">光属性</button>');
function glossBody(k) { // 説明が書いてある最初のカードから「k：…」の行を集める
  if (k === '解呪') return [CURSE_DESC];
  for (const id in CARDS) { const ls = CARDS[id].txt.filter(t => t.startsWith(k + '：') || t.startsWith(k + '（')).map(t => t.slice(t.indexOf('：') + 1)); if (ls.length) return ls; }
  return [];
}
function showGloss(k) {
  const ls = glossBody(k); if (!ls.length) return;
  let el = document.getElementById('kwpop'); if (!el) { el = document.createElement('div'); el.id = 'kwpop'; document.body.appendChild(el); }
  el.innerHTML = `<div class="kwbox"><div class="kwt">「${esc(k)}」</div>${ls.map(l => `<div class="kwd">${esc(l)}</div>`).join('')}<div class="note">（どこかをタップして閉じる）</div></div>`;
  el.style.display = 'flex'; el.onclick = () => { el.style.display = 'none'; };
}
const chipH = (cls, label, v) => `<span class="chip ${cls}">${label} ${v}</span>`;
function cardHTML(cid, o = {}) {
  const c = CARDS[cid];
  let type = c.kind === 'char' || c.kind === 'avatar' ? `${c.cat}／${c.race || '—'}${c.kind === 'char' && charAttrs(cid).length ? '／' + charAttrs(cid).join('・') + '属性' : ''}` : c.kind === 'spell' ? `スペル${c.equip ? '／装備魔法' : ''}${c.attr ? '／' + c.attr + '属性' : ''}${c.wide ? '／超範囲' : ''}` : c.kind === 'item' ? (c.weapon ? 'アイテム（武器）' : 'アイテム') : (c.kind === 'curse' ? '呪い' : c.token ? 'テクニック（奥義）' : 'テクニック');
  let stats = '';
  if (c.kind === 'char' || c.kind === 'avatar') stats = chipH('lp', 'LP', c.lp) + chipH('op', 'OP', c.op) + chipH('dp', 'DP', c.dp) + chipH('sc', 'SC', c.sc) + chipH('spc', 'SpC', c.spc) + (c.rspc ? chipH('spc', '耐性SpC', c.rspc) : '');
  else if (c.cost) stats = chipH('cost', c.kind === 'curse' ? '解呪' : '消費', c.cost);
  if (c.kind === 'item' && c.sell != null) stats += chipH('sell', '売値', c.sell === 0 && !c.noSell ? 0 : c.sell);
  let text = '';
  if (c.cond) text += `<div class="c-cond"><b>発動条件</b> ${esc(c.cond)}</div>`;
  text += c.txt.map((t, i) => { const k = kwOf(t); if (k && c.txt.some((u, j) => j !== i && !kwOf(u) && u.includes('「' + k + '」'))) return ''; /* 本文中の同じ語（闘争心の「ハンティング」・レッドドラゴンブレスの「焼却」）から説明が開けるので、後ろの重複した欄は出さない */ return k ? `<p class="kwp"><button type="button" class="kw" data-kw="${cid}|${i}">「${esc(k)}」</button></p>` : `<p>${inlKw(stTxt(esc(t)))}</p>`; }).join('');
  const attrs = (o.uid ? ` data-uid="${o.uid}"` : '');
  return `<div class="card ${c.angel ? 'rankA' : 'rank' + c.rank} k-${c.kind} ${o.cls || ''}" data-card="${cid}"${attrs}><div class="c-head"><span class="c-name">${esc(c.name)}</span><span class="c-rank">${c.angel ? 'AC' + c.ac : 'R' + c.rank}</span></div><div class="c-art${artImgUrl(cid) ? ' img' : ''}">${artSVG(cid)}</div><div class="c-type">${esc(type)}</div><div class="c-text">${text}</div><div class="c-stats">${stats}</div></div>`;
}
const ATTRS = ['火', '水', '風', '土', '雷', '雪', '光', '闇'].filter(a => CARD_IDS.some(id => cardAttrs(id).includes(a))).concat([...new Set(CARD_IDS.flatMap(id => cardAttrs(id)))].filter(a => !['火', '水', '風', '土', '雷', '雪', '光', '闇'].includes(a)));
function filterBar(f, scope, lockOwn) {
  const sel = (key, opts) => `<select data-sel="${scope}.${key}">${opts.map(([v, l]) => `<option value="${v}" ${f[key] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  return `<div class="bar">${sel('kind', [['all', 'すべての種類'], ['char', 'キャラクター'], ['spell', 'スペル'], ['item', 'アイテム'], ['tech', 'テクニック'], ['curse', '呪い']])}${sel('rank', [['all', 'すべてのランク'], ['1', 'ランク1'], ['2', 'ランク2'], ['3', 'ランク3']])}${sel('race', [['all', 'すべての種族'], ...RACES.map(r => [r, r])])}${sel('attr', [['all', 'すべての属性'], ...ATTRS.map(a => [a, a + '属性'])])}${lockOwn ? '<select disabled title="マイデッキは所持中のカードだけで組みます"><option>所持中のカードのみ</option></select>' : sel('own', [['all', 'すべてのカード'], ['own', '所持中のカードのみ']])}<input type="search" placeholder="名前・能力で検索" value="${esc(f.q)}" data-in="${scope}.q"></div>`;
}


/* 簡略表示（手札・デッキ構築・一覧など）のカードの縦幅を、全カードのうち最も縦に長いものに揃える。横幅（190px）は共通 */
function fitSmallCards() {
  try {
    const box = document.createElement('div'); box.className = 'smmeasure';
    box.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;pointer-events:none';
    box.innerHTML = Object.keys(CARDS).map(cid => cardHTML(cid, { cls: 'sm' })).join('');
    document.body.appendChild(box);
    let mx = 0; box.querySelectorAll('.card.sm').forEach(n => { mx = Math.max(mx, n.offsetHeight); });
    box.remove();
    if (mx > 0) document.documentElement.style.setProperty('--smh', mx + 'px');
  } catch (e) { }
}
window.addEventListener('load', () => { fitSmallCards(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitSmallCards); });
/* ---------- 画面1: カード一覧 ---------- */
function renderCards() {
  $('#app').innerHTML = `<h2>カード一覧</h2><p class="note">カードをクリックで詳細。長押し（右クリック）でも全体を表示できます。能力・ステータスは各カードに記載。「」つきの効果はタップで詳しい解説が見られます。</p>${filterBar(F, 'F')}<div class="bar"><span class="seg" role="group" aria-label="表示"><button class="btn sm${F.view === 'sm' ? ' main' : ''}" data-act="cardView" data-v="sm" aria-pressed="${F.view === 'sm'}">縮小版</button><button class="btn sm${F.view === 'sm' ? '' : ' main'}" data-act="cardView" data-v="full" aria-pressed="${F.view !== 'sm'}">全体版</button></span><span class="note" id="ownnote"></span></div><div class="grid" id="grid"></div>`;
  fillGrid();
}
function fillGrid() {
  const ids = filterIds(F);
  { const n = $('#ownnote'); if (n) n.textContent = ids.length + '枚を表示'; }
  $('#grid').innerHTML = ids.length ? ids.map(id => `<div class="gcard" data-act="detail" data-card="${id}">${cardHTML(id, { cls: F.view === 'sm' ? 'sm' : 'full' })}</div>`).join('') : '<p class="note">該当するカードがありません</p>';
}

/* ---------- 画面2: デッキ構築 ---------- */
function loadDeck(id) {
  const d = allDecks().find(d => d.id === id);
  if (d) { B.id = d.preset ? null : d.id; B.name = d.preset ? d.name + '（コピー）' : d.name; B.list = { ...d.list }; B.src = d.id; B.kind = d.kind === 'free' ? 'free' : deckKind(d); if (B.kind === 'my') B.F.own = 'own'; }
}
function renderBuilder() {
  const v = validateDeck(B.list);
  if (B.kind === 'my') { const u = unownedIn(B.list); if (u.length) v.err.push('マイデッキに、所持していないカードが入っています：' + u.map(k => CARDS[k].name).join('、')); }
  const ids = Object.keys(B.list).filter(k => B.list[k] > 0).sort(cardSort);
  $('#app').innerHTML = `<h2>デッキ構築</h2>
  <div class="bar"><select data-sel="loadDeck"><option value="">— 保存済みデッキを読み込む —</option>${usableDecks().map(d => `<option value="${d.id}">${esc(d.name)}${d.preset ? '（標準）' : ''}［${kindTag(d)}］</option>`).join('')}</select>
  <span class="seg" role="group" aria-label="デッキの種類"><button class="btn sm${B.kind === 'my' ? ' main' : ''}" data-act="deckKind" data-v="my" aria-pressed="${B.kind === 'my'}" ${deckLocked() ? 'disabled' : ''}>マイデッキ</button><button class="btn sm${B.kind === 'my' ? '' : ' main'}" data-act="deckKind" data-v="free" aria-pressed="${B.kind !== 'my'}" ${deckLocked() ? 'disabled' : ''}>フリーデッキ</button></span>
  <button class="btn" data-act="newDeck" ${deckLocked() ? 'disabled' : ''}>新規</button><button class="btn" data-act="dupDeck" ${deckLocked() ? 'disabled' : ''}>複製</button><button class="btn danger" data-act="delDeck" ${B.id && !deckLocked() ? '' : 'disabled'}>削除</button></div>${deckLocked() ? '<div class="note warn">対戦中のため、デッキの作成・保存・削除はできません（対戦を終えると使えます）。</div>' : ''}
  <div class="builder"><div><div class="minibar mob-only"><b class="${deckSize(B.list) === 30 && !v.err.length ? 'ok' : 'err'}">${deckSize(B.list)}/30枚${v.err.length ? '　✖' + v.err.length : ''}</b><span class="note">R1:${v.r[0]} R2:${v.r[1]} R3:${v.r[2]}</span><button class="btn sm" data-act="goDeck">デッキ確認・保存 ↓</button></div><h3>カードプール</h3>${filterBar(B.F, 'BF', B.kind === 'my')}<p class="note">タップで1枚追加。「−」で削除。長押しで効果の全体表示。</p><div class="grid" id="pool"></div></div>
  <div><div class="panel sticky" id="deckpanel"><button class="btn sm mob-only" data-act="goPool" style="margin-bottom:6px">↑ カードを追加する</button><input type="text" id="dname" value="${esc(B.name)}" style="width:100%;margin-bottom:8px" placeholder="デッキ名">
  <div class="bar"><button class="btn main" data-act="saveDeck" ${deckLocked() ? 'disabled' : ''}>保存</button><button class="btn" data-act="saveAs" ${deckLocked() ? 'disabled' : ''}>名前を付けて保存</button><button class="btn danger" data-act="delDeck" ${B.id && !deckLocked() ? '' : 'disabled'}>削除</button></div>
  <div class="pinfo"><b class="${v.r[0] + v.r[1] + v.r[2] === 30 ? 'ok' : 'err'}">${deckSize(B.list)} / 30枚</b><span class="note">R1:${v.r[0]}　R2:${v.r[1]}　R3:${v.r[2]}</span></div>
  ${v.err.map(e => `<div class="err">✖ ${esc(e)}</div>`).join('')}${v.warn.map(e => `<div class="warn">⚠ ${esc(e)}</div>`).join('')}${!v.err.length ? '<div class="ok">✔ 構築ルールに違反していません</div>' : ''}
  <div style="max-height:52vh;overflow:auto;margin-top:8px">${ids.map(id => `<div class="drow" data-card="${id}"><span class="r">R${CARDS[id].rank}</span><span class="n">${esc(CARDS[id].name)}</span><b>×${B.list[id]}</b><button class="btn sm" data-act="dec" data-id="${id}">−</button><button class="btn sm" data-act="inc" data-id="${id}">＋</button></div>`).join('') || '<p class="note">カードを追加してください</p>'}</div></div></div></div>`;
  fillPool();
}
function fillPool() {
  const ids = filterIds(B.kind === 'my' ? { ...B.F, own: 'own' } : B.F, true);
  $('#pool').innerHTML = ids.map(id => { const n = B.list[id] || 0; return `<div class="gcard" data-act="inc" data-id="${id}" data-card="${id}">${n ? `<span class="cnt">×${n}</span>` : ''}${cardHTML(id, { cls: 'sm' })}</div>`; }).join('');
}
function saveDeckAs(asNew) {
  const name = ($('#dname').value || '').trim() || '名無しデッキ'; B.name = name;
  if (B.kind === 'my') { const u = unownedIn(B.list); if (u.length) return UI.toast('マイデッキには、所持していないカードを入れられません（' + u.map(k => CARDS[k].name).join('、') + '）。フリーデッキとして保存するか、カードを外してください'); }
  if (!asNew && B.id) { const d = userDecks.find(d => d.id === B.id); if (d) { d.name = name; d.list = { ...B.list }; d.kind = B.kind; saveDecks(); UI.toast('保存しました'); renderBuilder(); return; } }
  const d = { id: 'u' + Date.now(), name, kind: B.kind, list: { ...B.list } }; userDecks.push(d); B.id = d.id; saveDecks(); UI.toast('「' + name + '」を保存しました'); renderBuilder();
}

/* ---------- 画面3: 対戦（ソロプレイ／マルチプレイ） ----------
   画面名 'prep' は内部名のまま（既存の呼び出しを壊さないため）。メニュー：ソロプレイ ／ マルチプレイ（同じ端末で対戦・オンライン対戦＝ランダムマッチ／ルームマッチ） */
const PMENU = { sec: 'solo', ol: 'room', rule: 'free' };   // rule：マルチプレイのルール（free＝フリーデッキを使える／my＝マイデッキしか使えない）
const pmenuForced = () => {   // 部屋に入っている間・探している間は、その画面から動かせない
  if (typeof LOB !== 'undefined' && LOB) return LOB.matched ? 'random' : 'room';
  if (typeof QM !== 'undefined' && QM.st !== 'idle') return 'random';
  return null;
};
function pmenuSet(k, v) {
  const f = pmenuForced();
  if (k === 'rule' && f) { UI.toast('部屋に入っている間・相手を探している間は、ルールを変えられません。先に「部屋を出る」または「キャンセル」を押してください'); return; }
  if (f && !(k === 'sec' && v === 'multi') && !(k === 'ol' && v === f)) { UI.toast('部屋に入っている間・相手を探している間は、切り替えられません。先に「部屋を出る」または「キャンセル」を押してください'); return; }
  if (k === 'sec') PMENU.sec = v === 'multi' ? 'multi' : 'solo'; else if (k === 'ol') PMENU.ol = v === 'random' ? 'random' : 'room'; else if (k === 'rule') PMENU.rule = v === 'my' ? 'my' : 'free';
  renderPrep();
}
function renderPrep() {
  const rd = decksForRule(PMENU.rule);   // マルチプレイで選べるデッキ（フリーデッキルール＝すべて／マイデッキルール＝マイデッキのみ）
  if (!rd.some(d => d.id === PREP.a)) PREP.a = rd[0].id;
  if (!rd.some(d => d.id === PREP.b)) PREP.b = rd[0].id;
  if (!deckUsable(allDecks().find(d => d.id === PREP.me) || {})) PREP.me = usableDecks()[0].id;   // 未開放のデッキが選ばれていたら、使えるデッキに戻す
  const opt = (cur, list) => (list || allDecks()).map(d => `<option value="${d.id}" ${d.id === cur ? 'selected' : ''}>${esc(d.name)}［${kindTag(d)}］</option>`).join('');
  const info = id => { const d = allDecks().find(d => d.id === id); const v = validateDeck(d.list); return `<div class="note">${deckSize(d.list)}枚　R1:${v.r[0]} R2:${v.r[1]} R3:${v.r[2]}</div>${v.err.map(e => `<div class="err">✖ ${esc(e)}</div>`).join('')}${v.warn.map(e => `<div class="warn">⚠ ${esc(e)}</div>`).join('')}`; };
  const okA = !validateDeck(allDecks().find(d => d.id === PREP.a).list).err.length, okB = !validateDeck(allDecks().find(d => d.id === PREP.b).list).err.length;
  const okM = !validateDeck(allDecks().find(d => d.id === PREP.me).list).err.length, okI = !validateDeck(allDecks().find(d => d.id === PREP.ai).list).err.length;
  const aiHTML = `<h3>CPUと対戦</h3><div class="mrow"><div class="panel" style="min-width:300px"><h3>あなたのデッキ</h3><select data-sel="prep.me">${opt(PREP.me, usableDecks())}</select>${info(PREP.me)}<div class="note" style="margin-top:6px">手番：<select data-sel="prep.seat"><option value="0" ${PREP.seat === 0 ? 'selected' : ''}>先行</option><option value="1" ${PREP.seat === 1 ? 'selected' : ''}>後攻</option></select></div></div>
  <div class="panel" style="min-width:300px"><h3>AIのデッキ</h3><select data-sel="prep.ai">${opt(PREP.ai)}</select>${info(PREP.ai)}</div></div>
  <button class="btn main" data-act="startAI" ${okM && okI && !deckLocked() ? '' : 'disabled'}>CPUと対戦開始</button>${okM && okI ? '' : '<span class="err"> 構築ルール違反のデッキでは開始できません</span>'}<p class="note">AIは盤面・手札を見て、キャラの配置・スペル／アイテムの使用・購入・移動・攻撃を自動で行う簡易的なものです（アビリティの起動や非公開の駆け引きは行いません）。</p><hr>`;
  const lockHTML = deckLocked() ? `<div class="panel" style="border-color:#c0392b"><b>対戦中です。</b>決着がつくまで、他の対戦（ソロプレイ・同じ端末・オンライン）は始められません。<button class="btn sm" data-act="nav" data-s="battle">対戦画面に戻る</button></div>` : '';
  const fz = pmenuForced(); if (fz) { PMENU.sec = 'multi'; PMENU.ol = fz; }
  const hasRand = typeof lobbyNetHTML === 'function';   // 共通ロビーが無い版でもタブは隠さず、案内を出す
  const tb = (k, v, t, on, art) => `<button type="button" class="btn${art ? ' modetile' : ''} ${on ? 'main' : ''}" data-act="pmenu" data-k="${k}" data-v="${v}">${art ? `<span class="mt-art ai-${art}"></span>` : ''}${t}</button>`;
  const topTabs = `<div class="bar pmenu">${tb('sec', 'solo', 'ソロプレイ', PMENU.sec === 'solo', 'redDragon')}${tb('sec', 'multi', 'マルチプレイ', PMENU.sec === 'multi', 'stormEagle')}</div>`;
  const olTabs = `<div class="bar pmenu">${tb('ol', 'random', 'ランダムマッチ', PMENU.ol === 'random', 'blizzard')}${tb('ol', 'room', 'ルームマッチ', PMENU.ol === 'room', 'thunderStorm')}</div>`;
  const soloHTML = `${typeof questHTML === 'function' ? questHTML() : ''}${aiHTML.replace(/<hr>$/, '').replace('<h3>CPUと対戦</h3>', '<h3 style="margin-top:22px">CPUと対戦</h3>')}`;   // マルチプレイと同じ「見出し＋内容」を縦に並べる
  const matchedRoom = typeof LOB !== 'undefined' && LOB && LOB.matched;
  const olBody = PMENU.ol === 'random' ? `${hasRand ? lobbyNetHTML() : '<h3 style="margin-top:22px">ランダムマッチ</h3><div class="panel">この版（オンライン簡易版）では、ランダムマッチは使えません。<br><span class="note">共通ロビー対応版の taisen-board-game-p2p.html、または GitHub Pages 版を開いてください。</span></div>'}${matchedRoom ? lobbyHTML() : ''}` : (matchedRoom ? '' : lobbyHTML());
  const forced = !!pmenuForced();
  const rtb = (v, t) => `<button type="button" class="btn sm${PMENU.rule === v ? ' main' : ''}" data-act="pmenu" data-k="rule" data-v="${v}" aria-pressed="${PMENU.rule === v}" ${forced ? 'disabled' : ''}>${t}</button>`;
  const ruleHTML = `<h3>ルール</h3><div class="panel rulepanel"><span class="seg" role="group" aria-label="ルール">${rtb('free', 'フリーデッキルール')}${rtb('my', 'マイデッキルール')}</span>
  <div class="note">${PMENU.rule === 'my' ? '<b>マイデッキしか使えません。</b>所持中のカードだけで組んだデッキ（マイデッキ）どうしで対戦します。' : '<b>フリーデッキも、マイデッキも使えます。</b>'}${forced ? '（部屋の中・探している間は変えられません）' : ''}</div></div>`;
  const multiHTML = `${ruleHTML}<h3 style="margin-top:22px">同じ端末で対戦</h3><div class="mrow"><div class="panel" style="min-width:300px"><h3>先行</h3><select data-sel="prep.a">${opt(PREP.a, rd)}</select>${info(PREP.a)}</div>
  <div class="panel" style="min-width:300px"><h3>後攻</h3><select data-sel="prep.b">${opt(PREP.b, rd)}</select>${info(PREP.b)}</div></div>
  <p class="note">同じデッキを両者が選ぶこともできます。この版は<b>1台の端末で交代して遊ぶ</b>形式です（ターン開始時に画面を渡す確認が出ます）。オンラインで遊ぶ場合は、下の「オンライン対戦」（ランダムマッチ／ルームマッチ）を使ってください。</p>
  <button class="btn main" data-act="start" ${okA && okB && !deckLocked() ? '' : 'disabled'}>対戦開始</button>${okA && okB ? '' : '<span class="err"> 構築ルール違反のデッキでは開始できません</span>'}<h3 style="margin-top:22px">オンライン対戦</h3>${olTabs}${olBody}`;
  $('#app').innerHTML = `<h2>対戦</h2>${lockHTML}${topTabs}${PMENU.sec === 'solo' ? soloHTML : multiHTML}`;
}

/* ---------- 画面4: 対戦 ---------- */
function localAsk(msg, btns) { return new Promise(res => { const el = $('#dlg'); let big = ''; if (msg.startsWith('§')) { const i = msg.indexOf('\n'); big = `<div class="dbig">${esc(msg.slice(1, i))}</div>`; msg = msg.slice(i + 1); } const ac = UI.askCid && CARDS[UI.askCid] ? UI.askCid : null; UI.askCid = null; const acH = ac ? `<div class="askcard" data-card="${ac}" style="display:flex;gap:8px;align-items:center;margin:6px 0">${cardHTML(ac, { cls: 'sm' })}<div class="note">使われたカード：<b>${esc(CARDS[ac].name)}</b><br>タップで詳細（効果・消費SpC）を見られます</div></div>` : ''; let btH = ''; const cb = typeof G !== 'undefined' && G && G.curBattle;
    if (cb && cb.att && cb.def && !cb.att.dead && !cb.def.dead) {
      const side = (u, lab) => `<div class="btside o${u.owner}" data-cid="${u.cid}" data-uid="${u.uid}"><div class="btlab">${lab}（${esc(G.players[u.owner].name)}）</div>${cardHTML(u.cid, { cls: 'sm' })}<div class="btnm">${esc(nm(u))}（${coord(u.x, u.y)}）</div><div class="btst">LP${u.lp} OP${OP(u)} DP${DP(u)}${armorTotal(u) > 0 ? ' 装甲' + armorTotal(u) : ''}</div></div>`;
      btH = `<div class="askbt">${side(cb.att, '攻撃側')}<div class="btvs">⚔</div>${side(cb.def, '防御側')}</div><div class="note" style="text-align:center">カードをタップで詳細</div>`;
    }
    el.classList.add('dock'); el.classList.toggle('hascard', !!ac || !!btH); el.innerHTML = `<div class="dbox">${big}${btH}${acH}<p>${esc(msg).replace(/\n/g, '<br>')}</p><div class="dbtn">${btns.map((b, i) => `<button class="btn ${i === 0 ? 'main' : ''}" data-i="${i}">${esc(b)}</button>`).join('')}</div></div>`; el.style.display = 'flex'; el.onclick = e => { { const bs = e.target.closest('.btside'); if (bs) { e.stopPropagation(); showDetail(bs.dataset.cid, bs.dataset.uid); return; } } if (e.target.closest('.askcard')) { e.stopPropagation(); showDetail(ac); return; } const b = e.target.closest('button[data-i]'); if (!b) return; SFX.play('select'); el.style.display = 'none'; el.classList.remove('dock', 'hascard'); el.onclick = null; res(btns[+b.dataset.i]); }; }); }

/* ---------- 効果音（Web Audio で合成。外部ファイル不要） ---------- */
/* カード選択ダイアログ：手札と同じ見た目。タップで選択、ダブルタップ／確定ボタンで決定、長押しで詳細 */
function localPickCard(title, prompt, cids) {
  return new Promise(res => {
    const el = $('#dlg'); let sel = null, lastT = 0, lastC = null;
    el.innerHTML = `<div class="dbox pickbox"><div class="dbig">${esc(title)}</div><p>${esc(prompt)}</p><div class="pickrow">${cids.map(c => `<div class="pickc" data-pc="${c}">${cardHTML(c, { cls: 'sm' })}</div>`).join('')}</div><div class="note" style="text-align:center;margin:6px 0">タップで選択／ダブルタップか確定ボタンで決定／長押しで詳細</div><div class="dbtn"><button class="btn main" data-ok disabled>このカードを手札に加える</button></div></div>`;
    el.style.display = 'flex';
    const done = c => { SFX.play('select'); el.style.display = 'none'; el.onclick = null; res(c); };
    el.onclick = e => {
      if (e.target.closest('[data-ok]')) { if (sel) done(sel); return; }
      const pc = e.target.closest('[data-pc]'); if (!pc || lpFired) return;
      const c = pc.dataset.pc, now = Date.now();
      if (c === lastC && now - lastT < 400) { done(c); return; }
      lastC = c; lastT = now; sel = c; SFX.play('select');
      el.querySelectorAll('.pickc').forEach(x => x.classList.toggle('sel', x === pc));
      el.querySelector('[data-ok]').disabled = false;
    };
  });
}
// 複数のカードを選ぶ（墓地から5枚以上など）。選んだカードの位置（番号）の配列を返す
function localPickCards(title, prompt, cids, min, max) {
  return new Promise(res => {
    const el = $('#dlg'), sel = new Set(), mn = Math.min(min || 1, cids.length);
    el.innerHTML = `<div class="dbox pickbox pickmulti"><div class="dbig">${esc(title)}</div><p>${esc(prompt)}</p><div class="pickgrid">${cids.map((c, i) => `<div class="pickc" data-pi="${i}">${cardHTML(c, { cls: 'sm' })}</div>`).join('')}</div><div class="note" style="text-align:center;margin:6px 0">タップで選択／もう一度タップで解除／長押しで詳細</div><div class="dbtn"><button class="btn" data-all>すべて選ぶ</button><button class="btn main" data-ok disabled></button></div></div>`;
    el.style.display = 'flex';
    const upd = () => { const ok = el.querySelector('[data-ok]'); ok.disabled = sel.size < mn; ok.textContent = max ? `決定（${sel.size}／${max}枚選択）` : `決定（${sel.size}枚選択／${mn}枚以上）`; el.querySelectorAll('.pickc').forEach(x => x.classList.toggle('sel', sel.has(+x.dataset.pi))); };
    upd();
    el.onclick = e => {
      if (e.target.closest('[data-ok]')) { if (sel.size >= mn) { SFX.play('select'); el.style.display = 'none'; el.onclick = null; res([...sel].sort((a, b) => a - b)); } return; }
      if (e.target.closest('[data-all]')) { if (max) return; cids.forEach((_, i) => sel.add(i)); SFX.play('select'); upd(); return; }
      const pc = e.target.closest('[data-pi]'); if (!pc || lpFired) return;
      const i = +pc.dataset.pi; if (sel.has(i)) sel.delete(i); else if (!max || sel.size < max) sel.add(i); SFX.play('select'); upd();
    };
  });
}
const SFX = (() => {
  let ctx = null, master = null, last = {}, on = true;
  try { on = Store.get('bg_sfx') !== '0'; } catch (e) { }
  const get = () => {
    if (!on) return null;
    try {
      if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ctx = new AC(); master = ctx.createGain(); master.gain.value = .45; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000; master.connect(lp); lp.connect(ctx.destination); }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (e) { return null; }
  };
  const tone = (f, d, type = 'sine', v = .3, to = null, at = 0) => {
    const c = get(); if (!c) return; const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + Math.min(.02, d / 3)); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + d + .05);
  };
  const noise = (d, f = 1000, type = 'lowpass', v = .3, to = null, at = 0, q = 1) => {
    const c = get(); if (!c) return; const t = c.currentTime + at, n = Math.max(1, Math.floor(c.sampleRate * d)), b = c.createBuffer(1, n, c.sampleRate), a = b.getChannelData(0);
    for (let i = 0; i < n; i++) a[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = b; const fl = c.createBiquadFilter(); fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t); if (to) fl.frequency.exponentialRampToValueAtTime(to, t + d);
    const g = c.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(fl); fl.connect(g); g.connect(master); s.start(t);
  };
  const arp = (fs, step = .09, type = 'sine', v = .22, d = .25) => fs.forEach((f, i) => tone(f, d, type, v, null, i * step));
  const S = {
    // カードに触れた時：軽いスイッチを押したような「カチッ」
    switch: () => { noise(.012, 3200, 'highpass', .1); tone(1650, .03, 'triangle', .07, 1050); noise(.01, 2200, 'bandpass', .06, null, .032, 2); tone(900, .03, 'triangle', .04, 650, .032); },
    select: () => tone(700, .04, 'sine', .08),
    tick: () => tone(640, .035, 'sine', .07),
    draw: () => noise(.05, 3000, 'bandpass', .05),
    error: () => tone(300, .1, 'sine', .09, 200),
    move: () => { noise(.05, 400, 'lowpass', .09); tone(180, .07, 'sine', .09, 120); },
    summon: () => { tone(392, .18, 'triangle', .09); tone(587, .26, 'triangle', .08, null, .08); noise(.1, 500, 'lowpass', .05); },
    clash: () => { noise(.08, 2000, 'bandpass', .11, 900, 0, 2); tone(240, .1, 'triangle', .07, 140); },
    hit: () => { noise(.06, 1000, 'lowpass', .11); tone(160, .07, 'sine', .09, 80); },
    kill: () => { tone(260, .3, 'triangle', .09, 90); noise(.2, 700, 'lowpass', .09, 200); },
    status: () => tone(330, .2, 'sine', .07, 200),
    reveal: () => tone(420, .2, 'sine', .09, 700),
    coin: () => { tone(1175, .08, 'triangle', .07); tone(1568, .18, 'triangle', .07, null, .07); },
    turn: () => { tone(494, .12, 'triangle', .09); tone(659, .18, 'triangle', .09, null, .1); },
    fire: () => { noise(.4, 600, 'lowpass', .11, 2200); noise(.3, 2500, 'highpass', .035, 4000, .05); },
    wind: () => noise(.5, 500, 'bandpass', .1, 1800, 0, 1.2),
    thunder: () => { noise(.05, 5000, 'highpass', .12); noise(.5, 300, 'lowpass', .15, 90, .03); tone(70, .4, 'sine', .12, 45, .03); },
    water: () => { tone(660, .2, 'sine', .08, 380); tone(880, .16, 'sine', .055, 500, .08); },
    earth: () => { tone(90, .25, 'sine', .15, 55); noise(.15, 350, 'lowpass', .09); },
    ice: () => arp([1568, 2093, 2637], .06, 'sine', .055, .28),
    magic: () => arp([523, 784, 1047], .07, 'sine', .075, .25),
    heal: () => arp([523, 659, 784], .09, 'sine', .085, .3),
    dark: () => { tone(130, .4, 'triangle', .09, 90); noise(.3, 250, 'lowpass', .06); },
    trap: () => { noise(.06, 3500, 'highpass', .11); tone(900, .15, 'triangle', .065, 500, .01); },
    sword: () => { noise(.1, 3500, 'highpass', .08, 6500); tone(1300, .08, 'triangle', .05, 800); },
    bow: () => { noise(.08, 2200, 'bandpass', .09, 700, 0, 2); tone(280, .06, 'triangle', .06, 140); },
    dragon: () => { tone(100, .45, 'triangle', .11, 60); noise(.4, 500, 'lowpass', .09, 1800); },
    win: () => arp([523, 659, 784, 1047], .12, 'triangle', .13, .45),
    lose: () => arp([392, 349, 311, 262], .22, 'sine', .11, .55),
  };
  const BY_CARD = { thornTrap: 'trap', darkAssassin: 'dark', elixir: 'heal', staminaPotion: 'heal', magicPotion: 'heal', hyperPotion: 'heal', goblinFlute: 'magic', redDragonBreath: 'dragon', redDragon: 'dragon', moonDragon: 'magic', magicSanctuary: 'magic', swordFine: 'sword', shieldFine: 'sword', bowFine: 'bow', darkAssassinX: 'dark', goldenBody: 'magic', ferocious: 'dragon', fightSpirit: 'dragon', instinct: 'dragon', assault: 'sword', stoneThrow: 'earth', petrifyRay: 'dark', aquaReturn: 'water', sandWall: 'earth' };
  const BY_ATTR = { '火': 'fire', '風': 'wind', '雷': 'thunder', '水': 'water', '土': 'earth', '雪': 'ice', '氷': 'ice' };
  const forCard = cid => {
    if (BY_CARD[cid]) return BY_CARD[cid];
    const c = CARDS[cid]; if (!c) return 'magic';
    if (c.attr) return BY_ATTR[c.attr.split('・')[0]] || 'magic';
    return c.kind === 'item' ? (c.weapon ? 'sword' : 'heal') : c.kind === 'char' ? 'summon' : 'magic';
  };
  return {
    get on() { return on; },
    set(v) { on = !!v; Store.set('bg_sfx', v ? '1' : '0'); if (on) get(); },
    unlock() { get(); },
    play(n) { try { const now = Date.now(); if (last[n] && now - last[n] < 60) return; last[n] = now; if (S[n]) S[n](); } catch (e) { } },
    card(cid) { this.play(forCard(cid)); },
  };
})();
function localPick(o) { return new Promise(res => { UI.pk = { o, sel: [], res }; UI.sel = null; UI.selHand = null; renderBattle(); }); } // スマホでも画面位置は動かさない（操作しづらいため）
const UI = {
  hideHand: false, handPage: 0, pk: null, sel: null, selHand: null, busy: false, wait: null, overShown: false,
  render() { if (screen === 'battle') renderBattle(); },
  pickCard(title, prompt, cids, who) { who = who == null ? G.active : who; return ONL ? onlineInput('ans', who, () => localPickCard(title, prompt, cids)) : localPickCard(title, prompt, cids); },
  pickCards(title, prompt, cids, min, who, max) { who = who == null ? G.active : who; return ONL ? onlineInput('ans', who, () => localPickCards(title, prompt, cids, min, max)) : localPickCards(title, prompt, cids, min, max); },
  sfx(n) { SFX.play(n); },
  pause(ms) { return (ONL && ONL.queue && ONL.queue.length) ? Promise.resolve() : new Promise(r => setTimeout(r, ms)); },
  toast(m) { if (!/^🎲/.test(m) && !/のターン$/.test(m)) SFX.play('error'); const d = document.createElement('div'); d.textContent = m; $('#toast').appendChild(d); setTimeout(() => d.remove(), 3000); },
  ask(msg, btns, who) { who = who == null ? G.active : who; return ONL ? onlineInput('ans', who, () => localAsk(msg, btns)) : localAsk(msg, btns); },
  async confirm(msg, who) { return (await UI.ask(msg, ['はい', 'いいえ'], who)) === 'はい'; },
  cutIn(cid) { SFX.card(cid); if (ONL && ONL.queue.length) return Promise.resolve(); return new Promise(res => { const ms = { 1: 500, 2: 1000, 3: 1500 }[CARDS[cid].rank] || 500; const el = $('#cutin'); el.innerHTML = `<div class="cutcard">${cardHTML(cid, { cls: 'sm' })}</div>`; el.style.display = 'flex'; const done = () => { clearTimeout(t); el.style.display = 'none'; el.onclick = null; res(); }; const t = setTimeout(done, ms); el.onclick = done; }); },
  turnOverlay(p) {
    SFX.play('turn');
    const fast = ONL && ONL.queue && ONL.queue.length; // 追いつき再生中は省略
    const show = () => fast ? Promise.resolve() : new Promise(res => {
      let el = document.getElementById('turncut'); if (!el) { el = document.createElement('div'); el.id = 'turncut'; document.body.appendChild(el); }
      el.className = 'o' + p.i; el.innerHTML = `<div class="tcbig">${p.name}</div><div class="tcsub">${p.count}ターン目</div>`; el.style.display = 'flex'; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
      const done = () => { clearTimeout(t); el.style.display = 'none'; el.onclick = null; res(); }; const t = setTimeout(done, 1400); el.onclick = done;
    });
    if (ONL) return show();
    return show().then(() => localAsk(`${p.name}の${p.count}ターン目です。画面を${p.name}のプレイヤーに渡し、相手に手札が見えないようにしてください。`, [`${p.name}：ターン開始`]));
  },  gameOver(w) {
    if (UI.overShown) return; UI.overShown = true;
    SFX.play(ONL && w !== ONL.me ? 'lose' : 'win');
    const wn = G.players[w].name, ln = G.players[1 - w].name;
    const resign = G.log.slice(0, 6).some(l => l.includes('投了した'));
    const you = ONL ? (w === ONL.me) : null;
    const big = ONL ? (you ? '🏆 あなたの勝利！' : '💀 あなたの敗北…') : `🏆 ${wn}の勝利！`;
    const el = document.createElement('div'); el.id = 'gameover'; el.className = 'gameover ' + (you === false ? 'lose' : 'win');
    el.innerHTML = `<div class="gobox"><div class="gobig">${big}</div><div class="gosub">勝者：<b>${wn}</b>${ONL ? (you ? '（あなた）' : '（相手）') : ''}　／　敗者：${ln}</div><div class="gosub small">${resign ? `${ln}が投了しました` : `${ln}のアバターが倒されました`}</div><button class="btn main" id="goback">対戦準備へ戻る</button></div>`;
    document.body.appendChild(el);
    el.querySelector('#goback').onclick = () => { el.remove(); UI.overShown = false; UI.busy = false; UI.pk = null; leaveOnline(); screen = 'prep'; G = null; show(); };
  },
  pickBoard(o) { const who = o.who == null ? G.active : o.who; return ONL ? onlineInput('pick', who, () => localPick(o)) : localPick(o); },
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
function paintTh() {
  const th = UI.th;
  document.querySelectorAll('#app .cell').forEach(c => {
    const x = +c.dataset.x, y = +c.dataset.y; let roll = false, hit = false;
    if (th) { const m = s => !!s && (s.type === 'col' ? x === s.idx : y === s.idx); roll = m(th.roll); hit = th.hit.some(m); }
    c.classList.toggle('th-roll', roll); c.classList.toggle('th-hit', hit);
  });
}
/* サンダーストーム：1列あたり約1秒のルーレット演出。選ばれた列は黄色く光る */
UI.thunderStep = async function (s) {
  if (!UI.th) { UI.th = { roll: null, hit: [] }; renderBattle(); }
  const ticks = 12;
  for (let i = 0; i < ticks; i++) { UI.th.roll = { type: s.type, idx: (((s.idx - (ticks - 1 - i)) % 7) + 7) % 7 }; paintTh(); await sleep(50 + i * 7); }
  UI.th.roll = null; UI.th.hit.push(s); paintTh(); await sleep(350);
};
UI.thunderRound = function () { if (UI.th) { UI.th.hit = []; UI.th.roll = null; paintTh(); } };
UI.thunderEnd = async function () { await sleep(600); UI.th = null; paintTh(); };
function finishPick(r) { const pk = UI.pk; UI.pk = null; renderBattle(); pk.res(r); }
const chip = (k, v, b) => `<span class="st-${k} ${v > b ? 'up' : v < b ? 'down' : ''}">${k}${v}${v > b ? '▲' : v < b ? '▼' : ''}</span>`;
function tkTags(u) {
  if (!u.tk) return '';
  const M = { frenzy: '🌀狂', ambush: '🗡奇', chase: '🎯追', mutate: '✖斜' };
  return Object.keys(u.tk).filter(k => M[k] && u.tk[k].some(n => n >= G.players[u.owner].count)).map(k => `<span title="${k}">${M[k]}</span>`).join('');
}
function setHTML(t, x, y, mini) { // 自分が設置した伏せたスペル（潜伏と同じ半透明の表示。文字の表記は付けない）
  const c = CARDS[t.spell];
  return mini ? `<div class="setmini" data-card="${t.spell}" data-set="${x},${y}">${artSVG(t.spell)}${t.marked ? '<span class="mkbadge" title="相手に「警戒」の印をつけられています">👁</span>' : ''}</div>` : `<div class="unit rk${c.rank || 1} mine o${t.owner} hid setsp" data-card="${t.spell}" data-set="${x},${y}"><div class="uart">${artSVG(t.spell)}</div>${t.marked ? '<span class="mkbadge" title="相手に「警戒」の印をつけられています">👁</span>' : ''}</div>`;
}
function unitHTML(u) {
  const c = CARDS[u.cid], mineU = u.owner === VW();
  if (u.hidden && !mineU) return `<div class="unit fh foe o${u.owner} ${u.marked ? 'mk' : ''}"${u.marked ? ' style="cursor:pointer" title="警戒の印：押すと中身を確認できます"' : ''}>${u.marked ? '👁' : '?'}</div>`;
  const st = statusList(u).map(k => k === 'poison' && u.st.poison > 1 ? STATUS_ICON[k] + '×' + u.st.poison : STATUS_ICON[k]).join('');
  const aa = armorTotal(u) > 0 ? `<span class="armor">装甲${armorTotal(u)}</span>` : '';
  const eq = (u.weapon ? '⚔' : '') + u.attach.map(a => ({ shiftForm: '↗', windSlash: '🌀', fightSpirit: '🐾', redDragonBreath: '🔥' }[a.cid])).join('') + tkTags(u) + (abU(u, 'incinerate') ? '🔥' : '');
  return `<div class="unit rk${c.rank || 1} ${mineU ? 'mine' : 'foe'} o${u.owner} ${u.hidden ? 'hid' : ''}" data-card="${u.cid}" data-uid="${u.uid}"><div class="uart">${artSVG(u.cid)}</div>${u.hidden ? `<div class="un">${u.sanct ? '聖域' : '潜伏'}${u.marked ? '👁' : ''}</div>` : ''}<div class="stat">${st}${eq}</div><div class="us">${chip('LP', u.lp, baseLP(u))}${chip('OP', OP(u), c.op)}${chip('DP', DP(u), c.dp)}${chip('SC', u.sc, baseSC(u))}${chip('SpC', u.spc, baseSpC(u))}${baseRSpC(u) ? chip('耐', u.rspc || 0, baseRSpC(u)) : ''}${isAv(u) ? chip('移', avLeft(u), avMax(u)) : ''}${aa}</div></div>`;
}
function hlMap() {
  const m = {};
  if (UI.pk) { for (const [x, y] of UI.pk.o.cells) m[x + ',' + y] = 'hl-' + (UI.pk.o.kind || 'target'); for (const [x, y] of UI.pk.sel) m[x + ',' + y] += ' picked'; if (UI.pk.o.counts) for (const k in UI.pk.o.counts) if (UI.pk.o.counts[k] > 0 && m[k] != null) m[k] += ' picked pkn'; }
  else if (UI.sel && G.units[UI.sel]) { const u = G.units[UI.sel]; m[u.x + ',' + u.y] = 'hl-sel'; if ((G.phase === 'action' || G.phase === 'main') && (!ONL || G.active === ONL.me)) for (const mv of movesFor(u)) m[mv.x + ',' + mv.y] = (mv.type === 'attack' ? 'hl-attack' : 'hl-move') + (G.phase === 'main' ? ' prev' : ''); }
  return m;
}
function unitActions(u, can) {
  const btn = [];
  const dis = (cond) => (can && cond ? '' : 'disabled');
  if (u.hidden) {
    const rest = u.sanct ? 0 : u.hiddenSince + 3 - G.players[u.owner].count, share = U().some(v => v !== u && !v.dead && v.owner === u.owner && v.x === u.x && v.y === u.y);
    btn.push(`<button class="btn main" data-act="reveal" data-uid="${u.uid}" ${dis(rest <= 0 && !share)}>公開する</button><span class="note">${rest > 0 ? `あと${rest}ターン後から公開可` : share ? '自分のキャラと同じマスでは公開できません' : '相手と同じマスなら公開と同時にバトル'}</span>`);
  } else {
  }
  return btn.length ? `<div class="panel"><div class="bar">${btn.join('')}</div></div>` : '';
}
function peekBackdrop(el) { // カードの確認画面は、カード以外の場所（外側）を押しても閉じられる
  el.onclick = e => { if (e.target !== el) return; el.onclick = null; el.style.display = 'none'; if (UI._peekRes) { const r = UI._peekRes; UI._peekRes = null; r(); } };
}
UI.peek = function (who, cid, pos) {
  if (ONL && ONL.me !== who) return;
  const el = $('#modal');
  el.innerHTML = `<div class="mbox"><h3>警戒：${esc(pos)}の非公開カード</h3><div style="display:flex;justify-content:center">${cardHTML(cid, { cls: 'full lg' })}</div><div class="note" style="text-align:center">${ONL ? 'あなただけに表示しています' : '※相手に見えないように確認してください'}</div><div class="bar" style="justify-content:center"><button class="btn main" data-act="closeModal">閉じる</button></div></div>`;
  el.style.display = 'flex'; peekBackdrop(el);
};
UI.peekAll = function (who, list) { // 偵察：印をつけたカードを、選んだ順に1枚ずつ表示する（見えるのは使った本人だけ）
  return new Promise(res => {
    if (!list || !list.length || (ONL && ONL.me !== who)) return res();
    const el = $('#modal'); let i = 0;
    UI._peekRes = res;
    const show = () => {
      const it = list[i], last = i === list.length - 1;
      el.innerHTML = `<div class="mbox"><h3>偵察：印をつけたカード（${i + 1}/${list.length}）</h3><div class="note" style="text-align:center"><b>${esc(it.pos)}</b>${it.ret ? '　（山札に戻した）' : ''}</div><div style="display:flex;justify-content:center">${cardHTML(it.cid, { cls: 'full lg' })}</div><div class="note" style="text-align:center">${ONL ? 'あなただけに表示しています' : '※相手に見えないように確認してください'}</div><div class="bar" style="justify-content:center">${last ? '' : '<button class="btn main" id="pkNext">次のカードへ</button>'}<button class="btn" data-act="closeModal">${last ? '閉じる' : 'すべて閉じる'}</button></div></div>`;
      el.style.display = 'flex'; peekBackdrop(el);
      const nx = el.querySelector('#pkNext'); if (nx) nx.onclick = () => { i++; show(); };
    };
    show();
  });
};
const avMv = i => { const a = own(i).find(isAv); return a ? `移動${avLeft(a)}/${avMax(a)}` : ''; };
/* 二周目の直前の警告：山札が0枚で、次にドローすると二周目に入る状態（＝二周目になる直前のターン）になった時に、トーストで知らせるだけ（帯は出さない）。
   状態から毎回求めて、同じ状態では1回だけ出す。通信同期には影響しない */
function lapWarnToast() {
  if (!G || G.lap || G.over != null) return;
  const ws = G.players.filter(q => !q.reshuffled && !q.deck.length && q.grave.length > 0);
  const key = ws.map(q => q.i + ':' + q.count).join(',');
  if (UI._lapKey === key) return; UI._lapKey = key;
  if (ws.length) { try { UI.toast('⚠ 警告：' + ws.map(q => q.name).join('・') + 'のデッキが0枚です。次のドローで二周目に入ります（全キャラが「狂乱」を得る）'); } catch (e) { } }
}
function renderBattle() {   // レッスンの盤を準備している間は、山札から引いた関係のない手札を描かない（一瞬映り込むため）
  if (BEG.loading && G && G.players[0]) { const h = G.players[0].hand; G.players[0].hand = []; try { return renderBattle0(); } finally { G.players[0].hand = h; } }
  return renderBattle0();
}
function renderBattle0() {
  lapWarnToast();
  const pcv = PCV(), hh = !pcv && UI.hideHand; // パソコンでは盤上の選択中、手札を一時的に隠して盤を広く見せる
  if (!G) { $('#app').innerHTML = '<h2>対戦</h2><p class="note">「対戦」メニューから対戦を開始してください。</p>'; return; }
  const ap = cur(), p = G.players[VW()], flip = VW() === 1, hl = hlMap(), mineTurn = !ONL || G.active === ONL.me;
  let cells = '';
  const zOn = k => { try { return Store.get('bgZone_' + k) !== '0'; } catch (e) { return UI['zoneOff_' + k] !== true; } }; // 表示のオン／オフ（初期はオン）
  const zSea = y => zOn('sea') && G.players.some(q => q.dangerSea && rowOf(q.i, y) <= 4), zIns = y => zOn('ins') && G.players.some(q => instinctActive(q) && rowOf(q.i, y) >= 4); // 危険海流域（水色）／本能解放（赤）の効果範囲
  const zBtn = (k, cls, nm) => `<button type="button" class="zleg ${cls} ${zOn(k) ? 'on' : 'off'}" data-act="zone" data-z="${k}" title="タップで範囲表示のオン／オフ">${nm}<span class="zr">の範囲</span>：${zOn(k) ? '表示中' : '非表示'}</button>`;
  const zoneLeg = (G.players.some(q => q.dangerSea) ? zBtn('sea', 'zs', '危険海流域') : '') + (G.players.some(q => instinctActive(q)) ? zBtn('ins', 'zi', '本能解放') : '');
  const incin = {}; for (const d of U()) if (!d.dead && !d.hidden && abU(d, 'incinerate')) incin[d.x + ',' + (d.y + fwd(d.owner))] = d.owner;
  for (let ry = 0; ry < 7; ry++) for (let rx = 0; rx < 7; rx++) {
    const x = flip ? 6 - rx : rx, y = flip ? 6 - ry : ry;
    const t = at(x, y), w = wallAt(x, y), row = rowOf(VW(), y), hb = t && !t.hidden ? hiddenAt(x, y) : []; const ftr = (G.traps && G.traps[x + ',' + y] && G.traps[x + ',' + y].hidden && G.traps[x + ',' + y].owner !== VW()) ? G.traps[x + ',' + y] : null;
    const sp = (tr0 => tr0 && tr0.owner === VW() ? (tr0.spell ? tr0 : tr0.hidden ? { ...tr0, spell: 'thornTrap' } : null) : null)(G.traps && G.traps[x + ',' + y]); // 自分が設置した伏せたスペル
    const acted = t && t.owner === VW() && actionsDone(t) ? ' acted' : '';
    const inc = incin[x + ',' + y]; cells += `<div class="cell t-${terrOfRow(row)} ${hl[x + ',' + y] || ''}${UI.tgtMark && UI.tgtMark.cells.includes(x + ',' + y) && (u0 => u0 && !u0.dead)(at(x, y)) ? ' tgtmark' : ''}${acted}${inc != null ? ' incin' : ''}${zSea(y) ? ' z-sea' : ''}${zIns(y) ? ' z-ins' : ''}" data-act="cell" data-x="${x}" data-y="${y}" title="${coord(x, y)}">${UI.pk && UI.pk.o.counts && UI.pk.o.counts[x + ',' + y] > 0 ? `<span class="pkbadge">×${UI.pk.o.counts[x + ',' + y]}</span>` : ''}${w ? `<div class="wall">砂壁</div>` : ''}${inc != null ? `<span class="incfx ${inc === VW() ? '' : 'foe'}" title="焼却：このマスの相手キャラクターはLPを減らされ、設置カードは壊される">🔥</span>` : ''}${G.traps && G.traps[x + ',' + y] && !G.traps[x + ',' + y].spell && !G.traps[x + ',' + y].hidden ? `<span class="sbadge trap ${G.traps[x + ',' + y].owner === VW() ? '' : 'foe'}" title="${G.traps[x + ',' + y].hidden ? (G.traps[x + ',' + y].spell && G.traps[x + ',' + y].owner === VW() ? '設置中のスペル：' + CARDS[G.traps[x + ',' + y].spell].name : '非公開カード') : '棘付きトラップ'}">${G.traps[x + ',' + y].hidden ? (G.traps[x + ',' + y].marked ? '👁' : '▲') : '⚠'}</span>` : ''}${G.sanctuaries && G.sanctuaries[x + ',' + y] ? `<span class="sbadge ${G.sanctuaries[x + ',' + y].owner === VW() ? '' : 'foe'}" title="マジックサンクチュアリ">✦</span>` : ''}${t ? unitHTML(t) : (ftr ? `<div class="unit fh foe ${ftr.marked ? 'mk' : ''}"${ftr.marked ? ' style="cursor:pointer" title="警戒の印：押すと中身を確認できます"' : ''}>${ftr.marked ? '👁' : '?'}</div>` : (sp ? setHTML(sp, x, y) : ''))}${t && sp ? setHTML(sp, x, y, true) : ''}${t && !t.hidden && ftr && !ftr.spell ? `<span class="hbadge foe">${ftr.marked ? '👁' : '?'}</span>` : ''}${hb.map(h => `<span class="hbadge ${h.owner === VW() ? '' : 'foe'}">${h.marked ? '👁' : h.owner === VW() ? '潜' : '?'}</span>`).join('')}</div>`;
  }
  const phaseName = { start: '—', draw: 'ドロー', main: 'メインステップ', action: 'アクションステップ' }[G.phase];
  const showHand = ONL ? true : G.phase !== 'start';
  const handArr = showHand ? p.hand.map((cid, i) => `<div class="hcard ${UI.selHand === i ? 'sel' : ''}" data-act="hand" data-i="${i}">${cardHTML(cid, { cls: 'sm' })}</div>`) : p.hand.map(() => '<div class="back"></div>');
  const hand = handArr.join('');
  const HPER = 8, hpages = Math.max(1, Math.ceil(p.hand.length / HPER)); UI.handPage = Math.min(Math.max(0, UI.handPage || 0), hpages - 1);
  const handPC = `<div class="panel handp"><div class="hphead"><b class="serif">${p.name}の手札（${p.hand.length}）</b>${hpages > 1 ? `<span class="pager"><button class="btn sm" data-act="hpage" data-d="-1" ${UI.handPage === 0 ? 'disabled' : ''}>◀</button><span>${UI.handPage + 1} / ${hpages}</span><button class="btn sm" data-act="hpage" data-d="1" ${UI.handPage >= hpages - 1 ? 'disabled' : ''}>▶</button></span>` : ''}</div><div class="hgrid">${handArr.slice(UI.handPage * HPER, (UI.handPage + 1) * HPER).join('')}</div></div>`;
  const o = G.players[1 - VW()];
  let pkp = '', pkf = '';
  if (UI.pk) {
    const pk = UI.pk.o;
    pkp = `<div class="panel pkpanel ${pcv ? 'pkfloat' : ''}" style="border-color:var(--spc)"><b>${esc(pk.prompt)}</b>${pk.counts ? (() => { const ks = Object.keys(pk.counts), dn = ks.reduce((s, k) => s + pk.counts[k], 0), tt = pk.total || 4; return `<div class="pkcnt"><span class="pkdots">${'●'.repeat(dn)}${'○'.repeat(Math.max(0, tt - dn))}</span> <b>${dn}/${tt}回選択済み</b>${ks.length ? '：' + ks.map(k => coord(+k.split(',')[0], +k.split(',')[1]) + ' ×' + pk.counts[k]).join('、') : ''}</div>`; })() : ''}${pk.multi ? `<div class="note">${pk.sumLabel ? pk.sumLabel(UI.pk.sel) : `選択中 ${UI.pk.sel.length}`}</div>` : ''}<div class="bar">${pk.multi ? `<button class="btn main" data-act="pkok" ${!pk.validate || pk.validate(UI.pk.sel) ? '' : 'disabled'}>${esc(pk.confirmLabel || '決定')}</button>` : ''}${pk.cancellable === false ? '' : `<button class="btn" data-act="pkcancel">${esc(pk.cancelLabel || 'キャンセル')}</button>`}</div></div>`;
  }
  if (pcv) { pkf = pkp; pkp = ''; } // パソコン：選択の案内とボタンは盤の上に浮かべる
  let selp = '';
  if (UI.selHand != null && p.hand[UI.selHand] && !UI.pk && !pcv) {
    const cid = p.hand[UI.selHand];
    selp = `<div class="panel selinfo">${cardHTML(cid, { cls: 'full' })}<div class="bar"><button class="btn main" data-act="play" ${G.phase === 'main' && !UI.busy && mineTurn ? '' : 'disabled'}>${CARDS[cid].kind === 'curse' ? '解呪' : '使用 / 配置'}</button>${sellOf(cid) != null ? `<button class="btn" data-act="sell" ${G.phase === 'main' && !UI.busy && mineTurn && !p.sellUsed && !(G.opt && G.opt.noShop) ? '' : 'disabled'}>売る（+${sellOf(cid)}）${p.sellUsed ? '※今ターン売却済み' : ''}</button>` : ''}<span class="note">${!mineTurn ? '相手のターンです' : G.phase === 'main' ? '' : 'メインステップのみ使用可'}</span></div></div>`;
  } else if (UI.sel && G.units[UI.sel] && !UI.pk) { const su = G.units[UI.sel], sc = CARDS[su.cid]; selp = MOB() ? `<div class="panel strip"><b class="serif">${esc(sc.name.replace(/（.*）/, ''))}</b><span class="badge">${coord(su.x, su.y)}</span><span class="st-LP">LP${su.lp}</span><span class="st-OP">OP${OP(su)}</span><span class="st-DP">DP${DP(su)}</span><span class="st-SC">SC${su.sc}</span><span class="st-SpC">SpC${su.spc}</span>${statusList(su).map(k => STATUS_ICON[k]).join('')}${su.acted ? '<span class="note">行動済</span>' : ''}<button class="btn sm" data-act="udetail" data-uid="${su.uid}">詳細</button></div>` : `<div class="panel selinfo">${unitDetail(su)}</div>`; }
  if (UI.sel && G.units[UI.sel] && !UI.pk && !UI.selHand) { const su = G.units[UI.sel]; if (su.owner === VW()) selp += unitActions(su, G.phase === 'main' && !UI.busy && mineTurn); }
  $('#app').innerHTML = `<div class="turnbar"><span class="badge serif">ターン${G.turn}　${ap.name}（${ap.count}ターン目）${ONL ? (mineTurn ? '【あなたの番】' : (ONL.ai ? '【AIの番】' : '【相手の番】')) : ''}</span><span class="badge phasebadge">${phaseName}</span>
  <button class="btn main" data-act="toAction" ${G.phase === 'main' && mineTurn ? '' : 'disabled'}>アクションステップへ</button><button class="btn endturn" data-act="endTurn" ${(G.phase === 'main' || G.phase === 'action') && mineTurn ? '' : 'disabled'}>ターン終了</button>
  ${!pcv && ONL && ONL.ai ? `<button class="btn ffbtn ${UI.ffwd ? 'on' : ''}" data-act="ffwd">⏩ 早送り${UI.ffwd ? '：ON' : ''}</button>` : ''}<button class="btn" data-act="grave" data-i="0">先行墓地(${G.players[0].grave.length})</button><button class="btn" data-act="grave" data-i="1">後攻墓地(${G.players[1].grave.length})</button><button class="btn danger" data-act="giveup" ${mineTurn ? '' : 'disabled'}>投了</button></div>${UI.wait ? `<div id="waitfloat">⏳ ${esc(UI.wait)}</div>` : ''}
  <div class="battle ${hh ? 'nohand' : ''}"><div class="bmain">${pkf}<div class="note mob-only" style="margin-bottom:4px">相手（${o.name}）：手札${o.hand.length}枚　山札${o.deck.length}枚　墓地${o.grave.length}枚　<b class="coin">💰${o.coins}</b>　<b class="spcount">スペル使用${o.spellsUsed}回</b>　<b class="spcount">AP${o.ap}</b>　<b class="spcount">アバター${avMv(o.i)}回</b></div>${G.lap || (G.assault && G.assault.turn === G.turn) ? `<div class="note" style="margin-bottom:4px">${G.lap ? '<b class="lapb">🔥二周目：全キャラ狂乱・移動SC-1（アバター除く）</b>' : ''}${G.assault && G.assault.turn === G.turn ? `　<b class="warn">突撃司令：種族「${G.assault.race}」は必ず前進</b>` : ''}</div>` : ''}<div class="foer2row">${zoneLeg ? `<div class="zlegs">${zoneLeg}</div>` : ''}<button class="btn sm" data-act="foeR2">🔍 相手のカード情報</button>${pcv && ONL && ONL.ai ? `<button class="btn sm ffbtn ${UI.ffwd ? 'on' : ''}" data-act="ffwd">⏩ 早送り${UI.ffwd ? '：ON' : ''}</button>` : ''}</div>
  <div class="boardwrap"><div class="rowlabels">${[0, 1, 2, 3, 4, 5, 6].map(ry => `<span>${String.fromCharCode(65 + (flip ? 6 - ry : ry))}</span>`).join('')}</div><div class="board${flip ? ' flip' : ''}">${cells}</div><div></div><div class="collabels">${[0, 1, 2, 3, 4, 5, 6].map(rx => `<span>${(flip ? 6 - rx : rx) + 1}</span>`).join('')}</div></div>
  <div class="note mob-only" style="margin-top:4px">自分（${p.name}）：手札${p.hand.length}枚　山札${p.deck.length}枚　墓地${p.grave.length}枚　非公開${hiddenCards(p.i).length}/5枚　<b class="coin">💰${p.coins}</b>　<b class="spcount">スペル使用${p.spellsUsed}回</b>　<b class="spcount">AP${p.ap}</b>　<b class="spcount">アバター${avMv(p.i)}回</b>　配置：通常${p.summons}/1${p.extra ? `＋増援${p.extra}` : ''}${p.goblinSlots ? `＋ゴブリン${p.goblinSlots}` : ''}</div></div>
  <div class="bside"><div id="hovp"></div>${pkp}${selp}<div class="panel desk-only logp"><b class="serif">戦況ログ</b><div class="log">${G.log.slice(0, 60).map(l => `<div>${esc(l)}</div>`).join('')}</div></div>${pcv ? handPC : ''}</div>
  ${pcv ? '' : `<div class="bhand ${hh ? 'hid' : ''}"><h3 style="margin:0 0 2px">${p.name}の手札（${p.hand.length}）${hh ? `<span class="note">　${UI.hideHand ? '非表示中' : '選択中のため一時的に非表示'}</span>` : ''}</h3>${hh ? '' : `<div class="hand">${hand}</div>`}</div>`}
  <div class="bshop"><div class="panel desk-only binfo"><b class="serif">自分（${p.name}）</b><div class="kv">山札${p.deck.length}／墓地${p.grave.length}／手札${p.hand.length}／非公開${hiddenCards(p.i).length}/5<br><b class="coin">💰${p.coins}</b>　<b class="spcount">スペル使用${p.spellsUsed}回</b>　<b class="spcount">AP${p.ap}</b>　<b class="spcount">アバター${avMv(p.i)}回</b><br>配置：通常${p.summons}/1${p.extra ? `＋増援${p.extra}` : ''}${p.goblinSlots ? `＋ゴブリン${p.goblinSlots}` : ''}</div><hr style="border:0;border-top:1px solid #3a4046"><b class="serif">相手（${o.name}）</b><div class="kv">山札${o.deck.length}／墓地${o.grave.length}／手札${o.hand.length}<br><b class="coin">💰${o.coins}</b>　<b class="spcount">スペル使用${o.spellsUsed}回</b>　<b class="spcount">AP${o.ap}</b>　<b class="spcount">アバター${avMv(o.i)}回</b></div></div>${shopHTML(p, G.phase === 'main' && !UI.busy && mineTurn)}</div></div>
  <details class="panel mob-only"><summary class="serif">ログ・山札 ${p.deck.length}枚・墓地 ${p.grave.length}枚・スペル使用 自${p.spellsUsed}／相${o.spellsUsed}・AP 自${p.ap}／相${o.ap}・アバター移動 自${avMv(p.i).slice(2)}／相${avMv(o.i).slice(2)}</summary><div class="log">${G.log.slice(0, 40).map(l => `<div>${esc(l)}</div>`).join('')}</div></details>`;
  paintTh(); pcEnhance();
}

/* 再描画（ターン切り替え時など）で、スマホの手札の横スクロール位置が左端に戻らないようにする */
{ const _renderBattle = renderBattle; renderBattle = function () { const h = document.querySelector('.battle .hand'), x = h ? h.scrollLeft : 0, y = window.scrollY; const r = _renderBattle.apply(this, arguments); if (x) { const h2 = document.querySelector('.battle .hand'); if (h2) h2.scrollLeft = x; } if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y); return r; }; }
/* ---------- パソコン専用：操作を減らす補助 ---------- */
function fitBoard() { // パソコン：盤が画面に収まるようマスの大きさを自動調整（スクロール不要に）
  if (!PCV() || screen !== 'battle') return;
  const b = document.querySelector('.battle'), c = document.querySelector('.board .cell'), bm = document.querySelector('.bmain'), sd = document.querySelector('.bside'); if (!b || !c || !bm) return;
  if (sd) { document.documentElement.style.setProperty('--sideh', Math.max(300, window.innerHeight - sd.getBoundingClientRect().top - 12) + 'px'); const hg = sd.querySelector('.hgrid'); if (hg) document.documentElement.style.setProperty('--hz', Math.max(0.3, ((hg.clientWidth - 18) / 4) / 190).toFixed(3)); hg.style.minHeight = ''; const pr = document.createElement('div'); pr.className = 'hcard'; pr.style.cssText = `visibility:hidden;position:absolute;width:${(hg.clientWidth - 18) / 4}px`; pr.innerHTML = cardHTML(Object.keys(CARDS)[0], { cls: 'sm' }); hg.appendChild(pr); const ch = pr.getBoundingClientRect().height; pr.remove(); if (ch > 20) hg.style.minHeight = (ch * 2 + 6).toFixed(1) + 'px'; } // 手札が1段でも、手札欄は縦2段分の高さに固定（戦況ログの大きさを一定に）
  b.style.removeProperty('--cs'); let cs = c.getBoundingClientRect().height;
  for (let k = 0; k < 4; k++) {
    const lastVis = [...bm.children].reverse().find(e => e.offsetHeight > 0) || bm.lastElementChild;   // 非表示（スマホ専用）の要素は無視
    const over = lastVis.getBoundingClientRect().bottom + 20 - window.innerHeight; if (Math.abs(over) <= 3) break;
    const n = Math.max(36, Math.min(150, cs - over / 7)); if (Math.abs(n - cs) < 0.5) break; cs = n; b.style.setProperty('--cs', cs.toFixed(1) + 'px');
  }
}
function selPreview() { // 手札を選んでいる間、マウスが外れても選択中カードの詳細を左上に表示
  const hp = document.getElementById('hovp'); if (!PCV() || !G || !hp || hp.dataset.k || UI.selHand == null || UI.pk) return;
  const cid = G.players[VW()].hand[UI.selHand]; if (!cid) return;
  hp.dataset.k = 's' + UI.selHand; hp.innerHTML = `<div class="panel">${cardHTML(cid, { cls: 'full' })}</div>`; if (hp.parentElement) hp.parentElement.classList.add('hov');
}
window.addEventListener('resize', () => { try { fitBoard(); } catch (e) { } });
function pcEnhance() {
  document.querySelectorAll('.hpop').forEach(e => e.remove());
  if (PCV() && G) { const sh = document.querySelector('.bshop'); if (sh && !sh.querySelector('.kbdp')) sh.insertAdjacentHTML('beforeend', '<div class="panel desk-only kbdp"><b>⌨ キーボード操作</b><br><kbd>1</kbd>〜<kbd>8</kbd> 表示中の手札を選ぶ　<kbd>←</kbd><kbd>→</kbd> 手札のページ<br><kbd>Enter</kbd> 使用／配置<br><kbd>A</kbd> アクションステップへ　<kbd>E</kbd> ターン終了<br><kbd>Esc</kbd> 取り消し<br>確認ダイアログは <kbd>1</kbd><kbd>2</kbd>…／<kbd>Enter</kbd><br>右クリックで詳細、ダブルクリックで使用。空きマス長押しで盤を拡大</div>'); try { fitBoard(); selPreview(); } catch (e) { } }
  if (!PCV() || !G || UI.pk || UI.selHand == null) return;
  const p = G.players[VW()], cid = p.hand[UI.selHand], sel = document.querySelector('.hcard.sel'); if (!cid || !sel) return;
  const mt = !ONL || G.active === ONL.me, okm = G.phase === 'main' && !UI.busy && mt;
  const d = document.createElement('div'); d.className = 'hpop';
  d.innerHTML = `<button class="btn main" data-act="play" ${okm ? '' : 'disabled'}>${CARDS[cid].kind === 'curse' ? '解呪' : '使用 / 配置'}</button>${sellOf(cid) != null ? `<button class="btn" data-act="sell" ${okm && !p.sellUsed && !(G.opt && G.opt.noShop) ? '' : 'disabled'}>売る（+${sellOf(cid)}）</button>` : ''}<span class="note">${!mt ? '相手のターンです' : G.phase === 'main' ? 'ダブルクリックでも使用' : 'メインステップのみ使用可'}</span>`;
  document.body.appendChild(d);
  const r = sel.getBoundingClientRect(); d.style.left = Math.max(8, Math.min(r.left, window.innerWidth - d.offsetWidth - 8)) + 'px'; const hpn = document.querySelector('.handp'); d.style.bottom = (window.innerHeight - (hpn ? hpn.getBoundingClientRect().top : r.top) + 6) + 'px';
}
function hoverPreview(e) {
  if (!PCV() || !G || screen !== 'battle') return;
  const hp = document.getElementById('hovp'); if (!hp) return;
  let html = '';
  const h = e.target.closest && e.target.closest('.hcard'), c = e.target.closest && e.target.closest('.cell');
  if (h) { const cid = G.players[VW()].hand[+h.dataset.i]; if (cid) html = cardHTML(cid, { cls: 'full' }); }
  else if (c) {
    const x = +c.dataset.x, y = +c.dataset.y; let t = at(x, y);
    const hm = U().find(q => q.hidden && !q.dead && q.owner === VW() && q.x === x && q.y === y); if (hm && (!t || t.hidden)) t = hm;
    if (t && (!t.hidden || t.owner === VW())) html = unitDetail(t);
  }
  const key = html ? (h ? 'h' + h.dataset.i : 'c' + c.dataset.x + c.dataset.y) : '';
  if (hp.dataset.k === key) return; hp.dataset.k = key;
  hp.innerHTML = html ? `<div class="panel">${html}</div>` : '';
  const side = hp.parentElement; if (side) side.classList.toggle('hov', !!html);
  if (!html) selPreview();
}
document.addEventListener('mouseover', hoverPreview);
document.addEventListener('mouseout', e => { if (!e.relatedTarget || !(e.relatedTarget.closest && e.relatedTarget.closest('.hcard,.cell'))) { const hp = document.getElementById('hovp'); if (hp && hp.dataset.k) { hp.dataset.k = ''; hp.innerHTML = ''; hp.parentElement.classList.remove('hov'); selPreview(); } } });
document.addEventListener('dblclick', e => { if (!PCV() || !e.target.closest('.hcard')) return; const b = document.querySelector('.hpop [data-act=play]:not([disabled])'); if (b) b.click(); });
document.addEventListener('keydown', e => {
  if (!PCV() || !G || screen !== 'battle') return;
  const t = e.target; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
  const dl = document.getElementById('dlg'), mo = document.getElementById('modal'), modalOpen = mo && mo.style.display === 'flex';
  if (dl && dl.style.display === 'flex' && !e.ctrlKey && !e.metaKey && !e.altKey) { // 確認ダイアログ：数字キーで選択、Enterで既定
    const bs = [...dl.querySelectorAll('.dbtn button[data-i]')];
    if (bs.length && !dl.querySelector('.pickbox')) { if (/^[1-9]$/.test(e.key) && bs[+e.key - 1]) { e.preventDefault(); bs[+e.key - 1].click(); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (dl.querySelector('.dbtn button.main[data-i]') || bs[0]).click(); } }
    return;
  }
  if (!modalOpen && !UI.pk && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const k = e.key.toLowerCase(), click = s => { const b = document.querySelector(s); if (b && !b.disabled) { e.preventDefault(); b.click(); return true; } return false; };
    if (/^[1-8]$/.test(k)) { const hc = document.querySelectorAll('.hcard')[+k - 1]; if (hc) { e.preventDefault(); hc.click(); } return; }
    if (k === 'arrowleft') { click('[data-act=hpage][data-d="-1"]'); return; }
    if (k === 'arrowright') { click('[data-act=hpage][data-d="1"]'); return; }
    if (k === 'enter') { click('.hpop [data-act=play]'); return; }
    if (k === 'a') { click('[data-act=toAction]'); return; }
    if (k === 'e') { click('[data-act=endTurn]'); return; }
  }
  if (e.key === 'Escape') {
    { const bf = document.getElementById('bfull'); if (bf) { bf.remove(); return; } }
    const m = document.getElementById('modal');
    if (m && m.style.display === 'flex') { m.style.display = 'none'; return; }
    if (UI.pk) { if (UI.pk.o.cancellable !== false) finishPick(null); return; }
    if (UI.selHand != null || UI.sel) { UI.selHand = null; UI.sel = null; renderBattle(); }
  } else if (e.key === 'Enter' && UI.pk && UI.pk.o.multi && (!UI.pk.o.validate || UI.pk.o.validate(UI.pk.sel))) { e.preventDefault(); finishPick(UI.pk.sel); }
});
function eqBtns(u) {
  const ids = [...new Set([...wps(u), ...u.attach.map(a => a.cid)].filter(Boolean))];
  return ids.length ? `<div class="eqrow">${ids.map(id => `<button type="button" class="btn sm eqb" data-act="eqdetail" data-wcid="${id}" data-uid="${u.uid}">${CARDS[id].kind === 'item' ? '⚔' : '✦'} ${esc(CARDS[id].name)}　カードを見る ▶</button>`).join('')}</div>` : '';
}
function unitDetail(u) {
  const c = CARDS[u.cid];
  const sts = statusList(u).map(k => `<button type="button" class="tag bad stbtn" data-st="${k}">${STATUS_ICON[k]} ${STATUS_NAME[k]}${k === 'poison' && u.st.poison > 1 ? '×' + u.st.poison : ''}</button>`).join('') || '<span class="note">なし</span>';
  const desc = statusList(u).map(k => `<div class="note">${STATUS_DESC[k]}</div>`).join('');
  const buffs = [];
  if (u.dpBonus) buffs.push(`生贄によるDP+${u.dpBonus}`);
  if (u.adapt && u.adapt.length) buffs.push(`適応で得た属性：${u.adapt.join('・')}`);
  if (G.lap && CARDS[u.cid].kind === 'char') buffs.push('二周目突入：「狂乱」を得る・移動のSC-1');
  for (const b of u.buffs) buffs.push(`${b.k.toUpperCase()}+${b.amt}（一時）`);
  if (u.weapon) buffs.push(`装備：${wps(u).map(c => CARDS[c].name).join('・')}`);
  if (dualPen(u)) buffs.push('盾と他の武器を同時装備：移動のSC+1');
  if (armorDual(u)) buffs.push('鎧と他の武器を同時装備：ターン終了時のSC回復-1');
  if (hasSA(u) && CARDS[u.cid].spc >= 2) buffs.push('盾・鎧の装備：元のSpCが1まで下がる');
  if (resistMax(u) > 1 && !abU(u, 'superResist')) buffs.push(`魔法耐性${resistMax(u)}（1ターンに${resistMax(u)}回）`);
  if (wps(u).length && abU(u, 'heroDiag') && !u.diagUsed) buffs.push('斜め移動可（ゲーム中1回）');
  if (u.tk) for (const [k, ns] of Object.entries(u.tk)) { const c0 = G.players[u.owner].count, now = ns.includes(c0), nxt = ns.includes(c0 + 1), later = ns.some(n => n > c0 + 1); const nm2 = { frenzy: '発狂：「狂乱」', ambush: '奇襲：「ふいうち」', chase: '追跡：「ハンティング」', mutate: '変異：斜め移動のみ' }[k]; if (nm2 && (now || nxt || later)) buffs.push(`${nm2}（${[now ? 'このターン' : '', nxt ? '次のターン' : '', later ? 'その先のターン' : ''].filter(Boolean).join('と')}）`); }
  if (u.agile === G.turn) buffs.push('俊敏：配置したターンから移動できる');
  if (u.k2 && abC(u.cid, 'knightCmd')) buffs.push('騎士団長：行動回数2回（1ターンに2回移動すると1回に戻る）');
  for (const a of u.attach) buffs.push(`${CARDS[a.cid].name}${a.since > G.players[u.owner].count ? '（次のターンから有効）' : ''}`);
  return `<b class="serif">${esc(c.name)}</b> <span class="note">（${G.players[u.owner].name}）</span><div class="kv"><span class="st-LP">LP ${u.lp}/${baseLP(u)}</span>　<span class="st-OP">OP ${OP(u)}</span>　<span class="st-DP">DP ${DP(u)}</span>　<span class="st-SC">SC ${u.sc}/${baseSC(u)}</span>　<span class="st-SpC">SpC ${u.spc}/${baseSpC(u)}</span>${isAv(u) ? `　<span class="note">移動 残り${avLeft(u)}/${avMax(u)}回</span>` : ''}${baseRSpC(u) ? `　<span class="st-SpC">耐性SpC ${u.rspc || 0}/${baseRSpC(u)}</span><br><span class="note">耐性SpC：魔法耐性・超魔法耐性の支払い専用。SpCより先に使う。</span>` : ''}${armorTotal(u) ? `<br><span class="armor">装甲値 ${armorTotal(u)}（LPとは別の値。受けるダメージを先に肩代わりする）</span>` : ''}<br><b>状態異常</b> ${sts}${desc}<br><b>強化・装備</b> ${buffs.join('、') || 'なし'}${eqBtns(u)}<br><b>位置</b> ${coord(u.x, u.y)}　<b>領域</b> ${{ home: 'ホームテリトリー', border: 'ボーダーゾーン', enemy: 'エネミーテリトリー' }[terr(u)]}　${u.acted ? '<b>行動済</b>' : '未行動'}${u.placedAt === G.turn && !isAv(u) ? '　（配置したターン）' : ''}</div>${c.txt.map(t => `<p class="note">${esc(t)}</p>`).join('')}<div class="note">長押しでカード全体を表示</div>`;
}
function showDetail(cid, uid, backUid) {
  const el = $('#modal');
  let extra = '';
  if (uid && G && G.units[uid]) extra = `<div class="panel" style="max-width:300px">${unitDetail(G.units[uid])}</div>`;
  el.innerHTML = `<div class="mbox detail"><div class="mrow">${cardHTML(cid, { cls: 'full lg' + (uid && G && G.units[uid] ? ' own' + G.units[uid].owner : '') })}${extra}</div><div class="bar" style="justify-content:flex-end">${backUid && G.units[backUid] ? `<button class="btn" data-act="udetail" data-uid="${backUid}">◀ ${esc(CARDS[G.units[backUid].cid].name)}に戻る</button>` : ''}<button class="btn main" data-act="closeModal">閉じる</button></div></div>`;
  el.style.display = 'flex';
}
function shopHTML(p, can) {
  if (G.opt && G.opt.noShop) return '<div class="panel shop"><b class="serif">🏪 アイテムショップ</b><div class="note warn">このステージではショップは使えません（売る・買うはできません）</div></div>';
  const items = shopItems();
  if (!items.length) return '';
  const row = (s, k) => `<div class="shoprow${s.sold ? ' sold' : ''}"><span class="n" data-card="${s.cid}">${esc(CARDS[s.cid].name)}<small>（R${CARDS[s.cid].rank}）</small></span><b>💰${s.price}</b><button class="btn sm" data-act="buy" data-k="${k}" ${!can || s.sold || p.coins < s.price || !canBuyRight(p) ? 'disabled' : ''}>${s.sold ? '売切' : '購入'}</button></div>`;
  const n = G.shop.length;
  return `<div class="panel shop"><b class="serif">🏪 アイテムショップ</b> <span class="note">所持💰${p.coins}</span><div class="note">購入権：${p.freeBuy > 0 ? '無料の購入権あり（1回）' : p.hand.includes('shopTicket') ? 'ショップチケット×' + p.hand.filter(c => c === 'shopTicket').length : '<span class="warn">なし（ショップチケットが必要）</span>'}</div>${G.shop.map((s, k) => row(s, k)).join('')}${G.shopUsed && G.shopUsed.length ? `<div class="note" style="margin-top:6px">売却品（売られたカード・買値。2往復で消えます）</div>${G.shopUsed.map((s, k) => row(s, n + k)).join('')}` : ''}<div class="note">ターンが1往復するたびに入れ替わります（共有・各1個）</div></div>`;
}
function showHandSheet(i) {
  const p = G.players[VW()], cid = p.hand[i]; if (!cid) return;
  const mineTurn = !ONL || G.active === ONL.me, can = G.phase === 'main' && !UI.busy && mineTurn;
  const el = $('#modal');
  el.innerHTML = `<div class="mbox"><div style="display:flex;justify-content:center">${cardHTML(cid, { cls: 'full lg' })}</div><div class="bar" style="justify-content:center"><button class="btn main" data-act="sheetPlay" data-i="${i}" ${can ? '' : 'disabled'}>${CARDS[cid].kind === 'curse' ? '解呪' : '使用 / 配置'}</button>${sellOf(cid) != null ? `<button class="btn" data-act="sheetSell" data-i="${i}" ${can && !p.sellUsed ? '' : 'disabled'}>売る（+${sellOf(cid)}）</button>` : ''}<button class="btn" data-act="closeModal">閉じる</button></div>${can ? '' : `<div class="note" style="text-align:center">${!mineTurn ? '相手のターンです' : 'メインステップのみ使用できます'}</div>`}</div>`;
  el.style.display = 'flex';
}
function showFoeR2(tab) { // 相手のカード情報：「R2カード」（デッキのキャラ以外のランク2）と「手札の奥義」を分けて見る
  tab = tab === 'ougi' || tab === 'curse' ? tab : 'r2';
  const o = G.players[1 - VW()], el = $('#modal'), cnt = {};
  const tabs = `<div class="bar" style="justify-content:flex-start;margin-bottom:6px"><button class="btn sm${tab === 'r2' ? ' main' : ''}" data-act="foeR2" data-tab="r2">R2カード</button><button class="btn sm${tab === 'ougi' ? ' main' : ''}" data-act="foeR2" data-tab="ougi">手札の奥義</button><button class="btn sm${tab === 'curse' ? ' main' : ''}" data-act="foeR2" data-tab="curse">相手の呪い</button></div>`;
  let body;
  if (tab === 'r2') {
    o.deckList.forEach(c => { if (CARDS[c].kind !== 'char' && CARDS[c].rank === 2) cnt[c] = (cnt[c] || 0) + 1; });
    const ids = Object.keys(cnt);
    body = `<h3>${esc(o.name)}のデッキのランク2カード（キャラ以外）</h3><p class="note">デッキに入っているカードの一覧です。いま手札にあるか、山札・墓地のどこにあるかは分かりません。</p><div class="grid">${ids.map(c => `<div style="position:relative">${cardHTML(c, { cls: 'sm' })}<b class="badge" style="position:absolute;right:2px;top:2px">×${cnt[c]}</b></div>`).join('') || '<p class="note">キャラ以外のランク2カードは入っていません</p>'}</div>`;
  } else if (tab === 'curse') {   // 相手に与えた呪い（山札・手札・墓地にあるもの。解呪されたものはデッキ外へ送られるので含めない）
    const where = {};
    for (const [k, nm] of [['deck', '山札'], ['hand', '手札'], ['grave', '墓地']]) for (const c of o[k]) if (CARDS[c].kind === 'curse') { cnt[c] = (cnt[c] || 0) + 1; (where[c] = where[c] || { 山札: 0, 手札: 0, 墓地: 0 })[nm]++; }
    const ids = Object.keys(cnt), total = ids.reduce((a, c) => a + cnt[c], 0);
    body = `<h3>${esc(o.name)}の呪い（合計 ${total}枚）</h3><p class="note">${esc(o.name)}に与えた呪いの種類と枚数です。解呪された呪いはデッキ外へ送られるため、含みません。</p><div class="grid">${ids.map(c => `<div style="position:relative">${cardHTML(c, { cls: 'sm' })}<b class="badge" style="position:absolute;right:2px;top:2px;font-size:15px">×${cnt[c]}</b></div>`).join('') || '<p class="note">相手に与えている呪いはありません</p>'}</div>`;
  } else {
    o.hand.forEach(c => { if (CARDS[c].token && CARDS[c].kind === 'tech') cnt[c] = (cnt[c] || 0) + 1; });
    const ids = Object.keys(cnt);
    body = `<h3>${esc(o.name)}の手札にある奥義</h3><p class="note">いま相手の手札にある奥義（デッキ外から加えたテクニック）です。それ以外の手札は見えません。</p><div class="grid">${ids.map(c => `<div style="position:relative">${cardHTML(c, { cls: 'sm' })}<b class="badge" style="position:absolute;right:2px;top:2px">×${cnt[c]}</b></div>`).join('') || '<p class="note">相手の手札に奥義はありません</p>'}</div>`;
  }
  el.innerHTML = `<div class="mbox foebox">${tabs}${body}<div class="bar" style="justify-content:flex-end"><button class="btn main" data-act="closeModal">閉じる</button></div></div>`;
  el.style.display = 'flex';
}
function showGrave(i) {
  const g = G.players[i].grave, el = $('#modal');
  el.innerHTML = `<div class="mbox"><h3>${G.players[i].name}の墓地（${g.length}枚）</h3><div class="grid">${g.map(c => cardHTML(c, { cls: 'sm' })).join('') || '<p class="note">墓地は空です</p>'}</div><div class="bar" style="justify-content:flex-end"><button class="btn main" data-act="closeModal">閉じる</button></div></div>`;
  el.style.display = 'flex';
}

/* ---------- 操作 ---------- */
async function guarded(fn) {
  if (UI.busy) return; UI.busy = true; UI.sel = null; UI.selHand = null;
  try { await fn(); } catch (e) { console.error(e); UI.toast('エラー：' + e.message); }
  UI.busy = false; if (G) afterAction();
}
function onCell(x, y) {
  if (!G || G.over != null) return;
  if (UI.pk) {
    const pk = UI.pk, k = x + ',' + y;
    if (!pk.o.cells.some(c => c[0] === x && c[1] === y)) { if (pk.o.lockMsg) UI.toast(pk.o.lockMsg); return; }
    if (!pk.o.multi) return finishPick([[x, y]]);
    const i = pk.sel.findIndex(c => c[0] === x && c[1] === y);
    if (i >= 0) pk.sel.splice(i, 1); else pk.sel.push([x, y]);
    return renderBattle();
  }
  { // 「警戒」の印がついた相手の非公開カードは、押すといつでも中身を確認できる（選択中のキャラクター・カードがあるときは通常の操作を優先）
    const vw = VW(), anyVis = U().some(u => !u.dead && !u.hidden && u.x === x && u.y === y), tr = G.traps && G.traps[x + ',' + y];
    let free = UI.selHand == null; // キャラクターを選んでいても、そのマスが移動・攻撃先でなければ確認できる
    if (free && UI.sel) { const su = G.units[UI.sel]; free = !su || G.phase !== 'action' || !movesFor(su).find(m => m.x === x && m.y === y); }
    const fm = free && !anyVis ? U().find(u => u.hidden && !u.dead && u.marked && u.owner !== vw && u.x === x && u.y === y) : null;
    const ft = free && !anyVis && !fm && tr && tr.hidden && tr.marked && tr.owner !== vw ? tr : null;
    const pc = fm ? fm.cid : ft ? (ft.spell || 'thornTrap') : null;
    if (pc) { UI.peek(vw, pc, coord(x, y)); return; }
  }
  if (UI.busy || G.phase === 'start') return;
  let t = at(x, y);
  { const sk = x + ',' + y, sp = G.traps && G.traps[sk], vis = t && !t.hidden ? t : null, hm = U().find(u => u.hidden && !u.dead && u.owner === VW() && u.x === x && u.y === y); // 伏せたスペルを選ぶと使用できる（メインステップのみ）
    if (UI.skipSet) UI.skipSet = false; // 「キャラクターを選択」を選んだあとの再入場では、確認を出さない
    else if (sp && sp.spell && sp.owner === VW() && G.phase === 'main' && G.active === VW()) { // メインステップ以外では、伏せたスペルは反応しない（移動などは通常どおり）
      const un = vis || hm;
      if (!un) return useSetAt(sk);
      // 同じマスに2枚のカードが重なっているときは、どちらを使うか選ぶ
      const sn = '設置スペル「' + CARDS[sp.spell].name + '」を使用', cn = 'キャラクター「' + CARDS[un.cid].name + '」を選択';
      return localAsk('このマスには2枚のカードがあります。どちらにしますか？', [sn, cn, 'やめる']).then(a => { if (a === sn) { UI.sel = null; UI.selHand = null; doAct({ t: 'useSet', k: sk }); } else if (a === cn) { UI.skipSet = true; onCell(x, y); } });
    } }
  const hMine = U().find(u => u.hidden && !u.dead && u.owner === VW() && u.x === x && u.y === y);
  if (hMine && (!t || t.owner !== VW() || t.hidden || UI.sel === t.uid)) t = hMine;
  if (UI.sel && G.units[UI.sel] && G.phase === 'action') {
    const u = G.units[UI.sel], mv = movesFor(u).find(m => m.x === x && m.y === y);
    if (mv && (!ONL || G.active === ONL.me)) return doAct({ t: 'move', uid: u.uid, x, y });
  }
  if (t && t.owner === VW()) {
    const abs = (!ONL || G.active === ONL.me) ? clickAbilities(t) : [];
    if (abs.length) { // 先に効果を発動するか質問し、キャンセルしたら移動先の表示を見られるようにする（効果が複数あるときは順に質問する）
      UI.sel = null; UI.selHand = null; renderBattle();
      (async () => {
        if (abs.length === 1) { const r = await localAsk(abs[0].q, ['発動する', 'キャンセル']); if (r === '発動する') { doAct({ t: abs[0].t, uid: t.uid }); return; } }
        else { // 効果が複数あるときは、神官のように効果ごとのボタンを並べて選ばせる
          const LB = { throw: '投擲', twoAct: '2回行動', angelFetch: 'カードを加える', priest: '神官の効果', burn: '焼却を得る', frenzyGet: '発狂を加える', agileGet: '俊敏を加える', moon: '月光', archer: '弓使い', flame: '烈火剣', scout: '警戒' };
          const lab = abs.map(a => LB[a.t] || a.t), r = await localAsk(`${CARDS[t.cid].name}：使う効果を選択してください`, [...lab, 'キャンセル']);
          const i = lab.indexOf(r); if (i >= 0) { doAct({ t: abs[i].t, uid: t.uid }); return; }
        }
        if (G && G.over == null) { UI.sel = t.uid; renderBattle(); }
      })();
      return;
    }
    UI.sel = t.uid; UI.selHand = null; renderBattle();
  } else if (t && !t.hidden) { UI.sel = t.uid; UI.selHand = null; renderBattle(); }
  else { UI.sel = null; renderBattle(); }
}
function onClick(e) {
  SFX.unlock();
  if (e.target.closest && e.target.closest('[data-card]')) SFX.play('switch');
  const stEl = e.target.closest('[data-st]');
  if (stEl) { e.stopPropagation(); e.preventDefault(); lpFired = false; showStatus(stEl.dataset.st); return; }
  if (e.target.closest('#kwpop')) return; // 語彙説明を閉じるタップでは、下のカード詳細は閉じない
  const kgEl = e.target.closest('[data-kg]');
  if (kgEl) { e.stopPropagation(); e.preventDefault(); lpFired = false; showGloss(kgEl.dataset.kg); return; }
  const kwEl = e.target.closest('[data-kw]');
  if (kwEl) { e.stopPropagation(); e.preventDefault(); lpFired = false; showKeyword(kwEl.dataset.kw); return; }
  if (lpFired) { lpFired = false; return; }
  { const md = $('#modal'); if (md && md.style.display !== 'none' && md.querySelector('.mbox.detail') && !e.target.closest('[data-act]')) { md.style.display = 'none'; return; } }
  if (PCV() && G && UI.selHand != null && !UI.pk && !e.target.closest('.hpop,.hcard,[data-act=hpage],#dlg,#modal,#bfull')) { // 使用/配置ボタン：他の場所をクリックで消す
    UI.selHand = null; const hp = document.getElementById('hovp'); if (hp) { delete hp.dataset.k; hp.innerHTML = ''; if (hp.parentElement) hp.parentElement.classList.remove('hov'); }
    if (!e.target.closest('[data-act]')) { renderBattle(); return; }
  }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const a = el.dataset.act;
  if (['start', 'startAI', 'mkRoom', 'joinRoom'].includes(a) && deckLocked()) { UI.toast('対戦中です。決着がつくまで他の対戦は始められません（対戦画面で投了すると終了できます）'); return; }
  if (e.target.closest('[data-card]')) { /* カードに触れた音は上で鳴らし済み */ } else if (['hand', 'cell', 'sheetHand', 'grave'].includes(a)) SFX.play('select'); else if (['toAction', 'endTurn', 'play', 'pkok', 'buy', 'sell', 'sheetSell'].includes(a)) SFX.play('tick');
  switch (a) {
    case 'nav': screen = el.dataset.s; show(); break;
    case 'detail': showDetail(el.dataset.card); break;
    case 'sheetPlay': $('#modal').style.display = 'none'; playUI(+el.dataset.i); break;
    case 'eqdetail': $('#modal').style.display = 'none'; showDetail(el.dataset.wcid, null, +el.dataset.uid); break;
    case 'udetail': $('#modal').style.display = 'none'; showDetail(G.units[+el.dataset.uid].cid, +el.dataset.uid); break;
    case 'cardView': F.view = el.dataset.v === 'sm' ? 'sm' : 'full'; try { localStorage.setItem('bg_cardView_v1', F.view); } catch (e) { } renderCards(); break;
    case 'goDeck': { const t = $('#deckpanel'); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); } break;
    case 'goPool': window.scrollTo({ top: 0, behavior: 'smooth' }); break;
    case 'closeModal': $('#modal').style.display = 'none'; $('#modal').onclick = null; if (UI._peekRes) { const r = UI._peekRes; UI._peekRes = null; r(); } break;
    case 'deckKind': B.kind = el.dataset.v === 'free' ? 'free' : 'my'; if (B.kind === 'my') B.F.own = 'own'; renderBuilder(); break;
    case 'inc': { const id = el.dataset.id; if (B.kind === 'my' && !ownedNow(id)) { UI.toast('マイデッキには、所持していないカードは入れられません'); break; } B.list[id] = (B.list[id] || 0) + 1; renderBuilder(); break; }
    case 'dec': { const id = el.dataset.id; if (B.list[id] > 1) B.list[id]--; else delete B.list[id]; renderBuilder(); e.stopPropagation(); break; }
    case 'newDeck': if (deckLocked()) { UI.toast('対戦中はデッキの作成・保存・削除はできません'); break; } B.id = null; B.name = '新しいデッキ'; B.list = {}; B.kind = 'my'; B.F.own = 'own'; renderBuilder(); break;
    case 'dupDeck': if (deckLocked()) { UI.toast('対戦中はデッキの作成・保存・削除はできません'); break; } B.id = null; B.name = ($('#dname').value || 'デッキ') + '（複製）'; renderBuilder(); break;
    case 'delDeck': if (deckLocked()) { UI.toast('対戦中はデッキの作成・保存・削除はできません'); break; } { const did = B.id, dn = (userDecks.find(d => d.id === did) || {}).name; if (!did) { UI.toast('削除できるのは保存済みのデッキです（読み込むか保存してください）'); break; }
      localAsk(`デッキ「${dn}」を削除しますか？（元に戻せません）`, ['削除する', 'キャンセル']).then(r => { if (r !== '削除する') return; userDecks = userDecks.filter(d => d.id !== did); saveDecks(); if (B.id === did) { B.id = null; B.list = {}; B.name = '新しいデッキ'; B.src = null; } UI.toast(`「${dn}」を削除しました`); renderBuilder(); }); break; }
    case 'saveDeck': if (deckLocked()) { UI.toast('対戦中はデッキの作成・保存・削除はできません'); break; } saveDeckAs(false); break;
    case 'saveAs': if (deckLocked()) { UI.toast('対戦中はデッキの作成・保存・削除はできません'); break; } saveDeckAs(true); break;
    case 'start': startBattle(); break;
    case 'startAI': startAI(); break;
    case 'cell': onCell(+el.dataset.x, +el.dataset.y); break;
    case 'hand': if (UI.pk || UI.busy || G.phase === 'start') break; if (MOB()) { showHandSheet(+el.dataset.i); break; } { const i = +el.dataset.i; if (UI.selHand === i && G.phase === 'main' && (!ONL || G.active === ONL.me)) playUI(i); else { UI.selHand = i; UI.sel = null; renderBattle(); } } break;
    case 'reveal': doAct({ t: 'reveal', uid: +el.dataset.uid }); break;
    case 'flame': doAct({ t: 'flame', uid: +el.dataset.uid }); break;
    case 'archer': doAct({ t: 'archer', uid: +el.dataset.uid }); break;
    case 'scout': doAct({ t: 'scout', uid: +el.dataset.uid }); break;
    case 'play': { const i = UI.selHand; if (i != null) playUI(i); } break;
    case 'sell': { const i = UI.selHand; if (i != null) { UI.selHand = null; confirmSell(i); } } break;
    case 'sheetSell': $('#modal').style.display = 'none'; confirmSell(+el.dataset.i); break;
    case 'buy': { const k = +el.dataset.k, s = shopItems()[k]; if (!s) break; localAsk(`「${CARDS[s.cid].name}」を💰${s.price}で購入します。よろしいですか？`, ['購入する', 'やめる']).then(y => { if (y === '購入する') doAct({ t: 'buy', k }); }); } break;
    case 'pkok': if (UI.pk && (!UI.pk.o.validate || UI.pk.o.validate(UI.pk.sel))) finishPick(UI.pk.sel); break;
    case 'pkcancel': finishPick(null); break;
    case 'toAction': UI.selHand = null; doAct({ t: 'toAction' }); break;
    case 'endTurn': { const f = own(VW()).filter(mustMove); if (f.length) { UI.toast('必ず移動しなければならないキャラクターがいます：' + f.map(nm).join('、')); break; } doAct({ t: 'end' }); } break;
    case 'grave': showGrave(+el.dataset.i); break;
    case 'foeR2': showFoeR2(el.dataset.tab || 'r2'); break;
    case 'zone': { const k = el.dataset.z, off = zOnNow(k); Store.set('bgZone_' + k, off ? '0' : '1'); UI['zoneOff_' + k] = off; UI.render(); break; }
    case 'hpage': UI.handPage = (UI.handPage || 0) + (+el.dataset.d); UI.render(); break;
    case 'ffwd': UI.ffwd = !UI.ffwd; UI.render(); break; // AIの行動の間隔：通常（1秒）⇔早送り（従来の速さ）
    case 'togHand': UI.hideHand = !UI.hideHand; if (UI.hideHand) UI.selHand = null; UI.render(); break;
    case 'giveup': localAsk(`${G.players[VW()].name}が投了します。よろしいですか？`, ['投了する', 'やめる']).then(y => { if (y === '投了する') doAct({ t: 'giveup' }); }); break;
    case 'mkRoom': createRoom(); break;
    case 'joinRoom': joinRoom(($('#roomcode') || {}).value || ''); break;
    case 'leaveRoom': leaveLobby(); break;
    case 'lobReady': lobReady(); break;
    case 'pmenu': pmenuSet(el.dataset.k, el.dataset.v); break;
  }
}
function confirmSell(i) {
  const p = G && G.players[VW()], cid = p && p.hand[i]; if (!cid) return;
  localAsk(`「${CARDS[cid].name}」を売ります（+💰${sellOf(cid)}・ショップチケットを1枚受け取る）。よろしいですか？`, ['売る', 'やめる']).then(y => { if (y === '売る') doAct({ t: 'sell', i }); });
}
function startBattle() {
  if (deckLocked()) return;
  const da = allDecks().find(d => d.id === PREP.a), db = allDecks().find(d => d.id === PREP.b);
  if (PMENU.rule === 'my' && (deckKind(da) !== 'my' || deckKind(db) !== 'my')) return UI.toast('マイデッキルールでは、マイデッキしか使えません');
  UI.pk = null; UI.sel = null; UI.selHand = null; UI.busy = false;
  newGame(mk(da.list), mk(db.list));
  screen = 'battle'; show();
  startTurn(0);
}
function show() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.s === screen));
  ({ cards: renderCards, builder: renderBuilder, prep: renderPrep, battle: renderBattle })[screen]();
}

/* ---------- 操作の実行（ローカル／オンライン共通） ---------- */
async function execEv(ev) { try { await execEv0(ev); if (G && G.over == null && typeof sanctZeroScan === 'function') await sanctZeroScan(); } finally { if (UI.aimEnd) UI.aimEnd(); } } // 対象の点滅は、この操作の処理が全て終わるまで続ける
async function execEv0(ev) {
  if (!G || G.over != null) return;
  switch (ev.t) {
    case 'play': await playHand(ev.i); break;
    case 'sell': sellCard(ev.i); break;
    case 'buy': buyShop(ev.k); break;
    case 'move': { const u = G.units[ev.uid]; const mv = u && movesFor(u).find(m => m.x === ev.x && m.y === ev.y); if (mv) await doMove(u, mv); break; }
    case 'setSpell': await setSpell(ev.i); break;
    case 'useSet': await useSet(ev.k); break;
    case 'throw': { const u = G.units[ev.uid]; if (u) await monkeyThrow(u); break; }
    case 'angelFetch': { const u = G.units[ev.uid]; if (u) await angelFetchAct(u); break; }
    case 'frenzyGet': { const u = G.units[ev.uid]; if (u) await frenzyGetAct(u); break; }
    case 'agileGet': { const u = G.units[ev.uid]; if (u) await agileGetAct(u); break; }
    case 'priest': { const u = G.units[ev.uid]; if (u) await priestAct(u); break; }
    case 'twoAct': { const u = G.units[ev.uid]; if (u) await twoActStart(u); break; }
    case 'moon': { const u = G.units[ev.uid]; if (u) await moonReset(u); break; }
    case 'reveal': { const u = G.units[ev.uid]; if (u) await revealUnit(u); break; }
    case 'burn': { const u = G.units[ev.uid]; if (u) await burnStart(u); break; }
    case 'flame': { const u = G.units[ev.uid]; if (u) await flameStart(u); break; }
    case 'archer': { const u = G.units[ev.uid]; if (u) await archerShot(u); break; }
    case 'scout': { const u = G.units[ev.uid]; if (u) await scoutWatch(u); break; }
    case 'toAction': if (G.phase === 'main') G.phase = 'action'; break;
    case 'end': await endTurn(); break;
    case 'giveup': if (G.over == null) { G.over = 1 - G.active; log(`${cur().name}が投了した`); } if (UI.gameOver) UI.gameOver(G.over); break;
  }
  await flushBreeze();
}
function playUI(i) { // スペルは「使用」のほかに、ホームテリトリーへ非公開で設置できる（レッスンでは従来どおり使用のみ）
  const p = G && G.players[VW()], cid = p && p.hand[i];
  if (cid && CARDS[cid].kind === 'spell' && G.phase === 'main' && G.active === VW() && !(typeof BEG !== 'undefined' && BEG.on && BEG.kind === 'lesson')) {
    localAsk(`「${CARDS[cid].name}」をどうしますか？`, ['使用する', '非公開で設置する', 'やめる']).then(a => { if (a === '使用する') doAct({ t: 'play', i }); else if (a === '非公開で設置する') doAct({ t: 'setSpell', i }); });
  } else doAct({ t: 'play', i });
}
function useSetAt(k) { // 盤の上の伏せたスペルを選んで使用する（使用すると公開される）
  if (!G || G.over != null) return;
  const t = G.traps[k]; if (!t || !t.spell || t.owner !== VW()) return;
  if (G.phase !== 'main' || G.active !== VW()) { UI.toast('設置したスペルは、自分のメインステップ中に使えます（黄金の体はバトル時に自動で確認されます）'); return; }
  UI.sel = null; UI.selHand = null;
  localAsk(`設置している「${CARDS[t.spell].name}」を使用しますか？（使用すると公開されます）`, ['使用する', 'やめる']).then(a => { if (a === '使用する') doAct({ t: 'useSet', k }); else if (G && G.over == null) renderBattle(); });
}
async function doAct(ev) {
  if (!G || G.over != null) return;
  if (!ONL) return guarded(() => execEv(ev));
  if (UI.busy || UI.pk || ONL.pending || G.active !== ONL.me) return;
  ONL.pending = true; UI.sel = null; UI.selHand = null;
  try { await writeEv(ev); } catch (e) { ONL.pending = false; UI.toast('送信に失敗しました。もう一度お試しください'); }
}


function zOnNow(k) { try { return Store.get('bgZone_' + k) !== '0'; } catch (e) { return UI['zoneOff_' + k] !== true; } }

const deckLocked = () => !!G && G.over == null; // 対戦中はデッキの作成・保存・削除を禁止する
/* ---------- オンライン（PeerJS によるP2P通信：サーバー不要） ----------
   ・ホストが6桁の部屋番号を発行（PeerJSのIDは "taisen-bg-" + 部屋番号）
   ・ゲストがその番号を入力して接続（ブラウザ同士が直接つながる。最初の接続の取り次ぎだけ PeerJS の公開ブローカーを使う）
   ・全ての操作を「連番つきイベント」として互いに送り、両方のブラウザが同じ乱数の種で同じ順に再生するため、盤面は常に一致する */
const PEER_PREFIX = 'taisen-bg-';
let PEER = null, CONN = null, EARLY = {};
let LOBERR = '';
function lobErr(m) { LOBERR = m; if (screen === 'prep') renderPrep(); }
function loadPeerJS() {
  return new Promise((res, rej) => {
    if (window.Peer) return res();
    const urls = ['https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js', 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'];
    let i = 0;
    const next = () => {
      if (window.Peer) return res();
      if (i >= urls.length) return rej(new Error('PeerJSを読み込めませんでした'));
      const s = document.createElement('script'); s.src = urls[i++]; s.onload = () => (window.Peer ? res() : next()); s.onerror = next; document.head.appendChild(s);
    };
    next();
  });
}
function openPeer(id) {
  return new Promise((res, rej) => {
    let opened = false;
    const p = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
    p.on('open', () => { opened = true; PEER = p; res(p); });
    p.on('error', e => { if (!opened) { try { p.destroy(); } catch (_) { } rej(e); } else UI.toast('通信エラー：' + (e.type || e.message)); });
    p.on('disconnected', () => { if (opened && !p.destroyed) { try { p.reconnect(); } catch (_) { } } });
    setTimeout(() => { if (!opened) { try { p.destroy(); } catch (_) { } rej({ type: 'timeout' }); } }, 15000);
  });
}
function closeNet() {
  try { CONN && CONN.close(); } catch (e) { }
  try { PEER && PEER.destroy(); } catch (e) { }
  CONN = null; PEER = null; EARLY = {};
}
const netSend = m => { try { if (CONN && CONN.open) CONN.send(m); } catch (e) { } };

/* --- イベントの送受信 --- */
function pushEv(ev) { if (ONL.waiters.length) ONL.waiters.shift()(ev); else ONL.queue.push(ev); }
function take() { return new Promise(res => { if (ONL.queue.length) res(ONL.queue.shift()); else ONL.waiters.push(res); }); }
function flushEv(o) { while (o.buf[o.recv + 1] !== undefined) { const e = o.buf[o.recv + 1]; delete o.buf[o.recv + 1]; o.recv++; pushEv(e); } }
function netEv(n, ev) { const o = ONL; if (!o) { EARLY[n] = ev; return; } if (n <= o.recv) return; o.buf[n] = ev; flushEv(o); }
async function writeEv(ev) {
  if (!CONN || !CONN.open) throw new Error('相手と接続されていません');
  const n = ONL.recv + 1; netSend({ k: 'ev', n, ev }); netEv(n, ev);
}
async function onlineInput(kind, who, localFn) {
  if (ONL.queue.length && ONL.queue[0].t === kind) return (await take()).v;
  if (who === ONL.me) {
    const v = await localFn();
    await writeEv({ t: kind, v: v === undefined ? null : v });
    return (await take()).v;
  }
  UI.wait = `${G.players[who].name}の入力を待っています…`; renderBattle();
  const ev = await take();
  UI.wait = null;
  return ev.v;
}
async function runLoop() {
  const me = ONL;
  while (ONL === me && !me.stop) {
    const ev = await take();
    if (ONL !== me || me.stop) break;
    me.pending = false; UI.busy = true; UI.wait = null;
    try { await execEv(ev); } catch (e) { console.error(e); UI.toast('エラー：' + e.message); }
    if (ONL !== me) break;
    UI.busy = false;
    if (G) afterAction();
  }
}

/* --- 接続の管理 --- */
let HB = null, LASTRX = 0;
function stopHB() { if (HB) { clearInterval(HB); HB = null; } }
/* 対戦中に通信が切れたら、通信が切れた側を強制的に敗北にする。
   切れたのが自分か相手かは、自分の回線（ブラウザのオンライン状態・シグナリングサーバーとの接続）で判定する：
   自分の回線が落ちていれば自分の負け、自分の回線が生きているのに相手との接続だけが切れたなら相手の負け */
function declareDisconnect(why) {
  if (!ONL || ONL.stop || !G || G.over != null) return;
  const iAmOff = navigator.onLine === false || !!(PEER && PEER.disconnected);
  const loser = iAmOff ? ONL.me : 1 - ONL.me;
  G.over = 1 - loser; ONL.stop = true; stopHB();
  log(`${G.players[loser].name}は通信が切れたため敗北した（${why}）`);
  UI.toast(iAmOff ? '通信が切れたため、あなたの敗北となりました' : '相手との通信が切れたため、あなたの勝利となりました');
  if (UI.gameOver) UI.gameOver(G.over);
  if (screen === 'battle') renderBattle();
}
function setupConn(conn) {
  conn.on('data', onNet);
  conn.on('close', () => onNetClose(conn));
  conn.on('error', () => onNetClose(conn));
  stopHB(); LASTRX = Date.now(); let lastTick = Date.now();
  HB = setInterval(() => { // 3秒ごとに生存確認を送り、20秒間なにも届かなければ切断とみなす（自分の画面が止まっていた間は数えない）
    const now = Date.now(), gap = now - lastTick; lastTick = now;
    if (CONN !== conn) return stopHB();
    netSend({ k: 'hb' });
    if (gap > 8000) { LASTRX = now; return; }
    if (ONL && !ONL.stop && G && G.over == null && now - LASTRX > 20000) { const c = CONN; CONN = null; try { c && c.close(); } catch (e) { } declareDisconnect('応答なし'); }
  }, 3000);
}
function onNetClose(conn) {
  if (CONN !== conn) return;
  CONN = null; stopHB();
  if (ONL && !ONL.stop) {
    if (G && G.over == null) { declareDisconnect('接続切断'); }
    else if (!G || G.over == null) { UI.wait = '相手との接続が切れました。もう一度対戦するには「部屋を出る」から入り直してください。'; UI.toast('相手との接続が切れました'); if (screen === 'battle') renderBattle(); }
  } else if (LOB && LOB.role === 'host' && LOB.room) {
    LOB.room.guest = false; LOB.room.guestReady = false; LOB.starting = false; if (screen === 'prep') renderPrep();
  } else if (LOB && LOB.role === 'guest') { lobErr('部屋の主との接続が切れました。'); LOB = null; renderPrep(); }
}
function onNet(m) {
  if (!m) return;
  LASTRX = Date.now(); if (m.k === 'hb') return;
  if (m.k === 'ev') return netEv(m.n, m.ev);
  if (m.k === 'room' && LOB && LOB.role === 'guest') { LOB.room = m.room; onRoomChange(); return; }
  if (m.k === 'patch' && LOB && LOB.role === 'host') { LOB.room = Object.assign(LOB.room || {}, m.patch); netSend({ k: 'room', room: LOB.room }); onRoomChange(); return; }
  if (m.k === 'hello' && LOB && LOB.role === 'host' && LOB.room) { LOB.room.guest = true; netSend({ k: 'room', room: LOB.room }); if (screen === 'prep') renderPrep(); return; }
  if (m.k === 'full') { lobErr('その部屋はすでに満員です。'); closeNet(); LOB = null; renderPrep(); }
}
function roomUpdate(patch) {
  const L = LOB; if (!L) return;
  if (L.role === 'host') { L.room = Object.assign(L.room || {}, patch); netSend({ k: 'room', room: L.room }); onRoomChange(); }
  else netSend({ k: 'patch', patch });
}
function leaveOnline() {
  if (ONL) { ONL.stop = true; ONL = null; }
  closeNet(); LOB = null;
}

/* ---------- オンライン：部屋（ロビー） ---------- */
async function createRoom() {
  LOBERR = ''; closeNet();
  try { await loadPeerJS(); } catch (e) { return lobErr('通信ライブラリ（PeerJS）を読み込めませんでした。ネット接続を確認してください。'); }
  try {
    let ok = false;
    for (let k = 0; k < 8 && !ok; k++) {
      const code = String(100000 + Math.floor(Math.random() * 900000));
      try { await openPeer(PEER_PREFIX + code); ok = code; } catch (e) { if (e && e.type === 'unavailable-id') continue; throw e; }
    }
    if (!ok) return lobErr('部屋番号の確保に失敗しました。もう一度お試しください。');
    PEER.on('connection', conn => {
      if (CONN && CONN.open) { conn.on('open', () => { try { conn.send({ k: 'full' }); } catch (e) { } setTimeout(() => conn.close(), 400); }); return; }
      CONN = conn; setupConn(conn);
      const onOpen = () => { if (LOB && LOB.room) { LOB.room.guest = true; LOB.room.guestReady = false; netSend({ k: 'room', room: LOB.room }); if (screen === 'prep') renderPrep(); } };
      if (conn.open) onOpen(); else conn.on('open', onOpen);
    });
    enterLobby(ok, 'host');
  } catch (e) { lobErr('部屋を作れませんでした（' + ((e && (e.type || e.message)) || '不明') + '）。'); }
}
async function joinRoom(code) {
  LOBERR = ''; code = String(code).trim();
  if (!/^\d{6}$/.test(code)) return lobErr('6桁の部屋番号を入力してください。');
  closeNet();
  try { await loadPeerJS(); } catch (e) { return lobErr('通信ライブラリ（PeerJS）を読み込めませんでした。ネット接続を確認してください。'); }
  try {
    await openPeer(null);
    await new Promise((res, rej) => {
      const conn = PEER.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json' });
      const to = setTimeout(() => rej({ type: 'timeout' }), 15000);
      PEER.once('error', e => { clearTimeout(to); rej(e); });
      CONN = conn; setupConn(conn);
      conn.on('open', () => { clearTimeout(to); netSend({ k: 'hello' }); res(); });
    });
    enterLobby(code, 'guest');
  } catch (e) {
    closeNet();
    lobErr(e && e.type === 'peer-unavailable' ? 'その番号の部屋はありません。' : e && e.type === 'timeout' ? '接続できませんでした（時間切れ）。番号と、相手がまだ部屋を開いているかを確認してください。' : '入室できませんでした（' + ((e && (e.type || e.message)) || '不明') + '）。');
  }
}
function enterLobby(code, role) {
  LOB = { code, role, room: role === 'host' ? { created: Date.now(), guest: false, status: 'lobby', hostReady: false, guestReady: false } : null, deckId: PREP.a, starting: false, started: null };
  if (role === 'host') LOB.room.rule = (typeof QM !== 'undefined' && QM.st !== 'idle' && QM.mode) ? QM.mode : PMENU.rule;   // 部屋のルール（部屋の主が決め、入室者へは部屋の情報として届く）
  screen = 'prep'; show();
}
function leaveLobby() { if (ONL) return; closeNet(); LOB = null; renderPrep(); }
function onRoomChange() {
  const L = LOB, r = L && L.room; if (!r) { if (screen === 'prep') renderPrep(); return; }
  if (r.status === 'playing' && !ONL && L.started !== r.seed) { L.started = r.seed; startOnline(); return; }
  if (L.role === 'host' && r.status === 'lobby' && r.hostReady && r.guestReady && r.guest && !L.starting) {
    if (r.rule === 'my') { const bad = r.hostDeckKind !== 'my' ? 'host' : r.guestDeckKind !== 'my' ? 'guest' : null; if (bad) { if (bad === 'guest') UI.toast('相手のデッキがマイデッキではないため、始められません'); roomUpdate({ [bad + 'Ready']: false }); return; } }
    L.starting = true;
    roomUpdate({ status: 'playing', seed: 1 + Math.floor(Math.random() * 2147483000), seat0: Math.random() < .5 ? 'host' : 'guest' });
    return;
  }
  if (screen === 'prep' && !ONL) renderPrep();
}
async function lobReady() {
  const L = LOB; if (!L || !L.room) return;
  const r = L.room, role = L.role, key = role + 'Ready';
  if (r[key]) { roomUpdate({ [key]: false }); return; }
  const d = allDecks().find(d => d.id === L.deckId), v = validateDeck(d.list);
  if (v.err.length) return UI.toast('構築ルール違反のデッキでは対戦できません');
  if ((r.rule || 'free') === 'my' && deckKind(d) !== 'my') return UI.toast('マイデッキルールでは、マイデッキしか使えません');
  const ids = Object.keys(d.list).sort().flatMap(k => Array(d.list[k]).fill(k));
  roomUpdate({ [role + 'Deck']: ids, [role + 'DeckName']: d.name, [role + 'DeckKind']: deckKind(d), [key]: true });
}
const pubInfo = ids => { const m = {}; for (const id of ids || []) if (CARDS[id] && CARDS[id].rank >= 2 && CARDS[id].kind !== 'char') m[id] = (m[id] || 0) + 1; return Object.entries(m).map(([id, n]) => `${esc(CARDS[id].name)}${n > 1 ? '×' + n : ''}（R${CARDS[id].rank}）`).join('、') || 'なし'; };
function lobbyHTML() {
  if (!LOB) return `<h3 style="margin-top:22px">ルームマッチ</h3><div class="panel"><p class="note">「部屋をつくる」で表示される6桁の番号を相手に伝え、相手が同じ番号を入力して入室します。入室後に各自がデッキを選び、双方が「対戦可能」を押すと始まります。先行・後攻はランダムです。<br>※ 相手と同じページ（同じURL）を開いてください。通信はブラウザ同士の直接接続（P2P）で、サーバーは要りません。</p><div class="bar"><button class="btn main" data-act="mkRoom">部屋をつくる</button><span class="note">または</span><input type="text" id="roomcode" inputmode="numeric" maxlength="6" placeholder="部屋番号（6桁）" style="width:150px"><button class="btn" data-act="joinRoom">入室</button></div>${LOBERR ? `<div class="err">${esc(LOBERR)}</div>` : ''}</div>`;
  const r = LOB.room || {}, role = LOB.role, opp = role === 'host' ? 'guest' : 'host';
  const rule = r.rule === 'my' ? 'my' : 'free', rd = decksForRule(rule);
  if (!rd.some(x => x.id === LOB.deckId)) LOB.deckId = rd[0].id;
  const d = allDecks().find(d => d.id === LOB.deckId) || rd[0], v = validateDeck(d.list), ready = !!r[role + 'Ready'];
  const myIds = Object.keys(d.list).flatMap(k => Array(d.list[k]).fill(k));
  const starting = r.status === 'playing';
  return `<h3 style="margin-top:22px">${LOB.matched ? 'ランダムマッチ' : 'ルームマッチ'}　<span class="badge serif">${LOB.matched ? 'ロビー対戦' : '部屋番号 ' + esc(LOB.code)}</span> <span class="badge">${RULE_NAME[rule]}</span></h3><div class="mrow">
  <div class="panel" style="min-width:300px"><b>あなた（${role === 'host' ? '部屋の主' : '入室者'}）</b><br><select data-sel="lob.deck" ${ready ? 'disabled' : ''}>${rd.map(x => `<option value="${x.id}" ${x.id === LOB.deckId ? 'selected' : ''}>${esc(x.name)}［${kindTag(x)}］</option>`).join('')}</select>
  <div class="note">${deckSize(d.list)}枚　R1:${v.r[0]} R2:${v.r[1]} R3:${v.r[2]}</div>${v.err.map(e => `<div class="err">✖ ${esc(e)}</div>`).join('')}
  <div class="note">相手に公開される情報（キャラ以外のランク2以上）：${pubInfo(myIds)}</div>
  <div class="bar"><button class="btn ${ready ? '' : 'main'}" data-act="lobReady" ${starting || (!ready && v.err.length) ? 'disabled' : ''}>${ready ? '✔ 対戦可能（クリックで取り消し）' : '対戦可能'}</button></div></div>
  <div class="panel" style="min-width:300px"><b>相手</b><br>${r[opp] ? (r[opp + 'Ready'] ? `<span class="ok">✔ 対戦可能</span><div class="note">デッキ：${esc(r[opp + 'DeckName'] || '')}${r[opp + 'DeckKind'] ? '［' + (r[opp + 'DeckKind'] === 'my' ? 'マイ' : 'フリー') + '］' : ''}</div><div class="note">公開情報（キャラ以外のランク2以上）：${pubInfo(r[opp + 'Deck'])}</div>` : '<span class="warn">入室済み・デッキ選択中…</span>') : '<span class="note">相手の入室を待っています…</span>'}</div></div>
  <p class="note">${starting ? '対戦を開始します…' : '双方が「対戦可能」を押すと、先行・後攻がランダムに決まって開始します。'}</p><div class="bar"><button class="btn danger" data-act="leaveRoom" ${starting ? 'disabled' : ''}>部屋を出る</button></div>`;
}

async function startOnline() {
  const L = LOB, r = L.room;
  const seat = r.seat0 === L.role ? 0 : 1;
  const d0 = r.seat0 === 'host' ? r.hostDeck : r.guestDeck, d1 = r.seat0 === 'host' ? r.guestDeck : r.hostDeck;
  const me = { code: L.code, me: seat, queue: [], waiters: [], recv: 0, buf: Object.assign({}, EARLY), pending: false, stop: false, seed: r.seed, got: true };
  EARLY = {};
  ONL = me;
  seedRng(r.seed);
  UI.pk = null; UI.sel = null; UI.selHand = null; UI.busy = true; UI.wait = null; UI.overShown = false;
  newGame(d0.slice(), d1.slice());
  screen = 'battle'; show();
  UI.toast(`あなたは${seat === 0 ? '先行' : '後攻'}です`);
  await startTurn(0);
  UI.busy = false;
  flushEv(me);
  runLoop();
}

/* ---------- AIと対戦（1人用） ----------
   オンライン対戦の仕組み（イベントを1本のキューで処理する runLoop）をそのまま使い、
   相手側のイベント・選択肢への回答だけをAI（game.js の AI）が出す。通信は行わない。 */
(function () {
  const wrap = (obj, k, fn) => { const o = obj[k]; obj[k] = function (...a) { return fn.call(this, o, ...a); }; };
  const aiOn = who => !!ONL && !!ONL.ai && AI.is(who);
  wrap(UI, 'ask', function (o, msg, btns, who) { who = who == null ? G.active : who; return aiOn(who) ? Promise.resolve(AI.ask(msg, btns, who)) : o.call(this, msg, btns, who); });
  wrap(UI, 'pickBoard', function (o, opt) { const who = opt.who == null ? G.active : opt.who; return aiOn(who) ? Promise.resolve(AI.pick(opt)) : o.call(this, opt); });
  /* どのカードが何を対象にしたかを、双方の画面に出す（対象マスの強調＋上部の帯）。
     対象を選んだ時点では「保留」にしておき、SpC等の支払いも済んで効果の発動が確定した時（カードのカットイン／最初のログ）に表示する */
  wrap(UI, 'pickBoard', async function (o, opt) {
    const r = await o.call(this, opt);
    try {
      if (r && r.length && (opt.kind === 'target' || opt.kind === 'attack')) {
        const who = opt.who == null ? G.active : opt.who;
        const cur = G.curSrc && CARDS[G.curSrc] ? CARDS[G.curSrc].name : null;
        const pr = String(opt.prompt || '').replace(/（.*?）/g, ''), i = pr.indexOf('：');
        const src = cur || (i > 0 ? pr.slice(0, i) : pr.replace(/(の)?(対象|相手|自分).*$/, '').slice(0, 12)) || '効果';
        const names = r.map(c => { const u = at(c[0], c[1]); return (u && !u.dead ? (u.hidden ? '非公開カード' : nm(u)) : '（マス）') + '（' + coord(c[0], c[1]) + '）'; });
        UI.aimPend = { who, src, names, cells: r.map(c => c[0] + ',' + c[1]) };
      }
    } catch (e) { console.error(e); }
    return r;
  });
  let aimTimer = null;
  UI.aimFlush = async function (ms) { // 待たない。点滅は aimEnd（処理の終了）まで続け、帯だけ約1.6秒で消す
    const a = UI.aimPend; UI.aimPend = null;
    if (!a || (ONL && ONL.queue && ONL.queue.length)) return Promise.resolve();
    try {
      UI.tgtMark = { cells: a.cells, until: Infinity, who: a.who };
      let bar = document.getElementById('aimbar'); if (!bar) { bar = document.createElement('div'); bar.id = 'aimbar'; document.body.appendChild(bar); }
      bar.className = 'o' + a.who; bar.textContent = `🎯 ${G.players[a.who].name}：【${a.src}】→ 対象：${a.names.join('、')}`; bar.style.display = 'block';
      clearTimeout(aimTimer); aimTimer = setTimeout(() => { bar.style.display = 'none'; }, 1600);
      UI.render();
    } catch (e) { console.error(e); }
    if (ms) await sleep(ms);
  };
  UI.aimEnd = function () {
    UI.aimPend = null; clearTimeout(aimTimer);
    const bar = document.getElementById('aimbar'); if (bar) bar.style.display = 'none';
    if (UI.tgtMark) { UI.tgtMark = null; try { UI.render(); } catch (e) { } }
  };
  wrap(UI, 'cutIn', async function (o, cid) { const r = await o.call(this, cid); await UI.aimFlush(500); return r; }); // カードのカットイン後、対象を点滅させて0.5秒おいてから効果を処理する
  /* バトル開始前の演出待ち（0.5〜2.5秒のランダム）：黄金の体などの有無を相手に悟らせない。見た目だけの待ちで、状態や乱数には影響しない */
  UI.suspense = async function (att, def) {
    if (!att || !def || (ONL && ONL.queue && ONL.queue.length)) return;
    const ms = 500 + Math.random() * 2000, v = VW();
    UI.wait = v === att.owner ? `${G.players[def.owner].name}の入力を待っています…` : 'バトル開始までお待ちください…';
    try { UI.render(); } catch (e) { }
    await sleep(ms);
    UI.wait = null; try { UI.render(); } catch (e) { }
  };
  /* 盤上のキャラクターの効果発動カットイン（0.5秒・ターンプレイヤーの色） */
  UI.abilityCut = async function (u) {
    if (!u || (ONL && ONL.queue && ONL.queue.length)) return;
    let el = document.getElementById('abcut'); if (!el) { el = document.createElement('div'); el.id = 'abcut'; document.body.appendChild(el); }
    el.className = 'o' + G.active; el.textContent = `${nm(u)}の効果発動`; el.style.display = 'flex'; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
    await sleep(500); el.style.display = 'none';
  };
  wrap(UI, 'pickCard', function (o, title, prompt, cids, who) { who = who == null ? G.active : who; return aiOn(who) ? Promise.resolve(cids[0]) : o.call(this, title, prompt, cids, who); });
  wrap(UI, 'pickCards', function (o, title, prompt, cids, min, who, max) { who = who == null ? G.active : who; return aiOn(who) ? Promise.resolve(AI.cards(title, prompt, cids, min, who, max)) : o.call(this, title, prompt, cids, min, who, max); });
  wrap(UI, 'toast', function (o, m) { if (ONL && ONL.ai && ONL.aiBusy && !/^🎲/.test(m)) return; return o.call(this, m); }); // AIが試して失敗した操作のエラーは出さない
  const _write = writeEv; writeEv = async function (ev) { if (ONL && ONL.ai) { pushEv(ev); return; } return _write.apply(this, arguments); };
  const _exec = execEv; execEv = async function (ev) { try { return await _exec(ev); } finally { if (ONL && ONL.ai && ONL.done) { const d = ONL.done; ONL.done = null; d(); } } };
  const _leave = leaveOnline; leaveOnline = function () { if (ONL && ONL.ai) { ONL.stop = true; ONL = null; AI.sides = new Set(); return; } return _leave.apply(this, arguments); };
  const _start = startTurn; startTurn = async function (i) { await _start(i); if (ONL && ONL.ai && AI.is(i) && G && !AI.over()) setTimeout(aiTurnGo, 50); };

  /* AIの行動の間の待ち。早送りボタンはいつでも押せる（待っている途中でも、早送りの長さに切り替わる） */
  async function aiGap(normal, fast) {
    const t0 = Date.now();
    for (;;) {
      const need = UI.ffwd ? fast : normal, left = need - (Date.now() - t0);
      if (left <= 0 || !ONL || ONL.stop) return;
      await sleep(Math.min(left, 50));
    }
  }
  async function aiTurnGo() {
    const o = ONL; if (!o || !o.ai || o.aiRun || !G || AI.over() || !AI.is(G.active)) return;
    o.aiRun = true; o.aiBusy = true;
    try {
      while (ONL === o && (UI.busy || UI.pk)) await sleep(60); // 直前のイベント処理の終了待ち
      await AI.runTurn(async ev => {
        if (ONL !== o || o.stop) throw new Error('stop');
        while (UI.pk) await sleep(100);
        await aiGap(450, 450);
        if (ONL !== o || o.stop) throw new Error('stop');
        const d = new Promise(r => { o.done = r; }); pushEv(ev); await d; await aiGap(550, 150); // 行動と次の行動の間は1秒（通常：550＋450）。早送りは従来の速度（150＋450）
      });
    } catch (e) { if (e.message !== 'stop') console.error(e); }
    finally { o.aiBusy = false; o.aiRun = false; }
  }

  window.startAI = function () {
    if (deckLocked()) return;
    const dm = allDecks().find(d => d.id === PREP.me), da = allDecks().find(d => d.id === PREP.ai), seat = PREP.seat;
    if (!dm || !da) return;
    if (!deckUsable(dm)) { UI.toast('このデッキは、まだ使えません（クエストで開放されます）'); return; }
    const me = { ai: true, me: seat, queue: [], waiters: [], recv: 0, buf: {}, pending: false, stop: false, seed: 0, got: true };
    ONL = me; AI.sides = new Set([1 - seat]);
    UI.pk = null; UI.sel = null; UI.selHand = null; UI.busy = true; UI.wait = null; UI.overShown = false; UI.ffwd = false; // 早送りは対戦ごとにOFFから
    newGame(seat === 0 ? mk(dm.list) : mk(da.list), seat === 0 ? mk(da.list) : mk(dm.list));
    G.players[1 - seat].name = 'AI'; if (playerName()) G.players[seat].name = playerName(); // 自分の席にプレイヤー名を表示
    screen = 'battle'; show();
    UI.toast(`あなたは${seat === 0 ? '先行' : '後攻'}です（相手：AI）`);
    startTurn(0).then(() => { UI.busy = false; runLoop(); });
  };
})();
/* ---------- 初心者モード（入門）の画面 ----------
   レッスン／入門対戦／デッキガイド／バックアップ・復元／設定。ゲームエンジン・通常モードの処理には手を入れず、
   既存の関数を「包む」形で、初心者モードの時（BEG.on）だけ動く。オンライン・同じ端末対戦では何も起きない。 */
const BEG = { on: false, kind: null, id: null, seat: 0, hints: false, shop: true, ended: false, ret: false, meDeck: null, aiDeck: null, bubble: null, open: true, collapsed: false };
(function () {
  let prog = BEGC.loadProg(), BUI = { restore: null, code: '', msg: '', sel: {}, q: null, l: null };
  const LART = { L1: 'signpost', L2: 'rookieAdv', L3: 'vetAdv', L4: 'normalGob', L5: 'rookieMage', L6: 'fireball', L7: 'avatar', L8: 'swordFine', L9: 'shopTicket', L10: 'tkFrenzy' };   // レッスンのイラスト（既存のカード絵）
  const lessonOpen = i => i === 0 || !!prog.lessons[BEG_LESSONS[i].id] || !!prog.lessons[BEG_LESSONS[i - 1].id];
  const QART = { S1: 'rookieAdv', S2: 'staminaPotion', S3: 'normalGob', S4: 'stormEagle' };   // クエストのイラスト（既存のカード絵）。S5は絵なし
  const saveP = () => { if (!BEGC.saveProg(prog)) UI.toast('⚠ 進行状況を保存できませんでした'); };
  const wrap = (o, k, fn) => { const f = o[k]; o[k] = function (...a) { return fn.call(this, f, ...a); }; };
  const findDeck = id => BEG_DECKS[id] || allDecks().find(d => d.id === id);
  const myDeckIds = () => { const l = allDecks().filter(d => deckKind(d) === 'my' && !validateDeck(d.list).err.length).map(d => d.id); return l.length ? l : decksOpen(); };   // クエストで使えるデッキ＝マイデッキ（構築ルールを満たすもの）
  const deckName = id => { const d = findDeck(id); return d ? d.name : id; };
  const fmtT = t => { try { const d = new Date(t); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; } catch (e) { return ''; } };
  const stable = () => !!G && !!ONL && ONL.ai && G.over == null && !UI.busy && !UI.pk && !ONL.pending && !ONL.aiBusy && !(ONL.queue && ONL.queue.length) && G.active === ONL.me;

  /* ===== ナビ：⑤入門 ===== */
  { const nav = document.querySelector('nav'); if (nav && !nav.querySelector('[data-s=beg]')) { const b = document.createElement('button'); b.dataset.s = 'beg'; b.textContent = '① 入門'; nav.insertBefore(b, nav.firstChild); } }
  const _show = show;
  show = function () { if (screen === 'beg') { document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.s === 'beg')); renderBeg(); paintCoach(); return; } const r = _show.apply(this, arguments); paintCoach(); return r; };

  /* ===== 入門メニュー ===== */
  const stageOpen = i => i === 0 || !!(prog.stages[BEG_STAGES[i - 1].id] && prog.stages[BEG_STAGES[i - 1].id].clear);
  // 開放済みのデッキ＝最初から使える王道デッキ＋クリア済みのクエストの開放分（保存された「開放済み」の古い値は使わない：クエストの順番を入れ替える前の記録に、まだクリアしていないデッキが残っていたため）
  const begUnlocked = () => { const s = new Set(['p_oudo']); for (const st of BEG_STAGES) if (st.unlock && prog.stages[st.id] && prog.stages[st.id].clear) s.add(st.unlock); return [...s]; };
  const decksOpen = () => begUnlocked().filter(id => PRESETS.some(p => p.id === id));
  function questHTML() {
    const lock = deckLocked(), rs = BEGC.loadResume();
    const cleared = BEG_STAGES.filter(s => prog.stages[s.id] && prog.stages[s.id].clear).length;
    const optD = (sel, ids) => ids.map(id => `<option value="${id}" ${id === sel ? 'selected' : ''}>${esc(deckName(id))}</option>`).join('');
    let h = `<h3 style="margin-top:22px">クエスト <span class="badge qcount">${cleared} / ${BEG_STAGES.length} クリア</span></h3>`;
    if (lock && !BEG.on) h += `<div class="panel" style="border-color:#c0392b"><b>対戦中です。</b>決着がつくまで、クエストは始められません。<button class="btn sm" data-act="nav" data-s="battle">対戦画面へ</button></div>`;
    if (BEG.on && BEG.kind === 'stage') h += `<div class="panel" style="border-color:#c9a45a"><b>クエストの途中です。</b><button class="btn main" data-act="nav" data-s="battle">続ける</button></div>`;
    if (rs && !BEG.on) h += rs.bad ? `<div class="panel"><b>中断した対戦</b>：${esc(rs.bad)}　<button class="btn sm" data-beg="dropResume">破棄する</button></div>`
      : `<div class="panel" style="border-color:#c9a45a"><b>▶ 中断した対戦があります</b>：${esc((BEG_STAGES.find(s => s.id === rs.meta.id) || {}).title || '')}（ターン${(() => { try { return JSON.parse(rs.snap).G.turn; } catch (e) { return '?'; } })()}・${fmtT(rs.ts)}保存）<br><button class="btn main" data-beg="resume" ${lock ? 'disabled' : ''}>続きから</button> <button class="btn sm" data-beg="dropResume">破棄する</button></div>`;
    // 一覧は文字を最小限（絵・名前・状態だけ）。説明・デッキ選択・開始は、カードを押すと下に出る
    const ids = decksOpen();
    h += `<div class="qcar" data-car-root><button type="button" class="qnav prev" data-car="-1" aria-label="前のクエスト" disabled>‹</button><div class="qcar-track">`;
    BEG_STAGES.forEach((s, i) => {
      const op = stageOpen(i), c = prog.stages[s.id] && prog.stages[s.id].clear, art = QART[s.id];
      h += `<button type="button" class="qcard${op ? '' : ' locked'}${c ? ' clear' : ''}${BUI.q === s.id ? ' sel' : ''}" data-beg="qopen" data-id="${s.id}" aria-pressed="${BUI.q === s.id}">
        <span class="qart${art ? ' ai-' + art : ' noart'}">${art ? '' : '<i>✦</i>'}</span>
        <span class="qcap"><span class="qid">${s.id}</span><span class="qtitle">${esc(s.title)}</span><span class="qst">${c ? '✅ クリア' : op ? '挑戦できます' : '🔒 未開放'}</span></span></button>`;
    });
    h += `</div><button type="button" class="qnav next" data-car="1" aria-label="次のクエスト">›</button></div>`;
    const qi = BEG_STAGES.findIndex(s => s.id === BUI.q);
    if (qi >= 0) {
      const s = BEG_STAGES[qi], op = stageOpen(qi), c = prog.stages[s.id] && prog.stages[s.id].clear, sel = BUI.sel[s.id] || {};
      const myIds = myDeckIds(), me = s.me || (myIds.includes(sel.me) ? sel.me : myIds[0]), ai = s.ai || sel.ai || ids[0];
      h += `<div class="panel qdetail"><div class="qdh"><b>${s.id}　${esc(s.title)}</b><button type="button" class="btn sm" data-beg="qclose">閉じる</button></div>
      <p>${esc(s.intro)}</p>
      <div class="note">あなた：${s.me ? '<b>' + esc(deckName(s.me)) + '</b>' : `<select data-begsel="${s.id}.me">${optD(me, myIds)}</select>`}　相手：${s.ai ? '<b>' + esc(deckName(s.ai)) + '</b>' : `<select data-begsel="${s.id}.ai">${optD(ai, ids)}</select>`}</div>
      <div class="note">${s.shop ? 'ショップあり' : 'ショップなし'}／${s.hints ? '案内あり' : '案内なし'}${s.unlock ? '／勝つと「' + esc(deckName(s.unlock)) + '」が開放' : ''}</div>
      <div class="note">AIの強さは通常モードと同じです。途中で中断して、続きから再開もできます。</div>
      ${op ? '' : '<div class="note">前のクエストをクリアすると挑戦できます。</div>'}
      <div class="bar"><button class="btn ${c ? '' : 'main'}" data-beg="stage" data-id="${s.id}" ${op && !lock ? '' : 'disabled'}>${c ? 'もう一度' : '開始'}</button></div></div>`;
    }
    h += `<h3>デッキの特徴と戦い方</h3>${decksOpen().map(id => { const g = BEG_DECK_GUIDE[id]; return g ? `<details class="panel"><summary><b>${esc(g.title)}</b></summary><p>${esc(g.feat)}</p><ol>${g.flow.map(f => `<li>${esc(f)}</li>`).join('')}</ol><p><b>切り札：</b>${esc(g.trump)}</p><p class="note">⚠ ${esc(g.care)}</p></details>` : ''; }).join('')}${[['p_gob', 'ゴブリンデッキ'], ['p_wild', 'ワイルドデッキ']].filter(([id]) => !prog.unlocked.includes(id)).map(([id, nm]) => { const st = BEG_STAGES.find(x => x.unlock === id); return st ? `<p class="note">🔒 ${nm}は、ステージ${st.id}をクリアすると開放されます。</p>` : ''; }).join('')}`;
    return h;
  }
  window.questHTML = questHTML;
  /* 所持中のカード＝クエストで開放済みのデッキ（初期は王道・ゴブリン、S3クリアでワイルド）に入っているカード。
     どのデッキにも入っていないカードは今のところ未所持。クエストを追加したら、開放するデッキ（unlock）や、ここの判定を拡張する */
  const GATED = { p_gob: 'S3' };   // 開放されるまで自分では使えないデッキ（ゴブリンデッキ：S3クリアで開放）
  window.begDeckLocked = id => !!GATED[id] && !begUnlocked().includes(id);
  window.begOwned = id => PRESETS.some(p => begUnlocked().includes(p.id) && (p.list[id] || 0) > 0);
  function renderBeg() {
    const lock = deckLocked();
    const doneL = BEG_LESSONS.filter(l => prog.lessons[l.id]).length;
    let h = `<h2>${GUIDE.icon} 入門モード</h2><div class="panel begintro"><b>${esc(GUIDE.name)}</b>：${esc(GUIDE.tone.start)}<br><span class="note">レッスン ${doneL}/${BEG_LESSONS.length} 完了。説明は設定でいつでも減らせます。</span></div>`;
    if (lock && !BEG.on) h += `<div class="panel" style="border-color:#c0392b"><b>対戦中です。</b>決着がつくまで、レッスンは始められません。<button class="btn sm" data-act="nav" data-s="battle">対戦画面へ</button></div>`;
    if (BEG.on && BEG.kind === 'lesson') h += `<div class="panel" style="border-color:#c9a45a"><b>レッスンの途中です。</b><button class="btn main" data-act="nav" data-s="battle">続ける</button></div>`;
    h += `<h3>レッスン <span class="badge qcount">${doneL} / ${BEG_LESSONS.length} 完了</span></h3>`;
    h += `<div class="qcar" data-car-root><button type="button" class="qnav prev" data-car="-1" aria-label="前のレッスン" disabled>‹</button><div class="qcar-track">`;
    BEG_LESSONS.forEach((l, i) => {
      const op = lessonOpen(i), c = !!prog.lessons[l.id], art = LART[l.id];
      h += `<button type="button" class="qcard${op ? '' : ' locked'}${c ? ' clear' : ''}${BUI.l === l.id ? ' sel' : ''}" data-beg="lopen" data-id="${l.id}" aria-pressed="${BUI.l === l.id}">
        <span class="qart${art ? ' ai-' + art : ' noart'}">${art ? '' : '<i>✦</i>'}</span>
        <span class="qcap"><span class="qid">${l.id}</span><span class="qtitle">${esc(l.title)}</span><span class="qst">${c ? '✅ 完了' : op ? '挑戦できます' : '🔒 未開放'}</span></span></button>`;
    });
    h += `</div><button type="button" class="qnav next" data-car="1" aria-label="次のレッスン">›</button></div>`;
    const li = BEG_LESSONS.findIndex(l => l.id === BUI.l);
    if (li >= 0) {
      const l = BEG_LESSONS[li], op = lessonOpen(li), c = !!prog.lessons[l.id];
      h += `<div class="panel qdetail"><div class="qdh"><b>${l.id}　${esc(l.title)}</b><button type="button" class="btn sm" data-beg="lclose">閉じる</button></div>
      <p>${esc(l.learn)}（約${l.mins}分）</p>${op ? '' : '<div class="note">前のレッスンを完了すると進めます。</div>'}
      <div class="bar"><button class="btn ${c ? '' : 'main'}" data-beg="lesson" data-id="${l.id}" ${op && !lock ? '' : 'disabled'}>${c ? 'もう一度' : 'はじめる'}</button></div></div>`;
    }
    h += `<h3>用語集</h3><details class="panel"><summary>用語をひらく（配置（召喚）・SC・攻撃値など）</summary>${Object.entries(BEG_GLOSS).map(([k, v]) => `<p><b>${esc(k)}</b>：${esc(v)}</p>`).join('')}</details>`;
    h += `<h3>設定</h3><div class="panel"><label>案内の量：<select data-begsel="verbosity">${[['full', 'しっかり'], ['mid', 'ほどほど（初期）'], ['min', '最小（危険予告のみ）'], ['off', 'オフ']].map(([v, t]) => `<option value="${v}" ${prog.verbosity === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <div class="note">一度見たヒントは自動では出しません。「しっかり」では状況が繰り返すたびに表示します。</div>
      <label style="display:block;margin-top:8px"><input type="checkbox" data-begsel="assist" ${prog.assist ? 'checked' : ''}> 通常モードでも「危険予告」を表示する（初期はオフ。通常モードの他の表示・操作は変わりません）</label>
      <div style="margin-top:8px"><button class="btn sm" data-beg="resetHints">ヒントをもう一度見る（既読をリセット）</button></div></div>`;
    h += `<h3>バックアップ・復元</h3><div class="panel"><p class="note">デッキ・入門の進行状況・設定を書き出せます。ブラウザのデータを消す前や、別の端末へ移す時にお使いください。</p>
      <button class="btn" data-beg="exportFile">📁 ファイルに書き出す</button> <button class="btn" data-beg="exportText">📋 コピー用テキストを表示</button>
      ${BUI.code ? `<textarea readonly rows="4" style="width:100%;margin-top:6px" id="begcode">${esc(BUI.code)}</textarea><button class="btn sm" data-beg="copyCode">コピー</button>` : ''}
      <hr style="border-color:#333a40"><b>復元</b>：<input type="file" id="begfile" accept=".json,application/json,text/plain"> または貼り付け：<br><textarea rows="2" style="width:100%" id="begpaste" placeholder="BGBK1: で始まるテキスト、またはJSON"></textarea><button class="btn" data-beg="parsePaste" ${lock ? 'disabled' : ''}>内容を確認</button>${lock ? '<span class="note"> 対戦中は復元できません</span>' : ''}
      ${BUI.msg ? `<div class="${BUI.msg.startsWith('✖') ? 'err' : 'ok'}" style="margin-top:6px">${esc(BUI.msg)}</div>` : ''}${restoreHTML()}
      ${BEGC.hasPrev() ? '<div style="margin-top:8px"><button class="btn sm" data-beg="undoRestore">↩ 直前の復元を取り消す</button></div>' : ''}</div>`;
    $('#app').innerHTML = h;
  }
  function restoreHTML() {
    const R = BUI.restore; if (!R) return '';
    const cur = BEGC.summary(userDecks, BEGC.loadProg()), inc = BEGC.summary(R.res.data.decks, R.res.data.beginner);
    const row = (t, a, b) => `<tr><td>${t}</td><td>${a}</td><td>${b}</td></tr>`;
    return `<div class="panel" style="border-color:#c9a45a;margin-top:8px"><b>復元の確認</b>${R.res.warn.length ? '<div class="warn">' + R.res.warn.map(esc).join('<br>') + '</div>' : ''}
    <table class="note" style="width:100%;text-align:left"><tr><th></th><th>今のデータ</th><th>バックアップ${R.res.data.savedAt ? '（' + esc(fmtT(R.res.data.savedAt)) + '）' : ''}</th></tr>
    ${row('自作デッキ', cur.decks + '個：' + esc(cur.names.join('、') || 'なし'), inc.decks + '個：' + esc(inc.names.join('、') || 'なし'))}${row('完了レッスン', cur.lessons + '本', inc.lessons + '本')}${row('クリアしたステージ', cur.stages, inc.stages)}${row('開放済みデッキ', cur.unlocked, inc.unlocked)}</table>
    ${R.step === 2 ? `<div class="err"><b>この操作で、今のデッキ・進行状況・設定が上書きされます。</b>（直前の内容は自動で退避され、復元後に「取り消す」で戻せます）</div><button class="btn danger" data-beg="doOverwrite">本当に上書きして復元</button> <button class="btn" data-beg="cancelRestore">やめる</button>`
      : `<button class="btn danger" data-beg="askOverwrite">上書きして復元…</button> <button class="btn" data-beg="doMerge">統合して復元（バックアップにあるものを追加）</button> <button class="btn" data-beg="cancelRestore">キャンセル</button>`}</div>`;
  }
  const begHome = () => { if (BEG.kind === 'stage') { PMENU.sec = 'solo'; screen = 'prep'; } else screen = 'beg'; };   // クエストは④対戦→ソロプレイ、レッスンは①入門へ戻る
  const refresh = () => { if (screen === 'beg') { const y = window.scrollY; renderBeg(); window.scrollTo(0, y); } else if (screen === 'prep') { const y = window.scrollY; renderPrep(); window.scrollTo(0, y); } };
  const readAny = text => { const res = BEGC.parseBackup(text); if (!res.ok) { BUI.restore = null; BUI.msg = '✖ ' + res.err; } else { BUI.restore = { res, step: 1 }; BUI.msg = ''; } refresh(); };
  function afterRestore(r) {
    if (!r.ok) { BUI.msg = '✖ ' + (r.err || '保存に失敗しました'); BUI.restore = null; return refresh(); }
    userDecks.length = 0; r.decks.forEach(d => userDecks.push(d)); prog = BEGC.loadProg(); BUI.restore = null; BUI.msg = '復元しました' + (r.skipped ? `（ルールに合わないデッキ${r.skipped}件は除外）` : '') + '（「直前の復元を取り消す」で戻せます）'; try { SFX.set(Store.get('bg_sfx') !== '0'); const sb = document.getElementById('sfxbtn'); if (sb) sb.textContent = SFX.on ? '🔊' : '🔇'; } catch (e) { } refresh();
  }
  document.addEventListener('change', e => {
    if (e.target.id === 'begfile') { const f = e.target.files && e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => readAny(String(rd.result)); rd.onerror = () => { BUI.msg = '✖ ファイルを読めませんでした'; refresh(); }; rd.readAsText(f); return; }
    const k = e.target.dataset && e.target.dataset.begsel; if (!k) return;
    if (k === 'verbosity') { prog.verbosity = e.target.value; saveP(); BEG.hints = BEG.hints && prog.verbosity !== 'off'; return; }
    if (k === 'assist') { prog.assist = e.target.checked; saveP(); return; }
    const [sid, w] = k.split('.'); BUI.sel[sid] = { ...(BUI.sel[sid] || {}), [w]: e.target.value };
  });
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-beg]'); if (!el) return; const a = el.dataset.beg, id = el.dataset.id;
    switch (a) {
      case 'lesson': return startLesson(id);
      case 'lopen': case 'lclose': { const tr = document.querySelector('.qcar-track'), x = tr ? tr.scrollLeft : 0; BUI.l = (a === 'lopen' && BUI.l !== id) ? id : null; refresh(); const t2 = document.querySelector('.qcar-track'); if (t2) { t2.style.scrollBehavior = 'auto'; t2.scrollLeft = x; t2.style.scrollBehavior = ''; } return; }
      case 'qopen': { const tr = document.querySelector('.qcar-track'), x = tr ? tr.scrollLeft : 0; BUI.q = BUI.q === id ? null : id; refresh(); const t2 = document.querySelector('.qcar-track'); if (t2) { t2.style.scrollBehavior = 'auto'; t2.scrollLeft = x; t2.style.scrollBehavior = ''; } return; }
      case 'qclose': { const tr = document.querySelector('.qcar-track'), x = tr ? tr.scrollLeft : 0; BUI.q = null; refresh(); const t2 = document.querySelector('.qcar-track'); if (t2) { t2.style.scrollBehavior = 'auto'; t2.scrollLeft = x; t2.style.scrollBehavior = ''; } return; }
      case 'stage': return startStage(id);
      case 'resume': return resumeStage();
      case 'dropResume': BEGC.clearResume(); return refresh();
      case 'resetHints': prog.hints = {}; prog.guides = {}; saveP(); BUI.msg = 'ヒントを最初から表示します'; return refresh();
      case 'exportFile': { const t = JSON.stringify(BEGC.buildBackup(userDecks), null, 1), d = new Date(), n = `taisen-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`; try { const u = URL.createObjectURL(new Blob([t], { type: 'application/json' })), l = document.createElement('a'); l.href = u; l.download = n; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 3000); BUI.msg = `「${n}」を書き出しました。ダウンロードできない環境では「コピー用テキスト」をお使いください。`; } catch (err) { BUI.msg = '✖ ファイルに書き出せませんでした。コピー用テキストをお使いください'; } return refresh(); }
      case 'exportText': BUI.code = BEGC.backupText(BEGC.buildBackup(userDecks)); BUI.msg = ''; return refresh();
      case 'copyCode': { const ta = document.getElementById('begcode'); if (!ta) return; ta.select(); let ok = false; try { if (navigator.clipboard) { navigator.clipboard.writeText(ta.value); ok = true; } else ok = document.execCommand('copy'); } catch (err) { try { ok = document.execCommand('copy'); } catch (e2) { } } UI.toast(ok ? 'コピーしました' : '選択しました。長押し／Ctrl+C でコピーしてください'); return; }
      case 'parsePaste': { const t = document.getElementById('begpaste'); return readAny(t ? t.value : ''); }
      case 'askOverwrite': if (BUI.restore) BUI.restore.step = 2; return refresh();
      case 'cancelRestore': BUI.restore = null; return refresh();
      case 'doOverwrite': if (BUI.restore && !deckLocked()) return afterRestore(BEGC.applyBackup(BUI.restore.res.data, 'overwrite', userDecks)); return;
      case 'doMerge': if (BUI.restore && !deckLocked()) return afterRestore(BEGC.applyBackup(BUI.restore.res.data, 'merge', userDecks)); return;
      case 'undoRestore': { const r = BEGC.undoRestore(); if (!r.ok) { BUI.msg = '✖ ' + r.err; return refresh(); } userDecks.length = 0; r.decks.forEach(d => userDecks.push(d)); prog = BEGC.loadProg(); BUI.msg = '復元を取り消しました'; return refresh(); }
      case 'undo': return doUndo();
      case 'next': return coachNext();
      case 'quitLesson': return leaveSession(true);
      case 'suspend': return suspendStage();
      case 'toggleCoach': BEG.collapsed = !BEG.collapsed; return paintCoach();
      case 'nextLesson': { const i = BEG_LESSONS.findIndex(l => l.id === BEG.id); leaveSession(false); const n = BEG_LESSONS[i + 1]; return n ? startLesson(n.id) : (screen = 'beg', show()); }
      case 'review': { const p = document.getElementById('begreview'); if (p) p.style.display = p.style.display === 'none' ? 'block' : 'none'; return; }
    }
  });

  /* ===== セッションの開始・終了 ===== */
  const mkONL = seat => ({ ai: true, me: seat, queue: [], waiters: [], recv: 0, buf: {}, pending: false, stop: false, seed: 0, got: true });
  function begin(kind, id) {
    UI.ffwd = false; BEG.on = true; BEG.kind = kind; BEG.id = id; BEG.ended = false; BEG.bubble = null; BEG.collapsed = false; BEG.ret = false;
    RNG = BEGC.soloRng((Math.random() * 4294967296) >>> 0); BEGC.undo.clear(); BEGC.REV.reset(); UI.pk = null; UI.sel = null; UI.selHand = null; UI.busy = true; UI.wait = null; UI.overShown = false;
  }
  async function startLesson(id) {
    if (deckLocked()) return UI.toast('対戦中です。決着がつくまで始められません');
    const L = BEG_LESSONS.find(l => l.id === id); if (!L) return;
    { const li = BEG_LESSONS.indexOf(L); if (!lessonOpen(li)) return UI.toast('前のレッスンを完了すると進めます'); }
    begin('lesson', id); BEG.loading = true; BEG.hints = false; BEG.seat = 0; ONL = mkONL(0); AI.sides = new Set(); BEGC.Coach.start(L);
    BEGC.applySetup(L.setup, ['p_oudo', 'p_gob']); G.players[1].name = '相手'; screen = 'battle'; show();
    try { await startTurn(0); await BEGC.lessonBoard(L.setup); } finally { BEG.loading = false; } UI.busy = false; UI.render(); runLoop(); paintCoach();
  }
  async function startStage(id) {
    if (deckLocked()) return UI.toast('対戦中です。決着がつくまで始められません');
    const i = BEG_STAGES.findIndex(s => s.id === id), s = BEG_STAGES[i]; if (!s || !stageOpen(i)) return;
    const ids = decksOpen(), myIds = myDeckIds(), sel = BUI.sel[id] || {}, me = s.me || (myIds.includes(sel.me) ? sel.me : myIds[0]), ai = s.ai || sel.ai || ids[0];
    const dm = findDeck(me), da = findDeck(ai); if (!dm || !da) return;
    if (!s.me && deckKind(dm) !== 'my' && myIds.some(i => deckKind(findDeck(i)) === 'my')) return UI.toast('クエストでは、マイデッキ（所持中のカードだけで組んだデッキ）を使えます');
    if (BEGC.loadResume() && !(await confirmBox('中断した対戦があります。新しく始めると、中断した対戦は破棄されます。よろしいですか？'))) return;
    BEGC.clearResume(); begin('stage', id); BEG.hints = s.hints && prog.verbosity !== 'off'; BEG.shop = s.shop; BEG.seat = 0; BEG.meDeck = me; BEG.aiDeck = ai; BEG.stageKey = id; BEG._abSeen = {};
    ONL = mkONL(0); AI.sides = new Set([1]); newGame(mk(dm.list), mk(da.list)); G.players[1].name = 'AI'; if (playerName()) G.players[0].name = playerName(); G.opt = { coach: true }; if (!s.shop) G.opt.noShop = true; screen = 'battle'; show();
    UI.toast(`あなたは先行です（相手：AI）。${s.shop ? '' : 'このステージではショップは使いません。'}`);
    startTurn(0).then(() => { UI.busy = false; runLoop(); paintCoach(); });
  }
  function resumeStage() {
    if (deckLocked()) return; const r = BEGC.loadResume(); if (!r || r.bad) return;
    const m = r.meta; begin('stage', m.id); BEG.hints = m.hints && prog.verbosity !== 'off'; BEG.shop = m.shop; BEG.seat = m.seat; BEG.meDeck = m.me; BEG.aiDeck = m.ai;
    ONL = mkONL(m.seat); AI.sides = new Set([1 - m.seat]); BEG._abSeen = {}; BEGC.restore(r.snap); if (m.rev) Object.assign(BEGC.REV, m.rev);
    screen = 'battle'; show(); UI.busy = false; UI.toast('中断した対戦を再開しました'); runLoop(); paintCoach();
  }
  function metaNow() { return { kind: 'stage', id: BEG.id, seat: BEG.seat, me: BEG.meDeck, ai: BEG.aiDeck, shop: BEG.shop, hints: BEG.hints, rev: { turns: BEGC.REV.turns, plays: BEGC.REV.plays, deadSeen: BEGC.REV.deadSeen } }; }
  function suspendStage() {
    if (BEG.kind !== 'stage' || !G) return;
    if (!stable()) return UI.toast('AIの手番・処理中は中断できません。自分の手番になってからお試しください');
    if (!BEGC.saveResume(metaNow())) return UI.toast('⚠ 保存できませんでした（容量不足など）。中断せずに続けてください');
    leaveSession(false, true); UI.toast('中断しました。クエストの「続きから」で再開できます');
  }
  function leaveSession(toMenu, keepResume) {
    const o = ONL; if (o) { o.stop = true; } ONL = null; AI.sides = new Set(); G = null; RNG = Math.random; BEG.on = false; BEGC.Coach.stop(); BEGC.undo.clear(); UI.pk = null; UI.sel = null; UI.busy = false;
    const go = document.getElementById('gameover'); if (go) go.remove(); UI.overShown = false; UI.aimEnd && UI.aimEnd();
    if (toMenu !== false || keepResume) { begHome(); show(); } paintCoach();
  }

  /* ===== 既存関数の「包み」（BEG.on の時だけ働く） ===== */
  const confirmBox = msg => new Promise(res => { const d = document.createElement('div'); d.className = 'begdlg'; d.innerHTML = `<div class="dbox"><p>${esc(msg)}</p><div class="dbtn"><button class="btn" data-x="0">キャンセル</button><button class="btn main" data-x="1">はい</button></div></div>`; d.onclick = e => { const b = e.target.closest('[data-x]'); if (b) { d.remove(); res(b.dataset.x === '1'); } }; document.body.appendChild(d); });
  const _doAct = doAct;
  doAct = async function (ev) {
    if (!BEG.on || !ONL || !ONL.ai || !G) return _doAct.apply(this, arguments);
    if (G.over != null || UI.busy || UI.pk || ONL.pending || ONL.aiBusy || G.active !== ONL.me) return _doAct.apply(this, arguments);
    if (BEG.kind === 'lesson') {
      if (ev.t === 'giveup') return UI.toast('レッスンは「やめる」ボタンで戻れます');
      const a = BEGC.Coach.allow(ev);
      if (a === 'END') { await BEGC.Coach.end(); await afterCoach(); return; }
      if (a !== true) { UI.toast(a); flashCoach(); return; }
    } else if (!BEG.shop && (ev.t === 'sell' || ev.t === 'buy')) return UI.toast('このステージではショップは使いません');
    if (ev.t === 'end') { if (BEG.kind === 'stage') BEGC.recordTurnEnd(ONL.me); BEGC.undo.clear(); }
    else if (ev.t !== 'giveup') { BEGC.undo.push(BEGC.snap(BEG.kind === 'lesson' ? BEGC.Coach.state() : null)); if (ev.t === 'play') { const c = G.players[ONL.me].hand[ev.i]; if (c) BEGC.recordPlay(c); } }
    return _doAct.apply(this, arguments);
  };
  const _exec = execEv;
  execEv = async function (ev) { try { return await _exec.apply(this, arguments); } finally { if (BEG.on && G) { try { await afterCoach(); } catch (e) { console.error(e); } } } };
  async function afterCoach() { if (BEG.kind === 'lesson') { await BEGC.Coach.after(); if (BEGC.Coach.done && !BEG.ended) { BEG.ended = true; const l = BEGC.Coach.lesson; prog.lessons[l.id] = true; saveP(); } UI.render(); } paintCoach(); }
  async function coachNext() { await BEGC.Coach.next(); await afterCoach(); }
  async function doUndo() {
    if (!BEG.on || BEG.kind == null) return;
    if (!stable()) return UI.toast('今は戻せません（処理中、またはAIの手番です）。自分の手番の中だけ戻せます');
    const s = BEGC.undo.pop(BEGC.snap(null)); if (!s) return UI.toast('これ以上は戻せません（ターンの開始時点です）');
    const x = BEGC.restore(s); if (BEG.kind === 'lesson') BEGC.Coach.setState(x);
    UI.sel = null; UI.selHand = null; UI.pk = null; BEG.ended = false; UI.render(); paintCoach(); UI.toast('1手戻しました');
  }
  // 砂壁などの「置くマスを選ぶ」場面で、そのステップが指定したマス（hl.cells）以外には置けないようにする（lockPlace を付けたステップのみ。L7）
  wrap(UI, 'pickBoard', async function (o, a) {
    const s = BEG.on && BEG.kind === 'lesson' ? BEGC.Coach.cur() : null;
    if (s && s.lockPlace && s.hl && s.hl.cells && a && a.kind === 'place') {
      const ok = s.hl.cells.map(c => c.join(',')), cells = (a.cells || []).filter(c => ok.includes(c.join(',')));
      if (cells.length) {
        const r = await o.call(this, { ...a, cells, lockMsg: 'ここには置けません。光っているマスに置きましょう' });
        return r && r.every(c => ok.includes(c.join(','))) ? r : null;
      }
    }
    return o.call(this, a);
  });
  wrap(UI, 'gameOver', function (o, w) {
    if (BEG.on && BEG.kind === 'lesson') { afterCoach(); return; }
    const r = o.call(this, w);
    if (BEG.on && BEG.kind === 'stage' && !BEG.ended) { BEG.ended = true; try { onStageEnd(w); } catch (e) { console.error(e); } }
    return r;
  });
  const _leave = leaveOnline;
  leaveOnline = function () { const was = BEG.on, ret = BEG.ret; const r = _leave.apply(this, arguments); if (was) { BEG.on = false; BEGC.Coach.stop(); BEGC.undo.clear(); RNG = Math.random; if (ret) setTimeout(() => { begHome(); show(); }, 0); paintCoach(); } return r; };

  function onStageEnd(w) {
    BEGC.clearResume(); const won = w === BEG.seat, st = BEG_STAGES.find(s => s.id === BEG.id); let msg = '';
    if (won && st) {
      const begUnlockedBefore = begUnlocked(); const first = !(prog.stages[st.id] && prog.stages[st.id].clear); prog.stages[st.id] = { clear: true, turns: G.turn, at: Date.now(), deck: BEG.meDeck };
      if (st.unlock && !begUnlockedBefore.includes(st.unlock)) { prog.unlocked.push(st.unlock); msg = `🎉 「${deckName(st.unlock)}」が開放されました！`; }
      saveP();
    }
    const box = document.querySelector('#gameover .gobox'); if (!box) return;
    const gb = box.querySelector('#goback'); if (gb) { gb.textContent = BEG.kind === 'stage' ? 'クエストへ戻る' : '入門メニューへ戻る'; BEG.ret = true; }
    if (!msg) return; // 振り返りの表示は行わない（メッセージがある時だけ追加）
    const ex = document.createElement('div'); ex.innerHTML = `<div class="gosub">${esc(msg)}</div>`;
    box.insertBefore(ex, gb || null);
  }

  /* ===== 案内役（コーチ）の表示 ===== */
  function flashCoach() { const c = document.getElementById('coach'); if (c) { c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash'); } }
  function paintCoach() {
    let c = document.getElementById('coach'); const show_ = BEG.on && screen === 'battle' && G;
    document.body.classList.toggle('coachon', !!show_);
    if (!show_) { if (c) c.style.display = 'none'; document.body.style.setProperty('--coachh', '0px'); const d = document.getElementById('begdanger'); if (d && !assistOn()) d.style.display = 'none'; applyHl(); return; }
    if (!c) { c = document.createElement('div'); c.id = 'coach'; document.body.appendChild(c); }
    c.style.display = 'block'; c.classList.toggle('mini', BEG.collapsed);
    const un = `<button class="btn sm" data-beg="undo" title="自分の手番の中で、1手ずつ戻せます">↩ 戻す</button>`;
    let body = '';
    if (BEG.kind === 'lesson') {
      const C = BEGC.Coach, L = C.lesson, s = C.cur();
      if (C.done) body = `<div class="coachsay"><b>${esc(GUIDE.tone.done)}</b>「${esc(L.title)}」が完了しました。</div><div class="coachbtn"><button class="btn main" data-beg="nextLesson">${BEG_LESSONS.findIndex(l => l.id === L.id) < BEG_LESSONS.length - 1 ? '次のレッスンへ' : '入門メニューへ'}</button><button class="btn" data-beg="quitLesson">入門メニューへ</button></div>`;
      else body = `<div class="coachsay">${esc(s ? s.say : '')}</div><div class="coachbtn">${s && s.next ? '<button class="btn main" data-beg="next">次へ</button>' : ''}${un}<button class="btn sm" data-beg="quitLesson">やめる</button></div><div class="note">${esc(L.id)} ${esc(L.title)}　${C.i + 1}/${L.steps.length}</div>`;
    } else {
      body = `<div class="coachsay">${BEG.bubble ? esc(BEG.bubble) : esc(GUIDE.tone.start)}</div><div class="coachbtn">${un}<button class="btn sm" data-beg="suspend" title="今の対戦を保存してクエストへ">💾 中断</button></div>`;
    }
    c.innerHTML = `<div class="coachhead"><span class="coachico">${GUIDE.icon}</span><b>${esc(GUIDE.name)}</b><button class="btn sm" data-beg="toggleCoach">${BEG.collapsed ? '▲' : '▼'}</button></div>${BEG.collapsed ? '' : body}`;
    applyHl(); syncCoachH();
  }
  function syncCoachH() { // スマホ：案内役は画面上部に固定。ページ全体をその高さだけ下げ、ボタン類と重ならないようにする
    const c = document.getElementById('coach'), on = c && c.style.display !== 'none' && document.body.classList.contains('coachon');
    if (on && BEG.kind === 'stage') { // 対戦中は案内の枠の高さを縮めない（文章の長さで画面全体が上下に動かないように）
      const key = (BEG.id || '') + '|' + !!BEG.collapsed + '|' + window.innerWidth; if (BEG._chKey !== key) { BEG._chKey = key; BEG._ch = 0; c.style.minHeight = ''; }
      c.style.minHeight = BEG._ch + 'px'; if (c.offsetHeight > BEG._ch) BEG._ch = c.offsetHeight; c.style.minHeight = BEG._ch + 'px';
    } else if (c) c.style.minHeight = '';
    document.body.style.setProperty('--coachh', on && window.innerWidth <= 1000 ? c.offsetHeight + 'px' : '0px');
    if (c && !c._ro && window.ResizeObserver) { c._ro = new ResizeObserver(() => syncCoachH()); c._ro.observe(c); }
  }
  window.addEventListener('resize', () => syncCoachH());
  function applyHl() {
    document.querySelectorAll('.coachhl').forEach(n => n.classList.remove('coachhl'));
    if (!(BEG.on && BEG.kind === 'lesson' && screen === 'battle' && G)) return; const s = BEGC.Coach.cur(); if (!s || !s.hl) return;
    if (s.hl.cells) for (const [x, y] of s.hl.cells) { const n = document.querySelector(`.cell[data-x="${x}"][data-y="${y}"]`); if (n) n.classList.add('coachhl'); }
    if (s.hl.card) { const hand = G.players[0].hand; document.querySelectorAll('.hcard[data-i]').forEach(n => { if (hand[+n.dataset.i] === s.hl.card) n.classList.add('coachhl'); }); } // カードIDで光らせる（選択中に手札の並びがずれても別のカードは光らない）
    if (s.hl.hand != null && !UI.pk && !UI.busy) document.querySelectorAll(`.hcard[data-i="${s.hl.hand}"]`).forEach(n => n.classList.add('coachhl'));
    if (s.hl.btn) document.querySelectorAll(`[data-act="${s.hl.btn}"]`).forEach(n => n.classList.add('coachhl'));
  }
  const assistOn = () => prog.assist && !BEG.on && !!G && screen === 'battle' && G.over == null;
  function say(text, key, always) { // 案内役のひとこと。key は「一度だけ」の既読管理用
    if (prog.verbosity === 'off') return; if (key && !always && prog.hints[key]) return;
    if (key) { prog.hints[key] = true; saveP(); } BEG.bubble = text; BEG.collapsed = false; paintCoach();
  }
  let tickT = null, saveT = null;
  function tick() {
    try {
      const mine = G && ONL ? ONL.me : (G ? G.active : 0), myTurn = G && G.over == null && G.active === mine && (G.phase === 'main' || G.phase === 'action');
      let d = document.getElementById('begdanger'); if (!d) { d = document.createElement('div'); d.id = 'begdanger'; document.body.appendChild(d); }
      const want = (BEG.on && BEG.kind === 'stage' && BEG.hints && prog.verbosity !== 'off') || assistOn();
      let th = null; if (want && myTurn && screen === 'battle') th = BEGC.avatarThreat(mine);
      if (th) { d.style.display = 'block'; d.textContent = `⚠ アバターが狙われています：${th.by.map(e => `${CARDS[e.cid].name.replace(/（.*）/, '')}（${coord(e.x, e.y)}）`).join('・')}`; } else d.style.display = 'none';
      if (BEG.on && BEG.kind === 'stage' && BEG.hints && myTurn && screen === 'battle' && prog.verbosity !== 'off') {
        const p = G.players[mine], full = prog.verbosity === 'full', min = prog.verbosity === 'min';
        if (!min) {
          if (p.deck.length <= 5 && !G.lap) say(BEG_HINTS.lap5.say, 'lap5', full);
          if (own(mine).some(u => !u.dead && !isAv(u) && u.acted > 0 && u.sc === 0)) say(BEG_HINTS.sc0.say, 'sc0', full);
          if (own(1 - mine).some(u => !u.dead && !isAv(u) && u.lp < baseLP(u))) say(BEG_HINTS.chip.say, 'chip', full);
          { // 庇護・魔法耐性・飛翔（砂壁の近く）のキャラが盤に出たら、その試合で最初の1回は必ず説明する
            const seen = BEG._abSeen || (BEG._abSeen = {}), alive = Object.values(G.units).filter(u => !u.dead && !u.hidden);
            const walls = Object.keys(G.walls || {}).map(k => k.split(',').map(Number));
            const nm = u => CARDS[u.cid].name.replace(/（.*）/, '');
            const f = alive.find(u => !isAv(u) && abU(u, 'dwarf') && !seen.dwarf), r = alive.find(u => !isAv(u) && hasResist(u) && !seen.magicResist), fl = alive.find(u => abU(u, 'flight') && !seen.flight && walls.some(w => Math.max(Math.abs(w[0] - u.x), Math.abs(w[1] - u.y)) <= 2));
            const ab = f ? ['dwarf', f] : r ? ['magicResist', r] : fl ? ['flight', fl] : null;
            BEG._abTick = !!ab; if (ab) { seen[ab[0]] = true; BEG.bubble = `【${nm(ab[1])}（${coord(ab[1].x, ab[1].y)}）】` + BEG_ABIL[ab[0]]; BEG.collapsed = false; paintCoach(); }
          }
          if (BEG.shop && G.turn >= 3) say(BEG_HINTS.shop.say, 'shop', false);
          if (!BEG._abTick && G.phase === 'main') for (const c of p.hand) if (BEG_CARD_GUIDE[c] && (full || !prog.guides[c])) { if (!prog.guides[c] || full) { const first = !prog.guides[c]; if (first) { prog.guides[c] = true; saveP(); } if (first || (full && BEG.bubble !== `【${CARDS[c].name.replace(/（.*）/, '')}】${BEG_CARD_GUIDE[c]}`)) { BEG.bubble = `【${CARDS[c].name.replace(/（.*）/, '')}】${BEG_CARD_GUIDE[c]}`; BEG.collapsed = false; paintCoach(); } break; } }
        }
      }
    } catch (e) { console.error(e); }
  }
  wrap(window, 'renderBattle', function (o, ...a) { const r = o.apply(this, a); applyHl(); clearTimeout(tickT); tickT = setTimeout(tick, 250); if (BEG.on && BEG.kind === 'stage') { clearTimeout(saveT); saveT = setTimeout(() => { if (BEG.on && BEG.kind === 'stage' && stable()) BEGC.saveResume(metaNow()); }, 600); } return r; });
})();
/* プレイヤー名の設定（初回の名前入力画面／いつでも変更）。ゲームのルール・AI・セーブ・オンライン同期には触れない。
   名前は端末のブラウザにだけ保存し、AI対戦・入門対戦の自分の席の表示名に使う（相手のAI名は従来どおり）。 */
(function () {
  const gate = () => document.getElementById('namegate');
  function paintBtn() { const b = document.getElementById('namebtn'); if (b) { const n = playerName(); b.textContent = '👤 ' + (n || '名前'); b.title = 'プレイヤー名を変更'; } }
  function applyToGame(n) { // 対戦中なら、自分の席の表示名にすぐ反映する（座席・盤面・ログ以外の保存データは変えない）
    try { if (typeof G !== 'undefined' && G && typeof ONL !== 'undefined' && ONL && ONL.ai && G.players[ONL.me]) { G.players[ONL.me].name = n; if (screen === 'battle') show(); } } catch (e) {}
  }
  function open(first) {
    const old = gate(); if (old) old.remove();
    const cur = playerName();
    const el = document.createElement('div'); el.id = 'namegate'; el.className = 'namegate';
    el.innerHTML = `<div class="ngbox" role="dialog" aria-modal="true" aria-label="プレイヤー名の設定">
      <div class="ngsign serif">⚔</div>
      <h2>${first ? 'ようこそ、冒険者よ' : '名前の変更'}</h2>
      <p class="note">${first ? 'まずは、あなたの名前を決めてください。（あとから変更できます）' : '新しい名前を入力してください。デッキや進行状況はそのままです。'}</p>
      <input type="text" id="ngin" maxlength="${PNAME_MAX * 2}" autocomplete="off" spellcheck="false" placeholder="名前（${PNAME_MAX}文字まで）" value="${esc(cur)}">
      <div class="err" id="nger" style="visibility:hidden">名前を入力してください</div>
      <div class="bar" style="justify-content:center"><button class="btn main" id="ngok">決定</button>${first ? '' : '<button class="btn" id="ngcancel">キャンセル</button>'}</div></div>`;
    document.body.appendChild(el);
    const inp = el.querySelector('#ngin'), er = el.querySelector('#nger');
    const submit = () => {
      const n = cleanName(inp.value);
      if (!n) { er.style.visibility = 'visible'; inp.focus(); return; }
      Store.set(PNAME_KEY, n); el.remove(); paintBtn(); applyToGame(n); try { if (window.lobbyNameChanged) window.lobbyNameChanged(n); } catch (e) { }
      if (UI.toast) UI.toast(first ? `ようこそ、${n}さん` : `名前を「${n}」に変更しました`);
    };
    el.querySelector('#ngok').onclick = submit;
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    inp.addEventListener('input', () => { if (cleanName(inp.value)) er.style.visibility = 'hidden'; });
    const c = el.querySelector('#ngcancel'); if (c) c.onclick = () => el.remove();
    setTimeout(() => { try { inp.focus(); inp.select(); } catch (e) {} }, 30);
  }
  window.openNameDialog = () => open(false);
  const nb = document.getElementById('namebtn'); if (nb) nb.onclick = e => { e.stopPropagation(); open(false); };
  paintBtn();
  if (!playerName()) open(true); // 初回：名前を決めるまで、他の画面は操作できない
})();
/* ---------- 共通ロビー（Supabase）：段階1 ----------
   ・匿名ID（ログイン画面なし）／プレイヤー名の登録（DBの lb_set_name）／いまオンラインの人数と名前（Realtime Presence）
   ・P2P版にだけ入る。「ロビーに入る」を押すまで、いっさい通信しない。
   ・どの処理も失敗してよい作りで、ゲームのルール・AI・既存の6桁の部屋番号対戦には触れない（例外はすべてここで受ける）。
   ・段階2以降（募集一覧・部屋・招待URL・PeerJSへの接続）は、このあとに追加する。 */
const LBC = {
  url: 'https://xilpjccckwjrrrifnsyq.supabase.co',
  key: 'sb_publishable_xV5F9ucoYBLiq616tMVpPQ_wg2GTWiL',   // 公開用キー（サイトに入れてよいもの）。service_role / secret は絶対にここへ入れない
  sdk: ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/dist/umd/supabase.js', 'https://unpkg.com/@supabase/supabase-js@2.49.8/dist/umd/supabase.js'],
  channel: 'lobby-main', onKey: 'bg_lobbyOn_v1', maxShow: 40
};
const LBN = { state: 'off', err: '', sb: null, ch: null, me: null, peers: [], gen: 0, nameTimer: null, entered: false };

const lbWantOn = () => { try { return Store.get(LBC.onKey) === '1'; } catch (e) { return false; } };
const lbSetWant = v => { try { Store.set(LBC.onKey, v ? '1' : '0'); } catch (e) { } };
const lbTimeout = (p, ms, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg || 'timeout')), ms))]);

function lbLoadSdk() {
  return new Promise((res, rej) => {
    if (window.supabase && window.supabase.createClient) return res();
    let i = 0;
    const next = () => {
      if (window.supabase && window.supabase.createClient) return res();
      if (i >= LBC.sdk.length) return rej(new Error('SDK_LOAD'));
      const s = document.createElement('script'); s.src = LBC.sdk[i++]; s.async = true;
      const t = setTimeout(() => { s.onload = s.onerror = null; next(); }, 12000);
      s.onload = () => { clearTimeout(t); next(); }; s.onerror = () => { clearTimeout(t); next(); };
      document.head.appendChild(s);
    };
    next();
  });
}
function lbErrMsg(e) {
  const m = String((e && (e.message || e.code || e)) || '');
  if (/Anonymous sign-ins are disabled/i.test(m)) return 'ロビーの設定（匿名ログイン）が有効になっていません。';
  if (/BAD_NAME/.test(m)) return 'この名前はロビーでは使えません。名前を変更してください。';
  if (/RATE_LIMIT/.test(m)) return '操作が多すぎます。少し待ってからやり直してください。';
  if (/SDK_LOAD/.test(m)) return 'ロビーの通信ライブラリを読み込めませんでした。ネット接続を確認してください。';
  if (/timeout|timed out|TIMED_OUT/i.test(m)) return 'ロビーに接続できませんでした（時間切れ）。';
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return 'ロビーに接続できませんでした。ネット接続を確認してください。';
  return 'ロビーに接続できませんでした（' + m.slice(0, 40) + '）。';
}
const lbPeerName = s => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, PNAME_MAX) || '？';

/* --- 画面 --- */
const lbQ = on => (typeof qmHTML === 'function' ? qmHTML(on) : '');   // 自動マッチング（ui_13）の表示
function lbInner() { return lbBase() + lbQ(LBN.state === 'on'); }
function lbBase() {
  const S = LBN.state;
  if (S === 'off') return `<p class="note">いまオンラインの人数と名前が見られます（ログイン不要）。「ロビーに入る」を押すまで、通信はしません。入ると、あなたの<b>名前</b>と<b>接続中であること</b>だけが、ロビーにいる人に見えます。</p><div class="bar"><button class="btn main" data-lb="enter">ロビーに入る</button></div>`;
  if (S === 'connecting') return `<p class="note">ロビーに接続しています…</p>`;
  if (S === 'error') return `<div class="err">✖ ${esc(LBN.err)}</div><p class="note">ゲームや、「ルームマッチ」（部屋番号）には影響しません。</p><div class="bar"><button class="btn main" data-lb="enter">もう一度つなぐ</button><button class="btn" data-lb="leave">やめる</button></div>`;
  const me = LBN.me && LBN.me.id, ps = LBN.peers.slice().sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : a.name.localeCompare(b.name, 'ja')));
  const shown = ps.slice(0, LBC.maxShow), more = ps.length - shown.length;
  return `<div><b>いまオンライン：<span class="serif" style="font-size:18px">${ps.length}</span>人</b></div>
  <div class="lbpeers">${shown.map(p => `<span class="lbchip${p.id === me ? ' me' : ''}">${esc(p.name)}${p.id === me ? '（あなた）' : ''}</span>`).join('')}${more > 0 ? `<span class="note">ほか${more}人</span>` : ''}</div>
  <div class="bar"><button class="btn" data-lb="leave">ロビーから出る</button></div>`;
}
function lobbyNetHTML() { return `<h3 style="margin-top:22px">ランダムマッチ　<span class="badge serif">β</span></h3><div class="panel" id="lbnet" style="max-width:640px">${lbInner()}</div>`; }
function lbPaint() { const el = document.getElementById('lbnet'); if (el) el.innerHTML = lbInner(); }

/* --- 接続 --- */
function lbSetState(s, err) { LBN.state = s; LBN.err = err || ''; lbPaint(); }
function lbSync() {
  try {
    const st = LBN.ch ? LBN.ch.presenceState() : {};
    LBN.peers = Object.keys(st).map(k => { const metas = st[k] || []; const m = metas[metas.length - 1] || {}; return { id: k, name: lbPeerName(m.name) }; });
    lbPaint();
  } catch (e) { }
}
async function lbRpc(fn, args) {
  const { data, error } = await lbTimeout(LBN.sb.rpc(fn, args || {}), 15000, 'timeout');
  if (error) throw new Error(error.message || error.code || 'rpc');
  return data;
}
async function lbEnter(search) {
  const gen = ++LBN.gen; LBN.entered = false;
  lbTeardown(false);
  lbSetState('connecting');
  try {
    await lbLoadSdk();
    if (!LBN.sb) LBN.sb = window.supabase.createClient(LBC.url, LBC.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'bg-lobby-auth' }, realtime: { params: { eventsPerSecond: 5 } } });
    const sb = LBN.sb;
    let { data: { session } } = await lbTimeout(sb.auth.getSession(), 10000, 'timeout');
    if (!session) {
      const r = await lbTimeout(sb.auth.signInAnonymously(), 15000, 'timeout');
      if (r.error) throw new Error(r.error.message || 'signin');
      session = r.data && r.data.session;
    }
    if (!session) throw new Error('signin');
    if (gen !== LBN.gen) return;
    // 名前の登録（10秒に1回までの制限に当たったら、すでに登録済みの名前をそのまま使う）
    let prof = null;
    try { prof = await lbRpc('lb_set_name', { p_name: playerName() }); }
    catch (e) { if (/RATE_LIMIT/.test(e.message)) prof = await lbRpc('lb_me'); else throw e; }
    if (gen !== LBN.gen) return;
    LBN.me = { id: (prof && prof.id) || session.user.id, name: (prof && prof.name) || playerName() };
    const ch = sb.channel(LBC.channel, { config: { presence: { key: LBN.me.id } } });
    LBN.ch = ch;
    ch.on('presence', { event: 'sync' }, () => { if (gen === LBN.gen) lbSync(); });
    ch.subscribe(async (status, err) => {
      if (gen !== LBN.gen) return;
      if (status === 'SUBSCRIBED') {
        try { await ch.track({ name: LBN.me.name }); } catch (e) { return lbSetState('error', lbErrMsg(e)); }
        lbSetWant(true); lbSetState('on'); lbSync();
        if (!LBN.entered) { LBN.entered = true; try { if (typeof qmOnLobbyOn === 'function') qmOnLobbyOn(!!search); } catch (e) { } }   // 入室1回につき1度だけ（再接続のたびには探さない）
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        lbSetState('error', lbErrMsg(new Error(status === 'TIMED_OUT' ? 'timeout' : (err && err.message) || 'channel')));
      }
    });
  } catch (e) { if (gen === LBN.gen) lbSetState('error', lbErrMsg(e)); }
}
function lbTeardown(clearState) {
  const ch = LBN.ch; LBN.ch = null; LBN.peers = [];
  if (ch && LBN.sb) { try { LBN.sb.removeChannel(ch); } catch (e) { } }
  if (clearState) { LBN.me = null; }
}
function lbLeave() { try { if (typeof qmOnLobbyLeave === 'function') qmOnLobbyLeave(); } catch (e) { } LBN.gen++; lbTeardown(true); lbSetWant(false); lbSetState('off'); }

/* 名前を変えたとき：DBの名前を更新し、ロビーに見える名前も差し替える（10秒制限に当たったら少し待って再試行） */
function lobbyNameChanged(n) {
  if (LBN.state !== 'on' || !LBN.sb) return;
  clearTimeout(LBN.nameTimer);
  const gen = LBN.gen;
  const go = async (tries) => {
    try {
      const prof = await lbRpc('lb_set_name', { p_name: n });
      if (gen !== LBN.gen || !LBN.ch) return;
      LBN.me.name = prof.name; await LBN.ch.track({ name: prof.name });
    } catch (e) {
      if (/RATE_LIMIT/.test(e.message) && tries < 3) { LBN.nameTimer = setTimeout(() => go(tries + 1), 11000); return; }
      if (UI && UI.toast) UI.toast('ロビーの名前を更新できませんでした：' + lbErrMsg(e));
    }
  };
  go(0);
}
window.lobbyNameChanged = lobbyNameChanged;

document.addEventListener('click', e => {
  const b = e.target && e.target.closest ? e.target.closest('[data-lb]') : null; if (!b) return;
  e.stopPropagation();
  try { const a = b.dataset.lb; if (a === 'enter') lbEnter(true); else if (a === 'leave') lbLeave(); else if (a === 'search') qmStart(false); else if (a === 'cancel') qmCancel(); } catch (err) { lbSetState('error', lbErrMsg(err)); }
});
// 前回「ロビーに入った」ままなら、起動後に自動でつなぐ（名前が決まっているときだけ）
setTimeout(() => { try { if (lbWantOn() && playerName() && LBN.state === 'off') lbEnter(); } catch (e) { } }, 1500);
/* ---------- 共通ロビー：自動マッチング（段階2〜3）----------
   「ロビーに入る」「対戦相手を探す」で、DB（lb_quick_match）が2人を組み合わせ、組まれた2人を既存の PeerJS 対戦（対戦準備画面→対戦）へ引き渡す。
   ・待っていた人がホスト、後から来た人がゲスト（DBが決める）。以降の対戦準備・対戦は既存の仕組みをそのまま使う。
   ・ゲストは、DBが発行した合言葉をホストに示し、ホストがDBに照合する（合言葉は1回限り）。ホストの接続IDは部屋ごとの使い捨て。
   ・ホストの接続（PeerJS）が失敗して部屋を閉じるときは lb_leave_room を使う（ゲストに失敗の責任を負わせない）。
     lb_report_connect(false) は「ゲストがホストにつながらない」「相手が来ない」の報告にだけ使う。
   ・探すたびに世代番号（gen）を進め、古い非同期の結果・タイマー・接続は、世代が違えば捨てる。
   ・6桁の部屋番号による対戦（createRoom / joinRoom）は変更しない。 */
const QM = {
  mode: 'free',          // 探しているルール（free＝フリーデッキルール／my＝マイデッキルール）。DBの組み合わせ（p_mode）に渡す
  st: 'idle',            // idle / searching / waiting（ホスト待機）/ connecting（ゲスト接続中）/ prep（対戦準備中）/ playing（対戦中）
  gen: 0, tries: 0, role: null, room: null, msg: '', msgKind: '', note: '',
  waitStart: 0, guestSeenAt: 0, hbBusy: false, hbErr: 0, peerErr: null, pend: [], tm: {},
  // 時間の設定（テストでは短くする）
  maxWaitMs: 120000, openMs: 10000, connectMs: 15000, attemptMs: 5000, retryGapMs: 1500, ackMs: 10000, noShowMs: 30000, hbMs: 3000, maxTries: 3
};
const qmClient = () => (/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || '') ? 'mobile' : 'desktop');
const qmSleep = (gen, ms) => new Promise(r => setTimeout(r, ms)).then(() => { if (gen !== QM.gen) throw { why: 'cancel' }; });
const qmFmt = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const qmReport = (ok, err, ms) => { try { if (LBN.sb) lbRpc('lb_report_connect', { p_ok: ok, p_err: err || null, p_ms: Math.round(ms || 0), p_client: qmClient() }).catch(() => { }); } catch (e) { } };
const qmLeaveDb = () => { try { if (LBN.sb) return lbRpc('lb_leave_room').catch(() => { }); } catch (e) { } return Promise.resolve(); };

/* --- 後始末：タイマー・待機中の接続・PeerJS をすべて止める（古い情報を残さない） --- */
function qmClear() {
  for (const k of Object.keys(QM.tm)) { clearTimeout(QM.tm[k]); clearInterval(QM.tm[k]); }
  QM.tm = {};
  for (const c of QM.pend) { try { c.close(); } catch (e) { } }
  QM.pend = []; QM.peerErr = null; QM.hbBusy = false; QM.hbErr = 0; QM.guestSeenAt = 0;
}
function qmDropNet() { if (!ONL) closeNet(); }
function qmDropLob() { if (LOB && LOB.matched && !ONL) { closeNet(); LOB = null; } }   // 自動マッチングで作った部屋（準備画面）を片づける
function qmFinish(kind, msg) {   // 探す処理を終える（idle に戻し、結果を表示）
  QM.gen++; qmClear(); qmDropLob(); QM.st = 'idle'; QM.role = null; QM.room = null; QM.note = '';
  QM.msg = msg || ''; QM.msgKind = kind || '';
  lbPaint(); if (screen === 'prep' && !ONL) renderPrep();
}
function qmStartTick() { QM.tm.tick = setInterval(() => { if (QM.st === 'waiting' || QM.st === 'searching') lbPaint(); }, 1000); }

/* --- 画面 --- */
function qmHTML(onState) {
  const S = QM.st, busy = !!(LOB || ONL);
  if (!onState && S === 'idle') return '';
  const cancel = `<div class="bar"><button class="btn" data-lb="cancel">キャンセル</button></div>`;
  const note = QM.note ? `<div class="warn" style="margin:6px 0">${esc(QM.note)}</div>` : '';
  if (S === 'searching') return `<div class="lbq">${note}<p class="note">対戦相手を探しています…</p>${cancel}</div>`;
  if (S === 'waiting') return `<div class="lbq">${note}<p class="note">${QM.guestSeenAt ? '対戦相手が見つかりました。接続しています…' : `対戦相手を待っています…（${qmFmt(Date.now() - QM.waitStart)} / ${qmFmt(QM.maxWaitMs)}）`}</p>${cancel}</div>`;
  if (S === 'connecting') return `<div class="lbq">${note}<p class="note">対戦相手が見つかりました。接続しています…</p>${cancel}</div>`;
  if (S === 'prep') return `<div class="lbq"><p class="note">自動マッチングで対戦準備中です。</p></div>`;
  if (S === 'playing') return `<div class="lbq"><p class="note">対戦中です。</p></div>`;
  const m = QM.msg ? `<div class="${QM.msgKind === 'timeout' ? 'warn' : 'err'}" style="margin:6px 0">${esc(QM.msg)}</div>` : '';
  return `<div class="lbq"><p class="note">探すルール：<b>${RULE_NAME[QM.st !== 'idle' ? QM.mode : (typeof PMENU !== 'undefined' && PMENU.rule === 'my' ? 'my' : 'free')]}</b>（同じルールの相手と組みます）</p>${m}${busy ? '<p class="note">部屋・対戦の途中です。終わってから探せます。</p>' : '<div class="bar"><button class="btn main" data-lb="search">対戦相手を探す</button></div>'}</div>`;
}

/* --- 開始 --- */
function qmOnLobbyOn(search) {
  if (search) qmStart(false);
  else if (QM.st === 'idle' && !LOB && !ONL) qmLeaveDb();   // 前回の部屋（再読み込みで取り残されたもの）を残さない
}
function qmOnLobbyLeave() { if (['searching', 'waiting', 'connecting'].includes(QM.st)) qmCancel(); }
async function qmStart(retry) {
  if (!retry && QM.st !== 'idle') return;
  if (!(LBN.state === 'on' && LBN.sb && LBN.me)) return qmFinish('error', 'ロビーにつながってから探してください。');
  if (LOB || ONL || (typeof deckLocked === 'function' && deckLocked())) return qmFinish('error', '部屋または対戦の途中のため、探せません。');
  if (!retry) { QM.tries = 0; QM.mode = (typeof PMENU !== 'undefined' && PMENU.rule === 'my') ? 'my' : 'free'; }
  const gen = ++QM.gen; qmClear(); QM.st = 'searching'; QM.msg = ''; QM.msgKind = ''; QM.role = null; QM.room = null;
  if (!retry) QM.note = '';
  qmStartTick(); lbPaint(); if (screen === 'prep') renderPrep();
  try {
    try { await loadPeerJS(); } catch (e) { throw { why: 'peerjs-load', fatal: true }; }
    if (gen !== QM.gen) return;
    qmDropNet();
    await qmLeaveDb();                                  // 古い部屋が残っていれば閉じてから探す
    if (gen !== QM.gen) return;
    const room = await lbRpc('lb_quick_match', { p_mode: QM.mode });
    if (gen !== QM.gen) { qmLeaveDb(); return; }        // 探している間にキャンセルされた：作られた部屋はすぐ閉じる
    QM.room = room;
    if (room.role === 'host') qmHost(gen, room); else qmGuest(gen, room);
  } catch (e) { if (gen === QM.gen) qmFail(gen, e, false); }
}
async function qmCancel() {
  const was = QM.st;
  qmFinish('', '');
  qmDropNet();
  await qmLeaveDb();
  if (was !== 'idle') UI.toast && UI.toast('マッチングをキャンセルしました');
}

/* --- 失敗の処理（report=true は「ゲストがホストにつながらなかった」ときだけ） --- */
function qmWhyMsg(e) {
  const w = (e && (e.why || e.type || e.message)) || '';
  if (/peerjs-load/.test(w)) return '通信ライブラリ（PeerJS）を読み込めませんでした。ネット接続を確認してください。';
  if (/RATE_LIMIT/.test(w)) return '操作が多すぎます。少し待ってからやり直してください。';
  if (/BAD_MODE/.test(w)) return 'マイデッキルールのランダムマッチには、Supabase の更新が必要です（supabase/schema.sql を再実行してください）。フリーデッキルールは今までどおり遊べます。';
  if (/NO_NAME/.test(w)) return '名前が登録されていません。ロビーに入り直してください。';
  if (/ALREADY_IN_ROOM/.test(w)) return 'すでに別の部屋にいます。';
  if (/rejected|full/.test(w)) return '相手に受け入れられませんでした。';
  if (/timeout|noack/.test(w)) return '接続できませんでした（時間切れ）。';
  if (/closed/.test(w)) return '相手との接続が切れました。';
  if (/peer-unavailable/.test(w)) return '相手の接続が見つかりませんでした。';
  return '接続できませんでした（' + String(w).slice(0, 30) + '）。';
}
async function qmFail(gen, e, report) {
  if (gen !== QM.gen) return;
  const why = (e && (e.why || e.type || e.message)) || 'error', msg = qmWhyMsg(e), t0 = QM.t0 || Date.now();
  QM.gen++; qmClear(); qmDropNet(); qmDropLob(); LOBERR = '';
  QM.st = 'searching';
  if (report) await qmReport(false, String(why), Date.now() - t0);   // ゲストの報告：その人はこの部屋に戻れなくなる（DB）
  else await qmLeaveDb();                                              // ホスト側・探す途中の失敗：部屋を閉じる（ゲストの失敗扱いにしない）
  if ((e && e.fatal) || /RATE_LIMIT|NO_NAME|BAD_NAME|BAD_MODE/.test(String(why))) return qmFinish('error', msg);   // 再試行しても直らない失敗は、すぐ知らせる
  if (++QM.tries > QM.maxTries) return qmFinish('error', msg + `（${QM.maxTries}回やり直しましたが、つながりませんでした）`);
  QM.note = `${msg}　別の相手を探しています（再試行 ${QM.tries}/${QM.maxTries}）`;
  await qmSleep(QM.gen, 600).catch(() => { });
  qmStart(true);
}

/* --- ホスト（待っていた人） --- */
function qmOpenPeer(id, ms) {
  return new Promise((res, rej) => {
    let done = false;
    const p = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
    const t = setTimeout(() => { if (done) return; done = true; try { p.destroy(); } catch (e) { } rej({ type: 'timeout' }); }, ms);
    p.on('open', () => { if (done) { try { p.destroy(); } catch (e) { } return; } done = true; clearTimeout(t); res(p); });
    p.on('error', e => { if (!done) { done = true; clearTimeout(t); try { p.destroy(); } catch (_) { } rej(e); } else if (QM.peerErr) QM.peerErr(e); });
    p.on('disconnected', () => { if (done && !p.destroyed) { try { p.reconnect(); } catch (_) { } } });
  });
}
function qmTimers(gen) {
  QM.tm.hb = setInterval(() => qmHb(gen), QM.hbMs); qmHb(gen);
  qmArmWait(gen);
}
function qmArmWait(gen) {
  clearTimeout(QM.tm.wait); QM.waitStart = Date.now();
  QM.tm.wait = setTimeout(async () => {
    if (gen !== QM.gen || QM.role !== 'host' || QM.st !== 'waiting') return;
    if (QM.guestSeenAt) return qmArmWait(gen);       // 相手が見つかって接続待ちのあいだは打ち切らない（来なければ下の見張りが処理する）
    qmFinish('timeout', '対戦相手が見つかりませんでした（' + qmFmt(QM.maxWaitMs) + '）。もう一度探せます。'); qmDropNet(); await qmLeaveDb();
  }, QM.maxWaitMs);
}
async function qmHost(gen, room) {
  QM.st = 'waiting'; QM.role = 'host'; QM.t0 = Date.now(); qmTimers(gen); lbPaint(); if (screen === 'prep') renderPrep();
  let p;
  try { p = await qmOpenPeer(room.peer_id, QM.openMs); } catch (e) { return qmFail(gen, { why: 'host-peer-' + ((e && e.type) || 'error') }, false); }   // ホストの接続が開けない：部屋を閉じて探し直す
  if (gen !== QM.gen) { try { p.destroy(); } catch (e) { } return; }
  PEER = p;
  p.on('connection', conn => qmHostConn(gen, conn));
  QM.peerErr = e => { if (gen === QM.gen && QM.st === 'waiting' && ['network', 'server-error', 'socket-error', 'socket-closed'].includes(e && e.type)) qmFail(gen, { why: 'host-peer-' + e.type }, false); else if (UI.toast) UI.toast('通信エラー：' + ((e && (e.type || e.message)) || '')); };
  try { await lbRpc('lb_room_ready'); } catch (e) { if (gen === QM.gen && !/BAD_STATE/.test(e.message)) return qmFail(gen, e, false); }
}
function qmHostConn(gen, conn) {
  if (gen !== QM.gen) { try { conn.close(); } catch (e) { } return; }
  if ((CONN && CONN.open) || QM.pend.length >= 3) {      // すでに相手がいる／確認待ちが多すぎる：断る
    conn.on('open', () => { try { conn.send({ k: 'full' }); } catch (e) { } setTimeout(() => { try { conn.close(); } catch (e) { } }, 400); });
    return;
  }
  QM.pend.push(conn);
  const drop = () => { QM.pend = QM.pend.filter(c => c !== conn); };
  const to = setTimeout(() => { if (!conn._qm) { drop(); try { conn.close(); } catch (e) { } } }, 10000);
  conn.on('close', () => { clearTimeout(to); drop(); });
  conn.on('data', async m => {
    if (conn._qm || conn._chk || !m || m.k !== 'hello') return;
    conn._chk = true; clearTimeout(to);
    let ok = false;
    if (typeof m.token === 'string') { try { ok = (await lbRpc('lb_verify_guest', { p_token: m.token })) === true; } catch (e) { ok = false; } }   // 合言葉の照合はDBが行う（1回限り）
    if (gen !== QM.gen || (CONN && CONN.open) || !ok) {
      drop(); try { conn.send({ k: 'full' }); } catch (e) { } setTimeout(() => { try { conn.close(); } catch (e) { } }, 400); return;
    }
    conn._qm = true; drop();
    for (const c of QM.pend) { try { c.close(); } catch (e) { } } QM.pend = [];
    qmHostAccept(gen, conn);
  });
}
function qmHostAccept(gen, conn) {
  const room = QM.room || {}; clearTimeout(QM.tm.noshow);
  CONN = conn; setupConn(conn);
  if (!LOB) { enterLobby(room.code || 'AUTO', 'host'); LOB.matched = true; }
  const L = LOB; L.room.guest = true; L.room.guestReady = false; L.starting = false;
  QM.st = 'prep'; QM.guestSeenAt = 0; clearTimeout(QM.tm.wait);
  qmReport(true, null, Date.now() - (QM.t0 || Date.now()));
  netSend({ k: 'room', room: L.room }); lbPaint(); if (screen === 'prep') renderPrep();
}
/* ホストの画面に出ている「相手」が消えた（ゲストが出た・切れた）：準備画面は残し、安全に待機へ戻す */
function qmHostGuestGone() {
  if (!LOB || !LOB.matched || LOB.role !== 'host' || ONL) return;
  const gen = QM.gen;
  QM.st = 'waiting'; QM.guestSeenAt = 0; qmArmWait(gen);   // 準備画面のまま、あらためて最大2分待つ（DB側も2分で閉じる）
  qmReport(false, 'guest-lost', 0);                       // まだ「満員」ならDBが待機に戻す（ゲストへの罰は無い）
  lbPaint();
}

/* --- ゲスト（後から来た人） --- */
async function qmGuest(gen, room) {
  QM.st = 'connecting'; QM.role = 'guest'; QM.t0 = Date.now(); qmTimers(gen); lbPaint(); if (screen === 'prep') renderPrep();
  try {
    let p; try { p = await qmOpenPeer(null, QM.openMs); } catch (e) { throw { why: 'guest-peer-' + ((e && e.type) || 'error') , local: true }; }
    if (gen !== QM.gen) { try { p.destroy(); } catch (e) { } return; }
    PEER = p;
    const deadline = QM.t0 + QM.connectMs;
    let conn = null;
    while (!conn) {                                         // ホストの接続が開くまで、数秒つなぎ直す
      if (gen !== QM.gen) throw { why: 'cancel' };
      const left = deadline - Date.now(); if (left <= 0) throw { why: 'timeout' };
      const r = await new Promise(resolve => {
        let fin = false; const c = PEER.connect(room.peer_id, { reliable: true, serialization: 'json' });
        const end = v => { if (!fin) { fin = true; clearTimeout(tm); QM.peerErr = null; resolve(v); } };
        const tm = setTimeout(() => end({ t: 'timeout', c }), Math.min(left, QM.attemptMs));
        QM.peerErr = e => end({ t: 'err', e, c });
        c.on('open', () => end({ t: 'open', c }));
        c.on('error', e => end({ t: 'err', e, c }));
      });
      if (gen !== QM.gen) { try { r.c.close(); } catch (e) { } throw { why: 'cancel' }; }
      if (r.t === 'open') { conn = r.c; break; }
      try { r.c.close(); } catch (e) { }
      if (r.t === 'err' && r.e && r.e.type !== 'peer-unavailable') throw { why: (r.e.type || 'error') };
      await qmSleep(gen, QM.retryGapMs);
    }
    CONN = conn; setupConn(conn);
    const ack = new Promise((res, rej) => {                   // ホストが合言葉を確認して部屋の情報を返すまで待つ
      conn.on('data', m => { if (m && m.k === 'room') res(m.room); else if (m && m.k === 'full') rej({ why: 'rejected' }); });
      conn.on('close', () => rej({ why: 'closed' }));
      QM.tm.ack = setTimeout(() => rej({ why: 'noack' }), QM.ackMs);
    });
    ack.catch(() => { });
    conn.send({ k: 'hello', token: room.guest_token });
    const hostRoom = await ack;
    if (gen !== QM.gen) { qmDropNet(); return; }
    clearTimeout(QM.tm.ack);
    // 成功：既存の対戦準備画面へ（二重に入らない）
    if (LOB) throw { why: 'already-in-lobby' };
    LOBERR = ''; enterLobby(room.code || 'AUTO', 'guest'); LOB.matched = true; LOB.room = hostRoom; onRoomChange();
    QM.st = 'prep'; QM.note = ''; QM.tries = 0; clearTimeout(QM.tm.wait);
    qmReport(true, null, Date.now() - QM.t0);
    lbPaint();
  } catch (e) {
    if (gen !== QM.gen || (e && e.why === 'cancel')) return;
    qmFail(gen, e, !!(e && /^(timeout|noack|peer-unavailable)$/.test(e.why || '')));   // 報告するのは「ホストにつながらなかった」ときだけ（自分側の失敗・拒否・切断は報告しない）
  }
}
/* ゲストの画面：対戦準備中にホストとの接続が切れた（legacy側が LOB を消し、メッセージを出している） */
function qmGuestHostGone() {
  if (QM.role !== 'guest' || ONL) return;
  QM.gen++; qmClear(); QM.st = 'idle'; QM.role = null; QM.room = null; QM.note = '';
  QM.msg = '相手（ホスト）との接続が切れました。もう一度探せます。'; QM.msgKind = 'error';
  qmLeaveDb(); lbPaint();
}

/* --- DBの生存通知（3秒ごと）：待機・接続・準備のあいだ、部屋の状態を受け取る --- */
async function qmHb(gen) {
  if (QM.hbBusy || gen !== QM.gen) return;
  QM.hbBusy = true;
  try {
    const r = await lbRpc('lb_heartbeat'); if (gen !== QM.gen) return;
    QM.hbErr = 0; qmApply(gen, r);
  } catch (e) {
    if (gen !== QM.gen || /RATE_LIMIT/.test(e.message)) return;
    if (++QM.hbErr >= 4 && QM.st !== 'playing' && QM.st !== 'prep') qmFail(gen, { why: 'lobby-offline' }, false);
  } finally { QM.hbBusy = false; }
}
function qmApply(gen, r) {
  if (QM.st === 'playing') return;                             // 対戦中は、DBの状態で対戦を止めない（対戦は PeerJS が処理する）
  const rm = r && r.room;
  if (!rm || r.closed) return qmClosed(gen, rm);
  QM.room = Object.assign(QM.room || {}, rm);
  if (QM.role === 'host') {
    if (rm.has_guest && !QM.guestSeenAt && QM.st === 'waiting') {
      QM.guestSeenAt = Date.now(); lbPaint();
      clearTimeout(QM.tm.noshow);                                 // 相手が決まったのに接続してこない（30秒）：待機に戻す（ゲストへの罰は無い）
      QM.tm.noshow = setTimeout(() => {
        if (gen !== QM.gen || QM.st !== 'waiting' || !QM.guestSeenAt) return;
        QM.guestSeenAt = 0; qmReport(false, 'guest-no-show', QM.noShowMs); QM.note = '相手が接続してこなかったため、別の相手を待ちます。'; qmArmWait(gen); lbPaint();
      }, QM.noShowMs);
    } else if (!rm.has_guest && QM.guestSeenAt && QM.st === 'waiting') { QM.guestSeenAt = 0; clearTimeout(QM.tm.noshow); lbPaint(); }
  }
}
function qmClosed(gen, rm) {
  const reason = rm && rm.closed_reason, st = QM.st, role = QM.role;
  if (st === 'connecting') return qmFail(gen, { why: 'room-closed' }, false);          // つなぐ途中で部屋が閉じた：責任なしで別の相手を探す
  if (st === 'waiting') return qmFinish(reason === 'wait_timeout' ? 'timeout' : 'error', reason === 'wait_timeout' ? '対戦相手が見つかりませんでした。もう一度探せます。' : 'ロビーの部屋が閉じられました。もう一度探してください。');
  if (st === 'prep' && !ONL) {
    const msg = role === 'host' ? (reason === 'wait_timeout' ? '対戦相手が見つからないまま時間が過ぎたため、部屋を閉じました。もう一度探せます。' : 'ロビーの部屋が閉じられました。もう一度探してください。') : '相手（ホスト）が退出しました。もう一度探せます。';
    qmDropNet(); LOB = null; qmFinish(reason === 'wait_timeout' ? 'timeout' : 'error', msg);
  }
}

/* --- 既存の関数との接続（既存の処理は書き換えず、呼び出しを包む） --- */
(function () {
  // 対戦準備画面の「部屋を出る」
  const _leaveLobby = leaveLobby;
  leaveLobby = function () {
    if (LOB && LOB.matched && !ONL) { QM.gen++; qmClear(); QM.st = 'idle'; QM.role = null; QM.room = null; QM.note = ''; QM.msg = ''; qmLeaveDb(); lbPaint(); }
    return _leaveLobby.apply(this, arguments);
  };
  // 対戦の開始・終了
  const _startOnline = startOnline;
  startOnline = function () {
    if (LOB && LOB.matched) {
      QM.st = 'playing'; clearTimeout(QM.tm.wait); clearTimeout(QM.tm.noshow); lbPaint();
      if (LOB.role === 'host') lbRpc('lb_set_status', { p_status: 'playing' }).catch(() => { });
    }
    return _startOnline.apply(this, arguments);
  };
  const _leaveOnline = leaveOnline;
  leaveOnline = function () {
    if (QM.st === 'playing') { QM.gen++; qmClear(); QM.st = 'idle'; QM.role = null; QM.room = null; QM.msg = ''; qmLeaveDb(); lbPaint(); }
    return _leaveOnline.apply(this, arguments);
  };
  // 接続が切れたとき
  const _onNetClose = onNetClose;
  onNetClose = function (conn) {
    const m = LOB && LOB.matched, role = LOB && LOB.role, cur = CONN === conn;
    const ret = _onNetClose.apply(this, arguments);
    if (m && cur && !ONL && QM.st === 'prep') { if (role === 'host') qmHostGuestGone(); else qmGuestHostGone(); }   // 自分で閉じたとき（QMが空）には何もしない
    return ret;
  };
  // 探している間は、AI・同じ端末の対戦も始めない（探した結果が対戦画面を奪わないように）
  const busyQ = () => ['searching', 'waiting', 'connecting'].includes(QM.st);
  for (const nm of ['startBattle', 'startAI']) {
    const f = nm === 'startBattle' ? startBattle : startAI; const wrap = function () {
      if (busyQ()) { UI.toast && UI.toast('ロビーで対戦相手を探している間は、他の対戦は始められません。先にキャンセルしてください'); return; }
      return f.apply(this, arguments);
    };
    if (nm === 'startBattle') startBattle = wrap; else startAI = wrap;
  }
  // 探している間は、6桁の部屋番号の対戦は始められない（探している接続を壊さないため）
  for (const nm of ['createRoom', 'joinRoom']) {
    const f = nm === 'createRoom' ? createRoom : joinRoom; const wrap = function () {
      if (['searching', 'waiting', 'connecting'].includes(QM.st)) { UI.toast && UI.toast('ロビーで対戦相手を探している間は、部屋番号の対戦は始められません。先にキャンセルしてください'); return; }
      return f.apply(this, arguments);
    };
    if (nm === 'createRoom') createRoom = wrap; else joinRoom = wrap;
  }
})();
/* ---------- 対戦中の画面ロック ----------
   ・対戦が始まると対戦画面に固定し、タブ（メニュー）を隠して、他の画面へ移れないようにする。
   ・戻るボタン：履歴に1件足して、対戦中の「戻る」は対戦画面に留める。ページを閉じる・再読み込み・URL入力は、ブラウザの確認ダイアログで止める（ブラウザの仕様上、完全には禁止できない）。
   ・対戦が決着して「結果」を閉じる（G=null）と、自動で解除。投了・通信切断（敗北）・結果画面は従来どおり。
   ・対戦中にエラーが出たときだけ「中断して戻る」ボタンを出す（戻れなくなる事故を防ぐ）。
   ・入門（レッスン／クエスト）も同じ。抜けるときは、その画面の「やめる」「中断」「結果を閉じる」を使う（G=null で自動解除）。
   既存のゲーム進行・通信には触れず、show()／タブのクリックを包むだけ。 */
const BL = { on: false, pushed: false, popping: false, rePush: false, err: false };
const blActive = () => { try { return !!G && (G.over == null || !!UI.overShown); } catch (e) { return false; } };
function blEnsureBtn() {
  let b = document.getElementById('blexit');
  if (BL.on && BL.err) {
    if (!b) { b = document.createElement('button'); b.id = 'blexit'; b.type = 'button'; b.className = 'btn blexit'; b.textContent = '⚠ 対戦を中断してサイトに戻る'; b.onclick = blForceExit; document.body.appendChild(b); }
  } else if (b) b.remove();
}
function blSync() {
  const a = blActive();
  if (a === BL.on) return blEnsureBtn();
  BL.on = a; document.body.classList.toggle('inbattle', a);
  try {
    if (a) {
      BL.err = false;
      if (BL.popping) BL.rePush = true; else if (!BL.pushed) { history.pushState({ bgBattle: 1 }, ''); BL.pushed = true; }
    } else {
      BL.err = false;
      if (BL.pushed && !BL.popping) { BL.popping = true; BL.pushed = false; history.back(); }
    }
  } catch (e) { BL.pushed = false; BL.popping = false; }
  blEnsureBtn();
}
/* 中断して戻る（強制）：オンラインなら退出＝相手には通信切断（相手の勝ち）として伝わる */
function blForceExit() {
  try { if (ONL) ONL.stop = true; } catch (e) { }
  try { leaveOnline(); } catch (e) { try { closeNet(); } catch (e2) { } try { ONL = null; LOB = null; } catch (e3) { } }
  const go = document.getElementById('gameover'); if (go) go.remove();
  try { UI.overShown = false; UI.busy = false; UI.pk = null; UI.sel = null; UI.selHand = null; } catch (e) { }
  try { const m = $('#modal'); if (m) m.style.display = 'none'; const d = $('#dlg'); if (d) d.innerHTML = ''; } catch (e) { }
  G = null; screen = 'prep';
  try { show(); } catch (e) { try { $('#app').innerHTML = '<p>対戦を終了しました。</p>'; } catch (e2) { } }
  blSync();
}
(function () {
  const _show = show;
  show = function () {
    if (blActive() && screen !== 'battle') screen = 'battle';   // どこから呼ばれても、対戦中は対戦画面に固定
    const r = _show.apply(this, arguments); blSync(); return r;
  };
  // タブ／画面移動ボタン（data-act=nav）を、対戦中は無効にする（他のクリック処理より先に止める）
  window.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-act=nav]') : null;
    if (el && blActive() && el.dataset.s !== 'battle') { e.stopImmediatePropagation(); e.preventDefault(); UI.toast('対戦中は他のページへ移動できません。対戦を終えると戻れます（投了もできます）'); }
  }, true);
  window.addEventListener('popstate', () => {
    try {
      if (BL.popping) { BL.popping = false; if (BL.rePush && blActive()) { BL.rePush = false; history.pushState({ bgBattle: 1 }, ''); BL.pushed = true; } BL.rePush = false; return; }
      if (blActive()) { history.pushState({ bgBattle: 1 }, ''); BL.pushed = true; UI.toast('対戦中は「戻る」は使えません'); }
      else BL.pushed = false;
    } catch (e) { }
  });
  window.addEventListener('beforeunload', e => { if (blActive()) { e.preventDefault(); e.returnValue = ''; return ''; } });
  const onErr = () => { if (BL.on) { BL.err = true; blEnsureBtn(); } };
  window.addEventListener('error', onErr); window.addEventListener('unhandledrejection', onErr);
  // 結果画面を閉じた（G=null）など、show() を通らずに状態が変わった場合の取りこぼし防止
  setInterval(() => { try { blSync(); } catch (e) { } }, 1000);
})();
/* ---------- デザイン用の補助（表示だけ） ----------
   ・各画面の先頭に、既存のカードイラスト（加工なし）を並べたヒーロー帯を出す。ゲームの処理・状態には触れない。
   ・#app が描き換えられるたびに（どの描画経路でも）自動で付け直す。対戦画面には出さない。 */
(function () {
  const HERO = {
    beg: { k: 'TUTORIAL', t: '入門', s: 'レッスンで基本のルールを学び、最初の一歩を踏み出そう', a: ['rookieAdv', 'signpost', 'vetAdv'] },
    cards: { k: 'CARD LIBRARY', t: 'カード一覧', s: 'すべてのカードの能力とイラストを確認できます', a: ['angelHigh', 'redDragon', 'kraken'] },
    builder: { k: 'DECK BUILDING', t: 'デッキ構築', s: '30枚のデッキを組んで、自分だけの戦術をつくろう', a: ['knightCaptain', 'heroSword', 'iceWitch'] },
    prep: { k: 'BATTLE', t: '対戦', s: '', a: ['hero', 'redDragon', 'angelHigh'] }
  };
  const heroFor = () => {
    const h = HERO[screen]; if (!h) return null;
    if (screen !== 'prep') return h;
    const multi = typeof PMENU !== 'undefined' && PMENU.sec === 'multi';
    return Object.assign({}, h, multi ? { s: '同じ端末で、またはオンラインで、腕を競おう', a: ['paladin', 'blackWolf', 'moonDragon'] } : { s: 'CPUとの対戦と、クエストに挑もう', a: ['hero', 'redDragon', 'vetRanger'] });
  };
  const esc2 = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function paint() {
    try {
      const app = document.getElementById('app'); if (!app) return;
      const h = heroFor(), cur = app.querySelector(':scope > .hero');
      document.body.dataset.scr = screen;
      if (!h) { if (cur) cur.remove(); app.removeAttribute('data-hero'); return; }
      const key = screen + '|' + h.s;
      if (cur && cur.dataset.key === key) { app.setAttribute('data-hero', ''); return; }
      if (cur) cur.remove();
      const el = document.createElement('div'); el.className = 'hero'; el.dataset.key = key; el.setAttribute('role', 'banner');
      el.innerHTML = `<div class="hbg ai-${h.a[0]}"></div><div class="htx"><div class="hkick">${esc2(h.k)}</div><div class="htitle">${esc2(h.t)}</div>${h.s ? `<div class="hsub">${esc2(h.s)}</div>` : ''}</div><div class="harts" aria-hidden="true">${h.a.map(id => `<div class="hart ai-${id}"></div>`).join('')}</div>`;
      app.insertBefore(el, app.firstChild); app.setAttribute('data-hero', '');
    } catch (e) { }
  }
  const app = document.getElementById('app');
  if (app) new MutationObserver(paint).observe(app, { childList: true });
  paint(); window.__heroPaint = paint;   // 再描画の直後に同期で呼び、スクロール復元より前にバナーを入れる（あとから入ると画面が押し下げられる）
})();

/* クエスト・カルーセルの前へ／次へ（表示枚数分ずつ送る）と端のボタン無効化 */
(function () {
  function sync(root) {
    const tr = root.querySelector('.qcar-track'); if (!tr) return;
    const p = root.querySelector('.qnav.prev'), n = root.querySelector('.qnav.next');
    if (p) p.disabled = tr.scrollLeft <= 2;
    if (n) n.disabled = tr.scrollLeft + tr.clientWidth >= tr.scrollWidth - 2;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-car]'); if (!b) return;
    const root = b.closest('[data-car-root]'), tr = root.querySelector('.qcar-track');
    tr.scrollBy({ left: (+b.dataset.car) * tr.clientWidth, behavior: 'smooth' });
  });
  document.addEventListener('scroll', e => { if (e.target.classList && e.target.classList.contains('qcar-track')) sync(e.target.closest('[data-car-root]')); }, true);
  new MutationObserver(() => document.querySelectorAll('[data-car-root]').forEach(sync)).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', () => document.querySelectorAll('[data-car-root]').forEach(sync));
})();

/* #app を再描画しても、スクロール位置（ページ・内側のスクロール枠）が動かないようにする。
   同じ画面の再描画のときだけ復元し、画面切替（nav）は従来どおり。ボタン押下で画面が飛ぶのを全画面で防ぐ。 */
(function () {
  const app = document.getElementById('app'); if (!app) return;
  const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  let lastScreen = null;
  const key = (e, i) => (e.id || '') + '|' + e.className + '|' + i;
  Object.defineProperty(app, 'innerHTML', {
    get() { return desc.get.call(this); },
    set(v) {
      const same = typeof screen !== 'undefined' && lastScreen === screen;
      if (typeof screen !== 'undefined') lastScreen = screen;
      if (!same) { desc.set.call(this, v); return; }
      const y = window.scrollY, h = this.offsetHeight, saved = [];
      this.querySelectorAll('*').forEach((e, i) => { if (e.scrollTop || e.scrollLeft) saved.push([key(e, i), e.scrollTop, e.scrollLeft]); });
      this.style.minHeight = h + 'px';   // 一瞬ページが縮んでスクロールが詰められるのを防ぐ
      desc.set.call(this, v);
      if (window.__heroPaint) window.__heroPaint();
      if (saved.length) { const m = new Map(saved.map(s => [s[0], s])); this.querySelectorAll('*').forEach((e, i) => { const s = m.get(key(e, i)); if (s) { e.style.scrollBehavior = 'auto'; e.scrollTop = s[1]; e.scrollLeft = s[2]; e.style.scrollBehavior = ''; } }); }
      window.scrollTo({ top: y, left: window.scrollX, behavior: 'instant' });
      this.style.minHeight = '';
    }
  });
})();
/* ---------- イベント ---------- */
let lpTimer = null, lpFired = false;
function showBoardFull() { // パソコン：盤をA〜G・1〜7の表示ごと画面いっぱいに表示
  const bw = document.querySelector('.boardwrap'); if (!bw) return;
  let ov = document.getElementById('bfull'); if (ov) ov.remove();
  ov = document.createElement('div'); ov.id = 'bfull'; ov.dataset.t = Date.now();
  const cl = bw.cloneNode(true); cl.querySelectorAll('[data-act],[data-card]').forEach(n => { n.removeAttribute('data-act'); n.removeAttribute('data-card'); });
  ov.appendChild(cl); document.body.appendChild(ov);
  let cs = 100; const W = window.innerWidth - 32, H = window.innerHeight - 32;
  for (let k = 0; k < 4; k++) { ov.style.setProperty('--cs', cs + 'px'); const r = cl.getBoundingClientRect(); const f = Math.min(W / r.width, H / r.height); if (Math.abs(f - 1) < 0.01) break; cs = Math.max(30, cs * f - (f < 1 ? 0.5 : 0)); }
  ov.style.setProperty('--cs', cs.toFixed(1) + 'px');
  ov.onclick = () => { if (Date.now() - +ov.dataset.t < 400) return; ov.remove(); };
}
/* マス上のカードを確認する（長押し・右クリック）：2枚重なっているときは、どちらを見るか選ばせる。公開カードが先。
   「警戒」の印がついた相手の非公開カードも、長押し・右クリックで確認できる */
function cellCards(x, y) {
  const vw = VW(), out = [], nm0 = c => (CARDS[c] ? CARDS[c].name : c);
  const vis = U().find(u => !u.dead && !u.hidden && u.x === x && u.y === y);
  if (vis) out.push({ k: 'unit', uid: vis.uid, cid: vis.cid, label: '公開：' + nm0(vis.cid) });
  const hm = U().find(u => u.hidden && !u.dead && u.owner === vw && u.x === x && u.y === y);
  if (hm) out.push({ k: 'unit', uid: hm.uid, cid: hm.cid, label: '非公開（自分）：' + nm0(hm.cid) });
  const tr = G.traps && G.traps[x + ',' + y];
  if (tr && tr.hidden && tr.owner === vw) { const c = tr.spell || 'thornTrap'; out.push({ k: 'card', cid: c, label: '非公開（自分）：' + nm0(c) }); }
  const fm = U().find(u => u.hidden && !u.dead && u.marked && u.owner !== vw && u.x === x && u.y === y);
  if (fm) out.push({ k: 'peek', cid: fm.cid, label: '警戒の印：' + nm0(fm.cid) });
  if (tr && tr.hidden && tr.marked && tr.owner !== vw) { const c = tr.spell || 'thornTrap'; out.push({ k: 'peek', cid: c, label: '警戒の印：' + nm0(c) }); }
  return out;
}
async function cellView(list, x, y) {
  if (Date.now() - (UI._cvAt || 0) < 900) return; UI._cvAt = Date.now();
  let it = list[0];
  if (list.length > 1) {
    const r = await localAsk('このマスには2枚のカードがあります。どちらを見ますか？', [...list.map(l => l.label), 'キャンセル']);
    it = list.find(l => l.label === r); if (!it) return;
  }
  setTimeout(() => { if (it.k === 'peek') UI.peek(VW(), it.cid, coord(x, y)); else showDetail(it.cid, it.uid); }, 60); // 選択ボタンを押したクリックで、すぐ閉じてしまわないようにずらす
}
function pressCell(e) { // 盤のマスの上で、確認の選択が必要（2枚重なり）または印のついたカードのとき、そのマスの情報を返す
  if (!G || screen !== 'battle' || !e.target.closest || e.target.closest('#bfull,#modal,#dlg')) return null;
  const ce = e.target.closest('.board .cell'); if (!ce) return null;
  const x = +ce.dataset.x, y = +ce.dataset.y, L = cellCards(x, y);
  return L.length >= 2 || (L.length === 1 && L[0].k === 'peek') ? { L, x, y } : null;
}
document.addEventListener('pointerdown', e => {
  if (PCV() && screen === 'battle' && !e.target.closest('#bfull') && e.button === 0) { const ce = e.target.closest('.board .cell'); if (ce && !ce.querySelector('.unit') && !e.target.closest('[data-card]')) { lpFired = false; clearTimeout(lpTimer); lpTimer = setTimeout(() => { lpFired = true; showBoardFull(); }, 600); return; } }
  { const pc = pressCell(e); if (pc) { lpFired = false; clearTimeout(lpTimer); lpTimer = setTimeout(() => { lpFired = true; cellView(pc.L, pc.x, pc.y); }, 500); return; } }
  const el = e.target.closest('[data-card]'); if (!el) return;
  lpFired = false; clearTimeout(lpTimer);
  lpTimer = setTimeout(() => { lpFired = true; showDetail(el.dataset.card, el.dataset.uid); }, 500);
});
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => document.addEventListener(ev, () => clearTimeout(lpTimer)));
document.addEventListener('scroll', () => clearTimeout(lpTimer), true);
document.addEventListener('contextmenu', e => { const pc = pressCell(e); if (pc) { e.preventDefault(); lpFired = false; cellView(pc.L, pc.x, pc.y); return; } const el = e.target.closest('[data-card]'); if (el) { e.preventDefault(); lpFired = false; showDetail(el.dataset.card, el.dataset.uid); } });
document.addEventListener('click', onClick);
document.addEventListener('change', e => {
  const s = e.target.dataset.sel; if (!s) return;
  const v = e.target.value;
  if (s === 'loadDeck') { if (v) { loadDeck(v); renderBuilder(); } return; }
  if (s === 'prep.a') { PREP.a = v; renderPrep(); return; }
  if (s === 'prep.b') { PREP.b = v; renderPrep(); return; }
  if (s === 'prep.me') { PREP.me = v; renderPrep(); return; }
  if (s === 'prep.ai') { PREP.ai = v; renderPrep(); return; }
  if (s === 'prep.seat') { PREP.seat = +v; renderPrep(); return; }
  if (s === 'lob.deck') { if (LOB) { LOB.deckId = v; renderPrep(); } return; }
  const [sc, k] = s.split('.');
  if (sc === 'F') { F[k] = v; renderCards(); } else { B.F[k] = v; renderBuilder(); }
});
document.addEventListener('input', e => {
  const s = e.target.dataset.in;
  if (s === 'F.q') { F.q = e.target.value; fillGrid(); }
  else if (s === 'BF.q') { B.F.q = e.target.value; fillPool(); }
  else if (e.target.id === 'dname') B.name = e.target.value;
});
document.querySelectorAll('nav button').forEach(b => b.dataset.act = 'nav');
{ const sb = document.getElementById('sfxbtn'); if (sb) { const paint = () => { sb.textContent = SFX.on ? '🔊' : '🔇'; }; paint(); sb.onclick = e => { e.stopPropagation(); SFX.set(!SFX.on); paint(); SFX.play('select'); }; } }
show();
