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
