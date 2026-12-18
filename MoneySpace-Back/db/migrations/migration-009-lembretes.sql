-- ============================================================================
-- MIGRATION 009 — lembretes por notificação (Web Push) para lançar os gastos
-- ----------------------------------------------------------------------------
-- Cada usuário liga ou desliga os lembretes e escolhe até 4 horários por dia
-- (manhã, almoço, tarde e noite), na tela Minha conta. Cada aparelho que aceitou
-- as notificações vira uma "inscrição" (endpoint + chaves do navegador).
--
-- Cria:
--   lembrete_config  : se os lembretes estão ligados e os 4 horários (NULL = horário desligado)
--   push_inscricao   : aparelhos do usuário que recebem as notificações
--   lembrete_envio   : o que já foi enviado em cada dia (evita mandar duas vezes)
--   fn_lembrete_reservar_envios() : usada pelo agendador do back, devolve os envios da hora
--   fn_push_remover(endpoint)     : apaga a inscrição que o serviço de push disse que não existe mais
--
-- HORÁRIO: as contas usam o relógio do BANCO no fuso America/Sao_Paulo, não o relógio do
-- servidor da aplicação (o container pode estar fora de hora).
-- O agendador do back chama a função a cada minuto. Um horário vale por 20 minutos depois
-- da hora marcada (se o servidor reiniciar nesse intervalo, o lembrete ainda sai), e cada
-- horário sai no máximo uma vez por dia, mesmo com o servidor reiniciando.
--
-- Idempotente: pode rodar mais de uma vez. Não apaga dados.
-- ATENÇÃO: depois da migration 010, NÃO rodar esta de novo (o 6º passo tentaria voltar a função do agendador
-- para a versão antiga e o banco recusa com "cannot change return type"). A versão final está na 010.
-- Aplicar MANUALMENTE no DBeaver ou no SQL Editor do Neon, como dono (neondb_owner).
-- Mesma definição que está em db/script.sql (fonte da verdade), menos a função do agendador (seção 4.4).
-- ATENÇÃO: nunca usar ponto e vírgula dentro de comentário SQL (o editor divide o texto ali).
--
-- REVERTER (se precisar):
--   DROP FUNCTION IF EXISTS fn_lembrete_reservar_envios()
--   DROP FUNCTION IF EXISTS fn_push_remover(TEXT)
--   DROP TABLE IF EXISTS lembrete_envio
--   DROP TABLE IF EXISTS push_inscricao
--   DROP TABLE IF EXISTS lembrete_config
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

-- 6º passo: envios da hora, para o agendador do back (roda sem usuário logado, por isso SECURITY DEFINER).
-- Reserva o envio ANTES de devolver: se dois servidores chamarem ao mesmo tempo, só um recebe o envio.
-- Também apaga o registro de envios com mais de 7 dias (só serve para o controle do dia).
CREATE OR REPLACE FUNCTION fn_lembrete_reservar_envios()
RETURNS TABLE (
    usuario_id UUID,
    periodo_envio TEXT,
    push_endpoint TEXT,
    push_p256dh TEXT,
    push_auth TEXT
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
        RETURNING lembrete_envio.id_usuario AS id_reservado, lembrete_envio.periodo AS periodo_reservado
    )
    SELECT d.id_reservado, d.periodo_reservado::TEXT, e.endpoint, e.chave_p256dh, e.chave_auth
    FROM reservados d
    INNER JOIN push_inscricao e ON e.id_usuario = d.id_reservado;
END
$$;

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
REVOKE ALL ON FUNCTION fn_lembrete_reservar_envios() FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_push_remover(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fn_lembrete_reservar_envios() TO app_moneyspace;
GRANT EXECUTE ON FUNCTION fn_push_remover(TEXT) TO app_moneyspace;
