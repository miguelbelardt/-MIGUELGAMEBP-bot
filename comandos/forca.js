const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

const emojis = require("../emojis.js");
const ap = require("../apostas.js");
const mj = require("../minijogos.js");

const moeda = emojis.moedas || "🪙";
const TEMPO_MS = 5 * 60 * 1000;
const ESPERA_BONUS_MS = 10 * 60 * 1000;

const jogosAtivos = new Map();   // canal -> true
const ultimoBonus = new Map();   // usuário -> quando recebeu moedas

function tela(jogo, fim = null) {
    const letras = [...jogo.letras].sort().map(l => l.toUpperCase()).join(" ") || "—";

    const e = new EmbedBuilder()
        .setColor(fim === "venceu" ? 0x2ECC71 : fim === "perdeu" ? 0xE74C3C : 0x5865F2)
        .setTitle(`🔤 Forca — ${jogo.categoria}`)
        .setDescription(
            `${mj.BONECO[jogo.erros]}  Erros: **${jogo.erros}/${mj.MAX_ERROS}**\n\n` +
            `## ${mj.mascara(jogo)}\n\n` +
            `Letras usadas: ${letras}`
        );

    if (!fim) e.setFooter({ text: "Digite uma letra ou a palavra inteira aqui no chat. Todo mundo pode ajudar!" });

    return e;
}

async function iniciar(canal, usuario, enviar) {
    if (!canal?.createMessageCollector) return enviar({ content: `${emojis.erro} Não dá para jogar aqui.` });

    if (jogosAtivos.has(canal.id)) {
        return enviar({ content: `${emojis.erro} Já tem uma forca rolando neste canal!` });
    }

    jogosAtivos.set(canal.id, true);

    try {
        const jogo = mj.novaForca();
        const mensagem = await enviar({ embeds: [tela(jogo)] });
        const coletor = canal.createMessageCollector({
            time: TEMPO_MS,
            filter: m => !m.author.bot && m.content.length <= 40
        });

        let vencedor = null;

        coletor.on("collect", async m => {
            const r = mj.chutar(jogo, m.content);

            if (r.tipo === "ignorar" || r.tipo === "fim") return;

            if (r.tipo === "repetida") {
                return m.react("♻️").catch(() => { });
            }

            m.react(r.tipo === "errou" ? "❌" : "✅").catch(() => { });

            if (r.tipo === "venceu") vencedor = m.author;

            await mensagem.edit({ embeds: [tela(jogo)] }).catch(() => { });

            if (jogo.terminou) coletor.stop(jogo.venceu ? "venceu" : "perdeu");
        });

        coletor.on("end", async (_, motivo) => {
            jogosAtivos.delete(canal.id);

            try {
                if (motivo === "venceu" && vencedor) {
                    const bonus = 20 + 10 * (mj.MAX_ERROS - jogo.erros);
                    const agora = Date.now();
                    const pode = agora - (ultimoBonus.get(vencedor.id) || 0) >= ESPERA_BONUS_MS;

                    if (pode) {
                        ultimoBonus.set(vencedor.id, agora);
                        await ap.pagar(vencedor.id, bonus);
                    }

                    await mensagem.edit({ embeds: [tela(jogo, "venceu")] }).catch(() => { });
                    await canal.send({
                        content: `🎉 <@${vencedor.id}> acertou a palavra **${jogo.palavra.toUpperCase()}**!` +
                            (pode ? ` Ganhou ${moeda} **${bonus}**.` : " (Bônus de moedas já recebido há pouco — volte daqui a alguns minutos.)"),
                        allowedMentions: { users: [vencedor.id] }
                    }).catch(() => { });

                } else {
                    await mensagem.edit({ embeds: [tela(jogo, "perdeu")] }).catch(() => { });
                    await canal.send({
                        content: motivo === "perdeu"
                            ? `💀 Ninguém acertou! A palavra era **${jogo.palavra.toUpperCase()}**.`
                            : `⌛ Acabou o tempo! A palavra era **${jogo.palavra.toUpperCase()}**.`
                    }).catch(() => { });
                }
            } catch (e) {
                console.error("❌ forca (fim):", e);
            }
        });

    } catch (e) {
        jogosAtivos.delete(canal.id);

        throw e;
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setDMPermission(false)
        .setName("forca")
        .setDescription("Jogo da forca em grupo: todo mundo chuta letras no chat."),

    async execute(interaction) {
        try {
            await iniciar(interaction.channel, interaction.user, async payload => {
                await interaction.reply(payload);

                return interaction.fetchReply();
            });
        } catch (e) {
            console.error("❌ /forca:", e);

            const aviso = { content: `${emojis.erro} Não consegui iniciar a forca.` };

            if (interaction.replied || interaction.deferred) await interaction.followUp(aviso).catch(() => { });
            else await interaction.reply(aviso).catch(() => { });
        }
    },

    async handlePrefix(message) {
        try {
            await iniciar(message.channel, message.author, p => message.reply(p));
        } catch (e) {
            console.error("❌ forca (prefixo):", e);
            message.reply(`${emojis.erro} Não consegui iniciar a forca.`).catch(() => { });
        }
    },

    _teste: { jogosAtivos, ultimoBonus }
};
