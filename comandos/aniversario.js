const { SlashCommandBuilder, MessageFlags } = require("discord.js");

const emojis = require("../emojis.js");
const an = require("../aniversarios.js");

const erro = t => ({ content: `${emojis.erro} ${t}`, allowedMentions: { parse: [] } });

async function definir(usuario, dia, mes) {
    const r = await an.definir(usuario.id, dia, mes);

    if (r.erro) return erro(r.erro);

    return {
        content: `🎂 Pronto! Seu aniversário ficou em **${an.formatarData(r.dia, r.mes)}**. Vou te dar os parabéns nos servidores que ligaram esse recurso.`,
        allowedMentions: { parse: [] }
    };
}

async function remover(usuario) {
    return (await an.remover(usuario.id))
        ? { content: "🗑️ Tirei o seu aniversário do bot." }
        : erro("Você ainda não tinha cadastrado o aniversário.");
}

async function ver(usuario) {
    const a = await an.buscar(usuario.id);

    return a
        ? { content: `🎂 O aniversário de **${usuario.username}** é em **${an.formatarData(a.dia, a.mes)}**.`, allowedMentions: { parse: [] } }
        : erro(`**${usuario.username}** ainda não cadastrou o aniversário.`);
}

async function proximos(guild) {
    if (!guild) return erro("Use este comando dentro de um servidor.");

    const lista = await an.proximos(guild, 10);

    if (!lista.length) {
        return erro("Ninguém deste servidor cadastrou o aniversário ainda. Use `/aniversario definir`.");
    }

    return { embeds: [an.embedProximos(lista)], allowedMentions: { parse: [] } };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("aniversario")
        .setDescription("Cadastre seu aniversário e veja os próximos do servidor.")
        .addSubcommand(s => s
            .setName("definir")
            .setDescription("Define o dia do seu aniversário.")
            .addIntegerOption(o => o.setName("dia").setDescription("Dia (1 a 31)").setRequired(true).setMinValue(1).setMaxValue(31))
            .addIntegerOption(o => o.setName("mes").setDescription("Mês (1 a 12)").setRequired(true).setMinValue(1).setMaxValue(12)))
        .addSubcommand(s => s
            .setName("remover")
            .setDescription("Apaga o seu aniversário do bot."))
        .addSubcommand(s => s
            .setName("ver")
            .setDescription("Mostra o aniversário de alguém.")
            .addUserOption(o => o.setName("pessoa").setDescription("Quem (padrão: você)")))
        .addSubcommand(s => s
            .setName("proximos")
            .setDescription("Mostra os próximos aniversários do servidor.")),

    async execute(interaction) {
        try {
            const sub = interaction.options.getSubcommand();
            let r;

            if (sub === "definir") {
                r = await definir(interaction.user, interaction.options.getInteger("dia"), interaction.options.getInteger("mes"));
            } else if (sub === "remover") {
                r = await remover(interaction.user);
            } else if (sub === "ver") {
                r = await ver(interaction.options.getUser("pessoa") || interaction.user);
            } else {
                await interaction.deferReply();

                return interaction.editReply(await proximos(interaction.guild));
            }

            // Cadastro e remoção são privados; consultar é público.
            const privado = sub === "definir" || sub === "remover";

            return interaction.reply(privado ? { ...r, flags: MessageFlags.Ephemeral } : r);

        } catch (e) {
            console.error("❌ /aniversario:", e);

            const aviso = { content: `${emojis.erro} Não consegui fazer isso agora.`, flags: MessageFlags.Ephemeral };

            return interaction.deferred || interaction.replied ? interaction.followUp(aviso) : interaction.reply(aviso);
        }
    },

    async handlePrefix(message, args = []) {
        try {
            const sub = String(args[0] || "").toLowerCase();

            if (sub === "definir") {
                // aceita "25 12" ou "25/12"
                const [dia, mes] = args.slice(1).join(" ").split(/[\s/.-]+/).map(Number);

                return message.reply(await definir(message.author, dia, mes));
            }

            if (sub === "remover") return message.reply(await remover(message.author));
            if (sub === "ver") return message.reply(await ver(message.mentions.users.first() || message.author));
            if (sub === "proximos" || sub === "próximos") return message.reply(await proximos(message.guild));

            return message.reply({ content: "🎂 Use: `aniversario definir 25 12`, `aniversario remover`, `aniversario ver [@pessoa]` ou `aniversario proximos`." });

        } catch (e) {
            console.error("❌ aniversario (prefixo):", e);

            return message.reply(`${emojis.erro} Não consegui fazer isso agora.`).catch(() => { });
        }
    }
};
