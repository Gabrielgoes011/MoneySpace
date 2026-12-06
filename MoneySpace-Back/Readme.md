# MoneySpace — Backend

API do MoneySpace: Node.js + Express 4 (ES Modules) + PostgreSQL (`pg`, SQL nativo, sem ORM).
Visão geral do projeto, decisões e deploy: [README da raiz](../README.md). Padrões de código: [AGENTS.md](../AGENTS.md).

## Como rodar

```bash
cd MoneySpace-Back
npm install
cp .env.example .env.development   # preencha os valores
npm run dev                        # http://localhost:3000 (node --watch)
```

| Script | O que faz |
| --- | --- |
| `npm run dev` | Sobe com reload automático (`node --watch server.js`) |
| `npm start` | Sobe em modo normal (é o que a Discloud executa, a partir da raiz) |

Não há testes automatizados ainda.

## Variáveis de ambiente

Modelo em `.env.example`. O arquivo lido é `.env.<NODE_ENV>` (padrão `.env.development`). Em produção as variáveis ficam no painel da Discloud.

| Variável | Obrigatória | Para que serve |
| --- | --- | --- |
| `DATABASE_URL` | sim | Conexão PostgreSQL. Use o role `app_moneyspace`, nunca o dono |
| `JWT_SECRET` | sim | Assina o token de acesso |
| `JWT_REFRESH_SECRET` | sim | Assina o token de refresh (diferente do `JWT_SECRET`) |
| `CRYPTO_SECRET` | sim | Cifra o segredo do 2FA (`mfa_secreto`) |
| `PORT` | não | Padrão `8080`, que é a porta que a Discloud espera. Em dev use `3000` (o proxy do Vite aponta para ela) |
| `NODE_ENV` | não | `development` ou `production` |
| `CORS_ORIGIN` | não | Origem do front liberada (padrão `http://localhost:5173`) |
| `ACCESS_TOKEN_EXPIRES` / `REFRESH_TOKEN_EXPIRES` | não | Validade dos tokens (`15m` e `8h`) |

O servidor não sobe se faltar um dos três segredos ou se `JWT_REFRESH_SECRET` for igual ao `JWT_SECRET` (`src/config/segredos.js`).

## Estrutura

```text
MoneySpace-Back/
├── server.js                  Ponto de entrada
├── db/
│   ├── script.sql             Schema completo (fonte da verdade)
│   └── migrations/            Alterações em ordem (001 a 008), aplicadas à mão pelo dono do banco
└── src/
    ├── config/                env.js, segredos.js, configDb.js (pool do pg)
    ├── middleware/            verificaToken, rlsMiddleware, rateLimiter
    ├── modules/
    │   ├── app.js             Monta o Express e registra as rotas em /api
    │   ├── login/             Login, 2FA, refresh, logout
    │   ├── cadastros/         familia, usuario, categoria, cartao
    │   ├── dashboard/         Resumo do início
    │   ├── fatura/            Faturas e lançamentos
    │   ├── rateio/            Divisão de compras entre pessoas
    │   └── relatorios/        Fatura, semanal e pendências
    ├── routes/                health.routes.js
    └── utils/                 httpResponse, pgErrorHandler, crypto, cpf
```

Cada módulo tem 3 arquivos: `*.controller.js` (req/res, validação e regra de negócio), `*.Repositories.js` (único com SQL) e `*.routes.js`. Não existe camada de `service`.

## Rotas

Todas respondem `{ success, message, data }` e ficam sob `/api`. Escrita é sempre `POST`. As rotas de dados passam por `verificaToken` e `rlsMiddleware`, nessa ordem. As rotas de sessão e 2FA não usam o RLS: o login lê o usuário pelas funções `fn_login_*` do banco.

| Área | Rotas |
| --- | --- |
| Sessão | `POST /login` · `POST /login/2fa` · `GET /me` · `POST /auth/refresh` · `POST /logout` |
| 2FA | `POST /2fa/iniciar` · `/2fa/confirmar` · `/2fa/desativar` · `/2fa/validar` |
| Famílias (dono do app) | `GET /familias/acesso` · `GET /familias` · `POST /familias/cadastrar` |
| Usuários | `GET /usuarios` · `POST /usuarios` · `POST /usuarios/editar/:id` · `GET` e `POST /usuarios/minha-conta` · `POST /usuarios/trocar-senha` |
| Categorias | `GET /categorias` · `POST /categorias` |
| Cartões | `GET /cartoes` · `GET /cartoes/resumo` (só id, nome, final e principal, para seletores) · `POST /cartoes/cadastrar` · `POST /cartoes/deletar/:id` |
| Dashboard | `GET /dashboard` |
| Faturas | `GET /faturas` · `GET /faturas/listar` · `POST /faturas/cadastrar` · `/saldo/:id` · `/fechar/:id` · `/abrir/:id` · `/lancamentos/{cadastrar,editar/:id,deletar/:id,status/:id}` |
| Rateio | `GET /rateio` · `POST /rateio/partes/{cadastrar,editar/:id,deletar/:id,pagar/:id,absorver/:id}` · `POST /rateio/pagamentos/deletar/:id` |
| Relatórios | `GET /relatorios/fatura` · `/relatorios/semanal` · `/relatorios/pendencias` |
| Saúde | `GET /api/health` |

O que cada rota recebe em `body` e `params` está em um comentário logo abaixo dela, no `*.routes.js` do módulo.

## Banco e RLS

- O app conecta com o role `app_moneyspace` (sem BYPASSRLS). O dono do banco (`neondb_owner`) fica só para migrations.
- A cada requisição, o `rlsMiddleware` abre uma transação, define `app.current_familia_id` a partir do token e entrega o client em `req.db`. Os repositories sempre usam `req.db`.
- Mudança no banco exige o checklist de RLS do `AGENTS.md` (policy, `FORCE ROW LEVEL SECURITY`, `GRANT` mínimo e teste com o role do app).
- O banco do Neon pode estar atrás do `script.sql`. Confira `information_schema.columns` antes de usar uma coluna.
