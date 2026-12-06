# MoneySpace — Frontend

React 19 + Vite 8 + HeroUI v3 + Tailwind CSS 4. Mobile-first e instalável como PWA.
Visão geral do projeto e deploy: [README da raiz](../README.md). Padrões de código: [AGENTS.md](../AGENTS.md).

## Como rodar

```bash
cd MoneySpace-Front
npm install
cp .env.example .env.local
npm run dev        # http://localhost:5173 (o proxy encaminha /api para o back em :3000)
```

Sem backend, com dados de exemplo (cartões, categorias e usuários):

```bash
VITE_MODO_DEMO=true npm run dev
```

| Script | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Gera o `dist`, que o backend serve |
| `npm run preview` | Abre o `dist` localmente |

O `dist` fica commitado de propósito. A Discloud não compila o front, então rode `npm run build` antes de commitar qualquer mudança aqui (detalhes em [`DEPLOY_DISCLOUD.md`](../DEPLOY_DISCLOUD.md)).

## Variáveis de ambiente

Modelo em `.env.example`, valores em `.env.local`.

| Variável | Para que serve |
| --- | --- |
| `VITE_API_URL` | Só se a API estiver em outro endereço. Padrão: `/api` (mesmo domínio) |
| `VITE_MODO_DEMO` | `true` libera as rotas e usa dados de exemplo, sem backend |

## Estrutura

| Pasta | Para que serve |
| --- | --- |
| `src/App.jsx` | Providers e rotas (login público, resto protegido) |
| `src/pages/<Nome>/<Nome>.jsx` | Uma pasta por tela. Subcomponentes em `componentes/` |
| `src/components/Layout/` | Topbar, menu lateral (PC), barra inferior (celular) e a lista de itens em `navegacao.js` |
| `src/components/Seletor.jsx` | Select simples com itens `{ id, nome }` |
| `src/context/` | `AuthContext` (sessão), `ThemeContext` (claro/escuro), `PrivacidadeContext` (ocultar valores) |
| `src/services/` | Um arquivo por domínio. Todo HTTP passa por `api.js` (Axios) |
| `src/hooks/useIsMobile.js` | Troca tabela por cards e menu lateral por barra inferior |
| `src/utils/` | `formatar.js` (moeda, CPF, datas, Proper Case), `statusFatura.js`, `relatorioTexto.js` (texto do WhatsApp) e `relatorioFatura.js` (gerador de PDF, pesado: só é baixado quando o usuário pede o PDF) |
| `public/` | Manifest, service worker (só em produção, nunca guarda `/api`) e ícones do PWA |

## Telas

`/login` · `/dashboard` (início) · `/faturas` · `/relatorios` · `/cadastros` (hub) · `/cadastros/usuarios` · `/cadastros/cartoes` · `/cadastros/categorias` · `/cadastros/familias` (só o dono do app) · `/cadastros/contas` (em breve) · `/perfil` (minha conta)

## Regras da interface

- **HeroUI v3 primeiro**, com a API composta: `Card.Header`, `Select.Trigger`, `Table.ScrollContainer`, `Modal.Backdrop/Container/Dialog`. `Chip` usa `variant="soft"`.
- **Cor da marca:** verde (override de `--accent` no fim de `src/index.css`). Não usar azul nem `primary`.
- **Modal:** `const modal = useOverlayState()` e `<Modal state={modal}>`. O formulário fica num componente interno com `key`, para resetar a cada abertura.
- **Sessão:** o token vive só no cookie httpOnly. O `localStorage` guarda apenas o perfil, e quem confirma a sessão é o `GET /me`.
- **Feedback:** `toast.promise(promessa, { loading, success, error })`.
- **Valores em R$ nas telas:** importe `moedaTela as moeda` (respeita o olhinho que oculta valores). PDF e texto copiado usam a `moeda` real.
- **Texto de cadastro:** o banco guarda em minúsculo e a tela exibe em Proper Case com `properCase`. Nos relatórios use `categoriaTela`, que preserva "Sem categoria".
- **Celular:** respeitar a safe-area (`env(safe-area-inset-*)`).

## Peso do front

Só o Login e o layout entram na abertura. Cada tela é um arquivo à parte, baixado quando a rota é aberta (`React.lazy` no `App.jsx`, com o `Suspense` no `AppLayout`). O `jsPDF` só é carregado quando o usuário gera um relatório. Na abertura vão cerca de 200 kB comprimidos (JS e CSS), contra cerca de 450 kB antes.

- Não importe `jspdf` nem `relatorioFatura.js` de forma estática. Use `await import(...)`, como a tela de Relatórios.
- Texto de relatório vai em `relatorioTexto.js`, que não importa o `jsPDF`.
- Depois de mudar o front, rode `npm run build` e olhe o tamanho do `index-*.js`. Se voltar a passar de uns 500 kB, algo pesado entrou na abertura.

## Criar uma nova tela

1. Crie `src/pages/Exemplo/Exemplo.jsx`. Use `Usuarios.jsx` ou `Categorias.jsx` como modelo.
2. Se precisar de dados, crie `src/services/exemploService.js` com chamadas ao `api.js`.
3. Em `src/App.jsx`, declare `const Exemplo = lazy(() => import('./pages/Exemplo/Exemplo'));` e adicione `<Route path="/exemplo" element={<Exemplo />} />`.
4. Para aparecer no menu, adicione o item em `src/components/Layout/navegacao.js`.

```js
import api from './api';
export const listarExemplos = () => api.get('/exemplos').then((r) => r.data.data);
```

O backend responde `{ success, message, data }`, então o dado está em `r.data.data`.

## Testes

Não há testes automatizados. A conferência hoje é manual, e `npm run build` precisa passar sem erro.
