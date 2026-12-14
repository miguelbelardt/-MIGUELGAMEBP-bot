const {
    SlashCommandBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const emojis = require("../emojis.js");
const { nomeBot } = require("../botNome.js");
const { cartao, enviarV2 } = require("../v2.js");
const { LINK_APOIO } = require("../apoio.js");

const COR = 0xEB459E;

function montar() {
    if (!LINK_APOIO) {
        return enviarV2(cartao({
            cor: COR,
            itens: ["## 💜 Apoiar o bot\nO link de apoio ainda não foi configurado. Volte em breve!"]
        }));
    }

    return enviarV2(cartao({
        cor: COR,
        itens: [
            `## 💜 Apoie o ${nomeBot()}`,
            "O bot é feito e mantido por uma pessoa só, e a hospedagem tem custo. Se você curte o bot, qualquer apoio ajuda a mantê-lo no ar e a trazer novidades.\n\n" +
            "Apoiar é **totalmente opcional** e não é necessário para usar nenhum comando. 💜",
            "---",
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setLabel("Apoiar pelo LivePix")
                    .setEmoji("💜")
                    .setStyle(ButtonStyle.Link)
                    .setURL(LINK_APOIO)
            )
        ]
    }));
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("apoiar")
        .setDescription("Apoie o bot e ajude a mantê-lo no ar. 💜"),

    async execute(interaction) {
        try {
            await interaction.reply(montar());
        } catch (erro) {
            console.error("❌ Erro no comando /apoiar:", erro);
            await interaction.reply({ content: `${emojis.erro} Não foi possível abrir o apoio.`, ephemeral: true }).catch(() => { });
        }
    },

    async handlePrefix(message) {
        try {
            await message.reply(montar());
        } catch (erro) {
            console.error("❌ Erro no comando apoiar por prefixo:", erro);
        }
    }
};
