const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    MessageFlags
} = require("discord.js");

const emojis = require("../emojis.js");
const loja = require("../lojaServidor.js");

const TEMPO = 5 * 60 * 1000;
const fmt = n => Number(n).toLocaleString("pt-BR");
const moeda = emojis.moedas || "🪙";

function embed(guild, lista) {
    const linhas = lista.map(i => {
        const esgot = i.estoque !== null && i.vendidos >= i.estoque;
        const resta = i.estoque !== null && !esgot ? ` • restam **${i.estoque - i.vendidos}**` : "";

        return `${i.tipo === "cargo" ? "🎭" : "🎁"} **${i.nome}** — ${moeda} **${fmt(i.preco)}**${esgot ? " • ❌ esgotado" : resta}` +
            (i.descricao ? `\n┗ ${i.descricao}` : "");
    });

    return new EmbedBuilder()
        .setColor(0x9B59B6)
        .setTitle(`🛍️ Loja de ${guild.name}`)
        .setDescription(linhas.join("\n\n") + "\n\nEscolha no menu abaixo para comprar (1 unidade).");
}

function menu(id, lista, desativado = false) {
    return new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(`lojaserver_${id}`)
            .setPlaceholder("🛒 Comprar...")
            .setDisabled(desativado)
            .addOptions(lista.map(i => ({
                label: i.nome.slice(0, 100),
                description: `${fmt(i.preco)} moedas${i.descricao ? " — " + i.descricao : ""}`.slice(0, 100),
                value: String(i.id),
                emoji: i.tipo === "cargo" ? "🎭" : "🎁"
            })))
    );
}

async function abrir(guild, enviar) {
    if (!guild) return enviar({ content: `${emojis.erro} Use este comando dentro de um servidor.` });

    const lista = (await loja.itens(guild.id, true)).slice(0, 25);

    if (!lista.length) {
        return enviar({ content: "🛍️ Este servidor ainda não tem itens na loja. Quem gerencia o servidor cria os itens pelo painel do site (aba **Loja**)." });
    }

    const id = Date.now().toString(36);

    const mensagem = await enviar({ embeds: [embed(guild, lista)], components: [menu(id, lista)], allowedMentions: { parse: [] } });

    if (!mensagem || typeof mensagem.createMessageComponentCollector !== "function") return;

    const coletor = mensagem.createMessageComponentCollector({ filter: i => i.customId === `lojaserver_${id}`, time: TEMPO });

    coletor.on("collect", async i => {
        try {
            await i.deferReply({ flags: MessageFlags.Ephemeral });

            const r = await loja.comprar(guild, i.user, i.values[0]);

            if (r.erro) return i.editReply({ content: `${emojis.erro} ${r.erro}` });

            await i.editReply({ content: `${emojis.check} Você comprou **${r.item.nome}**!${r.item.tipo === "cargo" ? " O cargo já é seu. 🎭" : " A staff foi avisada. 🎁"}\nSaldo: ${moeda} **${fmt(r.saldo)}**` });
        } catch (e) {
            console.error("❌ Erro na loja do servidor:", e);
            i.editReply({ content: "❌ Não foi possível concluir a compra." }).catch(() => { });
        }
    });

    coletor.on("end", () => mensagem.edit({ components: [menu(id, lista, true)] }).catch(() => { }));
}

async function meus(guild, user) {
    if (!guild) return { content: `${emojis.erro} Use este comando dentro de um servidor.` };

    const c = await loja.minhasCompras(guild.id, user.id);

    if (!c.length) return { content: "🎒 Você ainda não comprou nada na loja deste servidor." };

    return { content: "🎒 **Suas compras aqui:**\n" + c.map(x => `• ${x.nome} ×${x.qtd}`).join("\n"), allowedMentions: { parse: [] } };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("lojaserver")
        .setDescription("Loja do servidor: cargos e itens comprados com moedas. 🛍️")
        .addSubcommand(s => s.setName("ver").setDescription("Abrir a loja do servidor"))
        .addSubcommand(s => s.setName("meus").setDescription("Ver o que você já comprou aqui")),

    async execute(interaction) {
        if (interaction.options.getSubcommand() === "meus") {
            return interaction.reply({ ...(await meus(interaction.guild, interaction.user)), flags: MessageFlags.Ephemeral });
        }

        await abrir(interaction.guild, async dados => {
            await interaction.reply(dados);

            return dados.components ? interaction.fetchReply() : null;
        });
    },

    async handlePrefix(message, args = []) {
        try {
            if (/^meus$/i.test(args[0] || "")) return await message.reply(await meus(message.guild, message.author));

            await abrir(message.guild, dados => message.reply(dados));
        } catch (e) {
            console.error("❌ Erro no comando lojaserver por prefixo:", e);
        }
    }
};
