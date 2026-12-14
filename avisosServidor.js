// =====================================================
// 📢 CANAL DOS AVISOS DO BOT (escolhido pelo servidor)
// =====================================================
// Os avisos do dono do bot vão para este canal. Se o servidor
// não escolheu nenhum, o bot usa o canal de sistema ou o primeiro
// canal onde consegue escrever.

const { mysqlPool } = require("./database/database.js");

let tabelaPronta = null;

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS canal_avisos_servidor (
                guild_id VARCHAR(30) PRIMARY KEY,
                canal_id VARCHAR(30) NOT NULL
            )
        `).catch(e => { tabelaPronta = null; throw e; });
    }

    return tabelaPronta;
}

async function obter(guildId) {
    await prepararTabela();

    const [linhas] = await mysqlPool.query(
        "SELECT canal_id FROM canal_avisos_servidor WHERE guild_id = ?",
        [guildId]
    );

    return linhas[0]?.canal_id || null;
}

async function definir(guildId, canalId) {
    await prepararTabela();

    if (!canalId) {
        await mysqlPool.query("DELETE FROM canal_avisos_servidor WHERE guild_id = ?", [guildId]);

        return;
    }

    await mysqlPool.query(
        "REPLACE INTO canal_avisos_servidor (guild_id, canal_id) VALUES (?, ?)",
        [guildId, canalId]
    );
}

module.exports = { obter, definir };
