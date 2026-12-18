# AGENTS.md — Documento de trabalho da IA (MoneySpace)

Contexto técnico para a IA ler no início de cada sessão. Se algo aqui divergir do
código real, o CÓDIGO vence: corrija este arquivo.
(Reescrito em 2026-11-09 e atualizado em 2026-11-09 após Usuários/PWA/tema verde.)

## Divisão de trabalho (acordo com o Gabriel)
- FRONTEND: a IA implementa completo (telas, componentes HeroUI, toasts).
- BACKEND: o GABRIEL escreve a lógica. A IA pode criar esqueleto, alinhar contrato, revisar.
  Exceção: quando ele AUTORIZA explicitamente (foi o caso do módulo de usuários, 2026-11-09).

## Regras de manutenção
- GIT: NUNCA fazer `git commit` (nem `add`, `push`, `reset`, etc. que registre ou publique algo) sem o Gabriel pedir
  explicitamente naquela hora. Só leitura (`status`, `log`, `diff`) é livre. Terminou a tarefa: avisa e espera.
- BUILD DO FRONT: só roda `npm run build:front` (que atualiza o `dist` commitado) quando o Gabriel disser que vai commitar. Não buildar a
  cada mudança. Para só conferir se compila, usar uma pasta temporária (`npx vite build --outDir $env:TEMP\ms-check --emptyOutDir`),
  sem tocar no `dist`.
- Ler antes de codar. Atualizar ESTADO/ESTRUTURA/DÍVIDAS sempre que algo mudar.
- Fatos e caminhos exatos, sem enfeite.

## O QUE É
App financeiro familiar multi-tenant (1 `familia` = 1 tenant, RLS do PostgreSQL por
`id_familia`). Uso interno hoje; alvo futuro SaaS. Roda no PC e no celular (PWA instalável).

## STACK
- Backend: Node.js ESM, Express 4, PostgreSQL (Neon) via `pg`, SQL nativo, sem ORM.
- Auth: JWT no COOKIE httpOnly (`token`, 15 min), bcrypt, 2FA TOTP (`speakeasy`, `qrcode`). (2026-11-24) O front NÃO guarda
  token: nem `localStorage` nem header `Authorization`. O `verificaToken` lê SÓ o cookie. O `localStorage` guarda só o perfil
  (`user`, para abrir rápido); quem confirma a sessão é `GET /me` no carregamento. Respostas de login não trazem mais `token`.
- SEGREDOS (2026-11-24, `src/config/segredos.js`): três variáveis, sem fallback entre elas. `JWT_SECRET` assina o token de ACESSO
  (`type: 'access'`), `JWT_REFRESH_SECRET` assina o de REFRESH (`type: 'refresh'`), `CRYPTO_SECRET` cifra o `mfa_secreto`.
  `verificaToken` só aceita `type: 'access'`. Sem um deles, ou com refresh = acesso, o servidor não sobe.
  Em produção, `CRYPTO_SECRET` = valor atual do `JWT_SECRET` (senão quem tem 2FA não entra). Trocar `JWT_SECRET` desloga todo mundo.
  Testado com `testa_segredos` (10 cenários) incluindo a migração do 2FA antigo.
- Frontend: React 19 + Vite 8 + HeroUI v3 (`@heroui/react` 3.2.x) + Tailwind v4.
- Env: back `.env.development`; front `.env.local` (`VITE_API_URL`). Deploy: Discloud (`DEPLOY_DISCLOUD.md`).
  O back serve `MoneySpace-Front/dist` (commitado de propósito): recompilar o front antes de subir.

## CONVENÇÕES
### Banco
- snake_case; PK `id` UUID; FK `id_*`; dinheiro `NUMERIC(14,2)` (o `pg` devolve STRING -> `Number()`).
- `db/script.sql` é a fonte da verdade do schema. Alterações ficam em `db/migrations/` (001 a 008, a próxima é 009) e são aplicadas à mão pelo Gabriel.
- CHECKLIST DE RLS (obrigatório em TODA mudança no banco: tabela, coluna, query nova ou função):
  1. Tabela nova com dado de família: `id_familia UUID NOT NULL REFERENCES familia(id)`, `ENABLE` + `FORCE ROW LEVEL SECURITY`,
     policy `FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid)` e índice em `id_familia`.
     Tabela global (sem família, como `utilitario`) só com decisão explícita e SEM dado de usuário.
  2. `GRANT` mínimo ao `app_moneyspace` na MESMA migration (só os comandos que o código usa; sem DELETE se não há exclusão).
     Tabela nova sem GRANT quebra o app, e GRANT demais abre brecha.
  3. Query nova: roda via `req.db` (rota com `verificaToken, rlsMiddleware`), nunca `openDb()`/`pool` em rota de dados.
     Exceção: login, que usa as funções `fn_login_*`. Função `SECURITY DEFINER` nova: `SET search_path = public, pg_temp`,
     `REVOKE ALL ... FROM PUBLIC`, `GRANT EXECUTE` só ao `app_moneyspace`, e devolve o mínimo (nunca `SELECT *`).
  4. INSERT grava `id_familia` com `current_setting('app.current_familia_id', true)::uuid`, nunca valor vindo do body.
  5. Conferir com o role do app (não com o dono, que tem BYPASSRLS e ignora tudo): sem contexto = 0 linhas, família A não vê
     nem grava na B. Rodar as consultas dentro de `BEGIN ... ROLLBACK` com `SET LOCAL ROLE app_moneyspace`.
  6. Atualizar `db/script.sql` (mesma definição da migration) e este arquivo. Migration com `;` em comentário quebra no DBeaver/Neon:
     NUNCA usar `;` dentro de comentário SQL.
  7. A migration é aplicada pelo Gabriel (como dono). A IA só simula (com ROLLBACK) e nunca troca senha nem URL de produção.
- ATENÇÃO: o banco do Neon pode estar DEFASADO em relação ao script (ex.: `usuario` NÃO tem `ativo` nem `ultimo_acesso`). Conferir `information_schema.columns` antes de usar coluna do script.
### Backend — padrão REAL em uso: 2 camadas (controller + repository), SEM service
- `*.controller.js`: req/res + lógica/validação. `*.Repositories.js`: único com SQL. `*.routes.js`.
- Respostas via `utils/httpResponse.js`. Erros do Postgres via `utils/pgErrorHandler.js`
  (`CODIGO_UNIQUE_VIOLATION` exportado dali: `23505` -> 409 nos controllers de usuários e categorias).
- RLS POR ROTA: `router.get('/x', verificaToken, rlsMiddleware, controller)`; `rlsMiddleware` é export
  NOMEADO de `middleware/rlsMiddleware.js`. Passar `req.db` ao repository. INSERT usa
  `current_setting('app.current_familia_id', true)::uuid`. Além do RLS, filtrar `id_familia` na query.
- O JWT carrega só `id, id_familia, familia_nome, nome, email` (sem role): autorização lê o papel no banco.
- DECISÃO (Gabriel, 2026-11-09): o projeto é SEMPRE 2 camadas (controller + repository). NÃO criar `service`,
  mesmo que o `api-Node` (fii-track-back) use 4 arquivos por módulo. Do `api-Node` herda-se só o PADRÃO DE ESCRITA abaixo.
### Backend — padrão de ESCRITA (herdado do api-Node/fii-track-back)
- ORGANIZAÇÃO: quem abre o arquivo entende o que está sendo feito. Ordem fixa: imports, constantes,
  regiões de funções (`//#region`), exportação no fim. Uma responsabilidade por função.
- SIMPLICIDADE: não criar complexidade onde não há. Sem abstração "por precaução", sem camada extra.
  Se um trecho fica claro em 5 linhas, não o divida em 3 funções.
- NOMES SUGESTIVOS em português e completos: `usuarioEncontrado`, `senhaCriptografada`, `totalFundos`.
  Proibido `u`, `x`, `tmp`, `data2`, `res2`.
- PADRONIZAÇÃO: todo módulo novo segue o mesmo formato. Referência: `cadastros/usuario/` (`cadUsuario.*`).
- COMENTÁRIOS SEMPRE: todo passo tem comentário curto em minúscula acima; todo grupo de funções tem `//#region`.
  Sem comentário, o código não está pronto.
- ALIAS DE TABELA NO SQL: só uma letra, na ordem: 1ª tabela = `a`, 2ª = `b`, 3ª = `c`, 4ª = `d`, 5ª = `e`.
  A contagem é por query, e subquery usa a próxima letra livre (não recomeça em `a`). Ex.: `FROM cartao a INNER JOIN usuario b ON b.id = a.id_usuario`.
  Coluna sempre com o alias: `a.nome`, nunca `nome` solto em query com JOIN.
- BODY: sempre desestruturado num objeto `dados` com campos explícitos, lido de `req.body`. Não usar `req.body`
  espalhado pelo código nem `req.body ?? {}`. Campo não enviado fica `undefined` (usado para "não alterar").
  Exemplo: `const dados = { nome: req.body.nome, cpf: req.body.cpf };` e depois só `dados.nome`, `dados.cpf`.
- REGRA DE NEGÓCIO NÃO É HELPER: if que decide (permissão, validação de campo, bloqueio, estado) fica DENTRO
  da função do controller, mesmo que repita. NUNCA `_verificaX()` com regra de negócio dentro.
  Exemplo: checar se é Admin e validar o e-mail ficam escritos dentro de `criarUsuario`.
- HELPERS (`_nome`, não exportados) são só transformação técnica (ex.: calcular dígito). Onde ficam:
  - Usado só em um arquivo: fica DENTRO desse arquivo, com `_`. Ex.: `_calcularDigitoVerificador` em `utils/cpf.js`.
  - Função técnica genérica, sem conhecer o domínio (usada em 1 ou mais módulos): `src/utils/` com arquivo próprio
    (ex.: `httpResponse`, `pgErrorHandler`, `cpf.js` com `validarCpf`).
    Quando for utilitário de DOMÍNIO compartilhado, vira arquivo próprio em `utils/` com nome do assunto.
  - NÃO criar pasta `helpers/`. Uma pasta a mais só esconde código. Só separar em `<assunto>.helpers.js` dentro
    do módulo se o arquivo passar de ~300 linhas e os helpers forem usados pelo controller E pelo repository.
  - Helper de uso único não existe como arquivo: fica no lugar onde é usado, dentro da função ou do arquivo.
- NUNCA alinhar código com espaços extras (colunas de `:`/`=`, chaves de objeto, imports). Um espaço só, sem linhas em branco soltas.
- Comentários e mensagens em português. Comentário curto em minúscula acima de cada passo
  (`//abre a conexão`, `//executa a consulta`, `//retorna o resultado`). Explicar o PORQUÊ do passo, não repetir o código.
- Cada bloco de função (ou grupo de funções do mesmo assunto) dentro de região:
  `//#region => descrição` ... `//#endregion`. Passos dependentes numerados: `//1º passo: ...`, `//2º passo: ...`.
- Funções com nome em português que diz o que fazem: `listarFundos`, `cadastrarFundos`, `deletarFundo`.
  No repository o sufixo `Repository` quando houver risco de colisão (`listarFundosRepository`).
- `function` declarada (`async function x() {}`), sem arrow function para handlers/queries.
- Exports NOMEADOS agrupados no FIM do arquivo, dentro de `//#region => exportação das funções`
  (`export { a, b, c }`). Só a rota usa `export default router`. Helper interno começa com `_` e não é exportado.
- Imports no topo: libs, depois `utils`, depois o arquivo do módulo; extensão `.js` sempre.
- SQL NUNCA é montado por concatenação/interpolação (`${...}`, `+`, variável dentro da query), nem para valor fixo
  tipo `current_setting`. Query 100% literal com `$1, $2`.
  Update parcial = `COALESCE($1, coluna)` (passa `null` no que não mudou), não `SET` montado em loop.
  Colunas repetidas são escritas por extenso em cada query.
- Valores de texto de cadastro (ex.: categoria) são gravados em MINÚSCULO no banco. O front exibe em Proper Case
  (`properCase` de `utils/formatar.js`) e NÃO avisa o usuário de como o back grava: isso é detalhe interno do back.
- Controller: um `try/catch` por handler. No `catch`: `console.error('Erro ao <ação> na etapa do controller:', error)`,
  `const secureMessage = pgErrorHandler(error, 'Erro ao <ação>.')` e `return httpResponse.error(res, secureMessage)`.
  Sucesso: `httpResponse.success(res, 'Mensagem no passado!', dados, status)` (201 criar, 200 demais).
  Regra de negócio inválida: `throw new Error('mensagem')` / `httpResponse.validationError` / `conflict` / `notFound` / `forbidden`.
- Repository: SQL em template string, sempre parametrizado (`$1, $2`), colunas alinhadas uma por linha,
  palavras-chave SQL em maiúsculas. Retorna `resultado.rows` (lista), `rows[0]` (um) ou `rowCount` (delete).
  Aqui usa-se `req.db` recebido por parâmetro (RLS), não `openDb()`.
- Rotas: `export default router`, um comentário abaixo de cada rota dizendo o que vai em body/params.
  Nome dos paths em português: `/recurso`, `/recurso/contar`, `/recurso/cadastrar`, `/recurso/editar/:id`, `/recurso/deletar/:id`
  (no MoneySpace: `GET /usuarios`, `POST /usuarios` (cadastrar), `POST /usuarios/editar/:id`; ver regra de POST abaixo).
- MÉTODO HTTP: SEMPRE prefira POST para escrever (cadastrar, editar, deletar), mesmo quando REST sugeriria PUT/PATCH/DELETE.
  GET só para ler. Paths de ação em português: `/recurso/cadastrar`, `/recurso/editar/:id`, `/recurso/deletar/:id`.
- Cabeçalho de arquivo grande: bloco `// ====` com `CONTROLLER: <assunto>` e as regras de autorização, como em `cadUsuario.controller.js`.
### Frontend
- HeroUI v3 PRIMEIRO. API composta (`Card.Header`, `Select.Trigger`, `Table.ScrollContainer`,
  `Modal.Backdrop/Container/Dialog`, `Pagination.*`, `Avatar.Fallback`). `Chip variant="soft"` (não existe `flat`/`primary`).
- Modal que sobe do rodapé até o meio da tela no celular (e desce ao fechar): `<Modal.Container placement="center" className="modal-sobe">`.
  A animação está no fim do `index.css` (só abaixo de 640px, respeita "reduzir movimento"). Em uso no `LancamentoFormModal`; os outros
  modais ainda usam a animação padrão do HeroUI.
- Modal: `const modal = useOverlayState()`; `<Modal state={modal}>`; formulário em componente interno com `key` p/ resetar.
- Tokens de cor: `text-muted`, `text-accent`, `bg-accent/10`, `border-separator`, `bg-default`.
- COR DA MARCA: verde estilo Spotify via override de `--accent` no fim de `src/index.css`
  (claro `#14873b`, escuro `#1db954`). Não usar azul/`primary`.
- HTTP só por `src/services/*.js` (usam `api.js`). Auth por `useAuth()`. Feedback com `toast.promise`.
- Mobile-first: `useIsMobile` troca Table por cards, Sidebar por barra inferior. Respeitar safe-area (`env(safe-area-inset-*)`).
- Páginas em `src/pages/<Nome>/<Nome>.jsx`; subcomponentes em `src/pages/<Nome>/componentes/`.
- Sem backend: `VITE_MODO_DEMO=true npm run dev` libera rotas e usa mocks (fatura e usuários).

## ESTRUTURA (real)
```
MoneySpace-Back/
  server.js · db/script.sql (familia, usuario c/ is_master+role+ativo, utilitario, fatura_corpo, fatura_transacao)
  src/config/{env,configDb}.js · src/middleware/{auth/verificaToken,rateLimiter,rlsMiddleware}.js
  src/modules/app.js                      app Express (monta /api)
  src/modules/login/                      controller, repositories, routes
  src/modules/cadastros/familia/          cadFamilia.{controller,Repositories,routes}.js (IMPLEMENTADO, só dono do app: GET /familias/acesso, GET /familias, POST /familias/cadastrar)
  src/modules/cadastros/usuario/          cadUsuario.{controller,Repositories,routes}.js  (IMPLEMENTADO)
  src/modules/cadastros/categoria/        cadCategoria.{controller,Repositories,routes}.js (IMPLEMENTADO: GET/POST /categorias)
  src/modules/cadastros/cartao/           cadCartao.{controller,Repositories,routes}.js (IMPLEMENTADO: GET /cartoes, GET /cartoes/resumo, POST /cartoes/cadastrar, POST /cartoes/deletar/:id)
  src/modules/dashboard/                  dashboard.{controller,Repositories,routes}.js (IMPLEMENTADO: GET /dashboard)
  src/modules/fatura/                     fatura.{controller,Repositories,routes}.js (IMPLEMENTADO: GET /faturas, GET /faturas/listar, POST /faturas/cadastrar, /saldo/:id, /fechar/:id, /abrir/:id, /lancamentos/cadastrar, /lancamentos/editar/:id, /lancamentos/deletar/:id, /lancamentos/status/:id)
  src/modules/relatorios/                 relatorios.{controller,Repositories,routes}.js (IMPLEMENTADO: GET /relatorios/fatura, /relatorios/semanal, /relatorios/pendencias ?faturaId=)
  src/modules/rateio/                     rateio.{controller,Repositories,routes}.js (IMPLEMENTADO: GET /rateio?lancamentoId=, POST /rateio/partes/{cadastrar,editar/:id,deletar/:id,pagar/:id,absorver/:id}, POST /rateio/pagamentos/deletar/:id)
  src/modules/lembrete/                   lembrete.{controller,Repositories,routes,agendador}.js (IMPLEMENTADO: GET /lembretes, POST /lembretes/{configurar,inscrever,cancelar,testar})
  src/modules/faceid/                     faceId.{controller,Repositories,routes}.js (IMPLEMENTADO: GET /faceid, POST /faceid/{cadastro/opcoes,cadastrar,remover/:id,desbloqueio/opcoes,desbloquear})
  src/utils/{httpResponse,pgErrorHandler,crypto,cpf,webPush,webAuthn}.js
MoneySpace-Front/
  index.html (meta iOS/PWA) · public/{manifest.webmanifest,sw.js,icons/*}
  src/App.jsx                             providers (Auth, Theme) + rotas
  src/context/                            AuthContext, ThemeContext
  src/services/{api,usuarioService,faturaService,lembreteService,faceIdService}.js · src/utils/pushNavegador.js (push neste aparelho)
  src/utils/{faceIdNavegador,seloApp}.js · src/components/{LinhaDeslizavel,TravaFaceId}.jsx
  src/context/AtualizarContext.jsx + src/hooks/usePuxarParaAtualizar.js (puxar para atualizar)
  src/hooks/useIsMobile.js · src/utils/formatar.js (moeda, %, data, cpfMascara, dataHora, iniciais, gerarCompetencias)
  src/utils/statusFatura.js               STATUS (chave da tela <-> valor do banco: 'na_hora' <-> 'na hora')
  src/components/Seletor.jsx              Select {id,nome}
  src/components/Layout/{AppLayout,MenuNavegacao,navegacao.js}
  src/pages/{Login,Conta(/perfil),EmBreve,Cadastros(hub),Dashboard,Faturas,Usuarios,Cartoes,Categorias,Relatorios,Familias(só master)}
```
Rotas do front: `/login` · `/dashboard` (padrão) · `/faturas` · `/cadastros` (hub) ·
`/cadastros/usuarios` · `/cadastros/familias` (só master) · `/cadastros/contas` e `/cadastros/categorias` (EmBreve) · `/perfil`.
Rotas do back: `/login`, `/login/2fa`, `/me`, `/auth/refresh`, `/logout`, `/2fa/*`, `/familias`, `/usuarios`, `/categorias`, `/cartoes`, `/dashboard`, `/lembretes`, `/faceid`, `/login/faceid/*`, health.

## ESTADO
- Login/2FA/logout: funcionando. NÃO existe desativar usuário (colunas `ativo`/`ultimo_acesso` não existem no Neon; decisão do Gabriel: por enquanto não quer).
- RLS (2026-11-14): `migration-006-rls-role-app.sql` JÁ APLICADA no Neon (também em `db/script.sql`, seção 4.1). Cria o role
  `app_moneyspace` (LOGIN, sem BYPASSRLS, não é dono), grants mínimos, FORCE RLS nas 8 tabelas e 3 funções SECURITY DEFINER
  para o login (`fn_login_buscar_por_email`, `fn_login_buscar_por_id`, `fn_login_atualizar_2fa`). Antes dela o app conectava
  como `neondb_owner` (BYPASSRLS), ou seja, o RLS NÃO valia. Testado: 41 cenários (sem contexto = 0 linhas, família A não vê
  nem grava na B, login sem contexto). O app deve conectar com `app_moneyspace`; a URL do dono fica só para migrations/testes
  (`DATABASE_URL_ADMIN`, nunca usada pelo app). Tabela nova exige `GRANT` ao `app_moneyspace` na própria migration.
  FEITO: `login.repositories.js` agora usa as funções `fn_login_*` (testado com o role do app: por e-mail, por id, 2FA).
  FEITO TAMBÉM (2026-11-14, autorizado): `rlsMiddleware` responde 401 sem `id_familia`/`id` no token (refresh token não vale como
  acesso) e grava `app.current_user_id`; `cadFamilia` reescrito em 2 camadas (ver MASTER). `DATABASE_URL` de dev já usa o role do app.
  PENDENTE: trocar a `DATABASE_URL` da Discloud (produção) para o role do app, só depois de validar no navegador.
- MASTER (2026-11-14): `db/migrations/migration-007-master.sql` (também em `script.sql`, seção 4.2). Decisão do Gabriel: o dono do app
  (`usuario.is_master`) gerencia famílias (A) e entra em outra família para ver/operar os dados dela (B), SEM auditoria por ora.
  O role do app segue sem BYPASSRLS: o poder vem de `fn_master_eh_master()`, `fn_master_listar_familias()` e
  `fn_master_criar_familia(nome, admin_nome, admin_cpf, admin_email, admin_senha_hash)` (cria família + 1º Admin), que leem o usuário de
  `app.current_user_id` e recusam com 42501 quem não é master. Policy `acesso_usuario_proprio` deixa cada um ver a PRÓPRIA linha em
  qualquer contexto (para o master continuar sendo reconhecido dentro de outra família). Simulado com ROLLBACK: 18 cenários OK.
  STATUS: migration 007 APLICADA no Neon (Gabriel, 2026-11-14). Back e front feitos (autorizado pelo Gabriel).
  BACK: `rlsMiddleware` aceita o header `x-familia-ativa`: confere `fn_master_eh_master()` (não master = 403, id inválido = 400,
  família inexistente = 404) e troca `app.current_familia_id`. `buscarPapelRepository` NÃO filtra por família (o master precisa ser
  reconhecido dentro de outra família). Rotas (`cadFamilia.{controller,Repositories,routes}.js`): `GET /familias/acesso` -> `{ master }`
  (qualquer logado), `GET /familias` (só master) -> `{ familias[] }`, `POST /familias/cadastrar` body `{ nome, adminNome, adminCpf,
  adminEmail, adminSenha }` (só master; senha mín. 8; 409 se e-mail/CPF existe). Removidos `POST /familias` e `PUT /familias/:id` (não havia checagem de papel).
  Testado via HTTP contra o Neon (16 cenários: master, não master, token refresh, header inválido). O cadastro real de família e a troca de
  família com 2 famílias NÃO foram exercitados pelo HTTP (só pela simulação do banco).
  FRONT: `services/{familiaService,familiaAtiva}.js` (`api.js` manda `X-Familia-Ativa` do localStorage, menos em `/familias/acesso`),
  `AuthContext` expõe `ehMaster` (null = verificando), tela `/cadastros/familias` (`pages/Familias`: lista, "Entrar", "Nova família"),
  item "Famílias" só para master (`filtrarItens` em `navegacao.js`), faixa amarela "Você está vendo a família X" com "Voltar para a minha".
  LIMITAÇÃO: dentro de outra família, "Minha conta" não funciona (a conta do master não pertence àquela família): voltar para a própria.
  O 2FA do master ainda NÃO é exigido (o do Gabriel está desligado). NÃO testado no navegador.
- DEPLOY DAS DEPENDÊNCIAS (2026-11-25, incidente "sistema fora do ar"): a Discloud instala só o `package.json` da RAIZ e sobe
  `MoneySpace-Back/server.js`. Então TODA dependência de runtime do back precisa estar no `package.json` da RAIZ (e no lock da raiz).
  O helmet foi adicionado só no `MoneySpace-Back/package.json` e o deploy quebrou com `Cannot find package 'helmet'`. Corrigido
  adicionando na raiz. Regra: `npm install <pacote>` SEMPRE na raiz (`MoneySpace-Back/package.json` só espelha). Antes de subir,
  testar a instalação limpa da raiz (`npm ci --omit=dev` numa cópia do package.json e do lock).
- DEPENDÊNCIAS (2026-11-24): `pg` saiu de `optionalDependencies` e agora está em `dependencies` (sem ele o app não sobe; testado com
  `npm ci --omit=optional`). Front: `npm audit fix` levou o Vite para 8.3.8 (2 vulnerabilidades altas corrigidas, 0 agora).
  Back: 0 vulnerabilidades no `npm audit`.
- CABEÇALHOS DE SEGURANÇA (2026-11-24): `helmet` (versão 8.3.0) em `src/modules/app.js`, com as opções padrão. CSP, HSTS,
  nosniff, etc. `upgrade-insecure-requests` só em produção (em localhost quebraria os recursos). Verificado: os cabeçalhos
  saem na API e no `/` (HTML do dist), e o HTML do dist não tem script inline nem link externo. NÃO testado no navegador:
  se o console mostrar "Content Security Policy" bloqueando algo, o caminho é ajustar a diretiva, não remover o helmet.
- Log de startup (2026-11-14): `server.js` imprime um bloco só (porta, ambiente, link da API em dev, estado do banco), SEM
  host, usuário ou detalhes do banco, porque o log vai para o painel da Discloud. `verificarConexaoBanco()` fica em `configDb.js`.
- Layout: topbar (3 linhas: PC = clique recolhe/mostra a lateral, hover abre painel preto com busca,
  grupos fechados, usuário/família/tema; celular = toque abre painel), lateral recolhível animada,
  grupo Cadastros com submenu animado, barra inferior no celular.
- Dashboard BACK (`GET /dashboard?competencia=AAAA-MM&cartaoId=<uuid>|todos`, 2026-11-10): SÓ LEITURA. Devolve
  `{ competencia, cartoes, resumo {pago,pendente,fechamento,total,saldoReserva}, portadores[], categorias[], semCategoria }`.
  Todas as listas vêm com os cadastros inteiros (quem tem 0 aparece com 0). Testado com PGlite (28 cenários).
  DECISÃO TEMPORÁRIA: `fatura_transacao.portador` é o NOME do CSV, então "quem gasta" casa por nome (sem diferença de
  maiúsculas). Trocar por `id_usuario` na fatura quando o módulo de fatura for construído.
  Lançamento de pagamento (`estabelecimento = 'Pagamento de fatura'`) e valor <= 0 ficam FORA dos gastos.
  Sem `cartaoId`, usa o cartão `principal = true` (ou todos se não houver); a resposta traz `cartaoId` escolhido.
  `saldoReserva` soma só as faturas da competência pedida. Período dos gastos = COMPETÊNCIA da fatura
  (`fatura_corpo.competencia`), igual à tela de Faturas; a data da compra não filtra.
  Sem `competencia`, usa a fatura MAIS RECENTE do cartão (sem fatura = mês atual); a resposta traz `competencias[]`
  (só as que têm fatura). Conferido contra o Neon (Out/2026, Rico: total 4.986,70 = soma direta da fatura).
- Início (`/dashboard`, 2026-11-10): consome SÓ `GET /dashboard` (`services/dashboardService.js`). Abre no cartão
  principal e na fatura mais recente; seletor de competência = só meses com fatura. Trocar cartão volta para a
  fatura mais recente dele. NÃO testado no navegador.
- RELATÓRIOS (2026-11-10): aba `/relatorios` (menu). Escolhe cartão e fatura, "Gerar relatório" mostra o resumo,
  e os botões: "Compartilhar (WhatsApp)" (folha de compartilhar do aparelho; sem suporte, baixa o PDF), "Baixar PDF"
  e "Copiar resumo" (texto para colar no grupo). PDF gerado NO APARELHO com jsPDF + jspdf-autotable
  (`src/utils/relatorioFatura.js`, carregado sob demanda), sem servidor. Texto do WhatsApp em `src/utils/relatorioTexto.js`. Dados: `GET /relatorios/fatura` (cabeçalho, resumo por status,
  por pessoa, por categoria e todos os lançamentos). Testado com PGlite (20 cenários). PDF NÃO visto
  visualmente (sem renderizador no ambiente de teste); só texto e paginação conferidos.
  Aba "Por semana" (`GET /relatorios/semanal?faturaId=`): semanas segunda a domingo com o total e o total por
  categoria, mais os lançamentos de cada categoria (recolhíveis na tela e no PDF). Mesmos botões de compartilhar,
  baixar e copiar. Testado com PGlite (12 cenários da semana; soma das semanas = total da fatura).
  REGRA DE PARCELA (2026-11-11): parcela "N de M" com N > 1 NÃO é gasto da semana (é cobrança de compra antiga).
  Ela vai para o bloco `parcelasAnteriores` no final (total e lançamentos). Só "1 de M" e "-" entram nas semanas e
  nas categorias. Soma das semanas + parcelas anteriores = total da fatura.
  Formato "Resumido" (para compartilhar sem detalhes): só totais das semanas e de cada categoria, sem lançamentos.
  Formato "Completo": também os lançamentos de cada categoria (recolhíveis na tela e no PDF).
  PENDÊNCIAS (2026-11-12): aba "Pendências" em `/relatorios`. `GET /relatorios/pendencias?faturaId=` devolve
  `{ cabecalho, totalPendente, quantidadePendente, porPessoa[], lancamentos[] }`. Pendente = lançamento com status `pendente`
  (não entra "na hora" nem "no fechamento"). Traz total para pagar, vencimento, "Resumo por usuário" (`porPessoa[]`:
  quanto cada um tem pendente) e a lista item a item do que falta pagar (`lancamentos[]`, do mais antigo).
  Uma conta só: a lista de itens não mostra quem comprou. Mesmos botões de WhatsApp, baixar e copiar.
  Escopo = a fatura escolhida (não todas as faturas).
  RATEIO NO COPIAR (2026-11-14): cada item rachado traz `rateio[]` (nome, previsto, pago, falta, absorvido) e o total traz `aReceber`
  (o que os outros ainda devem). O TEXTO COPIADO/WhatsApp mostra, por compra, o total da linha e, para cada pessoa, "pagou X, falta Y"
  (ou "absorvido"), e no topo "Total pendente" + "Falta receber do rateio". PDF e tela ainda não mostram as partes no texto do PDF.
  Testado com PGlite (testa_relatorio: 5 cenários de pendências, TUDO OK). PDF e tela NÃO vistos visualmente.
- LIMPEZA (2026-11-25): os controllers de usuários, categorias, cartões e dashboard não usam mais `Promise.all` no mesmo `req.db`
  (agora `await` em sequência, pronto para o pg@9). O `login.controller.js` lê o body num objeto `dados`. READMEs do back e do front
  reescritos. Regra: query nova em controller = `await` em sequência no `req.db`, nunca `Promise.all`.
- CATEGORIAS EM MINÚSCULO (2026-11-25): o Neon JÁ está todo em minúsculo e sem repetidos (conferido pelo Gabriel), então não houve migration
  (a 009 foi escrita e apagada por desnecessária). O seed do `script.sql` foi passado para minúsculo, mas as categorias reais do Neon
  são outras. O front exibe em Proper Case: telas com `properCase`, relatórios/PDF/texto com `categoriaTela` (preserva "Sem categoria").
- PERFORMANCE (2026-11-25): o tempo de tela é dominado por IDAS AO BANCO (latência Discloud <-> Neon), não por CPU. O que foi feito:
  (1) `rlsMiddleware`: `set_config` das 2 variáveis numa consulta só (BEGIN + 1 = 2 idas antes do controller, eram 3);
  (2) `Server-Timing: conexao;dur=X, contexto;dur=Y` em toda resposta autenticada (DevTools > Network > Timing). `conexao` alto = abriu conexão
  nova com o Neon (o pool descarta conexão parada após 10 s, `idleTimeoutMillis` em `configDb.js`); `contexto` = custo de 2 idas ao banco
  (aprox. 2x a latência de rede). Se `contexto` passar de ~150 ms, o banco está longe do servidor (conferir a região do Neon);
  (3) `express.static`: `/assets/*` com `Cache-Control: public, max-age=31536000, immutable` (nome com hash), `index.html`/`sw.js`/manifest com `no-cache`;
  (4) Faturas: trocar status/categoria atualiza a tela na hora e confirma em segundo plano (volta e avisa se o servidor recusar);
  (5) animação `modal-sobe` encurtada (300 ms entrada, 200 ms saída).
  AINDA ABERTO: tela de Faturas abre em 3 etapas em fila (cartões/usuários/categorias -> faturas do cartão -> fatura); `idleTimeoutMillis`
  de 10 s força conexão nova na maioria dos cliques; compute do Neon free suspende após 5 min parado (1ª requisição lenta).
  Não testado no navegador nem contra o Neon (só com conexão simulada).
- DADOS SENSÍVEIS NA API (2026-11-25, auditoria): sem cookie TODAS as rotas de dados dão 401 (só `/api/health` é público). O que foi corrigido:
  (1) `Cache-Control: no-store` em tudo sob `/api` (`app.js`), para dado financeiro não ficar em cache de navegador/proxy;
  (2) `GET /cartoes/resumo` -> `{ cartoes: [{ id, nome, final, principal }] }`, usado nos seletores de Faturas e Relatórios. O
  `GET /cartoes` completo (limite, dias de fechamento/vencimento, dono) fica SÓ para a tela de Cartões;
  (3) `mensagemDeErro` do login não devolve mais `error.message` (podia vazar host do banco, trecho de código, detalhe de cifra): vai o texto padrão.
  REGRA: tela que só monta seletor usa o endpoint resumido; não mandar campo que a tela não usa. O "olhinho" só esconde na TELA, o dado
  continua na resposta da API (visível no DevTools de quem está logado). PENDENTE (decisão do Gabriel): `limite` do cartão e e-mail dos
  membros (`GET /usuarios`, também usado nos seletores de Faturas) chegam para QUALQUER membro da família. Restringir por papel? Não testado contra o banco.
- PESO DO FRONT (2026-11-25): o JS da abertura caiu de 1.313 kB (402 kB gz) para 370 kB (116 kB gz). Telas em `React.lazy` no `App.jsx`
  (Login e `AppLayout` ficam no pacote inicial, o `Suspense` está dentro do `AppLayout`, em volta do `Outlet`). O `jsPDF` (437 kB) vive em
  `utils/relatorioFatura.js`, importado com `await import()` só em Relatórios (e adiantado ao clicar em "Gerar", para o compartilhar do
  celular responder na hora). Texto do WhatsApp foi para `utils/relatorioTexto.js` (sem `jsPDF`). REGRA: tela nova = `lazy` no `App.jsx`;
  nunca importar `jspdf` nem `relatorioFatura.js` de forma estática. Conferido: build OK e textos idênticos aos de antes.
  NÃO testado no navegador (PDF, compartilhar no celular e a troca de telas com o "carregando").
- FATURAS (2026-11-10): SEM MOCK, lê e grava no banco. Cabeçalho (`fatura_corpo`) tem `id_cartao`, `competencia`
  (AAAA-MM), `data_fechamento`, `data_vencimento`; 1 fatura por cartão e competência (índice único). Sem fatura no mês,
  o cabeçalho mostra "Criar fatura" (confirmação; fechamento/vencimento saem dos dias do cartão: fecha no mês da
  competência; vence no mesmo mês se o dia for depois do fechamento, senão no seguinte). "Lançar gasto" manual
  (data real, valor > 0, categoria só do cadastro, portador = nome do usuário, status padrão `pendente`).
  Fatura FECHADA bloqueia saldo, lançamento e troca de status (409). Qualquer membro opera (decisão de contrato).
  Front: `services/faturaService.js`, `pages/Faturas/Faturas.jsx` + `componentes/{CriarFaturaModal,LancamentoFormModal}`.
  Testado com PGlite (39 cenários). EXIGE `migration-002` e `migration-003` aplicadas no Neon (ainda NÃO aplicadas
  pelo Gabriel). CSV ainda não existe (botão removido até lá). Seletor "Fatura" lista só as faturas que JÁ EXISTEM
  do cartão (`GET /faturas/listar?cartaoId=`, nome = título, mais recente primeiro); criar mês novo = modal com campo mês.
  Status na API: `pendente` | `na hora` | `no fechamento` | `nao aplicavel` (o front converte).
  Tabela de lançamentos (`TransacoesLista.jsx`, tudo no front): UMA pesquisa (sem acento) que aceita texto livre e
  `Coluna: valor` separados por `;`. Desktop: título da coluna abre menu (filtrar, que grava `Coluna: valor` na
  pesquisa, e ordenar). Celular: select "Ordenar". Paginação compacta com "…" (celular: "3 de 13");
  itens por página = select 10/25/50/100/200.
  Conferência da reserva (PC) recolhe pelo botão «« ao lado de "Lançamentos": sobe e some, depois a coluna fecha e o
  grid cresce para a esquerda (abrir = inverso). Estado lembrado em `localStorage` (`faturas:conferencia`). Categoria e status são dropdown na linha.
  Ações por linha: editar (`POST /faturas/lancamentos/editar/:id`, campo não enviado fica como está; `idUsuario: ''` e
  `categoria: ''` tiram portador/categoria) e excluir (`POST /faturas/lancamentos/deletar/:id`). Ambas só com fatura aberta.
  Testado com PGlite (fatura: 60 cenários).
- LANÇAR EM MASSA (2026-12-14): botão na tela de Faturas, SÓ PC e com fatura aberta. `componentes/LancamentoMassaModal.jsx` (grade
  com input/select nativos) + `utils/planilhaLancamentos.js` (colar do Excel, importar `.xlsx`, "Baixar modelo"; libs
  `read-excel-file` e `write-excel-file` carregadas sob demanda). Colunas: Data, Estabelecimento, Valor, Categoria, Pessoa,
  Parcela, Status. O arquivo só preenche a grade. Back: `POST /faturas/lancamentos/cadastrar-lote` body
  `{ idFatura, lancamentos[] }` (máx. 300, tudo ou nada, um INSERT com `json_to_recordset`). Testado com PGlite (rota, leitura
  do Excel e conferência das linhas). NÃO testado no navegador nem contra o Neon.
- MÁSCARAS (2026-12-14): `utils/mascaras.js`. Campo de dinheiro usa `{...campoDinheiro(setter)}` (digita pelos centavos) e envia com `semMilhar`
  (o back só troca a vírgula). Data digitada na grade usa `mascaraData`; nos formulários é `type="date"` nativo.
- Usuários (`/cadastros/usuarios`): família + lista (Table com custom cells; cards no celular), criar/editar
  (modal). Back: `GET /usuarios`, `POST /usuarios`, `POST /usuarios/editar/:id`.
  Regras: listar = qualquer membro; criar/editar = Admin ou is_master; só master edita master; não pode
  rebaixar a si mesmo; CPF validado (dígitos) e gravado só com números; senha bcrypt, mín. 6;
  e-mail/CPF duplicado -> 409. Resposta do GET: `{ familia, usuarios, pode_editar }`.
- MINHA CONTA (`/perfil`, 2026-11-14; link "Minha conta" no bloco do usuário do menu do topo). Tela `pages/Conta/Conta.jsx`
  com 4 blocos, todos do PRÓPRIO usuário (qualquer membro). LAYOUT (2026-11-15): PC (`lg`) em 2 colunas, `max-w-6xl`: esquerda =
  Dados pessoais e, embaixo, Senha e 2FA lado a lado; direita = Lembretes (ver LEMBRETES). Celular = 1 coluna.
  - Dados pessoais: `GET /usuarios/minha-conta` -> `{ usuario }`; `POST /usuarios/minha-conta` body `{ nome, email, cpf }`
    (nome mín. 2, e-mail válido, CPF válido gravado só com números, e-mail/CPF de outro membro -> 409). Perfil (role) não muda.
    CPF NA TELA (2026-11-15, `componentes/DadosPessoais.jsx`): sempre abre escondido (`•••.•••.•••-••`, somente leitura, o número não
    vai para o DOM); o olhinho mostra formatado e libera a edição; salvar esconde de novo. Testado com jsdom (5 cenários).
    O back ainda manda o CPF inteiro nesta rota (visível no F12). Opção em aberto: mandar só o mascarado e buscar o inteiro ao clicar no olhinho.
  - Senha: `POST /usuarios/trocar-senha` body `{ senhaAtual, senhaNova }`. Nova com mín. 8 (mais que os 6 do cadastro),
    diferente da atual. Senha atual errada -> 400 (NÃO 401: o front derruba a sessão com 401). Rate limit = loginLimiter.
  - 2FA: `/2fa/iniciar` (QR), `/2fa/confirmar` (liga), `/2fa/desativar` body `{ codigo }`. DESATIVAR EXIGE o código TOTP
    atual (antes qualquer sessão desligava o 2FA; corrigido em 2026-11-14).
  Testado com PGlite: `testa_troca_senha` (13 cenários) e `testa_minha_conta` (9 cenários), TUDO OK.
  NÃO testado no navegador nem o 2FA ponta a ponta (depende do app autenticador).
- PERFIL `usuario.role` (2026-11-14): os valores são `Admin` e `Membro` (NÃO mais ADMIN/MEMBRO, decisão do Gabriel: nada em maiúsculas).
  `db/migrations/migration-008-role-formato.sql` converte os dados, troca o DEFAULT e o CHECK e recria `fn_master_criar_familia`
  (a 007 guarda a versão antiga com 'ADMIN', a 008 sobrescreve). Código, front, `script.sql`, README e este arquivo já usam o formato novo.
  STATUS: migration 008 escrita e simulada (6 cenários), AINDA NÃO aplicada no Neon. Até aplicar, só o dono do app (is_master) gerencia
  usuários e cartões. Em produção: subir o código novo e aplicar a 008 em seguida.
- CPF MASCARADO (2026-11-14, camada 1 de 2): `GET /usuarios`, `POST /usuarios` e `POST /usuarios/editar/:id` NÃO devolvem mais `cpf`,
  só `cpf_mascarado` (`***.982.247-**`, `mascararCpf` em `utils/cpf.js`, `_ocultarCpf` no controller). O CPF inteiro só sai em
  `GET/POST /usuarios/minha-conta` (o próprio dono). Editar usuário: CPF vazio mantém o atual. Camada 2 (cifrar no banco, migration 008
  com `cpf_hash`) NÃO feita, depende de decidir se o CPF é necessário. CPF continua em texto no banco.
- UX/MOVIMENTO, PACOTE 1 (2026-11-14, front; princípios da lista "19 princípios de UX e animação"):
  - Tokens de movimento em `src/index.css`: `--dur-rapida` 150ms, `--dur-normal` 200ms, `--dur-lenta` 300ms, `--dur-destaque` 600ms e as curvas
    `--ease-entrada`/`--ease-saida`. Em classes do Tailwind: `duration-(--dur-normal)`. Não usar `duration-300` solto (as 9 que existiam foram trocadas).
  - Destaque de valor que mudou: `components/CardDestaque.jsx` (anel verde de 600 ms via classe `.card-destaque`). Usado na faixa de totais da
    fatura (`ResumoFaturaFaixa`, recebe `chave={fatura.id}`): pisca só o total que mudou por ação do usuário (ex.: trocar status), NUNCA ao trocar
    de fatura (a chave muda). LIMITAÇÃO: no celular o resumo fica na aba "Resumo", então não se vê o brilho ao editar na aba "Detalhes".
  - Esqueletos: `components/Esqueletos.jsx` (`EsqueletoInicio`, `EsqueletoFatura`, `EsqueletoResumo`, `EsqueletoLista`) na PRIMEIRA carga do Início e de
    Faturas, no lugar do spinner. Ao trocar cartão/mês, o conteúdo anterior fica esmaecido (opacity-60, sem clique, atraso de 150 ms para não piscar).
  - Status da conferência (Início, `ResumoCards`): card com cor própria (verde/vermelho), ícone, texto grande e "Sobram/Faltam R$ X na reserva".
    No celular sobe para o 2º lugar (classes `order-*`, só visual), no PC fica por último.
  - Testado com jsdom + vite SSR (17 cenários, script descartado) e build. NÃO visto no navegador. Pacotes 2 e 3 da lista ainda não feitos.
- BARRA INFERIOR QUE ENCOLHE (2026-11-14, front, celular): ao rolar para baixo a cápsula fica mais estreita (máx. 16rem), mais baixa (alvos de 40 px)
  e sem o texto; ao rolar para cima volta ao normal (estilo Instagram). `components/Layout/BarraInferior.jsx` (visual, só transições de CSS com os tokens
  `--dur-lenta`/`--ease-entrada`, interrompíveis no meio) e `hooks/useBarraCompacta.js` (direção da rolagem do `<main>`; só troca depois de 10 px na mesma
  direção, ignora o elástico do iPhone, fica normal no topo e em página curta, volta ao normal ao trocar de rota ou tocar na barra). Mantém o texto para
  leitor de tela (`aria-label`). O botão "+" de Faturas desce junto pela variável `--barra-altura-atual` (definida em `index.css` via `data-barra="compacta"`
  na raiz do AppLayout); o respiro do conteúdo continua com `--barra-altura` fixo, senão a rolagem pularia. Sem animação com "reduzir movimento".
  Testado com jsdom (23 cenários: direção, tremida, topo, elástico, rota, página curta, aparência nos dois estados) e build. NÃO visto no aparelho
  e a fluidez (60 fps) não foi medida: depende do celular, o `backdrop-blur` da cápsula é o ponto mais pesado.
- OLHINHO (2026-11-14, front): botão ao lado do tema esconde os valores em R$ das telas ("R$ ••••"). `context/PrivacidadeContext.jsx`,
  `moedaTela` em `utils/formatar.js` (as telas importam `moedaTela as moeda`). PDF e texto copiado (WhatsApp) usam a `moeda` real.
  Página nova que mostra R$ precisa chamar `usePrivacidade()` e usar `moedaTela`. Estado salvo em `localStorage` (`ocultarValores`).
- NOME NA TELA (2026-11-14): para o usuário, "rateio" se chama "DIVISÃO" ("Divisão", "compra dividida", "já recebido da divisão",
  "falta receber da divisão"; botão do card = "Divisão" com ícone de pessoas). No CÓDIGO, nas rotas e nas tabelas continua `rateio`
  (decisão do Gabriel: tabelas ficam como estão). Texto novo para o usuário usa "divisão". Mensagens do BACK ainda dizem "rateio" (3 visíveis).
- RATEIO (2026-11-14): compra rachada entre várias pessoas (da família ou de fora, só o NOME). EXIGE `db/migrations/migration-005-rateio.sql`
  aplicada no Neon (ainda NÃO aplicada; o Gabriel aplica no SQL Editor). Sem ela, a fatura inteira quebra (`fatura_transacao.rateado`).
  - Tabelas: `rateio_pessoa` (nomes por família, único sem diferença de maiúsculas), `fatura_rateio` (parte de uma pessoa em um
    lançamento: `valor_previsto`, `absorvido`), `fatura_rateio_pagamento` (cada pagamento). `fatura_transacao.rateado` = flag.
  - O valor pago de uma parte NÃO é coluna: é a SOMA dos pagamentos. Pode pagar em várias vezes e pagar a MAIS que o previsto.
  - As partes NÃO precisam somar o valor da compra (grava mesmo assim; a tela mostra "faltam/sobram"). O que não foi rateado fica
    com quem adiantou (portador do lançamento). Absorver = quem adiantou assume o que falta; sai do "a cobrar"; dá para desfazer.
  - Situação da parte (calculada no back): pendente | parcial | pago | pagou a mais | absorvido. "A cobrar" soma só o que falta nas
    partes não absorvidas (pagar a mais não abate as dívidas dos outros).
  - Rateio é controle da família, não do cartão: o total da fatura e o status do lançamento NÃO mudam, e o rateio edita mesmo com
    a fatura FECHADA. Editar o valor previsto vale mesmo com pagamentos. Remover parte só sem pagamentos (apague o pagamento antes).
  - Travas na fatura: não dá para desligar a flag `rateado` com partes cadastradas (409) nem excluir lançamento com pagamento de
    rateio (409). A flag liga sozinha ao incluir a 1ª parte, ou no formulário do lançamento ("Racha esta compra entre pessoas").
  - Front: linha rateada destacada + botão "Rateio" (também na marca "Rateio" da linha) abre `RateioModal` (janela no PC, tela cheia
    no celular). Escritas só confirmam; a tela busca o rateio de novo (GET).
  - JÁ RECEBIDO DO RATEIO (2026-11-14, corrigido): cada lançamento traz `recebido` = o que as OUTRAS pessoas já pagaram (partes NÃO
    absorvidas). Dinheiro que já está com quem adiantou sai do pendente: `pendente líquido = pendente bruto − recebido` (só compras
    "pendente"). Vale nos cards da fatura (`calculos.js`: Pendente líquido, "já recebido do rateio" embaixo), no dashboard
    (`resumo.pendente` já vem líquido + `resumo.recebidoRateio`) e no relatório geral (`resumo.recebidoRateio`, `metaReserva`).
    Meta = na hora + pendente líquido. Total da fatura continua o bruto (é o que o cartão cobra).
  - PENDÊNCIAS: `totalPendente` = líquido (igual aos cards); `porPessoa` = líquido por portador; cada linha traz `valor` (cheio),
    `recebido` e `valorLiquido`. `aReceber` continua sendo o que os outros AINDA devem (falta), só aparece se > 0.
    Texto/tela: "falta" da pessoa só aparece se > 0 (`descreverParteRateio`): "pagou X (quitado)", "pagou X, falta Y", "falta Y", "absorvido".
  - Testado com PGlite: `testa_rateio` + `testa_relatorio` + `testa_fatura` (com a 005). NÃO testado no navegador.
  - Fora do escopo por enquanto: relatório "quem me deve" por pessoa; rateio no dashboard.
- Categorias (`/cadastros/categorias`, 2026-11-09): linhas da tabela GLOBAL `utilitario` com tipo `'categoria'`
  (sem id_familia/RLS, vale para todas as famílias). Back: `GET /categorias` -> `{ categorias, pode_editar }`;
  `POST /categorias` body `{ valor }` (só is_master; valor trim + espaços colapsados + minúsculo; `ordem` = MAX+1;
  duplicata -> 409). Front: `pages/Categorias`, `services/categoriaService.js`. SEM editar/excluir (ver DÍVIDAS).
- PWA: manifest + service worker (só em produção; nunca cacheia `/api`) + ícones verdes (rascunho).
  `sw.js` (cache `moneyspace-v3`) também trata `push` (sempre mostra a notificação; `selo` põe o número no ícone) e
  `notificationclick` (app fechado: abre a `url`; app aberto: foca e manda `postMessage({ tipo: 'abrir', url })`, que o
  `OuvirServiceWorker` do `App.jsx` navega por dentro. Só caminhos do próprio app).
- LEMBRETES (2026-11-15, back autorizado pelo Gabriel): notificação push para lembrar de lançar os gastos, por USUÁRIO.
  EXIGE `db/migrations/migration-009-lembretes.sql` (também em `script.sql`, seção 4.3) aplicada no Neon como dono (aplicação NÃO confirmada).
  STATUS (2026-11-15): chaves VAPID geradas e colocadas no `.env.development` pelo Gabriel. FALTA: confirmar a migration 009 no Neon,
  testar no navegador (`http://localhost:3000/perfil` com o build), colocar as 3 variáveis no painel da Discloud e fazer o deploy.
  - Tabelas: `lembrete_config` (1 por usuário: `ativo` + `horario_manha/almoco/tarde/noite` TIME, NULL = horário desligado, até 23:29),
    `push_inscricao` (aparelhos: endpoint + chaves, único por usuário e endpoint), `lembrete_envio` (o que já saiu no dia, SEM grant: só as funções).
  - Agendador (`lembrete.agendador.js`, iniciado no `server.js` depois do listen): a cada minuto chama `fn_lembrete_reservar_envios()`
    (SECURITY DEFINER), que usa o relógio do BANCO em America/Sao_Paulo (o do container pode estar fora de hora). Cada horário vale
    20 min depois da hora marcada e sai no máximo 1x por dia (reserva antes de devolver, então reiniciar não repete). 404/410 do serviço
    de push = aparelho morto, apagado por `fn_push_remover(endpoint)`. Mensagens por período ficam em `MENSAGENS_LEMBRETE`.
    O agendador é a única exceção ao "controller + repository": não é rota, só chama o repository com o `pool`.
  - Chaves VAPID no `.env` e no painel da Discloud: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (gerar 1x com
    `npx web-push generate-vapid-keys` em `MoneySpace-Back`). Sem elas o app sobe e o banner mostra "Lembretes desligados".
    Usar o MESMO par em dev e produção: os dois servidores disputam a mesma reserva no banco, e trocar o par invalida os aparelhos.
  - Rotas (qualquer membro, só o próprio usuário): `GET /lembretes` -> `{ config, pushDisponivel, chavePublica, aparelhos[] }` (sem endpoint);
    `POST /lembretes/configurar` body `{ ativo, horarioManha, horarioAlmoco, horarioTarde, horarioNoite }` (HH:MM < 23:30, sem repetidos,
    ligado exige 1 horário); `POST /lembretes/inscrever` body `{ endpoint, chaveP256dh, chaveAuth, aparelho }` (endpoint só https de
    fcm.googleapis.com, push.services.mozilla.com, notify.windows.com e push.apple.com, para o back não chamar outro endereço);
    `POST /lembretes/cancelar` body `{ endpoint }`; `POST /lembretes/testar` (limite `testePushLimiter`: 5 a cada 10 min por IP).
    Master dentro de outra família recebe 409 (o lembrete é da família dele); o `api.js` não manda `X-Familia-Ativa` em `/lembretes`.
  - Front: card "Lembretes de lançamento" em `/perfil` (`pages/Conta/componentes/Lembretes.jsx`, `services/lembreteService.js`,
    `utils/pushNavegador.js`). Liga/desliga, 4 horários com interruptor próprio, "Ativar neste aparelho" (pede a permissão), "Desativar",
    "Enviar notificação de teste". No iPhone só funciona com o app instalado na Tela de Início (iOS 16.4+); a tela explica.
    No `npm run dev` não há service worker, então não há push (a tela avisa).
  - Testado: migration com PGlite (18 cenários: RLS, grants, reserva 1x, limpeza > 7 dias), controller com PGlite e role do app
    (32 cenários), envio real para um servidor HTTPS local (VAPID, aes128gcm, TTL, 410 = expirada), tela com jsdom (20) e `sw.js` (7).
    CONFIRMADO no iPhone do Gabriel (2026-11-15): teste e lembrete das 16:00 chegaram. O "from MoneySpace" embaixo do título é
    do iOS (notificação de app web), não dá para tirar.
  - Lembrete abre `/faturas?lancar=1` (ver CELULAR) e manda `selo` = pendentes (mínimo 1). Isso exige a migration 010.
  - Fora do escopo por enquanto: pular o lembrete quando já houver lançamento no dia; cancelar a inscrição ao sair da conta
    (aparelho compartilhado continua recebendo os lembretes de quem ativou até desativar).
- CELULAR (2026-11-15, back autorizado pelo Gabriel): 5 recursos. EXIGE `db/migrations/migration-010-faceid-selo.sql`
  (também em `script.sql`, seção 4.4) aplicada no Neon ANTES de subir o código (sem ela o agendador falha com 42703).
  A 010 recria `fn_lembrete_reservar_envios` (agora devolve `pendentes`). Depois dela NÃO rodar a 009 de novo.
  1. LEMBRETE ABRE O LANÇAMENTO: `/faturas?lancar=1` espera a fatura atual (cartão principal, mais recente) e abre o
     `LancamentoFormModal`; fatura fechada ou inexistente = aviso. O parâmetro sai da URL depois.
  2. PUXAR PARA ATUALIZAR (só celular): gesto no `<main>` (`usePuxarParaAtualizar`, dispara com 70 px amortecidos).
     A tela registra como se atualiza com `useAoPuxarParaAtualizar(fn)`; Faturas registra (mantém cartão e fatura).
     Tela sem registro é remontada (`<Outlet key={versaoTela}>`).
  3. NÚMERO NO ÍCONE: `GET /lembretes/pendentes` -> `{ pendentes }` (`fn_contar_pendentes_fatura_atual`, SECURITY INVOKER:
     pendentes da fatura mais recente do cartão principal, sem "Pagamento de fatura" e valor <= 0). Atualiza ao abrir, ao
     voltar para o app, ao carregar a fatura e ao trocar status. Lembrete põe max(pendentes, 1) pelo `sw.js`.
  4. DESLIZAR O CARD (só celular, `LinhaDeslizavel`): direita = os 3 status, esquerda = Editar e Excluir. Fatura fechada
     não desliza. Ao virar arrasto, dispara `pointercancel` nos botões de dentro (senão o select abriria ao soltar).
  5. FACE ID (passkey/WebAuthn, `@simplewebauthn/server` 14 e `/browser` 14; server exige Node >= 22): tabela `usuario_passkey`
     (só a chave PÚBLICA). Cadastro em Minha conta (card "Face ID", `componentes/FaceId.jsx`) exige 2FA ligado E o código atual.
     LOGIN: com 2FA, se o aparelho tem a marca `faceid:aparelho` (localStorage) para o e-mail, pede o Face ID no lugar do código
     (`/login/faceid/opcoes` e `/login/faceid`, ambos conferem a senha de novo). Sem marca, cancelou ou 404 = código.
     ABRIR O APP: `TravaFaceId` cobre a tela ao abrir com sessão e ao voltar depois de 1 min fora; `/faceid/desbloquear`
     confere a assinatura (falha = 400, não 401). "Entrar com senha" faz logout. Logo após o login não trava (`marcarDesbloqueado`).
     Desafio: cookie httpOnly `desafioFaceId` (JWT tipo `desafio_faceid`, 5 min, uso único, preso ao usuário e à finalidade).
     Origem/rpID: `utils/webAuthn.js` aceita a própria origem e as do `CORS_ORIGIN`. A passkey fica presa ao domínio:
     a cadastrada em localhost não vale na Discloud (cadastrar de novo lá).
  Testado: migration 010 com PGlite (16), back do Face ID com um autenticador simulado que assina de verdade (33: origem falsa,
  desafio reusado, outra chave, sem rosto, outro usuário, remover), front com jsdom (39: deslizar, puxar, ?lancar=1, login,
  trava, cadastro, selo) e `sw.js` (6). NÃO testado num iPhone de verdade.
  LIMITAÇÃO: a sessão dura 15 min e não renova (o `api.js` não chama `/auth/refresh`, e o cookie do refresh tem path `/auth/refresh`,
  diferente de `/api/auth/refresh`). Depois disso cai no login (senha + Face ID). Mesmo bug corrigido no fii-track.
- Cartões (back, 2026-11-10): `GET /cartoes` -> `{ cartoes, pode_cadastrar }` (qualquer membro; principal primeiro;
  sem arquivados); `POST /cartoes/cadastrar` body `{ nome, final, idUsuario, limite?, diaFechamento?, diaVencimento?, principal? }`
  SÓ Admin da família (ou dono do app). Regras: `final` = 4 dígitos; dono precisa ser da mesma família; `principal`
  desmarca o anterior na mesma transação; nome repetido na família -> 409. `usuario_cadastro` = `req.user.nome`.
  Testado com PGlite (17 cenários). A tabela `cartao` JÁ EXISTE no Neon (checado em 2026-11-10, com 1 linha).
  Front `/cadastros/cartoes` (lista, cadastrar e excluir): feito, build OK, NÃO testado no navegador.
- EXCLUIR CARTÃO (2026-11-10): `POST /cartoes/deletar/:id`, SÓ Admin. Só exclui se NÃO houver lançamento
  (`fatura_transacao`) nas faturas do cartão; faturas vazias do cartão são apagadas junto. Sem lançamento -> 200;
  com lançamento -> 409; cartão de outra família -> 404. Front: botão lixeira (só admin) + confirmação.
  Depende da `migration-002-fatura-cartao.sql` (adiciona `fatura_corpo.id_cartao`, FK ON DELETE RESTRICT).
  Testado com PGlite (16 cenários). Migration 002 ainda NÃO aplicada no Neon.
- NÃO EXISTEM ainda: `conta` corrente/carteira, módulo `fatura` no back (só o SQL), importador de CSV.

## DECISÕES EM ABERTO (backend da fatura — Gabriel vai pensar)
- Schema tem `fatura_corpo`/`fatura_transacao`; o mock assume cartão -> fatura (competência) -> lançamentos,
  CARTÃO É TABELA PRÓPRIA `cartao` (decisão 2026-11-10, substitui "cartão = conta CREDITO"): dono (`id_usuario`),
  apelido, últimos 4 dígitos, limite, dias de fechamento/vencimento, `principal` (só 1 por família, índice único
  parcial; é o que carrega no dashboard) e `arquivado`. Migration: `db/migrations/migration-001-cartao.sql`
  (validada em PGlite, ainda NÃO aplicada no Neon). Conta corrente/carteira: ainda não modelada.
- Importação CSV (Rico 1º emissor): preview sem persistir, confirmar em transação única, idempotência por hash;
  todo lançamento importado nasce `pendente`.
- Contrato do mock: `{status, fechamento, vencimento, saldoReserva, transacoes:[{id,data,estabelecimento,portador,valor,parcela,categoria,status}]}`.

## COMANDOS
- Back: `cd MoneySpace-Back && npm run dev` (3000). Front: `cd MoneySpace-Front && npm run dev` (5173; proxy `/api`->3000).
- Build do front: `npm run build` (gera `dist`, que o back serve).

## DÍVIDAS
- Módulo de usuários ainda NÃO testado ponta a ponta contra o banco (só carga dos módulos + validação de CPF).
- JWT sem `role`/`is_master`; autorização por papel só no módulo de usuários (consulta ao banco).
- Edição de família (`PUT /familias/:id`) e listagem de famílias não checam papel. (Obsoleto desde 2026-11-14: `PUT` removido e
  `GET /familias` exige master. Mantido só para lembrar de revisar.)
- SESSÃO (2026-11-24, achado da revisão): o cookie `refreshToken` tem `path: '/auth/refresh'`, mas as rotas ficam em `/api/auth/refresh`,
  então o navegador nunca envia o refresh. Além disso o front NÃO chama `/auth/refresh`: o access token expira em 15 min e o usuário
  precisa entrar de novo. Corrigir o path (`/api/auth/refresh`) e chamar o refresh no 401 antes de mandar para o login.
- `db/script.sql` tem `usuario.ativo`/`ultimo_acesso` e o índice `idx_fat_trans_categoria`, que NÃO existem no Neon (nenhuma
  migration os cria). Decidir: apagar do script ou criar a migration 007.
- Neon SQL Editor/DBeaver dividem o texto em cada `;`, inclusive em comentário: NUNCA usar `;` dentro de comentário SQL.
- Ícones do PWA são provisórios.
- Categorias sem editar/excluir: renomear/apagar deixaria `fatura_transacao.categoria` (texto) órfão. Decidir antes de implementar.
- `fatura_corpo` ainda tem `UNIQUE (id_familia, titulo)`: com 2 cartões, o título "Out/2026" de um cartão bloqueia o do outro.
  Trocar para `UNIQUE (id_cartao, titulo)` quando o módulo de fatura for construído.
- Categorias/usuários/módulo novo ainda NÃO testados contra o banco real (só carga dos módulos e build do front).
- CONFERÊNCIA DO CSV DO BANCO: REMOVIDA (2026-11-12, pedido do usuário). Não existe mais `POST /faturas/importacao/analisar`,
  nem o botão "Analisar extrato", nem `utils/csvFatura.js`. Se voltar, começar do zero.
- DADO A CORRIGIR: o `dia_fechamento` do cartão Rico no Neon está 9 (o correto é 25), e por isso
  `fatura_corpo.data_fechamento` de outubro está 09/10. Corrigir o cadastro e recalcular a fatura (precisa de autorização).
