const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

const emojis = require("../emojis.js");
const ap = require("../apostas.js");
const mj = require("../minijogos.js");

const fmt = n => Number(n).toLocaleString("pt-BR");
const moeda = emojis.moedas || "🪙";
const erroTxt = t => ({ content: `${emojis.erro} ${t}` });
const esperar = ms => new Promise(r => setTimeout(r, ms));

const painel = (rolos, rodape, cor = 0xF1C40F) =>
    new EmbedBuilder()
        .setColor(cor)
        .setTitle("🎰 Caça-níquel")
        .setDescription(`## ${rolos.join("  ┃  ")}\n\n${rodape}`);

// ctx: { user, enviar(payload) -> editar(payload) }
async function jogar(ctx, valorBruto) {
    const v = ap.validarValor(valorBruto);

    if (v.erro) return ctx.enviar(erroTxt(v.erro));

    const espera = ap.entrar(ctx.user.id);

    if (espera) return ctx.enviar(erroTxt(espera));

    try {
        if (!(await ap.cobrar(ctx.user.id, v.valor))) {
            return ctx.enviar(erroTxt("Saldo insuficiente."));
        }

        // Resultado e pagamento acontecem antes da animação (nada se perde se o Discord falhar).
        const rolos = [mj.girarUm(), mj.girarUm(), mj.girarUm()];
        const r = mj.resultadoSlots(rolos, v.valor);

        if (r.premio > 0) await ap.pagar(ctx.user.id, r.premio);

        const saldo = await ap.saldo(ctx.user.id);
        const editar = await ctx.enviar({ embeds: [painel(["❓", "❓", "❓"], `Apostou ${moeda} **${fmt(v.valor)}**… girando!`)] });

        const faces = rolos.map(x => x.emoji);

        for (const parcial of [[faces[0], "❓", "❓"], [faces[0], faces[1], "❓"]]) {
            await esperar(800);
            await editar({ embeds: [painel(parcial, `Apostou ${moeda} **${fmt(v.valor)}**… girando!`)] }).catch(() => { });
        }

        await esperar(800);

        const lucro = r.premio - v.valor;
        const texto =
            r.tipo === "trinca" ? `🎉 **JACKPOT!** Três iguais (x${r.multiplicador})! Você ganhou ${moeda} **${fmt(r.premio)}** (lucro de **${fmt(lucro)}**).`
                : r.tipo === "par" ? `✅ Duas iguais! Você recebeu ${moeda} **${fmt(r.premio)}** de volta (lucro de **${fmt(lucro)}**).`
                    : `❌ Nada dessa vez. Você perdeu ${moeda} **${fmt(v.valor)}**.`;

        await editar({
            embeds: [painel(faces, `${texto}\n\n-# Saldo: ${moeda} ${fmt(saldo)}`, r.tipo === "nada" ? 0xE74C3C : 0x2ECC71)]
        }).catch(() => { });

    } finally {
        ap.sair(ctx.user.id);
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("slots")
        .setDescription("Aposte moedas no caça-níquel.")
        .addIntegerOption(o => o
            .setName("aposta")
            .setDescription(`Quantas moedas apostar (${ap.MIN} a ${ap.MAX}).`)
            .setRequired(true)
            .setMinValue(1)),

    async execute(interaction) {
        const ctx = {
            user: interaction.user,
            enviar: async payload => {
                await interaction.reply(payload);

                return p => interaction.editReply(p);
            }
        };

        try {
            await jogar(ctx, interaction.options.getInteger("aposta"));
        } catch (e) {
            console.error("❌ /slots:", e);

            const aviso = { content: `${emojis.erro} Não consegui jogar agora.` };

            if (interaction.replied || interaction.deferred) await interaction.followUp(aviso).catch(() => { });
            else await interaction.reply(aviso).catch(() => { });
        }
    },

    async handlePrefix(message, args = []) {
        const ctx = {
            user: message.author,
            enviar: async payload => {
                const resposta = await message.reply(payload);

                return p => resposta.edit(p);
            }
        };

        try {
            await jogar(ctx, args[0]);
        } catch (e) {
            console.error("❌ slots (prefixo):", e);
            message.reply(`${emojis.erro} Não consegui jogar agora.`).catch(() => { });
        }
    }
};
