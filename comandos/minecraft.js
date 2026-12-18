const { SlashCommandBuilder, MessageFlags } = require("discord.js");

const emojis = require("../emojis.js");
const { cartao, enviarV2 } = require("../v2.js");
const mc = require("../minecraft.js");

async function status(guildId, ipDigitado) {
    const digitado = ipDigitado ? mc.ipValido(ipDigitado) : null;

    if (ipDigitado && !digitado) return { content: `${emojis.erro} IP inválido. Exemplo: \`play.exemplo.com\`.` };

    const cfg = guildId ? await mc.ler(guildId).catch(() => null) : null;
    const ip = digitado || cfg?.ip || null;

    if (!ip) return { content: `${emojis.erro} Informe o IP: \`/minecraft status ip:play.exemplo.com\`. (Quem gerencia o servidor pode salvar um IP padrão no painel do site.)` };

    // nome e botões do painel só aparecem para o IP configurado
    const opcoes = cfg && ip === cfg.ip ? { nome: cfg.nome, links: cfg.links } : {};

    try {
        return mc.cartaoStatus(await mc.consultar(ip), opcoes);
    } catch {
        return { content: `${emojis.erro} Não consegui consultar esse servidor agora. Tente de novo em instantes.` };
    }
}

async function skin(nick) {
    let p;

    try {
        p = await mc.perfilJogador(nick);
    } catch {
        return { content: `${emojis.erro} Não consegui consultar a Mojang agora. Tente de novo em instantes.` };
    }

    if (p.erro) return { content: `${emojis.erro} ${p.erro}` };

    return enviarV2(cartao({
        cor: 0x5BC8FF,
        itens: [
            { secao: `## ⛏️ ${mc.escapar(p.nome)}\n**UUID:** \`${p.uuid}\`\n[Baixar a skin](${p.skin})`, miniatura: p.cabeca },
            { imagem: p.corpo }
        ]
    }));
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("minecraft")
        .setDescription("Ferramentas de Minecraft: status de servidor e skin de jogador.")
        .addSubcommand(s => s
            .setName("status")
            .setDescription("Mostra se um servidor de Minecraft está online e quem está jogando.")
            .addStringOption(o => o.setName("ip").setDescription("IP do servidor (vazio = o padrão deste servidor)").setMaxLength(120)))
        .addSubcommand(s => s
            .setName("skin")
            .setDescription("Mostra a skin e o UUID de um jogador (Java).")
            .addStringOption(o => o.setName("nick").setDescription("Nick do jogador").setRequired(true).setMaxLength(16))),

    async execute(interaction) {
        try {
            await interaction.deferReply();

            const sub = interaction.options.getSubcommand();

            const r = sub === "skin"
                ? await skin(interaction.options.getString("nick"))
                : await status(interaction.guildId, interaction.options.getString("ip"));

            await interaction.editReply(r);
        } catch (erro) {
            console.error("❌ Erro no comando /minecraft:", erro);
            await interaction.editReply({ content: `${emojis.erro} Algo deu errado.` }).catch(() => { });
        }
    },

    async handlePrefix(message, args = []) {
        try {
            const [sub, valor] = args;

            if (/^skin$/i.test(sub || "")) return await message.reply(await skin(valor));
            if (/^status$/i.test(sub || "")) return await message.reply(await status(message.guildId, valor));

            await message.reply({ content: "⛏️ Use `'minecraft status [ip]` ou `'minecraft skin nick`." });
        } catch (erro) {
            console.error("❌ Erro no comando minecraft por prefixo:", erro);
        }
    }
};
