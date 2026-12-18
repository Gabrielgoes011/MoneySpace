// Service worker mínimo: deixa o app instalável, abrir rápido e receber os lembretes (push).
// Nunca guarda /api (dados financeiros sempre vêm da rede).
const CACHE = 'moneyspace-v3';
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

// Lembrete chegou do servidor: { titulo, corpo, url, tag, selo }.
// Sempre mostra a notificação (o iPhone corta o push de quem recebe e não mostra nada).
// `selo` = número no ícone do app (pendentes, no mínimo 1): fica lá até abrir o app.
self.addEventListener('push', (e) => {
  let dados = {};
  try {
    dados = e.data ? e.data.json() : {};
  } catch {
    dados = { corpo: e.data ? e.data.text() : '' };
  }
  const tarefas = [
    self.registration.showNotification(dados.titulo || 'MoneySpace', {
      body: dados.corpo || '',
      icon: '/icons/icon-192.png',
      // mesmo tag = o lembrete novo substitui o anterior do mesmo horário, sem empilhar
      tag: dados.tag || 'moneyspace',
      data: { url: dados.url || '/' },
    }),
  ];
  if (typeof dados.selo === 'number' && dados.selo > 0 && self.navigator && 'setAppBadge' in self.navigator) {
    tarefas.push(self.navigator.setAppBadge(dados.selo).catch(() => {}));
  }
  e.waitUntil(Promise.all(tarefas));
});

// Toque na notificação: abre a tela do lembrete, reaproveitando o app se já estiver aberto.
// App aberto: foca e avisa o app para navegar por dentro (o iPhone não tem `navigate` na janela).
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // só endereços do próprio app
  const destino = new URL(e.notification.data?.url || '/', self.location.origin);
  const caminho = destino.origin === self.location.origin ? destino.pathname + destino.search : '/';

  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((janelas) => {
      const aberta = janelas.find((janela) => new URL(janela.url).origin === self.location.origin);
      if (aberta) {
        aberta.postMessage({ tipo: 'abrir', url: caminho });
        return aberta.focus();
      }
      return self.clients.openWindow(self.location.origin + caminho);
    }),
  );
});
