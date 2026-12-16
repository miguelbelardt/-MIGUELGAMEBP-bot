const { SlashCommandBuilder, MessageFlags } = require("discord.js");

const emojis = require("../emojis.js");
const { cartao, enviarV2 } = require("../v2.js");
const diamantes = require("../diamantes.js");

const COR = 0x5BC8FF;
const n = v => Number(v).toLocaleString("pt-BR");
const SITE = "https://miguelbelardt.github.io/-MIGUELGAMEBP-bot/daily.html";

async function painel(client, userId) {
    const s = await diamantes.status(client, userId);

    const linhas = [
        `## 💎 Seus diamantes`,
        `Você tem **${n(s.diamantes)} 💎**.`,
        `Troque por moedas: **1 💎 = ${n(s.taxa)} moedas** (\`/diamantes trocar quantidade\`).`,
        "---",
        s.hoje
            ? (s.jaPegou
                ? `🎂 Hoje é o aniversário do bot e você já pegou seus **${s.quantia} 💎** deste ano.`
                : `🎂 **Hoje é o aniversário do bot!** Pegue até ${s.maximo} 💎 na página do Daily: ${SITE}`)
            : (s.data
                ? `🎂 Os diamantes são distribuídos **uma vez por ano**, no aniversário do bot (**${s.data}**), na página do Daily.`
                : "🎂 Os diamantes são distribuídos uma vez por ano, no aniversário do bot.")
    ];

    return enviarV2(cartao({ cor: COR, itens: linhas }));
}

async function trocar(userId, quantidade) {
    const r = await diamantes.trocar(userId, quantidade);

    if (r.erro) return { content: `${emojis.erro} ${r.erro}` };

    return enviarV2(cartao({
        cor: 0x57F287,
        itens: [
            "## ✅ Troca feita!",
            `Você trocou **${n(quantidade)} 💎** por **${n(r.moedas)} moedas**.\nDiamantes restantes: **${n(r.restante)} 💎**.`
        ]
    }));
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("diamantes")
        .setDescription("Veja seus diamantes 💎 (do aniversário do bot) e troque por moedas.")
        .addIntegerOption(o => o
            .setName("trocar")
            .setDescription("Quantos diamantes trocar por moedas (deixe vazio para só ver o saldo)")
            .setMinValue(1)),

    async execute(interaction) {
        try {
            const q = interaction.options.getInteger("trocar");

            if (q) { const t = await trocar(interaction.user.id, q); return await interaction.reply({ ...t, flags: (t.flags || 0) | MessageFlags.Ephemeral }); }

            { const p = await painel(interaction.client, interaction.user.id); await interaction.reply({ ...p, flags: (p.flags || 0) | MessageFlags.Ephemeral }); }
        } catch (erro) {
            console.error("❌ Erro no comando /diamantes:", erro);
            await interaction.reply({ content: `${emojis.erro} Não foi possível abrir seus diamantes.`, ephemeral: true }).catch(() => { });
        }
    },

    async handlePrefix(message, args = []) {
        try {
            const [acao, qtd] = args;

            if (acao && /^trocar$/i.test(acao)) {
                return await message.reply(await trocar(message.author.id, Number(qtd)));
            }

            await message.reply(await painel(message.client, message.author.id));
        } catch (erro) {
            console.error("❌ Erro no comando diamantes por prefixo:", erro);
        }
    }
};
