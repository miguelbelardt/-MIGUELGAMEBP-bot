// =====================================================
// 💬 CONSOLE DO BOT (área do dono no site)
// =====================================================
// Deixa o dono ver canais e conversar COMO o bot, pela API oficial do Discord.
// Nunca expõe o token. Cada envio/exclusão fica registrado em `console_log`.

const { ChannelType, PermissionFlagsBits } = require("discord.js");
const { mysqlPool } = require("./database/database.js");

const ID = /^\d{15,25}$/;
const ok = dados => ({ status: 200, dados });
const erro = (mensagem, status = 400) => ({ status, dados: { erro: mensagem } });

let pronto = false;

async function garantirTabela() {
    if (pronto) return;

    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS console_log (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id VARCHAR(25),
        acao VARCHAR(20),
        guild_id VARCHAR(25),
        canal_id VARCHAR(25),
        texto TEXT,
        em BIGINT
    )`);

    pronto = true;
}

async function registrar(usuarioId, acao, canal, texto) {
    try {
        await garantirTabela();
        await mysqlPool.query(
            "INSERT INTO console_log (usuario_id, acao, guild_id, canal_id, texto, em) VALUES (?,?,?,?,?,?)",
            [String(usuarioId || ""), acao, canal.guild?.id || "", canal.id, String(texto || "").slice(0, 2000), Date.now()]
        );
    } catch { /* o log nunca deve impedir a ação */ }
}

const TIPOS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

function veEEscreve(canal, me) {
    const p = canal.permissionsFor(me);

    return {
        ver: !!p?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]),
        enviar: !!p?.has(PermissionFlagsBits.SendMessages),
        apagar: !!p?.has(PermissionFlagsBits.ManageMessages)
    };
}

function listar(client) {
    const servidores = [...client.guilds.cache.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(g => {
            const me = g.members.me;

            const canais = [...g.channels.cache.values()]
                .filter(c => TIPOS.includes(c.type))
                .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
                .map(c => ({ c, p: veEEscreve(c, me) }))
                .filter(x => x.p.ver)
                .map(({ c, p }) => ({ id: c.id, nome: c.name, categoria: c.parent?.name || "", enviar: p.enviar }));

            return { id: g.id, nome: g.name, canais };
        })
        .filter(s => s.canais.length);

    return ok({ servidores });
}

function resumo(m) {
    return {
        id: m.id,
        autor: m.member?.displayName || m.author.username,
        autorId: m.author.id,
        bot: !!m.author.bot,
        eu: m.author.id === m.client.user.id,
        avatar: m.author.displayAvatarURL({ size: 64, extension: "png" }),
        texto: m.cleanContent || "",
        anexos: [...m.attachments.values()].map(a => ({ nome: a.name, url: a.url, imagem: /^image\//.test(a.contentType || "") })),
        embeds: m.embeds.length + (m.components?.length ? 0 : 0),
        resposta: m.reference?.messageId || null,
        em: m.createdTimestamp
    };
}

async function pegarCanal(client, id) {
    if (!ID.test(id)) return null;

    const c = await client.channels.fetch(id).catch(() => null);

    return c && TIPOS.includes(c.type) ? c : null;
}

async function mensagens(client, canalId, depois) {
    const canal = await pegarCanal(client, canalId);

    if (!canal) return erro("Canal não encontrado.", 404);

    const p = veEEscreve(canal, canal.guild.members.me);

    if (!p.ver) return erro("O bot não pode ver esse canal.", 403);

    const opcoes = { limit: 50 };

    if (depois && ID.test(depois)) opcoes.after = depois;

    const lista = await canal.messages.fetch(opcoes).catch(e => e);

    if (lista instanceof Error) return erro("Não consegui ler o canal: " + lista.message, 502);

    const msgs = [...lista.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp).map(resumo);

    return ok({ mensagens: msgs, canal: { id: canal.id, nome: canal.name, enviar: p.enviar, apagar: p.apagar } });
}

async function enviar(client, usuarioId, canalId, corpo) {
    const canal = await pegarCanal(client, canalId);

    if (!canal) return erro("Canal não encontrado.", 404);

    if (!veEEscreve(canal, canal.guild.members.me).enviar) return erro("O bot não pode enviar mensagens nesse canal.", 403);

    const texto = String(corpo?.texto || "").trim();

    if (!texto) return erro("Escreva uma mensagem.");
    if (texto.length > 2000) return erro("O Discord limita a 2000 caracteres.");

    const opcoes = {
        content: texto,
        // só menciona @everyone/cargos se o dono marcou explicitamente
        allowedMentions: corpo?.mencoes ? { parse: ["users", "roles", "everyone"] } : { parse: ["users"] }
    };

    if (corpo?.responderA && ID.test(String(corpo.responderA))) {
        opcoes.reply = { messageReference: String(corpo.responderA), failIfNotExists: false };
    }

    try {
        const m = await canal.send(opcoes);

        await registrar(usuarioId, "enviar", canal, texto);

        return ok({ mensagem: resumo(m) });
    } catch (e) {
        return erro("O Discord recusou: " + e.message, 502);
    }
}

async function apagar(client, usuarioId, canalId, msgId) {
    const canal = await pegarCanal(client, canalId);

    if (!canal || !ID.test(msgId)) return erro("Mensagem não encontrada.", 404);

    try {
        const m = await canal.messages.fetch(msgId);

        if (m.author.id !== client.user.id && !veEEscreve(canal, canal.guild.members.me).apagar) {
            return erro("O bot só pode apagar as próprias mensagens aqui (falta Gerenciar mensagens).", 403);
        }

        await m.delete();
        await registrar(usuarioId, "apagar", canal, m.cleanContent);

        return ok({ ok: true });
    } catch (e) {
        return erro("Não consegui apagar: " + e.message, 502);
    }
}

async function historico() {
    await garantirTabela();

    const [rows] = await mysqlPool.query("SELECT * FROM console_log ORDER BY id DESC LIMIT 30");

    return ok({ registros: rows });
}

// partes: depois de /api/dono/console/
async function rota({ metodo, partes, query, corpo, client, usuarioId }) {
    const [a, b] = partes;

    if (metodo === "GET" && !a) return listar(client);
    if (metodo === "GET" && a === "historico") return historico();
    if (metodo === "GET" && a) return mensagens(client, a, query?.get?.("depois"));
    if (metodo === "POST" && a) return enviar(client, usuarioId, a, corpo);
    if (metodo === "DELETE" && a && b) return apagar(client, usuarioId, a, b);

    return erro("Rota não encontrada.", 404);
}

module.exports = { rota };
