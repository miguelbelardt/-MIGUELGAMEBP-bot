// =====================================================
// 🃏 ÁLBUM DE FIGURINHAS
// =====================================================
// 60 figurinhas em 4 coleções (Animais, Espaço, Comida e Fantasia), com 4 raridades.
// Vale em todos os servidores (as moedas do bot já são globais).
// - Pacotinho com moedas (/figurinhas pacote) e um pacote grátis por dia (/figurinhas diaria).
// - Repetidas podem ser vendidas por moedas ou trocadas com outras pessoas.
// - Completar uma coleção (ou o álbum todo) dá um bônus UMA vez.
// Todo movimento de moedas/figurinhas acontece dentro de uma transação.

const crypto = require("crypto");
const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags
} = require("discord.js");

const { mysqlPool } = require("./database/database.js");
const emojis = require("./emojis.js");

const MOEDA = emojis.moedas || "🪙";
const BRASILIA_MS = 3 * 60 * 60 * 1000;
const sem = { parse: [] };

const PRECO_PACOTE = 2500;
const POR_PACOTE = 4;
const POR_DIARIA = 2;
const MAX_PACOTES = 10;
const VALIDADE_TROCA = 10 * 60 * 1000;

const RARIDADES = {
    comum: { nome: "Comum", emoji: "⚪", peso: 70, venda: 100, cor: 0x95A5A6 },
    rara: { nome: "Rara", emoji: "🔵", peso: 22, venda: 400, cor: 0x3498DB },
    epica: { nome: "Épica", emoji: "🟣", peso: 7, venda: 1500, cor: 0x9B59B6 },
    lendaria: { nome: "Lendária", emoji: "🟡", peso: 1, venda: 10000, cor: 0xF1C40F }
};

const COLECOES = {
    animais: {
        nome: "Animais", emoji: "🐾", bonus: 20000,
        itens: [
            ["🐶", "Cachorro", "comum"], ["🐱", "Gato", "comum"], ["🐰", "Coelho", "comum"], ["🐹", "Hamster", "comum"],
            ["🐸", "Sapo", "comum"], ["🐔", "Galinha", "comum"], ["🐷", "Porquinho", "comum"], ["🐮", "Vaquinha", "comum"],
            ["🦊", "Raposa", "rara"], ["🐼", "Panda", "rara"], ["🐨", "Coala", "rara"], ["🦁", "Leão", "rara"],
            ["🦄", "Unicórnio", "epica"], ["🦉", "Coruja Mística", "epica"], ["🐉", "Dragão Lendário", "lendaria"]
        ]
    },
    espaco: {
        nome: "Espaço", emoji: "🚀", bonus: 20000,
        itens: [
            ["🌍", "Terra", "comum"], ["🌙", "Lua", "comum"], ["⭐", "Estrela", "comum"], ["☄️", "Cometa", "comum"],
            ["🛰️", "Satélite", "comum"], ["🚀", "Foguete", "comum"], ["🌞", "Sol", "comum"], ["🌑", "Lua Nova", "comum"],
            ["🪐", "Saturno", "rara"], ["👽", "Alienígena", "rara"], ["🛸", "Disco Voador", "rara"], ["🔭", "Telescópio", "rara"],
            ["🧑‍🚀", "Astronauta", "epica"], ["🌠", "Chuva de Meteoros", "epica"], ["🕳️", "Buraco Negro", "lendaria"]
        ]
    },
    comida: {
        nome: "Comida", emoji: "🍕", bonus: 20000,
        itens: [
            ["🍕", "Pizza", "comum"], ["🍔", "Hambúrguer", "comum"], ["🍟", "Batata Frita", "comum"], ["🌭", "Cachorro-quente", "comum"],
            ["🍩", "Rosquinha", "comum"], ["🍪", "Biscoito", "comum"], ["🍎", "Maçã", "comum"], ["🍌", "Banana", "comum"],
            ["🍣", "Sushi", "rara"], ["🌮", "Taco", "rara"], ["🍦", "Sorvete", "rara"], ["🥐", "Croissant", "rara"],
            ["🎂", "Bolo Gigante", "epica"], ["🍫", "Chocolate Suíço", "epica"], ["🏆", "Prato de Ouro", "lendaria"]
        ]
    },
    fantasia: {
        nome: "Fantasia", emoji: "⚔️", bonus: 20000,
        itens: [
            ["🗡️", "Espada", "comum"], ["🛡️", "Escudo", "comum"], ["🏹", "Arco", "comum"], ["🧪", "Poção", "comum"],
            ["📜", "Pergaminho", "comum"], ["🕯️", "Vela Mágica", "comum"], ["🔑", "Chave Antiga", "comum"], ["🪙", "Moeda Antiga", "comum"],
            ["🧙", "Mago", "rara"], ["🧝", "Elfo", "rara"], ["🧛", "Vampiro", "rara"], ["🧟", "Zumbi", "rara"],
            ["🧞", "Gênio", "epica"], ["🔮", "Bola de Cristal", "epica"], ["👑", "Coroa Real", "lendaria"]
        ]
    }
};

const BONUS_ALBUM = 250000;

// lista plana: numero (1 a 60) -> figurinha
const FIGURINHAS = [];

for (const [chave, c] of Object.entries(COLECOES)) {
    for (const [emoji, nome, raridade] of c.itens) {
        FIGURINHAS.push({ numero: FIGURINHAS.length + 1, emoji, nome, raridade, colecao: chave });
    }
}

const TOTAL = FIGURINHAS.length;
const fmt = n => Number(n).toLocaleString("pt-BR");
const num2 = n => String(n).padStart(2, "0");
const achar = n => FIGURINHAS[Number(n) - 1] || null;
const linhaDe = f => `${f.emoji} **${f.nome}** \`#${num2(f.numero)}\` ${RARIDADES[f.raridade].emoji}`;

// ---------- banco ----------

let tabelasProntas = null;

function prepararTabelas() {
    if (!tabelasProntas) {
        tabelasProntas = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS figurinhas_cartas (
                user_id VARCHAR(30) NOT NULL,
                fig_id SMALLINT NOT NULL,
                qtd INT NOT NULL DEFAULT 0,
                PRIMARY KEY (user_id, fig_id)
            )
        `).then(() => mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS figurinhas_usuarios (
                user_id VARCHAR(30) NOT NULL PRIMARY KEY,
                ultimo_dia_gratis INT NOT NULL DEFAULT 0
            )
        `)).then(() => mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS figurinhas_bonus (
                user_id VARCHAR(30) NOT NULL,
                chave VARCHAR(30) NOT NULL,
                PRIMARY KEY (user_id, chave)
            )
        `)).catch(e => {
            tabelasProntas = null;
            throw e;
        });
    }

    return tabelasProntas;
}

async function comTransacao(trabalho) {
    await prepararTabelas();

    const con = await mysqlPool.getConnection();

    try {
        await con.beginTransaction();

        const r = await trabalho(con);

        if (r && r.desfazer) await con.rollback();
        else await con.commit();

        return r;
    } catch (e) {
        try { await con.rollback(); } catch { /* ignora */ }

        throw e;
    } finally {
        con.release();
    }
}

function diaBR(agora = Date.now()) {
    return Math.floor((agora - BRASILIA_MS) / 86400000);
}

async function creditar(con, userId, valor) {
    if (valor <= 0) return;

    await con.query("INSERT IGNORE INTO usuarios (id, saldo, xp) VALUES (?, 0, 0)", [userId]);
    await con.query("UPDATE usuarios SET saldo = COALESCE(saldo, 0) + ? WHERE id = ?", [valor, userId]);
}

// ---------- sorteio ----------

function sortearUma() {
    const total = Object.values(RARIDADES).reduce((s, r) => s + r.peso, 0);
    let x = crypto.randomInt(0, total);
    let raridade = "comum";

    for (const [chave, r] of Object.entries(RARIDADES)) {
        if (x < r.peso) { raridade = chave; break; }

        x -= r.peso;
    }

    const pool = FIGURINHAS.filter(f => f.raridade === raridade);

    return pool[crypto.randomInt(0, pool.length)];
}

// ---------- bônus de coleção ----------

async function conferirBonus(con, userId) {
    const [linhas] = await con.query("SELECT fig_id FROM figurinhas_cartas WHERE user_id = ? AND qtd > 0", [userId]);
    const tenho = new Set(linhas.map(l => Number(l.fig_id)));
    const ganhos = [];

    const tentar = async (chave, completo, valor, texto) => {
        if (!completo) return;

        const [r] = await con.query("INSERT IGNORE INTO figurinhas_bonus (user_id, chave) VALUES (?, ?)", [userId, chave]);

        if (r.affectedRows) {
            await creditar(con, userId, valor);
            ganhos.push({ chave, valor, texto });
        }
    };

    for (const [chave, c] of Object.entries(COLECOES)) {
        const ids = FIGURINHAS.filter(f => f.colecao === chave).map(f => f.numero);

        await tentar(`col_${chave}`, ids.every(n => tenho.has(n)), c.bonus, `${c.emoji} Coleção **${c.nome}** completa!`);
    }

    await tentar("album", tenho.size >= TOTAL, BONUS_ALBUM, "🏆 **ÁLBUM COMPLETO!**");

    return ganhos;
}

// ---------- ações ----------

async function abrirPacotes(userId, quantidade) {
    const qtd = Math.floor(Number(quantidade));

    if (!Number.isInteger(qtd) || qtd < 1 || qtd > MAX_PACOTES) return { erro: `Escolha de 1 a ${MAX_PACOTES} pacotes.` };

    const custo = qtd * PRECO_PACOTE;

    return comTransacao(async con => {
        await con.query("INSERT IGNORE INTO usuarios (id, saldo, xp) VALUES (?, 0, 0)", [userId]);

        const [d] = await con.query(
            "UPDATE usuarios SET saldo = COALESCE(saldo, 0) - ? WHERE id = ? AND COALESCE(saldo, 0) >= ?", [custo, userId, custo]);

        if (!d.affectedRows) return { desfazer: true, erro: `Saldo insuficiente. ${qtd} pacote${qtd > 1 ? "s" : ""} custa${qtd > 1 ? "m" : ""} ${MOEDA} **${fmt(custo)}**.` };

        const saiu = await entregar(con, userId, qtd * POR_PACOTE);

        return { ok: true, custo, ...saiu };
    });
}

// sorteia n figurinhas e grava. Devolve { sorteadas: [{fig, nova}], bonus }
async function entregar(con, userId, n) {
    const sorteadas = Array.from({ length: n }, sortearUma);
    const [linhas] = await con.query("SELECT fig_id FROM figurinhas_cartas WHERE user_id = ? AND qtd > 0", [userId]);
    const tinha = new Set(linhas.map(l => Number(l.fig_id)));
    const contagem = new Map();

    for (const f of sorteadas) contagem.set(f.numero, (contagem.get(f.numero) || 0) + 1);

    for (const [numero, c] of contagem) {
        await con.query(
            "INSERT INTO figurinhas_cartas (user_id, fig_id, qtd) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE qtd = qtd + VALUES(qtd)",
            [userId, numero, c]);
    }

    const vistas = new Set(tinha);
    const lista = sorteadas.map(fig => {
        const nova = !vistas.has(fig.numero);

        vistas.add(fig.numero);

        return { fig, nova };
    });

    return { sorteadas: lista, bonus: await conferirBonus(con, userId) };
}

async function pacoteDiario(userId, agora = Date.now()) {
    const hoje = diaBR(agora);

    return comTransacao(async con => {
        await con.query("INSERT IGNORE INTO figurinhas_usuarios (user_id) VALUES (?)", [userId]);

        const [r] = await con.query(
            "UPDATE figurinhas_usuarios SET ultimo_dia_gratis = ? WHERE user_id = ? AND ultimo_dia_gratis < ?", [hoje, userId, hoje]);

        if (!r.affectedRows) {
            const volta = Math.floor(((hoje + 1) * 86400000 + BRASILIA_MS) / 1000);

            return { desfazer: true, erro: `Você já pegou o pacote grátis de hoje. Volte <t:${volta}:R>.` };
        }

        return { ok: true, custo: 0, ...(await entregar(con, userId, POR_DIARIA)) };
    });
}

async function meuAlbum(userId) {
    await prepararTabelas();

    const [linhas] = await mysqlPool.query("SELECT fig_id, qtd FROM figurinhas_cartas WHERE user_id = ? AND qtd > 0", [userId]);

    return new Map(linhas.map(l => [Number(l.fig_id), Number(l.qtd)]));
}

async function venderRepetidas(userId, numero = null) {
    if (numero !== null && !achar(numero)) return { erro: "Não existe figurinha com esse número (1 a " + TOTAL + ")." };

    return comTransacao(async con => {
        const [linhas] = await con.query(
            "SELECT fig_id, qtd FROM figurinhas_cartas WHERE user_id = ? AND qtd > 1 FOR UPDATE", [userId]);

        let total = 0;
        let vendidas = 0;

        for (const l of linhas) {
            const f = achar(l.fig_id);

            if (!f || (numero !== null && f.numero !== Number(numero))) continue;

            const extra = Number(l.qtd) - 1;

            await con.query("UPDATE figurinhas_cartas SET qtd = 1 WHERE user_id = ? AND fig_id = ?", [userId, f.numero]);

            total += extra * RARIDADES[f.raridade].venda;
            vendidas += extra;
        }

        if (!vendidas) return { desfazer: true, erro: "Você não tem figurinhas repetidas para vender." };

        await creditar(con, userId, total);

        return { ok: true, total, vendidas };
    });
}

async function ranking(limite = 10) {
    await prepararTabelas();

    const [linhas] = await mysqlPool.query(
        "SELECT user_id, COUNT(*) AS c FROM figurinhas_cartas WHERE qtd > 0 GROUP BY user_id ORDER BY c DESC LIMIT ?", [limite]);

    return linhas.map(l => ({ id: l.user_id, total: Number(l.c) }));
}

// troca: quem propõe dá `minha` e recebe `dela`
async function executarTroca(ofertante, alvo, minha, dela) {
    if (ofertante === alvo) return { erro: "Você não pode trocar com você mesmo." };
    if (!achar(minha) || !achar(dela)) return { erro: "Figurinha inválida." };

    return comTransacao(async con => {
        // trava sempre na mesma ordem para não travar dois trocadores ao mesmo tempo
        const ordem = [[ofertante, minha], [alvo, dela]].sort((a, b) => (a[0] < b[0] ? -1 : 1));
        const tem = {};

        for (const [u, n] of ordem) {
            const [l] = await con.query("SELECT qtd FROM figurinhas_cartas WHERE user_id = ? AND fig_id = ? FOR UPDATE", [u, n]);

            tem[u] = Number(l[0]?.qtd || 0);
        }

        if (tem[ofertante] < 1) return { desfazer: true, erro: "Quem propôs a troca não tem mais essa figurinha." };
        if (tem[alvo] < 1) return { desfazer: true, erro: "Você não tem a figurinha pedida." };

        await con.query("UPDATE figurinhas_cartas SET qtd = qtd - 1 WHERE user_id = ? AND fig_id = ?", [ofertante, minha]);
        await con.query("UPDATE figurinhas_cartas SET qtd = qtd - 1 WHERE user_id = ? AND fig_id = ?", [alvo, dela]);

        await con.query(
            "INSERT INTO figurinhas_cartas (user_id, fig_id, qtd) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE qtd = qtd + 1", [ofertante, dela]);
        await con.query(
            "INSERT INTO figurinhas_cartas (user_id, fig_id, qtd) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE qtd = qtd + 1", [alvo, minha]);

        return {
            ok: true,
            bonusOfertante: await conferirBonus(con, ofertante),
            bonusAlvo: await conferirBonus(con, alvo)
        };
    });
}

// ---------- mensagens ----------

function mensagemDePacote(r, nome, titulo) {
    const linhas = r.sorteadas.map(({ fig, nova }) => `${linhaDe(fig)} — ${nova ? "✨ **NOVA!**" : "repetida"}`);
    const melhor = r.sorteadas.reduce((m, { fig }) => (RARIDADES[fig.raridade].peso < RARIDADES[m.raridade].peso ? fig : m), r.sorteadas[0].fig);
    const novas = r.sorteadas.filter(s => s.nova).length;

    let descricao = linhas.join("\n");

    if (descricao.length > 3500) descricao = descricao.slice(0, 3500) + "\n…";

    descricao += `\n\n**${novas}** nova${novas === 1 ? "" : "s"} • ${r.sorteadas.length - novas} repetida${r.sorteadas.length - novas === 1 ? "" : "s"}`;

    if (r.custo) descricao += ` • gastou ${MOEDA} ${fmt(r.custo)}`;

    for (const b of r.bonus) descricao += `\n\n🎉 ${b.texto} Bônus de ${MOEDA} **${fmt(b.valor)}**!`;

    return {
        embeds: [new EmbedBuilder().setColor(RARIDADES[melhor.raridade].cor).setTitle(`${titulo} — ${nome}`).setDescription(descricao)
            .setFooter({ text: "Veja seu álbum com /figurinhas album" })],
        allowedMentions: sem
    };
}

async function mensagemDoAlbum(user, colecao = null) {
    const meu = await meuAlbum(user.id);

    if (colecao && COLECOES[colecao]) {
        const c = COLECOES[colecao];
        const figs = FIGURINHAS.filter(f => f.colecao === colecao);
        const feitas = figs.filter(f => meu.has(f.numero)).length;

        const linhas = figs.map(f => meu.has(f.numero)
            ? `\`#${num2(f.numero)}\` ${f.emoji} **${f.nome}** ${RARIDADES[f.raridade].emoji}${meu.get(f.numero) > 1 ? ` ×${meu.get(f.numero)}` : ""}`
            : `\`#${num2(f.numero)}\` 🔒 ???  ${RARIDADES[f.raridade].emoji}`);

        return {
            embeds: [new EmbedBuilder().setColor(0xE67E22).setTitle(`${c.emoji} ${c.nome} — ${user.username}`)
                .setDescription(linhas.join("\n") + `\n\n**${feitas}/${figs.length}** • bônus ao completar: ${MOEDA} ${fmt(c.bonus)}`)],
            allowedMentions: sem
        };
    }

    const resumo = Object.entries(COLECOES).map(([k, c]) => {
        const figs = FIGURINHAS.filter(f => f.colecao === k);
        const feitas = figs.filter(f => meu.has(f.numero)).length;

        return `${c.emoji} **${c.nome}** — ${feitas}/${figs.length}${feitas === figs.length ? " ✅" : ""}`;
    });

    const repetidas = [...meu.values()].reduce((s, q) => s + Math.max(0, q - 1), 0);

    return {
        embeds: [new EmbedBuilder().setColor(0xE67E22).setTitle(`🃏 Álbum de ${user.username}`)
            .setDescription(
                `${resumo.join("\n")}\n\n📒 **${meu.size}/${TOTAL}** figurinhas • 🔁 ${repetidas} repetida${repetidas === 1 ? "" : "s"}\n` +
                `🏆 Álbum completo: ${MOEDA} **${fmt(BONUS_ALBUM)}** de bônus\n\n` +
                "Veja uma coleção com `/figurinhas album colecao:...`")],
        allowedMentions: sem
    };
}

function mensagemDeFigurinha(f, qtd) {
    const r = RARIDADES[f.raridade];

    return {
        embeds: [new EmbedBuilder().setColor(r.cor).setTitle(`${f.emoji} ${f.nome}`)
            .setDescription(
                `# ${f.emoji}\n**#${num2(f.numero)}** • ${COLECOES[f.colecao].emoji} ${COLECOES[f.colecao].nome}\n` +
                `${r.emoji} ${r.nome} • vale ${MOEDA} ${fmt(r.venda)} na venda\n` +
                (qtd === null ? "" : qtd > 0 ? `\nVocê tem **${qtd}**.` : "\nVocê ainda não tem essa.")) ],
        allowedMentions: sem
    };
}

async function mensagemDoRanking() {
    const lista = await ranking(10);

    if (!lista.length) return { erro: "Ninguém começou o álbum ainda. Abra um pacote com `/figurinhas pacote`." };

    const medalha = ["🥇", "🥈", "🥉"];

    return {
        embeds: [new EmbedBuilder().setColor(0xF1C40F).setTitle("🏅 Ranking do álbum")
            .setDescription(lista.map((l, i) => `${medalha[i] || `**${i + 1}.**`} <@${l.id}> — **${l.total}/${TOTAL}**`).join("\n"))],
        allowedMentions: sem
    };
}

function mensagemDeTroca(ofertante, alvo, minha, dela, agora = Date.now()) {
    const a = achar(minha), b = achar(dela);

    return {
        content: `🔁 <@${alvo}>, **<@${ofertante}>** quer trocar figurinhas com você!\n` +
            `Ele dá: ${linhaDe(a)}\nVocê dá: ${linhaDe(b)}\n\n⏰ A proposta vale por 10 minutos.`,
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`fg:t:${ofertante}:${alvo}:${minha}:${dela}:${agora}`).setLabel("Aceitar").setEmoji("✅").setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`fg:n:${ofertante}:${alvo}:${minha}:${dela}:${agora}`).setLabel("Recusar").setEmoji("✖️").setStyle(ButtonStyle.Danger)
        )],
        allowedMentions: { users: [ofertante, alvo] }
    };
}

async function proporTroca(user, alvo, minha, dela) {
    if (!alvo || alvo.bot) return { erro: "Escolha uma pessoa (não vale bot)." };
    if (alvo.id === user.id) return { erro: "Você não pode trocar com você mesmo." };
    if (!achar(minha) || !achar(dela)) return { erro: `Use números de 1 a ${TOTAL} (veja no álbum).` };
    if (Number(minha) === Number(dela)) return { erro: "As duas figurinhas são a mesma." };

    const meu = await meuAlbum(user.id);

    if (!meu.get(Number(minha))) return { erro: "Você não tem a figurinha que está oferecendo." };

    return mensagemDeTroca(user.id, alvo.id, Number(minha), Number(dela));
}

// ---------- botões ----------

const trocasFeitas = new Set();

async function tratarInteracao(interaction) {
    const id = interaction.customId;

    if (typeof id !== "string" || !id.startsWith("fg:") || !interaction.isButton?.()) return;

    const [, acao, ofertante, alvo, minha, dela, quando] = id.split(":");
    const privado = texto => interaction.reply({ content: texto, flags: MessageFlags.Ephemeral, allowedMentions: sem }).catch(() => { });

    if (acao === "n") {
        if (![ofertante, alvo].includes(interaction.user.id)) return privado("Essa proposta não é sua.");

        return interaction.update({ content: `✖️ Troca cancelada por <@${interaction.user.id}>.`, components: [], allowedMentions: sem });
    }

    if (acao !== "t") return;
    if (interaction.user.id !== alvo) return privado("Só quem recebeu a proposta pode aceitar.");

    if (Date.now() - Number(quando) > VALIDADE_TROCA) {
        return interaction.update({ content: "⌛ Essa proposta de troca expirou.", components: [], allowedMentions: sem });
    }

    const chave = interaction.message?.id || id;

    if (trocasFeitas.has(chave)) return privado("Essa troca já foi processada.");

    trocasFeitas.add(chave);

    try {
        const r = await executarTroca(ofertante, alvo, Number(minha), Number(dela));

        if (r.erro) {
            trocasFeitas.delete(chave);

            return interaction.update({ content: `⚠️ ${r.erro}`, components: [], allowedMentions: sem });
        }

        let texto = `✅ Troca feita! <@${ofertante}> recebeu ${linhaDe(achar(dela))} e <@${alvo}> recebeu ${linhaDe(achar(minha))}.`;

        for (const b of [...r.bonusOfertante.map(x => [ofertante, x]), ...r.bonusAlvo.map(x => [alvo, x])]) {
            texto += `\n🎉 <@${b[0]}>: ${b[1].texto} Bônus de ${MOEDA} **${fmt(b[1].valor)}**!`;
        }

        return interaction.update({ content: texto, components: [], allowedMentions: sem });
    } catch (e) {
        trocasFeitas.delete(chave);

        throw e;
    }
}

const clientesOuvindo = new WeakSet();

function iniciar(client) {
    if (!client || typeof client.on !== "function" || clientesOuvindo.has(client)) return;

    clientesOuvindo.add(client);

    client.on("interactionCreate", interaction => {
        tratarInteracao(interaction).catch(e => console.error("❌ Erro nas figurinhas:", e));
    });
}

module.exports = {
    RARIDADES, COLECOES, FIGURINHAS, TOTAL, PRECO_PACOTE, POR_PACOTE, POR_DIARIA, MAX_PACOTES,
    iniciar, abrirPacotes, pacoteDiario, venderRepetidas, proporTroca, ranking,
    mensagemDePacote, mensagemDoAlbum, mensagemDeFigurinha, mensagemDoRanking,
    achar, meuAlbum, diaBR,
    _teste: { sortearUma, executarTroca, conferirBonus, tratarInteracao, mensagemDeTroca }
};
