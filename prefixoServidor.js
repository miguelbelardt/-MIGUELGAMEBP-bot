// =====================================================
// ⌨️ PREFIXO DO SERVIDOR (Premium)
// =====================================================
// O prefixo padrão é o ' . Servidores com Premium podem escolher o
// seu. Se o Premium acabar, o servidor volta para o padrão sozinho
// (o prefixo escolhido fica guardado e volta se ele renovar).

const { mysqlPool } = require("./database/database.js");
const { getPremiumServidor } = require("./database/premiumServidor.js");

const PADRAO = "'";
const CACHE_MS = 60 * 1000;
const VALIDO = /^[^\s@#<>:`\\]{1,3}$/u;

const cache = new Map(); // guildId -> { valor, ate }
let tabelaPronta = null;

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS prefixo_servidor (
                guild_id VARCHAR(30) PRIMARY KEY,
                prefixo VARCHAR(8) NOT NULL
            )
        `).catch(e => { tabelaPronta = null; throw e; });
    }

    return tabelaPronta;
}

async function salvoDe(guildId) {
    const guardado = cache.get(guildId);

    if (guardado && guardado.ate > Date.now()) return guardado.valor;

    await prepararTabela();

    const [linhas] = await mysqlPool.query("SELECT prefixo FROM prefixo_servidor WHERE guild_id = ?", [guildId]);
    const valor = linhas[0]?.prefixo || null;

    cache.set(guildId, { valor, ate: Date.now() + CACHE_MS });

    return valor;
}

// Prefixo que vale agora neste servidor
async function efetivo(guildId) {
    if (!guildId) return PADRAO;

    try {
        const salvo = await salvoDe(guildId);

        if (!salvo) return PADRAO;

        const premium = await getPremiumServidor(guildId);

        return premium.ativo ? salvo : PADRAO;
    } catch {
        return PADRAO;
    }
}

async function ler(guildId) {
    const [salvo, premium] = await Promise.all([salvoDe(guildId), getPremiumServidor(guildId)]);

    return {
        padrao: PADRAO,
        salvo: salvo || "",
        efetivo: salvo && premium.ativo ? salvo : PADRAO,
        premium: !!premium.ativo
    };
}

async function definir(guildId, prefixo) {
    const premium = await getPremiumServidor(guildId);

    if (!premium.ativo) return { erro: "Só servidores com Premium podem mudar o prefixo." };

    const novo = String(prefixo ?? "").trim();

    await prepararTabela();

    if (!novo || novo === PADRAO) {
        await mysqlPool.query("DELETE FROM prefixo_servidor WHERE guild_id = ?", [guildId]);
    } else {
        if (!VALIDO.test(novo)) return { erro: "O prefixo precisa ter de 1 a 3 caracteres, sem espaços, e não pode ter @ # < > : ` ou \\." };

        await mysqlPool.query("REPLACE INTO prefixo_servidor (guild_id, prefixo) VALUES (?, ?)", [guildId, novo]);
    }

    cache.delete(guildId);

    return { ok: true };
}

module.exports = { PADRAO, efetivo, ler, definir };
