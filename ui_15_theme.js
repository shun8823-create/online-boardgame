/* ---------- デザイン用の補助（表示だけ） ----------
   ・各画面の先頭に、既存のカードイラスト（加工なし）を並べたヒーロー帯を出す。ゲームの処理・状態には触れない。
   ・#app が描き換えられるたびに（どの描画経路でも）自動で付け直す。対戦画面には出さない。 */
(function () {
  const HERO = {
    beg: { k: 'TUTORIAL', t: '入門', s: 'レッスンで基本のルールを学び、最初の一歩を踏み出そう', a: ['rookieAdv', 'paladin', 'vetMage'] },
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
  paint();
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
