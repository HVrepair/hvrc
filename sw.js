/* HVRC業務：通知を受け取る裏の処理・電波がないときに画面を出す（12/09a〜）（GitHub の hvrc に index.html と同じ場所に置く） */
self.window = self;
try { importScripts('config.js'); } catch (e) { /* config.js がなくても通知の枠だけは出す */ }

// 12/09a〜：電波がない所でもアプリを開けるように、画面（index.html）と config.js・アイコンをこの端末に残す
//   ふだんは今までどおり、毎回 GitHub の新しい版を読む（読めたら残しておく）。読めない（電波がない）・8秒たっても返事がないときだけ、残しておいた画面を出す
var SHELL = 'hvrc-shell-1';
var SHELL_FILES = ['./', 'config.js', 'manifest.json', 'icon-180.png', 'icon-192.png'];
var SHELL_KEEP = /(\/|index\.html|config\.js|manifest\.json|icon-\d+\.png)$/;
function scopeUrl(p) { return new URL(p, self.registration.scope).href; }

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(SHELL).then(function (c) {
    return Promise.all(SHELL_FILES.map(function (p) { return fetch(scopeUrl(p), { cache: 'no-cache' }).then(function (r) { if (r.ok) return c.put(scopeUrl(p), r); }).catch(function () { /* あとで */ }); }));
  }).catch(function () { /* 残せなくても動く */ }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('hvrc-shell-') === 0 && k !== SHELL; }).map(function (k) { return caches.delete(k); }));
  }).catch(function () {}).then(function () { return self.clients.claim(); }));
});

// 新しい版を読みにいき、読めたら残す。だめなら残しておいた分（8秒たっても返事がないときも、残しておいた分があれば先に出す）
function netThenKeep(req, key) {
  return new Promise(function (resolve, reject) {
    var done = false;
    var fromCache = function () { return caches.match(key, { ignoreSearch: true }).then(function (r) { return r || caches.match(scopeUrl('./')); }); };
    var tm = setTimeout(function () { fromCache().then(function (r) { if (r && !done) { done = true; resolve(r); } }); }, 8000);
    fetch(req, { cache: 'no-cache' }).then(function (r) {
      if (r && r.ok && (r.type === 'basic' || r.type === 'default')) { var cp = r.clone(); caches.open(SHELL).then(function (c) { return c.put(key, cp); }).catch(function () {}); }
      clearTimeout(tm); if (!done) { done = true; resolve(r); }
    }).catch(function (err) {
      clearTimeout(tm);
      fromCache().then(function (r) { if (done) return; done = true; if (r) resolve(r); else reject(err); });
    });
  });
}

// 画面（index.html）は毎回 GitHub に新しい版がないか確かめてから開く（古い画面のままにならないように）
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin || req.url.indexOf(self.registration.scope) !== 0) return;
  if (req.mode === 'navigate') {
    if (!/(\/|index\.html)$/.test(url.pathname)) return; // 説明書の PDF などは今までどおり
    e.respondWith(netThenKeep(req, scopeUrl('./')));
    return;
  }
  if (SHELL_KEEP.test(url.pathname)) e.respondWith(netThenKeep(req, url.origin + url.pathname));
});

function idbGet(key) {
  return new Promise(function (resolve) {
    try {
      var req = indexedDB.open('hvrc', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('kv'); };
      req.onsuccess = function () {
        try {
          var g = req.result.transaction('kv', 'readonly').objectStore('kv').get(key);
          g.onsuccess = function () { resolve(g.result); };
          g.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      };
      req.onerror = function () { resolve(null); };
    } catch (e) { resolve(null); }
  });
}

self.addEventListener('push', function (e) {
  e.waitUntil(idbGet('pushSecret').then(function (secret) {
    var url = String(self.HV_API_URL || '');
    if (!url || !secret) return [];
    return fetch(url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'pushPull', token: '', payload: { secret: secret } }) })
      .then(function (r) { return r.json(); })
      .then(function (j) { return (j && j.ok && j.data && j.data.notices) || []; })
      .catch(function () { return []; });
  }).then(function (list) {
    // iPhone は「届いたら必ず通知を出す」決まりなので、中身が取れなくても1件は出す
    if (!list.length) list = [{ id: 'hvrc', title: 'HVRC業務', body: '新しいお知らせがあります。アプリを開いて確認してください', url: './#/list' }];
    return Promise.all(list.map(function (n) {
      return self.registration.showNotification(n.title, { body: n.body, tag: n.id, data: { url: n.url }, icon: 'icon-192.png', badge: 'icon-192.png' });
    }));
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(self.registration.scope) === 0 && 'focus' in c) {
        return c.focus().then(function (w) { return w && w.navigate ? w.navigate(url) : w; });
      }
    }
    return self.clients.openWindow(url);
  }));
});
