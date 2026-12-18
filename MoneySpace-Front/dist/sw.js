// Service worker mínimo: deixa o app instalável, abrir rápido e receber os lembretes (push).
// Nunca guarda /api (dados financeiros sempre vêm da rede).
const CACHE = 'moneyspace-v2';
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api')) return;

  // Páginas: rede primeiro (sempre a versão nova), cache como reserva offline.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/')));
    return;
  }
  // Arquivos com hash (/assets/*) e ícones: cache primeiro.
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) {
        const copia = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copia));
      }
      return res;
    })),
  );
});

// Lembrete chegou do servidor: { titulo, corpo, url, tag }.
// Sempre mostra a notificação (o iPhone corta o push de quem recebe e não mostra nada).
self.addEventListener('push', (e) => {
  let dados = {};
  try {
    dados = e.data ? e.data.json() : {};
  } catch {
    dados = { corpo: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(dados.titulo || 'MoneySpace', {
      body: dados.corpo || '',
      icon: '/icons/icon-192.png',
      // mesmo tag = o lembrete novo substitui o anterior do mesmo horário, sem empilhar
      tag: dados.tag || 'moneyspace',
      data: { url: dados.url || '/' },
    }),
  );
});

// Toque na notificação: abre a tela do lembrete, reaproveitando o app se já estiver aberto.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // só endereços do próprio app
  const destino = new URL(e.notification.data?.url || '/', self.location.origin);
  const url = destino.origin === self.location.origin ? destino.href : self.location.origin + '/';

  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((janelas) => {
      const aberta = janelas.find((janela) => new URL(janela.url).origin === self.location.origin);
      if (aberta) {
        return aberta.focus().then((janela) => (janela && 'navigate' in janela ? janela.navigate(url) : janela));
      }
      return self.clients.openWindow(url);
    }),
  );
});
