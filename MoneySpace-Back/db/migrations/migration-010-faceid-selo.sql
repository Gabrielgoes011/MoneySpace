-- ============================================================================
-- MIGRATION 010 — Face ID (passkey) e número de pendentes no ícone do app
-- ----------------------------------------------------------------------------
-- FACE ID: cada aparelho que ativou o Face ID guarda aqui a chave PÚBLICA da passkey.
-- A chave privada nunca sai do aparelho. O back confere a assinatura com esta chave.
-- O Face ID entra como segundo fator no login (no lugar do código do app) e destrava o app ao abrir.
--
-- SELO DO ÍCONE: o número no ícone do app conta os lançamentos pendentes da fatura atual
-- (cartão principal da família, fatura mais recente). O agendador de lembretes passa a mandar
-- esse número junto com cada lembrete.
--
-- Cria:
--   usuario_passkey                       : chaves de Face ID de cada usuário (uma por aparelho)
--   fn_login_listar_passkeys(id_usuario)  : chaves do usuário, usada no login (sem contexto de família)
--   fn_login_usar_passkey(...)            : grava o contador e o último uso depois do login com Face ID
--   fn_contar_pendentes_fatura_atual(id_familia) : quantos lançamentos pendentes tem a fatura atual
-- Recria:
--   fn_lembrete_reservar_envios()         : agora devolve também `pendentes` (o tipo de retorno mudou)
--
-- Idempotente: pode rodar mais de uma vez. Não apaga dados.
-- Aplicar MANUALMENTE no DBeaver ou no SQL Editor do Neon, como dono (neondb_owner), DEPOIS da 009.
-- Mesma definição que está em db/script.sql (fonte da verdade).
-- ATENÇÃO: nunca usar ponto e vírgula dentro de comentário SQL (o editor divide o texto ali).
--
-- REVERTER (se precisar):
--   DROP FUNCTION IF EXISTS fn_login_listar_passkeys(UUID)
--   DROP FUNCTION IF EXISTS fn_login_usar_passkey(UUID, TEXT, BIGINT)
--   DROP TABLE IF EXISTS usuario_passkey
--   e rodar de novo o 6º passo da migration 009 (fn_lembrete_reservar_envios sem `pendentes`)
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
