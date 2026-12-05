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
