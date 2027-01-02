const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ChannelSelectMenuBuilder,
    ChannelType,
    StringSelectMenuBuilder,
    PermissionFlagsBits,
    InteractionContextType,
    MessageFlags
} = require("discord.js");

const { pool } = require("../database/database");
const { cartao, enviarV2 } = require("../v2.js");

const sessoes = new Map();

// ================================
// 😀 EMOJIS DO SORTEIO
// ================================
// Emojis usados em vários comandos vêm de emojis.js (troque lá).
// Os outros ficam aqui: para trocar, coloque o código do emoji
// (use /emojiinfo) ou um emoji normal.

const emojis = require("../emojis.js");
const regrasMod = require("../sorteioRegras.js");

const EMOJIS = {
    trofeu: "<:WumpusTrophy:1546214016031129703>",
    relogio: emojis.relogio,
    ingresso: "<:Ticket:1528578970218533054>",
    trancar: emojis.trancar,
    erro: emojis.erro
};

// Mostra o horário no fuso de cada pessoa, com contagem
// automática. Se não conseguir converter, usa o texto antigo.
function horarioDiscord(data, horario) {
    const timestamp =
        converterData(data, horario);

    if (!timestamp) {
        return `${data} às ${horario}`;
    }

    const segundos =
        Math.floor(timestamp / 1000);

    return (
        `<t:${segundos}:F>\n` +
        `(<t:${segundos}:R>)`
    );
}

// ================================
// 🗄️ BANCO
// ================================

async function garantirColunaSorteios(
    nomeColuna,
    definicao
) {
    const resultado =
        await pool.query(
            `
            SELECT COUNT(*) AS total
            FROM information_schema.COLUMNS
            WHERE
                TABLE_SCHEMA = DATABASE()
                AND TABLE_NAME = 'sorteios'
                AND COLUMN_NAME = $1
            `,
            [
                nomeColuna
            ]
        );

    const colunaExiste =
        Number(
            resultado.rows[0]?.total
        ) > 0;

    if (colunaExiste) {
        return;
    }

    try {
        await pool.query(`
            ALTER TABLE sorteios
            ADD COLUMN ${nomeColuna} ${definicao}
        `);

        console.log(
            `💾 Coluna ${nomeColuna} criada com sucesso.`
        );

    } catch (erro) {
        if (
            erro?.code === "ER_DUP_FIELDNAME" ||
            erro?.errno === 1060
        ) {
            console.log(
                `💾 Coluna ${nomeColuna} já existia.`
            );

            return;
        }

        throw erro;
    }
}

async function prepararBanco() {
    try {
        await garantirColunaSorteios(
            "criador_id",
            "VARCHAR(30)"
        );

        await garantirColunaSorteios(
            "mensagem_id",
            "VARCHAR(30)"
        );

        await garantirColunaSorteios(
            "mostrar_participantes",
            "BOOLEAN NOT NULL DEFAULT FALSE"
        );

        await garantirColunaSorteios(
            "encerrado_em",
            "BIGINT"
        );

        await garantirColunaSorteios(
            "autor_nome",
            "VARCHAR(256)"
        );

        await garantirColunaSorteios(
            "autor_icone",
            "TEXT"
        );

        await garantirColunaSorteios(
            "rodape",
            "VARCHAR(2048)"
        );

        await garantirColunaSorteios(
            "rodape_icone",
            "TEXT"
        );

        await garantirColunaSorteios(
            "premio",
            "VARCHAR(1024)"
        );

        // "embed" (clássico) ou "v2" (Componentes V2)
        await garantirColunaSorteios(
            "estilo",
            "VARCHAR(10) NOT NULL DEFAULT 'embed'"
        );

        // regras por cargo (JSON): permitidos, bloqueados, bonus e min_dias
        await garantirColunaSorteios(
            "regras",
            "TEXT NULL"
        );

        console.log(
            "💾 Banco de sorteios preparado."
        );

        return true;

    } catch (erro) {
        console.error(
            "❌ Erro ao preparar banco de sorteios:",
            erro
        );

        return false;
    }
}

// ================================
// ⚙️ CONFIG
// ================================

function criarConfig(
    guildId,
    usuarioId
) {
    return {
        guildId,
        usuarioId,

        canalId: null,

        titulo: "",
        descricao: "",
        cor: "5865F2",

        imagem: null,
        thumbnail: null,

        autor: null,
        autorIcone: null,
        rodape: null,
        rodapeIcone: null,
        premio: null,

        estilo: "embed",

        data: null,
        horario: null,

        vencedores: 1,
        mostrarParticipantes: false,
        marcarEveryone: false,

        sorteioId: null,

        painelMensagemId: null,
        painelCanalId: null,

        sorteioEncerrado: false
    };
}

function criarConfigDoSorteio(
    sorteio,
    usuarioId,
    guildId
) {
    const config =
        criarConfig(
            guildId,
            usuarioId
        );

    config.canalId =
        sorteio.canal_id;

    config.titulo =
        sorteio.titulo || "";

    config.descricao =
        sorteio.descricao || "";

    config.cor =
        sorteio.cor || "5865F2";

    config.imagem =
        sorteio.imagem || null;

    config.thumbnail =
        sorteio.thumbnail || null;

    config.autor =
        sorteio.autor_nome || null;

    config.autorIcone =
        sorteio.autor_icone || null;

    config.rodape =
        sorteio.rodape || null;

    config.rodapeIcone =
        sorteio.rodape_icone || null;

    config.premio =
        sorteio.premio || null;

    config.estilo =
        sorteio.estilo === "v2"
            ? "v2"
            : "embed";

    config.regras =
        regrasMod.normalizar(
            sorteio.regras
        );

    config.vencedores =
        Math.min(
            Math.max(
                Number(
                    sorteio.vencedores
                ) || 1,
                1
            ),
            20
        );

    config.mostrarParticipantes =
        Boolean(
            sorteio.mostrar_participantes
        );

    config.sorteioId =
        sorteio.id;

    config.sorteioEncerrado =
        Boolean(
            sorteio.encerrado
        );

    if (sorteio.encerra_em) {
        const data =
            formatarData(
                sorteio.encerra_em
            );

        config.data =
            data.data;

        config.horario =
            data.horario;
    }

    return config;
}

function normalizarCor(
    cor
) {
    if (!cor) {
        return 0x5865F2;
    }

    const valor =
        String(cor)
            .trim()
            .replace(
                "#",
                ""
            );

    if (
        !/^[0-9A-Fa-f]{6}$/.test(
            valor
        )
    ) {
        return 0x5865F2;
    }

    return parseInt(
        valor,
        16
    );
}

// ================================
// 🔗 URL / DADOS EXTRAS
// ================================

function validarURL(url) {
    try {
        const resultado = new URL(url);

        // O Discord só aceita http/https em imagens e ícones.
        return (
            resultado.protocol === "http:" ||
            resultado.protocol === "https:"
        );
    } catch {
        return false;
    }
}

async function salvarExtrasSorteio(
    id,
    guildId,
    config
) {
    await pool.query(
        `
        UPDATE sorteios
        SET autor_nome = $1,
            autor_icone = $2,
            rodape = $3,
            rodape_icone = $4,
            premio = $5,
            estilo = $6
        WHERE id = $7
          AND guild_id = $8
        `,
        [
            config.autor || null,
            config.autorIcone || null,
            config.rodape || null,
            config.rodapeIcone || null,
            config.premio || null,
            config.estilo === "v2" ? "v2" : "embed",
            id,
            guildId
        ]
    );
}

// ================================
// 🛠️ PAINEL
// ================================

function criarPainelSorteio(
    usuarioId,
    enviado = false,
    encerrado = false
) {
    const botoesSegundaLinha = [
        new ButtonBuilder()
            .setCustomId(
                `sorteio_data_${usuarioId}`
            )
            .setLabel(
                "Data e horário"
            )
            .setEmoji(
                "📅"
            )
            .setStyle(
                ButtonStyle.Secondary
            )
            .setDisabled(
                encerrado
            ),

        new ButtonBuilder()
            .setCustomId(
                `sorteio_participantes_${usuarioId}`
            )
            .setLabel(
                "Participantes"
            )
            .setEmoji(
                "👥"
            )
            .setStyle(
                ButtonStyle.Secondary
            )
            .setDisabled(
                encerrado
            ),

        new ButtonBuilder()
            .setCustomId(
                `sorteio_preview_${usuarioId}`
            )
            .setLabel(
                "Visualizar sorteio"
            )
            .setEmoji(
                "👀"
            )
            .setStyle(
                ButtonStyle.Success
            ),

        new ButtonBuilder()
            .setCustomId(
                `sorteio_enviar_${usuarioId}`
            )
            .setLabel(
                enviado
                    ? "Editar sorteio"
                    : "Enviar sorteio"
            )
            .setEmoji(
                enviado
                    ? "✏️"
                    : "🚀"
            )
            .setStyle(
                ButtonStyle.Primary
            )
            .setDisabled(
                encerrado
            )
    ];

    if (enviado) {
        botoesSegundaLinha.push(
            new ButtonBuilder()
                .setCustomId(
                    `sorteio_encerrar_${usuarioId}`
                )
                .setLabel(
                    "Encerrar sorteio"
                )
                .setEmoji(
                    "⏹️"
                )
                .setStyle(
                    ButtonStyle.Danger
                )
                .setDisabled(
                    encerrado
                )
        );
    }

    return [
        new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId(
                        `sorteio_config_${usuarioId}`
                    )
                    .setLabel(
                        "Configurar"
                    )
                    .setEmoji(
                        "⚙️"
                    )
                    .setStyle(
                        ButtonStyle.Primary
                    )
                    .setDisabled(
                        encerrado
                    ),

                new ButtonBuilder()
                    .setCustomId(
                        `sorteio_canal_${usuarioId}`
                    )
                    .setLabel(
                        "Escolher canal"
                    )
                    .setEmoji(
                        "📢"
                    )
                    .setStyle(
                        ButtonStyle.Secondary
                    )
                    .setDisabled(
                        enviado ||
                        encerrado
                    ),

                new ButtonBuilder()
                    .setCustomId(
                        `sorteio_vencedores_${usuarioId}`
                    )
                    .setLabel(
                        "Vencedores"
                    )
                    .setEmoji(
                        "🏆"
                    )
                    .setStyle(
                        ButtonStyle.Secondary
                    )
                    .setDisabled(
                        encerrado
                    ),

                new ButtonBuilder()
                    .setCustomId(
                        `sorteio_aparencia_${usuarioId}`
                    )
                    .setLabel(
                        "Aparência"
                    )
                    .setEmoji(
                        "🎨"
                    )
                    .setStyle(
                        ButtonStyle.Secondary
                    )
                    .setDisabled(
                        encerrado
                    ),

                // Avisar @everyone ao publicar (só antes de enviar)
                new ButtonBuilder()
                    .setCustomId(
                        `sorteio_everyone_${usuarioId}`
                    )
                    .setLabel(
                        sessoes.get(usuarioId)?.marcarEveryone
                            ? "@everyone: Sim"
                            : "@everyone: Não"
                    )
                    .setEmoji(
                        "📣"
                    )
                    .setStyle(
                        sessoes.get(usuarioId)?.marcarEveryone
                            ? ButtonStyle.Success
                            : ButtonStyle.Secondary
                    )
                    .setDisabled(
                        enviado ||
                        encerrado
                    )
            ),

        new ActionRowBuilder()
            .addComponents(
                ...botoesSegundaLinha
            )
    ];
}

function criarEmbedPainel(
    config
) {
    const encerrado =
        Boolean(
            config.sorteioEncerrado
        );

    return new EmbedBuilder()
        .setColor(
            encerrado
                ? 0xED4245
                : normalizarCor(
                    config.cor
                )
        )
        .setTitle(
            "🎉 Criador de Sorteio"
        )
        .setDescription(
            encerrado
                ? "🔴 Este sorteio já foi encerrado."
                : config.sorteioId
                    ? "⚙️ Sorteio já enviado. Altere as opções e clique em **✏️ Editar sorteio** para salvar."
                    : "Configure o sorteio usando os botões abaixo."
        )
        .addFields(
            {
                name: "📝 Título",
                value:
                    config.titulo ||
                    `${EMOJIS.erro} Não definido`
            },
            {
                name: "📄 Descrição",
                value:
                    config.descricao ||
                    `${EMOJIS.erro} Não definida`
            },
            {
                name: "🎨 Cor",
                value:
                    `#${String(
                        config.cor ||
                        "5865F2"
                    ).replace(
                        "#",
                        ""
                    )}`,
                inline: true
            },
            {
                name: `${EMOJIS.trofeu} Vencedores`,
                value:
                    String(
                        config.vencedores ||
                        1
                    ),
                inline: true
            },
            {
                name: "📢 Canal",
                value:
                    config.canalId
                        ? `<#${config.canalId}>`
                        : `${EMOJIS.erro} Não escolhido`,
                inline: true
            },
            {
                name: "👥 Participantes",
                value:
                    config.mostrarParticipantes
                        ? "🟢 Visíveis"
                        : "🔴 Ocultos",
                inline: true
            },
            {
                name: "📣 Avisar @everyone",
                value:
                    config.marcarEveryone
                        ? "🟢 Sim, ao publicar"
                        : "🔴 Não",
                inline: true
            },
            {
                name: `${EMOJIS.relogio} Encerramento`,
                value:
                    config.data &&
                    config.horario
                        ? horarioDiscord(config.data, config.horario)
                        : `${EMOJIS.erro} Não definido`
            },
            {
                name: "🎁 Prêmio",
                value:
                    config.premio ||
                    `${EMOJIS.erro} Não definido`,
                inline: true
            },
            {
                name: "✍️ Autor",
                value:
                    config.autor ||
                    `${EMOJIS.erro} Não definido`,
                inline: true
            },
            {
                name: "📝 Rodapé",
                value:
                    config.rodape ||
                    "Padrão",
                inline: true
            },
            {
                name: "📌 Status",
                value:
                    encerrado
                        ? "🔴 Sorteio encerrado"
                        : config.sorteioId
                            ? "🟢 Sorteio enviado"
                            : "🟡 Em configuração"
            }
        );
}

// ================================
// 🎉 EMBED DO SORTEIO
// ================================

const MEDALHAS = ["🥇", "🥈", "🥉"];

function listaPodio(ids) {
    return ids
        .map((id, i) => `${MEDALHAS[i] || "🎖️"} <@${id}>`)
        .join("\n");
}

function lerVencedoresIds(sorteio) {
    try {
        const v =
            typeof sorteio.vencedores_ids === "string"
                ? JSON.parse(sorteio.vencedores_ids)
                : sorteio.vencedores_ids;

        return Array.isArray(v) ? v.map(String) : [];
    } catch {
        return [];
    }
}

// Dados do membro que as regras usam
function dadosDoMembro(m) {
    if (!m) return null;

    const cargos = m.roles?.cache ? [...m.roles.cache.keys()] : (Array.isArray(m.roles) ? m.roles : []);

    return { cargos, entrouEm: Number(m.joinedTimestamp) || null };
}

async function buscarGuild(client, guildId) {
    return client.guilds.cache.get(String(guildId)) || await client.guilds.fetch(String(guildId)).catch(() => null);
}

async function avaliarMembro(client, sorteio, userId, membro) {
    let m = membro;

    if (!m || !m.roles) {
        const g = await buscarGuild(client, sorteio.guild_id);

        m = g ? await g.members.fetch(String(userId)).catch(() => null) : null;
    }

    if (!m) return { pode: false, motivo: "Não consegui conferir seus cargos agora. Tente de novo.", entradas: 0 };

    return regrasMod.avaliar(sorteio.regras, dadosDoMembro(m));
}

// Escolhe os vencedores respeitando as regras de cargo (e dando mais chance a quem tem bônus).
// Sem regras, é o sorteio de sempre. Quem saiu do servidor ou perdeu o direito é ignorado.
async function escolherVencedores(client, sorteio, lista, quantidade) {
    if (regrasMod.vazia(sorteio.regras)) return sortearVencedores(lista, quantidade);

    const g = await buscarGuild(client, sorteio.guild_id);

    if (!g) return sortearVencedores(lista, quantidade);

    const itens = [];
    let conseguiuConferir = false;

    for (let i = 0; i < lista.length; i += 100) {
        const grupo = lista.slice(i, i + 100).map(String);
        let membros;

        try {
            membros = await g.members.fetch({ user: grupo });
            conseguiuConferir = true;
        } catch {
            continue;
        }

        for (const id of grupo) {
            const m = membros.get(id);

            if (!m) continue;

            const a = regrasMod.avaliar(sorteio.regras, dadosDoMembro(m));

            if (a.pode) itens.push({ id, peso: a.entradas });
        }
    }

    // se o Discord não deixou conferir ninguém, não deixa o sorteio vazio
    if (!conseguiuConferir) return sortearVencedores(lista, quantidade);

    return regrasMod.sortearPonderado(itens, quantidade);
}

// Sorteio justo (embaralha de verdade) com no máximo 20 vencedores
function sortearVencedores(lista, quantidade) {
    const embaralhados = [...lista];

    for (let i = embaralhados.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));

        [embaralhados[i], embaralhados[j]] = [embaralhados[j], embaralhados[i]];
    }

    const total = Math.min(
        Math.max(Number(quantidade) || 1, 1),
        20,
        embaralhados.length
    );

    return embaralhados.slice(0, total);
}

function terminaEm(config) {
    const timestamp = converterData(config.data, config.horario);

    if (!timestamp) return `${config.data} às ${config.horario}`;

    const s = Math.floor(timestamp / 1000);

    return `<t:${s}:R> · <t:${s}:f>`;
}

function criarEmbedPreview(
    config,
    encerrado = false
) {
    const inscritos = Number(config.inscritos) || 0;
    const criadorId = config.criadorId || config.usuarioId || null;
    const vencedoresIds = Array.isArray(config.vencedoresIds) ? config.vencedoresIds : [];

    const base =
        String(
            config.descricao ||
            (encerrado ? "🏁 Sorteio encerrado." : "🎁 Participe deste sorteio!")
        ).slice(0, 2500);

    // Bloco de informações (estilo citação)
    const info = [];

    if (config.premio) info.push(`> 🏆 **Prêmio:** ${config.premio}`);

    info.push(`> 🥇 **Vencedores:** ${config.vencedores || 1}`);
    info.push(`> 🎟️ **Inscritos:** ${inscritos}`);

    if (criadorId) info.push(`> 👑 **Organizador:** <@${criadorId}>`);

    if (!encerrado) info.push(...regrasMod.linhas(config.regras));

    if (encerrado) {
        if (config.encerradoEm) {
            info.push(`> 🏁 **Encerrado:** <t:${Math.floor(Number(config.encerradoEm) / 1000)}:R>`);
        }
    } else if (config.data && config.horario) {
        info.push(`> ⏳ **Termina:** ${terminaEm(config)}`);
    }

    let descricao = `${base}\n\n${info.join("\n")}`;

    if (encerrado) {
        descricao +=
            "\n\n**🏅 Ganhadores**\n" +
            (
                vencedoresIds.length
                    ? listaPodio(vencedoresIds)
                    : "Ninguém participou desta vez. 😢"
            );
    }

    const embed =
        new EmbedBuilder()
            .setColor(
                encerrado
                    ? 0x4F545C
                    : normalizarCor(config.cor)
            )
            .setTitle(
                `${encerrado ? "🏁" : "🎁"} ${config.titulo || "Sorteio"}`
            )
            .setDescription(descricao.slice(0, 4000));

    if (config.autor) {
        const autor = { name: config.autor };

        if (config.autorIcone && validarURL(config.autorIcone)) {
            autor.iconURL = config.autorIcone;
        }

        embed.setAuthor(autor);
    }

    if (config.imagem) embed.setImage(config.imagem);

    if (config.thumbnail) embed.setThumbnail(config.thumbnail);

    const sufixoId = config.sorteioId ? ` • Sorteio #${config.sorteioId}` : "";

    const rodape = {
        text:
            encerrado
                ? `🔴 Encerrado${sufixoId}`
                : (config.rodape || `Aperte em 🎟️ para entrar${sufixoId}`)
    };

    if (
        !encerrado &&
        config.rodape &&
        config.rodapeIcone &&
        validarURL(config.rodapeIcone)
    ) {
        rodape.iconURL = config.rodapeIcone;
    }

    embed.setFooter(rodape);

    return embed;
}

// ================================
// 🧩 MENSAGEM DO SORTEIO (Embed ou Componentes V2)
// ================================
// O estilo é escolhido na criação (config.estilo) e não muda depois,
// porque o Discord não deixa trocar uma mensagem de um formato para o outro.

function montarMensagemSorteio(
    config,
    {
        id,
        quantidade = 0,
        mostrarParticipantes = false,
        encerrado = false,
        everyone = false
    }
) {
    const embed =
        criarEmbedPreview(
            config,
            encerrado
        );

    const botoes =
        criarBotoesSorteio(
            id,
            quantidade,
            mostrarParticipantes,
            encerrado
        );

    if (config.estilo !== "v2") {
        return {
            content:
                everyone
                    ? "@everyone 🎁 **Novo sorteio!** Entre no botão abaixo."
                    : undefined,
            embeds: [
                embed
            ],
            components:
                botoes
        };
    }

    const dados = embed.toJSON();

    const principal =
        `# ${dados.title || "Sorteio"}\n${dados.description || ""}`
            .slice(0, 3400);

    const itens = [];

    if (everyone) {
        itens.push("@everyone 🎁 **Novo sorteio!** Entre no botão abaixo.");
    }

    if (dados.author?.name) {
        itens.push(`-# ${dados.author.name}`);
    }

    itens.push(
        dados.thumbnail?.url
            ? { secao: principal, miniatura: dados.thumbnail.url }
            : principal
    );

    if (dados.image?.url) {
        itens.push({ imagem: dados.image.url });
    }

    itens.push("---", ...botoes);

    if (dados.footer?.text) {
        itens.push(`-# ${dados.footer.text}`);
    }

    const mensagem =
        enviarV2(
            cartao({
                cor: dados.color,
                itens
            })
        );

    if (everyone) {
        mensagem.allowedMentions = { parse: ["everyone"] };
    }

    return mensagem;
}

// ================================
// 🎊 MENSAGEM DE RESULTADO
// ================================

function criarEmbedResultado(sorteio, vencedores, inscritos, novoSorteio = false) {
    const linhas = [`**${sorteio.titulo}**`];

    if (sorteio.premio) linhas.push(`🏆 Prêmio: **${sorteio.premio}**`);

    linhas.push("");

    linhas.push(
        vencedores.length
            ? listaPodio(vencedores)
            : "Ninguém participou deste sorteio. 😢"
    );

    return new EmbedBuilder()
        .setColor(vencedores.length ? 0xF1C40F : 0x4F545C)
        .setTitle(novoSorteio ? "🔄 Novos ganhadores" : "🎊 Resultado do sorteio")
        .setDescription(linhas.join("\n").slice(0, 4000))
        .setFooter({ text: `${inscritos} inscrito(s) • Sorteio #${sorteio.id}` });
}

function criarBotoesResultado(sorteio) {
    const botoes = [];

    if (sorteio.mensagem_id && sorteio.guild_id && sorteio.canal_id) {
        botoes.push(
            new ButtonBuilder()
                .setLabel("Ver sorteio")
                .setEmoji("🎁")
                .setStyle(ButtonStyle.Link)
                .setURL(`https://discord.com/channels/${sorteio.guild_id}/${sorteio.canal_id}/${sorteio.mensagem_id}`)
        );
    }

    botoes.push(
        new ButtonBuilder()
            .setCustomId(`sorteio_resortear_${sorteio.id}`)
            .setLabel("Sortear de novo")
            .setEmoji("🔄")
            .setStyle(ButtonStyle.Secondary)
    );

    return [new ActionRowBuilder().addComponents(botoes)];
}

// ================================
// 🎟️ BOTÕES DO SORTEIO
// ================================

function criarBotoesSorteio(
    id,
    quantidade = 0,
    mostrarParticipantes = false,
    encerrado = false
) {
    const botoes = [
        new ButtonBuilder()
            .setCustomId(
                `sorteio_participar_${id}`
            )
            .setLabel(
                encerrado
                    ? "Sorteio encerrado"
                    : `Participar (${quantidade})`
            )
            .setEmoji(
                encerrado
                    ? "🔴"
                    : "🎟️"
            )
            .setStyle(
                encerrado
                    ? ButtonStyle.Secondary
                    : ButtonStyle.Success
            )
            .setDisabled(
                encerrado
            )
    ];

    if (mostrarParticipantes) {
        botoes.push(
            new ButtonBuilder()
                .setCustomId(
                    `sorteio_ver_participantes_${id}`
                )
                .setLabel(
                    "Ver participantes"
                )
                .setEmoji(
                    "👥"
                )
                .setStyle(
                    ButtonStyle.Secondary
                )
        );
    }

    return [
        new ActionRowBuilder()
            .addComponents(
                botoes
            )
    ];
}

// ================================
// 👀 BOTÕES DA PRÉVIA
// ================================

function criarBotoesPreview(
    config
) {
    const botoes = [
        new ButtonBuilder()
            .setCustomId(
                "sorteio_participar_preview"
            )
            .setLabel(
                "Participar"
            )
            .setEmoji(
                "🎟️"
            )
            .setStyle(
                ButtonStyle.Success
            )
    ];

    if (
        config.mostrarParticipantes
    ) {
        botoes.push(
            new ButtonBuilder()
                .setCustomId(
                    config.sorteioId
                        ? `sorteio_ver_participantes_${config.sorteioId}`
                        : "sorteio_ver_participantes_preview"
                )
                .setLabel(
                    "Ver participantes"
                )
                .setEmoji(
                    "👥"
                )
                .setStyle(
                    ButtonStyle.Secondary
                )
        );
    }

    return [
        new ActionRowBuilder()
            .addComponents(
                botoes
            )
    ];
}

// ================================
// 📅 DATA
// ================================

function converterData(
    data,
    horario
) {
    if (
        !data ||
        !horario
    ) {
        return null;
    }

    const match =
        String(data).match(
            /^(\d{2})\/(\d{2})\/(\d{4})$/
        );

    if (!match) {
        return null;
    }

    const dia =
        Number(match[1]);

    const mes =
        Number(match[2]);

    const ano =
        Number(match[3]);

    if (
        mes < 1 ||
        mes > 12 ||
        dia < 1
    ) {
        return null;
    }

    const horarioNormalizado =
        String(horario)
            .trim()
            .replace(
                ".",
                ":"
            );

    const horarioMatch =
        horarioNormalizado.match(
            /^(\d{2}):(\d{2})$/
        );

    if (!horarioMatch) {
        return null;
    }

    const hora =
        Number(
            horarioMatch[1]
        );

    const minuto =
        Number(
            horarioMatch[2]
        );

    if (
        hora < 0 ||
        hora > 23 ||
        minuto < 0 ||
        minuto > 59
    ) {
        return null;
    }

    const diasNoMes =
        new Date(
            Date.UTC(
                ano,
                mes,
                0
            )
        ).getUTCDate();

    if (
        dia > diasNoMes
    ) {
        return null;
    }

    const iso =
        `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}` +
        `T${String(hora).padStart(2, "0")}:${String(minuto).padStart(2, "0")}:00-03:00`;

    const timestamp =
        Date.parse(
            iso
        );

    if (
        Number.isNaN(
            timestamp
        )
    ) {
        return null;
    }

    const verificado =
        formatarData(
            timestamp
        );

    const dataEsperada =
        `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`;

    const horarioEsperado =
        `${String(hora).padStart(2, "0")}:${String(minuto).padStart(2, "0")}`;

    if (
        verificado.data !==
            dataEsperada ||
        verificado.horario !==
            horarioEsperado
    ) {
        return null;
    }

    return timestamp;
}

function formatarData(
    timestamp
) {
    const data =
        new Date(
            Number(timestamp)
        );

    return {
        data:
            data.toLocaleDateString(
                "pt-BR",
                {
                    timeZone:
                        "America/Sao_Paulo",
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric"
                }
            ),

        horario:
            data.toLocaleTimeString(
                "pt-BR",
                {
                    timeZone:
                        "America/Sao_Paulo",
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: false
                }
            )
    };
}

// ================================
// ✏️ ATUALIZAR PAINEL
// ================================

async function atualizarPainelCriacao(
    client,
    config
) {
    try {
        if (
            !config.painelMensagemId ||
            !config.painelCanalId
        ) {
            return false;
        }

        const canal =
            await client.channels
                .fetch(
                    config.painelCanalId
                )
                .catch(
                    () => null
                );

        if (!canal) {
            return false;
        }

        const mensagem =
            await canal.messages
                .fetch(
                    config.painelMensagemId
                )
                .catch(
                    () => null
                );

        if (!mensagem) {
            return false;
        }

        await mensagem.edit({
            embeds: [
                criarEmbedPainel(
                    config
                )
            ],
            components:
                criarPainelSorteio(
                    config.usuarioId,
                    Boolean(
                        config.sorteioId
                    ),
                    Boolean(
                        config.sorteioEncerrado
                    )
                )
        });

        return true;

    } catch (erro) {
        console.error(
            "❌ Erro ao atualizar painel:",
            erro
        );

        return false;
    }
}

// Painel é uma mensagem efêmera: ela NÃO pode ser buscada no canal.
// Por isso o modal que veio de um botão do painel responde com
// update, que edita a própria mensagem.
async function atualizarPainelModal(
    interaction,
    config
) {
    if (
        typeof interaction.isFromMessage === "function" &&
        interaction.isFromMessage()
    ) {
        return interaction.update({
            embeds: [
                criarEmbedPainel(
                    config
                )
            ],
            components:
                criarPainelSorteio(
                    config.usuarioId,
                    Boolean(
                        config.sorteioId
                    ),
                    Boolean(
                        config.sorteioEncerrado
                    )
                )
        });
    }

    return interaction.reply({
        content:
            "✅ Atualizado!",
        flags:
            MessageFlags.Ephemeral
    });
}

// ================================
// 🗄️ CRIAR SORTEIO
// ================================

async function criarSorteio(
    config
) {
    const encerraEm =
        converterData(
            config.data,
            config.horario
        );

    if (!encerraEm) {
        throw new Error(
            "Data ou horário inválido."
        );
    }

    if (
        encerraEm <= Date.now()
    ) {
        throw new Error(
            "A data e o horário precisam estar no futuro."
        );
    }

    const quantidadeVencedores =
        Math.min(
            Math.max(
                Number(
                    config.vencedores
                ) || 1,
                1
            ),
            20
        );

    const resultado =
        await pool.query(
            `
            INSERT INTO sorteios (
                guild_id,
                canal_id,
                criador_id,
                titulo,
                descricao,
                cor,
                imagem,
                thumbnail,
                encerra_em,
                vencedores,
                mostrar_participantes
            )
            VALUES (
                $1,
                $2,
                $3,
                $4,
                $5,
                $6,
                $7,
                $8,
                $9,
                $10,
                $11
            )
            `,
            [
                config.guildId,
                config.canalId,
                config.usuarioId,
                config.titulo,
                config.descricao,
                config.cor,
                config.imagem || null,
                config.thumbnail || null,
                encerraEm,
                quantidadeVencedores,
                config.mostrarParticipantes
            ]
        );

    const id =
        resultado.insertId;

    if (!id) {
        throw new Error(
            "Não foi possível obter o ID do sorteio criado."
        );
    }

    const busca =
        await pool.query(
            `
            SELECT *
            FROM sorteios
            WHERE id = $1
            `,
            [
                id
            ]
        );

    return (
        busca.rows[0] ||
        null
    );
}

async function buscarSorteio(
    id
) {
    const resultado =
        await pool.query(
            `
            SELECT *
            FROM sorteios
            WHERE id = $1
            `,
            [
                id
            ]
        );

    return (
        resultado.rows[0] ||
        null
    );
}

async function buscarParticipantes(
    id
) {
    const resultado =
        await pool.query(
            `
            SELECT user_id
            FROM sorteio_participantes
            WHERE sorteio_id = $1
            ORDER BY user_id
            `,
            [
                id
            ]
        );

    return resultado.rows.map(
        p => p.user_id
    );
}

// ================================
// ✏️ ATUALIZAR MENSAGEM DO SORTEIO
// ================================

async function atualizarMensagemSorteio(
    client,
    id
) {
    try {
        const sorteio =
            await buscarSorteio(
                id
            );

        if (
            !sorteio ||
            !sorteio.mensagem_id
        ) {
            return false;
        }

        const canal =
            await client.channels
                .fetch(
                    sorteio.canal_id
                )
                .catch(
                    () => null
                );

        if (!canal) {
            return false;
        }

        const mensagem =
            await canal.messages
                .fetch(
                    sorteio.mensagem_id
                )
                .catch(
                    () => null
                );

        if (!mensagem) {
            return false;
        }

        const participantes =
            await buscarParticipantes(
                id
            );

        const data =
            formatarData(
                sorteio.encerra_em
            );

        const config = {
            sorteioId:
                sorteio.id,

            titulo:
                sorteio.titulo,

            descricao:
                sorteio.descricao,

            cor:
                sorteio.cor,

            imagem:
                sorteio.imagem,

            thumbnail:
                sorteio.thumbnail,

            vencedores:
                sorteio.vencedores,

            mostrarParticipantes:
                Boolean(
                    sorteio.mostrar_participantes
                ),

            autor:
                sorteio.autor_nome,

            autorIcone:
                sorteio.autor_icone,

            rodape:
                sorteio.rodape,

            rodapeIcone:
                sorteio.rodape_icone,

            premio:
                sorteio.premio,

            estilo:
                sorteio.estilo === "v2"
                    ? "v2"
                    : "embed",

            inscritos:
                participantes.length,

            criadorId:
                sorteio.criador_id,

            vencedoresIds:
                lerVencedoresIds(
                    sorteio
                ),

            encerradoEm:
                sorteio.encerrado_em,

            data:
                data.data,

            horario:
                data.horario
        };

        const novaMensagem =
            montarMensagemSorteio(
                config,
                {
                    id,
                    quantidade:
                        participantes.length,
                    mostrarParticipantes:
                        Boolean(
                            sorteio.mostrar_participantes
                        ),
                    encerrado:
                        Boolean(
                            sorteio.encerrado
                        )
                }
            );

        delete novaMensagem.content;

        await mensagem.edit(
            novaMensagem
        );

        return true;

    } catch (erro) {
        console.error(
            "❌ Erro ao atualizar mensagem do sorteio:",
            erro
        );

        return false;
    }
}

// ================================
// 👥 LISTA DE PARTICIPANTES
// ================================

async function mostrarParticipantes(
    interaction,
    id
) {
    try {
        const sorteio =
            await buscarSorteio(
                id
            );

        if (!sorteio) {
            return interaction.reply({
                content:
                    `${EMOJIS.erro} Esse sorteio não existe.`,
                flags:
                    MessageFlags.Ephemeral
            });
        }

        if (
            !sorteio.mostrar_participantes
        ) {
            return interaction.reply({
                content:
                    `${EMOJIS.trancar} A lista de participantes está oculta neste sorteio.`,
                flags:
                    MessageFlags.Ephemeral
            });
        }

        const participantes =
            await buscarParticipantes(
                id
            );

        if (!participantes.length) {
            return interaction.reply({
                content:
                    "👥 Ninguém participou deste sorteio ainda.",
                flags:
                    MessageFlags.Ephemeral
            });
        }

        const lista =
            participantes
                .slice(
                    0,
                    50
                )
                .map(
                    (
                        userId,
                        index
                    ) =>
                        `**${index + 1}.** <@${userId}>`
                )
                .join(
                    "\n"
                );

        let texto =
            `👥 **Participantes (${participantes.length})**\n\n${lista}`;

        if (
            participantes.length >
            50
        ) {
            texto +=
                `\n\n... e mais **${
                    participantes.length - 50
                }** pessoa(s).`;
        }

        return interaction.reply({
            content:
                texto.slice(
                    0,
                    2000
                ),
            flags:
                MessageFlags.Ephemeral
        });

    } catch (erro) {
        console.error(
            "❌ Erro ao mostrar participantes:",
            erro
        );

        return interaction.reply({
            content:
                `${EMOJIS.erro} Não foi possível mostrar os participantes.`,
            flags:
                MessageFlags.Ephemeral
        });
    }
}

// ================================
// 🎟️ PARTICIPAR
// ================================

async function participarSorteio(
    id,
    userId,
    client,
    membro = null
) {
    try {
        const sorteio =
            await buscarSorteio(
                id
            );

        if (!sorteio) {
            return {
                sucesso: false,
                jaParticipa: false,
                mensagem:
                    `${EMOJIS.erro} Esse sorteio não existe.`
            };
        }

        if (sorteio.encerrado) {
            return {
                sucesso: false,
                jaParticipa: false,
                mensagem:
                    `${EMOJIS.erro} Esse sorteio já foi encerrado.`
            };
        }

        if (
            Number(
                sorteio.encerra_em
            ) <= Date.now()
        ) {
            return {
                sucesso: false,
                jaParticipa: false,
                mensagem:
                    `${EMOJIS.erro} Esse sorteio já terminou.`
            };
        }

        if (!regrasMod.vazia(sorteio.regras)) {
            const avaliacao = await avaliarMembro(client, sorteio, userId, membro);

            if (!avaliacao.pode) {
                return {
                    sucesso: false,
                    jaParticipa: false,
                    mensagem:
                        `${EMOJIS.erro} ${avaliacao.motivo}`
                };
            }
        }

        const resultado =
            await pool.query(
                `
                INSERT IGNORE INTO sorteio_participantes
                (sorteio_id, user_id)
                VALUES (
                    $1,
                    $2
                )
                `,
                [
                    id,
                    userId
                ]
            );

        if (
            !resultado.affectedRows
        ) {
            return {
                sucesso: false,
                jaParticipa: true,
                mensagem:
                    `${EMOJIS.ingresso} Você já está participando desse sorteio.`
            };
        }

        await atualizarMensagemSorteio(
            client,
            id
        );

        return {
            sucesso: true,
            jaParticipa: false,
            mensagem:
                `${EMOJIS.ingresso} Você está participando do sorteio!`
        };

    } catch (erro) {
        console.error(
            "❌ Erro ao registrar participante:",
            erro
        );

        return {
            sucesso: false,
            jaParticipa: false,
            mensagem:
                `${EMOJIS.erro} Não foi possível registrar sua participação.`
        };
    }
}

// ================================
// 🚪 SAIR DO SORTEIO
// ================================

async function sairDoSorteio(
    interaction,
    id
) {
    try {
        const sorteio =
            await buscarSorteio(
                id
            );

        if (!sorteio) {
            return interaction.reply({
                content:
                    `${EMOJIS.erro} Esse sorteio não existe.`,
                flags:
                    MessageFlags.Ephemeral
            });
        }

        if (sorteio.encerrado) {
            return interaction.reply({
                content:
                    `${EMOJIS.erro} Esse sorteio já foi encerrado.`,
                flags:
                    MessageFlags.Ephemeral
            });
        }

        if (
            Number(
                sorteio.encerra_em
            ) <= Date.now()
        ) {
            return interaction.reply({
                content:
                    `${EMOJIS.erro} Esse sorteio já terminou.`,
                flags:
                    MessageFlags.Ephemeral
            });
        }

        const resultado =
            await pool.query(
                `
                DELETE FROM sorteio_participantes
                WHERE sorteio_id = $1
                  AND user_id = $2
                `,
                [
                    id,
                    interaction.user.id
                ]
            );

        if (
            !resultado.affectedRows
        ) {
            return interaction.reply({
                content:
                    "⚠️ Você não está participando desse sorteio.",
                flags:
                    MessageFlags.Ephemeral
            });
        }

        await atualizarMensagemSorteio(
            interaction.client,
            id
        );

        return interaction.update({
            content:
                "🚪 Você saiu do sorteio.",
            components: []
        });

    } catch (erro) {
        console.error(
            "❌ Erro ao sair do sorteio:",
            erro
        );

        if (!interaction.replied) {
            return interaction.reply({
                content:
                    `${EMOJIS.erro} Não foi possível sair do sorteio.`,
                flags:
                    MessageFlags.Ephemeral
            });
        }
    }
}

// ================================
// 🏆 FINALIZAR
// ================================

async function finalizarSorteio(
    client,
    sorteio
) {
    try {
        if (sorteio.encerrado) {
            return;
        }

        const lista =
            await buscarParticipantes(
                sorteio.id
            );

        const vencedores =
            await escolherVencedores(
                client,
                sorteio,
                lista,
                sorteio.vencedores
            );

        await pool.query(
            `
            UPDATE sorteios
            SET encerrado = TRUE,
                vencedores_ids = $1,
                encerrado_em = $2
            WHERE id = $3
            `,
            [
                JSON.stringify(
                    vencedores
                ),
                Date.now(),
                sorteio.id
            ]
        );

        sorteio.encerrado = true;

        sorteio.vencedores_ids =
            JSON.stringify(
                vencedores
            );

        sorteio.encerrado_em =
            Date.now();

        await atualizarMensagemSorteio(
            client,
            sorteio.id
        );

        const canal =
            await client.channels
                .fetch(
                    sorteio.canal_id
                )
                .catch(
                    () => null
                );

        if (!canal) {
            return;
        }

        const mencoes =
            vencedores
                .map(id => `<@${id}>`)
                .join(", ");

        await canal.send({
            content:
                vencedores.length
                    ? `🎉 Parabéns ${mencoes}!`
                    : undefined,
            embeds: [
                criarEmbedResultado(
                    sorteio,
                    vencedores,
                    lista.length
                )
            ],
            components:
                criarBotoesResultado(
                    sorteio
                ),
            allowedMentions: {
                users:
                    vencedores
            }
        });

    } catch (erro) {
        console.error(
            "❌ Erro ao finalizar sorteio:",
            erro
        );
    }
}

// ================================
// 🔄 SORTEAR DE NOVO
// ================================

async function resortearSorteio(
    interaction,
    id
) {
    const sorteio =
        await buscarSorteio(
            id
        );

    const erro = texto =>
        interaction.reply({
            content:
                `${EMOJIS.erro} ${texto}`,
            flags:
                MessageFlags.Ephemeral
        });

    if (!sorteio) {
        return erro("Esse sorteio não existe mais.");
    }

    if (String(sorteio.guild_id) !== String(interaction.guildId)) {
        return erro("Esse sorteio pertence a outro servidor.");
    }

    const permissoes = interaction.memberPermissions;

    const permitido =
        String(sorteio.criador_id) === String(interaction.user.id) ||
        permissoes?.has(PermissionFlagsBits.Administrator) ||
        permissoes?.has(PermissionFlagsBits.ManageGuild);

    if (!permitido) {
        return erro("Só quem criou o sorteio (ou a administração) pode sortear de novo.");
    }

    if (!sorteio.encerrado) {
        return erro("Esse sorteio ainda não terminou.");
    }

    const lista = await buscarParticipantes(id);
    const anteriores = lerVencedoresIds(sorteio);
    const restantes = lista.filter(u => !anteriores.includes(String(u)));

    if (!restantes.length) {
        return erro("Não sobrou ninguém para sortear: todos os inscritos já foram ganhadores.");
    }

    const novos = await escolherVencedores(interaction.client, sorteio, restantes, sorteio.vencedores);

    await pool.query(
        `
        UPDATE sorteios
        SET vencedores_ids = $1
        WHERE id = $2
        `,
        [
            JSON.stringify(novos),
            sorteio.id
        ]
    );

    sorteio.vencedores_ids = JSON.stringify(novos);

    await atualizarMensagemSorteio(
        interaction.client,
        sorteio.id
    );

    return interaction.reply({
        content:
            `🎉 Parabéns ${novos.map(u => `<@${u}>`).join(", ")}!`,
        embeds: [
            criarEmbedResultado(
                sorteio,
                novos,
                lista.length,
                true
            )
        ],
        components:
            criarBotoesResultado(
                sorteio
            ),
        allowedMentions: {
            users: novos
        }
    });
}

async function verificarSorteios(
    client
) {
    try {
        const resultado =
            await pool.query(
                `
                SELECT *
                FROM sorteios
                WHERE encerrado = FALSE
                  AND encerra_em <= $1
                `,
                [
                    Date.now()
                ]
            );

        for (
            const sorteio
            of resultado.rows
        ) {
            await finalizarSorteio(
                client,
                sorteio
            );
        }

    } catch (erro) {
        console.error(
            "❌ Erro ao verificar sorteios:",
            erro
        );
    }
}

async function iniciarSistemaSorteios(
    client
) {
    const bancoPronto =
        await prepararBanco();

    if (!bancoPronto) {
        console.error(
            `${EMOJIS.erro} Sistema de sorteios não foi iniciado porque o banco não pôde ser preparado.`
        );

        return;
    }

    await verificarSorteios(
        client
    );

    setInterval(
        () =>
            verificarSorteios(
                client
            ),
        10000
    );

    console.log(
        "🎉 Sistema de sorteios iniciado."
    );
}

// ================================
// 🔐 VERIFICAR CRIADOR
// ================================

async function verificarCriador(
    interaction,
    id
) {
    const sorteio =
        await buscarSorteio(
            id
        );

    if (!sorteio) {
        await interaction.reply({
            content:
                `${EMOJIS.erro} Esse sorteio não existe.`,
            flags:
                MessageFlags.Ephemeral
        });

        return null;
    }

    if (
        String(
            sorteio.guild_id
        ) !==
        String(
            interaction.guildId
        )
    ) {
        await interaction.reply({
            content:
                `${EMOJIS.erro} Esse sorteio pertence a outro servidor.`,
            flags:
                MessageFlags.Ephemeral
        });

        return null;
    }

    if (
        String(
            sorteio.criador_id
        ) !==
        String(
            interaction.user.id
        )
    ) {
        await interaction.reply({
            content:
                `${EMOJIS.erro} Apenas quem criou este sorteio pode editá-lo.`,
            flags:
                MessageFlags.Ephemeral
        });

        return null;
    }

    if (sorteio.encerrado) {
        await interaction.reply({
            content:
                `${EMOJIS.erro} Esse sorteio já foi encerrado e não pode mais ser editado.`,
            flags:
                MessageFlags.Ephemeral
        });

        return null;
    }

    return sorteio;
}

// ================================
// 📦 EXPORTAÇÃO
// ================================

module.exports = {

    data:
        new SlashCommandBuilder()
            .setName(
                "sorteio"
            )
            .setDescription(
                "Cria ou edita um sorteio."
            )
            .addIntegerOption(
                option =>
                    option
                        .setName(
                            "id"
                        )
                        .setDescription(
                            "ID do sorteio existente que deseja editar."
                        )
                        .setRequired(
                            false
                        )
                        .setMinValue(
                            1
                        )
            )
            .setDefaultMemberPermissions(
                PermissionFlagsBits.Administrator
            )
            .setContexts(
                InteractionContextType.Guild
            ),

    // O /sorteio não aparece mais no Discord (ver "oculto"): sorteios agora são
    // criados e editados pelo painel do site. O arquivo continua carregado porque
    // o encerramento automático, o botão de participar e os menus passam por aqui.
    oculto: true,

    async execute(
        interaction
    ) {

        return interaction.reply({
            content:
                "🎉 Os sorteios agora são criados no **painel do site** (Dashboard → seu servidor → ☰ → Sorteios).",
            flags:
                MessageFlags.Ephemeral
        });
    },

    // ================================
    // 🔘 BOTÕES
    // ================================

    async handleButton(
        interaction
    ) {

        const customId =
            interaction.customId;

        const userId =
            interaction.user.id;

        if (
            customId.startsWith(
                "sorteio_resortear_"
            )
        ) {
            return resortearSorteio(
                interaction,
                customId.replace(
                    "sorteio_resortear_",
                    ""
                )
            );
        }

        if (
            customId.startsWith(
                "sorteio_sair_"
            )
        ) {
            const id =
                customId.replace(
                    "sorteio_sair_",
                    ""
                );

            return sairDoSorteio(
                interaction,
                id
            );
        }

        if (
            customId.startsWith(
                "sorteio_ver_participantes_"
            )
        ) {
            const id =
                customId.replace(
                    "sorteio_ver_participantes_",
                    ""
                );

            if (
                id === "preview"
            ) {
                return interaction.reply({
                    content:
                        "👥 A prévia está com a opção de participantes ativada, mas o sorteio ainda não foi enviado.\n\n🎟️ Ainda não existem participantes.",
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            return mostrarParticipantes(
                interaction,
                id
            );
        }

        const partes =
            customId.split(
                "_"
            );

        const donoId =
            partes[
                partes.length - 1
            ];

        const idsComDono = [
            "sorteio_config",
            "sorteio_canal",
            "sorteio_vencedores",
            "sorteio_data",
            "sorteio_aparencia",
            "sorteio_participantes",
            "sorteio_everyone",
            "sorteio_preview",
            "sorteio_enviar",
            "sorteio_encerrar"
        ];

        const tipo =
            partes
                .slice(
                    0,
                    -1
                )
                .join(
                    "_"
                );

        if (
            idsComDono.includes(
                tipo
            ) &&
            donoId !== userId
        ) {
            return interaction.reply({
                content:
                    `${EMOJIS.erro} Apenas quem criou este sorteio pode usar este painel.`,
                flags:
                    MessageFlags.Ephemeral
            });
        }

        const config =
            sessoes.get(
                userId
            );

        if (!config) {
            return interaction.reply({
                content:
                    `${EMOJIS.erro} Sua sessão de sorteio expirou. Use \`/sorteio\` novamente.`,
                flags:
                    MessageFlags.Ephemeral
            });
        }

        if (
            tipo ===
            "sorteio_encerrar"
        ) {

            if (
                !config.sorteioId
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} O sorteio ainda não foi enviado.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            const sorteio =
                await verificarCriador(
                    interaction,
                    config.sorteioId
                );

            if (!sorteio) {
                return;
            }

            try {
                await finalizarSorteio(
                    interaction.client,
                    sorteio
                );

                config.sorteioEncerrado =
                    true;

                return interaction.update({
                    embeds: [
                        criarEmbedPainel(
                            config
                        )
                    ],
                    components:
                        criarPainelSorteio(
                            userId,
                            true,
                            true
                        )
                });

            } catch (erro) {
                console.error(
                    "❌ Erro ao encerrar sorteio manualmente:",
                    erro
                );

                return interaction.reply({
                    content:
                        `${EMOJIS.erro} Não foi possível encerrar o sorteio.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }
        }

        if (
            tipo ===
            "sorteio_config"
        ) {

            if (
                config.sorteioId
            ) {
                const sorteio =
                    await verificarCriador(
                        interaction,
                        config.sorteioId
                    );

                if (!sorteio) {
                    return;
                }
            }

            const modal =
                new ModalBuilder()
                    .setCustomId(
                        "sorteio_modal_config"
                    )
                    .setTitle(
                        "⚙️ Configurar sorteio"
                    );

            const campos = [
                [
                    "titulo",
                    "Título",
                    TextInputStyle.Short,
                    true,
                    256
                ],
                [
                    "descricao",
                    "Descrição",
                    TextInputStyle.Paragraph,
                    true,
                    4000
                ],
                [
                    "cor",
                    "Cor hexadecimal",
                    TextInputStyle.Short,
                    false,
                    6
                ],
                [
                    "imagem",
                    "Imagem",
                    TextInputStyle.Short,
                    false,
                    1000
                ],
                [
                    "thumbnail",
                    "Thumbnail",
                    TextInputStyle.Short,
                    false,
                    1000
                ]
            ];

            modal.addComponents(
                ...campos.map(
                    ([
                        id,
                        label,
                        style,
                        required,
                        max
                    ]) =>
                        new ActionRowBuilder()
                            .addComponents(
                                new TextInputBuilder()
                                    .setCustomId(
                                        id
                                    )
                                    .setLabel(
                                        label
                                    )
                                    .setStyle(
                                        style
                                    )
                                    .setRequired(
                                        required
                                    )
                                    .setMaxLength(
                                        max
                                    )
                                    .setValue(
                                        config[id] ||
                                        (
                                            id ===
                                            "cor"
                                                ? "5865F2"
                                                : ""
                                        )
                                    )
                            )
                )
            );

            return interaction.showModal(
                modal
            );
        }

        if (
            tipo ===
            "sorteio_aparencia"
        ) {

            if (
                config.sorteioId
            ) {
                const sorteio =
                    await verificarCriador(
                        interaction,
                        config.sorteioId
                    );

                if (!sorteio) {
                    return;
                }
            }

            const modal =
                new ModalBuilder()
                    .setCustomId(
                        "sorteio_modal_aparencia"
                    )
                    .setTitle(
                        "🎨 Aparência do sorteio"
                    );

            const camposAparencia = [
                [
                    "premio",
                    "Prêmio",
                    config.premio,
                    1024
                ],
                [
                    "autor",
                    "Autor (nome no topo do embed)",
                    config.autor,
                    256
                ],
                [
                    "autor_icone",
                    "Ícone do autor (link)",
                    config.autorIcone,
                    1000
                ],
                [
                    "rodape",
                    "Rodapé",
                    config.rodape,
                    2048
                ],
                [
                    "rodape_icone",
                    "Ícone do rodapé (link)",
                    config.rodapeIcone,
                    1000
                ]
            ];

            modal.addComponents(
                ...camposAparencia.map(
                    ([
                        id,
                        label,
                        valor,
                        max
                    ]) =>
                        new ActionRowBuilder()
                            .addComponents(
                                new TextInputBuilder()
                                    .setCustomId(
                                        id
                                    )
                                    .setLabel(
                                        label
                                    )
                                    .setStyle(
                                        TextInputStyle.Short
                                    )
                                    .setRequired(
                                        false
                                    )
                                    .setMaxLength(
                                        max
                                    )
                                    .setValue(
                                        valor ||
                                        ""
                                    )
                            )
                )
            );

            return interaction.showModal(
                modal
            );
        }

        if (
            tipo ===
            "sorteio_data"
        ) {

            if (
                config.sorteioId
            ) {
                const sorteio =
                    await verificarCriador(
                        interaction,
                        config.sorteioId
                    );

                if (!sorteio) {
                    return;
                }
            }

            const modal =
                new ModalBuilder()
                    .setCustomId(
                        "sorteio_modal_data"
                    )
                    .setTitle(
                        "📅 Encerramento do sorteio"
                    );

            const data =
                new TextInputBuilder()
                    .setCustomId(
                        "data"
                    )
                    .setLabel(
                        "Data de encerramento"
                    )
                    .setStyle(
                        TextInputStyle.Short
                    )
                    .setRequired(
                        true
                    )
                    .setPlaceholder(
                        "25/09/2026"
                    )
                    .setValue(
                        config.data ||
                        ""
                    );

            const horario =
                new TextInputBuilder()
                    .setCustomId(
                        "horario"
                    )
                    .setLabel(
                        "Horário de encerramento"
                    )
                    .setStyle(
                        TextInputStyle.Short
                    )
                    .setRequired(
                        true
                    )
                    .setPlaceholder(
                        "23:59"
                    )
                    .setValue(
                        config.horario ||
                        ""
                    );

            modal.addComponents(
                new ActionRowBuilder()
                    .addComponents(
                        data
                    ),
                new ActionRowBuilder()
                    .addComponents(
                        horario
                    )
            );

            return interaction.showModal(
                modal
            );
        }

        if (
            tipo ===
            "sorteio_everyone"
        ) {
            if (
                config.sorteioId
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} O aviso só vale na hora de publicar. Este sorteio já foi enviado.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            config.marcarEveryone =
                !config.marcarEveryone;

            return interaction.update({
                embeds: [
                    criarEmbedPainel(
                        config
                    )
                ],
                components:
                    criarPainelSorteio(
                        userId,
                        false,
                        false
                    )
            });
        }

        if (
            tipo ===
            "sorteio_participantes"
        ) {

            if (
                config.sorteioId
            ) {
                const sorteio =
                    await verificarCriador(
                        interaction,
                        config.sorteioId
                    );

                if (!sorteio) {
                    return;
                }
            }

            config.mostrarParticipantes =
                !config.mostrarParticipantes;

            return interaction.update({
                embeds: [
                    criarEmbedPainel(
                        config
                    )
                ],
                components:
                    criarPainelSorteio(
                        userId,
                        Boolean(
                            config.sorteioId
                        ),
                        Boolean(
                            config.sorteioEncerrado
                        )
                    )
            });
        }

        if (
            tipo ===
            "sorteio_canal"
        ) {

            if (
                config.sorteioId
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} O canal não pode ser alterado depois que o sorteio foi enviado.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            const menu =
                new ChannelSelectMenuBuilder()
                    .setCustomId(
                        `sorteio_selecionar_canal_${userId}`
                    )
                    .setPlaceholder(
                        "📢 Escolha o canal do sorteio"
                    )
                    .addChannelTypes(
                        ChannelType.GuildText,
                        ChannelType.GuildAnnouncement
                    );

            return interaction.update({
                embeds: [
                    new EmbedBuilder()
                        .setColor(
                            normalizarCor(
                                config.cor
                            )
                        )
                        .setTitle(
                            "📢 Escolha o canal"
                        )
                        .setDescription(
                            "Selecione abaixo o canal onde o sorteio será enviado."
                        )
                ],
                components: [
                    new ActionRowBuilder()
                        .addComponents(
                            menu
                        )
                ]
            });
        }

        if (
            tipo ===
            "sorteio_vencedores"
        ) {

            if (
                config.sorteioId
            ) {
                const sorteio =
                    await verificarCriador(
                        interaction,
                        config.sorteioId
                    );

                if (!sorteio) {
                    return;
                }
            }

            const opcoesVencedores =
                [];

            for (
                let i = 1;
                i <= 20;
                i++
            ) {
                opcoesVencedores.push({
                    label:
                        `${i} ${
                            i === 1
                                ? "vencedor"
                                : "vencedores"
                        }`,
                    value:
                        String(
                            i
                        ),
                    emoji:
                        i === 1
                            ? "🥇"
                            : i === 2
                                ? "🥈"
                                : i === 3
                                    ? "🥉"
                                    : "🏆"
                });
            }

            const menu =
                new StringSelectMenuBuilder()
                    .setCustomId(
                        `sorteio_selecionar_vencedores_${userId}`
                    )
                    .setPlaceholder(
                        "🏆 Quantos vencedores?"
                    )
                    .addOptions(
                        opcoesVencedores
                    );

            return interaction.update({
                embeds: [
                    new EmbedBuilder()
                        .setColor(
                            normalizarCor(
                                config.cor
                            )
                        )
                        .setTitle(
                            "🏆 Vencedores"
                        )
                        .setDescription(
                            "Escolha de 1 a 20 pessoas para vencer o sorteio."
                        )
                ],
                components: [
                    new ActionRowBuilder()
                        .addComponents(
                            menu
                        )
                ]
            });
        }

        if (
            tipo ===
            "sorteio_preview"
        ) {
            return interaction.reply({
                content:
                    "👀 **Prévia do sorteio:**",
                embeds: [
                    criarEmbedPreview(
                        config
                    )
                ],
                components:
                    criarBotoesPreview(
                        config
                    ),
                flags:
                    MessageFlags.Ephemeral
            });
        }

        if (
            tipo ===
            "sorteio_enviar"
        ) {

            if (
                config.sorteioId
            ) {
                const sorteio =
                    await verificarCriador(
                        interaction,
                        config.sorteioId
                    );

                if (!sorteio) {
                    return;
                }
            }

            if (!config.titulo) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} Configure o título primeiro.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            if (!config.descricao) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} Configure a descrição primeiro.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            if (!config.canalId) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} Escolha o canal do sorteio.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            if (
                !config.data ||
                !config.horario
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} Defina a data e o horário de encerramento.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            const encerraEm =
                converterData(
                    config.data,
                    config.horario
                );

            if (
                !encerraEm ||
                encerraEm <= Date.now()
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} A data e o horário precisam estar no futuro.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            const quantidadeVencedores =
                Math.min(
                    Math.max(
                        Number(
                            config.vencedores
                        ) || 1,
                        1
                    ),
                    20
                );

            config.vencedores =
                quantidadeVencedores;

            try {

                // ================================
                // ✏️ ATUALIZAR SORTEIO EXISTENTE
                // ================================

                if (
                    config.sorteioId
                ) {
                    await pool.query(
                        `
                        UPDATE sorteios
                        SET titulo = $1,
                            descricao = $2,
                            cor = $3,
                            imagem = $4,
                            thumbnail = $5,
                            encerra_em = $6,
                            vencedores = $7,
                            mostrar_participantes = $8
                        WHERE id = $9
                          AND guild_id = $10
                        `,
                        [
                            config.titulo,
                            config.descricao,
                            config.cor,
                            config.imagem,
                            config.thumbnail,
                            encerraEm,
                            quantidadeVencedores,
                            config.mostrarParticipantes,
                            config.sorteioId,
                            config.guildId
                        ]
                    );

                    await salvarExtrasSorteio(
                        config.sorteioId,
                        config.guildId,
                        config
                    );

                    await atualizarMensagemSorteio(
                        interaction.client,
                        config.sorteioId
                    );

                    return interaction.update({
                        embeds: [
                            criarEmbedPainel(
                                config
                            )
                        ],
                        components:
                            criarPainelSorteio(
                                userId,
                                true,
                                false
                            )
                    });
                }

                // ================================
                // 🆕 CRIAR NOVO SORTEIO
                // ================================

                const canal =
                    await interaction.guild.channels
                        .fetch(
                            config.canalId
                        )
                        .catch(
                            () => null
                        );

                if (!canal) {
                    return interaction.reply({
                        content:
                            `${EMOJIS.erro} Não consegui encontrar o canal escolhido.`,
                        flags:
                            MessageFlags.Ephemeral
                    });
                }

                const sorteio =
                    await criarSorteio(
                        config
                    );

                if (!sorteio) {
                    return interaction.reply({
                        content:
                            `${EMOJIS.erro} Não foi possível criar o sorteio no banco de dados.`,
                        flags:
                            MessageFlags.Ephemeral
                    });
                }

                // Coloca o ID imediatamente na configuração
                config.sorteioId =
                    sorteio.id;

                config.sorteioEncerrado =
                    false;

                await salvarExtrasSorteio(
                    sorteio.id,
                    config.guildId,
                    config
                );

                // @everyone só funciona se o bot tiver a permissão
                // "Mencionar @everyone" nesse canal.
                let avisoEveryone = null;
                let marcarEveryone = false;

                if (config.marcarEveryone) {
                    const euNoServidor =
                        interaction.guild.members.me;

                    const podeMarcar =
                        euNoServidor &&
                        canal
                            .permissionsFor(
                                euNoServidor
                            )
                            ?.has(
                                PermissionFlagsBits.MentionEveryone
                            );

                    if (podeMarcar) {
                        marcarEveryone = true;
                    } else {
                        avisoEveryone =
                            `${EMOJIS.erro} O sorteio foi enviado, mas **sem marcar @everyone**: me dê a permissão **Mencionar @everyone, @here e todos os cargos** em ${canal}.`;
                    }
                }

                const mensagem =
                    await canal.send({
                        allowedMentions:
                            marcarEveryone
                                ? { parse: ["everyone"] }
                                : { parse: [] },
                        ...montarMensagemSorteio(
                            config,
                            {
                                id: sorteio.id,
                                quantidade: 0,
                                mostrarParticipantes:
                                    config.mostrarParticipantes,
                                everyone:
                                    marcarEveryone
                            }
                        )
                    });

                await pool.query(
                    `
                    UPDATE sorteios
                    SET mensagem_id = $1
                    WHERE id = $2
                    `,
                    [
                        mensagem.id,
                        sorteio.id
                    ]
                );

                // Garante que o embed público fique
                // sincronizado com o banco e com o ID.
                await atualizarMensagemSorteio(
                    interaction.client,
                    sorteio.id
                );

                return interaction.update({
                    content:
                        avisoEveryone ||
                        "",
                    embeds: [
                        criarEmbedPainel(
                            config
                        )
                    ],
                    components:
                        criarPainelSorteio(
                            userId,
                            true,
                            false
                        )
                });

            } catch (erro) {
                console.error(
                    "❌ Erro ao criar/enviar sorteio:",
                    erro
                );

                return interaction.reply({
                    content:
                        `${EMOJIS.erro} Não foi possível criar ou atualizar o sorteio.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }
        }
    },

    // ================================
    // 📝 MODAIS
    // ================================

    async handleModal(
        interaction
    ) {
        const config =
            sessoes.get(
                interaction.user.id
            );

        if (!config) {
            return interaction.reply({
                content:
                    `${EMOJIS.erro} Sua sessão de sorteio expirou.`,
                flags:
                    MessageFlags.Ephemeral
            });
        }

        if (
            config.sorteioId
        ) {
            const sorteio =
                await buscarSorteio(
                    config.sorteioId
                );

            if (
                !sorteio ||
                sorteio.encerrado
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} Esse sorteio já foi encerrado e não pode mais ser editado.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }
        }

        if (
            interaction.customId ===
            "sorteio_modal_config"
        ) {
            config.titulo =
                interaction.fields
                    .getTextInputValue(
                        "titulo"
                    )
                    .trim();

            config.descricao =
                interaction.fields
                    .getTextInputValue(
                        "descricao"
                    )
                    .trim();

            const cor =
                interaction.fields
                    .getTextInputValue(
                        "cor"
                    )
                    .trim()
                    .replace(
                        "#",
                        ""
                    );

            if (
                cor &&
                !/^[0-9A-Fa-f]{6}$/.test(
                    cor
                )
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} A cor precisa estar no formato hexadecimal.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            config.cor =
                cor ||
                "5865F2";

            const imagem =
                interaction.fields
                    .getTextInputValue(
                        "imagem"
                    )
                    .trim();

            const thumbnail =
                interaction.fields
                    .getTextInputValue(
                        "thumbnail"
                    )
                    .trim();

            if (
                (imagem && !validarURL(imagem)) ||
                (thumbnail && !validarURL(thumbnail))
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} A imagem e a thumbnail precisam ser links começando com http:// ou https://`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            config.imagem =
                imagem || null;

            config.thumbnail =
                thumbnail || null;

            return atualizarPainelModal(
                interaction,
                config
            );
        }

        if (
            interaction.customId ===
            "sorteio_modal_data"
        ) {
            const data =
                interaction.fields
                    .getTextInputValue(
                        "data"
                    )
                    .trim();

            let horario =
                interaction.fields
                    .getTextInputValue(
                        "horario"
                    )
                    .trim();

            if (
                !/^\d{2}\/\d{2}\/\d{4}$/.test(
                    data
                )
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} A data precisa estar no formato \`DD/MM/AAAA\`.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            horario =
                horario.replace(
                    ".",
                    ":"
                );

            if (
                !/^\d{2}:\d{2}$/.test(
                    horario
                )
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} O horário precisa estar no formato \`HH:MM\` ou \`HH.MM\`.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            const [hora, minuto] =
                horario
                    .split(
                        ":"
                    )
                    .map(
                        Number
                    );

            if (
                hora > 23 ||
                minuto > 59
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} O horário informado é inválido.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            const encerraEm =
                converterData(
                    data,
                    horario
                );

            if (
                !encerraEm ||
                encerraEm <= Date.now()
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} A data e o horário precisam estar no futuro.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            config.data =
                data;

            config.horario =
                horario;

            return atualizarPainelModal(
                interaction,
                config
            );
        }

        if (
            interaction.customId ===
            "sorteio_modal_aparencia"
        ) {
            const ler = campo =>
                interaction.fields
                    .getTextInputValue(
                        campo
                    )
                    .trim();

            const autorIcone =
                ler("autor_icone");

            const rodapeIcone =
                ler("rodape_icone");

            if (
                (autorIcone && !validarURL(autorIcone)) ||
                (rodapeIcone && !validarURL(rodapeIcone))
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} Os ícones precisam ser links começando com http:// ou https://`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            config.premio =
                ler("premio") || null;

            config.autor =
                ler("autor") || null;

            config.autorIcone =
                autorIcone || null;

            config.rodape =
                ler("rodape") || null;

            config.rodapeIcone =
                rodapeIcone || null;

            return atualizarPainelModal(
                interaction,
                config
            );
        }
    },

    // ================================
    // 🔽 SELECTS
    // ================================

    async handleSelect(
        interaction
    ) {
        const customId =
            interaction.customId;

        const userId =
            interaction.user.id;

        const config =
            sessoes.get(
                userId
            );

        if (!config) {
            return interaction.reply({
                content:
                    `${EMOJIS.erro} Sua sessão de sorteio expirou.`,
                flags:
                    MessageFlags.Ephemeral
            });
        }

        if (
            customId.startsWith(
                "sorteio_selecionar_canal_"
            )
        ) {
            const donoId =
                customId.replace(
                    "sorteio_selecionar_canal_",
                    ""
                );

            if (
                donoId !== userId
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} Apenas quem criou este sorteio pode escolher o canal.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            config.canalId =
                interaction.values[0];

            return interaction.update({
                embeds: [
                    criarEmbedPainel(
                        config
                    )
                ],
                components:
                    criarPainelSorteio(
                        userId,
                        Boolean(
                            config.sorteioId
                        ),
                        Boolean(
                            config.sorteioEncerrado
                        )
                    )
            });
        }

        if (
            customId.startsWith(
                "sorteio_selecionar_vencedores_"
            )
        ) {
            const donoId =
                customId.replace(
                    "sorteio_selecionar_vencedores_",
                    ""
                );

            if (
                donoId !== userId
            ) {
                return interaction.reply({
                    content:
                        `${EMOJIS.erro} Apenas quem criou este sorteio pode escolher os vencedores.`,
                    flags:
                        MessageFlags.Ephemeral
                });
            }

            const quantidade =
                Number(
                    interaction.values[0]
                );

            config.vencedores =
                Math.min(
                    Math.max(
                        quantidade || 1,
                        1
                    ),
                    20
                );

            return interaction.update({
                embeds: [
                    criarEmbedPainel(
                        config
                    )
                ],
                components:
                    criarPainelSorteio(
                        userId,
                        Boolean(
                            config.sorteioId
                        ),
                        Boolean(
                            config.sorteioEncerrado
                        )
                    )
            });
        }
    },

    // ================================
    // 🎟️ PARTICIPAÇÃO
    // ================================

    async handleParticipation(
        interaction
    ) {
        const id =
            interaction.customId.replace(
                "sorteio_participar_",
                ""
            );

        if (
            id === "preview"
        ) {
            return interaction.reply({
                content:
                    "👀 Essa é apenas uma prévia. O sorteio ainda não começou.",
                flags:
                    MessageFlags.Ephemeral
            });
        }

        const resultado =
            await participarSorteio(
                id,
                interaction.user.id,
                interaction.client,
                interaction.member
            );

        if (
            resultado.jaParticipa
        ) {
            return interaction.reply({
                content:
                    "🎟️ Você já está participando deste sorteio.\n\nDeseja sair dele?",
                components: [
                    new ActionRowBuilder()
                        .addComponents(
                            new ButtonBuilder()
                                .setCustomId(
                                    `sorteio_sair_${id}`
                                )
                                .setLabel(
                                    "Sair do sorteio"
                                )
                                .setEmoji(
                                    "🚪"
                                )
                                .setStyle(
                                    ButtonStyle.Danger
                                )
                        )
                ],
                flags:
                    MessageFlags.Ephemeral
            });
        }

        return interaction.reply({
            content:
                resultado.mensagem,
            flags:
                MessageFlags.Ephemeral
        });
    },

    iniciarSistemaSorteios,

    verificarSorteios,

    finalizarSorteio,

    atualizarMensagemSorteio
};

// Usado pelo painel do site (painelSorteio.js)
module.exports._painel = {
    criarConfig,
    criarSorteio,
    salvarExtrasSorteio,
    converterData,
    formatarData,
    criarEmbedPreview,
    criarBotoesSorteio,
    montarMensagemSorteio,
    buscarSorteio,
    buscarParticipantes,
    atualizarMensagemSorteio,
    finalizarSorteio,
    sortearVencedores,
    escolherVencedores,
    participarSorteio,
    lerVencedoresIds,
    criarEmbedResultado,
    criarBotoesResultado
};
