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
  if (S === 'error') return `<div class="err">✖ ${esc(LBN.err)}</div><p class="note">ゲームや、下の「オンライン対戦」（部屋番号）には影響しません。</p><div class="bar"><button class="btn main" data-lb="enter">もう一度つなぐ</button><button class="btn" data-lb="leave">やめる</button></div>`;
  const me = LBN.me && LBN.me.id, ps = LBN.peers.slice().sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : a.name.localeCompare(b.name, 'ja')));
  const shown = ps.slice(0, LBC.maxShow), more = ps.length - shown.length;
  return `<div><b>いまオンライン：<span class="serif" style="font-size:18px">${ps.length}</span>人</b></div>
  <div class="lbpeers">${shown.map(p => `<span class="lbchip${p.id === me ? ' me' : ''}">${esc(p.name)}${p.id === me ? '（あなた）' : ''}</span>`).join('')}${more > 0 ? `<span class="note">ほか${more}人</span>` : ''}</div>
  <div class="bar"><button class="btn" data-lb="leave">ロビーから出る</button></div>`;
}
function lobbyNetHTML() { return `<h3 style="margin-top:22px">共通ロビー　<span class="badge serif">β</span></h3><div class="panel" id="lbnet" style="max-width:640px">${lbInner()}</div>`; }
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
