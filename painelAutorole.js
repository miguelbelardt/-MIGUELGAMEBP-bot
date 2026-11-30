// =====================================================
// 🤖 AUTOROLE NO PAINEL
// =====================================================

const { PermissionFlagsBits } = require("discord.js");

const { mysqlPool } = require("./database/database.js");
const ar = require("./autorole.js");

async function ler(guild) {
    const config = await ar.carregarConfig(guild.id);
    const eu = guild.members.me;

    return {
        max: ar.MAX_CARGOS,
        ativo: config.ativo,
        membros: config.membros.filter(id => guild.roles.cache.has(id)),
        bots: config.bots.filter(id => guild.roles.cache.has(id)),
        podeGerenciarCargos: !!eu?.permissions.has(PermissionFlagsBits.ManageRoles),
        cargos: [...guild.roles.cache.values()]
            .filter(r => r.id !== guild.id && !r.managed)
            .sort((a, b) => b.position - a.position)
            .map(r => ({ id: r.id, nome: r.name, gerenciavel: !!eu && r.position < eu.roles.highest.position }))
    };
}

function validarLista(guild, lista, nome) {
    if (!Array.isArray(lista)) return { erro: `Lista de cargos inválida (${nome}).` };
    if (lista.length > ar.MAX_CARGOS) return { erro: `O máximo é ${ar.MAX_CARGOS} cargos em "${nome}".` };

    const eu = guild.members.me;
    const vistos = new Set();

    for (const id of lista) {
        if (typeof id !== "string" || !/^\d{15,25}$/.test(id)) return { erro: "Cargo inválido." };
        if (vistos.has(id)) return { erro: "Há um cargo repetido na lista." };

        vistos.add(id);

        const cargo = guild.roles.cache.get(id);

        if (!cargo || cargo.id === guild.id) return { erro: "Um dos cargos não existe mais no servidor." };
        if (cargo.managed) return { erro: `O cargo “${cargo.name}” é gerenciado por uma integração e não pode ser dado pelo bot.` };
        if (!eu || cargo.position >= eu.roles.highest.position) return { erro: `Não consigo dar o cargo “${cargo.name}”: ele está acima (ou no mesmo nível) do meu maior cargo. Suba o meu cargo na lista de cargos do servidor.` };
    }

    return { lista: [...vistos] };
}

async function salvar(guild, corpo) {
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return { erro: "Dados inválidos." };

    for (const k of Object.keys(corpo)) {
        if (!["ativo", "membros", "bots"].includes(k)) return { erro: `Opção desconhecida: ${String(k).slice(0, 40)}` };
    }

    if ("ativo" in corpo && typeof corpo.ativo !== "boolean") return { erro: "Opção inválida." };

    const atual = await ar.carregarConfig(guild.id);
    let { membros, bots } = atual;
    let ativo = atual.ativo;

    if ("membros" in corpo) {
        const r = validarLista(guild, corpo.membros, "membros");

        if (r.erro) return r;

        membros = r.lista;
    }

    if ("bots" in corpo) {
        const r = validarLista(guild, corpo.bots, "bots");

        if (r.erro) return r;

        bots = r.lista;
    }

    if ("ativo" in corpo) {
        ativo = corpo.ativo;

        if (ativo && !guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
            return { erro: "Eu preciso da permissão “Gerenciar Cargos” no servidor para dar cargos automáticos." };
        }

        if (ativo && !membros.length && !bots.length) return { erro: "Escolha pelo menos um cargo antes de ligar o autorole." };
    }

    await ar.prepararTabela();

    await mysqlPool.query(
        `INSERT INTO autorole_config (guild_id, ativo, cargos_membros, cargos_bots, atualizado_em)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE ativo = VALUES(ativo), cargos_membros = VALUES(cargos_membros),
            cargos_bots = VALUES(cargos_bots), atualizado_em = VALUES(atualizado_em)`,
        [guild.id, ativo ? 1 : 0, JSON.stringify(membros), JSON.stringify(bots), Date.now()]
    );

    return { ok: true };
}

module.exports = { ler, salvar };
