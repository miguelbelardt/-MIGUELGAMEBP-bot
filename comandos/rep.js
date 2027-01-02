const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require("discord.js");

const emojis = require("../emojis.js");
const rep = require("../reputacao.js");

const sem = { parse: [] };
const erro = t => ({ content: `${emojis.erro} ${t}`, allowedMentions: sem });

async function dar(autor, alvo) {
    if (!alvo) return erro("Escolha quem vai receber a reputação.");
    if (alvo.bot) return erro("Bots não recebem reputação.");

    const r = await rep.dar(autor.id, alvo.id);

    if (r.erro) return erro(r.erro);

    return { content: `⭐ **${autor.username}** deu um ponto de reputação para <@${alvo.id}>! Agora ele tem **${r.total}** ⭐.`, allowedMentions: sem };
}

async function ver(alvo) {
    const n = await rep.ver(alvo.id);

    return { content: `⭐ **${alvo.username}** tem **${n}** ponto${n === 1 ? "" : "s"} de reputação.`, allowedMentions: sem };
}

async function ranking() {
    const lista = await rep.ranking(10);

    if (!lista.length) return erro("Ninguém recebeu reputação ainda. Use `/rep dar`.");

    const medalha = ["🥇", "🥈", "🥉"];

    return {
        embeds: [new EmbedBuilder().setColor(0xF1C40F).setTitle("⭐ Ranking de reputação")
            .setDescription(lista.map((l, i) => `${medalha[i] || `**${i + 1}.**`} <@${l.id}> — **${l.total}** ⭐`).join("\n"))],
        allowedMentions: sem
    };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("rep")
        .setDescription("Dê reputação para quem te ajudou (1 por dia).")
        .addSubcommand(s => s.setName("dar").setDescription("Dá 1 ponto de reputação para alguém.")
            .addUserOption(o => o.setName("pessoa").setDescription("Quem vai receber").setRequired(true)))
        .addSubcommand(s => s.setName("ver").setDescription("Mostra a reputação de alguém.")
            .addUserOption(o => o.setName("pessoa").setDescription("Quem (padrão: você)")))
        .addSubcommand(s => s.setName("ranking").setDescription("Mostra quem tem mais reputação.")),

    async execute(interaction) {
        try {
            const sub = interaction.options.getSubcommand();

            if (sub === "dar") return await interaction.reply(await dar(interaction.user, interaction.options.getUser("pessoa")));
            if (sub === "ver") return await interaction.reply(await ver(interaction.options.getUser("pessoa") || interaction.user));

            return await interaction.reply(await ranking());
        } catch (e) {
            console.error("❌ /rep:", e);

            const aviso = { content: `${emojis.erro} Não consegui fazer isso agora.`, flags: MessageFlags.Ephemeral };

            return interaction.deferred || interaction.replied ? interaction.followUp(aviso) : interaction.reply(aviso);
        }
    },

    async handlePrefix(message, args = []) {
        try {
            const sub = String(args[0] || "").toLowerCase();

            if (sub === "dar") return message.reply(await dar(message.author, message.mentions.users.first()));
            if (sub === "ranking") return message.reply(await ranking());
            if (sub === "ver" || !sub) return message.reply(await ver(message.mentions.users.first() || message.author));

            return message.reply({ content: "⭐ Use: `rep dar @pessoa`, `rep ver [@pessoa]` ou `rep ranking`." });
        } catch (e) {
            console.error("❌ rep (prefixo):", e);

            return message.reply(`${emojis.erro} Não consegui fazer isso agora.`).catch(() => { });
        }
    }
};
