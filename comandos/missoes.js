const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags
} = require("discord.js");

const emojis = require("../emojis.js");
const missoes = require("../missoes.js");

const TEMPO = 5 * 60 * 1000;
const fmt = n => Number(n).toLocaleString("pt-BR");
const moeda = emojis.moedas || "🪙";

function barra(feito, meta) {
    const cheios = Math.round((feito / meta) * 10);

    return "▰".repeat(cheios) + "▱".repeat(10 - cheios);
}

function linha(m) {
    const estado = m.resgatada ? "✅ resgatada" : m.completa ? "🎁 pronta para resgatar" : `${fmt(m.feito)}/${fmt(m.meta)}`;

    return `**${m.nome}** — ${m.desc}\n${barra(m.feito, m.meta)} ${estado} • ${moeda} ${fmt(m.premio)}`;
}

function botao(e, desativado = false) {
    const pendente = e.missoes.some(m => m.completa && !m.resgatada) || e.conquistas.some(c => c.completa && !c.resgatada);

    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("missoes_resgatar").setLabel("Resgatar recompensas").setEmoji("🎁")
            .setStyle(pendente ? ButtonStyle.Success : ButtonStyle.Secondary).setDisabled(desativado || !pendente)
    );
}

function embedMissoes(e, nome) {
    return new EmbedBuilder()
        .setColor(0xE67E22)
        .setTitle(`🎯 Missões de hoje — ${nome}`)
        .setDescription(
            e.missoes.map(linha).join("\n\n") +
            `\n\n🌟 Complete as 3 e ganhe ${moeda} **${fmt(missoes.BONUS_TUDO)}** de bônus.` +
            `\n⏰ Novas missões <t:${Math.floor(e.renovaEm / 1000)}:R>.`)
        .setFooter({ text: "Veja suas conquistas com /missoes conquistas" });
}

function embedConquistas(e, nome) {
    const feitas = e.conquistas.filter(c => c.resgatada).length;

    return new EmbedBuilder()
        .setColor(0xF1C40F)
        .setTitle(`🏆 Conquistas — ${nome}`)
        .setDescription(
            `Resgatadas: **${feitas}/${e.conquistas.length}**\n\n` +
            e.conquistas.map(c => `${c.resgatada ? "🏆" : c.completa ? "🎁" : "🔒"} **${c.nome}** — ${fmt(c.feito)}/${fmt(c.meta)} • ${moeda} ${fmt(c.premio)}`).join("\n"));
}

async function abrir(user, enviar, conquistas) {
    const e = await missoes.estado(user.id);
    const nome = user.displayName || user.username;

    const mensagem = await enviar({
        embeds: [conquistas ? embedConquistas(e, nome) : embedMissoes(e, nome)],
        components: [botao(e)],
        allowedMentions: { parse: [] }
    });

    if (!mensagem || typeof mensagem.createMessageComponentCollector !== "function") return;

    const coletor = mensagem.createMessageComponentCollector({
        // cada pessoa resgata só as próprias recompensas
        filter: i => i.customId === "missoes_resgatar" && i.user.id === user.id,
        time: TEMPO
    });

    coletor.on("collect", async i => {
        try {
            const r = await missoes.resgatar(user.id);
            const novo = await missoes.estado(user.id);

            await i.update({ embeds: [conquistas ? embedConquistas(novo, nome) : embedMissoes(novo, nome)], components: [botao(novo)] });

            if (r.total > 0) {
                await i.followUp({ content: `${emojis.check} Você ganhou ${moeda} **${fmt(r.total)}**!\n${r.itens.join("\n")}`, flags: MessageFlags.Ephemeral });
            }
        } catch (erro) {
            console.error("❌ Erro ao resgatar missões:", erro);
            i.reply({ content: "❌ Não foi possível resgatar agora.", flags: MessageFlags.Ephemeral }).catch(() => { });
        }
    });

    coletor.on("end", async () => {
        await mensagem.edit({ components: [botao(e, true)] }).catch(() => { });
    });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("missoes")
        .setDescription("Missões diárias e conquistas, com recompensa em moedas. 🎯")
        .addSubcommand(s => s.setName("hoje").setDescription("Ver as missões de hoje"))
        .addSubcommand(s => s.setName("conquistas").setDescription("Ver suas conquistas")),

    async execute(interaction) {
        const conquistas = interaction.options.getSubcommand() === "conquistas";

        await abrir(interaction.user, async dados => {
            await interaction.reply(dados);

            return interaction.fetchReply();
        }, conquistas);
    },

    async handlePrefix(message, args = []) {
        try {
            await abrir(message.author, dados => message.reply(dados), /^conq/i.test(args[0] || ""));
        } catch (e) {
            console.error("❌ Erro no comando missoes por prefixo:", e);
        }
    }
};
