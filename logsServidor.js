// =====================================================
// 📜 LOGS DO SERVIDOR (entradas/saídas, canais, cargos, convites)
// =====================================================
// Complementa os logs do /logs (mensagens, membros, moderação, voz, tickets, registro).
// Usa a mesma tabela logs_config e o mesmo envio (client.registrarLog), então o canal
// de cada log é escolhido na aba "Logs" do site. A lista abaixo (GRUPOS) é lida pelo site.

const { EmbedBuilder, AuditLogEvent, ChannelType } = require("discord.js");

const { mysqlPool } = require("./database/database.js");

const GRUPOS = [
    {
        chave: "entradas", nome: "🚪 Entradas e saídas", itens: [
            ["entrada_membro", "🟢 Membro entrou", "Quando alguém entra no servidor (avisa se a conta é nova)."],
            ["saida_membro", "🔴 Membro saiu", "Quando alguém sai do servidor."]
        ]
    },
    {
        chave: "canais", nome: "📺 Canais", itens: [
            ["canais_criado", "➕ Canal criado", "Quando um canal é criado."],
            ["canais_apagado", "🗑️ Canal apagado", "Quando um canal é apagado."],
            ["canais_editado", "✏️ Canal editado", "Quando nome, tópico, modo lento ou permissões de um canal mudam."]
        ]
    },
    {
        chave: "cargos_servidor", nome: "🎭 Cargos do servidor", itens: [
            ["cargos_criado", "➕ Cargo criado", "Quando um cargo é criado."],
            ["cargos_apagado", "🗑️ Cargo apagado", "Quando um cargo é apagado."],
            ["cargos_editado", "✏️ Cargo editado", "Quando nome, cor ou permissões de um cargo mudam."]
        ]
    },
    {
        chave: "convites", nome: "🔗 Convites", itens: [
            ["convites_criado", "➕ Convite criado", "Quando um convite do servidor é criado."],
            ["convites_apagado", "🗑️ Convite apagado", "Quando um convite é apagado ou expira."]
        ]
    }
];

const TIPOS_CANAL = {
    [ChannelType.GuildText]: "💬 Texto",
    [ChannelType.GuildVoice]: "🔊 Voz",
    [ChannelType.GuildCategory]: "📁 Categoria",
    [ChannelType.GuildAnnouncement]: "📢 Anúncios",
    [ChannelType.GuildStageVoice]: "🎤 Palco",
    [ChannelType.GuildForum]: "🗂️ Fórum",
    [ChannelType.GuildMedia]: "🖼️ Mídia"
};

const cache = new Map(); // "guild:tipo" -> { em, ativo }

// evita consultar o Audit Log à toa quando aquele log não está ligado
async function ligado(guildId, tipo) {
    const chave = guildId + ":" + tipo;
    const c = cache.get(chave);

    if (c && Date.now() - c.em < 20000) return c.ativo;

    let ativo = false;

    try {
        const [l] = await mysqlPool.query("SELECT 1 FROM logs_config WHERE guild_id = ? AND tipo = ? LIMIT 1", [String(guildId), tipo]);

        ativo = l.length > 0;
    } catch { /* sem banco: considera desligado */ }

    cache.set(chave, { em: Date.now(), ativo });

    return ativo;
}

// quem fez a ação (precisa da permissão "Ver registro de auditoria"; sem ela, só omite)
async function executor(guild, tipoAuditoria, alvoId) {
    try {
        const r = await guild.fetchAuditLogs({ type: tipoAuditoria, limit: 6 });
        const e = r.entries.find(x => x.targetId === alvoId && Date.now() - x.createdTimestamp < 10000);

        return e?.executor || null;
    } catch {
        return null;
    }
}

const ts = ms => `<t:${Math.floor(ms / 1000)}:R>`;
const corHex = n => (n ? "#" + n.toString(16).padStart(6, "0").toUpperCase() : "padrão");
const cortar = (t, n = 1024) => String(t).length > n ? String(t).slice(0, n - 1) + "…" : String(t);

function comExecutor(embed, user) {
    if (user) embed.addFields({ name: "🛡️ Por", value: `${user}\n\`${user.id}\``, inline: true });

    return embed;
}

function nomePermissoes(perms) {
    return perms.toArray().map(p => p.replace(/([a-z])([A-Z])/g, "$1 $2")).slice(0, 25).join(", ");
}

// ---------- montagem dos embeds (separados para poderem ser testados) ----------

function embedEntrada(membro) {
    const criada = membro.user.createdTimestamp;
    const dias = Math.floor((Date.now() - criada) / 86400000);

    const e = new EmbedBuilder()
        .setTitle("🟢 Membro entrou")
        .setDescription(`${membro.user} entrou no servidor.`)
        .setColor(0x57F287)
        .setThumbnail(membro.user.displayAvatarURL())
        .addFields(
            { name: "👤 Membro", value: `${membro.user.tag}\n\`${membro.user.id}\``, inline: true },
            { name: "📅 Conta criada", value: ts(criada), inline: true },
            { name: "👥 Membros agora", value: String(membro.guild.memberCount), inline: true }
        )
        .setTimestamp();

    if (dias < 7) {
        e.addFields({ name: "⚠️ Conta nova", value: `Criada há ${dias} dia(s).` });
        e.setColor(0xFEE75C);
    }

    if (membro.user.bot) e.addFields({ name: "🤖 Bot", value: "Esta conta é um bot." });

    return e;
}

function embedSaida(membro) {
    const cargos = membro.roles?.cache
        ? [...membro.roles.cache.values()].filter(r => r.id !== membro.guild.id).sort((a, b) => b.position - a.position)
        : [];

    const e = new EmbedBuilder()
        .setTitle("🔴 Membro saiu")
        .setDescription(`${membro.user} saiu do servidor.`)
        .setColor(0xED4245)
        .setThumbnail(membro.user.displayAvatarURL())
        .addFields(
            { name: "👤 Membro", value: `${membro.user.tag}\n\`${membro.user.id}\``, inline: true },
            { name: "👥 Membros agora", value: String(membro.guild.memberCount), inline: true }
        )
        .setTimestamp();

    if (membro.joinedTimestamp) e.addFields({ name: "📥 Estava desde", value: ts(membro.joinedTimestamp), inline: true });
    if (cargos.length) e.addFields({ name: "🎭 Cargos", value: cortar(cargos.slice(0, 15).map(r => `${r}`).join(" ")) });

    return e;
}

function descreverCanal(c) {
    const pai = c.parent ? c.parent.name : "—";

    return [
        { name: "📺 Canal", value: `${c.name}\n\`${c.id}\``, inline: true },
        { name: "🏷️ Tipo", value: TIPOS_CANAL[c.type] || "Outro", inline: true },
        { name: "📁 Categoria", value: pai, inline: true }
    ];
}

function mudancasCanal(a, b) {
    const m = [];

    if (a.name !== b.name) m.push(`**Nome:** ${a.name} → ${b.name}`);
    if ((a.topic || "") !== (b.topic || "")) m.push(`**Tópico:** ${cortar(a.topic || "(vazio)", 200)} → ${cortar(b.topic || "(vazio)", 200)}`);
    if (a.nsfw !== b.nsfw && (a.nsfw !== undefined || b.nsfw !== undefined)) m.push(`**NSFW:** ${a.nsfw ? "sim" : "não"} → ${b.nsfw ? "sim" : "não"}`);
    if ((a.rateLimitPerUser || 0) !== (b.rateLimitPerUser || 0)) m.push(`**Modo lento:** ${a.rateLimitPerUser || 0}s → ${b.rateLimitPerUser || 0}s`);
    if (a.parentId !== b.parentId) m.push(`**Categoria:** ${a.parent?.name || "—"} → ${b.parent?.name || "—"}`);
    if ((a.bitrate || 0) !== (b.bitrate || 0)) m.push(`**Bitrate:** ${Math.round((a.bitrate || 0) / 1000)} → ${Math.round((b.bitrate || 0) / 1000)} kbps`);
    if ((a.userLimit || 0) !== (b.userLimit || 0)) m.push(`**Limite de pessoas:** ${a.userLimit || "sem limite"} → ${b.userLimit || "sem limite"}`);

    const pa = a.permissionOverwrites?.cache, pb = b.permissionOverwrites?.cache;

    if (pa && pb) {
        const chave = o => `${o.id}:${o.allow.bitfield}:${o.deny.bitfield}`;
        const sa = new Set([...pa.values()].map(chave)), sb = new Set([...pb.values()].map(chave));

        if (sa.size !== sb.size || [...sa].some(x => !sb.has(x))) m.push("**🔐 Permissões do canal** foram alteradas.");
    }

    return m;
}

function mudancasCargo(a, b) {
    const m = [];

    if (a.name !== b.name) m.push(`**Nome:** ${a.name} → ${b.name}`);
    if (a.color !== b.color) m.push(`**Cor:** ${corHex(a.color)} → ${corHex(b.color)}`);
    if (a.hoist !== b.hoist) m.push(`**Separado na lista:** ${a.hoist ? "sim" : "não"} → ${b.hoist ? "sim" : "não"}`);
    if (a.mentionable !== b.mentionable) m.push(`**Mencionável:** ${a.mentionable ? "sim" : "não"} → ${b.mentionable ? "sim" : "não"}`);

    const novas = a.permissions.missing(b.permissions);   // tinha 0 e passou a ter
    const tiradas = b.permissions.missing(a.permissions); // tinha e deixou de ter

    if (novas.length) m.push(`**➕ Permissões dadas:** ${novas.map(p => p.replace(/([a-z])([A-Z])/g, "$1 $2")).slice(0, 20).join(", ")}`);
    if (tiradas.length) m.push(`**➖ Permissões tiradas:** ${tiradas.map(p => p.replace(/([a-z])([A-Z])/g, "$1 $2")).slice(0, 20).join(", ")}`);

    return m;
}

function duracao(seg) {
    if (!seg) return "nunca expira";
    if (seg >= 86400) return `${Math.round(seg / 86400)} dia(s)`;
    if (seg >= 3600) return `${Math.round(seg / 3600)} hora(s)`;

    return `${Math.round(seg / 60)} min`;
}

// ---------- ligação com os eventos ----------

function iniciar(client) {
    const enviar = (guild, tipo, embed) => client.registrarLog(guild, tipo, embed).catch(e => console.error(`❌ Log ${tipo}:`, e?.message || e));
    const seguro = (nome, fn) => async (...args) => {
        try { await fn(...args); } catch (e) { console.error(`❌ Erro no log (${nome}):`, e?.message || e); }
    };

    client.on("guildMemberAdd", seguro("entrada", async membro => {
        if (!(await ligado(membro.guild.id, "entrada_membro"))) return;

        await enviar(membro.guild, "entrada_membro", embedEntrada(membro));
    }));

    client.on("guildMemberRemove", seguro("saida", async membro => {
        if (!(await ligado(membro.guild.id, "saida_membro"))) return;

        await enviar(membro.guild, "saida_membro", embedSaida(membro));
    }));

    client.on("channelCreate", seguro("canal criado", async canal => {
        if (!canal.guild || !(await ligado(canal.guild.id, "canais_criado"))) return;

        const e = new EmbedBuilder().setTitle("➕ Canal criado").setColor(0x57F287).addFields(...descreverCanal(canal)).setTimestamp();

        comExecutor(e, await executor(canal.guild, AuditLogEvent.ChannelCreate, canal.id));
        await enviar(canal.guild, "canais_criado", e);
    }));

    client.on("channelDelete", seguro("canal apagado", async canal => {
        if (!canal.guild || !(await ligado(canal.guild.id, "canais_apagado"))) return;

        const e = new EmbedBuilder().setTitle("🗑️ Canal apagado").setColor(0xED4245).addFields(...descreverCanal(canal)).setTimestamp();

        comExecutor(e, await executor(canal.guild, AuditLogEvent.ChannelDelete, canal.id));
        await enviar(canal.guild, "canais_apagado", e);
    }));

    client.on("channelUpdate", seguro("canal editado", async (antes, depois) => {
        if (!depois.guild || !(await ligado(depois.guild.id, "canais_editado"))) return;

        const m = mudancasCanal(antes, depois);

        if (!m.length) return;

        const e = new EmbedBuilder().setTitle("✏️ Canal editado").setColor(0xFEE75C)
            .setDescription(cortar(m.join("\n"), 4000))
            .addFields({ name: "📺 Canal", value: `${depois}\n\`${depois.id}\``, inline: true })
            .setTimestamp();

        comExecutor(e, await executor(depois.guild, AuditLogEvent.ChannelUpdate, depois.id));
        await enviar(depois.guild, "canais_editado", e);
    }));

    client.on("roleCreate", seguro("cargo criado", async cargo => {
        if (!(await ligado(cargo.guild.id, "cargos_criado"))) return;

        const e = new EmbedBuilder().setTitle("➕ Cargo criado").setColor(0x57F287)
            .addFields({ name: "🎭 Cargo", value: `${cargo}\n\`${cargo.id}\``, inline: true }, { name: "🎨 Cor", value: corHex(cargo.color), inline: true })
            .setTimestamp();

        comExecutor(e, cargo.managed ? null : await executor(cargo.guild, AuditLogEvent.RoleCreate, cargo.id));
        await enviar(cargo.guild, "cargos_criado", e);
    }));

    client.on("roleDelete", seguro("cargo apagado", async cargo => {
        if (!(await ligado(cargo.guild.id, "cargos_apagado"))) return;

        const e = new EmbedBuilder().setTitle("🗑️ Cargo apagado").setColor(0xED4245)
            .addFields({ name: "🎭 Cargo", value: `${cargo.name}\n\`${cargo.id}\``, inline: true }, { name: "🎨 Cor", value: corHex(cargo.color), inline: true })
            .setTimestamp();

        comExecutor(e, await executor(cargo.guild, AuditLogEvent.RoleDelete, cargo.id));
        await enviar(cargo.guild, "cargos_apagado", e);
    }));

    client.on("roleUpdate", seguro("cargo editado", async (antes, depois) => {
        if (!(await ligado(depois.guild.id, "cargos_editado"))) return;

        const m = mudancasCargo(antes, depois);

        if (!m.length) return; // mudou só a posição, por exemplo

        const e = new EmbedBuilder().setTitle("✏️ Cargo editado").setColor(0xFEE75C)
            .setDescription(cortar(m.join("\n"), 4000))
            .addFields({ name: "🎭 Cargo", value: `${depois}\n\`${depois.id}\``, inline: true })
            .setTimestamp();

        comExecutor(e, await executor(depois.guild, AuditLogEvent.RoleUpdate, depois.id));
        await enviar(depois.guild, "cargos_editado", e);
    }));

    client.on("inviteCreate", seguro("convite criado", async convite => {
        if (!convite.guild || !(await ligado(convite.guild.id, "convites_criado"))) return;

        const e = new EmbedBuilder().setTitle("➕ Convite criado").setColor(0x57F287)
            .addFields(
                { name: "🔗 Código", value: `\`${convite.code}\``, inline: true },
                { name: "📺 Canal", value: convite.channel ? `${convite.channel}` : "—", inline: true },
                { name: "⏳ Validade", value: duracao(convite.maxAge), inline: true },
                { name: "🔢 Usos máximos", value: convite.maxUses ? String(convite.maxUses) : "ilimitado", inline: true }
            )
            .setTimestamp();

        if (convite.inviter) e.addFields({ name: "👤 Criado por", value: `${convite.inviter}\n\`${convite.inviter.id}\``, inline: true });

        await enviar(convite.guild, "convites_criado", e);
    }));

    client.on("inviteDelete", seguro("convite apagado", async convite => {
        if (!convite.guild || !(await ligado(convite.guild.id, "convites_apagado"))) return;

        const e = new EmbedBuilder().setTitle("🗑️ Convite apagado").setColor(0xED4245)
            .addFields({ name: "🔗 Código", value: `\`${convite.code}\``, inline: true }, { name: "📺 Canal", value: convite.channel ? `${convite.channel}` : "—", inline: true })
            .setTimestamp();

        await enviar(convite.guild, "convites_apagado", e);
    }));
}

module.exports = { GRUPOS, iniciar, _teste: { embedEntrada, embedSaida, mudancasCanal, mudancasCargo, duracao, ligado, cache } };
