const {
    SlashCommandBuilder
} = require("discord.js");

const musica = require("../musica.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setDMPermission(false)
        .setName("play")
        .setDescription(
            "Toca uma música do YouTube, Spotify ou SoundCloud (nome ou link)."
        )
        .addStringOption(option =>
            option
                .setName("musica")
                .setDescription(
                    "Nome da música ou link (YouTube, Spotify, SoundCloud ou arquivo de áudio)."
                )
                .setRequired(true)
                .setMaxLength(200)
        ),

    async execute(interaction) {
        return musica.rodarSlash(
            interaction,
            musica.tocar,
            {
                consulta:
                    interaction.options.getString("musica")
            },
            true
        );
    },

    async handlePrefix(message, args = []) {
        return musica.rodarPrefixo(
            message,
            musica.tocar,
            {
                consulta: args.join(" ")
            }
        );
    }
};
