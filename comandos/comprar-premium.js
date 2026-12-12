const {
    SlashCommandBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const {
    getPremium,
    comprarPremium,
    PRECO_PREMIUM,
    DIAS_PREMIUM
} = require("../database/premium.js");

const {
    getSaldo
} = require("../database/database.js");

const { cartao, enviarV2 } = require("../v2.js");

const COR = 0xFEE75C;
const COR_SUCESSO = 0x57F287;

const TEMPO_CONFIRMACAO = 60 * 1000;

// =====================================================
// 😀 EMOJIS DO PREMIUM
// =====================================================
// Emojis usados em vários comandos vêm de emojis.js (troque lá).
// Os outros ficam aqui: para trocar, coloque o código do emoji
// (use /emojiinfo) ou um emoji normal.

const emojis = require("../emojis.js");

const EMOJIS = {
    premium: emojis.premium,
    moedas: emojis.moedas,
    saldo: emojis.saldo,
    relogio: emojis.relogio,
    sucesso: emojis.sucesso,
    erro: emojis.erro
};

function formatar(numero) {
    return Number(numero).toLocaleString("pt-BR");
}

function criarBotoes(desativados = false) {
    return new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId("premium_confirmar")
                .setLabel(`Comprar por ${formatar(PRECO_PREMIUM)} moedas`)
                .setEmoji(EMOJIS.moedas)
                .setStyle(ButtonStyle.Success)
                .setDisabled(desativados),

            new ButtonBuilder()
                .setCustomId("premium_cancelar")
                .setLabel("Cancelar")
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(desativados)
        );
}

// =====================================================
// 🛒 FLUXO DE COMPRA
// =====================================================
// `enviar` manda a primeira mensagem (slash ou prefixo) e
// devolve a mensagem criada, para podermos esperar o clique.

async function iniciar(usuario, enviar) {
    const [premium, saldo] =
        await Promise.all([
            getPremium(usuario.id),
            getSaldo(usuario.id)
        ]);

    let situacao =
        `${EMOJIS.premium} Você ainda não tem premium.`;

    if (premium.ativo) {
        const segundos =
            Math.floor(premium.expiraEm / 1000);

        situacao =
            `${EMOJIS.premium} Seu premium está ativo até <t:${segundos}:F> (<t:${segundos}:R>).\n` +
            `Comprar de novo soma mais **${DIAS_PREMIUM} dias**.`;
    }

    const textoCompra =
        `# ${EMOJIS.premium} COMPRAR PREMIUM\n` +
        `${situacao}\n\n` +
        `${EMOJIS.relogio} Duração: **${DIAS_PREMIUM} dias**\n` +
        `${EMOJIS.moedas} Preço: **${formatar(PRECO_PREMIUM)} moedas**\n` +
        `${EMOJIS.saldo} Seu saldo: **${formatar(saldo)} moedas**`;

    const montarCompra = desativados =>
        enviarV2(
            cartao({
                cor: COR,
                itens: [
                    textoCompra,
                    "---",
                    criarBotoes(desativados),
                    "-# Clique em comprar para confirmar. Este pedido expira em 1 minuto."
                ]
            })
        );

    const mensagem =
        await enviar(montarCompra(false));

    const coletor =
        mensagem.createMessageComponentCollector({
            time: TEMPO_CONFIRMACAO
        });

    coletor.on("collect", async botao => {
        if (botao.user.id !== usuario.id) {
            return botao.reply({
                content: `${EMOJIS.erro} Apenas quem pediu pode usar estes botões.`,
                ephemeral: true
            });
        }

        coletor.stop("respondido");

        if (botao.customId === "premium_cancelar") {
            return botao.update(
                enviarV2(cartao({ cor: COR, itens: ["Compra cancelada."] }))
            );
        }

        try {
            const resultado =
                await comprarPremium(usuario.id);

            if (!resultado.ok) {
                const atual =
                    await getSaldo(usuario.id);

                return botao.update(
                    enviarV2(cartao({
                        cor: 0xED4245,
                        itens: [
                            `${EMOJIS.erro} Você não tem moedas suficientes.\n` +
                            `${EMOJIS.moedas} Preço: **${formatar(PRECO_PREMIUM)} moedas**\n` +
                            `${EMOJIS.saldo} Seu saldo: **${formatar(atual)} moedas**`
                        ]
                    }))
                );
            }

            const segundos =
                Math.floor(resultado.expiraEm / 1000);

            await botao.update(
                enviarV2(cartao({
                    cor: COR_SUCESSO,
                    itens: [
                        `# ${EMOJIS.sucesso} PREMIUM ATIVADO\n` +
                        `${usuario}, obrigado pela compra! ${EMOJIS.premium}\n\n` +
                        `${EMOJIS.relogio} Seu premium vai até <t:${segundos}:F> (<t:${segundos}:R>).\n` +
                        `${EMOJIS.saldo} Novo saldo: **${formatar(resultado.saldoNovo)} moedas**`
                    ]
                }))
            );

        } catch (erro) {
            console.error(
                "❌ Erro ao comprar premium:",
                erro
            );

            await botao.update(
                enviarV2(cartao({
                    cor: 0xED4245,
                    itens: [`${EMOJIS.erro} Não foi possível concluir a compra. Nenhuma moeda foi cobrada.`]
                }))
            ).catch(() => { });
        }
    });

    coletor.on("end", async (_, motivo) => {
        if (motivo === "respondido") {
            return;
        }

        try {
            await mensagem.edit(montarCompra(true));
        } catch (erro) {
            // mensagem apagada ou sem permissão: ignora
        }
    });
}

// =====================================================
// 🛒 COMANDO
// =====================================================

module.exports = {
    data: new SlashCommandBuilder()
        .setName("premium")
        .setDescription(
            `Compre ${DIAS_PREMIUM} dias de premium com moedas. 💎`
        ),

    async execute(interaction) {
        try {
            await iniciar(
                interaction.user,
                dados =>
                    interaction.reply({
                        ...dados,
                        fetchReply: true
                    })
            );

        } catch (erro) {
            console.error(
                "❌ Erro no comando /premium:",
                erro
            );

            const aviso = {
                content: `${EMOJIS.erro} Não foi possível abrir a compra do premium.`,
                ephemeral: true
            };

            if (interaction.deferred || interaction.replied) {
                await interaction.followUp(aviso).catch(() => { });
            } else {
                await interaction.reply(aviso).catch(() => { });
            }
        }
    },

    async handlePrefix(message) {
        try {
            await iniciar(
                message.author,
                dados => message.reply(dados)
            );

        } catch (erro) {
            console.error(
                "❌ Erro no comando premium por prefixo:",
                erro
            );

            await message.reply(
                `${EMOJIS.erro} Não foi possível abrir a compra do premium.`
            ).catch(() => { });
        }
    }
};
