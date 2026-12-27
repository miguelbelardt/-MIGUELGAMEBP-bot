// =====================================================
// ⭐ STARBOARD
// =====================================================
// Mensagens que recebem estrelas (⭐) suficientes vão para o canal de destaques.
// Se as estrelas caírem abaixo do mínimo, o destaque é apagado.

const { EmbedBuilder } = require("discord.js");

const { mysqlPool } = require("./database/database.js");
const cfg = require("./modulosConfig.js");

const NOME = "starboard";
const ESTRELA = "⭐";

const ESQUEMA = [
    { chave: "ativo", tipo: "bool", rotulo: "Ligar o starboard", padrao: false },
    { chave: "canal", tipo: "canal", rotulo: "Canal dos destaques" },
    { chave: "minimo", tipo: "numero", rotulo: "Estrelas necessárias", dica: "Quantas ⭐ a mensagem precisa para entrar nos destaques.", padrao: 3, min: 1, max: 25 },
    { chave: "autor_conta", tipo: "bool", rotulo: "Contar a estrela do próprio autor", padrao: false },
    { chave: "canais_ignorados", tipo: "canais", rotulo: "Canais que não entram nos destaques" }
];

const PADRAO = cfg.padraoDoEsquema(ESQUEMA);

let tabelaPronta = null;

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS starboard_msgs (
                guild_id VARCHAR(30) NOT NULL,
                msg_id VARCHAR(30) NOT NULL,
                canal_id VARCHAR(30) NOT NULL,
                star_msg_id VARCHAR(30) NOT NULL,
                estrelas INT NOT NULL DEFAULT 0,
                PRIMARY KEY (guild_id, msg_id)
            )
        `).catch(erro => {
            tabelaPronta = null;
            throw erro;
        });
    }

    return tabelaPronta;
}

const fila = new Map(); // msg_id -> promessa (uma atualização por vez por mensagem)

function emFila(chave, trabalho) {
    const anterior = fila.get(chave) || Promise.resolve();

    const proxima = anterior.catch(() => { }).then(trabalho);

    fila.set(chave, proxima);

    proxima.finally(() => {
        if (fila.get(chave) === proxima) fila.delete(chave);
    }).catch(() => { });

    return proxima;
}

async function contarEstrelas(reaction, message, config) {
    const usuarios = await reaction.users.fetch({ limit: 100 });

    let total = usuarios.filter(u =>
        !u.bot && (config.autor_conta || u.id !== message.author?.id)
    ).size;

    // Mais de 100 reações: usa a contagem total (a diferença do autor é irrelevante).
    if (reaction.count > 100) total = Math.max(total, reaction.count - 1);

    return total;
}

function montarMensagem(message, estrelas) {
    const embed = new EmbedBuilder()
        .setColor(0xFFAC33)
        .setAuthor({
            name: message.member?.displayName || message.author?.username || "Alguém",
            iconURL: message.author?.displayAvatarURL?.() || undefined
        })
        .setDescription(
            [String(message.content || "").slice(0, 3800), `\n[➜ Ir para a mensagem](${message.url})`]
                .filter(Boolean)
                .join("\n")
        )
        .setTimestamp(message.createdAt || new Date());

    const imagem =
        [...(message.attachments?.values?.() || [])].find(a => a.contentType?.startsWith("image/")) ||
        null;

    if (imagem) embed.setImage(imagem.url);

    return {
        content: `${ESTRELA} **${estrelas}** • <#${message.channelId}>`,
        embeds: [embed],
        allowedMentions: { parse: [] }
    };
}

async function atualizar(reaction) {
    if (reaction.emoji?.name !== ESTRELA) return;

    if (reaction.partial) reaction = await reaction.fetch().catch(() => null);

    if (!reaction) return;

    let message = reaction.message;

    if (message.partial) message = await message.fetch().catch(() => null);

    if (!message?.guild) return;

    const config = await cfg.ler(message.guildId, NOME, PADRAO);

    if (!config.ativo || !config.canal) return;

    if (message.channelId === config.canal || (config.canais_ignorados || []).includes(message.channelId)) return;

    const canalDestaques = message.guild.channels.cache.get(config.canal);

    if (!canalDestaques?.isTextBased()) return;

    return emFila(`${message.guildId}:${message.id}`, async () => {
        await prepararTabela();

        const estrelas = await contarEstrelas(reaction, message, config);

        const [linhas] = await mysqlPool.query(
            "SELECT star_msg_id FROM starboard_msgs WHERE guild_id = ? AND msg_id = ?",
            [message.guildId, message.id]
        );

        const existente = linhas[0]
            ? await canalDestaques.messages.fetch(linhas[0].star_msg_id).catch(() => null)
            : null;

        if (estrelas < config.minimo) {
            if (existente) await existente.delete().catch(() => { });

            if (linhas[0]) {
                await mysqlPool.query("DELETE FROM starboard_msgs WHERE guild_id = ? AND msg_id = ?", [message.guildId, message.id]);
            }

            return;
        }

        const conteudo = montarMensagem(message, estrelas);

        if (existente) {
            await existente.edit(conteudo).catch(() => { });

            await mysqlPool.query("UPDATE starboard_msgs SET estrelas = ? WHERE guild_id = ? AND msg_id = ?", [estrelas, message.guildId, message.id]);

            return;
        }

        const enviada = await canalDestaques.send(conteudo).catch(() => null);

        if (!enviada) return;

        await mysqlPool.query(
            `INSERT INTO starboard_msgs (guild_id, msg_id, canal_id, star_msg_id, estrelas) VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE star_msg_id = VALUES(star_msg_id), estrelas = VALUES(estrelas)`,
            [message.guildId, message.id, message.channelId, enviada.id, estrelas]
        );
    });
}

function iniciar(client) {
    const ouvir = reaction => {
        atualizar(reaction).catch(e => console.error("❌ Starboard:", e?.message || e));
    };

    client.on("messageReactionAdd", ouvir);
    client.on("messageReactionRemove", ouvir);
}

function validarExtra(config) {
    if (config.ativo && !config.canal) return "Escolha o canal dos destaques para ligar.";

    return null;
}

module.exports = {
    TITULO: "⭐ Starboard",
    INTRO: "Mensagens que recebem muitas estrelas (⭐) são copiadas para um canal de destaques. Se perderem estrelas e ficarem abaixo do mínimo, saem de lá. O bot precisa poder ver o canal das mensagens e escrever no canal dos destaques.",
    ESQUEMA,
    PADRAO,
    validarExtra,
    iniciar,
    _teste: { atualizar, montarMensagem }
};
