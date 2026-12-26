const { SlashCommandBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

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

async function ranking(guild) {
    if (!guild) return { content: `${emojis.erro} Este comando só funciona dentro de um servidor.` };

    const lista = await mc.rankingTempo(guild.id, 10);

    if (!lista.length) {
        return { content: "⛏️ Ainda não tenho tempo de jogo registrado. O ranking começa a contar quando o plugin do Zylvekai avisa as entradas e saídas dos jogadores." };
    }

    const medalhas = ["🥇", "🥈", "🥉"];

    const linhas = lista.map((j, i) =>
        `${medalhas[i] || `**${i + 1}.**`} **${mc.escapar(j.nome)}** — ${mc.formatarTempo(j.segundos)}${j.online ? " 🟢" : ""}`
    );

    return {
        content: `⛏️ **Quem mais jogou no servidor**\n\n${linhas.join("\n")}\n\n-# 🟢 = jogando agora. Conta só a partir de quando o plugin foi instalado.`,
        allowedMentions: { parse: [] }
    };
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

async function vincularConta(guild, userId, codigo) {
    if (!guild) return { content: `${emojis.erro} Use este comando dentro de um servidor.` };

    const r = await mc.vincular(guild, userId, codigo);

    if (r.erro) return { content: `${emojis.erro} ${r.erro}` };

    return { content: `${emojis.check} Pronto! Seu Discord foi vinculado ao jogador **${mc.escapar(r.nome)}**.${r.avisoCargo ? `\n⚠️ ${r.avisoCargo}` : ""}` };
}

async function desvincularConta(guild, userId) {
    if (!guild) return { content: `${emojis.erro} Use este comando dentro de um servidor.` };

    const r = await mc.desvincular(guild, userId);

    return r.erro ? { content: `${emojis.erro} ${r.erro}` } : { content: `${emojis.check} Vínculo removido.` };
}

async function perfilVinculo(guild, usuario) {
    if (!guild) return { content: `${emojis.erro} Use este comando dentro de um servidor.` };

    const v = await mc.buscarVinculo(guild.id, usuario.id);

    if (!v) return { content: `${emojis.erro} **${mc.escapar(usuario.username)}** não tem conta do Minecraft vinculada.` };

    const tempo = await mc.tempoDe(guild.id, v.nome).catch(() => null);
    const linhaTempo = tempo ? `\n⏱️ Tempo jogado: **${mc.formatarTempo(tempo.segundos)}** • #${tempo.posicao} no ranking` : "";

    return enviarV2(cartao({
        cor: 0x5BC8FF,
        itens: [
            { secao: `## ⛏️ ${mc.escapar(v.nome)}\nVinculado a **${mc.escapar(usuario.username)}**${linhaTempo}\n-# Desde <t:${Math.floor(v.em / 1000)}:D>`, miniatura: `https://mc-heads.net/avatar/${v.uuid}/128` }
        ]
    }));
}

// ---------- controle do servidor (só quem está vinculado E é OP no jogo) ----------

const botoesParar = (off = false) => new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("mc_parar_sim").setLabel("Parar o servidor").setEmoji("🛑").setStyle(ButtonStyle.Danger).setDisabled(off),
    new ButtonBuilder().setCustomId("mc_parar_nao").setLabel("Cancelar").setStyle(ButtonStyle.Secondary).setDisabled(off));

function textoResultado(r, tipo) {
    if (r.erro) return `${emojis.erro} ${r.erro}`;

    return `${emojis.check} ${r.mensagem ? mc.escapar(r.mensagem) : tipo === "parar" ? "O servidor vai parar." : "Comando enviado."}`;
}

// `enviar(dados)` responde (privado no slash) e devolve a mensagem; `editar(dados)` atualiza essa resposta
async function pedirParar(guild, user, enviar, editar) {
    if (!guild) return enviar({ content: `${emojis.erro} Use este comando dentro de um servidor.` });

    const msg = await enviar({ content: "🛑 Tem certeza que quer **parar o servidor**? Quem está jogando será desconectado. Para ligar de novo, só pelo site da hospedagem.", components: [botoesParar()] });

    if (!msg || typeof msg.createMessageComponentCollector !== "function") return;

    const coletor = msg.createMessageComponentCollector({ filter: i => i.user.id === user.id && ["mc_parar_sim", "mc_parar_nao"].includes(i.customId), time: 30000, max: 1 });

    coletor.on("collect", async i => {
        if (i.customId === "mc_parar_nao") return i.update({ content: "Cancelado.", components: [] });

        await i.update({ content: "⏳ Enviando o pedido ao servidor…", components: [] });
        await editar({ content: textoResultado(await mc.pedirAcao(guild, user.id, "parar"), "parar"), components: [] });
    });

    coletor.on("end", (_, motivo) => { if (motivo === "time") editar({ content: "⌛ Pedido expirado.", components: [] }).catch(() => { }); });
}

async function pedirComando(guild, user, texto) {
    if (!guild) return { content: `${emojis.erro} Use este comando dentro de um servidor.` };

    const r = await mc.pedirAcao(guild, user.id, "comando", texto);

    return { content: textoResultado(r, "comando") };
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
            .addStringOption(o => o.setName("nick").setDescription("Nick do jogador").setRequired(true).setMaxLength(16)))
        .addSubcommand(s => s
            .setName("vincular")
            .setDescription("Vincula seu Discord ao seu nick do Minecraft (digite /vincular no jogo para pegar o código).")
            .addStringOption(o => o.setName("codigo").setDescription("Código que o jogo mostrou").setRequired(true).setMaxLength(12)))
        .addSubcommand(s => s
            .setName("desvincular")
            .setDescription("Remove o vínculo entre seu Discord e o Minecraft."))
        .addSubcommand(s => s
            .setName("parar")
            .setDescription("Para o servidor de Minecraft (só para quem está vinculado e é OP no jogo)."))
        .addSubcommand(s => s
            .setName("comando")
            .setDescription("Executa um comando no servidor (só para quem está vinculado e é OP no jogo).")
            .addStringOption(o => o.setName("texto").setDescription("Comando, sem a barra. Ex.: whitelist add Nick").setRequired(true).setMaxLength(200)))
        .addSubcommand(s => s
            .setName("ranking")
            .setDescription("Mostra quem mais jogou no servidor de Minecraft."))
        .addSubcommand(s => s
            .setName("perfil")
            .setDescription("Mostra qual conta do Minecraft está vinculada a alguém.")
            .addUserOption(o => o.setName("usuario").setDescription("Quem consultar (vazio = você)"))),

    async execute(interaction) {
        try {
            const sub = interaction.options.getSubcommand();

            if (sub === "parar") {
                return await pedirParar(interaction.guild, interaction.user,
                    async d => { await interaction.reply({ ...d, flags: MessageFlags.Ephemeral }); return interaction.fetchReply(); },
                    d => interaction.editReply(d));
            }

            if (sub === "comando") {
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });

                return await interaction.editReply(await pedirComando(interaction.guild, interaction.user, interaction.options.getString("texto")));
            }

            const privado = sub === "vincular" || sub === "desvincular";

            await interaction.deferReply(privado ? { flags: MessageFlags.Ephemeral } : {});

            let r;

            if (sub === "skin") r = await skin(interaction.options.getString("nick"));
            else if (sub === "vincular") r = await vincularConta(interaction.guild, interaction.user.id, interaction.options.getString("codigo"));
            else if (sub === "desvincular") r = await desvincularConta(interaction.guild, interaction.user.id);
            else if (sub === "ranking") r = await ranking(interaction.guild);
            else if (sub === "perfil") r = await perfilVinculo(interaction.guild, interaction.options.getUser("usuario") || interaction.user);
            else r = await status(interaction.guildId, interaction.options.getString("ip"));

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

            if (/^vincular$/i.test(sub || "")) {
                // o código aparece no chat: apaga a mensagem para ninguém copiar
                message.delete().catch(() => { });

                return await message.channel.send(await vincularConta(message.guild, message.author.id, valor));
            }

            if (/^parar$/i.test(sub || "")) {
                let resposta = null;

                return await pedirParar(message.guild, message.author, async d => (resposta = await message.reply(d)), d => resposta.edit(d));
            }

            if (/^comando$/i.test(sub || "")) return await message.reply(await pedirComando(message.guild, message.author, args.slice(1).join(" ")));

            if (/^ranking$/i.test(sub || "")) return await message.reply(await ranking(message.guild));
            if (/^desvincular$/i.test(sub || "")) return await message.reply(await desvincularConta(message.guild, message.author.id));
            if (/^perfil$/i.test(sub || "")) return await message.reply(await perfilVinculo(message.guild, message.mentions.users.first() || message.author));

            await message.reply({ content: "⛏️ Use `'minecraft status [ip]`, `skin nick`, `vincular codigo`, `desvincular`, `perfil [@pessoa]`, `ranking`, `parar` ou `comando texto` (os dois últimos só para OP vinculado)." });
        } catch (erro) {
            console.error("❌ Erro no comando minecraft por prefixo:", erro);
        }
    }
};
