const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags
} = require("discord.js");

const emojis = require("../emojis.js");
const ap = require("../apostas.js");

const fmt = n => Number(n).toLocaleString("pt-BR");
const moeda = emojis.moedas || "🪙";
const erroTxt = t => ({ content: `${emojis.erro} ${t}` });

// ---------- coinflip ----------

async function coinflip(user, valorBruto, lado) {
    const v = ap.validarValor(valorBruto);

    if (v.erro) return erroTxt(v.erro);

    lado = String(lado || "").toLowerCase();

    const espera = ap.entrar(user.id);

    if (espera) return erroTxt(espera);

    try {
        const r = await ap.coinflip(user.id, v.valor, lado);

        if (r.erro) return erroTxt(r.erro);

        return {
            embeds: [new EmbedBuilder()
                .setColor(r.ganhou ? 0x2ECC71 : 0xE74C3C)
                .setTitle(r.ganhou ? "🪙 Você ganhou!" : "🪙 Você perdeu!")
                .setDescription(
                    `Você apostou ${moeda} **${fmt(v.valor)}** em **${lado}**.\nDeu **${r.resultado}**!\n\n` +
                    `${r.ganhou ? `+${moeda} **${fmt(r.lucro)}**` : `-${moeda} **${fmt(v.valor)}**`} • Saldo: ${moeda} **${fmt(r.saldo)}**`)]
        };
    } finally {
        ap.sair(user.id);
    }
}

// ---------- blackjack ----------

const FINAIS = {
    blackjack: ["🃏 BLACKJACK!", 0x2ECC71],
    ganhou: ["🃏 Você ganhou!", 0x2ECC71],
    empate: ["🃏 Empate (aposta devolvida)", 0xF1C40F],
    estourou: ["🃏 Você estourou!", 0xE74C3C],
    perdeu: ["🃏 A mesa ganhou", 0xE74C3C]
};

function embedBJ(jogo, fim, saldoFinal) {
    const e = new EmbedBuilder().setColor(fim ? FINAIS[fim.fim][1] : 0x3498DB)
        .setTitle(fim ? FINAIS[fim.fim][0] : "🃏 Blackjack")
        .addFields(
            { name: `Você (${ap.pontos(jogo.jogador)})`, value: ap.texto(jogo.jogador), inline: true },
            {
                name: fim ? `Mesa (${ap.pontos(jogo.mesa)})` : "Mesa (?)",
                value: fim ? ap.texto(jogo.mesa) : `${jogo.mesa[0].f}${jogo.mesa[0].n} 🂠`, inline: true
            });

    if (fim) {
        const lucro = fim.retorno - jogo.valor;

        e.setDescription(`${lucro >= 0 ? "+" : "-"}${moeda} **${fmt(Math.abs(lucro))}** • Saldo: ${moeda} **${fmt(saldoFinal)}**`);
    } else {
        e.setDescription(`Aposta: ${moeda} **${fmt(jogo.valor)}** • Pedir carta ou parar?`);
    }

    return e;
}

const botoesBJ = (desativado = false) => new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("bj_pedir").setLabel("Pedir carta").setEmoji("🃏").setStyle(ButtonStyle.Primary).setDisabled(desativado),
    new ButtonBuilder().setCustomId("bj_parar").setLabel("Parar").setEmoji("✋").setStyle(ButtonStyle.Secondary).setDisabled(desativado)
);

async function blackjack(user, valorBruto, enviar) {
    const v = ap.validarValor(valorBruto);

    if (v.erro) return enviar(erroTxt(v.erro));

    const espera = ap.entrar(user.id);

    if (espera) return enviar(erroTxt(espera));

    let acabou = false;

    try {
        if (!(await ap.cobrar(user.id, v.valor))) {
            ap.sair(user.id);

            return enviar(erroTxt("Saldo insuficiente."));
        }

        const jogo = ap.novoBlackjack(v.valor);

        const finalizar = async fim => {
            if (acabou) return;

            acabou = true;

            await ap.pagar(user.id, fim.retorno);
            ap.sair(user.id);

            return embedBJ(jogo, fim, await ap.saldo(user.id));
        };

        // blackjack natural (do jogador ou da mesa) resolve de cara
        const natural = ap.ehBlackjack(jogo.jogador)
            ? ap.avaliar(jogo, true)
            : ap.ehBlackjack(jogo.mesa) ? { fim: "perdeu", retorno: 0 } : null;

        if (natural) {
            const emb = await finalizar(natural);

            return enviar({ embeds: [emb] });
        }

        const mensagem = await enviar({ embeds: [embedBJ(jogo, null)], components: [botoesBJ()] });

        if (!mensagem || typeof mensagem.createMessageComponentCollector !== "function") {
            acabou = true;
            await ap.pagar(user.id, v.valor);
            ap.sair(user.id);

            return;
        }

        const coletor = mensagem.createMessageComponentCollector({
            filter: i => ["bj_pedir", "bj_parar"].includes(i.customId) && i.user.id === user.id,
            time: 120000
        });

        const terminar = async (parou, i) => {
            const fim = ap.avaliar(jogo, parou);

            if (!fim) return i.update({ embeds: [embedBJ(jogo, null)], components: [botoesBJ()] });

            const emb = await finalizar(fim);

            if (!emb) return;

            coletor.stop("fim");

            if (i) await i.update({ embeds: [emb], components: [botoesBJ(true)] });
            else await mensagem.edit({ embeds: [emb], components: [botoesBJ(true)] }).catch(() => { });
        };

        coletor.on("collect", async i => {
            try {
                if (i.customId === "bj_pedir") {
                    jogo.jogador.push(jogo.b.pop());

                    // 21 pontos para automaticamente
                    return terminar(ap.pontos(jogo.jogador) === 21, i);
                }

                return terminar(true, i);
            } catch (e) {
                console.error("❌ Erro no blackjack:", e);
            }
        });

        // sem resposta em 2 min: a mesa joga e a rodada é resolvida (a aposta nunca fica presa)
        coletor.on("end", async (_, motivo) => {
            if (motivo === "fim" || acabou) return;

            try { await terminar(true, null); } catch (e) { console.error("❌ Erro ao encerrar blackjack:", e); }
        });
    } catch (e) {
        if (!acabou) ap.sair(user.id);

        throw e;
    }
}

// ---------- rinha ----------

async function rinhaDuelo(user, valorBruto, oponente, enviar) {
    const v = ap.validarValor(valorBruto);

    if (v.erro) return enviar(erroTxt(v.erro));
    if (!oponente || oponente.bot) return enviar(erroTxt("Escolha uma pessoa (não um bot) para desafiar."));
    if (oponente.id === user.id) return enviar(erroTxt("Você não pode desafiar a si mesmo."));

    const espera = ap.entrar(user.id);

    if (espera) return enviar(erroTxt(espera));

    const espera2 = ap.entrar(oponente.id);

    if (espera2) {
        ap.sair(user.id);

        return enviar(erroTxt(`${oponente.username} já está em um jogo ou apostou agora há pouco. Tente em instantes.`));
    }

    const liberar = () => { ap.sair(user.id); ap.sair(oponente.id); };
    let resolvido = false;

    try {
        const linha = off => new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId("rinha_aceitar").setLabel("Aceitar").setEmoji("⚔️").setStyle(ButtonStyle.Danger).setDisabled(off),
            new ButtonBuilder().setCustomId("rinha_recusar").setLabel("Recusar").setStyle(ButtonStyle.Secondary).setDisabled(off));

        const mensagem = await enviar({
            content: `⚔️ <@${oponente.id}>, **${user.username}** desafiou você para uma rinha valendo ${moeda} **${fmt(v.valor)}** cada!\nO vencedor leva o pote (menos ${Math.round(ap.IMPOSTO_RINHA * 100)}% de taxa).`,
            components: [linha(false)],
            allowedMentions: { users: [oponente.id] }
        });

        if (!mensagem || typeof mensagem.createMessageComponentCollector !== "function") return liberar();

        const coletor = mensagem.createMessageComponentCollector({
            filter: i => (i.customId === "rinha_aceitar" && i.user.id === oponente.id) ||
                (i.customId === "rinha_recusar" && [oponente.id, user.id].includes(i.user.id)),
            time: 60000
        });

        coletor.on("collect", async i => {
            if (resolvido) return;

            resolvido = true;
            coletor.stop("fim");

            try {
                if (i.customId === "rinha_recusar") {
                    return await i.update({ content: "⚔️ Rinha cancelada.", components: [linha(true)], allowedMentions: { parse: [] } });
                }

                if (!(await ap.cobrar(user.id, v.valor))) {
                    return await i.update({ content: `${emojis.erro} **${user.username}** não tem saldo suficiente. Rinha cancelada.`, components: [linha(true)], allowedMentions: { parse: [] } });
                }

                if (!(await ap.cobrar(oponente.id, v.valor))) {
                    await ap.pagar(user.id, v.valor);

                    return await i.update({ content: `${emojis.erro} **${oponente.username}** não tem saldo suficiente. Rinha cancelada.`, components: [linha(true)], allowedMentions: { parse: [] } });
                }

                const r = ap.rinha(v.valor);
                const [venc, perd] = r.vencedorEhDesafiante ? [user, oponente] : [oponente, user];

                await ap.pagar(venc.id, r.premio);

                await i.update({
                    content: `⚔️ **${venc.username}** derrotou **${perd.username}** na rinha!\n🏆 Prêmio: ${moeda} **${fmt(r.premio)}** (taxa ${moeda} ${fmt(r.imposto)})`,
                    components: [linha(true)], allowedMentions: { parse: [] }
                });
            } catch (e) {
                console.error("❌ Erro na rinha:", e);
            } finally {
                liberar();
            }
        });

        coletor.on("end", async (_, motivo) => {
            if (resolvido) return;

            resolvido = true;
            liberar();
            await mensagem.edit({ content: "⌛ O desafio expirou.", components: [linha(true)], allowedMentions: { parse: [] } }).catch(() => { });
        });
    } catch (e) {
        if (!resolvido) liberar();

        throw e;
    }
}

// ---------- comando ----------

const AJUDA = `🎲 Use \`/apostar coinflip valor lado\`, \`/apostar blackjack valor\` ou \`/apostar rinha valor @pessoa\`. Aposta de ${ap.MIN} a ${fmt(ap.MAX)} moedas.`;

module.exports = {
    data: new SlashCommandBuilder()
        .setName("apostar")
        .setDescription("Mini-jogos de aposta com moedas. 🎲")
        .addSubcommand(s => s.setName("coinflip").setDescription("Cara ou coroa")
            .addIntegerOption(o => o.setName("valor").setDescription(`Aposta (${ap.MIN} a ${ap.MAX})`).setRequired(true).setMinValue(ap.MIN).setMaxValue(ap.MAX))
            .addStringOption(o => o.setName("lado").setDescription("Cara ou coroa").setRequired(true).addChoices({ name: "Cara", value: "cara" }, { name: "Coroa", value: "coroa" })))
        .addSubcommand(s => s.setName("blackjack").setDescription("Jogue 21 contra a mesa")
            .addIntegerOption(o => o.setName("valor").setDescription(`Aposta (${ap.MIN} a ${ap.MAX})`).setRequired(true).setMinValue(ap.MIN).setMaxValue(ap.MAX)))
        .addSubcommand(s => s.setName("rinha").setDescription("Desafie alguém: o vencedor leva o pote")
            .addIntegerOption(o => o.setName("valor").setDescription(`Aposta de cada um (${ap.MIN} a ${ap.MAX})`).setRequired(true).setMinValue(ap.MIN).setMaxValue(ap.MAX))
            .addUserOption(o => o.setName("oponente").setDescription("Quem você desafia").setRequired(true))),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const valor = interaction.options.getInteger("valor");

        if (!interaction.guild) return interaction.reply({ ...erroTxt("Use dentro de um servidor."), flags: MessageFlags.Ephemeral });

        const enviar = async dados => {
            await interaction.reply(dados);

            return dados.components ? interaction.fetchReply() : null;
        };

        if (sub === "coinflip") return interaction.reply(await coinflip(interaction.user, valor, interaction.options.getString("lado")));
        if (sub === "blackjack") return blackjack(interaction.user, valor, enviar);

        return rinhaDuelo(interaction.user, valor, interaction.options.getUser("oponente"), enviar);
    },

    async handlePrefix(message, args = []) {
        try {
            if (!message.guild) return;

            const [sub, valor, extra] = args;
            const enviar = dados => message.reply(dados);

            if (/^coinflip|^cf$/i.test(sub || "")) return await message.reply(await coinflip(message.author, valor, extra));
            if (/^blackjack|^bj$/i.test(sub || "")) return await blackjack(message.author, valor, enviar);
            if (/^rinha$/i.test(sub || "")) return await rinhaDuelo(message.author, valor, message.mentions.users.first(), enviar);

            await message.reply({ content: AJUDA });
        } catch (e) {
            console.error("❌ Erro no comando apostar por prefixo:", e);
        }
    }
};
