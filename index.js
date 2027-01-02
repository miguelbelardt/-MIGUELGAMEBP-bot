const {
    Client,
    GatewayIntentBits,
    Collection,
    REST,
    Routes,
    EmbedBuilder,
    AttachmentBuilder,
    AuditLogEvent,
    MessageFlags,
    Partials,
    ActivityType,
    Events
} = require("discord.js");

const http = require("http");
const fs = require("fs");
const path = require("path");

const {
    inicializarBanco,
    adicionarXP
} = require("./database/database");

const { definirBot, nomeBot } = require("./botNome.js");
const { gerarImagemDaMensagem } = require("./imagemMensagem.js");

const logs = require("./comandos/logs");
const join = require("./comandos/join");
const leave = require("./comandos/leave");
const reactrole = require("./comandos/reactrole");
const criarcall = require("./comandos/criarcall");

const monitor = require("./monitor.js");

// =====================================================
// 🛡️ PROTEÇÃO E LOGS DE ERROS DO NODE
// =====================================================

process.on("unhandledRejection", erro => {
    console.error("❌ UNHANDLED REJECTION:", erro);
});

process.on("uncaughtException", erro => {
    console.error("❌ UNCAUGHT EXCEPTION:", erro);
});

process.on("warning", aviso => {
    console.warn("⚠️ NODE WARNING:", aviso);
});

// =====================================================
// 🌐 SERVIDOR HTTP
// =====================================================

const PORT = process.env.PORT || 3000;

const servidor = http.createServer((req, res) => {
    // Rotas do painel do site (/auth/... e /api/...)
    if (require("./painelApi.js").tratar(req, res)) {
        return;
    }

    res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8"
    });

    res.end(`${nomeBot()} está online! 🤖`);
});

servidor.listen(PORT, "0.0.0.0", () => {
    console.log(
        `🌐 Servidor HTTP rodando na porta ${PORT}`
    );
});

// =====================================================
// 👑 ID DO DONO DO BOT
// =====================================================

const DONO_ID = "1124140396516225044";

// =====================================================
// 🔤 PREFIXO
// =====================================================

const PREFIXO = "'";

// =====================================================
// 🗑️ SISTEMA DE MENSAGENS APAGADAS
// =====================================================

const mensagensRecentes = new Map();

const exclusoesPendentes = new Map();

const TEMPO_CACHE_MENSAGEM = 10 * 60 * 1000;

const TEMPO_AGRUPAMENTO = 1000;

// =====================================================
// 🟡 STATUS DO BOT
// =====================================================

// Tempo que o bot fica Ausente ("Iniciando") depois de ficar pronto.
const TEMPO_STATUS_INICIANDO = 15 * 1000;

// A cada quantos ms o status normal alterna entre servidores/comandos.
const INTERVALO_STATUS = 10 * 60 * 1000;

const statusTransmissao = require("./statusTransmissao.js");

// Texto do status personalizado (aparece sem "Jogando").
const TEXTO_STATUS = "❓ Use 'help ou /help para ver os comandos!";

// Status enviado JÁ NO LOGIN (opção `presence` do Client).
// Sem isso o bot aparece Online e sem atividade até o "ready", que
// pode demorar (o discord.js espera todos os servidores carregarem).
const STATUS_INICIANDO = {
    status: "idle",

    activities: [
        {
            name:
                "🔄 Iniciando o bot...",

            type:
                ActivityType.Playing
        }
    ]
};

// =====================================================
// 🤖 CLIENTE DISCORD
// =====================================================

const client = new Client({
    presence:
        STATUS_INICIANDO,

    partials: [
        Partials.Message,
        Partials.Channel,
        Partials.Reaction
    ],

    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildInvites,
        GatewayIntentBits.DirectMessages
    ]
});

// =====================================================
// 📋 DISPONIBILIZAR SISTEMA DE LOGS NO CLIENT
// =====================================================

client.registrarLog = logs.registrarLog;
criarcall.iniciar(client);
require("./comandos/youtube").iniciar(client);
require("./niveis.js").iniciar(client);
require("./utilidade.js").iniciar(client);
require("./banbot.js").iniciar(client);
require("./contadores.js").iniciar(client);
require("./automod.js").iniciar(client);
require("./aniversarios.js").iniciar(client);
require("./starboard.js").iniciar(client);
require("./msgIdiomas.js").iniciar(client);
require("./rifas.js").iniciar(client);
require("./rifasGlobais.js").iniciar(client);
require("./figurinhas.js").iniciar(client);
require("./anoNovo.js").iniciar(client);
require("./backup.js").iniciar(client);
require("./autorole.js").iniciar(client);
require("./convites.js").iniciar(client);
require("./configUsuario.js").iniciar(client);
require("./configServidor.js").iniciar(client);
require("./painelApi.js").iniciar(client);

// =====================================================
// 👋 SISTEMA DE BOAS-VINDAS
// =====================================================

client.on(
    "guildMemberAdd",
    async membro => {

        try {

            await join.enviarBoasVindas(
                membro
            );

        } catch (erro) {

            console.error(
                "❌ Erro no sistema de boas-vindas:",
                erro
            );
        }
    }
);

// =====================================================
// 🗑️ FUNÇÃO PARA GUARDAR MENSAGEM RECENTE
// =====================================================

function guardarMensagemRecente(message) {

    if (!message?.id) {
        return;
    }

    if (!message.guild) {
        return;
    }

    const dados = {

        id:
            message.id,

        guildId:
            message.guild.id,

        guildNome:
            message.guild.name ||
            "Servidor desconhecido",

        canalId:
            message.channel?.id ||
            null,

        canalNome:
            message.channel?.name ||
            "Canal desconhecido",

        autorId:
            message.author?.id ||
            null,

        autorTag:
            message.author?.tag ||
            message.author?.username ||
            "Usuário desconhecido",

        autorNome:
            message.author?.username ||
            "Usuário desconhecido",

        autorExibicao:
            message.member?.displayName ||
            message.author?.globalName ||
            message.author?.username ||
            "Usuário desconhecido",

        autorAvatar:
            message.author?.displayAvatarURL
                ? message.author.displayAvatarURL({
                    extension: "png",
                    size: 128
                })
                : null,

        conteudo:
            message.content ||
            "",

        anexos:
            message.attachments
                ? [
                    ...message.attachments.values()
                ].map(
                    anexo => ({
                        nome:
                            anexo.name ||
                            "arquivo",

                        url:
                            anexo.url,

                        tipo:
                            anexo.contentType ||
                            ""
                    })
                )
                : [],

        criadoEm:
            message.createdTimestamp ||
            Date.now()
    };

    mensagensRecentes.set(
        message.id,
        dados
    );

    setTimeout(
        () => {

            const atual =
                mensagensRecentes.get(
                    message.id
                );

            if (
                atual &&
                Date.now() -
                    atual.criadoEm >=
                    TEMPO_CACHE_MENSAGEM
            ) {

                mensagensRecentes.delete(
                    message.id
                );
            }

        },
        TEMPO_CACHE_MENSAGEM + 1000
    );
}

// =====================================================
// 🗑️ PEGAR DADOS DA MENSAGEM APAGADA
// =====================================================

function obterDadosMensagemApagada(message) {

    if (!message?.id) {
        return null;
    }

    const dadosCache =
        mensagensRecentes.get(
            message.id
        );

    if (dadosCache) {

        mensagensRecentes.delete(
            message.id
        );

        return dadosCache;
    }

    return {

        id:
            message.id,

        guildId:
            message.guild?.id ||
            null,

        guildNome:
            message.guild?.name ||
            "Servidor desconhecido",

        canalId:
            message.channel?.id ||
            null,

        canalNome:
            message.channel?.name ||
            "Canal desconhecido",

        autorId:
            message.author?.id ||
            null,

        autorTag:
            message.author?.tag ||
            message.author?.username ||
            "Usuário desconhecido",

        autorNome:
            message.author?.username ||
            "Usuário desconhecido",

        autorExibicao:
            message.member?.displayName ||
            message.author?.globalName ||
            message.author?.username ||
            "Usuário desconhecido",

        autorAvatar:
            message.author?.displayAvatarURL
                ? message.author.displayAvatarURL({
                    extension: "png",
                    size: 128
                })
                : null,

        conteudo:
            message.content ||
            "",

        anexos:
            message.attachments
                ? [
                    ...message.attachments.values()
                ].map(
                    anexo => ({
                        nome:
                            anexo.name ||
                            "arquivo",

                        url:
                            anexo.url,

                        tipo:
                            anexo.contentType ||
                            ""
                    })
                )
                : [],

        criadoEm:
            message.createdTimestamp ||
            Date.now()
    };
}

// =====================================================
// 📝 FORMATAR UMA MENSAGEM APAGADA
// =====================================================

function formatarMensagemApagada(
    dados,
    numero
) {

    const data =
        new Date(
            dados.criadoEm ||
            Date.now()
        );

    const horario =
        data.toLocaleString(
            "pt-BR",
            {
                timeZone:
                    "America/Sao_Paulo"
            }
        );

    let texto =
        `========================================\n` +
        `MENSAGEM ${numero}\n` +
        `========================================\n\n` +

        `ID da mensagem: ${
            dados.id ||
            "Desconhecido"
        }\n` +

        `Autor: ${
            dados.autorTag ||
            "Desconhecido"
        }\n` +

        `ID do autor: ${
            dados.autorId ||
            "Desconhecido"
        }\n` +

        `Canal: #${
            dados.canalNome ||
            "Desconhecido"
        }\n` +

        `ID do canal: ${
            dados.canalId ||
            "Desconhecido"
        }\n` +

        `Servidor: ${
            dados.guildNome ||
            "Desconhecido"
        }\n` +

        `ID do servidor: ${
            dados.guildId ||
            "Desconhecido"
        }\n` +

        `Horário: ${horario}\n\n` +

        `Mensagem:\n` +

        `${
            dados.conteudo ||
            "[Conteúdo não disponível]"
        }\n`;

    if (
        dados.anexos?.length > 0
    ) {

        texto +=
            `\nAnexos:\n`;

        for (
            const anexo
            of dados.anexos
        ) {

            texto +=
                `- ${
                    anexo.nome
                }: ${
                    anexo.url
                }\n`;
        }
    }

    texto +=
        `\n----------------------------------------\n\n`;

    return texto;
}

// =====================================================
// 📄 CRIAR ARQUIVO DAS MENSAGENS APAGADAS
// =====================================================

function criarArquivoMensagensApagadas(
    mensagens
) {

    if (
        !mensagens ||
        mensagens.length === 0
    ) {

        return Buffer.from(
            "Nenhuma mensagem encontrada.",
            "utf8"
        );
    }

    const primeira =
        mensagens[0];

    let conteudo =
        `========================================\n` +
        `MENSAGENS APAGADAS\n` +
        `========================================\n\n` +

        `Servidor: ${
            primeira.guildNome ||
            "Desconhecido"
        }\n` +

        `ID do servidor: ${
            primeira.guildId ||
            "Desconhecido"
        }\n` +

        `Quantidade: ${
            mensagens.length
        }\n` +

        `Data do registro: ${
            new Date().toLocaleString(
                "pt-BR",
                {
                    timeZone:
                        "America/Sao_Paulo"
                }
            )
        }\n\n`;

    mensagens.forEach(
        (
            mensagem,
            index
        ) => {

            conteudo +=
                formatarMensagemApagada(
                    mensagem,
                    index + 1
                );
        }
    );

    return Buffer.from(
        conteudo,
        "utf8"
    );
}

// =====================================================
// 🗑️ ENVIAR LOG DE MENSAGEM APAGADA
// =====================================================

async function enviarLogMensagemApagada(
    guild,
    mensagens
) {

    if (
        !guild ||
        !mensagens ||
        mensagens.length === 0
    ) {
        return;
    }

    const mensagensDoServidor =
        mensagens.filter(
            mensagem =>
                mensagem.guildId ===
                guild.id
        );

    if (
        mensagensDoServidor.length === 0
    ) {
        return;
    }

    const config =
        await buscarConfigLog(
            guild.id,
            "mensagens_apagadas"
        );

    if (!config) {
        return;
    }

    const canal =
        guild.channels.cache.get(
            config.canal_id
        );

    if (
        !canal ||
        !canal.isTextBased()
    ) {
        return;
    }

    try {

        if (
            mensagensDoServidor.length === 1
        ) {

            const mensagem =
                mensagensDoServidor[0];

            const data =
                new Date(
                    mensagem.criadoEm ||
                    Date.now()
                );

            let descricao =
                `👤 **Autor:** ${
                    mensagem.autorId
                        ? `<@${mensagem.autorId}>`
                        : "Desconhecido"
                }\n` +

                `📢 **Canal:** ${
                    mensagem.canalId
                        ? `<#${mensagem.canalId}>`
                        : "Desconhecido"
                }\n\n` +

                `💬 **Mensagem:**\n` +

                `> ${
                    mensagem.conteudo
                        ? mensagem.conteudo.substring(
                            0,
                            3900
                        )
                        : mensagem.anexos?.length > 0
                            ? "[Sem texto, só anexo]"
                            : "[Conteúdo não disponível]"
                }`;

            const embed =
                new EmbedBuilder()
                    .setTitle(
                        "🗑️ Mensagem apagada"
                    )
                    .setDescription(
                        descricao
                    )
                    .setColor(
                        0xED4245
                    )
                    .setTimestamp(
                        data
                    );

            if (
                mensagem.anexos?.length > 0
            ) {

                const anexosTexto =
                    mensagem.anexos
                        .map(
                            anexo =>
                                `[${anexo.nome}](${anexo.url})`
                        )
                        .join("\n");

                embed.addFields({
                    name:
                        "📎 Anexos",

                    value:
                        anexosTexto.substring(
                            0,
                            1024
                        )
                });
            }

            // Só gera o "print" se a gente sabe algo da mensagem.
            const arquivos = [];

            if (
                mensagem.autorId ||
                mensagem.conteudo ||
                mensagem.anexos?.length > 0
            ) {

                const imagem =
                    await gerarImagemDaMensagem({
                        tipo:
                            "apagada",

                        guildNome:
                            mensagem.guildNome,

                        canalNome:
                            mensagem.canalNome,

                        autor: {
                            id:
                                mensagem.autorId,

                            nome:
                                mensagem.autorExibicao ||
                                mensagem.autorNome,

                            avatar:
                                mensagem.autorAvatar
                        },

                        ids: {
                            usuario:
                                mensagem.autorId,

                            servidor:
                                mensagem.guildId,

                            canal:
                                mensagem.canalId,

                            mensagem:
                                mensagem.id
                        },

                        mensagens: [{
                            conteudo:
                                mensagem.conteudo,

                            criadoEm:
                                mensagem.criadoEm,

                            anexos:
                                mensagem.anexos
                        }],

                        nomeBot:
                            nomeBot()
                    });

                if (imagem) {

                    arquivos.push(
                        new AttachmentBuilder(
                            imagem,
                            {
                                name:
                                    "mensagem.png"
                            }
                        )
                    );

                    embed.setImage(
                        "attachment://mensagem.png"
                    );
                }
            }

            await canal.send({
                embeds: [
                    embed
                ],

                files:
                    arquivos
            });

            return;
        }

        const arquivo =
            criarArquivoMensagensApagadas(
                mensagensDoServidor
            );

        const nomeArquivo =
            `mensagens-apagadas-${
                Date.now()
            }.txt`;

        const anexo =
            new AttachmentBuilder(
                arquivo,
                {
                    name:
                        nomeArquivo
                }
            );

        const primeira =
            mensagensDoServidor[0];

        const canaisDiferentes =
            new Set(
                mensagensDoServidor
                    .map(
                        mensagem =>
                            mensagem.canalId
                    )
                    .filter(Boolean)
            );

        let canalTexto;

        if (
            canaisDiferentes.size === 1
        ) {

            canalTexto =
                primeira.canalId
                    ? `<#${primeira.canalId}>`
                    : "Desconhecido";

        } else {

            canalTexto =
                "Vários canais";
        }

        const embed =
            new EmbedBuilder()
                .setTitle(
                    "🗑️ Mensagens apagadas em massa"
                )
                .setDescription(
                    `📊 **Quantidade:** ${
                        mensagensDoServidor.length
                    } mensagens\n` +

                    `📢 **Canal:** ${
                        canalTexto
                    }\n\n` +

                    `📎 As mensagens apagadas foram salvas no arquivo abaixo.`
                )
                .setColor(
                    0xED4245
                )
                .setTimestamp();

        await canal.send({
            embeds: [
                embed
            ],

            files: [
                anexo
            ]
        });

    } catch (erro) {

        console.error(
            "❌ Erro ao registrar mensagens apagadas:",
            erro
        );
    }
}

// =====================================================
// 🔎 BUSCAR CONFIGURAÇÃO DE LOG
// =====================================================

async function buscarConfigLog(
    guildId,
    tipo
) {

    try {

        const resultado =
            await logsBuscarConfig(
                guildId,
                tipo
            );

        return resultado;

    } catch (erro) {

        console.error(
            `❌ Erro ao buscar configuração do log ${tipo}:`,
            erro
        );

        return null;
    }
}

// =====================================================
// 🔎 FUNÇÃO INTERNA PARA CONSULTAR LOGS
// =====================================================

async function logsBuscarConfig(
    guildId,
    tipo
) {

    const resultado =
        await require(
            "./database/database"
        )
            .pool
            .query(
                `
                SELECT canal_id
                FROM logs_config
                WHERE guild_id = $1
                  AND tipo = $2
                `,
                [
                    guildId,
                    tipo
                ]
            );

    return (
        resultado.rows[0] ||
        null
    );
}

// =====================================================
// 🗑️ ADICIONAR MENSAGEM AO GRUPO DE EXCLUSÕES
// =====================================================

function adicionarMensagemAoGrupo(
    guild,
    dados
) {

    if (
        !guild ||
        !dados
    ) {
        return;
    }

    const guildId =
        guild.id;

    let grupo =
        exclusoesPendentes.get(
            guildId
        );

    if (!grupo) {

        grupo = {
            guildId,
            mensagens: [
                dados
            ],
            timer: null
        };

        exclusoesPendentes.set(
            guildId,
            grupo
        );

        grupo.timer =
            setTimeout(
                async () => {

                    const atual =
                        exclusoesPendentes.get(
                            guildId
                        );

                    if (
                        !atual ||
                        atual !== grupo
                    ) {
                        return;
                    }

                    exclusoesPendentes.delete(
                        guildId
                    );

                    try {

                        await enviarLogMensagemApagada(
                            guild,
                            atual.mensagens
                        );

                    } catch (erro) {

                        console.error(
                            `❌ Erro ao finalizar grupo de mensagens apagadas no servidor ${guildId}:`,
                            erro
                        );
                    }

                },
                TEMPO_AGRUPAMENTO
            );

        return;
    }

    grupo.mensagens.push(
        dados
    );
}

// =====================================================
// 🗑️ EVENTO DE UMA MENSAGEM APAGADA
// =====================================================

client.on(
    "messageDelete",
    async message => {

        try {

            if (
                !message ||
                !message.guild
            ) {
                return;
            }

            const dados =
                obterDadosMensagemApagada(
                    message
                );

            if (!dados) {
                return;
            }

            adicionarMensagemAoGrupo(
                message.guild,
                dados
            );

        } catch (erro) {

            console.error(
                "❌ Erro no evento messageDelete:",
                erro
            );
        }
    }
);

// =====================================================
// 🗑️ EVENTO DE VÁRIAS MENSAGENS APAGADAS
// =====================================================

client.on(
    "messageDeleteBulk",
    async mensagens => {

        try {

            if (
                !mensagens ||
                mensagens.size === 0
            ) {
                return;
            }

            const primeiraMensagem =
                mensagens.first();

            if (
                !primeiraMensagem ||
                !primeiraMensagem.guild
            ) {
                return;
            }

            const guild =
                primeiraMensagem.guild;

            for (
                const message
                of mensagens.values()
            ) {

                if (
                    message.guild?.id !==
                    guild.id
                ) {
                    continue;
                }

                const dados =
                    obterDadosMensagemApagada(
                        message
                    );

                if (!dados) {
                    continue;
                }

                adicionarMensagemAoGrupo(
                    guild,
                    dados
                );
            }

        } catch (erro) {

            console.error(
                "❌ Erro no evento messageDeleteBulk:",
                erro
            );
        }
    }
);

// =====================================================
// ✏️ EVENTO DE MENSAGEM EDITADA
// =====================================================

client.on(
    "messageUpdate",
    async (
        mensagemAntiga,
        mensagemNova
    ) => {

        try {

            if (
                !mensagemNova ||
                !mensagemNova.guild
            ) {
                return;
            }

            // Mensagem antiga fora do cache chega sem autor.
            if (
                !mensagemNova.author ||
                mensagemNova.author.bot
            ) {
                return;
            }

            const conteudoAntigo =
                mensagemAntiga?.content ||
                "";

            const conteudoNovo =
                mensagemNova?.content ||
                "";

            if (
                conteudoAntigo ===
                conteudoNovo
            ) {
                return;
            }

            const embed =
                new EmbedBuilder()
                    .setTitle(
                        "✏️ Mensagem editada"
                    )
                    .setDescription(
                        `👤 **Autor:** <@${mensagemNova.author.id}>\n` +
                        `📢 **Canal:** <#${mensagemNova.channel.id}>\n\n` +

                        `📝 **Antes:**\n` +
                        `> ${
                            conteudoAntigo
                                ? conteudoAntigo.substring(
                                    0,
                                    1800
                                )
                                : "[Conteúdo não disponível]"
                        }\n\n` +

                        `📝 **Depois:**\n` +
                        `> ${
                            conteudoNovo
                                ? conteudoNovo.substring(
                                    0,
                                    1800
                                )
                                : "[Conteúdo não disponível]"
                        }`
                    )
                    .setColor(
                        0xFEE75C
                    )
                    .setTimestamp();

            if (
                mensagemNova.url
            ) {

                embed.setFooter({
                    text:
                        "🔗 Clique no título da mensagem para acessar"
                });

                embed.setTitle(
                    "✏️ Mensagem editada"
                );
            }

            const arquivos = [];

            const imagem =
                await gerarImagemDaMensagem({
                    tipo:
                        "editada",

                    guildNome:
                        mensagemNova.guild.name,

                    canalNome:
                        mensagemNova.channel?.name,

                    autor: {
                        id:
                            mensagemNova.author.id,

                        nome:
                            mensagemNova.member?.displayName ||
                            mensagemNova.author.globalName ||
                            mensagemNova.author.username,

                        avatar:
                            mensagemNova.author.displayAvatarURL({
                                extension: "png",
                                size: 128
                            })
                    },

                    ids: {
                        usuario:
                            mensagemNova.author.id,

                        servidor:
                            mensagemNova.guild.id,

                        canal:
                            mensagemNova.channel?.id,

                        mensagem:
                            mensagemNova.id
                    },

                    mensagens: [
                        {
                            rotulo:
                                "ANTES",

                            conteudo:
                                conteudoAntigo,

                            criadoEm:
                                mensagemNova.createdTimestamp,

                            anexos:
                                []
                        },
                        {
                            rotulo:
                                "DEPOIS",

                            conteudo:
                                conteudoNovo,

                            criadoEm:
                                mensagemNova.editedTimestamp ||
                                Date.now(),

                            anexos:
                                mensagemNova.attachments
                                    ? [
                                        ...mensagemNova.attachments.values()
                                    ].map(
                                        anexo => ({
                                            nome:
                                                anexo.name ||
                                                "arquivo",

                                            url:
                                                anexo.url,

                                            tipo:
                                                anexo.contentType ||
                                                ""
                                        })
                                    )
                                    : []
                        }
                    ],

                    nomeBot:
                        nomeBot()
                });

            if (imagem) {

                arquivos.push(
                    new AttachmentBuilder(
                        imagem,
                        {
                            name:
                                "mensagem.png"
                        }
                    )
                );

                embed.setImage(
                    "attachment://mensagem.png"
                );
            }

            await client.registrarLog(
                mensagemNova.guild,
                "mensagens_editadas",
                embed,
                arquivos
            );

        } catch (erro) {

            console.error(
                "❌ Erro no evento messageUpdate:",
                erro
            );
        }
    }
);

// =====================================================
// 🔇 EVENTO DE TIMEOUT / ALTERAÇÃO DE MEMBRO
// =====================================================

client.on(
    "guildMemberUpdate",
    async (
        membroAntigo,
        membroNovo
    ) => {

        try {

            if (
                !membroNovo ||
                !membroNovo.guild
            ) {
                return;
            }

            const timeoutAntigo =
                membroAntigo.communicationDisabledUntilTimestamp;

            const timeoutNovo =
                membroNovo.communicationDisabledUntilTimestamp;

            if (
                timeoutAntigo ===
                timeoutNovo
            ) {
                return;
            }

            const recebeuTimeout =
                timeoutNovo &&
                (
                    !timeoutAntigo ||
                    timeoutNovo >
                        timeoutAntigo
                );

            const removeuTimeout =
                !timeoutNovo &&
                !!timeoutAntigo;

            if (
                !recebeuTimeout &&
                !removeuTimeout
            ) {
                return;
            }

            let moderador =
                null;

            let motivo =
                null;

            try {

                const registros =
                    await membroNovo.guild.fetchAuditLogs({
                        type:
                            AuditLogEvent.MemberUpdate,
                        limit:
                            10
                    });

                const registro =
                    registros.entries.find(
                        entrada =>
                            entrada.target?.id ===
                                membroNovo.id &&
                            Date.now() -
                                entrada.createdTimestamp <
                                10000
                    );

                if (
                    registro
                ) {

                    moderador =
                        registro.executor;

                    motivo =
                        registro.reason ||
                        null;
                }

            } catch (erroAudit) {

                console.warn(
                    "⚠️ Não foi possível consultar o Audit Log do timeout:",
                    erroAudit
                );
            }

            const embed =
                new EmbedBuilder()
                    .setTitle(
                        recebeuTimeout
                            ? "🔇 Membro recebeu timeout"
                            : "🔊 Timeout removido"
                    )
                    .setDescription(
                        `${
                            recebeuTimeout
                                ? "🔇"
                                : "🔊"
                        } ${
                            membroNovo.user
                        } ${
                            recebeuTimeout
                                ? "recebeu um timeout."
                                : "teve o timeout removido."
                        }`
                    )
                    .addFields(
                        {
                            name:
                                "👤 Membro",

                            value:
                                `${membroNovo.user.tag}\n\`${membroNovo.id}\``
                        },
                        {
                            name:
                                "⏱️ Timeout",

                            value:
                                recebeuTimeout
                                    ? `<t:${Math.floor(
                                        timeoutNovo / 1000
                                    )}:F>\n<t:${Math.floor(
                                        timeoutNovo / 1000
                                    )}:R>`
                                    : "Removido"
                        }
                    )
                    .setColor(
                        recebeuTimeout
                            ? 0xED4245
                            : 0x57F287
                    )
                    .setTimestamp();

            if (
                moderador
            ) {

                embed.addFields({
                    name:
                        "🛡️ Moderador",

                    value:
                        `${moderador}\n\`${moderador.id}\``
                });
            }

            if (
                motivo
            ) {

                embed.addFields({
                    name:
                        "📝 Motivo",

                    value:
                        motivo.substring(
                            0,
                            1024
                        )
                });
            }

            await client.registrarLog(
                membroNovo.guild,
                recebeuTimeout
                    ? "moderacao_timeout"
                    : "moderacao_timeout_removido",
                embed
            );

        } catch (erro) {

            console.error(
                "❌ Erro no evento guildMemberUpdate:",
                erro
            );
        }
    }
);

// =====================================================
// 🔨 EVENTO DE BANIMENTO
// =====================================================

client.on(
    "guildBanAdd",
    async ban => {

        try {

            if (
                !ban ||
                !ban.guild ||
                !ban.user
            ) {
                return;
            }

            let moderador =
                null;

            let motivo =
                null;

            try {

                const registros =
                    await ban.guild.fetchAuditLogs({
                        type:
                            AuditLogEvent.MemberBanAdd,
                        limit:
                            10
                    });

                const registro =
                    registros.entries.find(
                        entrada =>
                            entrada.target?.id ===
                                ban.user.id &&
                            Date.now() -
                                entrada.createdTimestamp <
                                10000
                    );

                if (
                    registro
                ) {

                    moderador =
                        registro.executor;

                    motivo =
                        registro.reason ||
                        null;
                }

            } catch (erroAudit) {

                console.warn(
                    "⚠️ Não foi possível consultar o Audit Log do banimento:",
                    erroAudit
                );
            }

            const embed =
                new EmbedBuilder()
                    .setTitle(
                        "🔨 Membro banido"
                    )
                    .setDescription(
                        `${ban.user} foi banido do servidor.`
                    )
                    .addFields({
                        name:
                            "👤 Membro",

                        value:
                            `${ban.user.tag}\n\`${ban.user.id}\``
                    })
                    .setColor(
                        0xED4245
                    )
                    .setTimestamp();

            if (
                moderador
            ) {

                embed.addFields({
                    name:
                        "🛡️ Moderador",

                    value:
                        `${moderador}\n\`${moderador.id}\``
                });
            }

            if (
                motivo
            ) {

                embed.addFields({
                    name:
                        "📝 Motivo",

                    value:
                        motivo.substring(
                            0,
                            1024
                        )
                });
            }

            await client.registrarLog(
                ban.guild,
                "moderacao_ban",
                embed
            );

        } catch (erro) {

            console.error(
                "❌ Erro no evento guildBanAdd:",
                erro
            );
        }
    }
);

// =====================================================
// 🔓 EVENTO DE DESBANIMENTO
// =====================================================

client.on(
    "guildBanRemove",
    async ban => {

        try {

            if (
                !ban ||
                !ban.guild ||
                !ban.user
            ) {
                return;
            }

            let moderador =
                null;

            let motivo =
                null;

            try {

                const registros =
                    await ban.guild.fetchAuditLogs({
                        type:
                            AuditLogEvent.MemberBanRemove,
                        limit:
                            10
                    });

                const registro =
                    registros.entries.find(
                        entrada =>
                            entrada.target?.id ===
                                ban.user.id &&
                            Date.now() -
                                entrada.createdTimestamp <
                                10000
                    );

                if (
                    registro
                ) {

                    moderador =
                        registro.executor;

                    motivo =
                        registro.reason ||
                        null;
                }

            } catch (erroAudit) {

                console.warn(
                    "⚠️ Não foi possível consultar o Audit Log do desbanimento:",
                    erroAudit
                );
            }

            const embed =
                new EmbedBuilder()
                    .setTitle(
                        "🔓 Membro desbanido"
                    )
                    .setDescription(
                        `${ban.user} foi desbanido do servidor.`
                    )
                    .addFields({
                        name:
                            "👤 Usuário",

                        value:
                            `${ban.user.tag}\n\`${ban.user.id}\``
                    })
                    .setColor(
                        0x57F287
                    )
                    .setTimestamp();

            if (
                moderador
            ) {

                embed.addFields({
                    name:
                        "🛡️ Moderador",

                    value:
                        `${moderador}\n\`${moderador.id}\``
                });
            }

            if (
                motivo
            ) {

                embed.addFields({
                    name:
                        "📝 Motivo",

                    value:
                        motivo.substring(
                            0,
                            1024
                        )
                });
            }

            await client.registrarLog(
                ban.guild,
                "moderacao_unban",
                embed
            );

        } catch (erro) {

            console.error(
                "❌ Erro no evento guildBanRemove:",
                erro
            );
        }
    }
);

// =====================================================
// 👢 EVENTO DE SAÍDA / KICK
// =====================================================

client.on(
    "guildMemberRemove",
    async membro => {

        try {

            if (
                !membro ||
                !membro.guild
            ) {
                return;
            }

            // =================================================
            // 👋 SISTEMA DE SAÍDA / LEAVE
            // =================================================

            try {

                await leave.enviarSaida(
                    membro
                );

            } catch (erroLeave) {

                console.error(
                    "❌ Erro no sistema de saída:",
                    erroLeave
                );
            }

            let registroKick =
                null;

            try {

                const registros =
                    await membro.guild.fetchAuditLogs({
                        type:
                            AuditLogEvent.MemberKick,
                        limit:
                            10
                    });

                registroKick =
                    registros.entries.find(
                        entrada =>
                            entrada.target?.id ===
                                membro.id &&
                            Date.now() -
                                entrada.createdTimestamp <
                                10000
                    );

            } catch (erroAudit) {

                console.warn(
                    "⚠️ Não foi possível consultar o Audit Log da expulsão:",
                    erroAudit
                );
            }

            if (
                !registroKick
            ) {
                return;
            }

            const moderador =
                registroKick.executor ||
                null;

            const motivo =
                registroKick.reason ||
                null;

            const embed =
                new EmbedBuilder()
                    .setTitle(
                        "👢 Membro expulso"
                    )
                    .setDescription(
                        `${membro.user} foi expulso do servidor.`
                    )
                    .addFields({
                        name:
                            "👤 Membro",

                        value:
                            `${membro.user.tag}\n\`${membro.id}\``
                    })
                    .setColor(
                        0xE67E22
                    )
                    .setTimestamp();

            if (
                moderador
            ) {

                embed.addFields({
                    name:
                        "🛡️ Moderador",

                    value:
                        `${moderador}\n\`${moderador.id}\``
                });
            }

            if (
                motivo
            ) {

                embed.addFields({
                    name:
                        "📝 Motivo",

                    value:
                        motivo.substring(
                            0,
                            1024
                        )
                });
            }

            await client.registrarLog(
                membro.guild,
                "moderacao_kick",
                embed
            );

        } catch (erro) {

            console.error(
                "❌ Erro no evento guildMemberRemove:",
                erro
            );
        }
    }
);

// =====================================================
// 🎙️ LOGS DE VOZ SEPARADOS
// =====================================================

client.on(
    "voiceStateUpdate",
    async (
        oldState,
        newState
    ) => {

        try {

            if (
                !newState.guild
            ) {
                return;
            }

            const membro =
                newState.member ||
                oldState.member;

            if (!membro) {
                return;
            }

            const guild =
                newState.guild;

            const usuario =
                `<@${membro.id}>`;

            if (
                !oldState.channelId &&
                newState.channelId
            ) {

                const canal =
                    newState.channel;

                const embed =
                    new EmbedBuilder()
                        .setTitle(
                            "🎙️ Membro entrou em call"
                        )
                        .setDescription(
                            `${usuario} entrou no canal de voz ${canal ? canal : "desconhecido"}.`
                        )
                        .addFields(
                            {
                                name:
                                    "👤 Membro",

                                value:
                                    `${membro.user.tag}\n\`${membro.id}\``
                            },
                            {
                                name:
                                    "🎙️ Canal",

                                value:
                                    canal
                                        ? `${canal}\n\`${canal.id}\``
                                        : "Desconhecido"
                            }
                        )
                        .setColor(
                            0x5865F2
                        )
                        .setTimestamp();

                await client.registrarLog(
                    guild,
                    "voz_entrada",
                    embed
                );

                return;
            }

            if (
                oldState.channelId &&
                !newState.channelId
            ) {

                const canal =
                    oldState.channel;

                const embed =
                    new EmbedBuilder()
                        .setTitle(
                            "🔴 Membro saiu da call"
                        )
                        .setDescription(
                            `${usuario} saiu do canal de voz ${canal ? canal : "desconhecido"}.`
                        )
                        .addFields(
                            {
                                name:
                                    "👤 Membro",

                                value:
                                    `${membro.user.tag}\n\`${membro.id}\``
                            },
                            {
                                name:
                                    "🎙️ Canal anterior",

                                value:
                                    canal
                                        ? `${canal}\n\`${canal.id}\``
                                        : "Desconhecido"
                            }
                        )
                        .setColor(
                            0xED4245
                        )
                        .setTimestamp();

                await client.registrarLog(
                    guild,
                    "voz_saida",
                    embed
                );

                return;
            }

            if (
                oldState.channelId &&
                newState.channelId &&
                oldState.channelId !==
                    newState.channelId
            ) {

                const canalAnterior =
                    oldState.channel;

                const canalNovo =
                    newState.channel;

                const embed =
                    new EmbedBuilder()
                        .setTitle(
                            "🔄 Membro mudou de canal"
                        )
                        .setDescription(
                            `${usuario} mudou de um canal de voz para outro.`
                        )
                        .addFields(
                            {
                                name:
                                    "👤 Membro",

                                value:
                                    `${membro.user.tag}\n\`${membro.id}\``
                            },
                            {
                                name:
                                    "📤 Saiu de",

                                value:
                                    canalAnterior
                                        ? `${canalAnterior}\n\`${canalAnterior.id}\``
                                        : "Desconhecido"
                            },
                            {
                                name:
                                    "📥 Entrou em",

                                value:
                                    canalNovo
                                        ? `${canalNovo}\n\`${canalNovo.id}\``
                                        : "Desconhecido"
                            }
                        )
                        .setColor(
                            0xFEE75C
                        )
                        .setTimestamp();

                await client.registrarLog(
                    guild,
                    "voz_mudanca",
                    embed
                );

                return;
            }

        } catch (erro) {

            console.error(
                "❌ Erro no sistema de logs de voz:",
                erro
            );
        }
    }
);

// =====================================================
// 📦 COLEÇÃO DE COMANDOS
// =====================================================

client.commands =
    new Collection();

const comandosPath =
    path.join(
        __dirname,
        "comandos"
    );

if (
    !fs.existsSync(
        comandosPath
    )
) {

    console.error(
        "❌ A pasta 'comandos' não foi encontrada!"
    );

    process.exit(1);
}

const arquivosComandos =
    fs
        .readdirSync(
            comandosPath
        )
        .filter(
            arquivo =>
                arquivo.endsWith(
                    ".js"
                )
        );

for (
    const arquivo
    of arquivosComandos
) {

    try {

        const caminho =
            path.join(
                comandosPath,
                arquivo
            );

        const comando =
            require(
                caminho
            );

        if (
            "data" in comando &&
            "execute" in comando
        ) {

            client.commands.set(
                comando.data.name,
                comando
            );

            console.log(
                `✅ Comando carregado: ${comando.data.name}`
            );

        } else if (
            // arquivos de apoio (sem comando próprio): não é erro
            !["join.js", "leave.js", "reactrole.js", "criarcall.js", "youtube.js"].includes(arquivo)
        ) {

            console.log(
                `⚠️ Comando inválido: ${arquivo}`
            );
        }

    } catch (erro) {

        console.error(
            `❌ Erro ao carregar ${arquivo}:`,
            erro
        );
    }
}

// =====================================================
// 🚀 REGISTRAR COMANDOS SLASH AUTOMATICAMENTE
// =====================================================

async function registrarComandos() {

    const TOKEN =
        process.env.DISCORD_TOKEN;

    const CLIENT_ID =
        process.env.CLIENT_ID;

    if (!TOKEN) {

        console.error(
            "❌ DISCORD_TOKEN não foi encontrado."
        );

        throw new Error(
            "DISCORD_TOKEN não configurado."
        );
    }

    if (!CLIENT_ID) {

        console.error(
            "❌ CLIENT_ID não foi encontrado."
        );

        throw new Error(
            "CLIENT_ID não configurado."
        );
    }

    const comandos = [];

    for (
        const [nome, comando]
        of client.commands
    ) {

        // comandos "ocultos" continuam carregados (botões, menus...), mas não viram /comando
        if (comando.oculto) continue;

        try {

            const dados =
                comando.data.toJSON();

            if (
                !dados.integration_types
            ) {

                dados.integration_types = [
                    0,
                    1
                ];
            }

            if (
                !dados.contexts
            ) {

                dados.contexts = [
                    0,
                    1,
                    2
                ];
            }

            comandos.push(
                dados
            );

            console.log(
                `📦 Preparado para registro: /${nome}`
            );

        } catch (erro) {

            console.error(
                `❌ Erro ao preparar /${nome}:`,
                erro
            );
        }
    }

    // =================================================
    // 🔎 VERIFICAR DUPLICADOS
    // =================================================

    const nomesComandos =
        comandos.map(
            comando =>
                comando.name
        );

    const duplicados =
        nomesComandos.filter(
            (
                nome,
                index
            ) =>
                nomesComandos.indexOf(
                    nome
                ) !== index
        );

    if (
        duplicados.length > 0
    ) {

        throw new Error(
            `Comandos duplicados encontrados: ${
                [
                    ...new Set(
                        duplicados
                    )
                ].join(
                    ", "
                )}`
        );
    }

    // =================================================
    // 🌐 REGISTRO GLOBAL
    // =================================================

    const rest =
        new REST({
            version:
                "10"
        }).setToken(
            TOKEN
        );

    console.log("");

    console.log(
        `🔄 Registrando ${comandos.length} comandos Slash...`
    );

    console.log(
        `🤖 CLIENT_ID: ${CLIENT_ID}`
    );

    try {

        await rest.put(
            Routes.applicationCommands(
                CLIENT_ID
            ),
            {
                body:
                    comandos
            }
        );

        console.log("");

        console.log(
            "✅ Comandos Slash globais registrados com sucesso!"
        );

        console.log(
            `📋 Total registrado: ${comandos.length}`
        );

    } catch (erro) {

        console.error("");
        console.error(
            "❌ Erro ao registrar os comandos Slash:"
        );

        console.error(
            erro
        );

        throw erro;
    }
}

// =====================================================
// 🟢 BOT ONLINE / STATUS
// =====================================================

let intervaloStatus = null;

// Fica true quando o bot termina a inicialização e entra no status normal.
let statusNormalAtivo = false;

// Último status enviado ao Discord (usado para reaplicar após reconexão).
let presencaAtual =
    STATUS_INICIANDO;

function esperar(ms) {

    return new Promise(
        resolve =>
            setTimeout(
                resolve,
                ms
            )
    );
}

async function definirPresenca(
    presenca
) {

    presencaAtual =
        presenca;

    try {

        await client.user.setPresence(
            presenca
        );

        return true;

    } catch (erro) {

        console.error(
            "❌ Erro ao atualizar o status:",
            erro
        );

        return false;
    }
}

client.once(
    Events.ClientReady,
    async () => {

        definirBot(client);

        console.log(
            `🤖 Bot online como ${client.user.tag}`
        );

        // =================================================
        // 🟡 STATUS DE INICIALIZAÇÃO
        // =================================================

        // O Discord já recebeu esse status no login (opção `presence`
        // do Client). Aqui só confirmamos UMA vez — reenviar a cada
        // segundo deixa o status piscando/dessincronizado.
        if (
            await definirPresenca(
                STATUS_INICIANDO
            )
        ) {

            console.log(
                "🟡 Status sincronizado: Ausente — 🔄 Iniciando o bot..."
            );
        }

        // =================================================
        // 🔔 SISTEMA AUTOMÁTICO DO DAILY
        // =================================================

        require("./painelDaily.js").iniciarNotificacoes(
            client
        );

        // Perfil Premium: volta ao padrão quando o Premium do servidor acaba
        require("./painelPerfilServidor.js").iniciar(client);

        // Cor do cargo do bot: pinta de roxo só quando entra em um servidor novo
        require("./corCargoBot.js").iniciar(client);
        require("./missoes.js").iniciar();
        require("./estatisticas.js").iniciar(client);
        require("./minecraft.js").iniciar(client);
        require("./logsServidor.js").iniciar(client);

        // =================================================
        // 🎉 SISTEMA AUTOMÁTICO DOS SORTEIOS
        // =================================================

        const comandoSorteio =
            client.commands.get(
                "sorteio"
            );

        if (
            comandoSorteio &&
            typeof comandoSorteio.iniciarSistemaSorteios ===
                "function"
        ) {

            comandoSorteio.iniciarSistemaSorteios(
                client
            );

        } else {

            console.log(
                "⚠️ Sistema automático de sorteios não foi encontrado."
            );
        }

        // =================================================
        // ⏳ 15 SEGUNDOS AUSENTE
        // =================================================

        const segundosIniciando =
            TEMPO_STATUS_INICIANDO / 1000;

        console.log(
            `⏳ Bot ficará Ausente durante ${segundosIniciando} segundos...`
        );

        for (
            let segundo = 1;
            segundo <= segundosIniciando;
            segundo++
        ) {

            await esperar(
                1000
            );

            console.log(
                `🟡 Status: Ausente — ${segundo}/${segundosIniciando}`
            );
        }

        // =================================================
        // 🟢 STATUS NORMAL DO BOT
        // =================================================

        let passoStatus = 0;

        let ultimaChave = null;
        let ultimoEnvio = 0;

        const atualizarStatus =
            async () => {

                try {

                    // Transmissão (configurada no site) tem prioridade até vencer
                    const transmissao =
                        await statusTransmissao.atual().catch(() => null);

                    const texto = TEXTO_STATUS;

                    const chave = transmissao
                        ? `s|${transmissao.nome}|${transmissao.url}`
                        : "c";

                    // Só reenvia se mudou ou passou o intervalo normal
                    if (
                        chave === ultimaChave &&
                        Date.now() - ultimoEnvio < INTERVALO_STATUS
                    ) {
                        return;
                    }

                    const atualizou =
                        await definirPresenca({
                            status: "online",

                            activities: [
                                transmissao
                                    ? {
                                        name: transmissao.nome,
                                        url: transmissao.url,
                                        type: ActivityType.Streaming
                                    }
                                    : {
                                        name: "Status",
                                        state: texto,
                                        type: ActivityType.Custom
                                    }
                            ]
                        });

                    if (!atualizou) {
                        return;
                    }

                    ultimaChave = chave;
                    ultimoEnvio = Date.now();

                    console.log(
                        transmissao
                            ? `🔴 Status sincronizado: Transmitindo — ${transmissao.nome}`
                            : `🟢 Status sincronizado: Online — ${texto}`
                    );

                    passoStatus =
                        (passoStatus + 1) % 3;

                } catch (erro) {

                    console.error(
                        "❌ Erro ao atualizar status normal:",
                        erro
                    );
                }
            };

        // Quando o dono muda a transmissão no site, aplica na hora
        statusTransmissao.aoMudar(atualizarStatus);

        // Limpa qualquer intervalo antigo antes de criar outro
        if (
            intervaloStatus
        ) {

            clearInterval(
                intervaloStatus
            );

            intervaloStatus =
                null;
        }

        // Primeiro status online imediatamente
        await atualizarStatus();

        // Depois alterna no intervalo definido
        intervaloStatus =
            setInterval(
                atualizarStatus,
                60 * 1000
            );

        statusNormalAtivo =
            true;
    }
);

// =====================================================
// 🔄 REAPLICAR STATUS APÓS RECONEXÃO
// =====================================================

// Se o Discord abrir uma sessão nova, ele volta com o status do
// login ("Iniciando"). Reaplica o status atual para não ficar
// Ausente por engano até o próximo ciclo.
client.on(
    Events.ShardReady,
    async () => {

        if (!statusNormalAtivo) {
            return;
        }

        if (
            await definirPresenca(
                presencaAtual
            )
        ) {

            console.log(
                "🔄 Status reaplicado após reconexão."
            );
        }
    }
);

// =====================================================
// 🔌 EVENTOS DE CONEXÃO DO DISCORD
// =====================================================

client.on(
    "error",
    erro => {

        console.error(
            "❌ Erro no cliente Discord:",
            erro
        );
    }
);

client.on(
    "warn",
    aviso => {

        console.warn(
            "⚠️ Aviso do Discord:",
            aviso
        );
    }
);

client.on(
    "shardDisconnect",
    (
        evento,
        shardId
    ) => {

        console.error(
            `🔴 Discord desconectou o shard ${shardId}.`,
            evento
        );
    }
);

client.on(
    "shardReconnecting",
    shardId => {

        console.log(
            `🔄 Tentando reconectar o shard ${shardId}...`
        );
    }
);

client.on(
    "shardResume",
    (
        replayedEvents,
        shardId
    ) => {

        console.log(
            `🟢 Conexão restaurada no shard ${shardId}. Eventos recuperados: ${replayedEvents}`
        );
    }
);

// =====================================================
// 💬 COMANDOS POR PREFIXO (o XP é do niveis.js)
// =====================================================

client.on(
    "messageCreate",
    async message => {

        if (
            message.guild
        ) {

            guardarMensagemRecente(
                message
            );
        }

        // Console do site: guarda quem mandou DM para o bot
        if (!message.guild) { try { require("./consoleBot.js").aoMensagem(message); } catch { /* sem problema */ } }

        // estatísticas do servidor: só contagens, nunca o texto
        try { require("./estatisticas.js").aoMensagem(message); } catch { /* sem problema */ }

        // missões diárias: conta mensagens
        try { require("./missoes.js").aoMensagem(message); } catch { /* sem problema */ }

        // chat de duas vias: mensagens do canal do log vão para o jogo
        try {
            require("./minecraft.js").aoMensagem(message);
        } catch { /* sem problema */ }

        if (
            message.author.bot
        ) {
            return;
        }

        // DMs só aparecem no Console do site; comandos por prefixo funcionam só em servidores
        if (!message.guild) {
            return;
        }

        const conteudo =
            message.content.trim();

        if (!conteudo) {
            return;
        }

        // Prefixo do servidor (Premium pode trocar; o padrão é o ')
        const prefixoAtual =
            message.guild
                ? await require("./prefixoServidor.js").efetivo(message.guild.id)
                : PREFIXO;

        if (
            !conteudo
                .toLowerCase()
                .startsWith(
                    prefixoAtual.toLowerCase()
                )
        ) {

            return;
        }

        const depoisDoPrefixo =
            conteudo
                .slice(prefixoAtual.length)
                .trim();

        if (
            !depoisDoPrefixo
        ) {
            return;
        }

        const partes =
            depoisDoPrefixo.split(
                /\s+/
            );

        const nomeComando =
            partes
                .shift()
                .toLowerCase();

        // Servidor que desligou os comandos com ' no /server-config
        if (
            message.guild &&
            !(await require("./configServidor.js").obter(message.guild.id)).prefixo
        ) {
            return;
        }

        let comando =
            client.commands.get(
                nomeComando
            );

        // Comandos movidos para o site não funcionam mais pelo prefixo
        if (comando?.oculto) {
            comando = null;
        }

        // Comandos criados pelo próprio servidor (aba "Comandos" do site)
        if (!comando && message.guild) {
            try {
                const personalizado =
                    await require("./comandosServidor.js").achar(
                        message.guild.id,
                        nomeComando
                    );

                if (personalizado) {
                    if (monitor.estaBloqueado(message.author.id, message.guild.id)) {
                        return;
                    }

                    if (!require("./comandosServidor.js").podeUsar(personalizado, message.member)) {
                        await message.reply({
                            content: "🚫 Você não tem permissão para usar este comando.",
                            allowedMentions: { parse: [], repliedUser: false }
                        });

                        return;
                    }

                    monitor.registrarUso(`servidor:${personalizado.nome}`);

                    await message.reply(
                        require("./comandosServidor.js").montarResposta(
                            personalizado,
                            message
                        )
                    );

                    return;
                }
            } catch (erro) {
                console.error(
                    "❌ Erro em comando do servidor:",
                    erro
                );
            }
        }

        if (!comando) {

            // Com prefixo personalizado (ex.: "." ou "!") qualquer frase começaria
            // um "comando": nesse caso ignora em silêncio.
            if (prefixoAtual !== PREFIXO) {
                return;
            }

            console.log(
                `⚠️ Comando não encontrado: ${nomeComando}`
            );

            try {

                await message.reply(
                    "❌ Comando não encontrado!\n📋 Use `'help` para ver a lista de comandos."
                );

            } catch (erro) {

                console.error(
                    "❌ Não foi possível enviar a mensagem de comando não encontrado:",
                    erro
                );
            }

            return;
        }

        // Bloqueados (área do dono no site) são ignorados em silêncio
        if (
            monitor.estaBloqueado(
                message.author.id,
                message.guild?.id
            )
        ) {
            return;
        }

        monitor.registrarUso(
            nomeComando
        );

        try { require("./missoes.js").contar(message.author.id, "comandos"); } catch { /* sem problema */ }

        console.log(
            `📩 Comando por prefixo: ${message.content}`
        );

        if (
            typeof comando.handlePrefix ===
            "function"
        ) {

            try {

                await comando.handlePrefix(
                    message,
                    partes
                );

                console.log(
                    `✅ Comando por prefixo executado: ${message.content}`
                );

            } catch (erro) {

                console.error(
                    `❌ Erro no comando por prefixo ${nomeComando}:`,
                    erro
                );

                try {

                    await message.reply(
                        "❌ Deu erro ao executar esse comando.\n🔄 Tente novamente mais tarde."
                    );

                } catch (erroResposta) {

                    console.error(
                        "❌ Não foi possível enviar a mensagem de erro:",
                        erroResposta
                    );
                }
            }

            return;
        }

        console.log(
            `⚠️ O comando ${nomeComando} ainda não possui suporte por prefixo.`
        );

        try {

            await message.reply(
                "⚠️ Esse comando ainda não pode ser usado pelo prefixo.\n📋 Use `'help` para ver os comandos disponíveis."
            );

        } catch (erro) {

            console.error(
                "❌ Não foi possível enviar a mensagem:",
                erro
            );
        }
    }
);

// =====================================================
// 🎭 REACTION ROLE
// =====================================================

client.on("messageReactionAdd", async (reaction, user) => {
    try {
        if (user.bot) return;

        try { require("./missoes.js").contar(user.id, "reacoes"); } catch { /* sem problema */ }

        if (reaction.partial) {
            await reaction.fetch();
        }

        if (
            typeof reactrole.handleReaction === "function"
        ) {
            await reactrole.handleReaction(
                reaction,
                user,
                true
            );
        }

    } catch (erro) {
        console.error(
            "❌ Erro ao adicionar Reaction Role:",
            erro
        );
    }
});

// =====================================================
// 💡 SUGESTÕES - BOTÕES NA DM DO DONO
// =====================================================

client.on("interactionCreate", async interaction => {
    try {
        if (
            (interaction.isButton() || interaction.isModalSubmit()) &&
            interaction.customId.startsWith("sugestao_")
        ) {
            const comando = client.commands.get("sugestao");

            if (comando && typeof comando.tratarInteracao === "function") {
                await comando.tratarInteracao(interaction);
            }
        }
    } catch (erro) {
        console.error("❌ Erro nos botões da sugestão:", erro);

        try {
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({
                    content: "❌ Não foi possível concluir essa ação.",
                    flags: MessageFlags.Ephemeral
                });
            }
        } catch { }
    }
});

// =====================================================
// 🎭 REACTION ROLE - PAINEL
// =====================================================

client.on("interactionCreate", async interaction => {
    try {

        // =================================================
        // 🖱️ BOTÕES / MODAIS / SELECTS DO PAINEL
        // =================================================

        if (
            (
                interaction.isButton() ||
                interaction.isModalSubmit() ||
                interaction.isChannelSelectMenu()
            ) &&
            interaction.customId.startsWith("rr_")
        ) {
            if (
                typeof reactrole.tratarInteracao ===
                "function"
            ) {
                await reactrole.tratarInteracao(
                    interaction
                );
            }

            return;
        }

    } catch (erro) {
        console.error(
            "❌ Erro ao processar interação do Reaction Role:",
            erro
        );

        try {
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp({
                    content:
                        "❌ Ocorreu um erro ao processar o Reaction Role.",
                    flags: MessageFlags.Ephemeral
                });
            } else {
                await interaction.reply({
                    content:
                        "❌ Ocorreu um erro ao processar o Reaction Role.",
                    flags: MessageFlags.Ephemeral
                });
            }
        } catch (erroResposta) {
            console.error(
                "❌ Erro ao enviar resposta do Reaction Role:",
                erroResposta
            );
        }
    }
});

// =====================================================
// 📩 INTERAÇÕES
// =====================================================

client.on(
    "interactionCreate",
    async interaction => {

        console.log(
            `📩 Interação recebida: ${
                interaction.commandName ||
                interaction.customId ||
                "desconhecida"
            }`
        );

        // =================================================
        // 👋 SISTEMA DE BOAS-VINDAS / JOIN
        // =================================================

        if (
            interaction.customId &&
            interaction.customId.startsWith(
                "join_"
            )
        ) {

            try {

                const tratou =
                    await join.tratarInteracao(
                        interaction
                    );

                if (
                    tratou
                ) {
                    return;
                }

            } catch (erro) {

                console.error(
                    "❌ Erro no sistema de configuração do Join:",
                    erro
                );

                try {

                    if (
                        !interaction.replied &&
                        !interaction.deferred
                    ) {

                        await interaction.reply({
                            content:
                                "❌ Deu erro ao configurar o sistema de boas-vindas.",

                            flags:
                                MessageFlags.Ephemeral
                        });

                    } else {

                        await interaction.followUp({
                            content:
                                "❌ Deu erro ao configurar o sistema de boas-vindas.",

                            flags:
                                MessageFlags.Ephemeral
                        });
                    }

                } catch (
                    erroResposta
                ) {

                    console.error(
                        "❌ Não foi possível responder ao erro do Join:",
                        erroResposta
                    );
                }
            }

            return;
        }

        // =================================================
        // 👋 SISTEMA DE SAÍDA / LEAVE
        // =================================================

        if (
            interaction.customId &&
            interaction.customId.startsWith(
                "leave_"
            )
        ) {

            try {

                const tratou =
                    await leave.tratarInteracao(
                        interaction
                    );

                if (
                    tratou
                ) {
                    return;
                }

            } catch (erro) {

                console.error(
                    "❌ Erro no sistema de configuração do Leave:",
                    erro
                );

                try {

                    if (
                        !interaction.replied &&
                        !interaction.deferred
                    ) {

                        await interaction.reply({
                            content:
                                "❌ Deu erro ao configurar o sistema de saída.",

                            flags:
                                MessageFlags.Ephemeral
                        });

                    } else {

                        await interaction.followUp({
                            content:
                                "❌ Deu erro ao configurar o sistema de saída.",

                            flags:
                                MessageFlags.Ephemeral
                        });
                    }

                } catch (
                    erroResposta
                ) {

                    console.error(
                        "❌ Não foi possível responder ao erro do Leave:",
                        erroResposta
                    );
                }
            }

            return;
        }

        // =================================================
        // 📝 SISTEMA DE REGISTRO
        // =================================================

        if (
            interaction.customId &&
            (
                interaction.customId.startsWith(
                    "registro_"
                ) ||
                interaction.customId.startsWith(
                    "reg_"
                )
            )
        ) {

            const comandoRegistrar =
                client.commands.get(
                    "registrar"
                );

            if (
                comandoRegistrar &&
                typeof comandoRegistrar.handleInteraction ===
                    "function"
            ) {

                try {

                    await comandoRegistrar.handleInteraction(
                        interaction
                    );

                } catch (erro) {

                    console.error(
                        "❌ Erro no sistema de registro:",
                        erro
                    );

                    try {

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao executar o sistema de registro.",

                                flags:
                                    MessageFlags.Ephemeral
                            });

                        } else {

                            await interaction.followUp({
                                content:
                                    "❌ Deu erro ao executar o sistema de registro.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }

                    } catch (
                        erroResposta
                    ) {

                        console.error(
                            "❌ Não foi possível responder ao erro do sistema de registro:",
                            erroResposta
                        );
                    }
                }

            } else {

                console.error(
                    "❌ O comando registrar não foi carregado ou não possui handleInteraction()."
                );

                try {

                    if (
                        !interaction.replied &&
                        !interaction.deferred
                    ) {

                        await interaction.reply({
                            content:
                                "❌ O sistema de registro não está disponível no momento.",

                            flags:
                                MessageFlags.Ephemeral
                        });
                    }

                } catch (erro) {

                    console.error(
                        "❌ Não foi possível responder à interação do registro:",
                        erro
                    );
                }
            }

            return;
        }

        // =================================================
        // 🔎 AUTOCOMPLETE
        // =================================================

        if (
            interaction.isAutocomplete()
        ) {

            const comando =
                client.commands.get(
                    interaction.commandName
                );

            if (
                comando &&
                typeof comando.autocomplete ===
                    "function"
            ) {

                try {

                    await comando.autocomplete(
                        interaction
                    );

                } catch (erro) {

                    console.error(
                        `❌ Erro no autocomplete do comando /${interaction.commandName}:`,
                        erro
                    );

                    try {

                        await interaction.respond(
                            []
                        );

                    } catch (
                        erroResposta
                    ) {

                        console.error(
                            "❌ Não foi possível responder ao autocomplete:",
                            erroResposta
                        );
                    }
                }

            } else {

                try {

                    await interaction.respond(
                        []
                    );

                } catch (erro) {

                    console.error(
                        "❌ Não foi possível responder ao autocomplete:",
                        erro
                    );
                }
            }

            return;
        }

        // =================================================
        // 📋 SISTEMA DE LOGS
        // =================================================

        if (
            interaction.customId &&
            interaction.customId.startsWith(
                "logs_"
            )
        ) {

            const comandoLogs =
                client.commands.get(
                    "logs"
                );

            if (
                comandoLogs &&
                typeof comandoLogs.handleInteraction ===
                    "function"
            ) {

                try {

                    await comandoLogs.handleInteraction(
                        interaction
                    );

                } catch (erro) {

                    console.error(
                        "❌ Erro no sistema de logs:",
                        erro
                    );

                    try {

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao executar o sistema de logs.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }

                    } catch (
                        erroResposta
                    ) {

                        console.error(
                            "❌ Não foi possível responder ao erro do sistema de logs:",
                            erroResposta
                        );
                    }
                }

            } else {

                console.error(
                    "❌ O comando logs não foi carregado."
                );
            }

            return;
        }

        // =================================================
        // 📋 MENUS DE SELEÇÃO
        // =================================================

        if (
            interaction.isAnySelectMenu()
        ) {

            if (
                interaction.customId.startsWith(
                    "sorteio_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "sorteio"
                    );

                if (
                    comando &&
                    typeof comando.handleSelect ===
                        "function"
                ) {

                    try {

                        await comando.handleSelect(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no menu do sorteio:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao selecionar a opção do sorteio.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            if (
                interaction.customId.startsWith(
                    "ticket_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "ticket"
                    );

                if (
                    comando &&
                    typeof comando.handleSelectMenu ===
                        "function"
                ) {

                    try {

                        await comando.handleSelectMenu(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no menu do ticket:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao configurar o ticket.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            if (
                interaction.customId.startsWith(
                    "pptduo_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "pptduo"
                    );

                if (
                    comando &&
                    typeof comando.handleSelect ===
                        "function"
                ) {

                    try {

                        await comando.handleSelect(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no menu do PPT Duo:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao escolher o jogador do PPT Duo.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            return;
        }

        // =================================================
        // 🔘 BOTÕES
        // =================================================

        if (
            interaction.isButton()
        ) {

            if (
                interaction.customId ===
                "ajuda_comandos"
            ) {

                const comando =
                    client.commands.get(
                        "ajuda"
                    );

                if (
                    comando &&
                    typeof comando.handleButton ===
                        "function"
                ) {

                    try {

                        await comando.handleButton(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no botão da ajuda:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao executar esse comando.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            if (
                interaction.customId.startsWith(
                    "embed_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "embed"
                    );

                if (
                    comando &&
                    typeof comando.handleButton ===
                        "function"
                ) {

                    try {

                        await comando.handleButton(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no botão do embed:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao executar esse comando.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            if (
                interaction.customId.startsWith(
                    "ticket_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "ticket"
                    );

                if (
                    comando &&
                    typeof comando.handleButton ===
                        "function"
                ) {

                    try {

                        await comando.handleButton(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no botão do ticket:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao configurar o ticket.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            if (
                interaction.customId.startsWith(
                    "sorteio_participar_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "sorteio"
                    );

                if (
                    comando &&
                    typeof comando.handleParticipation ===
                        "function"
                ) {

                    try {

                        await comando.handleParticipation(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro ao participar do sorteio:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao participar do sorteio.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            if (
                interaction.customId.startsWith(
                    "sorteio_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "sorteio"
                    );

                if (
                    comando &&
                    typeof comando.handleButton ===
                        "function"
                ) {

                    try {

                        await comando.handleButton(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no botão do sorteio:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao executar o sorteio.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            if (
                interaction.customId.startsWith(
                    "pptduo_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "pptduo"
                    );

                if (
                    comando &&
                    typeof comando.handleButton ===
                        "function"
                ) {

                    try {

                        await comando.handleButton(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no botão do PPT Duo:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao jogar no PPT Duo.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            if (
                interaction.customId.startsWith(
                    "ppt_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "ppt"
                    );

                if (
                    comando &&
                    typeof comando.handleButton ===
                        "function"
                ) {

                    try {

                        await comando.handleButton(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no botão do PPT:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao jogar Pedra, Papel e Tesoura.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            return;
        }

        // =====================================================
        // 📝 MODAIS
        // =====================================================

        if (
            interaction.isModalSubmit()
        ) {

            if (
                interaction.customId.startsWith(
                    "embed_modal_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "embed"
                    );

                if (
                    comando &&
                    typeof comando.handleModal ===
                        "function"
                ) {

                    try {

                        await comando.handleModal(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no modal do embed:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao executar esse comando.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            if (
                interaction.customId.startsWith(
                    "ticket_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "ticket"
                    );

                if (
                    comando &&
                    typeof comando.handleModal ===
                        "function"
                ) {

                    try {

                        await comando.handleModal(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no modal do ticket:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao configurar o ticket.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            if (
                interaction.customId.startsWith(
                    "sorteio_"
                )
            ) {

                const comando =
                    client.commands.get(
                        "sorteio"
                    );

                if (
                    comando &&
                    typeof comando.handleModal ===
                        "function"
                ) {

                    try {

                        await comando.handleModal(
                            interaction
                        );

                    } catch (erro) {

                        console.error(
                            "❌ Erro no modal do sorteio:",
                            erro
                        );

                        if (
                            !interaction.replied &&
                            !interaction.deferred
                        ) {

                            await interaction.reply({
                                content:
                                    "❌ Deu erro ao configurar o sorteio.",

                                flags:
                                    MessageFlags.Ephemeral
                            });
                        }
                    }
                }

                return;
            }

            return;
        }

        // =====================================================
        // 💬 SLASH COMMANDS
        // =====================================================

        if (
            !interaction.isChatInputCommand()
        ) {
            return;
        }

        const comando =
            client.commands.get(
                interaction.commandName
            );

        if (!comando) {

            console.log(
                `⚠️ Comando não encontrado: ${interaction.commandName}`
            );

            if (
                !interaction.replied &&
                !interaction.deferred
            ) {

                await interaction.reply({
                    content:
                        "❌ Comando não encontrado!",

                    flags:
                        MessageFlags.Ephemeral
                });
            }

            return;
        }

        const bloqueio =
            monitor.estaBloqueado(
                interaction.user.id,
                interaction.guildId
            );

        if (bloqueio) {

            return interaction.reply({
                content:
                    bloqueio === "servidor"
                        ? "🚫 Este servidor foi impedido de usar o bot."
                        : "🚫 Você foi impedido de usar o bot.",

                flags:
                    MessageFlags.Ephemeral
            }).catch(() => { });
        }

        monitor.registrarUso(
            interaction.commandName
        );

        try { require("./missoes.js").contar(interaction.user.id, "comandos"); } catch { /* sem problema */ }

        try {

            await comando.execute(
                interaction
            );

            console.log(
                `✅ Comando executado: /${interaction.commandName}`
            );

        } catch (erro) {

            console.error(
                `❌ Erro no comando /${interaction.commandName}:`,
                erro
            );

            try {

                if (
                    interaction.replied ||
                    interaction.deferred
                ) {

                    await interaction.followUp({
                        content:
                            "❌ Deu erro ao executar esse comando.\n🔄 Tente novamente mais tarde.",

                        flags:
                            MessageFlags.Ephemeral
                    });

                } else {

                    await interaction.reply({
                        content:
                            "❌ Deu erro ao executar esse comando.\n🔄 Tente novamente mais tarde.",

                        flags:
                            MessageFlags.Ephemeral
                    });
                }

            } catch (
                erroResposta
            ) {

                console.error(
                    "❌ Não foi possível enviar a mensagem de erro:",
                    erroResposta
                );
            }
        }
    }
);

// =====================================================
// 💾 BANCO + REGISTRO + LOGIN DO DISCORD
// =====================================================

async function iniciar() {

    try {

        console.log(
            "🚀 Iniciando bot..."
        );

        console.log(
            "💾 Conectando ao banco..."
        );

        await inicializarBanco();

        console.log(
            "💾 Banco de dados inicializado!"
        );

        // =================================================
        // 🌐 REGISTRAR SLASH COMMANDS
        // =================================================

        console.log(
            "🌐 Atualizando comandos Slash..."
        );

        await registrarComandos();

        // =================================================
        // 🔑 LOGIN
        // =================================================

        console.log(
            "🔑 Tentando conectar ao Discord..."
        );

        await client.login(
            process.env.DISCORD_TOKEN
        );

        console.log(
            "🔑 Login do Discord concluído!"
        );

    } catch (erro) {

        console.error(
            "❌ Erro ao iniciar o bot:",
            erro
        );

        process.exit(1);
    }
}

iniciar();
