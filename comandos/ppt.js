const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags
} = require("discord.js");

const { cartao, enviarV2 } = require("../v2.js");

// =====================================================
// 😀 EMOJIS
// =====================================================
// Emojis usados em vários comandos vêm de emojis.js (troque lá).
// Os outros ficam aqui: para trocar, coloque o código do emoji
// (use /emojiinfo) ou um emoji normal.

const emojis = require("../emojis.js");

const EMOJIS = {
    pedra: emojis.pedra,
    papel: emojis.papel,
    tesoura: emojis.tesoura
};

const opcoes = {
    pedra: {
        nome: "Pedra",
        emoji: EMOJIS.pedra
    },
    papel: {
        nome: "Papel",
        emoji: EMOJIS.papel
    },
    tesoura: {
        nome: "Tesoura",
        emoji: EMOJIS.tesoura
    }
};

function escolherBot() {
    const escolhas = Object.keys(opcoes);

    return escolhas[
        Math.floor(
            Math.random() * escolhas.length
        )
    ];
}

function verificarVencedor(jogador, bot) {
    if (jogador === bot) {
        return "empate";
    }

    if (
        (jogador === "pedra" && bot === "tesoura") ||
        (jogador === "papel" && bot === "pedra") ||
        (jogador === "tesoura" && bot === "papel")
    ) {
        return "jogador";
    }

    return "bot";
}

function criarBotoes() {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("ppt_pedra")
            .setLabel("Pedra")
            .setEmoji(EMOJIS.pedra)
            .setStyle(ButtonStyle.Secondary),

        new ButtonBuilder()
            .setCustomId("ppt_papel")
            .setLabel("Papel")
            .setEmoji(EMOJIS.papel)
            .setStyle(ButtonStyle.Primary),

        new ButtonBuilder()
            .setCustomId("ppt_tesoura")
            .setLabel("Tesoura")
            .setEmoji(EMOJIS.tesoura)
            .setStyle(ButtonStyle.Danger)
    );
}

function criarEmbed(jogador, bot, resultado) {
    let titulo;
    let cor;

    if (resultado === "jogador") {
        titulo = "🏆 Você venceu!";
        cor = 0x57F287;
    } else if (resultado === "bot") {
        titulo = "🤖 Eu venci!";
        cor = 0xED4245;
    } else {
        titulo = "🤝 Empate!";
        cor = 0xFEE75C;
    }

    return new EmbedBuilder()
        .setColor(cor)
        .setTitle(`${EMOJIS.pedra} Pedra, Papel e Tesoura`)
        .setDescription(`## ${titulo}`)
        .addFields(
            {
                name: "👤 Você",
                value:
                    `${opcoes[jogador].emoji} ${opcoes[jogador].nome}`,
                inline: true
            },
            {
                name: "🤖 Bot",
                value:
                    `${opcoes[bot].emoji} ${opcoes[bot].nome}`,
                inline: true
            }
        )
        .setFooter({
            text: "Escolha novamente para jogar outra rodada!"
        });
}

// Versão V2 (cartão) das duas telas do jogo
function cartaoInicial() {
    return enviarV2(
        cartao({
            cor: 0x5865F2,
            itens: [
                `# ${EMOJIS.pedra}${EMOJIS.papel}${EMOJIS.tesoura} Pedra, Papel e Tesoura\nEscolha uma opção para jogar contra mim!`,
                "---",
                criarBotoes(),
                "-# Boa sorte! 😈"
            ]
        })
    );
}

function cartaoResultado(jogador, bot, resultado) {
    const dados = criarEmbed(jogador, bot, resultado).toJSON();

    return enviarV2(
        cartao({
            cor: dados.color,
            itens: [
                `# ${EMOJIS.pedra} Pedra, Papel e Tesoura\n${dados.description}\n\n` +
                dados.fields.map(c => `**${c.name}**: ${c.value}`).join("\n"),
                "---",
                criarBotoes(),
                `-# ${dados.footer.text}`
            ]
        })
    );
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("ppt")
        .setDescription(
            "Jogue Pedra, Papel e Tesoura contra o bot!"
        ),

    async execute(interaction) {
        await interaction.reply(
            cartaoInicial()
        );
    },

    async handlePrefix(message) {
        await message.reply(
            cartaoInicial()
        );
    },

    async handleButton(interaction) {
        if (
            !interaction.customId.startsWith(
                "ppt_"
            )
        ) {
            return;
        }

        const jogador =
            interaction.customId.replace(
                "ppt_",
                ""
            );

        if (!opcoes[jogador]) {
            return;
        }

        const bot = escolherBot();

        const resultado =
            verificarVencedor(
                jogador,
                bot
            );

        // Mensagens antigas (enviadas como embed, antes do V2) continuam
        // funcionando: o Discord não deixa trocar o formato de uma mensagem.
        const antigaEmbed =
            interaction.message?.flags?.has(
                MessageFlags.IsComponentsV2
            ) === false;

        if (antigaEmbed) {
            return interaction.update({
                embeds: [
                    criarEmbed(
                        jogador,
                        bot,
                        resultado
                    )
                ],
                components: [criarBotoes()]
            });
        }

        await interaction.update(
            cartaoResultado(
                jogador,
                bot,
                resultado
            )
        );
    }
};
