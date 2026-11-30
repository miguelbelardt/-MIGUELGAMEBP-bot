// =====================================================
// 🤖 AUTOROLE (cargos automáticos para quem entra)
// =====================================================
// Configurado pelo painel do site (painelAutorole.js).
// Dá os cargos escolhidos para quem entra no servidor — um grupo de cargos
// para membros e outro para bots. Se o servidor usa a "Triagem de membros"
// do Discord, os cargos só são dados depois que a pessoa aceita as regras.

const { Events, PermissionFlagsBits } = require("discord.js");

const { mysqlPool } = require("./database/database.js");

const MAX_CARGOS = 5;

let tabelaPronta = false;

async function prepararTabela() {
    if (tabelaPronta) return;

    await mysqlPool.query(`
        CREATE TABLE IF NOT EXISTS autorole_config (
            guild_id VARCHAR(25) PRIMARY KEY,
            ativo TINYINT(1) NOT NULL DEFAULT 0,
            cargos_membros TEXT NULL,
            cargos_bots TEXT NULL,
            atualizado_em BIGINT NOT NULL DEFAULT 0
        )
    `);

    tabelaPronta = true;
}

function lerLista(texto) {
    try {
        const lista = JSON.parse(texto || "[]");

        return Array.isArray(lista) ? lista.filter(id => /^\d{15,25}$/.test(String(id))).map(String) : [];
    } catch {
        return [];
    }
}

async function carregarConfig(guildId) {
    await prepararTabela();

    const [linhas] = await mysqlPool.query("SELECT * FROM autorole_config WHERE guild_id = ?", [String(guildId)]);
    const l = linhas[0];

    return {
        ativo: !!Number(l?.ativo),
        membros: lerLista(l?.cargos_membros),
        bots: lerLista(l?.cargos_bots)
    };
}

// Devolve só os cargos que o bot realmente consegue dar
function cargosValidos(guild, ids) {
    const eu = guild.members.me;

    if (!eu?.permissions.has(PermissionFlagsBits.ManageRoles)) return [];

    return ids.filter(id => {
        const cargo = guild.roles.cache.get(id);

        return cargo && cargo.id !== guild.id && !cargo.managed && cargo.position < eu.roles.highest.position;
    });
}

async function darCargos(membro) {
    try {
        // Triagem de membros: espera a pessoa aceitar as regras
        if (membro.pending) return;

        const config = await carregarConfig(membro.guild.id);

        if (!config.ativo) return;

        const ids = cargosValidos(membro.guild, membro.user.bot ? config.bots : config.membros)
            .filter(id => !membro.roles.cache.has(id));

        if (!ids.length) return;

        await membro.roles.add(ids, "Autorole");
    } catch (erro) {
        console.warn("⚠️ Autorole: não consegui dar os cargos:", erro?.message || erro);
    }
}

function iniciar(client) {
    client.on(Events.GuildMemberAdd, membro => {
        darCargos(membro);
    });

    // quem estava na triagem e acabou de aceitar as regras
    client.on(Events.GuildMemberUpdate, (antes, depois) => {
        if (antes.pending === true && depois.pending === false) darCargos(depois);
    });
}

module.exports = { iniciar, MAX_CARGOS, prepararTabela, carregarConfig, cargosValidos };
