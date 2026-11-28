(function () {
  const $ = id => document.getElementById(id);
  const C = window.CFG || {};
  const KEY = 'lamma_session';
  const BASE = 'https://mido-nour-tareeq.github.io/midoface/';
  let S = null, ME = null, BL = new Set(), cur = 'feed', FR = [], tab = 'all';

  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === 'on') Object.entries(v).forEach(([n, f]) => e.addEventListener(n, f));
      else if (k === 'text') e.textContent = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
    });
    kids.flat().forEach(k => k != null && e.append(k));
    return e;
  }
  const save = s => { S = s; s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); };
  async function ensure() {
    if (!S) return false;
    if (S.expires_at && S.expires_at * 1000 > Date.now() + 60000) return true;
    const r = await fetch(C.url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST',
      headers: { apikey: C.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: S.refresh_token }) });
    if (!r.ok) { save(null); return false; }
    const j = await r.json(); save(j); return true;
  }
  async function api(path, opt = {}) {
    await ensure();
    return fetch(C.url + path, Object.assign({}, opt, { headers: Object.assign({ apikey: C.key, 'Content-Type': 'application/json' },
      S ? { Authorization: 'Bearer ' + S.access_token } : {}, opt.headers || {}) }));
  }
  const uid = () => ME.id;
  const pub = p => C.url + '/storage/v1/object/public/social/' + p;
  function ago(t) {
    const s = (Date.now() - new Date(t)) / 1000;
    if (s < 60) return 'دلوقتي';
    if (s < 3600) return Math.floor(s / 60) + ' د';
    if (s < 86400) return Math.floor(s / 3600) + ' س';
    return Math.floor(s / 86400) + ' يوم';
  }
  const avatar = (u, cls) => h('img', { class: 'av ' + (cls || ''), src: u || 'icon-192.png', alt: '', loading: 'lazy' });
  function sheet(items) {
    const s = h('div', { class: 'sheet', on: { click: e => e.target === s && s.remove() } },
      h('div', {}, items.map(([t, f, red]) => h('button', { class: red ? 'red' : '', text: t, on: { click: () => { s.remove(); f && f(); } } })),
        h('button', { text: 'إلغاء', on: { click: () => s.remove() } })));
    document.body.append(s);
  }

  // image compress to max 1080px JPEG, hard cap ~1MB
  function compress(file, max) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        let q = 0.8;
        const go = () => c.toBlob(b => {
          if (!b) return rej();
          if (b.size > 900 * 1024 && q > 0.4) { q -= 0.15; return go(); }
          URL.revokeObjectURL(url); res(b);
        }, 'image/jpeg', q);
        go();
      };
      img.onerror = rej; img.src = url;
    });
  }
  async function upload(file, max) {
    const b = await compress(file, max);
    const path = uid() + '/' + Date.now() + '.jpg';
    const r = await api('/storage/v1/object/social/' + path, { method: 'POST', body: b, headers: { 'Content-Type': 'image/jpeg' } });
    if (!r.ok) throw new Error('up');
    return path;
  }

  // ---------- auth ----------
  $('google').onclick = () => {
    const back = BASE + (window.LammaNative ? '?native=1' : '');
    const url = C.url + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(back);
    if (window.LammaNative) window.LammaNative.openGoogle(url); else location.href = url;
  };
  function hashSession() {
    const hs = location.hash.slice(1);
    if (hs.indexOf('access_token=') < 0) return null;
    const p = new URLSearchParams(hs);
    return { access_token: p.get('access_token'), refresh_token: p.get('refresh_token'),
      expires_at: +p.get('expires_at') || Math.floor(Date.now() / 1000) + (+p.get('expires_in') || 3600) };
  }
  function bridge(hash) {
    const link = 'com.mido.lamma://auth' + hash;
    const d = h('div', { id: 'bridge' }, h('h2', { text: 'تم تسجيل الدخول' }), h('p', { text: 'اضغط الزر للرجوع للتطبيق' }),
      h('a', { href: link, text: 'ارجع للتطبيق' }));
    document.body.append(d); setTimeout(() => { location.href = link; }, 400);
  }

  async function loadMe(user) {
    let r = await api('/rest/v1/profiles?id=eq.' + user.id + '&select=*');
    let rows = r.ok ? await r.json() : [];
    if (!rows.length) {
      const m = user.user_metadata || {};
      const name = (m.full_name || m.name || (user.email || '').split('@')[0] || 'مستخدم').slice(0, 40);
      const body = { id: user.id, name, avatar_url: m.avatar_url || m.picture || null };
      r = await api('/rest/v1/profiles', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });
      rows = r.ok ? await r.json() : [];
    }
    ME = rows[0];
    const b = await api('/rest/v1/blocks?select=blocked_id');
    BL = new Set(b.ok ? (await b.json()).map(x => x.blocked_id) : []);
    await loadFr();
  }
  async function loadFr() {
    const r = await api('/rest/v1/friendships?select=id,requester_id,addressee_id,status');
    FR = r.ok ? await r.json() : [];
    const n = FR.filter(x => x.status === 'pending' && x.addressee_id === uid()).length;
    const bd = document.querySelector('[data-go=friends] small'); if (bd) bd.textContent = n ? 'الأصدقاء (' + n + ')' : 'الأصدقاء';
  }
  function fstat(id) {
    const f = FR.find(x => x.requester_id === id || x.addressee_id === id);
    if (!f) return ['none']; if (f.status === 'accepted') return ['friends', f];
    return [f.requester_id === uid() ? 'sent' : 'received', f];
  }
  const friendIds = () => FR.filter(x => x.status === 'accepted').map(x => x.requester_id === uid() ? x.addressee_id : x.requester_id);
  function friendBtn(id, after) {
    const [st, f] = fstat(id);
    const run = async fn => { await fn(); await loadFr(); after(); };
    if (st === 'none') return h('button', { class: 'btn', text: 'إضافة صديق', on: { click: () => run(() => api('/rest/v1/friendships', { method: 'POST', body: JSON.stringify({ requester_id: uid(), addressee_id: id }) })) } });
    if (st === 'sent') return h('button', { class: 'btn sec', text: 'إلغاء الطلب', on: { click: () => run(() => api('/rest/v1/friendships?id=eq.' + f.id, { method: 'DELETE' })) } });
    if (st === 'received') return h('span', {}, h('button', { class: 'btn', text: 'قبول', on: { click: () => run(() => api('/rest/v1/friendships?id=eq.' + f.id, { method: 'PATCH', body: JSON.stringify({ status: 'accepted' }) })) } }), ' ',
      h('button', { class: 'btn sec', text: 'رفض', on: { click: () => run(() => api('/rest/v1/friendships?id=eq.' + f.id, { method: 'DELETE' })) } }));
    return h('button', { class: 'btn sec', text: 'أصدقاء ✓ (إلغاء)', on: { click: () => confirm('تلغي الصداقة؟') && run(() => api('/rest/v1/friendships?id=eq.' + f.id, { method: 'DELETE' })) } });
  }
  async function friendsView() {
    await loadFr();
    const rr = FR.filter(x => x.status === 'pending' && x.addressee_id === uid());
    const ids = new Set([...FR.map(x => x.requester_id), ...FR.map(x => x.addressee_id)]);
    const prof = async q => { const r = await api('/rest/v1/profiles?select=id,name,avatar_url,bio&' + q); return r.ok ? r.json() : []; };
    const row = u => { const r = h('div', { class: 'card ph' }, avatar(u.avatar_url), h('div', { class: 'sp' }, h('b', { text: u.name, on: { click: () => go('prof', u.id) } }), h('small', { text: u.bio || '' })));
      r.append(friendBtn(u.id, () => go('friends'))); return r; };
    if (rr.length) {
      view.append(h('h3', { text: 'طلبات الصداقة (' + rr.length + ')' }));
      (await prof('id=in.(' + rr.map(x => x.requester_id).join(',') + ')')).forEach(u => view.append(row(u)));
    }
    const fids = friendIds();
    view.append(h('h3', { text: 'أصدقائي (' + fids.length + ')' }));
    if (fids.length) (await prof('id=in.(' + fids.join(',') + ')')).forEach(u => view.append(row(u)));
    else view.append(h('p', { class: 'hint', text: 'لسه مفيش أصدقاء.' }));
    const q = h('input', { type: 'text', placeholder: 'ابحث بالاسم...' });
    const res = h('div');
    const doSearch = async () => {
      res.innerHTML = '';
      const t = q.value.trim().replace(/[,()*%]/g, '');
      const rows = await prof((t ? 'name=ilike.*' + encodeURIComponent(t) + '*&' : '') + 'id=neq.' + uid() + '&order=created_at.desc&limit=30');
      rows.filter(u => !BL.has(u.id) && (t || !ids.has(u.id))).forEach(u => res.append(row(u)));
      if (!res.children.length) res.append(h('p', { class: 'hint', text: 'مفيش نتايج.' }));
    };
    q.addEventListener('input', () => { clearTimeout(q.t); q.t = setTimeout(doSearch, 350); });
    view.append(h('h3', { text: 'ناس ممكن تعرفهم' }), q, res); doSearch();
  }

  // ---------- views ----------
  const view = $('view');
  function setNav(n) {
    cur = n;
    document.querySelectorAll('.bar button').forEach(b => b.classList.toggle('on', b.dataset.go === n));
  }
  document.querySelectorAll('.bar button').forEach(b => b.onclick = () => go(b.dataset.go));
  function go(n, arg) {
    setNav(n); view.innerHTML = ''; window.scrollTo(0, 0);
    ({ friends: friendsView, feed: feedView, new: newView, me: () => profileView(uid()), admin: adminView, prof: () => profileView(arg), post: () => postView(arg), settings: settingsView })[n]();
  }

  function postCard(p, opts = {}) {
    const mine = p.user_id === uid(), likes = (p.likes[0] || {}).count || 0, cms = (p.comments[0] || {}).count || 0;
    const card = h('div', { class: 'card' });
    const who = p.profiles || {};
    card.append(h('div', { class: 'ph' }, avatar(who.avatar_url),
      h('div', { class: 'sp' }, h('b', { text: who.name || 'مستخدم', on: { click: () => go('prof', p.user_id) } }), h('small', { text: ago(p.created_at) })),
      h('button', { class: 'menu', text: '⋯', on: { click: () => sheet(mine || ME.is_admin
        ? [['حذف المنشور', () => delPost(p, card), true]].concat(mine ? [] : [['حظر صاحب المنشور', () => block(p.user_id)]])
        : [['إبلاغ عن المنشور', () => report({ post_id: p.id })], ['حظر صاحب المنشور', () => block(p.user_id)]]) } })));
    if (p.body) card.append(h('div', { class: 'body', text: p.body }));
    if (p.image_url) card.append(h('img', { class: 'pimg', src: p.image_url, loading: 'lazy', alt: '' }));
    const lk = h('button', { text: (p.liked ? '👍 ' : '👍🏻 ') + likes });
    if (p.liked) lk.classList.add('liked');
    lk.onclick = async () => {
      if (p.liked) { p.liked = false; p.likes = [{ count: likes - 1 }]; await api('/rest/v1/likes?post_id=eq.' + p.id + '&user_id=eq.' + uid(), { method: 'DELETE' }); }
      else { p.liked = true; p.likes = [{ count: likes + 1 }]; await api('/rest/v1/likes', { method: 'POST', body: JSON.stringify({ post_id: p.id, user_id: uid() }) }); }
      card.replaceWith(postCard(p, opts));
    };
    card.append(h('div', { class: 'acts' }, lk, h('button', { text: '💬 ' + cms, on: { click: () => opts.inPost ? null : go('post', p.id) } })));
    return card;
  }
  async function delPost(p, card) {
    if (!confirm('تمسح المنشور؟')) return;
    if (p.image_path) await api('/storage/v1/object/social/' + p.image_path, { method: 'DELETE' });
    await api('/rest/v1/posts?id=eq.' + p.id, { method: 'DELETE' });
    if (cur === 'post') go('feed'); else card.remove();
  }
  async function block(id) {
    if (!confirm('تحظر الشخص ده؟ مش هتشوف منشوراته ولا تعليقاته.')) return;
    await api('/rest/v1/blocks', { method: 'POST', body: JSON.stringify({ blocked_id: id, blocker_id: uid() }) });
    BL.add(id); go('feed');
  }
  function report(ref) {
    const why = prompt('سبب البلاغ (اختياري)') ;
    if (why === null) return;
    api('/rest/v1/reports', { method: 'POST', body: JSON.stringify(Object.assign({ reason: why.slice(0, 300), reporter_id: uid() }, ref)) })
      .then(r => alert(r.ok ? 'وصل البلاغ، شكرا' : 'حصلت مشكلة'));
  }

  const SEL = 'id,user_id,body,image_path,image_url,created_at,profiles!posts_user_id_fkey(name,avatar_url),likes(count),comments(count)';
  async function withLiked(rows) {
    if (!rows.length) return rows;
    const r = await api('/rest/v1/likes?select=post_id&user_id=eq.' + uid() + '&post_id=in.(' + rows.map(x => x.id).join(',') + ')');
    const set = new Set(r.ok ? (await r.json()).map(x => x.post_id) : []);
    rows.forEach(x => x.liked = set.has(x.id)); return rows;
  }
  async function postList(box, filter, more) {
    const off = more || 0, N = 15;
    const r = await api('/rest/v1/posts?select=' + SEL + filter + '&order=created_at.desc&limit=' + N + '&offset=' + off);
    let rows = r.ok ? await r.json() : [];
    const n = rows.length;
    rows = await withLiked(rows.filter(x => !BL.has(x.user_id)));
    rows.forEach(p => box.append(postCard(p)));
    if (n === N) {
      const b = h('button', { class: 'btn sec more', text: 'عرض المزيد', on: { click: () => { b.remove(); postList(box, filter, off + N); } } });
      box.append(b);
    } else if (!off && !rows.length) box.append(h('p', { class: 'hint center', text: 'لسه مفيش منشورات.' }));
  }
  function feedView() {
    const t = (k, l) => h('button', { class: 'btn ' + (tab === k ? '' : 'sec'), text: l, on: { click: () => { tab = k; go('feed'); } } });
    view.append(h('div', { class: 'row' }, t('all', 'الكل'), t('friends', 'الأصدقاء')));
    const box = h('div'); view.append(box);
    const f = friendIds();
    if (tab === 'friends') { if (!f.length) box.append(h('p', { class: 'hint center', text: 'ضيف أصدقاء عشان تشوف منشوراتهم هنا.' })); else postList(box, '&user_id=in.(' + f.concat(uid()).join(',') + ')'); }
    else postList(box, '');
  }

  function newView() {
    const t = h('textarea', { maxlength: 2000, placeholder: 'بتفكر في إيه؟' });
    const f = h('input', { type: 'file', accept: 'image/*' });
    const prev = h('img', { class: 'pimg', hidden: true, alt: '' });
    f.onchange = () => { if (f.files[0]) { prev.src = URL.createObjectURL(f.files[0]); prev.hidden = false; } };
    const m = h('p', { class: 'msg' });
    const btn = h('button', { class: 'btn', text: 'نشر' });
    btn.onclick = async () => {
      const body = t.value.trim();
      if (!body && !f.files[0]) { m.textContent = 'اكتب حاجة أو اختار صورة'; return; }
      btn.disabled = true; m.className = 'msg ok'; m.textContent = 'بينشر...';
      try {
        let path = null;
        if (f.files[0]) path = await upload(f.files[0], 1080);
        const r = await api('/rest/v1/posts', { method: 'POST', body: JSON.stringify({ user_id: uid(), body, image_path: path, image_url: path ? pub(path) : null }) });
        if (!r.ok) throw new Error('p');
        go('feed');
      } catch (e) { btn.disabled = false; m.className = 'msg'; m.textContent = 'النشر فشل. لو حسابك موقوف أو الصورة مش مقبولة جرّب تاني.'; }
    };
    view.append(h('div', { class: 'card' }, h('h3', { text: 'منشور جديد' }), t, h('p', { class: 'hint small', text: 'صورة (اختياري). بتتصغّر تلقائي.' }), f, prev, btn, m));
  }

  async function postView(id) {
    const r = await api('/rest/v1/posts?select=' + SEL + '&id=eq.' + id);
    const rows = r.ok ? await r.json() : [];
    if (!rows.length) { view.append(h('p', { class: 'hint center', text: 'المنشور اتمسح.' })); return; }
    const p = (await withLiked(rows))[0];
    view.append(h('button', { class: 'btn sec', text: '→ رجوع', on: { click: () => go('feed') } }), postCard(p, { inPost: true }));
    const box = h('div', { class: 'card' }); view.append(box);
    const inp = h('input', { type: 'text', maxlength: 500, placeholder: 'اكتب تعليق...' });
    const send = h('button', { class: 'btn', text: 'إرسال' });
    const list = h('div');
    const load = async () => {
      const c = await api('/rest/v1/comments?select=id,user_id,body,created_at,profiles!comments_user_id_fkey(name,avatar_url)&post_id=eq.' + id + '&order=created_at.asc&limit=200');
      list.innerHTML = '';
      (c.ok ? await c.json() : []).filter(x => !BL.has(x.user_id)).forEach(x => {
        const mine = x.user_id === uid();
        list.append(h('div', { class: 'cm' }, avatar((x.profiles || {}).avatar_url),
          h('div', { class: 'bub' }, h('b', { text: (x.profiles || {}).name || 'مستخدم', on: { click: () => go('prof', x.user_id) } }), h('div', { text: x.body }),
            h('small', { text: ago(x.created_at) + ' ' }),
            h('small', { text: mine || ME.is_admin ? '· مسح ' : '· إبلاغ ', style: 'cursor:pointer', on: { click: async () => {
              if (mine || ME.is_admin) { await api('/rest/v1/comments?id=eq.' + x.id, { method: 'DELETE' }); load(); } else report({ comment_id: x.id });
            } } }))));
      });
    };
    send.onclick = async () => {
      const b = inp.value.trim(); if (!b) return;
      send.disabled = true;
      await api('/rest/v1/comments', { method: 'POST', body: JSON.stringify({ post_id: +id, user_id: uid(), body: b }) });
      inp.value = ''; send.disabled = false; load();
    };
    box.append(h('h3', { text: 'التعليقات' }), list, h('div', { class: 'row' }, inp, send)); load();
  }

  async function profileView(id) {
    const mine = id === uid();
    const r = await api('/rest/v1/profiles?id=eq.' + id + '&select=*');
    const u = (r.ok ? await r.json() : [])[0];
    if (!u) { view.append(h('p', { class: 'hint center', text: 'الحساب مش موجود.' })); return; }
    const card = h('div', { class: 'card prof' }, avatar(u.avatar_url, 'big'), h('h2', { text: u.name }), h('p', { class: 'hint', text: u.bio || '' }));
    if (mine) card.append(h('button', { class: 'btn', text: 'تعديل البروفايل', on: { click: editProfile } }), ' ',
      h('button', { class: 'btn sec', text: 'الإعدادات', on: { click: () => go('settings') } }));
    else {
      if (!BL.has(id)) card.append(friendBtn(id, () => go('prof', id)), ' ');
      card.append(h('button', { class: 'btn sec', text: BL.has(id) ? 'إلغاء الحظر' : 'حظر', on: { click: async () => {
        if (BL.has(id)) { await api('/rest/v1/blocks?blocked_id=eq.' + id, { method: 'DELETE' }); BL.delete(id); go('prof', id); } else block(id);
      } } }));
      if (ME.is_admin && !u.is_admin) card.append(' ', h('button', { class: 'btn red', text: u.banned ? 'فك الإيقاف' : 'إيقاف الحساب', on: { click: async () => {
        await api('/rest/v1/rpc/admin_set_ban', { method: 'POST', body: JSON.stringify({ uid: id, flag: !u.banned }) }); go('prof', id);
      } } }));
    }
    if (u.banned) card.append(h('p', { class: 'msg', text: 'الحساب موقوف' }));
    view.append(card);
    const box = h('div'); view.append(box);
    postList(box, '&user_id=eq.' + id);
  }
  function editProfile() {
    view.innerHTML = '';
    const n = h('input', { type: 'text', maxlength: 40, value: ME.name });
    const b = h('textarea', { maxlength: 200 }); b.value = ME.bio || '';
    const f = h('input', { type: 'file', accept: 'image/*' });
    const m = h('p', { class: 'msg' });
    const s = h('button', { class: 'btn', text: 'حفظ' });
    s.onclick = async () => {
      if (!n.value.trim()) { m.textContent = 'الاسم مطلوب'; return; }
      s.disabled = true; m.className = 'msg ok'; m.textContent = 'بيحفظ...';
      try {
        const patch = { name: n.value.trim(), bio: b.value.trim() };
        if (f.files[0]) patch.avatar_url = pub(await upload(f.files[0], 400));
        const r = await api('/rest/v1/profiles?id=eq.' + uid(), { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
        if (!r.ok) throw 0; ME = (await r.json())[0]; go('me');
      } catch (e) { s.disabled = false; m.className = 'msg'; m.textContent = 'الحفظ فشل، جرّب تاني'; }
    };
    view.append(h('div', { class: 'card' }, h('h3', { text: 'تعديل البروفايل' }), h('label', { text: 'الاسم' }), n,
      h('label', { text: 'نبذة' }), b, h('label', { text: 'صورة جديدة' }), f, s, m));
  }

  function settingsView() {
    view.append(h('button', { class: 'btn sec', text: '→ رجوع', on: { click: () => go('me') } }),
      h('div', { class: 'card' }, h('h3', { text: 'الإعدادات' }),
        h('p', {}, h('a', { href: 'privacy.html', target: '_blank', text: 'الخصوصية وقواعد المجتمع' })),
        h('button', { class: 'btn sec', text: 'تسجيل خروج', on: { click: () => { save(null); location.hash = ''; location.reload(); } } }), ' ',
        h('button', { class: 'btn red', text: 'حذف حسابي نهائيا', on: { click: delAccount } })));
  }
  async function delAccount() {
    if (!confirm('هيتمسح حسابك وكل منشوراتك وصورك نهائيا. متأكد؟')) return;
    const r = await api('/rest/v1/posts?select=image_path&user_id=eq.' + uid() + '&image_path=not.is.null');
    for (const x of (r.ok ? await r.json() : [])) await api('/storage/v1/object/social/' + x.image_path, { method: 'DELETE' });
    const d = await api('/rest/v1/rpc/delete_my_account', { method: 'POST', body: '{}' });
    if (d.ok) { save(null); location.hash = ''; location.reload(); } else alert('حصلت مشكلة، جرّب تاني');
  }

  async function adminView() {
    const r = await api('/rest/v1/reports?select=id,reason,created_at,post_id,comment_id,posts(id,user_id,body,image_url,profiles!posts_user_id_fkey(name)),comments(id,user_id,body,profiles!comments_user_id_fkey(name))&order=created_at.desc&limit=50');
    const rows = r.ok ? await r.json() : [];
    view.append(h('h3', { text: 'البلاغات (' + rows.length + ')' }));
    if (!rows.length) view.append(h('p', { class: 'hint', text: 'مفيش بلاغات.' }));
    rows.forEach(x => {
      const t = x.posts || x.comments, kind = x.posts ? 'منشور' : 'تعليق';
      const card = h('div', { class: 'card' }, h('b', { text: kind + ' من ' + (t && t.profiles ? t.profiles.name : '؟') }),
        h('div', { class: 'body', text: t ? t.body : '(اتمسح)' }), x.posts && x.posts.image_url ? h('img', { class: 'pimg', src: x.posts.image_url }) : null,
        h('p', { class: 'hint', text: 'السبب: ' + (x.reason || '-') }));
      const row = h('div', { class: 'row' });
      if (t) row.append(h('button', { class: 'btn red', text: 'مسح', on: { click: async () => {
        await api('/rest/v1/' + (x.posts ? 'posts' : 'comments') + '?id=eq.' + t.id, { method: 'DELETE' }); card.remove(); } } }),
        h('button', { class: 'btn sec', text: 'صاحبه', on: { click: () => go('prof', t.user_id) } }));
      row.append(h('button', { class: 'btn sec', text: 'تجاهل', on: { click: async () => { await api('/rest/v1/reports?id=eq.' + x.id, { method: 'DELETE' }); card.remove(); } } }));
      card.append(row); view.append(card);
    });
  }

  async function start(user) {
    await loadMe(user);
    if (!ME) { $('msg').textContent = 'حصلت مشكلة في تسجيل الدخول'; $('auth').hidden = false; return; }
    $('auth').hidden = true; $('shell').hidden = false;
    $('adminBtn').hidden = !ME.is_admin;
    go('feed');
  }

  window.addEventListener('load', async () => {
    const hs = hashSession();
    if (hs && /[?&]native=1/.test(location.search) && !window.LammaNative) { $('splash').hidden = true; bridge(location.hash); return; }
    setTimeout(async () => {
      $('splash').classList.add('out');
      if (hs) {
        S = hs;
        const r = await api('/auth/v1/user');
        if (r.ok) { const u = await r.json(); S.user = u; save(S); history.replaceState(null, '', location.pathname); return start(u); }
        S = null;
      }
      const raw = localStorage.getItem(KEY);
      if (raw) { S = JSON.parse(raw); if (await ensure()) { const r = await api('/auth/v1/user'); if (r.ok) return start(await r.json()); } save(null); }
      $('auth').hidden = false;
    }, hs ? 300 : 1800);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  });
})();
