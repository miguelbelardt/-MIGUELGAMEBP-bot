// =====================================================
// 🧩 CONFIGURAÇÃO DOS MÓDULOS (automod, aniversários, starboard…)
// =====================================================
// Guarda a configuração de cada módulo por servidor, em JSON, numa única tabela.
// O site monta o formulário a partir do "esquema" de cada módulo (painelModulos.js).

const { mysqlPool } = require("./database/database.js");

const VALIDADE_CACHE_MS = 60 * 1000;

let tabelaPronta = null;
const cache = new Map();

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS config_modulos (
                guild_id VARCHAR(30) NOT NULL,
                modulo VARCHAR(30) NOT NULL,
                dados MEDIUMTEXT NOT NULL,
                PRIMARY KEY (guild_id, modulo)
            )
        `).catch(erro => {
            tabelaPronta = null;
            throw erro;
        });
    }

    return tabelaPronta;
}

function padraoDoEsquema(esquema) {
    const padrao = {};

    for (const campo of esquema) {
        padrao[campo.chave] =
            campo.padrao !== undefined
                ? campo.padrao
                : ({ bool: false, numero: 0, texto: "", select: "", canal: "", cargo: "", cargos: [], canais: [], lista: [] })[campo.tipo];
    }

    return padrao;
}

// Lê a configuração (sempre completa: o que faltar vem do padrão).
async function ler(guildId, modulo, padrao) {
    const chave = `${guildId}:${modulo}`;
    const guardado = cache.get(chave);

    if (guardado && Date.now() - guardado.em < VALIDADE_CACHE_MS) {
        return { ...padrao, ...guardado.dados };
    }

    await prepararTabela();

    const [linhas] = await mysqlPool.query(
        "SELECT dados FROM config_modulos WHERE guild_id = ? AND modulo = ?",
        [String(guildId), modulo]
    );

    let dados = {};

    try {
        dados = linhas[0] ? JSON.parse(linhas[0].dados) : {};
    } catch { }

    cache.set(chave, { em: Date.now(), dados });

    return { ...padrao, ...dados };
}

async function salvar(guildId, modulo, dados) {
    await prepararTabela();

    await mysqlPool.query(
        `INSERT INTO config_modulos (guild_id, modulo, dados) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE dados = VALUES(dados)`,
        [String(guildId), modulo, JSON.stringify(dados)]
    );

    cache.set(`${guildId}:${modulo}`, { em: Date.now(), dados });
}

// Atualiza só algumas chaves (usado pelos próprios módulos, ex.: "último dia avisado").
async function mesclar(guildId, modulo, padrao, parte) {
    const atual = await ler(guildId, modulo, padrao);

    await salvar(guildId, modulo, { ...atual, ...parte });
}

module.exports = { ler, salvar, mesclar, padraoDoEsquema, prepararTabela };
