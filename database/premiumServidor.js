const { mysqlPool } = require("./database.js");

// =====================================================
// 💎 PREMIUM DE SERVIDOR
// =====================================================
// Um servidor com Premium ativo dá bônus para TODOS os membros
// dele: mais moedas no /trabalhar e mais XP nas mensagens.
// Quem paga é um admin do servidor, com as moedas dele.

// ⚙️ CONFIGURAÇÕES (troque aqui)
const PRECO_PREMIUM_SERVIDOR = 200000; // moedas
const DIAS_PREMIUM_SERVIDOR = 30;
const BONUS_MOEDAS_SERVIDOR = 0.2;     // +20% no /trabalhar

const MS_POR_DIA = 24 * 60 * 60 * 1000;

let tabelaPronta = null;

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS premium_servidores (
                guild_id VARCHAR(30) PRIMARY KEY,
                expira_em BIGINT NOT NULL,
                atualizado_em BIGINT NOT NULL
            )
        `).catch(erro => {
            tabelaPronta = null;
            throw erro;
        });
    }

    return tabelaPronta;
}

// Cache curto: o XP consulta isto a cada mensagem
const CACHE_MS = 60 * 1000;
const cache = new Map();

async function getPremiumServidor(guildId) {
    if (!guildId) return { ativo: false, expiraEm: 0 };

    const agora = Date.now();
    const guardado = cache.get(guildId);

    if (guardado && agora - guardado.em < CACHE_MS) {
        return { ativo: guardado.expiraEm > agora, expiraEm: guardado.expiraEm };
    }

    await prepararTabela();

    const [linhas] = await mysqlPool.query(
        "SELECT expira_em FROM premium_servidores WHERE guild_id = ?",
        [guildId]
    );

    const expiraEm = linhas[0] ? Number(linhas[0].expira_em) : 0;

    cache.set(guildId, { expiraEm, em: agora });

    if (cache.size > 2000) cache.clear();

    return { ativo: expiraEm > agora, expiraEm };
}

async function somarDias(executor, guildId, dias) {
    const agora = Date.now();
    const adicional = dias * MS_POR_DIA;

    await executor.query(
        `INSERT INTO premium_servidores (guild_id, expira_em, atualizado_em)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
            expira_em = GREATEST(expira_em, ?) + ?,
            atualizado_em = ?`,
        [guildId, agora + adicional, agora, agora, adicional, agora]
    );

    const [linhas] = await executor.query(
        "SELECT expira_em FROM premium_servidores WHERE guild_id = ?",
        [guildId]
    );

    return Number(linhas[0].expira_em);
}

// Compra: cobra do saldo de quem paga e soma os dias, tudo numa transação.
async function comprarPremiumServidor(guildId, userId, preco = PRECO_PREMIUM_SERVIDOR, dias = DIAS_PREMIUM_SERVIDOR) {
    await prepararTabela();

    const conexao = await mysqlPool.getConnection();

    try {
        await conexao.beginTransaction();

        await conexao.query("INSERT IGNORE INTO usuarios (id, saldo) VALUES (?, 0)", [userId]);

        const [cobranca] = await conexao.query(
            `UPDATE usuarios
             SET saldo = COALESCE(saldo, 0) - ?
             WHERE id = ? AND COALESCE(saldo, 0) >= ?`,
            [preco, userId, preco]
        );

        if (cobranca.affectedRows === 0) {
            await conexao.rollback();

            return { ok: false, motivo: "saldo" };
        }

        const expiraEm = await somarDias(conexao, guildId, dias);

        const [saldo] = await conexao.query(
            "SELECT COALESCE(saldo, 0) AS saldo FROM usuarios WHERE id = ?",
            [userId]
        );

        await conexao.commit();

        cache.delete(guildId);

        return { ok: true, expiraEm, saldoNovo: Number(saldo[0].saldo) };
    } catch (erro) {
        try { await conexao.rollback(); } catch { /* ignora */ }

        throw erro;
    } finally {
        conexao.release();
    }
}

// Só para o dono do bot (se um dia quiser dar de presente)
async function darPremiumServidor(guildId, dias) {
    await prepararTabela();

    const expiraEm = await somarDias(mysqlPool, guildId, dias);

    cache.delete(guildId);

    return expiraEm;
}

async function saldoDe(userId) {
    const [linhas] = await mysqlPool.query("SELECT COALESCE(saldo, 0) AS saldo FROM usuarios WHERE id = ?", [userId]);

    return linhas[0] ? Number(linhas[0].saldo) : 0;
}

// Tira o Premium de um servidor (usado pela área do dono no site)
async function removerPremiumServidor(guildId) {
    await prepararTabela();

    await mysqlPool.query("DELETE FROM premium_servidores WHERE guild_id = ?", [guildId]);

    cache.delete(guildId);
}

module.exports = {
    removerPremiumServidor,
    PRECO_PREMIUM_SERVIDOR,
    DIAS_PREMIUM_SERVIDOR,
    BONUS_MOEDAS_SERVIDOR,
    getPremiumServidor,
    comprarPremiumServidor,
    darPremiumServidor,
    saldoDe
};
