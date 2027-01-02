// =====================================================
// ⭐ REPUTAÇÃO
// =====================================================
// Cada pessoa pode dar 1 ponto de reputação por dia (dia de Brasília) para outra pessoa.
// Vale em todos os servidores.

const { mysqlPool } = require("./database/database.js");

let pronta = null;

function preparar() {
    if (!pronta) {
        pronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS reputacao_dados (
                user_id VARCHAR(30) NOT NULL PRIMARY KEY,
                total INT NOT NULL DEFAULT 0,
                ultimo_dia_dado INT NOT NULL DEFAULT 0
            )
        `).catch(e => { pronta = null; throw e; });
    }

    return pronta;
}

// número do dia no horário de Brasília
function diaBR(agora = Date.now()) {
    return Math.floor((agora - 3 * 3600 * 1000) / 86400000);
}

async function dar(de, para, agora = Date.now()) {
    if (de === para) return { erro: "Você não pode dar reputação para si mesmo." };

    await preparar();

    const hoje = diaBR(agora);

    await mysqlPool.query("INSERT IGNORE INTO reputacao_dados (user_id) VALUES (?)", [de]);

    // só deixa dar se ainda não deu hoje (atômico)
    const [r] = await mysqlPool.query(
        "UPDATE reputacao_dados SET ultimo_dia_dado = ? WHERE user_id = ? AND ultimo_dia_dado < ?", [hoje, de, hoje]);

    if (!r.affectedRows) {
        const volta = Math.floor(((hoje + 1) * 86400000 + 3 * 3600 * 1000) / 1000);

        return { erro: `Você já deu a reputação de hoje. Volte <t:${volta}:R>.` };
    }

    await mysqlPool.query(
        "INSERT INTO reputacao_dados (user_id, total) VALUES (?, 1) ON DUPLICATE KEY UPDATE total = total + 1", [para]);

    const [[linha]] = await mysqlPool.query("SELECT total FROM reputacao_dados WHERE user_id = ?", [para]);

    return { total: Number(linha?.total || 1) };
}

async function ver(id) {
    await preparar();

    const [[linha]] = await mysqlPool.query("SELECT total FROM reputacao_dados WHERE user_id = ?", [id]);

    return Number(linha?.total || 0);
}

async function ranking(limite = 10) {
    await preparar();

    const [linhas] = await mysqlPool.query(
        "SELECT user_id, total FROM reputacao_dados WHERE total > 0 ORDER BY total DESC LIMIT ?", [limite]);

    return linhas.map(l => ({ id: l.user_id, total: Number(l.total) }));
}

module.exports = { dar, ver, ranking, diaBR };
