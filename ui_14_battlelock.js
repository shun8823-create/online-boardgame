/* ---------- 対戦中の画面ロック ----------
   ・対戦が始まると対戦画面に固定し、タブ（メニュー）を隠して、他の画面へ移れないようにする。
   ・戻るボタン：履歴に1件足して、対戦中の「戻る」は対戦画面に留める。ページを閉じる・再読み込み・URL入力は、ブラウザの確認ダイアログで止める（ブラウザの仕様上、完全には禁止できない）。
   ・対戦が決着して「結果」を閉じる（G=null）と、自動で解除。投了・通信切断（敗北）・結果画面は従来どおり。
   ・対戦中にエラーが出たときだけ「中断して戻る」ボタンを出す（戻れなくなる事故を防ぐ）。
   ・入門（レッスン／入門対戦）は、独自の「中断→再開」の流れがあるため対象外。
   既存のゲーム進行・通信には触れず、show()／タブのクリックを包むだけ。 */
const BL = { on: false, pushed: false, popping: false, rePush: false, err: false };
const blActive = () => { try { return !!G && !(typeof BEG !== 'undefined' && BEG.on) && (G.over == null || !!UI.overShown); } catch (e) { return false; } };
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
