// =====================================================
// 🛍️ LOJA DO SERVIDOR
// =====================================================
// Cada servidor cria seus próprios itens pelo site. Pagos com as mesmas moedas do /atm.
//   tipo "cargo": o bot dá o cargo ao comprar (1 por pessoa)
//   tipo "item" : a compra fica registrada e a staff é avisada no canal de pedidos

const { PermissionFlagsBits } = require("discord.js");
const { mysqlPool } = require("./database/database.js");

const MAX_ITENS = 25;               // limite do menu de seleção do Discord
const PRECO_MAX = 100000000;
const PERIGOSAS = [
    ["Administrator", PermissionFlagsBits.Administrator], ["Gerenciar servidor", PermissionFlagsBits.ManageGuild],
    ["Gerenciar cargos", PermissionFlagsBits.ManageRoles], ["Gerenciar canais", PermissionFlagsBits.ManageChannels],
    ["Banir membros", PermissionFlagsBits.BanMembers], ["Expulsar membros", PermissionFlagsBits.KickMembers],
    ["Gerenciar webhooks", PermissionFlagsBits.ManageWebhooks], ["Mencionar @everyone", PermissionFlagsBits.MentionEveryone]
];

let pronto = false;

// primeira linha de uma consulta (ou undefined)
async function um(conexao, sql, params) {
    const [rows] = await conexao.query(sql, params);

    return rows[0];
}


async function preparar() {
    if (pronto) return;

    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS loja_servidor (
        id INT AUTO_INCREMENT PRIMARY KEY,
        guild_id VARCHAR(25) NOT NULL,
        nome VARCHAR(60) NOT NULL,
        descricao VARCHAR(200) NOT NULL DEFAULT '',
        preco INT NOT NULL,
        tipo VARCHAR(10) NOT NULL,
        cargo_id VARCHAR(25) NULL,
        estoque INT NULL,
        vendidos INT NOT NULL DEFAULT 0,
        ativo TINYINT NOT NULL DEFAULT 1,
        INDEX (guild_id)
    )`);

    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS loja_servidor_compras (
        id INT AUTO_INCREMENT PRIMARY KEY,
        guild_id VARCHAR(25) NOT NULL,
        item_id INT NOT NULL,
        user_id VARCHAR(25) NOT NULL,
        preco INT NOT NULL,
        em BIGINT NOT NULL,
        INDEX (guild_id, user_id)
    )`);

    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS loja_servidor_config (
        guild_id VARCHAR(25) PRIMARY KEY,
        canal_pedidos VARCHAR(25) NULL
    )`);

    pronto = true;
}

// ---------- validação ----------

function cargoUsavel(guild, cargoId) {
    const cargo = guild.roles.cache.get(String(cargoId || ""));
    const eu = guild.members.me;

    if (!cargo || cargo.id === guild.id || cargo.managed) return { erro: "Cargo inválido." };
    if (!eu?.permissions.has(PermissionFlagsBits.ManageRoles)) return { erro: "O bot precisa da permissão Gerenciar cargos." };
    if (cargo.position >= eu.roles.highest.position) return { erro: "Esse cargo está acima do cargo do bot. Suba o cargo do bot nas configurações do servidor." };

    const ruim = PERIGOSAS.find(([, bit]) => cargo.permissions.has(bit));

    if (ruim) return { erro: `Por segurança não dá para vender um cargo com a permissão “${ruim[0]}”.` };

    return { cargo };
}

function limpar(guild, corpo, atual = null) {
    const nome = String(corpo?.nome ?? atual?.nome ?? "").trim().slice(0, 60);
    const descricao = String(corpo?.descricao ?? atual?.descricao ?? "").trim().slice(0, 200);
    const preco = Math.floor(Number(corpo?.preco ?? atual?.preco));
    const tipo = String(corpo?.tipo ?? atual?.tipo ?? "");

    if (!nome) return { erro: "Dê um nome ao item." };
    if (!Number.isInteger(preco) || preco < 1 || preco > PRECO_MAX) return { erro: `O preço deve ficar entre 1 e ${PRECO_MAX.toLocaleString("pt-BR")}.` };
    if (!["cargo", "item"].includes(tipo)) return { erro: "Tipo inválido." };

    let cargoId = null;

    if (tipo === "cargo") {
        const r = cargoUsavel(guild, corpo?.cargo_id ?? atual?.cargo_id);

        if (r.erro) return r;

        cargoId = r.cargo.id;
    }

    let estoque = null;
    const bruto = corpo?.estoque ?? (atual ? atual.estoque : null);

    if (bruto !== null && bruto !== "" && bruto !== undefined) {
        estoque = Math.floor(Number(bruto));

        if (!Number.isInteger(estoque) || estoque < 1 || estoque > 1000000) return { erro: "Estoque inválido (deixe vazio para ilimitado)." };
    }

    return { valores: { nome, descricao, preco, tipo, cargoId, estoque } };
}

// ---------- itens (site) ----------

async function itens(guildId, somenteAtivos = false) {
    await preparar();

    const [rows] = await mysqlPool.query(
        `SELECT * FROM loja_servidor WHERE guild_id = ? ${somenteAtivos ? "AND ativo = 1" : ""} ORDER BY id ASC`, [guildId]);

    return rows.map(r => ({ ...r, preco: Number(r.preco), ativo: !!Number(r.ativo) }));
}

async function ler(guild, canaisDeTexto) {
    const lista = await itens(guild.id);
    const cfg = await um(mysqlPool, "SELECT canal_pedidos FROM loja_servidor_config WHERE guild_id = ?", [guild.id]);
    const eu = guild.members.me;

    return {
        max: MAX_ITENS,
        itens: lista.map(i => ({ ...i, cargo_nome: i.cargo_id ? guild.roles.cache.get(i.cargo_id)?.name || null : null })),
        canal_pedidos: cfg?.canal_pedidos || "",
        cargos: [...guild.roles.cache.values()]
            .filter(c => c.id !== guild.id && !c.managed && eu && c.position < eu.roles.highest.position && !PERIGOSAS.some(([, b]) => c.permissions.has(b)))
            .sort((a, b) => b.position - a.position)
            .map(c => ({ id: c.id, nome: c.name })),
        canais: canaisDeTexto
    };
}

async function criar(guild, corpo) {
    await preparar();

    const total = (await itens(guild.id)).length;

    if (total >= MAX_ITENS) return { erro: `Limite de ${MAX_ITENS} itens por servidor.` };

    const r = limpar(guild, corpo);

    if (r.erro) return r;

    const v = r.valores;

    await mysqlPool.query(
        "INSERT INTO loja_servidor (guild_id, nome, descricao, preco, tipo, cargo_id, estoque) VALUES (?,?,?,?,?,?,?)",
        [guild.id, v.nome, v.descricao, v.preco, v.tipo, v.cargoId, v.estoque]);

    return { ok: true };
}

async function editar(guild, id, corpo) {
    await preparar();

    const atual = await um(mysqlPool, "SELECT * FROM loja_servidor WHERE id = ? AND guild_id = ?", [Number(id), guild.id]);

    if (!atual) return { erro: "Item não encontrado." };

    const r = limpar(guild, { ...corpo, tipo: atual.tipo }, atual);

    if (r.erro) return r;

    const v = r.valores;
    const ativo = corpo?.ativo === undefined ? atual.ativo : (corpo.ativo ? 1 : 0);

    await mysqlPool.query(
        "UPDATE loja_servidor SET nome=?, descricao=?, preco=?, cargo_id=?, estoque=?, ativo=? WHERE id=? AND guild_id=?",
        [v.nome, v.descricao, v.preco, v.cargoId, v.estoque, ativo, atual.id, guild.id]);

    return { ok: true };
}

async function remover(guild, id) {
    await preparar();

    const [r] = await mysqlPool.query("DELETE FROM loja_servidor WHERE id = ? AND guild_id = ?", [Number(id), guild.id]);

    return r.affectedRows ? { ok: true } : { erro: "Item não encontrado." };
}

async function salvarConfig(guild, corpo, canaisValidos) {
    await preparar();

    const canal = String(corpo?.canal_pedidos || "");

    if (canal && !canaisValidos.some(c => c.id === canal)) return { erro: "Canal inválido." };

    await mysqlPool.query(
        "INSERT INTO loja_servidor_config (guild_id, canal_pedidos) VALUES (?,?) ON DUPLICATE KEY UPDATE canal_pedidos = VALUES(canal_pedidos)",
        [guild.id, canal || null]);

    return { ok: true };
}

// ---------- compra ----------

async function comprar(guild, usuario, itemId) {
    await preparar();

    const economia = require("./economia.js");
    const membro = await guild.members.fetch(usuario.id).catch(() => null);

    if (!membro) return { erro: "Não achei você no servidor." };

    const r = await economia.comTransacao(async con => {
        const item = await um(con, "SELECT * FROM loja_servidor WHERE id = ? AND guild_id = ? FOR UPDATE", [Number(itemId), guild.id]);

        if (!item || !Number(item.ativo)) return { desfazer: true, erro: "Esse item não está mais à venda." };

        if (item.tipo === "cargo") {
            if (membro.roles.cache.has(item.cargo_id)) return { desfazer: true, erro: "Você já tem esse cargo." };

            const u = cargoUsavel(guild, item.cargo_id);

            if (u.erro) return { desfazer: true, erro: "Esse item está indisponível no momento (o dono do servidor precisa ajustar o cargo)." };
        }

        if (item.estoque !== null && Number(item.vendidos) >= Number(item.estoque)) return { desfazer: true, erro: "Esgotado! 😢" };

        await con.query("INSERT IGNORE INTO usuarios (id, saldo, xp) VALUES (?, 0, 0)", [usuario.id]);

        const [cobr] = await con.query(
            "UPDATE usuarios SET saldo = COALESCE(saldo, 0) - ? WHERE id = ? AND COALESCE(saldo, 0) >= ?",
            [item.preco, usuario.id, item.preco]);

        if (!cobr.affectedRows) return { desfazer: true, erro: `Saldo insuficiente. Esse item custa **${Number(item.preco).toLocaleString("pt-BR")}** moedas.` };

        await con.query("UPDATE loja_servidor SET vendidos = vendidos + 1 WHERE id = ?", [item.id]);

        const [ins] = await con.query(
            "INSERT INTO loja_servidor_compras (guild_id, item_id, user_id, preco, em) VALUES (?,?,?,?,?)",
            [guild.id, item.id, usuario.id, item.preco, Date.now()]);

        const s = await um(con, "SELECT COALESCE(saldo,0) AS saldo FROM usuarios WHERE id = ?", [usuario.id]);

        return { ok: true, item, compraId: ins.insertId, saldo: Number(s.saldo) };
    });

    if (!r.ok) return { erro: r.erro || "Não foi possível comprar." };

    // entrega
    try {
        if (r.item.tipo === "cargo") {
            await membro.roles.add(r.item.cargo_id, "Compra na loja do servidor");
        } else {
            await avisarStaff(guild, usuario, r.item);
        }
    } catch (e) {
        await estornar(guild.id, usuario.id, r).catch(() => { });

        return { erro: "Não consegui entregar o item, então devolvi suas moedas. Avise a staff." };
    }

    return { ok: true, item: r.item, saldo: r.saldo };
}

async function estornar(guildId, userId, r) {
    const economia = require("./economia.js");

    await economia.comTransacao(async con => {
        await con.query("UPDATE usuarios SET saldo = COALESCE(saldo,0) + ? WHERE id = ?", [r.item.preco, userId]);
        await con.query("UPDATE loja_servidor SET vendidos = GREATEST(vendidos - 1, 0) WHERE id = ?", [r.item.id]);
        await con.query("DELETE FROM loja_servidor_compras WHERE id = ?", [r.compraId]);
    });
}

async function avisarStaff(guild, usuario, item) {
    const cfg = await um(mysqlPool, "SELECT canal_pedidos FROM loja_servidor_config WHERE guild_id = ?", [guild.id]);

    if (!cfg?.canal_pedidos) return;

    const canal = guild.channels.cache.get(cfg.canal_pedidos);

    if (!canal?.isTextBased()) return;

    await canal.send({
        content: `🛍️ **${usuario.username}** (<@${usuario.id}>) comprou **${item.nome}** por ${Number(item.preco).toLocaleString("pt-BR")} moedas.`,
        allowedMentions: { parse: [] }
    });
}

async function minhasCompras(guildId, userId) {
    await preparar();

    const [rows] = await mysqlPool.query(
        `SELECT i.nome, COUNT(*) AS qtd FROM loja_servidor_compras c JOIN loja_servidor i ON i.id = c.item_id
         WHERE c.guild_id = ? AND c.user_id = ? GROUP BY i.id, i.nome ORDER BY qtd DESC`, [guildId, userId]);

    return rows.map(r => ({ nome: r.nome, qtd: Number(r.qtd) }));
}

module.exports = { MAX_ITENS, itens, ler, criar, editar, remover, salvarConfig, comprar, minhasCompras, _teste: { limpar, cargoUsavel } };
