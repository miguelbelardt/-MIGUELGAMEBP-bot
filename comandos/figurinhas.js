const { SlashCommandBuilder, MessageFlags } = require("discord.js");

const emojis = require("../emojis.js");
const fg = require("../figurinhas.js");

const sem = { parse: [] };
const MOEDA = emojis.moedas || "🪙";
const fmt = n => Number(n).toLocaleString("pt-BR");

const COLECOES = Object.entries(fg.COLECOES).map(([valor, c]) => ({ name: `${c.emoji} ${c.nome}`, value: valor }));

// Cada ação devolve uma mensagem; se tiver "erro", a resposta é privada.
async function executar(sub, user, dados) {
    if (sub === "pacote") {
        const r = await fg.abrirPacotes(user.id, dados.quantidade || 1);

        return r.erro ? r : fg.mensagemDePacote(r, user.username, "📦 Pacote aberto");
    }

    if (sub === "diaria") {
        const r = await fg.pacoteDiario(user.id);

        return r.erro ? r : fg.mensagemDePacote(r, user.username, "🎁 Pacote grátis do dia");
    }

    if (sub === "album") return fg.mensagemDoAlbum(dados.pessoa || user, dados.colecao);

    if (sub === "ver") {
        const f = fg.achar(dados.numero);

        if (!f) return { erro: `Use um número de 1 a ${fg.TOTAL}.` };

        const meu = await fg.meuAlbum(user.id);

        return fg.mensagemDeFigurinha(f, meu.get(f.numero) || 0);
    }

    if (sub === "vender") {
        const r = await fg.venderRepetidas(user.id, dados.numero ?? null);

        return r.erro ? r : { content: `💰 Você vendeu **${r.vendidas}** repetida${r.vendidas === 1 ? "" : "s"} e ganhou ${MOEDA} **${fmt(r.total)}**.`, allowedMentions: sem };
    }

    if (sub === "trocar") return fg.proporTroca(user, dados.pessoa, dados.minha, dados.dela);

    if (sub === "ranking") return fg.mensagemDoRanking();

    return { erro: "Não entendi esse comando." };
}

async function responder(interaction, r) {
    if (r.erro) {
        return interaction.reply({ content: `${emojis.erro} ${r.erro}`, flags: MessageFlags.Ephemeral, allowedMentions: sem });
    }

    return interaction.reply(r);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("figurinhas")
        .setDescription("Álbum de figurinhas: abra pacotes, colecione, venda e troque.")
        .addSubcommand(s => s.setName("pacote").setDescription(`Compra pacotes de figurinhas (${fmt(fg.PRECO_PACOTE)} moedas cada).`)
            .addIntegerOption(o => o.setName("quantidade").setDescription(`Quantos pacotes (1 a ${fg.MAX_PACOTES})`).setMinValue(1).setMaxValue(fg.MAX_PACOTES)))
        .addSubcommand(s => s.setName("diaria").setDescription("Pega o pacote grátis do dia."))
        .addSubcommand(s => s.setName("album").setDescription("Mostra o seu álbum (ou o de outra pessoa).")
            .addStringOption(o => o.setName("colecao").setDescription("Ver uma coleção inteira").addChoices(...COLECOES))
            .addUserOption(o => o.setName("pessoa").setDescription("Álbum de quem (padrão: você)")))
        .addSubcommand(s => s.setName("ver").setDescription("Mostra uma figurinha pelo número.")
            .addIntegerOption(o => o.setName("numero").setDescription(`Número da figurinha (1 a ${fg.TOTAL})`).setRequired(true).setMinValue(1).setMaxValue(fg.TOTAL)))
        .addSubcommand(s => s.setName("vender").setDescription("Vende as repetidas (sempre fica 1 de cada).")
            .addIntegerOption(o => o.setName("numero").setDescription("Só as repetidas desta figurinha (padrão: todas)").setMinValue(1).setMaxValue(fg.TOTAL)))
        .addSubcommand(s => s.setName("trocar").setDescription("Propõe uma troca de figurinhas com alguém.")
            .addUserOption(o => o.setName("pessoa").setDescription("Com quem trocar").setRequired(true))
            .addIntegerOption(o => o.setName("minha").setDescription("Número da figurinha que você dá").setRequired(true).setMinValue(1).setMaxValue(fg.TOTAL))
            .addIntegerOption(o => o.setName("dela").setDescription("Número da figurinha que você quer").setRequired(true).setMinValue(1).setMaxValue(fg.TOTAL)))
        .addSubcommand(s => s.setName("ranking").setDescription("Quem tem mais figurinhas diferentes.")),

    async execute(interaction) {
        try {
            const sub = interaction.options.getSubcommand();

            const r = await executar(sub, interaction.user, {
                quantidade: interaction.options.getInteger("quantidade"),
                colecao: interaction.options.getString("colecao"),
                pessoa: interaction.options.getUser("pessoa"),
                numero: interaction.options.getInteger("numero"),
                minha: interaction.options.getInteger("minha"),
                dela: interaction.options.getInteger("dela")
            });

            return await responder(interaction, r);
        } catch (e) {
            console.error("❌ /figurinhas:", e);

            const aviso = { content: `${emojis.erro} Não consegui fazer isso agora.`, flags: MessageFlags.Ephemeral };

            return interaction.deferred || interaction.replied ? interaction.followUp(aviso) : interaction.reply(aviso);
        }
    },

    // figurinhas pacote 3 | diaria | album [animais|espaco|comida|fantasia] | ver 12 | vender [12] | trocar @pessoa 3 12 | ranking
    async handlePrefix(message, args = []) {
        try {
            const sub = String(args[0] || "").toLowerCase();
            const n = x => (/^\d{1,3}$/.test(String(x || "")) ? Number(x) : null);
            let r;

            if (sub === "pacote") r = await executar("pacote", message.author, { quantidade: n(args[1]) || 1 });
            else if (sub === "diaria" || sub === "diária") r = await executar("diaria", message.author, {});
            else if (sub === "album" || sub === "álbum") {
                const colecao = args.slice(1).map(a => a.toLowerCase().replace("espaço", "espaco")).find(a => fg.COLECOES[a]) || null;

                r = await executar("album", message.author, { colecao, pessoa: message.mentions.users.first() || null });
            } else if (sub === "ver") r = await executar("ver", message.author, { numero: n(args[1]) });
            else if (sub === "vender") r = await executar("vender", message.author, { numero: n(args[1]) });
            else if (sub === "trocar") {
                const nums = args.slice(1).filter(a => !a.startsWith("<@")).map(n);

                r = await executar("trocar", message.author, { pessoa: message.mentions.users.first(), minha: nums[0], dela: nums[1] });
            } else if (sub === "ranking") r = await executar("ranking", message.author, {});
            else {
                return message.reply({
                    content: "🃏 Use: `figurinhas pacote [1-10]`, `diaria`, `album [animais|espaco|comida|fantasia]`, `ver 12`, `vender [12]`, `trocar @pessoa 3 12` ou `ranking`.",
                    allowedMentions: sem
                });
            }

            if (r.erro) return message.reply({ content: `${emojis.erro} ${r.erro}`, allowedMentions: sem });

            return message.reply(r);
        } catch (e) {
            console.error("❌ figurinhas (prefixo):", e);

            return message.reply(`${emojis.erro} Não consegui fazer isso agora.`).catch(() => { });
        }
    }
};
