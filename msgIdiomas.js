// =====================================================
// 🌍 MENSAGENS EM VÁRIOS IDIOMAS
// =====================================================
// A mensagem sai no canal no idioma padrão, com um menu de idiomas.
// Quem escolhe um idioma recebe o texto traduzido só para si (resposta privada).

const { ChannelType, MessageFlags } = require("discord.js");

const { mysqlPool } = require("./database/database.js");
const trad = require("./traducao.js");

const MAX_MENSAGENS = 30;
const MAX_IDIOMAS = 18;

const LIMITES = { nome: 100, texto: 1900, titulo: 256, descricao: 4000, rodape: 2048 };

const PREFIXO_MENU = "mi:";

let tabelaPronta = null;

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS msgs_idiomas (
                id INT AUTO_INCREMENT PRIMARY KEY,
                guild_id VARCHAR(30) NOT NULL,
                nome VARCHAR(100) NOT NULL,
                formato VARCHAR(10) NOT NULL,
                canal_id VARCHAR(30) NULL,
                mensagem_id VARCHAR(30) NULL,
                padrao VARCHAR(8) NOT NULL,
                dados LONGTEXT NOT NULL,
                criado_por VARCHAR(30) NULL,
                criado_em BIGINT NOT NULL,
                atualizado_em BIGINT NOT NULL,
                INDEX (guild_id)
            )
        `).catch(erro => {
            tabelaPronta = null;
            throw erro;
        });
    }

    return tabelaPronta;
}

function ehTexto(canal) {
    return canal?.type === ChannelType.GuildText || canal?.type === ChannelType.GuildAnnouncement;
}

function urlOk(s) {
    try {
        const u = new URL(s);

        return u.protocol === "http:" || u.protocol === "https:";
    } catch {
        return false;
    }
}

function infoIdioma(codigo) {
    return trad.IDIOMAS.find(i => i.codigo === codigo);
}

function lerDados(linha) {
    try {
        const d = JSON.parse(linha.dados);

        return d && typeof d === "object" ? d : {};
    } catch {
        return {};
    }
}

function linhaParaApi(l) {
    const d = lerDados(l);

    return {
        id: String(l.id),
        nome: l.nome,
        formato: l.formato,
        padrao: l.padrao,
        idiomas: Array.isArray(d.idiomas) ? d.idiomas : [],
        cor: d.cor || "#5865F2",
        imagem: d.imagem || "",
        thumbnail: d.thumbnail || "",
        textos: d.textos || {},
        canal_id: l.canal_id || null,
        enviado: !!(l.canal_id && l.mensagem_id),
        link: l.canal_id && l.mensagem_id ? `https://discord.com/channels/${l.guild_id}/${l.canal_id}/${l.mensagem_id}` : null
    };
}

async function ler(guild) {
    await prepararTabela();

    const [linhas] = await mysqlPool.query(
        "SELECT * FROM msgs_idiomas WHERE guild_id = ? ORDER BY id DESC LIMIT ?",
        [guild.id, MAX_MENSAGENS + 1]
    );

    return {
        max: MAX_MENSAGENS,
        idiomas: trad.IDIOMAS,
        limites: LIMITES,
        mensagens: linhas.slice(0, MAX_MENSAGENS).map(linhaParaApi),
        canais: [...guild.channels.cache.values()]
            .filter(ehTexto)
            .sort((a, b) => a.rawPosition - b.rawPosition)
            .map(c => ({ id: c.id, nome: c.name }))
    };
}

// ---------- validação ----------

function validar(guild, corpo) {
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return { erro: "Dados inválidos." };

    const permitidas = ["nome", "formato", "canal_id", "padrao", "idiomas", "cor", "imagem", "thumbnail", "textos"];

    for (const k of Object.keys(corpo)) {
        if (!permitidas.includes(k)) return { erro: `Opção desconhecida: ${String(k).slice(0, 40)}` };
    }

    const nome = typeof corpo.nome === "string" && corpo.nome.trim() ? corpo.nome.trim() : "Mensagem";

    if (nome.length > LIMITES.nome) return { erro: `"Nome" passou do limite de ${LIMITES.nome} caracteres.` };

    if (!["texto", "embed"].includes(corpo.formato)) return { erro: "Escolha o formato: texto normal ou embed." };

    if (typeof corpo.canal_id !== "string" || !ehTexto(guild.channels.cache.get(corpo.canal_id))) {
        return { erro: "Escolha um canal de texto válido." };
    }

    if (!Array.isArray(corpo.idiomas) || corpo.idiomas.length < 2) return { erro: "Escolha pelo menos 2 idiomas." };
    if (corpo.idiomas.length > MAX_IDIOMAS) return { erro: `O máximo é ${MAX_IDIOMAS} idiomas.` };

    const idiomas = [];

    for (const c of corpo.idiomas) {
        if (typeof c !== "string" || !trad.CODIGOS.has(c)) return { erro: "Idioma inválido na lista." };
        if (!idiomas.includes(c)) idiomas.push(c);
    }

    if (idiomas.length < 2) return { erro: "Escolha pelo menos 2 idiomas diferentes." };

    if (!idiomas.includes(corpo.padrao)) return { erro: "O idioma padrão precisa estar entre os idiomas escolhidos." };

    const cor = typeof corpo.cor === "string" ? corpo.cor.trim() : "#5865F2";

    if (!/^#[0-9a-f]{6}$/i.test(cor)) return { erro: "Cor inválida. Use o formato #RRGGBB." };

    const links = {};

    for (const k of ["imagem", "thumbnail"]) {
        const v = corpo[k] ?? "";

        if (typeof v !== "string") return { erro: "Link inválido." };

        const s = v.trim();

        if (s.length > 1000) return { erro: "Link grande demais." };
        if (s && !urlOk(s)) return { erro: "Os links precisam começar com http:// ou https://" };

        links[k] = s;
    }

    if (!corpo.textos || typeof corpo.textos !== "object" || Array.isArray(corpo.textos)) return { erro: "Faltam os textos." };

    const textos = {};

    for (const c of idiomas) {
        const t = corpo.textos[c];
        const bonito = infoIdioma(c).nome;

        if (!t || typeof t !== "object") return { erro: `Falta o texto em ${bonito}.` };

        const limpo = {};

        for (const k of corpo.formato === "texto" ? ["texto"] : ["titulo", "descricao", "rodape"]) {
            const v = t[k] ?? "";

            if (typeof v !== "string") return { erro: `Texto inválido em ${bonito}.` };
            if (v.length > LIMITES[k]) return { erro: `${bonito}: "${k}" passou do limite de ${LIMITES[k]} caracteres.` };

            limpo[k] = v.trim();
        }

        if (corpo.formato === "texto" && !limpo.texto) return { erro: `Falta o texto em ${bonito}.` };

        if (corpo.formato === "embed" && !limpo.titulo && !limpo.descricao) {
            return { erro: `Falta o título ou a descrição em ${bonito}.` };
        }

        textos[c] = limpo;
    }

    return {
        nome,
        formato: corpo.formato,
        canalId: corpo.canal_id,
        padrao: corpo.padrao,
        dados: { idiomas, cor: cor.toUpperCase(), imagem: links.imagem, thumbnail: links.thumbnail, textos }
    };
}

// ---------- montagem da mensagem ----------

function conteudoDe(formato, dados, codigo) {
    const t = dados.textos?.[codigo] || {};

    if (formato === "texto") {
        return { content: t.texto || "…" };
    }

    const embed = { color: parseInt(String(dados.cor || "#5865F2").slice(1), 16) };

    if (t.titulo) embed.title = t.titulo;
    if (t.descricao) embed.description = t.descricao;
    if (t.rodape) embed.footer = { text: t.rodape };
    if (dados.imagem) embed.image = { url: dados.imagem };
    if (dados.thumbnail) embed.thumbnail = { url: dados.thumbnail };

    return { embeds: [embed] };
}

function menuDeIdiomas(id, dados) {
    return {
        type: 1,
        components: [{
            type: 3,
            custom_id: PREFIXO_MENU + id,
            placeholder: "🌍 Idioma / Language",
            min_values: 1,
            max_values: 1,
            options: dados.idiomas.map(c => {
                const i = infoIdioma(c);

                return { label: i.nome, value: c, emoji: { name: i.bandeira } };
            })
        }]
    };
}

async function buscarMensagem(guild, linha) {
    if (!linha?.canal_id || !linha?.mensagem_id) return null;

    const canal = await guild.channels.fetch(linha.canal_id).catch(() => null);

    if (!canal?.isTextBased?.()) return null;

    return canal.messages.fetch(linha.mensagem_id).catch(() => null);
}

// Posta (ou edita) a mensagem. `id` é o id da linha no banco.
async function publicar(guild, linhaAntiga, canalId, v, id) {
    const canal = await guild.channels.fetch(canalId).catch(() => null);

    if (!canal || !ehTexto(canal)) return { erro: "O canal escolhido não existe ou não é um canal de texto." };

    const base = conteudoDe(v.formato, v.dados, v.padrao);
    const payload = { ...base, components: [menuDeIdiomas(id, v.dados)] };

    try {
        let mensagem = await buscarMensagem(guild, linhaAntiga);

        if (mensagem && mensagem.channel.id !== canal.id) {
            await mensagem.delete().catch(() => { });
            mensagem = null;
        }

        if (mensagem) {
            await mensagem.edit({
                content: base.content ?? null,
                embeds: base.embeds || [],
                components: payload.components
            });

            return { mensagem, editado: true };
        }

        return { mensagem: await canal.send(payload), editado: false };
    } catch (e) {
        console.error("❌ Painel (idiomas) ao enviar:", e?.message || e);

        return { erro: "Não consegui enviar a mensagem. Confira se o bot pode ver, enviar mensagens e inserir links nesse canal." };
    }
}

// ---------- ações do painel ----------

async function criar(guild, corpo, usuarioId) {
    const v = validar(guild, corpo);

    if (v.erro) return v;

    await prepararTabela();

    const [[{ total }]] = await mysqlPool.query(
        "SELECT COUNT(*) AS total FROM msgs_idiomas WHERE guild_id = ?",
        [guild.id]
    );

    if (Number(total) >= MAX_MENSAGENS) return { erro: `Limite de ${MAX_MENSAGENS} mensagens por servidor. Apague alguma antes.` };

    const agora = Date.now();

    // cria a linha primeiro para ter o id do menu
    const [r] = await mysqlPool.query(
        `INSERT INTO msgs_idiomas
            (guild_id, nome, formato, canal_id, mensagem_id, padrao, dados, criado_por, criado_em, atualizado_em)
         VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)`,
        [guild.id, v.nome, v.formato, v.padrao, JSON.stringify(v.dados), usuarioId || null, agora, agora]
    );

    const id = String(r.insertId);
    const env = await publicar(guild, null, v.canalId, v, id);

    if (env.erro) {
        await mysqlPool.query("DELETE FROM msgs_idiomas WHERE id = ? AND guild_id = ?", [id, guild.id]).catch(() => { });

        return env;
    }

    await mysqlPool.query(
        "UPDATE msgs_idiomas SET canal_id = ?, mensagem_id = ? WHERE id = ? AND guild_id = ?",
        [env.mensagem.channel.id, env.mensagem.id, id, guild.id]
    );

    return { ok: true, id };
}

async function carregar(guild, id) {
    if (!/^\d{1,20}$/.test(String(id))) return null;

    await prepararTabela();

    const [linhas] = await mysqlPool.query(
        "SELECT * FROM msgs_idiomas WHERE id = ? AND guild_id = ?",
        [id, guild.id]
    );

    return linhas[0] || null;
}

async function salvar(guild, id, corpo) {
    const antiga = await carregar(guild, id);

    if (!antiga) return { erro: "Mensagem não encontrada." };

    const v = validar(guild, corpo);

    if (v.erro) return v;

    const env = await publicar(guild, antiga, v.canalId, v, String(id));

    if (env.erro) return env;

    await mysqlPool.query(
        `UPDATE msgs_idiomas SET nome = ?, formato = ?, canal_id = ?, mensagem_id = ?, padrao = ?, dados = ?, atualizado_em = ?
         WHERE id = ? AND guild_id = ?`,
        [v.nome, v.formato, env.mensagem.channel.id, env.mensagem.id, v.padrao, JSON.stringify(v.dados), Date.now(), id, guild.id]
    );

    return { ok: true, id: String(id), editado: env.editado };
}

async function excluir(guild, id) {
    const linha = await carregar(guild, id);

    if (!linha) return { erro: "Mensagem não encontrada." };

    const m = await buscarMensagem(guild, linha);

    if (m) await m.delete().catch(() => { });

    await mysqlPool.query("DELETE FROM msgs_idiomas WHERE id = ? AND guild_id = ?", [id, guild.id]);

    return { ok: true };
}

// ---------- tradução pelo painel ----------

const pedidosPorServidor = new Map();

function limiteDePedidos(guildId) {
    const agora = Date.now();
    const lista = (pedidosPorServidor.get(guildId) || []).filter(t => agora - t < 60000);

    if (lista.length >= 12) {
        pedidosPorServidor.set(guildId, lista);

        return false;
    }

    lista.push(agora);
    pedidosPorServidor.set(guildId, lista);

    return true;
}

// corpo: { de, para: [codigos], campos: { texto } ou { titulo, descricao, rodape } }
async function traduzirParaPainel(guild, corpo) {
    if (!corpo || typeof corpo !== "object") return { erro: "Dados inválidos." };

    const { de, para, campos } = corpo;

    if (typeof de !== "string" || !trad.CODIGOS.has(de)) return { erro: "Idioma de origem inválido." };

    if (!Array.isArray(para) || !para.length || para.length > MAX_IDIOMAS || para.some(c => typeof c !== "string" || !trad.CODIGOS.has(c))) {
        return { erro: "Lista de idiomas inválida." };
    }

    if (!campos || typeof campos !== "object") return { erro: "Nada para traduzir." };

    const chaves = ["texto", "titulo", "descricao", "rodape"].filter(k => typeof campos[k] === "string" && campos[k].trim());

    if (!chaves.length) return { erro: "Escreva o texto no idioma padrão antes de traduzir." };

    const total = chaves.reduce((s, k) => s + campos[k].length, 0);

    if (total > 6000) return { erro: "O texto está grande demais para traduzir de uma vez (máximo 6000 caracteres)." };

    if (!limiteDePedidos(guild.id)) return { erro: "Muitas traduções seguidas. Espere um minuto e tente de novo." };

    const destinos = [...new Set(para)].filter(c => c !== de);
    const traducoes = {};
    const falhas = [];

    // 3 idiomas por vez, para não sobrecarregar o tradutor
    for (let i = 0; i < destinos.length; i += 3) {
        await Promise.all(destinos.slice(i, i + 3).map(async codigo => {
            try {
                const saida = {};

                for (const k of chaves) {
                    saida[k] = await trad.traduzir(campos[k], de, codigo);
                }

                traducoes[codigo] = saida;
            } catch (e) {
                falhas.push(codigo);
            }
        }));
    }

    if (!Object.keys(traducoes).length) {
        return { erro: "O tradutor automático não respondeu agora. Tente de novo em instantes ou cole os textos prontos." };
    }

    return { ok: true, traducoes, falhas };
}

// ---------- menu no Discord ----------

async function tratarMenu(interaction) {
    if (
        !interaction.isStringSelectMenu?.() ||
        typeof interaction.customId !== "string" ||
        !interaction.customId.startsWith(PREFIXO_MENU)
    ) {
        return;
    }

    const id = interaction.customId.slice(PREFIXO_MENU.length);
    const escolhido = interaction.values?.[0];

    const responder = texto => interaction.reply({ content: texto, flags: MessageFlags.Ephemeral }).catch(() => { });

    if (!/^\d{1,20}$/.test(id) || !interaction.guildId) {
        return responder("Essa mensagem não está mais disponível.");
    }

    await prepararTabela();

    const [linhas] = await mysqlPool.query(
        "SELECT * FROM msgs_idiomas WHERE id = ? AND guild_id = ?",
        [id, interaction.guildId]
    );

    const linha = linhas[0];

    if (!linha) return responder("Essa mensagem não está mais disponível.");

    const dados = lerDados(linha);

    if (!dados.idiomas?.includes(escolhido)) return responder("Idioma indisponível.");

    const conteudo = conteudoDe(linha.formato, dados, escolhido);

    await interaction.reply({
        ...conteudo,
        allowedMentions: { parse: [] },
        flags: MessageFlags.Ephemeral
    }).catch(e => console.error("❌ Menu de idiomas:", e?.message || e));
}

const clientesOuvindo = new WeakSet();

function iniciar(client) {
    if (!client || typeof client.on !== "function" || clientesOuvindo.has(client)) return;

    clientesOuvindo.add(client);

    client.on("interactionCreate", interaction => {
        tratarMenu(interaction).catch(erro => {
            console.error("❌ Erro no menu de idiomas:", erro);
        });
    });
}

module.exports = { ler, criar, salvar, excluir, traduzirParaPainel, iniciar, _teste: { validar, conteudoDe, menuDeIdiomas, tratarMenu } };
