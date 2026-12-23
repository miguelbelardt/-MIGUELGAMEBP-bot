// =====================================================
// 💬 CONSOLE DO BOT (área do dono no site)
// =====================================================
// Um "Discord" dentro do site para conversar COMO o bot, pela API oficial.
// Servidores, embeds, cartões do bot, reações, anexos, edição e DMs.
// Nunca expõe o token. Todo envio/edição/exclusão fica em `console_log`.

const { ChannelType, PermissionFlagsBits, MessageFlags, MessageType } = require("discord.js");
const { mysqlPool } = require("./database/database.js");

const ID = /^\d{15,25}$/;
const ok = dados => ({ status: 200, dados });
const erro = (mensagem, status = 400) => ({ status, dados: { erro: mensagem } });
const TIPOS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

const MAX_ARQUIVOS = 4;
const MAX_BYTES = 8 * 1024 * 1024;
let ultimoEnvio = 0;

let pronto = false;

async function garantirTabelas() {
    if (pronto) return;

    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS console_log (
        id INT AUTO_INCREMENT PRIMARY KEY, usuario_id VARCHAR(25), acao VARCHAR(20),
        guild_id VARCHAR(25), canal_id VARCHAR(25), texto TEXT, em BIGINT)`);
    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS console_dms (
        user_id VARCHAR(25) PRIMARY KEY, nome VARCHAR(100), avatar VARCHAR(300),
        ultimo_texto VARCHAR(200), ultima_em BIGINT NOT NULL DEFAULT 0, nao_lidas INT NOT NULL DEFAULT 0)`);

    pronto = true;
}

async function registrar(usuarioId, acao, canal, texto) {
    try {
        await garantirTabelas();
        await mysqlPool.query(
            "INSERT INTO console_log (usuario_id, acao, guild_id, canal_id, texto, em) VALUES (?,?,?,?,?,?)",
            [String(usuarioId || ""), acao, canal.guild?.id || "DM", canal.id, String(texto || "").slice(0, 2000), Date.now()]);
    } catch { /* o log nunca deve impedir a ação */ }
}

// ---------- DMs recebidas (gancho do index.js) ----------

async function aoMensagem(message) {
    if (message.guild || message.author?.bot) return;

    try {
        await garantirTabelas();

        const texto = String(message.content || (message.attachments.size ? "[anexo]" : "")).slice(0, 200);

        await mysqlPool.query(
            `INSERT INTO console_dms (user_id, nome, avatar, ultimo_texto, ultima_em, nao_lidas) VALUES (?,?,?,?,?,1)
             ON DUPLICATE KEY UPDATE nome = VALUES(nome), avatar = VALUES(avatar), ultimo_texto = VALUES(ultimo_texto), ultima_em = VALUES(ultima_em), nao_lidas = nao_lidas + 1`,
            [message.author.id, message.author.username, message.author.displayAvatarURL({ size: 64, extension: "png" }), texto, Date.now()]);
    } catch { /* sem problema */ }
}

async function anotarDM(usuario, texto, lida) {
    await garantirTabelas();

    await mysqlPool.query(
        `INSERT INTO console_dms (user_id, nome, avatar, ultimo_texto, ultima_em, nao_lidas) VALUES (?,?,?,?,?,0)
         ON DUPLICATE KEY UPDATE nome = VALUES(nome), avatar = VALUES(avatar),
           ultimo_texto = IF(VALUES(ultimo_texto) = '', ultimo_texto, VALUES(ultimo_texto)), ultima_em = IF(VALUES(ultima_em) = 0, ultima_em, VALUES(ultima_em)),
           nao_lidas = IF(?, 0, nao_lidas)`,
        [usuario.id, usuario.username, usuario.displayAvatarURL({ size: 64, extension: "png" }), String(texto || "").slice(0, 200), texto ? Date.now() : 0, lida ? 1 : 0]);
}

async function conversas() {
    await garantirTabelas();

    const [rows] = await mysqlPool.query("SELECT * FROM console_dms ORDER BY ultima_em DESC LIMIT 50");

    return ok({
        conversas: rows.map(r => ({
            id: r.user_id, nome: r.nome, avatar: r.avatar, ultimo: r.ultimo_texto,
            em: Number(r.ultima_em), naoLidas: Number(r.nao_lidas)
        }))
    });
}

// ---------- permissões / listas ----------

function permissoes(canal, me) {
    if (!canal.guild) return { ver: true, enviar: true, apagar: false, reagir: true };

    const p = canal.permissionsFor(me);

    return {
        ver: !!p?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]),
        enviar: !!p?.has(PermissionFlagsBits.SendMessages),
        apagar: !!p?.has(PermissionFlagsBits.ManageMessages),
        reagir: !!p?.has(PermissionFlagsBits.AddReactions)
    };
}

function listar(client) {
    const servidores = [...client.guilds.cache.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(g => {
            const me = g.members.me;

            const canais = [...g.channels.cache.values()]
                .filter(c => TIPOS.includes(c.type))
                .sort((a, b) => (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) || (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
                .map(c => ({ c, p: permissoes(c, me) }))
                .filter(x => x.p.ver)
                .map(({ c, p }) => ({ id: c.id, nome: c.name, categoria: c.parent?.name || "", enviar: p.enviar, aviso: c.type === ChannelType.GuildAnnouncement }));

            return { id: g.id, nome: g.name, icone: g.iconURL({ size: 64, extension: "png" }), canais };
        })
        .filter(s => s.canais.length);

    return ok({ servidores, eu: { nome: client.user.username, avatar: client.user.displayAvatarURL({ size: 64, extension: "png" }) } });
}

// ---------- serialização ----------

const cortar = (t, n) => (t == null ? undefined : String(t).slice(0, n));

function emojiJson(e) {
    return e ? { id: e.id || null, nome: e.name || null, animado: !!e.animated } : null;
}

// Árvore de componentes (inclusive os cartões "V2" que o próprio bot envia)
function componente(c, nivel = 0) {
    if (!c || nivel > 6) return null;

    const o = { tipo: c.type };

    if (c.label !== undefined) o.rotulo = cortar(c.label, 80);
    if (c.style !== undefined) o.estilo = c.style;
    if (c.url) o.url = cortar(c.url, 500);
    if (c.emoji) o.emoji = emojiJson(c.emoji);
    if (c.disabled) o.desativado = true;
    if (c.placeholder) o.placeholder = cortar(c.placeholder, 150);
    if (c.content !== undefined) o.texto = cortar(c.content, 4000);
    if (c.accent_color != null) o.cor = c.accent_color;
    if (c.spoiler) o.spoiler = true;
    if (c.divider !== undefined) o.divisor = !!c.divider;
    if (c.media?.url) o.midia = cortar(c.media.url, 500);
    if (c.file?.url) o.arquivo = cortar(c.file.url, 500);
    if (c.name) o.nome = cortar(c.name, 100);
    if (Array.isArray(c.items)) o.itens = c.items.slice(0, 10).map(i => ({ url: cortar(i.media?.url, 500), descricao: cortar(i.description, 200) }));
    if (Array.isArray(c.components)) o.filhos = c.components.map(x => componente(x, nivel + 1)).filter(Boolean);
    if (c.accessory) o.acessorio = componente(c.accessory, nivel + 1);

    return o;
}

function embedJson(e) {
    return {
        titulo: cortar(e.title, 256), url: e.url || undefined, descricao: cortar(e.description, 4096),
        cor: e.color ?? null, timestamp: e.timestamp || null,
        autor: e.author ? { nome: cortar(e.author.name, 256), icone: e.author.iconURL, url: e.author.url } : null,
        rodape: e.footer ? { texto: cortar(e.footer.text, 2048), icone: e.footer.iconURL } : null,
        imagem: e.image?.url || null, miniatura: e.thumbnail?.url || null, video: e.video?.url || null,
        campos: (e.fields || []).slice(0, 25).map(f => ({ nome: cortar(f.name, 256), valor: cortar(f.value, 1024), lado: !!f.inline }))
    };
}

const SISTEMA = {
    [MessageType.UserJoin]: "entrou no servidor.",
    [MessageType.ChannelPinnedMessage]: "fixou uma mensagem neste canal.",
    [MessageType.GuildBoost]: "impulsionou o servidor!",
    [MessageType.ThreadCreated]: "criou um tópico."
};

async function resumo(m, ctx) {
    const mencoes = { usuarios: {}, cargos: {}, canais: {} };

    for (const u of m.mentions.users.values()) mencoes.usuarios[u.id] = m.mentions.members?.get(u.id)?.displayName || u.globalName || u.username;
    for (const r of m.mentions.roles.values()) mencoes.cargos[r.id] = { nome: r.name, cor: r.color || null };
    for (const c of m.mentions.channels?.values?.() || []) mencoes.canais[c.id] = c.name;

    let resposta = null;

    if (m.reference?.messageId) {
        const ref = m.channel.messages.cache.get(m.reference.messageId) ||
            (ctx.buscas-- > 0 ? await m.channel.messages.fetch(m.reference.messageId).catch(() => null) : null);

        resposta = ref
            ? { id: ref.id, autor: ref.member?.displayName || ref.author.username, texto: cortar(ref.content || (ref.embeds.length ? "[embed]" : ref.attachments.size ? "[anexo]" : ""), 140) }
            : { id: m.reference.messageId, autor: null, texto: null };
    }

    let componentes = [];

    try { componentes = m.components.map(r => componente(r.toJSON ? r.toJSON() : r)).filter(Boolean); } catch { /* sem componentes */ }

    const cor = m.member?.displayHexColor;

    return {
        id: m.id,
        autor: m.member?.displayName || m.author.globalName || m.author.username,
        autorId: m.author.id,
        bot: !!m.author.bot,
        eu: m.author.id === m.client.user.id,
        avatar: m.member?.displayAvatarURL?.({ size: 64, extension: "png" }) || m.author.displayAvatarURL({ size: 64, extension: "png" }),
        cor: cor && cor !== "#000000" ? cor : null,
        texto: m.content || "",
        sistema: m.system ? (SISTEMA[m.type] || "(mensagem do sistema)") : null,
        v2: !!m.flags?.has?.(MessageFlags.IsComponentsV2),
        anexos: [...m.attachments.values()].map(a => ({
            nome: a.name, url: a.url, tipo: a.contentType || "", tamanho: a.size, largura: a.width || null, altura: a.height || null, spoiler: a.name?.startsWith("SPOILER_") || false
        })),
        embeds: m.embeds.map(embedJson),
        componentes,
        reacoes: [...m.reactions.cache.values()].map(r => ({ emoji: emojiJson(r.emoji), qtd: r.count, eu: r.me })),
        figurinhas: [...m.stickers.values()].map(s => ({ nome: s.name, url: [1, 2].includes(s.format) ? `https://media.discordapp.net/stickers/${s.id}.png?size=160` : s.format === 4 ? `https://media.discordapp.net/stickers/${s.id}.gif?size=160` : null })),
        mencoes, resposta,
        editada: m.editedTimestamp || null,
        fixada: !!m.pinned,
        em: m.createdTimestamp
    };
}

// ---------- canais ----------

async function pegarCanalServidor(client, id) {
    if (!ID.test(id)) return null;

    const c = await client.channels.fetch(id).catch(() => null);

    return c && TIPOS.includes(c.type) ? c : null;
}

async function pegarCanalDM(client, userId) {
    if (!ID.test(userId)) return null;

    const u = await client.users.fetch(userId).catch(() => null);

    if (!u || u.bot) return null;

    const dm = await u.createDM().catch(() => null);

    return dm ? { dm, usuario: u } : null;
}

async function lerMensagens(canal, query) {
    const opcoes = { limit: 50 };
    const depois = query?.get?.("depois"), antes = query?.get?.("antes");

    if (depois && ID.test(depois)) opcoes.after = depois;
    else if (antes && ID.test(antes)) opcoes.before = antes;

    const lista = await canal.messages.fetch(opcoes).catch(e => e);

    if (lista instanceof Error) return erro("Não consegui ler o canal: " + lista.message, 502);

    const ctx = { buscas: 10 };
    const ordenadas = [...lista.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    const msgs = [];

    for (const m of ordenadas) msgs.push(await resumo(m, ctx));

    return ok({ mensagens: msgs, temMais: !depois && lista.size === 50 });
}

async function mensagens(client, canalId, query) {
    const canal = await pegarCanalServidor(client, canalId);

    if (!canal) return erro("Canal não encontrado.", 404);

    const p = permissoes(canal, canal.guild.members.me);

    if (!p.ver) return erro("O bot não pode ver esse canal.", 403);

    const r = await lerMensagens(canal, query);

    if (r.status === 200) r.dados.canal = { id: canal.id, nome: canal.name, enviar: p.enviar, apagar: p.apagar, reagir: p.reagir };

    return r;
}

async function mensagensDM(client, userId, query) {
    const r0 = await pegarCanalDM(client, userId);

    if (!r0) return erro("Usuário não encontrado (ou é um bot).", 404);

    const r = await lerMensagens(r0.dm, query);

    if (r.status === 200) {
        r.dados.canal = { id: r0.dm.id, nome: r0.usuario.username, enviar: true, apagar: false, reagir: true, dm: true };
        await anotarDM(r0.usuario, "", true).catch(() => { });
    }

    return r;
}

// ---------- envio ----------

function montarEmbed(e) {
    if (!e || typeof e !== "object") return null;

    const titulo = cortar(String(e.titulo || "").trim(), 256);
    const descricao = cortar(String(e.descricao || "").trim(), 4000);
    const imagem = String(e.imagem || "").trim();
    const rodape = cortar(String(e.rodape || "").trim(), 200);

    if (!titulo && !descricao && !imagem) return null;
    if (imagem && !/^https:\/\/\S+$/.test(imagem)) return { erro: "A imagem do embed precisa ser um link https." };
    if (e.cor && !/^#[0-9a-fA-F]{6}$/.test(String(e.cor))) return { erro: "Cor do embed inválida (#RRGGBB)." };

    const o = {};

    if (titulo) o.title = titulo;
    if (descricao) o.description = descricao;
    if (e.cor) o.color = parseInt(String(e.cor).slice(1), 16);
    if (imagem) o.image = { url: imagem };
    if (rodape) o.footer = { text: rodape };

    return { embed: o };
}

function montarArquivos(lista) {
    if (!Array.isArray(lista) || !lista.length) return { arquivos: [] };
    if (lista.length > MAX_ARQUIVOS) return { erro: `No máximo ${MAX_ARQUIVOS} arquivos por mensagem.` };

    let total = 0;
    const arquivos = [];

    for (const a of lista) {
        const buf = Buffer.from(String(a?.dados || ""), "base64");

        total += buf.length;

        if (!buf.length) return { erro: "Arquivo vazio." };
        if (total > MAX_BYTES) return { erro: "Os arquivos passam de 8 MB." };

        arquivos.push({ attachment: buf, name: String(a.nome || "arquivo").replace(/[^\w.\- ]+/g, "_").slice(0, 80) });
    }

    return { arquivos };
}

async function enviarPara(canal, usuarioId, corpo, rotulo) {
    const agora = Date.now();

    if (agora - ultimoEnvio < 1000) return erro("Calma! Espere 1 segundo entre envios.", 429);

    const texto = String(corpo?.texto || "").trim();
    const emb = montarEmbed(corpo?.embed);
    const arq = montarArquivos(corpo?.arquivos);

    if (emb?.erro) return erro(emb.erro);
    if (arq.erro) return erro(arq.erro);
    if (!texto && !emb && !arq.arquivos.length) return erro("Escreva uma mensagem, anexe um arquivo ou monte um embed.");
    if (texto.length > 2000) return erro("O Discord limita a 2000 caracteres.");

    const opcoes = {
        // só menciona @everyone/cargos se o dono marcou explicitamente
        allowedMentions: corpo?.mencoes ? { parse: ["users", "roles", "everyone"] } : { parse: ["users"] }
    };

    if (texto) opcoes.content = texto;
    if (emb?.embed) opcoes.embeds = [emb.embed];
    if (arq.arquivos.length) opcoes.files = arq.arquivos;

    if (corpo?.responderA && ID.test(String(corpo.responderA))) {
        opcoes.reply = { messageReference: String(corpo.responderA), failIfNotExists: false };
    }

    try {
        ultimoEnvio = agora;

        const m = await canal.send(opcoes);

        await registrar(usuarioId, rotulo, canal, texto || (emb ? "[embed]" : "[anexo]"));

        return ok({ mensagem: await resumo(m, { buscas: 0 }) });
    } catch (e) {
        return erro("O Discord recusou: " + e.message, 502);
    }
}

async function enviar(client, usuarioId, canalId, corpo) {
    const canal = await pegarCanalServidor(client, canalId);

    if (!canal) return erro("Canal não encontrado.", 404);
    if (!permissoes(canal, canal.guild.members.me).enviar) return erro("O bot não pode enviar mensagens nesse canal.", 403);

    return enviarPara(canal, usuarioId, corpo, "enviar");
}

async function enviarDM(client, usuarioId, userId, corpo) {
    const r0 = await pegarCanalDM(client, userId);

    if (!r0) return erro("Usuário não encontrado (ou é um bot).", 404);

    const r = await enviarPara(r0.dm, usuarioId, corpo, "dm");

    if (r.status === 200) await anotarDM(r0.usuario, corpo?.texto || "[mensagem]", true).catch(() => { });
    else if (/50007|Cannot send messages to this user/i.test(r.dados.erro || "")) r.dados.erro = "Essa pessoa não aceita DMs do bot (ou não divide nenhum servidor com ele).";

    return r;
}

async function abrirDM(client, corpo) {
    const id = String(corpo?.usuario || "").trim().replace(/[<@!>]/g, "");
    const r0 = await pegarCanalDM(client, id);

    if (!r0) return erro("Não achei essa pessoa. Use o ID numérico do usuário.", 404);

    await anotarDM(r0.usuario, "", false);

    return ok({ ok: true, id: r0.usuario.id });
}

// ---------- editar / apagar / reagir ----------

async function acharMensagem(canal, msgId) {
    if (!canal || !ID.test(msgId)) return null;

    return canal.messages.fetch(msgId).catch(() => null);
}

async function editar(canal, usuarioId, msgId, corpo, client) {
    const m = await acharMensagem(canal, msgId);

    if (!m) return erro("Mensagem não encontrada.", 404);
    if (m.author.id !== client.user.id) return erro("O bot só edita as próprias mensagens.", 403);
    if (m.flags?.has?.(MessageFlags.IsComponentsV2)) return erro("Cartões do bot (V2) não podem ser editados por aqui.");

    const texto = String(corpo?.texto || "").trim();

    if (!texto) return erro("O texto não pode ficar vazio.");
    if (texto.length > 2000) return erro("O Discord limita a 2000 caracteres.");

    try {
        await m.edit({ content: texto, allowedMentions: { parse: ["users"] } });
        await registrar(usuarioId, "editar", canal, texto);

        return ok({ ok: true });
    } catch (e) {
        return erro("Não consegui editar: " + e.message, 502);
    }
}

async function apagar(canal, usuarioId, msgId, client) {
    const m = await acharMensagem(canal, msgId);

    if (!m) return erro("Mensagem não encontrada.", 404);

    if (m.author.id !== client.user.id && !permissoes(canal, canal.guild?.members.me).apagar) {
        return erro("O bot só pode apagar as próprias mensagens aqui (falta Gerenciar mensagens).", 403);
    }

    try {
        await m.delete();
        await registrar(usuarioId, "apagar", canal, m.content);

        return ok({ ok: true });
    } catch (e) {
        return erro("Não consegui apagar: " + e.message, 502);
    }
}

async function reagir(canal, usuarioId, msgId, corpo) {
    const m = await acharMensagem(canal, msgId);

    if (!m) return erro("Mensagem não encontrada.", 404);

    const bruto = String(corpo?.emoji || "").trim();
    const personalizado = bruto.match(/^<?a?:?(\w{2,32}):(\d{15,25})>?$/);
    const emoji = personalizado ? `${personalizado[1]}:${personalizado[2]}` : bruto;

    if (!personalizado && !/^\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f\u20e3]*$/u.test(emoji)) return erro("Emoji inválido.");

    try {
        const ja = m.reactions.cache.find(r => r.me && (r.emoji.id ? `${r.emoji.name}:${r.emoji.id}` : r.emoji.name) === emoji);

        if (ja) await ja.users.remove(m.client.user.id);
        else await m.react(emoji);

        await registrar(usuarioId, "reagir", canal, emoji);

        return ok({ ok: true });
    } catch (e) {
        return erro("Não consegui reagir: " + e.message, 502);
    }
}

async function historico() {
    await garantirTabelas();

    const [rows] = await mysqlPool.query("SELECT * FROM console_log ORDER BY id DESC LIMIT 30");

    return ok({ registros: rows });
}

// partes: depois de /api/dono/console/
async function rota({ metodo, partes, query, corpo, client, usuarioId }) {
    const [a, b, c, d] = partes;

    if (metodo === "GET" && !a) return listar(client);
    if (metodo === "GET" && a === "historico") return historico();
    if (metodo === "GET" && a === "dms") return conversas();
    if (metodo === "POST" && a === "dms") return abrirDM(client, corpo);

    // ----- DMs -----
    if (a === "dm" && b) {
        if (metodo === "GET" && !c) return mensagensDM(client, b, query);
        if (metodo === "POST" && !c) return enviarDM(client, usuarioId, b, corpo);

        const r0 = c ? await pegarCanalDM(client, b) : null;

        if (!r0) return erro("Conversa não encontrada.", 404);
        if (metodo === "PUT" && c && d === "reacao") return reagir(r0.dm, usuarioId, c, corpo);
        if (metodo === "PUT" && c) return editar(r0.dm, usuarioId, c, corpo, client);
        if (metodo === "DELETE" && c) return apagar(r0.dm, usuarioId, c, client);
    }

    // ----- canais de servidor -----
    if (a && a !== "dm") {
        if (metodo === "GET" && !b) return mensagens(client, a, query);
        if (metodo === "POST" && !b) return enviar(client, usuarioId, a, corpo);

        const canal = b ? await pegarCanalServidor(client, a) : null;

        if (b && !canal) return erro("Canal não encontrado.", 404);
        if (metodo === "PUT" && b && c === "reacao") return reagir(canal, usuarioId, b, corpo);
        if (metodo === "PUT" && b) return editar(canal, usuarioId, b, corpo, client);
        if (metodo === "DELETE" && b) return apagar(canal, usuarioId, b, client);
    }

    return erro("Rota não encontrada.", 404);
}

module.exports = { rota, aoMensagem, _teste: { montarEmbed, montarArquivos, componente, embedJson } };
