const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    PermissionFlagsBits
} = require("discord.js");

const {
    getPremiumServidor,
    comprarPremiumServidor,
    saldoDe,
    PRECO_PREMIUM_SERVIDOR,
    DIAS_PREMIUM_SERVIDOR,
    BONUS_MOEDAS_SERVIDOR
} = require("../database/premiumServidor.js");

const emojis = require("../emojis.js");

const COR = 0xFEE75C;
const TEMPO_CONFIRMACAO = 60 * 1000;

const formatar = n => Number(n).toLocaleString("pt-BR");
const pct = n => Math.round(n * 100);

function criarBotoes(desativados = false) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("premiumservidor_confirmar")
            .setLabel(`Comprar por ${formatar(PRECO_PREMIUM_SERVIDOR)} moedas`)
            .setEmoji(emojis.moedas)
            .setStyle(ButtonStyle.Success)
            .setDisabled(desativados),
        new ButtonBuilder()
            .setCustomId("premiumservidor_cancelar")
            .setLabel("Cancelar")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(desativados)
    );
}

async function iniciar(guild, membro, usuario, enviar) {
    if (!guild) {
        return enviar({ content: `${emojis.erro} Este comando só funciona em servidores.` });
    }

    if (!membro?.permissions?.has(PermissionFlagsBits.ManageGuild)) {
        return enviar({ content: `${emojis.erro} Você precisa da permissão **Gerenciar Servidor** para comprar o Premium do servidor.` });
    }

    const [premium, saldo] = await Promise.all([
        getPremiumServidor(guild.id),
        saldoDe(usuario.id)
    ]);

    let situacao = `${emojis.premium} Este servidor ainda não tem Premium.`;

    if (premium.ativo) {
        const s = Math.floor(premium.expiraEm / 1000);
        situacao =
            `${emojis.premium} O Premium do servidor está ativo até <t:${s}:F> (<t:${s}:R>).\n` +
            `Comprar de novo soma mais **${DIAS_PREMIUM_SERVIDOR} dias**.`;
    }

    const embed = new EmbedBuilder()
        .setColor(COR)
        .setTitle(`${emojis.premium} PREMIUM DO SERVIDOR`)
        .setDescription(
            `${situacao}\n\n` +
            `**Benefícios para todos os membros:**\n` +
            `• +${pct(BONUS_MOEDAS_SERVIDOR)}% de moedas no /trabalhar\n` +
            `• Multiplicador de XP do servidor liberado (aba Geral do painel)\n\n` +
            `${emojis.relogio} Duração: **${DIAS_PREMIUM_SERVIDOR} dias**\n` +
            `${emojis.moedas} Preço: **${formatar(PRECO_PREMIUM_SERVIDOR)} moedas** (pagas por você)\n` +
            `${emojis.saldo} Seu saldo: **${formatar(saldo)} moedas**`
        )
        .setFooter({ text: "Clique em comprar para confirmar. Este pedido expira em 1 minuto." });

    const mensagem = await enviar({ embeds: [embed], components: [criarBotoes()] });

    const coletor = mensagem.createMessageComponentCollector({ time: TEMPO_CONFIRMACAO });

    coletor.on("collect", async botao => {
        if (botao.user.id !== usuario.id) {
            return botao.reply({ content: `${emojis.erro} Apenas quem pediu pode usar estes botões.`, ephemeral: true });
        }

        coletor.stop("respondido");

        if (botao.customId === "premiumservidor_cancelar") {
            return botao.update({ content: "Compra cancelada.", embeds: [], components: [] });
        }

        try {
            const r = await comprarPremiumServidor(guild.id, usuario.id);

            if (!r.ok) {
                const atual = await saldoDe(usuario.id);

                return botao.update({
                    content:
                        `${emojis.erro} Você não tem moedas suficientes.\n` +
                        `${emojis.moedas} Preço: **${formatar(PRECO_PREMIUM_SERVIDOR)} moedas**\n` +
                        `${emojis.saldo} Seu saldo: **${formatar(atual)} moedas**`,
                    embeds: [],
                    components: []
                });
            }

            const s = Math.floor(r.expiraEm / 1000);

            await botao.update({
                content: "",
                embeds: [
                    new EmbedBuilder()
                        .setColor(0x57F287)
                        .setTitle(`${emojis.sucesso} PREMIUM DO SERVIDOR ATIVADO`)
                        .setDescription(
                            `${usuario} ativou o Premium em **${guild.name}**! ${emojis.premium}\n\n` +
                            `${emojis.relogio} Vai até <t:${s}:F> (<t:${s}:R>).\n` +
                            `${emojis.saldo} Novo saldo: **${formatar(r.saldoNovo)} moedas**`
                        )
                ],
                components: []
            });
        } catch (erro) {
            console.error("❌ Erro ao comprar premium do servidor:", erro);

            await botao.update({
                content: `${emojis.erro} Não foi possível concluir a compra. Nenhuma moeda foi cobrada.`,
                embeds: [],
                components: []
            }).catch(() => { });
        }
    });

    coletor.on("end", async (_, motivo) => {
        if (motivo === "respondido") return;

        try {
            await mensagem.edit({ components: [criarBotoes(true)] });
        } catch { /* mensagem apagada: ignora */ }
    });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("premium-servidor")
        .setDescription(`Veja ou compre o Premium do servidor (+${pct(BONUS_MOEDAS_SERVIDOR)}% moedas e multiplicador de XP). 🏰`)
        .setDMPermission(false),

    async execute(interaction) {
        try {
            await iniciar(
                interaction.guild,
                interaction.member,
                interaction.user,
                dados => interaction.reply({ ...dados, fetchReply: true })
            );
        } catch (erro) {
            console.error("❌ Erro no comando /premium-servidor:", erro);

            const aviso = { content: `${emojis.erro} Não foi possível abrir o Premium do servidor.`, ephemeral: true };

            if (interaction.deferred || interaction.replied) await interaction.followUp(aviso).catch(() => { });
            else await interaction.reply(aviso).catch(() => { });
        }
    },

    async handlePrefix(message) {
        try {
            await iniciar(message.guild, message.member, message.author, dados => message.reply(dados));
        } catch (erro) {
            console.error("❌ Erro no comando premium-servidor por prefixo:", erro);
            await message.reply(`${emojis.erro} Não foi possível abrir o Premium do servidor.`).catch(() => { });
        }
    }
};
