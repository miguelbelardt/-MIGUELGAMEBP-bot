const { SlashCommandBuilder, MessageFlags } = require("discord.js");

const emojis = require("../emojis.js");
const rifas = require("../rifasGlobais.js");

async function abrir(user, enviar) {
    const painel = await rifas.painelDeRifas(user.id);

    return enviar(painel);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("rifa")
        .setDescription("Veja as rifas (diária, semanal, mensal e anual) e compre bilhetes"),

    async execute(interaction) {
        try {
            await abrir(interaction.user, p => interaction.reply({ ...p, flags: MessageFlags.Ephemeral }));
        } catch (e) {
            console.error("❌ /rifa:", e);

            const aviso = { content: `${emojis.erro} Não consegui abrir as rifas agora.`, flags: MessageFlags.Ephemeral };

            if (interaction.replied || interaction.deferred) await interaction.followUp(aviso).catch(() => { });
            else await interaction.reply(aviso).catch(() => { });
        }
    },

    async handlePrefix(message) {
        try {
            await abrir(message.author, p => message.reply(p));
        } catch (e) {
            console.error("❌ rifa (prefixo):", e);
            message.reply(`${emojis.erro} Não consegui abrir as rifas agora.`).catch(() => { });
        }
    }
};
