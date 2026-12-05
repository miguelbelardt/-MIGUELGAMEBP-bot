// =====================================================
// ℹ️ /info — igual ao /botinfo
// =====================================================
// Reaproveita tudo do botinfo.js (mesmo embed, banner e prefixo),
// só muda o nome do comando.

const { SlashCommandBuilder } = require("discord.js");

const botinfo = require("./botinfo.js");

module.exports = {
    ...botinfo,

    data: new SlashCommandBuilder()
        .setName("info")
        .setDescription("Veja informações sobre o bot. 🤖")
};
