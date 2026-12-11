const {
    PermissionFlagsBits,
    SlashCommandBuilder,
    EmbedBuilder
} = require("discord.js");

const { isAdm } = require("../database/database.js");

const {
    darPremiumServidor,
    DIAS_PREMIUM_SERVIDOR
} = require("../database/premiumServidor.js");

const emojis = require("../emojis.js");

const COR = 0xFEE75C;
const DIAS_MAXIMO = 3650;

async function entregar(client, autorId, guildId, dias) {
    if (!(await isAdm(autorId))) {
        return { erro: `${emojis.erro} Você não tem permissão para usar este comando.` };
    }

    if (!/^\d{15,25}$/.test(String(guildId || ""))) {
        return { erro: `${emojis.erro} Informe o ID do servidor (só números).` };
    }

    if (!Number.isInteger(dias) || dias < 1 || dias > DIAS_MAXIMO) {
        return { erro: `${emojis.erro} Os dias precisam ser um número inteiro entre 1 e ${DIAS_MAXIMO}.` };
    }

    const expiraEm = await darPremiumServidor(guildId, dias);
    const segundos = Math.floor(expiraEm / 1000);
    const nome = client.guilds.cache.get(guildId)?.name || `ID ${guildId}`;

    return {
        embed: new EmbedBuilder()
            .setColor(COR)
            .setTitle(`${emojis.premium} PREMIUM DE SERVIDOR ENTREGUE`)
            .setDescription(
                `**${nome}** recebeu **${dias} dias** de Premium!\n\n` +
                `${emojis.relogio} Expira <t:${segundos}:R>.\n<t:${segundos}:F>`
            )
            .setFooter({ text: "Se já tinha Premium, os dias foram somados." })
    };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .setName("dar-premium-servidor")
        .setDescription("Dá dias de Premium a um servidor. 🏰")
        .addStringOption(o =>
            o.setName("servidor_id")
                .setDescription("ID do servidor.")
                .setRequired(true)
        )
        .addIntegerOption(o =>
            o.setName("dias")
                .setDescription(`Quantos dias (padrão: ${DIAS_PREMIUM_SERVIDOR}).`)
                .setRequired(false)
                .setMinValue(1)
                .setMaxValue(DIAS_MAXIMO)
        ),

    async execute(interaction) {
        try {
            const r = await entregar(
                interaction.client,
                interaction.user.id,
                interaction.options.getString("servidor_id").trim(),
                interaction.options.getInteger("dias") ?? DIAS_PREMIUM_SERVIDOR
            );

            if (r.erro) return interaction.reply({ content: r.erro, ephemeral: true });

            await interaction.reply({ embeds: [r.embed] });
        } catch (erro) {
            console.error("❌ Erro no comando /dar-premium-servidor:", erro);

            const aviso = { content: `${emojis.erro} Não foi possível dar o Premium.`, ephemeral: true };

            if (interaction.deferred || interaction.replied) await interaction.followUp(aviso).catch(() => { });
            else await interaction.reply(aviso).catch(() => { });
        }
    },

    async handlePrefix(message, args = []) {
        try {
            const guildId = args.find(a => /^\d{15,25}$/.test(a));
            const diasTexto = args.find(a => /^\d{1,4}$/.test(a));

            const r = await entregar(
                message.client,
                message.author.id,
                guildId,
                diasTexto ? Number(diasTexto) : DIAS_PREMIUM_SERVIDOR
            );

            if (r.erro) return message.reply(r.erro);

            await message.reply({ embeds: [r.embed] });
        } catch (erro) {
            console.error("❌ Erro no comando dar-premium-servidor por prefixo:", erro);

            await message.reply(
                `${emojis.erro} Não foi possível dar o Premium. Exemplo: \`'dar-premium-servidor 1553563539891822713 30\``
            ).catch(() => { });
        }
    }
};
