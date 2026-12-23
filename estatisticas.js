// =====================================================
// 📈 ESTATÍSTICAS DO SERVIDOR (aba "Estatísticas" do site)
// =====================================================
// Guarda só CONTAGENS por dia (mensagens, entradas, saídas, canais, horas, pessoas).
// Nunca guarda o texto das mensagens. Dados com mais de 60 dias são apagados.

const { mysqlPool } = require("./database/database.js");

const RETENCAO_DIAS = 60;
let pronto = false;
let buffer = { dia: new Map(), canal: new Map(), hora: new Map(), usuario: new Map() };
let ultimaLimpeza = 0;

function diaBrasilia(agora = Date.now()) {
    return new Date(agora - 3 * 3600000).toISOString().slice(0, 10);
}

function horaBrasilia(agora = Date.now()) {
    return new Date(agora - 3 * 3600000).getUTCHours();
}

async function preparar() {
    if (pronto) return;

    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS est_dia (
        guild_id VARCHAR(25) NOT NULL, dia CHAR(10) NOT NULL,
        mensagens INT NOT NULL DEFAULT 0, entradas INT NOT NULL DEFAULT 0, saidas INT NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, dia))`);
    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS est_canal (
        guild_id VARCHAR(25) NOT NULL, dia CHAR(10) NOT NULL, canal_id VARCHAR(25) NOT NULL, qtd INT NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, dia, canal_id))`);
    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS est_hora (
        guild_id VARCHAR(25) NOT NULL, dia CHAR(10) NOT NULL, hora TINYINT NOT NULL, qtd INT NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, dia, hora))`);
    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS est_usuario (
        guild_id VARCHAR(25) NOT NULL, dia CHAR(10) NOT NULL, user_id VARCHAR(25) NOT NULL, qtd INT NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, dia, user_id))`);

    pronto = true;
}

function somar(mapa, chave, n = 1) {
    mapa.set(chave, (mapa.get(chave) || 0) + n);
}

// ---------- coleta ----------

function aoMensagem(message) {
    if (!message.guild || message.author?.bot || message.webhookId) return;

    const g = message.guild.id, dia = diaBrasilia();

    somar(buffer.dia, `${g}|${dia}|mensagens`);
    somar(buffer.canal, `${g}|${dia}|${message.channelId}`);
    somar(buffer.hora, `${g}|${dia}|${horaBrasilia()}`);
    somar(buffer.usuario, `${g}|${dia}|${message.author.id}`);
}

function aoEntrar(membro) {
    if (membro.guild) somar(buffer.dia, `${membro.guild.id}|${diaBrasilia()}|entradas`);
}

function aoSair(membro) {
    if (membro.guild) somar(buffer.dia, `${membro.guild.id}|${diaBrasilia()}|saidas`);
}

async function gravar() {
    const lote = buffer;
    const vazio = !Object.values(lote).some(m => m.size);

    if (vazio) return;

    buffer = { dia: new Map(), canal: new Map(), hora: new Map(), usuario: new Map() };

    try {
        await preparar();

        for (const [k, n] of lote.dia) {
            const [g, dia, campo] = k.split("|");

            // campo vem do código (nunca do usuário)
            await mysqlPool.query(
                `INSERT INTO est_dia (guild_id, dia, ${campo}) VALUES (?,?,?) ON DUPLICATE KEY UPDATE ${campo} = ${campo} + VALUES(${campo})`, [g, dia, n]);
        }

        for (const [k, n] of lote.canal) {
            const [g, dia, id] = k.split("|");

            await mysqlPool.query("INSERT INTO est_canal (guild_id, dia, canal_id, qtd) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE qtd = qtd + VALUES(qtd)", [g, dia, id, n]);
        }

        for (const [k, n] of lote.hora) {
            const [g, dia, h] = k.split("|");

            await mysqlPool.query("INSERT INTO est_hora (guild_id, dia, hora, qtd) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE qtd = qtd + VALUES(qtd)", [g, dia, Number(h), n]);
        }

        for (const [k, n] of lote.usuario) {
            const [g, dia, u] = k.split("|");

            await mysqlPool.query("INSERT INTO est_usuario (guild_id, dia, user_id, qtd) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE qtd = qtd + VALUES(qtd)", [g, dia, u, n]);
        }

        if (Date.now() - ultimaLimpeza > 6 * 3600000) {
            ultimaLimpeza = Date.now();

            const corte = diaBrasilia(Date.now() - RETENCAO_DIAS * 86400000);

            for (const t of ["est_dia", "est_canal", "est_hora", "est_usuario"]) {
                await mysqlPool.query(`DELETE FROM ${t} WHERE dia < ?`, [corte]);
            }
        }
    } catch (e) {
        // devolve ao buffer para tentar de novo
        for (const nome of Object.keys(lote)) for (const [k, n] of lote[nome]) somar(buffer[nome], k, n);

        console.error("❌ Erro ao gravar estatísticas:", e.message);
    }
}

function iniciar(client) {
    client.on("guildMemberAdd", aoEntrar);
    client.on("guildMemberRemove", aoSair);
    setInterval(() => gravar().catch(() => { }), 30000).unref?.();
}

// ---------- leitura (site) ----------

async function ler(guild, dias = 7) {
    dias = dias === 30 ? 30 : 7;

    await gravar();
    await preparar();

    const lista = [];

    for (let i = dias - 1; i >= 0; i--) lista.push(diaBrasilia(Date.now() - i * 86400000));

    const desde = lista[0];
    const g = guild.id;

    const [d] = await mysqlPool.query("SELECT dia, mensagens, entradas, saidas FROM est_dia WHERE guild_id = ? AND dia >= ?", [g, desde]);
    const [c] = await mysqlPool.query("SELECT canal_id, SUM(qtd) AS qtd FROM est_canal WHERE guild_id = ? AND dia >= ? GROUP BY canal_id ORDER BY qtd DESC LIMIT 8", [g, desde]);
    const [h] = await mysqlPool.query("SELECT hora, SUM(qtd) AS qtd FROM est_hora WHERE guild_id = ? AND dia >= ? GROUP BY hora", [g, desde]);
    const [u] = await mysqlPool.query("SELECT user_id, SUM(qtd) AS qtd FROM est_usuario WHERE guild_id = ? AND dia >= ? GROUP BY user_id ORDER BY qtd DESC LIMIT 8", [g, desde]);

    const porDia = new Map(d.map(r => [r.dia, r]));

    const serie = lista.map(dia => ({
        dia,
        mensagens: Number(porDia.get(dia)?.mensagens || 0),
        entradas: Number(porDia.get(dia)?.entradas || 0),
        saidas: Number(porDia.get(dia)?.saidas || 0)
    }));

    const horas = Array.from({ length: 24 }, (_, i) => Number(h.find(r => Number(r.hora) === i)?.qtd || 0));

    const canais = c.map(r => ({
        id: r.canal_id,
        nome: guild.channels.cache.get(r.canal_id)?.name || "canal apagado",
        qtd: Number(r.qtd)
    }));

    const pessoas = [];

    for (const r of u) {
        const m = guild.members.cache.get(r.user_id) || await guild.members.fetch(r.user_id).catch(() => null);

        pessoas.push({
            id: r.user_id,
            nome: m?.displayName || "ex-membro",
            avatar: m ? m.displayAvatarURL({ size: 64, extension: "png" }) : null,
            qtd: Number(r.qtd)
        });
    }

    const soma = campo => serie.reduce((a, x) => a + x[campo], 0);

    return {
        dias,
        serie, horas, canais, pessoas,
        membros: guild.memberCount,
        totais: { mensagens: soma("mensagens"), entradas: soma("entradas"), saidas: soma("saidas") }
    };
}

module.exports = { aoMensagem, iniciar, gravar, ler, _teste: { diaBrasilia, horaBrasilia } };
