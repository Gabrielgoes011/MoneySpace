// ========================================
// REPOSITORY: LEMBRETES POR NOTIFICAÇÃO
// ========================================
// Tabelas: lembrete_config (1 linha por usuário) e push_inscricao (aparelhos do usuário).
// As rotas passam `db` = req.db (RLS por família). O agendador passa o `pool` e só chama as
// funções SECURITY DEFINER do banco (ele roda sem usuário logado).
// Regra: SQL 100% literal e parametrizado ($1, $2). Nada de concatenar string na query.

//#region => Query para buscar a configuração do usuário
async function buscarConfigRepository(db, idUsuario) {

    //executa a consulta SQL (horário em HH:MM, que é o que a tela usa)
    const resultado = await db.query(`
        SELECT
            a.ativo,
            to_char(a.horario_manha, 'HH24:MI') AS horario_manha,
            to_char(a.horario_almoco, 'HH24:MI') AS horario_almoco,
            to_char(a.horario_tarde, 'HH24:MI') AS horario_tarde,
            to_char(a.horario_noite, 'HH24:MI') AS horario_noite
        FROM lembrete_config a
        WHERE a.id_usuario = $1
        AND a.id_familia = current_setting('app.current_familia_id', true)::uuid`,
        [idUsuario]
    );

    //retorna a configuração (undefined = usuário ainda não configurou)
    return resultado.rows[0];
}
//#endregion

//#region => Query para gravar a configuração do usuário (cria na primeira vez, depois atualiza)
async function salvarConfigRepository(db, idUsuario, config) {

    //executa a consulta SQL (horário null = horário desligado)
    const resultado = await db.query(`
        INSERT INTO lembrete_config AS a
            (id_usuario, id_familia, ativo, horario_manha, horario_almoco, horario_tarde, horario_noite, dt_atualizacao)
        VALUES
            ($1, current_setting('app.current_familia_id', true)::uuid, $2, $3, $4, $5, $6, NOW())
        ON CONFLICT (id_usuario) DO UPDATE SET
            ativo = EXCLUDED.ativo,
            horario_manha = EXCLUDED.horario_manha,
            horario_almoco = EXCLUDED.horario_almoco,
            horario_tarde = EXCLUDED.horario_tarde,
            horario_noite = EXCLUDED.horario_noite,
            dt_atualizacao = NOW()
        RETURNING
            a.ativo,
            to_char(a.horario_manha, 'HH24:MI') AS horario_manha,
            to_char(a.horario_almoco, 'HH24:MI') AS horario_almoco,
            to_char(a.horario_tarde, 'HH24:MI') AS horario_tarde,
            to_char(a.horario_noite, 'HH24:MI') AS horario_noite`,
        [idUsuario, config.ativo, config.horarioManha, config.horarioAlmoco, config.horarioTarde, config.horarioNoite]
    );

    //retorna a configuração gravada
    return resultado.rows[0];
}
//#endregion

//#region => Queries dos aparelhos (inscrições de push)
//lista os aparelhos do usuário (com as chaves, usadas só no envio de teste)
async function listarInscricoesRepository(db, idUsuario) {

    //executa a consulta SQL, o aparelho mais novo primeiro
    const resultado = await db.query(`
        SELECT
            a.id_inscricao,
            a.endpoint,
            a.chave_p256dh,
            a.chave_auth,
            a.aparelho,
            a.dt_cadastro
        FROM push_inscricao a
        WHERE a.id_usuario = $1
        AND a.id_familia = current_setting('app.current_familia_id', true)::uuid
        ORDER BY a.dt_cadastro DESC`,
        [idUsuario]
    );

    //retorna a lista de aparelhos
    return resultado.rows;
}

//grava o aparelho. O mesmo aparelho inscrito de novo só troca as chaves.
async function salvarInscricaoRepository(db, idUsuario, inscricao) {

    //executa a consulta SQL
    const resultado = await db.query(`
        INSERT INTO push_inscricao AS a
            (id_familia, id_usuario, endpoint, chave_p256dh, chave_auth, aparelho)
        VALUES
            (current_setting('app.current_familia_id', true)::uuid, $1, $2, $3, $4, $5)
        ON CONFLICT ON CONSTRAINT uq_push_usuario_endpoint DO UPDATE SET
            chave_p256dh = EXCLUDED.chave_p256dh,
            chave_auth = EXCLUDED.chave_auth,
            aparelho = EXCLUDED.aparelho
        RETURNING a.id_inscricao, a.aparelho, a.dt_cadastro`,
        [idUsuario, inscricao.endpoint, inscricao.chaveP256dh, inscricao.chaveAuth, inscricao.aparelho]
    );

    //retorna o aparelho gravado
    return resultado.rows[0];
}

//apaga um aparelho do usuário pelo endpoint
async function apagarInscricaoRepository(db, idUsuario, endpoint) {

    //executa a consulta SQL
    const resultado = await db.query(`
        DELETE FROM push_inscricao a
        WHERE a.id_usuario = $1
        AND a.endpoint = $2
        AND a.id_familia = current_setting('app.current_familia_id', true)::uuid`,
        [idUsuario, endpoint]
    );

    //retorna quantos foram apagados
    return resultado.rowCount;
}
//#endregion

//#region => Query do número no ícone do app
//pendentes da fatura atual da família do contexto (cartão principal, fatura mais recente)
async function contarPendentesRepository(db) {

    //executa a função do banco (respeita o RLS: só conta a família do contexto)
    const resultado = await db.query(`
        SELECT fn_contar_pendentes_fatura_atual(current_setting('app.current_familia_id', true)::uuid) AS pendentes`
    );

    //retorna o número
    return resultado.rows[0].pendentes;
}
//#endregion

//#region => Queries do agendador (sem usuário logado, só funções SECURITY DEFINER)
//reserva e devolve os envios da hora (o banco usa o próprio relógio em America/Sao_Paulo)
async function reservarEnviosRepository(pool) {

    //executa a função do banco
    const resultado = await pool.query(`
        SELECT
            a.usuario_id,
            a.periodo_envio,
            a.push_endpoint,
            a.push_p256dh,
            a.push_auth,
            a.pendentes
        FROM fn_lembrete_reservar_envios() a`
    );

    //retorna um item por aparelho que deve receber o lembrete (com os pendentes da família, para o número no ícone)
    return resultado.rows;
}

//apaga a inscrição que o serviço de push disse que não existe mais
async function removerInscricaoExpiradaRepository(pool, endpoint) {

    //executa a função do banco
    const resultado = await pool.query(`SELECT fn_push_remover($1) AS apagados`, [endpoint]);

    //retorna quantos foram apagados
    return resultado.rows[0].apagados;
}
//#endregion

//#region => exportação das funções
export {
    buscarConfigRepository,
    salvarConfigRepository,
    listarInscricoesRepository,
    salvarInscricaoRepository,
    apagarInscricaoRepository,
    contarPendentesRepository,
    reservarEnviosRepository,
    removerInscricaoExpiradaRepository
}
//#endregion
