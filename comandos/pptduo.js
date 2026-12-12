const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    UserSelectMenuBuilder
} = require("discord.js");

const { cartao, enviarV2 } = require("../v2.js");

const desafios = new Map();

// =====================================================
// 😀 EMOJIS
// =====================================================
// Emojis usados em vários comandos vêm de emojis.js (troque lá).
// Os outros ficam aqui: para trocar, coloque o código do emoji
// (use /emojiinfo) ou um emoji normal.

const emojis = require("../emojis.js");

const EMOJIS = {
    espera: emojis.espera,
    pedra: emojis.pedra,
    papel: emojis.papel,
    tesoura: emojis.tesoura
};

function criarBotoesJogada(id) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`pptduo_pedra_${id}`)
            .setLabel("Pedra")
            .setEmoji(EMOJIS.pedra)
            .setStyle(ButtonStyle.Secondary),

        new ButtonBuilder()
            .setCustomId(`pptduo_papel_${id}`)
            .setLabel("Papel")
            .setEmoji(EMOJIS.papel)
            .setStyle(ButtonStyle.Primary),

        new ButtonBuilder()
            .setCustomId(`pptduo_tesoura_${id}`)
            .setLabel("Tesoura")
            .setEmoji(EMOJIS.tesoura)
            .setStyle(ButtonStyle.Danger)
    );
}

function descobrirVencedor(jogada1, jogada2) {
    if (jogada1 === jogada2) {
        return "empate";
    }

    if (
        (jogada1 === "pedra" && jogada2 === "tesoura") ||
        (jogada1 === "papel" && jogada2 === "pedra") ||
        (jogada1 === "tesoura" && jogada2 === "papel")
    ) {
        return "jogador1";
    }

    return "jogador2";
}

function emojiJogada(jogada) {
    if (jogada === "pedra") return EMOJIS.pedra;
    if (jogada === "papel") return EMOJIS.papel;
    if (jogada === "tesoura") return EMOJIS.tesoura;
    return "❓";
}

function extrairDadosBotao(customId) {
    const prefixo = "pptduo_";
    const restante = customId.slice(prefixo.length);

    const separador = restante.indexOf("_");

    if (separador === -1) {
        return null;
    }

    const jogada = restante.slice(0, separador);
    const id = restante.slice(separador + 1);

    return {
        jogada,
        id
    };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("pptduo")
        .setDescription(
            "Desafia outro jogador para uma partida de Pedra, Papel e Tesoura."
        ),

    async execute(interaction) {
        const menu = new UserSelectMenuBuilder()
            .setCustomId("pptduo_escolher_usuario")
            .setPlaceholder("👤 Escolha o jogador que você quer desafiar")
            .setMinValues(1)
            .setMaxValues(1);

        const row = new ActionRowBuilder()
            .addComponents(menu);

        await interaction.reply({
            content:
                "🎮 **PPT Duo**\n\n" +
                "👤 Escolha o jogador que você quer desafiar:",
            components: [row],
            ephemeral: true
        });
    },

    async handleSelect(interaction) {
        if (interaction.customId !== "pptduo_escolher_usuario") {
            return;
        }

        const adversarioId = interaction.values[0];

        if (adversarioId === interaction.user.id) {
            return interaction.reply({
                content:
                    "❌ Você não pode desafiar você mesmo!",
                ephemeral: true
            });
        }

        const id = `${interaction.user.id}_${adversarioId}_${Date.now()}`;

        const desafio = {
            id,
            jogador1: interaction.user.id,
            jogador2: adversarioId,
            jogador1Jogada: null,
            jogador2Jogada: null,
            guildId: interaction.guildId,
            canalId: interaction.channelId,
            mensagemId: null
        };

        desafios.set(id, desafio);

        await interaction.update({
            content: "🎯 **Agora escolha sua jogada:**",
            components: [
                criarBotoesJogada(id)
            ]
        });

        // A marcação do desafiado vai dentro do cartão (V2 não tem "content")
        const mensagem = await interaction.channel.send({
            ...enviarV2(
                cartao({
                    cor: 0x5865F2,
                    itens: [
                        `<@${adversarioId}>\n# 🎮 PPT Duo\n` +
                        `<@${interaction.user.id}> desafiou <@${adversarioId}> para uma partida de **Pedra, Papel e Tesoura!**\n\n` +
                        `**🎯 Desafiante**: <@${interaction.user.id}>\n` +
                        `**👤 Desafiado**: <@${adversarioId}>`,
                        "-# O desafiante precisa escolher sua jogada primeiro."
                    ]
                })
            ),
            allowedMentions: { users: [adversarioId] }
        });

        desafio.mensagemId = mensagem.id;
    },

    async handleButton(interaction) {
        if (!interaction.customId.startsWith("pptduo_")) {
            return;
        }

        const dados = extrairDadosBotao(interaction.customId);

        if (!dados) {
            return;
        }

        const { jogada, id } = dados;

        if (
            jogada !== "pedra" &&
            jogada !== "papel" &&
            jogada !== "tesoura"
        ) {
            return;
        }

        const desafio = desafios.get(id);

        if (!desafio) {
            return interaction.reply({
                content:
                    "❌ Esse desafio não existe mais ou expirou.",
                ephemeral: true
            });
        }

        if (
            interaction.user.id !== desafio.jogador1 &&
            interaction.user.id !== desafio.jogador2
        ) {
            return interaction.reply({
                content:
                    "❌ Você não faz parte desse desafio.",
                ephemeral: true
            });
        }

        // JOGADOR 1
        if (interaction.user.id === desafio.jogador1) {
            if (desafio.jogador1Jogada) {
                return interaction.reply({
                    content:
                        "⚠️ Você já escolheu sua jogada!",
                    ephemeral: true
                });
            }

            desafio.jogador1Jogada = jogada;

            await interaction.reply({
                content:
                    `✅ Você escolheu ${emojiJogada(jogada)} **${jogada}**!\n\n` +
                    `${EMOJIS.espera} Agora aguarde o outro jogador.`,
                ephemeral: true
            });

            // Libera os botões para o jogador 2 na mensagem pública
            if (desafio.mensagemId && desafio.canalId) {
                const canal = await interaction.client.channels
                    .fetch(desafio.canalId)
                    .catch(() => null);

                if (canal) {
                    const mensagem = await canal.messages
                        .fetch(desafio.mensagemId)
                        .catch(() => null);

                    if (mensagem) {
                        await mensagem.edit(
                            enviarV2(
                                cartao({
                                    cor: 0x5865F2,
                                    itens: [
                                        `# 🎮 PPT Duo\n<@${desafio.jogador1}> escolheu sua jogada!\n\n` +
                                        `👉 <@${desafio.jogador2}>, agora é sua vez!\n\n` +
                                        `**🎯 Desafiante**: <@${desafio.jogador1}> ✅ Jogada escolhida\n` +
                                        `**👤 Desafiado**: <@${desafio.jogador2}> ${EMOJIS.espera} Escolha sua jogada`,
                                        "---",
                                        criarBotoesJogada(id),
                                        "-# Somente o jogador desafiado pode escolher agora."
                                    ]
                                })
                            )
                        );
                    }
                }
            }

            return;
        }

        // JOGADOR 2
        if (interaction.user.id === desafio.jogador2) {
            if (!desafio.jogador1Jogada) {
                return interaction.reply({
                    content:
                        `${EMOJIS.espera} O desafiante ainda não escolheu a jogada.`,
                    ephemeral: true
                });
            }

            if (desafio.jogador2Jogada) {
                return interaction.reply({
                    content:
                        "⚠️ Você já escolheu sua jogada!",
                    ephemeral: true
                });
            }

            desafio.jogador2Jogada = jogada;

            await interaction.reply({
                content:
                    `✅ Você escolheu ${emojiJogada(jogada)} **${jogada}**!`,
                ephemeral: true
            });
        }

        if (
            !desafio.jogador1Jogada ||
            !desafio.jogador2Jogada
        ) {
            return;
        }

        const resultado = descobrirVencedor(
            desafio.jogador1Jogada,
            desafio.jogador2Jogada
        );

        let titulo;
        let descricao;

        if (resultado === "empate") {
            titulo = "🤝 Empate!";
            descricao =
                "Os dois jogadores escolheram a mesma coisa!";
        } else if (resultado === "jogador1") {
            titulo = "🏆 Temos um vencedor!";
            descricao =
                `<@${desafio.jogador1}> venceu a partida!`;
        } else {
            titulo = "🏆 Temos um vencedor!";
            descricao =
                `<@${desafio.jogador2}> venceu a partida!`;
        }

        const cartaoFinal = enviarV2(
            cartao({
                cor: resultado === "empate" ? 0xFEE75C : 0x57F287,
                itens: [
                    `# ${titulo}\n${descricao}\n\n` +
                    `**🎮 Jogador 1**: <@${desafio.jogador1}> — ${emojiJogada(desafio.jogador1Jogada)} ${desafio.jogador1Jogada}\n` +
                    `**🎮 Jogador 2**: <@${desafio.jogador2}> — ${emojiJogada(desafio.jogador2Jogada)} ${desafio.jogador2Jogada}`,
                    "-# 🎮 PPT Duo"
                ]
            })
        );

        const canal = await interaction.client.channels
            .fetch(desafio.canalId)
            .catch(() => null);

        if (canal) {
            if (desafio.mensagemId) {
                const mensagem = await canal.messages
                    .fetch(desafio.mensagemId)
                    .catch(() => null);

                if (mensagem) {
                    await mensagem.edit(
                        cartaoFinal
                    );
                } else {
                    await canal.send(
                        cartaoFinal
                    );
                }
            } else {
                await canal.send(
                    cartaoFinal
                );
            }
        }

        desafios.delete(id);
    }
};
