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
