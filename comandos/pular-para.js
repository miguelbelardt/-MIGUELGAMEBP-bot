const {
    SlashCommandBuilder
} = require("discord.js");

const musica = require("../musica.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setDMPermission(false)
        .setName("pular-para")
        .setDescription(
            "Pula direto para uma música da fila."
        )
        .addIntegerOption(opcao =>
            opcao
                .setName("posicao")
                .setDescription("Número da música na fila (veja em /fila)")
                .setRequired(true)
                .setMinValue(1)
                .setMaxValue(50)
        ),

    async execute(interaction) {
        return musica.rodarSlash(
            interaction,
            musica.pularPara,
            { posicao: interaction.options.getInteger("posicao") }
        );
    },

    async handlePrefix(message, args = []) {
        return musica.rodarPrefixo(
            message,
            musica.pularPara,
            { posicao: args[0] }
        );
    }
};
