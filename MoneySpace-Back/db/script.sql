-- ============================================================================
--  MoneySpace - SCRIPT DE CRIAÇÃO DO BANCO (BASE + CONTROLE DE FATURA SIMPLES)
-- ============================================================================
--  Banco: PostgreSQL (Neon). Multi-tenant por família com RLS.
--  IDEMPOTENTE: pode ser executado várias vezes sem erro (usa IF NOT EXISTS,
--  ON CONFLICT e DROP POLICY IF EXISTS antes de criar as policies).
--
--  CONVENÇÕES
--  ----------
--  - snake_case em tudo. FK com prefixo `id_`. Dinheiro em NUMERIC(14,2)
--    (o driver pg entrega como string -> use Number()).
--  - Datas do "fato" em DATE, carimbo de criação em TIMESTAMP (dt_cadastro).
--
--  ARQUITETURA MULTI-TENANT (RLS)
--  ------------------------------
--  Cada família é um tenant isolado por `id_familia` + Row-Level Security.
--  A cada request o backend injeta o contexto:
--      SELECT set_config('app.current_familia_id', '<uuid-do-JWT>', true)
--  As policies filtram as linhas por esse contexto. A tabela `utilitario` é
--  GLOBAL (opções de sistema, só leitura) -> NÃO tem id_familia nem RLS.
-- ============================================================================


-- ============================================================================
-- 1. EXTENSÕES
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";   -- uuid_generate_v4()
CREATE EXTENSION IF NOT EXISTS pgcrypto;       -- crypt()/gen_salt() p/ seed de senha


-- ============================================================================
-- 2. TABELAS
-- ============================================================================

-- ----------------------------------------------------------------------------
-- familia: o "tenant". Tudo pendura nela via id_familia.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS familia (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nome VARCHAR(100) NOT NULL,
    dt_cadastro TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- usuario: pessoas que logam. Pertencem a 1 família.
--   `senha`       -> hash bcrypt (nunca o texto puro).
--   `mfa_secreto` -> segredo TOTP cifrado, `mfa_ativo` liga o 2FA.
--   `is_master` (GLOBAL) -> dono do app, `role` (POR FAMÍLIA) -> Admin | Membro.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS usuario (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    id_familia UUID NOT NULL REFERENCES familia(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    cpf VARCHAR(11) UNIQUE NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,         -- login
    senha VARCHAR(255) NOT NULL,                -- hash bcrypt
    mfa_secreto VARCHAR(100),
    mfa_ativo BOOLEAN DEFAULT false,

    is_master BOOLEAN NOT NULL DEFAULT false,
    role VARCHAR(20) NOT NULL DEFAULT 'Membro',

    ativo BOOLEAN DEFAULT true,                 -- desativar sem apagar
    ultimo_acesso TIMESTAMP,                    -- atualizado no login (opcional)
    dt_cadastro TIMESTAMP DEFAULT NOW(),
    CONSTRAINT chk_usuario_role CHECK (role IN ('Admin', 'Membro'))
);

-- ----------------------------------------------------------------------------
-- cartao: cartões de crédito da família. Cada cartão tem um DONO (usuario).
--   `final`: últimos 4 dígitos (ex.: '4821').
--   `principal`: só 1 por família (índice único parcial) -> carrega no dashboard.
--   `arquivado` = some das telas sem apagar (o histórico continua).
--   `usuario_cadastro` = nome de quem cadastrou (snapshot, sem JOIN).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cartao (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    id_familia UUID NOT NULL REFERENCES familia(id) ON DELETE CASCADE,
    id_usuario UUID NOT NULL REFERENCES usuario(id) ON DELETE RESTRICT,
    nome VARCHAR(100) NOT NULL,
    final CHAR(4) NOT NULL,
    limite NUMERIC(14,2),
    dia_fechamento SMALLINT,
    dia_vencimento SMALLINT,
    principal BOOLEAN NOT NULL DEFAULT false,
    arquivado BOOLEAN NOT NULL DEFAULT false,
    usuario_cadastro VARCHAR(100),
    dt_cadastro TIMESTAMP DEFAULT NOW(),

    CONSTRAINT chk_cartao_final CHECK (final ~ '^[0-9]{4}$'),
    CONSTRAINT chk_cartao_limite CHECK (limite IS NULL OR limite >= 0),
    CONSTRAINT chk_cartao_dia_fechamento CHECK (dia_fechamento IS NULL OR dia_fechamento BETWEEN 1 AND 31),
    CONSTRAINT chk_cartao_dia_vencimento CHECK (dia_vencimento IS NULL OR dia_vencimento BETWEEN 1 AND 31),
    CONSTRAINT uq_cartao_familia_nome UNIQUE (id_familia, nome)
);

-- Só 1 cartão principal por família (índice único parcial).
CREATE UNIQUE INDEX IF NOT EXISTS uq_cartao_principal_familia ON cartao(id_familia) WHERE principal = true;

-- ----------------------------------------------------------------------------
-- utilitario: lista genérica e GLOBAL (tipo, valor) que alimenta selects do
--   front. Ex: tipo='status'. Somente leitura para o usuário -> SEM id_familia
--   e SEM RLS. `ordem` controla a ordenação no select.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS utilitario (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tipo VARCHAR(40) NOT NULL,                  -- ex: 'status'
    valor VARCHAR(60) NOT NULL,                 -- ex: 'pendente'
    ordem SMALLINT DEFAULT 0,
    dt_cadastro TIMESTAMP DEFAULT NOW(),
    CONSTRAINT uq_utilitario_tipo_valor UNIQUE (tipo, valor)
);

-- Seed das opções de `status` (minúsculas, sem '_'). ON CONFLICT: não duplica
-- se já existirem no banco (a unique é por tipo+valor).
INSERT INTO utilitario (tipo, valor, ordem) VALUES
    ('status', 'pendente',      1),
    ('status', 'na hora',       2),
    ('status', 'no fechamento', 3),
    ('status', 'nao aplicavel', 4)
ON CONFLICT (tipo, valor) DO NOTHING;

-- Seed das categorias (tipo='categoria'). Valores SEMPRE em minúsculo no banco
-- (o front exibe em Proper Case com properCase). ON CONFLICT: não duplica em reruns.
INSERT INTO utilitario (tipo, valor, ordem) VALUES
    ('categoria', 'alimentação & mercado', 1),
    ('categoria', 'farmácia & saúde', 2),
    ('categoria', 'transporte & combustível', 3),
    ('categoria', 'compras & vestuário', 4),
    ('categoria', 'lazer & restaurantes', 5),
    ('categoria', 'educação & cursos', 6),
    ('categoria', 'serviços & assinaturas', 7),
    ('categoria', 'pet & veterinário', 8),
    ('categoria', 'outros', 9)
ON CONFLICT (tipo, valor) DO NOTHING;

-- ----------------------------------------------------------------------------
-- fatura_corpo: a fatura/competência (uma por família + título). Guarda o
--   saldo de reserva que o usuário digita e o status do ciclo.
--   `titulo`     = rótulo do ciclo (ex: 'Outubro / 2026').
--   `status_fat` : 'ABERTA' (editável/importável) -> 'FECHADA'.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fatura_corpo (
    id_fatura UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    id_familia UUID NOT NULL REFERENCES familia(id) ON DELETE CASCADE,
    titulo VARCHAR(50) NOT NULL,                           -- 'Outubro / 2026'
    saldo_reserva NUMERIC(14,2) NOT NULL DEFAULT 0,        -- saldo digitado no app
    status_fat VARCHAR(20) NOT NULL DEFAULT 'ABERTA',

    dt_fechamento TIMESTAMP,                               -- quando fechou (NULL = aberta)
    id_cartao UUID REFERENCES cartao(id) ON DELETE RESTRICT, -- cartão da fatura (NULL = legada)
    competencia VARCHAR(7),                                -- mês da fatura 'AAAA-MM' (NULL = legada)
    data_fechamento DATE,                                  -- dia que a fatura fecha (pelo dia do cartão)
    data_vencimento DATE,                                  -- dia que a fatura vence (pelo dia do cartão)
    usuario_cadastro VARCHAR(100),                         -- nome de quem criou
    dt_cadastro TIMESTAMP DEFAULT NOW(),

    CONSTRAINT chk_fatura_status CHECK (status_fat IN ('ABERTA', 'FECHADA'))
);
-- Uma fatura por cartão e competência (cada cartão tem a sua).
CREATE UNIQUE INDEX IF NOT EXISTS uq_fatura_cartao_competencia ON fatura_corpo(id_cartao, competencia);

-- ----------------------------------------------------------------------------
-- fatura_transacao: os lançamentos da fatura (uma linha do CSV = um registro).
--   `status_transacao` usa EXATAMENTE os valores da `utilitario`
--     (tipo='status'): 'pendente' | 'na hora' | 'no fechamento' | 'nao aplicavel'.
--   `portador` = nome do portador vindo do CSV (ex: 'GABRIEL GOES').
--   `valor` = valor normalizado (positivo). `parcela` = '-' ou 'N de M'.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fatura_transacao (
    id_transacao UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    id_familia UUID NOT NULL REFERENCES familia(id) ON DELETE CASCADE,
    id_fatura UUID NOT NULL REFERENCES fatura_corpo(id_fatura) ON DELETE CASCADE,

    dt_compra DATE NOT NULL,                               -- data do fato
    estabelecimento VARCHAR(255) NOT NULL,
    portador VARCHAR(100),                                 -- nome do CSV
    valor NUMERIC(14,2) NOT NULL,
    parcela VARCHAR(20) DEFAULT '-',                       -- '-' ou 'N de M'

    categoria VARCHAR(60),                                 -- rótulo da utilitario (tipo='categoria')
    status_transacao VARCHAR(20) NOT NULL DEFAULT 'pendente',
    rateado BOOLEAN NOT NULL DEFAULT false,                -- compra rachada entre pessoas (ver rateio abaixo)

    usuario_cadastro VARCHAR(100),
    dt_cadastro TIMESTAMP DEFAULT NOW(),

    CONSTRAINT chk_status_transacao CHECK (status_transacao IN
        ('pendente', 'na hora', 'no fechamento', 'nao aplicavel'))
);

-- ----------------------------------------------------------------------------
-- RATEIO: uma compra rachada entre pessoas (da família ou de fora, só o nome).
--   rateio_pessoa           : nomes de quem divide, por família.
--   fatura_rateio           : a parte de cada pessoa em um lançamento.
--   fatura_rateio_pagamento : cada pagamento de uma parte. O "valor pago" é a SOMA
--                             dos pagamentos (pode passar do previsto). Quem adiantou
--                             a compra (portador do lançamento) absorve o que sobrar.
-- Mesma definição de db/migrations/migration-005-rateio.sql.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rateio_pessoa (
    id_pessoa UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    id_familia UUID NOT NULL REFERENCES familia(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    usuario_cadastro VARCHAR(100),
    dt_cadastro TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_rateio_pessoa_nome ON rateio_pessoa(id_familia, LOWER(nome));

CREATE TABLE IF NOT EXISTS fatura_rateio (
    id_rateio UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    id_familia UUID NOT NULL REFERENCES familia(id) ON DELETE CASCADE,
    id_transacao UUID NOT NULL REFERENCES fatura_transacao(id_transacao) ON DELETE CASCADE,
    id_pessoa UUID NOT NULL REFERENCES rateio_pessoa(id_pessoa) ON DELETE RESTRICT,
    valor_previsto NUMERIC(14,2) NOT NULL CHECK (valor_previsto > 0),
    absorvido BOOLEAN NOT NULL DEFAULT false,
    usuario_cadastro VARCHAR(100),
    dt_cadastro TIMESTAMP DEFAULT NOW(),
    CONSTRAINT uq_rateio_transacao_pessoa UNIQUE (id_transacao, id_pessoa)
);

CREATE TABLE IF NOT EXISTS fatura_rateio_pagamento (
    id_pagamento UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    id_familia UUID NOT NULL REFERENCES familia(id) ON DELETE CASCADE,
    id_rateio UUID NOT NULL REFERENCES fatura_rateio(id_rateio) ON DELETE CASCADE,
    valor NUMERIC(14,2) NOT NULL CHECK (valor > 0),
    dt_pagamento DATE NOT NULL DEFAULT CURRENT_DATE,
    usuario_cadastro VARCHAR(100),
    dt_cadastro TIMESTAMP DEFAULT NOW()
);


-- ============================================================================
-- 3. ÍNDICES
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_usuario_familia  ON usuario(id_familia);
CREATE INDEX IF NOT EXISTS idx_cartao_familia   ON cartao(id_familia);
CREATE INDEX IF NOT EXISTS idx_cartao_usuario   ON cartao(id_usuario);
CREATE INDEX IF NOT EXISTS idx_usuario_email     ON usuario(email);
-- Índice parcial: há pouquíssimos masters (idealmente 1).
CREATE INDEX IF NOT EXISTS idx_usuario_master    ON usuario(is_master) WHERE is_master = true;

CREATE INDEX IF NOT EXISTS idx_utilitario_tipo   ON utilitario(tipo);

CREATE INDEX IF NOT EXISTS idx_fatura_familia    ON fatura_corpo(id_familia);
CREATE INDEX IF NOT EXISTS idx_fatura_cartao     ON fatura_corpo(id_cartao);

CREATE INDEX IF NOT EXISTS idx_fat_trans_familia  ON fatura_transacao(id_familia);
CREATE INDEX IF NOT EXISTS idx_fat_trans_fatura   ON fatura_transacao(id_fatura);
CREATE INDEX IF NOT EXISTS idx_fat_trans_portador ON fatura_transacao(portador);
CREATE INDEX IF NOT EXISTS idx_fat_trans_status    ON fatura_transacao(status_transacao);
CREATE INDEX IF NOT EXISTS idx_fat_trans_categoria ON fatura_transacao(categoria);
CREATE INDEX IF NOT EXISTS idx_fat_trans_data      ON fatura_transacao(dt_compra);

CREATE INDEX IF NOT EXISTS idx_rateio_pessoa_familia  ON rateio_pessoa(id_familia);
CREATE INDEX IF NOT EXISTS idx_fat_rateio_familia     ON fatura_rateio(id_familia);
CREATE INDEX IF NOT EXISTS idx_fat_rateio_transacao   ON fatura_rateio(id_transacao);
CREATE INDEX IF NOT EXISTS idx_fat_rateio_pag_familia ON fatura_rateio_pagamento(id_familia);
CREATE INDEX IF NOT EXISTS idx_fat_rateio_pag_rateio  ON fatura_rateio_pagamento(id_rateio);


-- ============================================================================
-- 4. ROW-LEVEL SECURITY (RLS) — isolamento por família
-- ----------------------------------------------------------------------------
-- `current_setting(..., true)` retorna NULL (em vez de erro) quando o contexto
-- não está setado. `utilitario` é GLOBAL -> fica de fora do RLS de propósito.
-- ENABLE RLS é idempotente. Policies: DROP IF EXISTS + CREATE (o Postgres não
-- tem CREATE POLICY IF NOT EXISTS), para o script poder rodar de novo.
-- ============================================================================
ALTER TABLE familia          ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario          ENABLE ROW LEVEL SECURITY;
ALTER TABLE fatura_corpo     ENABLE ROW LEVEL SECURITY;
ALTER TABLE fatura_transacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE cartao           ENABLE ROW LEVEL SECURITY;
ALTER TABLE rateio_pessoa    ENABLE ROW LEVEL SECURITY;
ALTER TABLE fatura_rateio    ENABLE ROW LEVEL SECURITY;
ALTER TABLE fatura_rateio_pagamento ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS acesso_familia ON familia;
CREATE POLICY acesso_familia ON familia
    FOR ALL USING (id = current_setting('app.current_familia_id', true)::uuid);

DROP POLICY IF EXISTS acesso_usuario ON usuario;
CREATE POLICY acesso_usuario ON usuario
    FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid);

DROP POLICY IF EXISTS acesso_fatura ON fatura_corpo;
CREATE POLICY acesso_fatura ON fatura_corpo
    FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid);

DROP POLICY IF EXISTS acesso_cartao ON cartao;
CREATE POLICY acesso_cartao ON cartao
    FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid);

DROP POLICY IF EXISTS acesso_fatura_transacao ON fatura_transacao;
CREATE POLICY acesso_fatura_transacao ON fatura_transacao
    FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid);

DROP POLICY IF EXISTS acesso_rateio_pessoa ON rateio_pessoa;
CREATE POLICY acesso_rateio_pessoa ON rateio_pessoa
    FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid);

DROP POLICY IF EXISTS acesso_fatura_rateio ON fatura_rateio;
CREATE POLICY acesso_fatura_rateio ON fatura_rateio
    FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid);

DROP POLICY IF EXISTS acesso_fatura_rateio_pagamento ON fatura_rateio_pagamento;
CREATE POLICY acesso_fatura_rateio_pagamento ON fatura_rateio_pagamento
    FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid);


-- ============================================================================
-- 4.1 ROLE DA APLICAÇÃO + FUNÇÕES DE LOGIN (mesma definição de migration-006-rls-role-app.sql)
-- ----------------------------------------------------------------------------
-- O dono das tabelas (neondb_owner) tem BYPASSRLS e ignora as policies acima.
-- A aplicação conecta como app_moneyspace (sem BYPASSRLS, sem ser dono).
-- A senha do role NÃO fica aqui. Defina com ALTER ROLE app_moneyspace WITH PASSWORD ...
-- Tabela nova no futuro precisa de GRANT para app_moneyspace na própria migration.
-- ============================================================================

-- 1º passo: role da aplicação (sem senha aqui, sem poder de ignorar RLS)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_moneyspace') THEN
        CREATE ROLE app_moneyspace LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT;
    END IF;
END
$$;

-- permite ao dono usar SET ROLE app_moneyspace (usado só pelo testa_rls.mjs)
DO $$
BEGIN
    EXECUTE format('GRANT app_moneyspace TO %I', current_user);
END
$$;

-- 2º passo: permissões mínimas, tabela por tabela (o que o código realmente faz)
GRANT USAGE ON SCHEMA public TO app_moneyspace;

-- familia: ler e renomear. SEM INSERT/DELETE (o app não cria família).
GRANT SELECT, UPDATE ON familia TO app_moneyspace;
-- usuario: sem DELETE (não existe excluir usuário)
GRANT SELECT, INSERT, UPDATE ON usuario TO app_moneyspace;
GRANT SELECT, INSERT, UPDATE, DELETE ON cartao TO app_moneyspace;
GRANT SELECT, INSERT, UPDATE, DELETE ON fatura_corpo TO app_moneyspace;
GRANT SELECT, INSERT, UPDATE, DELETE ON fatura_transacao TO app_moneyspace;
GRANT SELECT, INSERT ON rateio_pessoa TO app_moneyspace;
GRANT SELECT, INSERT, UPDATE, DELETE ON fatura_rateio TO app_moneyspace;
GRANT SELECT, INSERT, DELETE ON fatura_rateio_pagamento TO app_moneyspace;
-- utilitario é global (sem RLS): ler e cadastrar categoria (só is_master, checado no controller)
GRANT SELECT, INSERT ON utilitario TO app_moneyspace;

-- 3º passo: o dono também respeita as policies (só vale para quem NÃO tem BYPASSRLS)
ALTER TABLE familia                 FORCE ROW LEVEL SECURITY;
ALTER TABLE usuario                 FORCE ROW LEVEL SECURITY;
ALTER TABLE cartao                  FORCE ROW LEVEL SECURITY;
ALTER TABLE fatura_corpo            FORCE ROW LEVEL SECURITY;
ALTER TABLE fatura_transacao        FORCE ROW LEVEL SECURITY;
ALTER TABLE rateio_pessoa           FORCE ROW LEVEL SECURITY;
ALTER TABLE fatura_rateio           FORCE ROW LEVEL SECURITY;
ALTER TABLE fatura_rateio_pagamento FORCE ROW LEVEL SECURITY;

-- 4º passo: funções do login. Rodam com os direitos do DONO (SECURITY DEFINER) para
-- enxergar usuario sem contexto de família, mas expõem só o que o login precisa.
-- search_path fixo evita sequestro de função/tabela por outro schema.

-- busca o usuário pelo e-mail (traz o hash da senha, só o login usa)
CREATE OR REPLACE FUNCTION fn_login_buscar_por_email(p_email TEXT)
RETURNS TABLE (
    id UUID,
    id_familia UUID,
    nome TEXT,
    email TEXT,
    senha TEXT,
    mfa_secreto TEXT,
    mfa_ativo BOOLEAN,
    familia_nome TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT
        a.id,
        a.id_familia,
        a.nome::TEXT,
        a.email::TEXT,
        a.senha::TEXT,
        a.mfa_secreto::TEXT,
        COALESCE(a.mfa_ativo, false),
        b.nome::TEXT
    FROM usuario a
    INNER JOIN familia b ON b.id = a.id_familia
    WHERE LOWER(a.email) = LOWER(p_email)
    LIMIT 1
$$;

-- busca o usuário pelo id (me, refresh e 2FA). NÃO devolve a senha.
CREATE OR REPLACE FUNCTION fn_login_buscar_por_id(p_id UUID)
RETURNS TABLE (
    id UUID,
    id_familia UUID,
    nome TEXT,
    email TEXT,
    mfa_secreto TEXT,
    mfa_ativo BOOLEAN,
    familia_nome TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT
        a.id,
        a.id_familia,
        a.nome::TEXT,
        a.email::TEXT,
        a.mfa_secreto::TEXT,
        COALESCE(a.mfa_ativo, false),
        b.nome::TEXT
    FROM usuario a
    INNER JOIN familia b ON b.id = a.id_familia
    WHERE a.id = p_id
    LIMIT 1
$$;

-- atualiza só os campos de 2FA. p_alterar_segredo = false mantém o segredo atual
-- (permite gravar NULL ao desativar), p_mfa_ativo = NULL mantém o estado atual.
CREATE OR REPLACE FUNCTION fn_login_atualizar_2fa(
    p_id UUID,
    p_alterar_segredo BOOLEAN,
    p_mfa_secreto TEXT,
    p_mfa_ativo BOOLEAN
)
RETURNS VOID
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    UPDATE usuario a
    SET
        mfa_secreto = CASE WHEN p_alterar_segredo THEN p_mfa_secreto ELSE a.mfa_secreto END,
        mfa_ativo = COALESCE(p_mfa_ativo, a.mfa_ativo)
    WHERE a.id = p_id
$$;

-- só o role da aplicação executa (PUBLIC não)
REVOKE ALL ON FUNCTION fn_login_buscar_por_email(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_login_buscar_por_id(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_login_atualizar_2fa(UUID, BOOLEAN, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fn_login_buscar_por_email(TEXT) TO app_moneyspace;
GRANT EXECUTE ON FUNCTION fn_login_buscar_por_id(UUID) TO app_moneyspace;
GRANT EXECUTE ON FUNCTION fn_login_atualizar_2fa(UUID, BOOLEAN, TEXT, BOOLEAN) TO app_moneyspace;


-- ============================================================================
-- 4.2 ACESSO MASTER (mesma definição de migration-007-master.sql)
-- ----------------------------------------------------------------------------
-- O role da aplicação não tem BYPASSRLS. O dono do app (usuario.is_master) ganha poder
-- por funções que conferem is_master no banco e pela troca de contexto de família no back.
-- ============================================================================

-- 1º passo: o usuário logado sempre enxerga a própria linha, mesmo no contexto de outra família.
-- Policies permissivas se somam (OR) com a acesso_usuario. NULLIF evita erro de cast quando o contexto está vazio.
DROP POLICY IF EXISTS acesso_usuario_proprio ON usuario;
CREATE POLICY acesso_usuario_proprio ON usuario
    FOR SELECT USING (id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

-- 2º passo: confere se quem está na requisição é master (lê o banco, ignora o RLS por ser DEFINER)
CREATE OR REPLACE FUNCTION fn_master_eh_master()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM usuario a
        WHERE a.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        AND a.is_master = true
    )
$$;

-- 3º passo: lista todas as famílias com totais (só master)
CREATE OR REPLACE FUNCTION fn_master_listar_familias()
RETURNS TABLE (
    id UUID,
    nome TEXT,
    dt_cadastro TIMESTAMP,
    total_usuarios INTEGER,
    total_cartoes INTEGER
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT fn_master_eh_master() THEN
        RAISE EXCEPTION 'Acesso restrito ao dono do app.' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        a.id,
        a.nome::TEXT,
        a.dt_cadastro,
        (SELECT COUNT(*)::INTEGER FROM usuario b WHERE b.id_familia = a.id),
        (SELECT COUNT(*)::INTEGER FROM cartao c WHERE c.id_familia = a.id)
    FROM familia a
    ORDER BY a.dt_cadastro DESC;
END
$$;

-- 4º passo: cria a família e o primeiro usuário Admin dela, na mesma chamada (só master).
-- O hash da senha vem pronto do back (bcrypt) e CPF/e-mail já chegam validados.
-- E-mail ou CPF repetido estoura 23505 e a chamada inteira é desfeita.
CREATE OR REPLACE FUNCTION fn_master_criar_familia(
    p_nome TEXT,
    p_admin_nome TEXT,
    p_admin_cpf TEXT,
    p_admin_email TEXT,
    p_admin_senha_hash TEXT
)
RETURNS TABLE (
    nova_familia_id UUID,
    novo_usuario_id UUID
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_familia_id UUID;
    v_usuario_id UUID;
BEGIN
    IF NOT fn_master_eh_master() THEN
        RAISE EXCEPTION 'Acesso restrito ao dono do app.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO familia (nome)
    VALUES (p_nome)
    RETURNING familia.id INTO v_familia_id;

    INSERT INTO usuario (id_familia, nome, cpf, email, senha, role)
    VALUES (v_familia_id, p_admin_nome, p_admin_cpf, LOWER(p_admin_email), p_admin_senha_hash, 'Admin')
    RETURNING usuario.id INTO v_usuario_id;

    RETURN QUERY SELECT v_familia_id, v_usuario_id;
END
$$;

-- 5º passo: só o role da aplicação executa (PUBLIC não)
REVOKE ALL ON FUNCTION fn_master_eh_master() FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_master_listar_familias() FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_master_criar_familia(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fn_master_eh_master() TO app_moneyspace;
GRANT EXECUTE ON FUNCTION fn_master_listar_familias() TO app_moneyspace;
GRANT EXECUTE ON FUNCTION fn_master_criar_familia(TEXT, TEXT, TEXT, TEXT, TEXT) TO app_moneyspace;


-- ============================================================================
-- 4.3 LEMBRETES POR NOTIFICAÇÃO (mesma definição de migration-009-lembretes.sql)
-- ----------------------------------------------------------------------------
-- Cada usuário liga os lembretes e escolhe até 4 horários (NULL = horário desligado).
-- O agendador do back chama fn_lembrete_reservar_envios() a cada minuto, com o relógio
-- do banco em America/Sao_Paulo. Cada horário sai no máximo uma vez por dia.
-- ============================================================================
-- 1º passo: configuração de cada usuário (uma linha por usuário)
CREATE TABLE IF NOT EXISTS lembrete_config (
    id_usuario UUID PRIMARY KEY REFERENCES usuario(id) ON DELETE CASCADE,
    id_familia UUID NOT NULL REFERENCES familia(id) ON DELETE CASCADE,
    ativo BOOLEAN NOT NULL DEFAULT false,
    horario_manha TIME DEFAULT '08:00',
    horario_almoco TIME DEFAULT '12:30',
    horario_tarde TIME DEFAULT '16:00',
    horario_noite TIME DEFAULT '20:00',
    dt_atualizacao TIMESTAMP DEFAULT NOW(),
    -- até 23:29: a janela de 20 minutos não pode virar a meia-noite
    CONSTRAINT chk_lembrete_horarios CHECK (
        (horario_manha IS NULL OR horario_manha < '23:30')
        AND (horario_almoco IS NULL OR horario_almoco < '23:30')
        AND (horario_tarde IS NULL OR horario_tarde < '23:30')
        AND (horario_noite IS NULL OR horario_noite < '23:30')
    )
);

-- 2º passo: aparelhos que recebem as notificações (o mesmo usuário pode ter celular e PC)
CREATE TABLE IF NOT EXISTS push_inscricao (
    id_inscricao UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    id_familia UUID NOT NULL REFERENCES familia(id) ON DELETE CASCADE,
    id_usuario UUID NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL,
    chave_p256dh TEXT NOT NULL,
    chave_auth TEXT NOT NULL,
    aparelho VARCHAR(120),
    dt_cadastro TIMESTAMP DEFAULT NOW(),
    CONSTRAINT uq_push_usuario_endpoint UNIQUE (id_usuario, endpoint)
);
CREATE INDEX IF NOT EXISTS idx_push_inscricao_usuario ON push_inscricao(id_usuario);
CREATE INDEX IF NOT EXISTS idx_push_inscricao_familia ON push_inscricao(id_familia);

-- 3º passo: registro dos envios do dia (a chave impede mandar o mesmo horário duas vezes no dia)
CREATE TABLE IF NOT EXISTS lembrete_envio (
    id_usuario UUID NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    id_familia UUID NOT NULL REFERENCES familia(id) ON DELETE CASCADE,
    dia DATE NOT NULL,
    periodo VARCHAR(10) NOT NULL,
    dt_envio TIMESTAMP DEFAULT NOW(),
    CONSTRAINT pk_lembrete_envio PRIMARY KEY (id_usuario, dia, periodo)
);
CREATE INDEX IF NOT EXISTS idx_lembrete_envio_familia ON lembrete_envio(id_familia);

-- 4º passo: isolamento por família (RLS), valendo também para o dono das tabelas
ALTER TABLE lembrete_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_inscricao ENABLE ROW LEVEL SECURITY;
ALTER TABLE lembrete_envio ENABLE ROW LEVEL SECURITY;
ALTER TABLE lembrete_config FORCE ROW LEVEL SECURITY;
ALTER TABLE push_inscricao FORCE ROW LEVEL SECURITY;
ALTER TABLE lembrete_envio FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS acesso_lembrete_config ON lembrete_config;
CREATE POLICY acesso_lembrete_config ON lembrete_config
    FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid);

DROP POLICY IF EXISTS acesso_push_inscricao ON push_inscricao;
CREATE POLICY acesso_push_inscricao ON push_inscricao
    FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid);

DROP POLICY IF EXISTS acesso_lembrete_envio ON lembrete_envio;
CREATE POLICY acesso_lembrete_envio ON lembrete_envio
    FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid);

-- 5º passo: permissões mínimas do role da aplicação
-- lembrete_envio fica sem permissão nenhuma: só as funções abaixo mexem nela
GRANT SELECT, INSERT, UPDATE ON lembrete_config TO app_moneyspace;
GRANT SELECT, INSERT, UPDATE, DELETE ON push_inscricao TO app_moneyspace;

-- 6º passo: fn_lembrete_reservar_envios() (envios da hora para o agendador) fica na seção 4.4,
-- na versão final (com pendentes). A migration 009 criou a primeira versão e a 010 trocou.

-- 7º passo: apaga uma inscrição que o serviço de push informou que não existe mais (aparelho saiu)
CREATE OR REPLACE FUNCTION fn_push_remover(p_endpoint TEXT)
RETURNS INTEGER
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_apagados INTEGER;
BEGIN
    DELETE FROM push_inscricao a WHERE a.endpoint = p_endpoint;
    GET DIAGNOSTICS v_apagados = ROW_COUNT;
    RETURN v_apagados;
END
$$;

-- 8º passo: só o role da aplicação executa as funções (PUBLIC não)
REVOKE ALL ON FUNCTION fn_push_remover(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fn_push_remover(TEXT) TO app_moneyspace;


-- ============================================================================
-- 4.4 FACE ID E SELO DO ÍCONE (mesma definição de migration-010-faceid-selo.sql)
-- ----------------------------------------------------------------------------
-- Passkeys (Face ID) por usuário, funções do login com Face ID e a contagem de pendentes
-- da fatura atual (número no ícone do app). Recria fn_lembrete_reservar_envios com pendentes.
-- ============================================================================

-- 1º passo: chaves de Face ID (passkeys). credencial_id e chave_publica em base64 url.
CREATE TABLE IF NOT EXISTS usuario_passkey (
    id_passkey UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    id_familia UUID NOT NULL REFERENCES familia(id) ON DELETE CASCADE,
    id_usuario UUID NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    credencial_id TEXT NOT NULL,
    chave_publica TEXT NOT NULL,
    contador BIGINT NOT NULL DEFAULT 0,
    transportes TEXT,
    aparelho VARCHAR(120),
    dt_cadastro TIMESTAMP DEFAULT NOW(),
    dt_ultimo_uso TIMESTAMP,
    CONSTRAINT uq_passkey_credencial UNIQUE (credencial_id)
);
CREATE INDEX IF NOT EXISTS idx_passkey_usuario ON usuario_passkey(id_usuario);
CREATE INDEX IF NOT EXISTS idx_passkey_familia ON usuario_passkey(id_familia);

-- 2º passo: isolamento por família (RLS), valendo também para o dono da tabela
ALTER TABLE usuario_passkey ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario_passkey FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS acesso_usuario_passkey ON usuario_passkey;
CREATE POLICY acesso_usuario_passkey ON usuario_passkey
    FOR ALL USING (id_familia = current_setting('app.current_familia_id', true)::uuid);

-- 3º passo: permissões do role da aplicação (cadastrar, listar e remover em Minha conta)
GRANT SELECT, INSERT, UPDATE, DELETE ON usuario_passkey TO app_moneyspace;

-- 4º passo: chaves do usuário para o login (ainda sem contexto de família, por isso SECURITY DEFINER).
-- Devolve só o necessário para conferir a assinatura (nada de outros usuários).
CREATE OR REPLACE FUNCTION fn_login_listar_passkeys(p_id_usuario UUID)
RETURNS TABLE (
    credencial_id TEXT,
    chave_publica TEXT,
    contador BIGINT,
    transportes TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT
        a.credencial_id,
        a.chave_publica,
        a.contador,
        a.transportes
    FROM usuario_passkey a
    WHERE a.id_usuario = p_id_usuario
    ORDER BY a.dt_cadastro DESC
$$;

-- 5º passo: depois de um Face ID válido, grava o contador novo e a hora do uso
CREATE OR REPLACE FUNCTION fn_login_usar_passkey(p_id_usuario UUID, p_credencial_id TEXT, p_contador BIGINT)
RETURNS INTEGER
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_atualizados INTEGER;
BEGIN
    UPDATE usuario_passkey a
    SET
        contador = p_contador,
        dt_ultimo_uso = NOW()
    WHERE a.id_usuario = p_id_usuario
    AND a.credencial_id = p_credencial_id;
    GET DIAGNOSTICS v_atualizados = ROW_COUNT;
    RETURN v_atualizados;
END
$$;

-- 6º passo: pendentes da fatura atual da família (cartão principal, ou o primeiro pelo nome, e a fatura mais recente).
-- SECURITY INVOKER: chamada pela aplicação, respeita o RLS (só conta a família do contexto).
-- Pagamento de fatura e valor <= 0 não contam (mesma regra do dashboard).
CREATE OR REPLACE FUNCTION fn_contar_pendentes_fatura_atual(p_id_familia UUID)
RETURNS INTEGER
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
    SELECT COUNT(*)::INTEGER
    FROM fatura_transacao a
    WHERE a.id_fatura = (
        SELECT b.id_fatura
        FROM fatura_corpo b
        WHERE b.id_cartao = (
            SELECT c.id
            FROM cartao c
            WHERE c.id_familia = p_id_familia
            AND c.arquivado = false
            ORDER BY c.principal DESC, c.nome ASC
            LIMIT 1
        )
        ORDER BY b.competencia DESC
        LIMIT 1
    )
    AND a.status_transacao = 'pendente'
    AND a.valor > 0
    AND a.estabelecimento <> 'Pagamento de fatura'
$$;

-- 7º passo: o agendador recebe também os pendentes de cada família (o tipo de retorno mudou: precisa apagar antes)
DROP FUNCTION IF EXISTS fn_lembrete_reservar_envios();
CREATE FUNCTION fn_lembrete_reservar_envios()
RETURNS TABLE (
    usuario_id UUID,
    periodo_envio TEXT,
    push_endpoint TEXT,
    push_p256dh TEXT,
    push_auth TEXT,
    pendentes INTEGER
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_agora TIMESTAMP := (now() AT TIME ZONE 'America/Sao_Paulo');
BEGIN
    DELETE FROM lembrete_envio WHERE dia < v_agora::date - 7;

    RETURN QUERY
    WITH devidos AS (
        SELECT a.id_usuario, a.id_familia, b.periodo
        FROM lembrete_config a
        CROSS JOIN LATERAL (VALUES
            ('manha', a.horario_manha),
            ('almoco', a.horario_almoco),
            ('tarde', a.horario_tarde),
            ('noite', a.horario_noite)
        ) AS b(periodo, horario)
        WHERE a.ativo = true
        AND b.horario IS NOT NULL
        AND v_agora::time >= b.horario
        AND v_agora::time < b.horario + INTERVAL '20 minutes'
    ), reservados AS (
        INSERT INTO lembrete_envio (id_usuario, id_familia, dia, periodo)
        SELECT c.id_usuario, c.id_familia, v_agora::date, c.periodo
        FROM devidos c
        ON CONFLICT ON CONSTRAINT pk_lembrete_envio DO NOTHING
        RETURNING lembrete_envio.id_usuario AS id_reservado, lembrete_envio.id_familia AS familia_reservada,
            lembrete_envio.periodo AS periodo_reservado
    )
    SELECT d.id_reservado, d.periodo_reservado::TEXT, e.endpoint, e.chave_p256dh, e.chave_auth,
        fn_contar_pendentes_fatura_atual(d.familia_reservada)
    FROM reservados d
    INNER JOIN push_inscricao e ON e.id_usuario = d.id_reservado;
END
$$;

-- 8º passo: só o role da aplicação executa as funções (PUBLIC não)
REVOKE ALL ON FUNCTION fn_login_listar_passkeys(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_login_usar_passkey(UUID, TEXT, BIGINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_contar_pendentes_fatura_atual(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_lembrete_reservar_envios() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fn_login_listar_passkeys(UUID) TO app_moneyspace;
GRANT EXECUTE ON FUNCTION fn_login_usar_passkey(UUID, TEXT, BIGINT) TO app_moneyspace;
GRANT EXECUTE ON FUNCTION fn_contar_pendentes_fatura_atual(UUID) TO app_moneyspace;
GRANT EXECUTE ON FUNCTION fn_lembrete_reservar_envios() TO app_moneyspace;


-- ============================================================================
-- 5. SEED (referência — descomente e ajuste para criar família + usuários)
-- ----------------------------------------------------------------------------
-- A senha é gravada já com hash bcrypt via pgcrypto: crypt('senha', gen_salt('bf')).
-- Troque 'TROQUE_A_SENHA' pela senha real de cada um antes de rodar.
-- Idempotente: ON CONFLICT no email não recria se já existir.
--
-- WITH nova_familia AS (
--   INSERT INTO familia (nome) VALUES ('Família Gabriel & Geovana')
--   RETURNING id
-- )
-- INSERT INTO usuario (id_familia, nome, cpf, email, senha, is_master, role)
-- SELECT id, 'Gabriel Goes',    '00000000000', 'gabriel@email.com',
--        crypt('TROQUE_A_SENHA', gen_salt('bf')), true,  'Admin'  FROM nova_familia
-- UNION ALL
-- SELECT id, 'Geovana Tavares',  '11111111111', 'geovana@email.com',
--        crypt('TROQUE_A_SENHA', gen_salt('bf')), false, 'Membro' FROM nova_familia
-- ON CONFLICT (email) DO NOTHING
-- ============================================================================
