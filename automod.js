// =====================================================
// 🛡️ AUTOMODERAÇÃO
// =====================================================
// Apaga mensagens que quebram as regras ligadas no site (aba Automod):
// spam, convites, links, menções em massa, CAPS e palavras proibidas.
// Quem tem Administrador / Gerenciar mensagens / Gerenciar servidor é ignorado.

const { EmbedBuilder, PermissionFlagsBits } = require("discord.js");

const cfg = require("./modulosConfig.js");

const NOME = "automod";

const ESQUEMA = [
    { chave: "ativo", tipo: "bool", rotulo: "Ligar a automoderação", padrao: false },

    { chave: "spam", tipo: "bool", rotulo: "Anti-spam", dica: "Apaga quem manda muitas mensagens em pouco tempo.", padrao: true, secao: "📏 Regras" },
    { chave: "spam_msgs", tipo: "numero", rotulo: "Spam: mensagens", dica: "Quantas mensagens contam como spam.", padrao: 5, min: 3, max: 20 },
    { chave: "spam_seg", tipo: "numero", rotulo: "Spam: em quantos segundos", padrao: 5, min: 2, max: 30 },
    { chave: "convites", tipo: "bool", rotulo: "Bloquear convites de outros servidores", padrao: true },
    { chave: "links", tipo: "bool", rotulo: "Bloquear links", padrao: false },
    { chave: "links_permitidos", tipo: "lista", rotulo: "Sites permitidos", dica: "Um por linha, só o domínio (ex.: youtube.com). Vale quando “Bloquear links” está ligado.", max_itens: 50 },
    { chave: "mencoes", tipo: "bool", rotulo: "Bloquear menções em massa", padrao: true },
    { chave: "mencoes_max", tipo: "numero", rotulo: "Máximo de menções por mensagem", padrao: 5, min: 2, max: 30 },
    { chave: "caps", tipo: "bool", rotulo: "Bloquear mensagens em CAPS LOCK", padrao: false },
    { chave: "caps_pct", tipo: "numero", rotulo: "CAPS: % de letras maiúsculas", dica: "Só vale para mensagens com 12 letras ou mais.", padrao: 70, min: 50, max: 100 },
    { chave: "palavras", tipo: "lista", rotulo: "Palavras e expressões proibidas", dica: "Uma por linha. Não diferencia maiúsculas nem acentos.", max_itens: 200 },

    { chave: "acao", tipo: "select", rotulo: "O que fazer", padrao: "apagar_avisar", secao: "⚖️ Punição", opcoes: [
        { valor: "apagar", nome: "Só apagar a mensagem" },
        { valor: "apagar_avisar", nome: "Apagar e avisar a pessoa no canal" },
        { valor: "apagar_castigar", nome: "Apagar e deixar de castigo (timeout)" }
    ] },
    { chave: "castigo_min", tipo: "numero", rotulo: "Minutos de castigo", padrao: 5, min: 1, max: 1440 },

    { chave: "cargos_isentos", tipo: "cargos", rotulo: "Cargos que a automoderação ignora", secao: "🚪 Exceções" },
    { chave: "canais_isentos", tipo: "canais", rotulo: "Canais que a automoderação ignora" },
    { chave: "canal_log", tipo: "canal", rotulo: "Canal para registrar as punições (opcional)" }
];

const PADRAO = cfg.padraoDoEsquema(ESQUEMA);

const MOTIVOS = {
    spam: "mandar mensagens rápido demais (spam)",
    convite: "divulgar convite de outro servidor",
    link: "mandar links não permitidos",
    mencoes: "marcar gente demais numa mensagem",
    caps: "escrever tudo em maiúsculas",
    palavra: "usar uma palavra proibida"
};

const ISENTOS = [
    PermissionFlagsBits.Administrator,
    PermissionFlagsBits.ManageMessages,
    PermissionFlagsBits.ManageGuild
];

const recentes = new Map();     // guild:user -> [{ t, mensagem }]
const ultimoAviso = new Map();  // guild:user -> quando avisamos

function normalizar(texto) {
    return String(texto || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
}

function escaparRegex(t) {
    return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const CONVITE = /(?:discord(?:app)?\.com\/invite|discord\.gg|discord\.me|dsc\.gg)\/[\w-]+/i;

function dominiosDoTexto(texto) {
    const achados = String(texto || "").match(/(?:https?:\/\/|www\.)[^\s<>]+/gi) || [];

    return achados.map(a => {
        try {
            return new URL(/^https?:/i.test(a) ? a : `http://${a}`).hostname.toLowerCase().replace(/^www\./, "");
        } catch {
            return null;
        }
    }).filter(Boolean);
}

// Devolve { motivo } com a primeira regra quebrada, ou null. (Spam é tratado à parte.)
function analisar(texto, mencoes, config) {
    const conteudo = String(texto || "");

    if (config.convites && CONVITE.test(conteudo)) return { motivo: "convite" };

    if (config.links) {
        const permitidos = (config.links_permitidos || []).map(d => d.replace(/^www\./, ""));

        const proibido = dominiosDoTexto(conteudo).some(
            host => !permitidos.some(p => host === p || host.endsWith(`.${p}`))
        );

        if (proibido) return { motivo: "link" };
    }

    if (config.palavras?.length) {
        const limpo = normalizar(conteudo);

        const bateu = config.palavras.some(p => {
            const alvo = normalizar(p).trim();

            return alvo && new RegExp(`(^|[^a-z0-9])${escaparRegex(alvo)}($|[^a-z0-9])`).test(limpo);
        });

        if (bateu) return { motivo: "palavra" };
    }

    if (config.mencoes && mencoes >= config.mencoes_max) return { motivo: "mencoes" };

    if (config.caps) {
        const letras = conteudo.replace(/<[^>]+>|https?:\/\/\S+|[^A-Za-zÀ-ÿ]/g, "");

        if (letras.length >= 12) {
            const maiusculas = letras.replace(/[^A-ZÀ-ÖØ-Þ]/g, "").length;

            if ((maiusculas / letras.length) * 100 >= config.caps_pct) return { motivo: "caps" };
        }
    }

    return null;
}

function ehIsento(message, config) {
    const membro = message.member;

    if (!membro) return true;

    if (ISENTOS.some(p => membro.permissions.has(p))) return true;

    if ((config.canais_isentos || []).includes(message.channelId)) return true;

    if ((config.cargos_isentos || []).some(id => membro.roles.cache.has(id))) return true;

    return false;
}

// Registra a mensagem e diz se virou spam (devolve as mensagens do surto).
function registrarSpam(message, config, agora = Date.now()) {
    const chave = `${message.guildId}:${message.author.id}`;
    const janela = config.spam_seg * 1000;
    const lista = (recentes.get(chave) || []).filter(x => agora - x.t <= janela);

    lista.push({ t: agora, mensagem: message });

    if (lista.length >= config.spam_msgs) {
        recentes.delete(chave);

        return lista.map(x => x.mensagem);
    }

    recentes.set(chave, lista);

    return null;
}

async function punir(message, config, motivo, apagar) {
    for (const m of apagar) {
        await m.delete().catch(() => { });
    }

    const membro = message.member;
    const chave = `${message.guildId}:${message.author.id}`;
    let castigou = false;

    if (config.acao === "apagar_castigar" && membro?.moderatable) {
        castigou = await membro
            .timeout(config.castigo_min * 60 * 1000, `Automod: ${MOTIVOS[motivo]}`)
            .then(() => true, () => false);
    }

    const agora = Date.now();

    if (config.acao !== "apagar" && agora - (ultimoAviso.get(chave) || 0) > 10000) {
        ultimoAviso.set(chave, agora);

        const aviso = await message.channel.send({
            content: `🛡️ <@${message.author.id}>, sua mensagem foi apagada por ${MOTIVOS[motivo]}.${castigou ? ` Você ficou de castigo por **${config.castigo_min} min**.` : ""}`,
            allowedMentions: { users: [message.author.id] }
        }).catch(() => null);

        if (aviso) setTimeout(() => aviso.delete().catch(() => { }), 8000).unref?.();
    }

    if (config.canal_log) {
        const canal = message.guild.channels.cache.get(config.canal_log);

        if (canal?.isTextBased()) {
            const trecho = String(message.content || "").slice(0, 900) || "*sem texto*";

            canal.send({
                embeds: [new EmbedBuilder()
                    .setColor(0xE67E22)
                    .setTitle("🛡️ Automoderação")
                    .setDescription(`**Pessoa:** <@${message.author.id}> (${message.author.tag})\n**Canal:** <#${message.channelId}>\n**Motivo:** ${MOTIVOS[motivo]}${castigou ? `\n**Castigo:** ${config.castigo_min} min` : ""}`)
                    .addFields({ name: "Mensagem", value: trecho.replace(/`/g, "'") })
                    .setTimestamp()],
                allowedMentions: { parse: [] }
            }).catch(() => { });
        }
    }
}

async function tratar(message, editada = false) {
    if (!message.guild || !message.author || message.author.bot || message.webhookId || message.system) return;

    const config = await cfg.ler(message.guildId, NOME, PADRAO);

    if (!config.ativo || ehIsento(message, config)) return;

    const eu = message.guild.members.me;

    if (!eu || !message.channel.permissionsFor(eu)?.has(PermissionFlagsBits.ManageMessages)) return;

    const mencoes = message.mentions.users.size + message.mentions.roles.size;
    const resultado = analisar(message.content, mencoes, config);

    if (resultado) {
        return punir(message, config, resultado.motivo, [message]);
    }

    if (config.spam && !editada) {
        const surto = registrarSpam(message, config);

        if (surto) return punir(message, config, "spam", surto);
    }
}

function iniciar(client) {
    client.on("messageCreate", message => {
        tratar(message).catch(e => console.error("❌ Automod:", e?.message || e));
    });

    client.on("messageUpdate", (antiga, nova) => {
        if (nova.content == null || antiga.content === nova.content) return;

        tratar(nova, true).catch(e => console.error("❌ Automod:", e?.message || e));
    });

    // Limpa a memória do anti-spam de vez em quando.
    setInterval(() => {
        const limite = Date.now() - 60 * 1000;

        for (const [chave, lista] of recentes) {
            if (!lista.length || lista[lista.length - 1].t < limite) recentes.delete(chave);
        }

        for (const [chave, quando] of ultimoAviso) {
            if (quando < limite) ultimoAviso.delete(chave);
        }
    }, 60 * 1000).unref();
}

module.exports = {
    TITULO: "🛡️ Automoderação",
    INTRO: "O bot apaga sozinho mensagens que quebram as regras abaixo. Precisa da permissão “Gerenciar mensagens” (e “Silenciar membros” para o castigo). Quem é administrador ou moderador nunca é punido.",
    ESQUEMA,
    PADRAO,
    iniciar,
    _teste: { analisar, normalizar, registrarSpam, tratar, recentes }
};
