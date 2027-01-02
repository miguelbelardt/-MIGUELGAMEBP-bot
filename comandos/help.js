const {
    SlashCommandBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    PermissionFlagsBits
} = require("discord.js");

const { nomeBot } = require("../botNome.js");
const { cartao, enviarV2 } = require("../v2.js");
const { isAdm } = require("../database/database.js");
const prefixoServidor = require("../prefixoServidor.js");
const comandosServidor = require("../comandosServidor.js");

const DONO_ID = "1124140396516225044";

// Comandos que só o dono e os ADMs do bot podem usar:
// só aparecem na ajuda para eles.
const SO_ADM = new Set([
    "add-xp", "adicionar-xp", "remove-xp", "set-xp",
    "dar-adm", "dar-premium", "dar-premium-servidor", "say-adm", "ban-bot"
]);

const PREFIXO = "'";
const COR = 0x1ABC9C;
const TEMPO_PAINEL = 5 * 60 * 1000;

// =====================================================
// 📚 SEÇÕES DA CENTRAL
// Para mudar algo, edite aqui. Comandos que não estiverem
// em nenhuma lista aparecem sozinhos em "Gestão".
// =====================================================

const SECOES = [
    {
        id: "central",
        nome: "Central",
        emoji: "🏠",
        resumo: "Visão geral e atalhos principais"
    },
    {
        id: "musica",
        nome: "Music Player",
        emoji: "🎧",
        resumo: "Pesquisar, tocar e controlar músicas",
        comandos: {
            play: "Toca uma música (nome ou link do YouTube, Spotify, SoundCloud ou áudio).",
            pause: "Pausa a música atual.",
            resume: "Continua a música pausada.",
            skip: "Pula para a próxima música da fila.",
            stop: "Para tudo, limpa a fila e sai da call.",
            fila: "Mostra a fila de músicas.",
            "pular-para": "Pula direto para uma música da fila.",
            remover: "Tira uma música da fila.",
            aniversario: "Cadastra seu aniversário e mostra os próximos do servidor.",
            slots: "Aposta moedas no caça-níquel.",
            forca: "Jogo da forca em grupo no chat.",
            quiz: "Uma pergunta valendo moedas: quem acertar primeiro ganha.",
            tocando: "Mostra a música atual, com barra de progresso e botões.",
            volume: "Muda o volume da música (1 a 200).",
            loop: "Repete a música atual ou a fila toda.",
            shuffle: "Embaralha a ordem das músicas da fila.",
            "entrar-call": "Faz o bot entrar em um canal de voz.",
            "sair-call": "Faz o bot sair do canal de voz."
        }
    },
    {
        id: "informacoes",
        nome: "Informações",
        emoji: "🔎",
        resumo: "Perfil, servidor, bot e emojis",
        comandos: {
            serverinfo: "Informações do servidor.",
            membroinfo: "Informações e perfil de um membro.",
            botinfo: "Informações sobre o bot.",
            info: "Informações sobre o bot (igual ao botinfo).",
            apoiar: "Link para apoiar o bot (LivePix).",
            emojiinfo: "Detalhes de um emoji.",
            idcomando: "Mostra o ID de um Slash Command.",
            avatar: "Mostra o avatar de alguém em tamanho grande.",
            convites: "Mostra quantas pessoas você convidou.",
            "convites-ranking": "Mostra quem mais convidou pessoas.",
            banner: "Mostra o banner de perfil de alguém."
        }
    },
    {
        id: "minecraft",
        nome: "Minecraft",
        emoji: "⛏️",
        resumo: "Status de servidor e skins",
        comandos: {
            minecraft: "Status de um servidor de Minecraft e skin/UUID de jogadores."
        }
    },
    {
        id: "economia",
        nome: "Moedas e XP",
        emoji: "💎",
        resumo: "Saldo, recompensas, premium e ranking",
        comandos: {
            atm: "Mostra seu saldo de moedas.",
            pay: "Envia moedas para outro usuário.",
            "moedas-ranking": "Ranking de quem tem mais moedas.",
            diamantes: "Seus diamantes 💎 (aniversário do bot) e troca por moedas.",
            premium: "Compra ou renova o premium.",
            "premium-servidor": "Premium do servidor: +20% moedas e multiplicador de XP.",
            xp: "Mostra o XP de um usuário.",
            "ver-xp": "Mostra o XP de um usuário.",
            "xp-ranking": "Ranking de XP, global ou do servidor.",
            rank: "Seu nível, XP e posição, em imagem.",
            perfil: "Seu perfil com nível, moedas e premium.",
            trabalhar: "Trabalhe para ganhar moedas (1 vez por hora).",
            loja: "Veja e compre itens da loja.",
            lojaserver: "Loja do servidor: cargos e itens criados pela staff.",
            missoes: "Missões diárias e conquistas com recompensa em moedas.",
            apostar: "Mini-jogos de aposta: coinflip, blackjack e rinha.",
            comprar: "Compra um item da loja.",
            inventario: "Veja os itens de um inventário.",
            usar: "Usa um item do seu inventário."
        }
    },
    {
        id: "suporte",
        nome: "Suporte",
        emoji: "🎫",
        resumo: "Tickets e sugestões",
        comandos: {
            sugestao: "Envia uma sugestão para o dono do bot."
        }
    },
    {
        id: "diversao",
        nome: "Diversão",
        emoji: "🎮",
        resumo: "Jogos, interações e curiosidades",
        comandos: {
            ppt: "Pedra, Papel e Tesoura contra o bot.",
            pptduo: "Desafia alguém para Pedra, Papel e Tesoura.",
            ship: "Chance de duas pessoas darem match.",
            "8ball": "Faça uma pergunta para a bola 8 mágica.",
            dado: "Rola um ou mais dados.",
            casar: "Peça alguém em casamento (gasta 1 anel da loja).",
            divorciar: "Termina o seu casamento.",
            casamento: "Veja com quem alguém está casado.",
            figurinhas: "Álbum colecionável: pacotes, repetidas, trocas e coleções.",
            rep: "Dá 1 ponto de reputação por dia para quem te ajudou."
        }
    },
    {
        id: "utilidade",
        nome: "Utilidade",
        emoji: "🧰",
        resumo: "Enquetes, lembretes e AFK",
        comandos: {
            enquete: "Cria uma votação com botões.",
            lembrete: "O bot te avisa depois (criar, listar, remover).",
            afk: "Fica AFK e avisa quem te marcar.",
            config: "Liga ou desliga suas configurações pessoais."
        }
    },
    {
        id: "moderacao",
        nome: "Moderação",
        emoji: "🛡️",
        resumo: "Banir, expulsar, silenciar e advertir",
        comandos: {
            ban: "Bane um membro do servidor.",
            unban: "Desbane um usuário pelo ID.",
            kick: "Expulsa um membro do servidor.",
            timeout: "Silencia um membro por um tempo.",
            warn: "Dá uma advertência a um membro.",
            warns: "Veja as advertências de um membro.",
            delwarn: "Remove uma advertência pelo número.",
            "ban-bot": "Proíbe alguém de usar o bot (dono e ADMs do bot)."
        }
    },
    {
        id: "gestao",
        nome: "Gestão",
        emoji: "🛠️",
        resumo: "Administração do bot e do servidor",
        comandos: {
            say: "Faz o bot enviar uma mensagem.",
            "say-adm": "Envia uma mensagem privada para um usuário.",
            clear: "Apaga mensagens do canal.",
            "dar-adm": "Dá ou remove a permissão de ADM do bot.",
            "dar-premium": "Dá dias de premium a um usuário.",
            "dar-premium-servidor": "Dá dias de Premium a um servidor.",
            "set-xp": "Define o XP de um usuário.",
            "add-xp": "Adiciona XP a um usuário.",
            "adicionar-xp": "Adiciona XP a um usuário.",
            "remove-xp": "Remove XP de um usuário."
        }
    }
];

const IGNORADOS = new Set(["help", "ajuda"]);

// Categoria criada pelos servidores (só aparece se o servidor tem comandos)
const SECAO_SERVIDOR = {
    id: "servidor",
    nome: "Comandos do servidor",
    emoji: "⭐",
    resumo: "Comandos criados por este servidor"
};

// Contexto de cada painel: prefixo do servidor + comandos criados por ele
async function carregarContexto(guildId) {
    let prefixo = PREFIXO;
    let custom = [];

    if (guildId) {
        try { prefixo = await prefixoServidor.efetivo(guildId); } catch { /* usa o padrão */ }
        try { custom = await comandosServidor.listar(guildId); } catch { /* sem comandos */ }
    }

    return { prefixo, custom, secoes: custom.length ? [...SECOES, SECAO_SERVIDOR] : SECOES };
}

const ACESSO_RAPIDO = [
    "play", "perfil", "rank", "loja",
    "atm", "trabalhar", "serverinfo", "help"
];

// =====================================================
// 🧱 MONTAGEM DOS EMBEDS
// =====================================================

function comandosDaSecao(client, secao, ehAdm) {
    // "oculto" = comando movido para o site: continua carregado, mas não aparece
    const existentes = new Set(
        [...client.commands]
            .filter(([nome, comando]) => !comando.oculto && (ehAdm || !SO_ADM.has(nome)))
            .map(([nome]) => nome)
    );
    const lista = [];

    for (const [nome, texto] of Object.entries(secao.comandos || {})) {
        if (existentes.has(nome)) lista.push([nome, texto]);
    }

    // Comandos novos que ninguém colocou em seção caem em Gestão
    if (secao.id === "gestao") {
        const conhecidos = new Set();
        for (const s of SECOES) {
            for (const nome of Object.keys(s.comandos || {})) conhecidos.add(nome);
        }

        for (const [nome, comando] of client.commands) {
            if (conhecidos.has(nome) || IGNORADOS.has(nome) || comando.oculto) continue;
            if (!ehAdm && SO_ADM.has(nome)) continue;
            lista.push([nome, comando.data?.description || "Sem descrição."]);
        }
    }

    return lista;
}

function cabecalho(secao) {
    return `-# ✦ ${nomeBot()} / Command Center\n# ${secao.emoji} ${secao.nome}`;
}

const RODAPE =
    `-# ${nomeBot()} • Use o menu para navegar. Os controles são de quem abriu o painel e da equipe com permissão de gestão.`;

function textoCentral(client, ehAdm, ctx) {
    const total = [...client.commands]
        .filter(([nome, comando]) => !comando.oculto && !IGNORADOS.has(nome) && (ehAdm || !SO_ADM.has(nome))).length;

    const atalhos = ACESSO_RAPIDO
        .filter(nome => client.commands.has(nome))
        .map(nome => `\`${ctx.prefixo}${nome}\``)
        .join(" · ");

    return (
        cabecalho(SECOES[0]) + "\n" +
            `**Bem-vindo à central de comandos.**\n` +
            `Escolha uma seção no menu para explorar música, informação, economia, suporte e diversão.\n\n` +

            `⚡ **Acesso rápido**\n${atalhos}\n\n` +

            `🧭 **Navegação**\n` +
            `Use o menu para trocar de categoria sem enviar novas mensagens. ` +
            `O botão **Início** volta para esta página, **Atualizar** reconstrói o painel e **Fechar** encerra a ajuda.\n\n` +

            `⌨️ **Prefixo e slash**\n` +
            `Prefixo configurado: \`${ctx.prefixo}\`. Os comandos slash aparecem ao digitar \`/\`.\n\n` +

            `📊 **${total}** comandos disponíveis` + (ctx.custom.length ? ` · ⭐ **${ctx.custom.length}** do servidor` : "") + `\n\n` +
            `💡 *Dica: entre em uma call antes de pedir música.*`
    );
}

function textoSecao(client, secao, ehAdm, ctx) {
    const lista = secao.id === "servidor"
        ? ctx.custom.map(c => [c.nome, c.descricao])
        : comandosDaSecao(client, secao, ehAdm);

    const texto = lista.length
        ? lista
            .map(([nome, descricao]) => secao.id === "servidor" ? `**${ctx.prefixo}${nome}**\n┗ ${descricao}` : `**/${nome}**\n┗ ${descricao}\n┗ Prefixo: \`${ctx.prefixo}${nome}\``)
            .join("\n\n")
        : "Nenhum comando disponível nesta seção.";

    const cab = cabecalho(secao) + "\n";

    // O Discord limita o texto total da mensagem V2 a 4000 caracteres
    return cab + `*${secao.resumo}*\n\n${texto}`.slice(0, 3500 - cab.length);
}

function montarTexto(client, id, ehAdm, ctx) {
    const secao = ctx.secoes.find(s => s.id === id) || SECOES[0];
    return secao.id === "central" ? textoCentral(client, ehAdm, ctx) : textoSecao(client, secao, ehAdm, ctx);
}

// =====================================================
// 🎛️ COMPONENTES
// =====================================================

function montarComponentes(idPainel, secaoAtual, ctx, desativado = false) {
    const menu = new StringSelectMenuBuilder()
        .setCustomId(`help_menu_${idPainel}`)
        .setPlaceholder("🧭 Escolha uma seção para explorar...")
        .setDisabled(desativado)
        .addOptions(
            ctx.secoes.map(secao => ({
                label: secao.nome,
                description: secao.resumo.slice(0, 100),
                value: secao.id,
                emoji: secao.emoji,
                default: secao.id === secaoAtual
            }))
        );

    const botoes = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`help_inicio_${idPainel}`)
            .setLabel("Início")
            .setEmoji("🏠")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(desativado),
        new ButtonBuilder()
            .setCustomId(`help_atualizar_${idPainel}`)
            .setLabel("Atualizar")
            .setEmoji("🔄")
            .setStyle(ButtonStyle.Primary)
            .setDisabled(desativado),
        new ButtonBuilder()
            .setCustomId(`help_fechar_${idPainel}`)
            .setLabel("Fechar")
            .setEmoji("✖️")
            .setStyle(ButtonStyle.Danger)
            .setDisabled(desativado)
    );

    return [
        new ActionRowBuilder().addComponents(menu),
        botoes
    ];
}

// Mensagem completa (texto + menu + botões) num cartão V2
function montarMensagem(client, idPainel, secaoAtual, ehAdm, ctx, desativado = false) {
    return enviarV2(
        cartao({
            cor: COR,
            itens: [
                montarTexto(client, secaoAtual, ehAdm, ctx),
                "---",
                ...montarComponentes(idPainel, secaoAtual, ctx, desativado),
                RODAPE
            ]
        })
    );
}

// =====================================================
// 🚀 ABRIR O PAINEL (slash e prefixo usam o mesmo)
// =====================================================

async function abrirPainel(client, donoId, enviar, guildId = null) {
    const idPainel = Date.now().toString(36);
    let secaoAtual = "central";

    // Quem abriu é dono/ADM do bot? Então vê também os comandos de ADM.
    let ehAdm = donoId === DONO_ID;

    if (!ehAdm) {
        try {
            ehAdm = await isAdm(donoId);
        } catch {
            ehAdm = false;
        }
    }

    let ctx = await carregarContexto(guildId);

    const mensagem = await enviar(montarMensagem(client, idPainel, secaoAtual, ehAdm, ctx));

    if (!mensagem || typeof mensagem.createMessageComponentCollector !== "function") return;

    const coletor = mensagem.createMessageComponentCollector({
        filter: i => i.customId.endsWith(`_${idPainel}`),
        time: TEMPO_PAINEL
    });

    coletor.on("collect", async interacao => {
        try {
            const ehDono = interacao.user.id === donoId;
            const ehEquipe = interacao.memberPermissions?.has(PermissionFlagsBits.ManageGuild);

            if (!ehDono && !ehEquipe) {
                await interacao.reply({
                    content: "❌ Esse painel é de quem abriu. Use `/help` para abrir o seu.",
                    ephemeral: true
                });
                return;
            }

            if (interacao.customId.startsWith("help_fechar_")) {
                coletor.stop("fechado");
                await interacao.update(montarMensagem(client, idPainel, secaoAtual, ehAdm, ctx, true));
                await interacao.deleteReply().catch(() => {});
                return;
            }

            if (interacao.isStringSelectMenu()) {
                secaoAtual = interacao.values[0];
            } else if (interacao.customId.startsWith("help_inicio_")) {
                secaoAtual = "central";
            }
            // "Atualizar" só reconstrói o painel da seção atual

            ctx = await carregarContexto(guildId);

            if (!ctx.secoes.some(x => x.id === secaoAtual)) secaoAtual = "central";

            await interacao.update(montarMensagem(client, idPainel, secaoAtual, ehAdm, ctx));

            coletor.resetTimer();
        } catch (erro) {
            console.error("❌ Erro no painel de ajuda:", erro);
        }
    });

    coletor.on("end", async (_, motivo) => {
        if (motivo === "fechado") return;
        try {
            await mensagem.edit(montarMensagem(client, idPainel, secaoAtual, ehAdm, ctx, true));
        } catch (_erro) {
            // mensagem apagada: nada a fazer
        }
    });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("help")
        .setDescription("Abra a Central de Ajuda 📚"),

    async execute(interaction) {
        await abrirPainel(interaction.client, interaction.user.id, async dados => {
            await interaction.reply(dados);
            return interaction.fetchReply();
        }, interaction.guildId);
    },

    async handlePrefix(message) {
        await abrirPainel(message.client, message.author.id, dados => message.reply(dados), message.guildId);
    },

    abrirPainel
};
