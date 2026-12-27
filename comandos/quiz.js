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
const mj = require("../minijogos.js");

const moeda = emojis.moedas || "🪙";
const TEMPO_MS = 20 * 1000;
const PREMIO = 30;
const ESPERA_BONUS_MS = 10 * 60 * 1000;
const LETRAS = ["A", "B", "C", "D"];

const ativos = new Set();        // canais com pergunta aberta
const ultimoBonus = new Map();   // usuário -> quando recebeu moedas

const botoes = (q, desligados = false, marcar = null) =>
    new ActionRowBuilder().addComponents(
        q.alternativas.map((alt, i) =>
            new ButtonBuilder()
                .setCustomId(`quiz:${i}`)
                .setLabel(`${LETRAS[i]}) ${alt}`.slice(0, 80))
                .setStyle(
                    marcar === null ? ButtonStyle.Primary
                        : i === q.correta ? ButtonStyle.Success
                            : ButtonStyle.Secondary
                )
                .setDisabled(desligados)
        )
    );

const embed = (q, rodape, cor = 0x5865F2) =>
    new EmbedBuilder().setColor(cor).setTitle("🧠 Quiz").setDescription(`**${q.pergunta}**\n\n${rodape}`);

async function iniciar(canal, enviar) {
    if (!canal?.id) return enviar({ content: `${emojis.erro} Não dá para jogar aqui.` });

    if (ativos.has(canal.id)) return enviar({ content: `${emojis.erro} Já tem uma pergunta aberta neste canal!` });

    ativos.add(canal.id);

    try {
        const q = mj.montarPergunta();
        const mensagem = await enviar({
            embeds: [embed(q, `Quem acertar primeiro ganha ${moeda} **${PREMIO}**. Vocês têm **${TEMPO_MS / 1000}s**!`)],
            components: [botoes(q)]
        });

        const respondeu = new Set();

        const coletor = mensagem.createMessageComponentCollector({ time: TEMPO_MS });

        coletor.on("collect", async i => {
            try {
                if (!/^quiz:[0-3]$/.test(i.customId)) return;

                if (respondeu.has(i.user.id)) {
                    return i.reply({ content: "Você já respondeu esta pergunta!", flags: MessageFlags.Ephemeral });
                }

                respondeu.add(i.user.id);

                if (Number(i.customId.slice(5)) !== q.correta) {
                    return i.reply({ content: "❌ Resposta errada! Deixa os outros tentarem.", flags: MessageFlags.Ephemeral });
                }

                const agora = Date.now();
                const pode = agora - (ultimoBonus.get(i.user.id) || 0) >= ESPERA_BONUS_MS;

                if (pode) {
                    ultimoBonus.set(i.user.id, agora);
                    await ap.pagar(i.user.id, PREMIO);
                }

                await i.update({
                    embeds: [embed(q, `✅ <@${i.user.id}> acertou: **${q.alternativas[q.correta]}**!` +
                        (pode ? ` Ganhou ${moeda} **${PREMIO}**.` : " (Bônus de moedas já recebido há pouco.)"), 0x2ECC71)],
                    components: [botoes(q, true, q.correta)],
                    allowedMentions: { parse: [] }
                });

                coletor.stop("acertou");

            } catch (e) {
                console.error("❌ quiz:", e);
            }
        });

        coletor.on("end", async (_, motivo) => {
            ativos.delete(canal.id);

            if (motivo === "acertou") return;

            await mensagem.edit({
                embeds: [embed(q, `⌛ Acabou o tempo! A resposta era **${q.alternativas[q.correta]}**.`, 0xE74C3C)],
                components: [botoes(q, true, q.correta)]
            }).catch(() => { });
        });

    } catch (e) {
        ativos.delete(canal.id);

        throw e;
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setDMPermission(false)
        .setName("quiz")
        .setDescription("Uma pergunta valendo moedas: quem acertar primeiro ganha!"),

    async execute(interaction) {
        try {
            await iniciar(interaction.channel, async payload => {
                await interaction.reply(payload);

                return interaction.fetchReply();
            });
        } catch (e) {
            console.error("❌ /quiz:", e);

            const aviso = { content: `${emojis.erro} Não consegui iniciar o quiz.` };

            if (interaction.replied || interaction.deferred) await interaction.followUp(aviso).catch(() => { });
            else await interaction.reply(aviso).catch(() => { });
        }
    },

    async handlePrefix(message) {
        try {
            await iniciar(message.channel, p => message.reply(p));
        } catch (e) {
            console.error("❌ quiz (prefixo):", e);
            message.reply(`${emojis.erro} Não consegui iniciar o quiz.`).catch(() => { });
        }
    },

    _teste: { ativos, ultimoBonus }
};
