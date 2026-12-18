// ========================================
// REPOSITORY: FACE ID (PASSKEYS)
// ========================================
// Tabela usuario_passkey (migration 010): uma chave pública por aparelho com Face ID.
// Todas as funções recebem `db` = req.db (RLS por família) e filtram pelo usuário logado.
// O login e o desbloqueio (sem contexto de família) usam as funções fn_login_* do login.repositories.js.
// Regra: SQL 100% literal e parametrizado ($1, $2). Nada de concatenar string na query.

//#region => Query para listar os Face ID do usuário
async function listarPasskeysRepository(db, idUsuario) {

    //executa a consulta SQL, o mais novo primeiro
    const resultado = await db.query(`
        SELECT
            a.id_passkey,
            a.credencial_id,
            a.transportes,
            a.aparelho,
            a.dt_cadastro,
            a.dt_ultimo_uso
        FROM usuario_passkey a
        WHERE a.id_usuario = $1
        AND a.id_familia = current_setting('app.current_familia_id', true)::uuid
        ORDER BY a.dt_cadastro DESC`,
        [idUsuario]
    );

    //retorna a lista
    return resultado.rows;
}
//#endregion

//#region => Query para cadastrar um Face ID
async function cadastrarPasskeyRepository(db, idUsuario, passkey) {

    //executa a consulta SQL
    const resultado = await db.query(`
        INSERT INTO usuario_passkey
            (id_familia, id_usuario, credencial_id, chave_publica, contador, transportes, aparelho)
        VALUES
            (current_setting('app.current_familia_id', true)::uuid, $1, $2, $3, $4, $5, $6)
        RETURNING id_passkey, aparelho, dt_cadastro, dt_ultimo_uso`,
        [idUsuario, passkey.credencialId, passkey.chavePublica, passkey.contador, passkey.transportes, passkey.aparelho]
    );

    //retorna o Face ID cadastrado
    return resultado.rows[0];
}
//#endregion

//#region => Query para remover um Face ID
async function removerPasskeyRepository(db, idUsuario, idPasskey) {

    //executa a consulta SQL (só apaga se for do próprio usuário)
    const resultado = await db.query(`
        DELETE FROM usuario_passkey a
        WHERE a.id_passkey = $1
        AND a.id_usuario = $2
        AND a.id_familia = current_setting('app.current_familia_id', true)::uuid`,
        [idPasskey, idUsuario]
    );

    //retorna quantos foram apagados
    return resultado.rowCount;
}
//#endregion

//#region => exportação das funções
export {
    listarPasskeysRepository,
    cadastrarPasskeyRepository,
    removerPasskeyRepository
}
//#endregion
