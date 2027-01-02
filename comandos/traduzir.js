const { SlashCommandBuilder, MessageFlags } = require("discord.js");

const emojis = require("../emojis.js");
const { IDIOMAS, CODIGOS, traduzir } = require("../traducao.js");

const sem = { parse: [] };
const ACHAR = Object.fromEntries(IDIOMAS.map(i => [i.codigo, i]));

async function fazer(texto, para, de = "auto") {
    const t = String(texto || "").trim();

    if (!t) return { content: `${emojis.erro} Escreva o texto que você quer traduzir.`, allowedMentions: sem };
    if (t.length > 1500) return { content: `${emojis.erro} Texto grande demais (máximo 1500 letras).`, allowedMentions: sem };
    if (!CODIGOS.has(para)) return { content: `${emojis.erro} Não conheço esse idioma. Use: ${IDIOMAS.map(i => i.codigo).join(", ")}.`, allowedMentions: sem };

    const r = await traduzir(t, de, para);
    const i = ACHAR[para];

    return { content: `${i.bandeira} **${i.nome}:**\n${r}`.slice(0, 1900), allowedMentions: sem };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("traduzir")
        .setDescription("Traduz um texto para outro idioma.")
        .addStringOption(o => o.setName("texto").setDescription("O texto para traduzir").setRequired(true).setMaxLength(1500))
        .addStringOption(o => o.setName("para").setDescription("Traduzir para qual idioma?").setRequired(true)
            .addChoices(...IDIOMAS.map(i => ({ name: `${i.bandeira} ${i.nome}`, value: i.codigo }))))
        .addStringOption(o => o.setName("de").setDescription("Idioma original (padrão: detectar sozinho)")
            .addChoices(...IDIOMAS.map(i => ({ name: `${i.bandeira} ${i.nome}`, value: i.codigo })))),

    async execute(interaction) {
        try {
            await interaction.deferReply();

            return await interaction.editReply(await fazer(
                interaction.options.getString("texto"),
                interaction.options.getString("para"),
                interaction.options.getString("de") || "auto"));
        } catch (e) {
            console.error("❌ /traduzir:", e);

            const aviso = { content: `${emojis.erro} ${e.message || "Não consegui traduzir agora."}`.slice(0, 300), allowedMentions: sem };

            return interaction.deferred || interaction.replied ? interaction.editReply(aviso) : interaction.reply({ ...aviso, flags: MessageFlags.Ephemeral });
        }
    },

    // traduzir en Bom dia pessoal
    async handlePrefix(message, args = []) {
        try {
            const para = String(args[0] || "").toLowerCase();

            if (!CODIGOS.has(para) || args.length < 2) {
                return message.reply({ content: "🌍 Use: `traduzir en Bom dia, pessoal` (idiomas: " + IDIOMAS.map(i => i.codigo).join(", ") + ").", allowedMentions: sem });
            }

            return message.reply(await fazer(args.slice(1).join(" "), para));
        } catch (e) {
            console.error("❌ traduzir (prefixo):", e);

            return message.reply({ content: `${emojis.erro} ${e.message || "Não consegui traduzir agora."}`.slice(0, 300), allowedMentions: sem }).catch(() => { });
        }
    }
};
