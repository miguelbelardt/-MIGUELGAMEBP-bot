const {
    SlashCommandBuilder,
    EmbedBuilder,
    AttachmentBuilder
} = require("discord.js");
const { nomeBot } = require("../botNome.js");

const os = require("os");
const fs = require("fs");
const path = require("path");

// =====================================================
// 🖼️ BANNER DO BOT
// =====================================================
// Duas formas de usar (a primeira que existir ganha):
//
// 1) LINK: cole o endereço da imagem em BANNER_URL.
//    Tem que ser um link PERMANENTE (imgur, imgbb, GitHub
//    raw...). Links de anexo do Discord expiram.
//
// 2) ARQUIVO: deixe BANNER_URL vazio e coloque a imagem na
//    pasta "imagens" (na raiz do projeto, ao lado de
//    "comandos"), com o nome botinfo-banner.png.
//
// Se não tiver nenhum dos dois, o /botinfo funciona
// normalmente, só que sem o banner.

const BANNER_URL = "https://cdn.discordapp.com/attachments/1274464188432912425/1559895402583691284/botinfo-banner.png?ex=6ad0bd4d&is=6acf6bcd&hm=fb3a904ffd005609291d9232c8190556d394dcfc272cefdd876802810e0834a4&";

const BANNER_NOME = "botinfo-banner.png";

const BANNER_CAMINHO =
    path.join(
        __dirname,
        "..",
        "imagens",
        BANNER_NOME
    );

const COR = 0x5865F2;

// =====================================================
// ✨ BOTS QUE INSPIRARAM O BOT
// =====================================================
// Para trocar ou adicionar, é só mexer nesta lista.
// Se a menção (@) não aparecer direito no Discord,
// troque USAR_MENCAO para false e vai mostrar só o nome.

const INSPIRACOES = [
    { nome: "Zooukou", id: "1558458296514379796" },
    { nome: "Loritta", id: "297153970613387264" },
    { nome: "Carl-bot", id: "235148962103951360" },
    { nome: "Apolo", id: "1066094883573600307" }
];

const USAR_MENCAO = true;

// IDs que o Discord realmente reconhece (preenchido por conferirInspiracoes).
// Se um ID não existir, em vez de aparecer <@123...> cru, mostra o nome em negrito.
const idsValidos = new Set();
let inspiracoesConferidas = false;

async function conferirInspiracoes(client) {
    if (inspiracoesConferidas) return;

    for (const bot of INSPIRACOES) {
        try {
            await client.users.fetch(bot.id);
            idsValidos.add(bot.id);
        } catch (erro) {
            console.warn(
                `⚠️ /botinfo: o ID de "${bot.nome}" (${bot.id}) não foi encontrado no Discord. Confira o ID.`
            );
        }
    }

    inspiracoesConferidas = true;
}

function listarInspiracoes(emDM = false) {
    const itens =
        INSPIRACOES.map(bot =>
            USAR_MENCAO && !emDM && idsValidos.has(bot.id)
                ? `<@${bot.id}>`
                : `**${bot.nome}**`
        );

    if (itens.length <= 1) {
        return itens.join("");
    }

    return (
        itens.slice(0, -1).join(", ") +
        " e " +
        itens[itens.length - 1]
    );
}

// =====================================================
// 🕐 FORMATAR TEMPO LIGADO
// =====================================================

function formatarTempo(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));

    const dias = Math.floor(total / 86400);
    const horas = Math.floor((total % 86400) / 3600);
    const minutos = Math.floor((total % 3600) / 60);
    const segundos = total % 60;

    const partes = [];

    if (dias) partes.push(`${dias}d`);
    if (dias || horas) partes.push(`${horas}h`);
    if (dias || horas || minutos) partes.push(`${minutos}m`);

    partes.push(`${segundos}s`);

    return partes.join(" ");
}

function versaoDiscordJs() {
    try {
        return require("discord.js").version || "?";
    } catch (erro) {
        return "?";
    }
}

// =====================================================
// 👑 DESCOBRIR QUEM CRIOU O BOT
// =====================================================
// Pega o dono da aplicação direto do Discord (não precisa
// colocar ID no código). Se for uma equipe, mostra o dono
// da equipe. Se não conseguir, usa o texto padrão.

const CRIADOR_PADRAO = "Miguel";

let criadorEmCache = null;

async function pegarCriador(client) {
    if (criadorEmCache) {
        return criadorEmCache;
    }

    try {
        const aplicacao =
            await client.application.fetch();

        const dono = aplicacao.owner;

        if (dono) {
            const id =
                dono.members
                    ? dono.ownerId
                    : dono.id;

            if (id) {
                criadorEmCache = `<@${id}>`;
                return criadorEmCache;
            }
        }

    } catch (erro) {
        console.warn(
            "⚠️ /botinfo: não foi possível descobrir o criador do bot:",
            erro?.message || erro
        );
    }

    return CRIADOR_PADRAO;
}

// =====================================================
// 🤖 MONTAR EMBED
// =====================================================

function criarEmbed(client, latenciaResposta, criador, emDM = false) {
    const bot = client.user;

    const criadoEm =
        Math.floor(bot.createdTimestamp / 1000);

    const totalMembros =
        client.guilds.cache.reduce(
            (soma, servidor) =>
                soma + (servidor.memberCount || 0),
            0
        );

    const ping =
        client.ws.ping >= 0
            ? `${Math.round(client.ws.ping)}ms`
            : "calculando...";

    const memoria =
        (process.memoryUsage().rss / 1024 / 1024)
            .toFixed(1);

    const comandos =
        client.commands?.size ??
        client.application?.commands?.cache?.size ??
        0;

    const embed =
        new EmbedBuilder()
            .setColor(COR)
            .setTitle(`🤖 ${bot.username}`)
            .setDescription(
                `Olá! Eu sou o **${nomeBot()}**, um bot feito por ${criador || CRIADOR_PADRAO} ` +
                `para deixar o servidor mais divertido e organizado, com economia, XP, tickets, ` +
                `sorteios, registro, calls personalizadas, boas-vindas e muito mais.\n\n` +
                `✨ Fui inspirado em bots incríveis como ${listarInspiracoes(emDM)}.`
            )
            .setThumbnail(
                bot.displayAvatarURL({
                    size: 512
                })
            )
            .addFields(
                {
                    name: "🆔 ID",
                    value: `\`${bot.id}\``,
                    inline: true
                },
                {
                    name: "👑 Criador",
                    value: criador || CRIADOR_PADRAO,
                    inline: true
                },
                {
                    name: "📅 Criado em",
                    value: `<t:${criadoEm}:D>\n(<t:${criadoEm}:R>)`,
                    inline: true
                },
                {
                    name: "🟢 Ligado há",
                    value: formatarTempo(client.uptime || 0),
                    inline: true
                },
                {
                    name: "🌐 Servidores",
                    value: String(client.guilds.cache.size),
                    inline: true
                },
                {
                    name: "👥 Membros",
                    value: `${totalMembros}\n(soma dos servidores)`,
                    inline: true
                },
                {
                    name: "💬 Canais",
                    value: String(client.channels.cache.size),
                    inline: true
                },
                {
                    name: "⌨️ Comandos",
                    value: String(comandos),
                    inline: true
                },
                {
                    name: "📡 Ping",
                    value:
                        `API: ${ping}` +
                        (
                            latenciaResposta !== null
                                ? `\nResposta: ${latenciaResposta}ms`
                                : ""
                        ),
                    inline: true
                },
                {
                    name: "🧠 Memória",
                    value: `${memoria} MB`,
                    inline: true
                },
                {
                    name: "🧰 Tecnologia",
                    value:
                        `Node.js ${process.version}\n` +
                        `discord.js ${versaoDiscordJs()}`,
                    inline: true
                },
                {
                    name: "💻 Sistema",
                    value: `${os.platform()} (${os.arch()})`,
                    inline: true
                }
            )
            .setFooter({
                text: nomeBot()
            });

    return embed;
}

// =====================================================
// 💬 MONTAR RESPOSTA (EMBED + BANNER)
// =====================================================

function criarResposta(client, latenciaResposta, criador, emDM = false) {
    const embed =
        criarEmbed(
            client,
            latenciaResposta,
            criador,
            emDM
        );

    const resposta = {
        embeds: [embed]
    };

    if (/^https?:\/\//i.test(BANNER_URL)) {
        embed.setImage(BANNER_URL);

    } else if (fs.existsSync(BANNER_CAMINHO)) {
        resposta.files = [
            new AttachmentBuilder(
                BANNER_CAMINHO,
                { name: BANNER_NOME }
            )
        ];

        embed.setImage(
            `attachment://${BANNER_NOME}`
        );
    }

    return resposta;
}

// =====================================================
// 🤖 COMANDO
// =====================================================

module.exports = {
    data: new SlashCommandBuilder()
        .setName("botinfo")
        .setDescription("Veja informações sobre o bot. 🤖"),

    criarEmbed,
    criarResposta,
    BANNER_CAMINHO,
    BANNER_URL,
    formatarTempo,
    pegarCriador,
    listarInspiracoes,
    conferirInspiracoes,

    async execute(interaction) {
        try {
            const latencia =
                Math.max(
                    0,
                    Date.now() - interaction.createdTimestamp
                );

            await conferirInspiracoes(interaction.client);

            await interaction.reply(
                criarResposta(
                    interaction.client,
                    latencia,
                    await pegarCriador(interaction.client),
                    !interaction.guild
                )
            );

        } catch (erro) {
            console.error(
                "❌ Erro no comando /botinfo:",
                erro
            );

            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({
                    content: "❌ Não foi possível mostrar as informações do bot.",
                    ephemeral: true
                }).catch(() => { });
            }
        }
    },

    async handlePrefix(message) {
        try {
            const latencia =
                Math.max(
                    0,
                    Date.now() - message.createdTimestamp
                );

            await conferirInspiracoes(message.client);

            await message.reply(
                criarResposta(
                    message.client,
                    latencia,
                    await pegarCriador(message.client),
                    !message.guild
                )
            );

        } catch (erro) {
            console.error(
                "❌ Erro no comando botinfo por prefixo:",
                erro
            );

            await message.reply(
                "❌ Não foi possível mostrar as informações do bot."
            ).catch(() => { });
        }
    }
};
