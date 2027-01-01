// =====================================================
// 🎟️ RIFAS
// =====================================================
// O admin cria a rifa no painel. Os membros compram bilhetes com as moedas do bot (botões
// na mensagem) e, na data marcada, o bot sorteia sozinho e paga o prêmio.
// Todo movimento de moedas acontece dentro de uma transação, com a rifa travada.

const crypto = require("crypto");
const { ChannelType, MessageFlags } = require("discord.js");

const { mysqlPool } = require("./database/database.js");
const emojis = require("./emojis.js");

const MOEDA = emojis.moedas || "🪙";

const LIM = {
    nome: 100,
    descricao: 1000,
    preco: 100000,
    premio: 1000000,
    bilhetes: 100000,
    porPessoa: 1000,
    abertas: 20,
    guardadas: 30
};

const MIN_DURACAO_MS = 60 * 1000;
const MAX_DURACAO_MS = 90 * 24 * 60 * 60 * 1000;

const PACOTES = [1, 5, 10];

let tabelasProntas = null;

function prepararTabelas() {
    if (!tabelasProntas) {
        tabelasProntas = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS rifas (
                id INT AUTO_INCREMENT PRIMARY KEY,
                guild_id VARCHAR(30) NOT NULL,
                nome VARCHAR(100) NOT NULL,
                descricao VARCHAR(1000) NULL,
                canal_id VARCHAR(30) NULL,
                mensagem_id VARCHAR(30) NULL,
                preco INT NOT NULL,
                premio_base BIGINT NOT NULL DEFAULT 0,
                pct_vendas INT NOT NULL DEFAULT 0,
                max_bilhetes INT NOT NULL,
                max_por_pessoa INT NOT NULL,
                termina_em BIGINT NOT NULL,
                status VARCHAR(12) NOT NULL DEFAULT 'aberta',
                ganhador_id VARCHAR(30) NULL,
                premio_final BIGINT NULL,
                criado_por VARCHAR(30) NULL,
                criado_em BIGINT NOT NULL,
                INDEX idx_guild (guild_id),
                INDEX idx_status (status, termina_em)
            )
        `).then(() => mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS rifas_bilhetes (
                rifa_id INT NOT NULL,
                user_id VARCHAR(30) NOT NULL,
                qtd INT NOT NULL,
                PRIMARY KEY (rifa_id, user_id)
            )
        `)).catch(erro => {
            tabelasProntas = null;
            throw erro;
        });
    }

    return tabelasProntas;
}

function formatar(n) {
    return Number(n).toLocaleString("pt-BR");
}

function ehTexto(canal) {
    return canal?.type === ChannelType.GuildText || canal?.type === ChannelType.GuildAnnouncement;
}

async function comTransacao(trabalho) {
    await prepararTabelas();

    const conexao = await mysqlPool.getConnection();

    try {
        await conexao.beginTransaction();

        const r = await trabalho(conexao);

        if (r && r.desfazer) {
            await conexao.rollback();
        } else {
            await conexao.commit();
        }

        return r;
    } catch (e) {
        try { await conexao.rollback(); } catch { /* ignora */ }

        throw e;
    } finally {
        conexao.release();
    }
}

function premioAtual(r, vendidos) {
    return Number(r.premio_base) + Math.floor((Number(vendidos) * Number(r.preco) * Number(r.pct_vendas)) / 100);
}

// ---------- mensagem no canal ----------

function montarMensagem(r, vendidos, resultado = null) {
    const ts = Math.floor(Number(r.termina_em) / 1000);
    const aberta = r.status === "aberta";

    const campos = [
        { name: "🏆 Prêmio", value: `${MOEDA} **${formatar(premioAtual(r, vendidos))}**${Number(r.pct_vendas) > 0 ? `\n(sobe com as vendas: +${r.pct_vendas}% do valor dos bilhetes)` : ""}`, inline: true },
        { name: "🎟️ Bilhete", value: `${MOEDA} **${formatar(r.preco)}**`, inline: true },
        { name: "📦 Vendidos", value: `**${formatar(vendidos)}** / ${formatar(r.max_bilhetes)}`, inline: true }
    ];

    const embed = {
        title: `🎟️ ${r.nome}`,
        description: [r.descricao || "", aberta ? `⏰ Sorteio <t:${ts}:R> (<t:${ts}:f>)\nLimite de **${r.max_por_pessoa}** bilhete(s) por pessoa.` : ""].filter(Boolean).join("\n\n"),
        color: aberta ? 0xF1C40F : r.status === "cancelada" ? 0x95A5A6 : 0x2ECC71,
        fields: campos
    };

    if (!aberta) {
        if (r.status === "cancelada") {
            embed.footer = { text: "Rifa cancelada. Os bilhetes foram devolvidos." };
        } else if (r.ganhador_id) {
            embed.fields.push({ name: "🎉 Ganhador", value: `<@${r.ganhador_id}> levou ${MOEDA} **${formatar(r.premio_final || 0)}**!` });
        } else {
            embed.footer = { text: "Encerrada sem participantes." };
        }
    }

    return {
        embeds: [embed],
        components: aberta ? [{
            type: 1,
            components: [
                ...PACOTES.map(n => ({ type: 2, style: 3, label: `Comprar ${n}`, emoji: { name: "🎟️" }, custom_id: `rf:c:${r.id}:${n}` })),
                { type: 2, style: 2, label: "Meus bilhetes", custom_id: `rf:m:${r.id}` }
            ]
        }] : []
    };
}

const editando = new Map();

async function buscarMensagem(client, r) {
    if (!r.canal_id || !r.mensagem_id) return null;

    const canal = await client.channels.fetch(r.canal_id).catch(() => null);

    if (!canal?.isTextBased?.()) return null;

    return canal.messages.fetch(r.mensagem_id).catch(() => null);
}

async function atualizarMensagem(client, rifaId) {
    const [linhas] = await mysqlPool.query("SELECT * FROM rifas WHERE id = ?", [rifaId]);
    const r = linhas[0];

    if (!r) return;

    const [[{ vendidos }]] = await mysqlPool.query("SELECT COALESCE(SUM(qtd), 0) AS vendidos FROM rifas_bilhetes WHERE rifa_id = ?", [rifaId]);
    const m = await buscarMensagem(client, r);

    if (m) await m.edit(montarMensagem(r, Number(vendidos))).catch(() => { });
}

// Atualiza a mensagem no máximo a cada 5 s por rifa (muita gente comprando de uma vez)
function pedirAtualizacao(client, rifaId) {
    const e = editando.get(rifaId);

    if (e?.timer) return;

    const espera = Math.max(0, 5000 - (Date.now() - (e?.ultima || 0)));

    const timer = setTimeout(() => {
        editando.set(rifaId, { ultima: Date.now(), timer: null });
        atualizarMensagem(client, rifaId).catch(() => { });
    }, espera);

    timer.unref?.();
    editando.set(rifaId, { ultima: e?.ultima || 0, timer });
}

// ---------- compra ----------

async function comprar(client, rifaId, userId, guildId, quantidade) {
    const qtd = Math.floor(Number(quantidade));

    if (!Number.isInteger(qtd) || qtd < 1) return { erro: "Quantidade inválida." };

    const r = await comTransacao(async con => {
        const [linhas] = await con.query("SELECT * FROM rifas WHERE id = ? AND guild_id = ? FOR UPDATE", [rifaId, guildId]);
        const rifa = linhas[0];

        if (!rifa) return { desfazer: true, erro: "Essa rifa não existe mais." };
        if (rifa.status !== "aberta" || Number(rifa.termina_em) <= Date.now()) return { desfazer: true, erro: "Essa rifa já foi encerrada." };

        const [[{ vendidos }]] = await con.query("SELECT COALESCE(SUM(qtd), 0) AS vendidos FROM rifas_bilhetes WHERE rifa_id = ?", [rifa.id]);
        const [minhas] = await con.query("SELECT qtd FROM rifas_bilhetes WHERE rifa_id = ? AND user_id = ?", [rifa.id, userId]);
        const meus = Number(minhas[0]?.qtd || 0);

        if (Number(vendidos) + qtd > rifa.max_bilhetes) {
            const resta = Math.max(0, rifa.max_bilhetes - Number(vendidos));

            return { desfazer: true, erro: resta ? `Só restam **${resta}** bilhete(s).` : "Os bilhetes dessa rifa esgotaram." };
        }

        if (meus + qtd > rifa.max_por_pessoa) {
            return { desfazer: true, erro: `O limite é **${rifa.max_por_pessoa}** bilhete(s) por pessoa (você já tem ${meus}).` };
        }

        const custo = qtd * Number(rifa.preco);

        await con.query("INSERT IGNORE INTO usuarios (id, saldo, xp) VALUES (?, 0, 0)", [userId]);

        const [debito] = await con.query(
            "UPDATE usuarios SET saldo = COALESCE(saldo, 0) - ? WHERE id = ? AND COALESCE(saldo, 0) >= ?",
            [custo, userId, custo]
        );

        if (!debito.affectedRows) return { desfazer: true, erro: `Saldo insuficiente. Você precisa de ${MOEDA} **${formatar(custo)}**.` };

        await con.query(
            "INSERT INTO rifas_bilhetes (rifa_id, user_id, qtd) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE qtd = qtd + VALUES(qtd)",
            [rifa.id, userId, qtd]
        );

        return { ok: true, custo, meus: meus + qtd, total: Number(vendidos) + qtd, rifa };
    });

    if (r.erro) return { erro: r.erro };

    pedirAtualizacao(client, Number(rifaId));

    return r;
}

// ---------- sorteio / cancelamento ----------

function sortearPonderado(participantes) {
    const total = participantes.reduce((s, p) => s + Number(p.qtd), 0);
    let n = crypto.randomInt(total);

    for (const p of participantes) {
        if (n < Number(p.qtd)) return p.user_id;

        n -= Number(p.qtd);
    }

    return participantes[participantes.length - 1].user_id;
}

async function finalizar(client, rifaId) {
    const r = await comTransacao(async con => {
        const [linhas] = await con.query("SELECT * FROM rifas WHERE id = ? FOR UPDATE", [rifaId]);
        const rifa = linhas[0];

        if (!rifa || rifa.status !== "aberta") return { desfazer: true, jaFeita: true };

        const [part] = await con.query("SELECT user_id, qtd FROM rifas_bilhetes WHERE rifa_id = ?", [rifa.id]);
        const vendidos = part.reduce((s, p) => s + Number(p.qtd), 0);

        if (!part.length) {
            await con.query("UPDATE rifas SET status = 'encerrada', ganhador_id = NULL, premio_final = 0 WHERE id = ?", [rifa.id]);

            return { ok: true, rifa: { ...rifa, status: "encerrada", ganhador_id: null, premio_final: 0 }, vendidos };
        }

        const ganhador = sortearPonderado(part);
        const premio = premioAtual(rifa, vendidos);

        await con.query("INSERT IGNORE INTO usuarios (id, saldo, xp) VALUES (?, 0, 0)", [ganhador]);
        await con.query("UPDATE usuarios SET saldo = COALESCE(saldo, 0) + ? WHERE id = ?", [premio, ganhador]);
        await con.query("UPDATE rifas SET status = 'encerrada', ganhador_id = ?, premio_final = ? WHERE id = ?", [ganhador, premio, rifa.id]);

        return { ok: true, rifa: { ...rifa, status: "encerrada", ganhador_id: ganhador, premio_final: premio }, vendidos, participantes: part.length };
    });

    if (!r.ok) return r;

    const e = editando.get(Number(rifaId));

    if (e?.timer) clearTimeout(e.timer);

    editando.delete(Number(rifaId));

    const m = await buscarMensagem(client, r.rifa);

    if (m) await m.edit(montarMensagem(r.rifa, r.vendidos)).catch(() => { });

    const canal = await client.channels.fetch(r.rifa.canal_id).catch(() => null);

    if (canal?.isTextBased?.()) {
        const texto = r.rifa.ganhador_id
            ? `🎉 A rifa **${r.rifa.nome}** acabou! <@${r.rifa.ganhador_id}> ganhou ${MOEDA} **${formatar(r.rifa.premio_final)}**! Parabéns! 🎊`
            : `😕 A rifa **${r.rifa.nome}** acabou sem nenhum bilhete vendido.`;

        await canal.send({ content: texto, allowedMentions: { users: r.rifa.ganhador_id ? [r.rifa.ganhador_id] : [] } }).catch(() => { });
    }

    return r;
}

async function cancelar(client, guild, rifaId) {
    const r = await comTransacao(async con => {
        const [linhas] = await con.query("SELECT * FROM rifas WHERE id = ? AND guild_id = ? FOR UPDATE", [rifaId, guild.id]);
        const rifa = linhas[0];

        if (!rifa) return { desfazer: true, erro: "Rifa não encontrada." };
        if (rifa.status !== "aberta") return { desfazer: true, erro: "Essa rifa já terminou." };

        const [part] = await con.query("SELECT user_id, qtd FROM rifas_bilhetes WHERE rifa_id = ?", [rifa.id]);

        for (const p of part) {
            await con.query("UPDATE usuarios SET saldo = COALESCE(saldo, 0) + ? WHERE id = ?", [Number(p.qtd) * Number(rifa.preco), p.user_id]);
        }

        await con.query("UPDATE rifas SET status = 'cancelada' WHERE id = ?", [rifa.id]);

        return { ok: true, rifa: { ...rifa, status: "cancelada" }, vendidos: part.reduce((s, p) => s + Number(p.qtd), 0), devolvidos: part.length };
    });

    if (!r.ok) return r;

    const e = editando.get(Number(rifaId));

    if (e?.timer) clearTimeout(e.timer);

    editando.delete(Number(rifaId));

    const m = await buscarMensagem(client, r.rifa);

    if (m) await m.edit(montarMensagem(r.rifa, r.vendidos)).catch(() => { });

    return r;
}

// ---------- painel ----------

async function nomeDe(client, id) {
    if (!id) return null;

    const u = client.users?.cache?.get(id) || await client.users?.fetch?.(id).catch(() => null);

    return u?.username || null;
}

async function ler(client, guild) {
    await prepararTabelas();

    const [linhas] = await mysqlPool.query(
        `SELECT r.*,
            COALESCE((SELECT SUM(b.qtd) FROM rifas_bilhetes b WHERE b.rifa_id = r.id), 0) AS vendidos,
            (SELECT COUNT(*) FROM rifas_bilhetes b WHERE b.rifa_id = r.id) AS participantes
         FROM rifas r WHERE r.guild_id = ? ORDER BY r.id DESC LIMIT ?`,
        [guild.id, LIM.guardadas]
    );

    const rifas = [];

    for (const l of linhas) {
        rifas.push({
            id: String(l.id),
            nome: l.nome,
            descricao: l.descricao || "",
            canal_id: l.canal_id,
            preco: Number(l.preco),
            premio_base: Number(l.premio_base),
            pct_vendas: Number(l.pct_vendas),
            max_bilhetes: Number(l.max_bilhetes),
            max_por_pessoa: Number(l.max_por_pessoa),
            termina_em: Number(l.termina_em),
            status: l.status,
            vendidos: Number(l.vendidos),
            participantes: Number(l.participantes),
            premio_atual: l.status === "encerrada" ? Number(l.premio_final || 0) : premioAtual(l, l.vendidos),
            ganhador_id: l.ganhador_id || null,
            ganhador_nome: await nomeDe(client, l.ganhador_id),
            link: l.canal_id && l.mensagem_id ? `https://discord.com/channels/${l.guild_id}/${l.canal_id}/${l.mensagem_id}` : null
        });
    }

    return {
        limites: LIM,
        rifas,
        canais: [...guild.channels.cache.values()]
            .filter(ehTexto)
            .sort((a, b) => a.rawPosition - b.rawPosition)
            .map(c => ({ id: c.id, nome: c.name }))
    };
}

function inteiro(v, nome, min, max) {
    const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,12}$/.test(v.trim()) ? Number(v) : NaN;

    if (!Number.isInteger(n) || n < min || n > max) return { erro: `"${nome}" precisa ser um número inteiro de ${formatar(min)} a ${formatar(max)}.` };

    return { v: n };
}

function validar(guild, corpo, agora = Date.now()) {
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return { erro: "Dados inválidos." };

    for (const k of Object.keys(corpo)) {
        if (!["nome", "descricao", "canal_id", "preco", "premio_base", "pct_vendas", "max_bilhetes", "max_por_pessoa", "termina_em"].includes(k)) {
            return { erro: `Opção desconhecida: ${String(k).slice(0, 40)}` };
        }
    }

    const nome = typeof corpo.nome === "string" ? corpo.nome.trim() : "";

    if (!nome) return { erro: "Dê um nome para a rifa." };
    if (nome.length > LIM.nome) return { erro: `O nome passou de ${LIM.nome} caracteres.` };

    const descricao = typeof corpo.descricao === "string" ? corpo.descricao.trim() : "";

    if (descricao.length > LIM.descricao) return { erro: `A descrição passou de ${LIM.descricao} caracteres.` };

    if (typeof corpo.canal_id !== "string" || !ehTexto(guild.channels.cache.get(corpo.canal_id))) return { erro: "Escolha um canal de texto válido." };

    const num = {};

    for (const [k, bonito, min, max] of [
        ["preco", "Preço do bilhete", 1, LIM.preco],
        ["premio_base", "Prêmio", 0, LIM.premio],
        ["pct_vendas", "% das vendas no prêmio", 0, 100],
        ["max_bilhetes", "Total de bilhetes", 1, LIM.bilhetes],
        ["max_por_pessoa", "Bilhetes por pessoa", 1, LIM.porPessoa]
    ]) {
        const r = inteiro(corpo[k], bonito, min, max);

        if (r.erro) return r;

        num[k] = r.v;
    }

    if (num.max_por_pessoa > num.max_bilhetes) return { erro: "Bilhetes por pessoa não pode ser maior que o total de bilhetes." };
    if (num.premio_base === 0 && num.pct_vendas === 0) return { erro: "Defina um prêmio (fixo, em % das vendas, ou os dois)." };

    const fim = Number(corpo.termina_em);

    if (!Number.isFinite(fim) || fim < agora + MIN_DURACAO_MS) return { erro: "A data do sorteio precisa ser pelo menos 1 minuto no futuro." };
    if (fim > agora + MAX_DURACAO_MS) return { erro: "A data do sorteio pode ser no máximo daqui a 90 dias." };

    return { nome, descricao, canalId: corpo.canal_id, ...num, termina_em: Math.floor(fim) };
}

async function criar(client, guild, corpo, usuarioId) {
    const v = validar(guild, corpo);

    if (v.erro) return v;

    await prepararTabelas();

    const [[{ abertas }]] = await mysqlPool.query(
        "SELECT COUNT(*) AS abertas FROM rifas WHERE guild_id = ? AND status = 'aberta'",
        [guild.id]
    );

    if (Number(abertas) >= LIM.abertas) return { erro: `Já existem ${LIM.abertas} rifas abertas. Cancele ou espere alguma terminar.` };

    const canal = await guild.channels.fetch(v.canalId).catch(() => null);

    if (!ehTexto(canal)) return { erro: "O canal escolhido não existe ou não é um canal de texto." };

    const agora = Date.now();

    const [ins] = await mysqlPool.query(
        `INSERT INTO rifas (guild_id, nome, descricao, canal_id, preco, premio_base, pct_vendas, max_bilhetes, max_por_pessoa, termina_em, status, criado_por, criado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aberta', ?, ?)`,
        [guild.id, v.nome, v.descricao || null, v.canalId, v.preco, v.premio_base, v.pct_vendas, v.max_bilhetes, v.max_por_pessoa, v.termina_em, usuarioId || null, agora]
    );

    const id = ins.insertId;
    const rifa = { id, guild_id: guild.id, nome: v.nome, descricao: v.descricao, preco: v.preco, premio_base: v.premio_base, pct_vendas: v.pct_vendas, max_bilhetes: v.max_bilhetes, max_por_pessoa: v.max_por_pessoa, termina_em: v.termina_em, status: "aberta" };

    try {
        const msg = await canal.send(montarMensagem(rifa, 0));

        await mysqlPool.query("UPDATE rifas SET mensagem_id = ? WHERE id = ?", [msg.id, id]);
    } catch (e) {
        await mysqlPool.query("DELETE FROM rifas WHERE id = ?", [id]).catch(() => { });
        console.error("❌ Rifa ao enviar:", e?.message || e);

        return { erro: "Não consegui enviar a mensagem. Confira se o bot pode ver, enviar mensagens e inserir links nesse canal." };
    }

    return { ok: true, id: String(id) };
}

async function sortearAgora(client, guild, rifaId) {
    if (!/^\d{1,12}$/.test(String(rifaId))) return { erro: "Rifa não encontrada." };

    await prepararTabelas();

    const [linhas] = await mysqlPool.query("SELECT id, status FROM rifas WHERE id = ? AND guild_id = ?", [rifaId, guild.id]);

    if (!linhas[0]) return { erro: "Rifa não encontrada." };
    if (linhas[0].status !== "aberta") return { erro: "Essa rifa já terminou." };

    const r = await finalizar(client, Number(rifaId));

    return r.ok ? { ok: true, ganhador_id: r.rifa.ganhador_id } : { erro: "Essa rifa já terminou." };
}

async function cancelarDoPainel(client, guild, rifaId) {
    if (!/^\d{1,12}$/.test(String(rifaId))) return { erro: "Rifa não encontrada." };

    const r = await cancelar(client, guild, Number(rifaId));

    return r.ok ? { ok: true, devolvidos: r.devolvidos } : r;
}

async function excluir(client, guild, rifaId) {
    if (!/^\d{1,12}$/.test(String(rifaId))) return { erro: "Rifa não encontrada." };

    await prepararTabelas();

    const [linhas] = await mysqlPool.query("SELECT * FROM rifas WHERE id = ? AND guild_id = ?", [rifaId, guild.id]);
    const r = linhas[0];

    if (!r) return { erro: "Rifa não encontrada." };
    if (r.status === "aberta") return { erro: "Cancele a rifa antes de apagar (os bilhetes serão devolvidos)." };

    const m = await buscarMensagem(client, r);

    if (m) await m.delete().catch(() => { });

    await mysqlPool.query("DELETE FROM rifas_bilhetes WHERE rifa_id = ?", [r.id]);
    await mysqlPool.query("DELETE FROM rifas WHERE id = ? AND guild_id = ?", [r.id, guild.id]);

    return { ok: true };
}

// ---------- botões no Discord ----------

async function tratarBotao(client, interaction) {
    if (
        !interaction.isButton?.() ||
        typeof interaction.customId !== "string" ||
        !interaction.customId.startsWith("rf:")
    ) {
        return;
    }

    const [, acao, id, n] = interaction.customId.split(":");

    const privado = texto => interaction.reply({ content: texto, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } }).catch(() => { });

    if (!/^\d{1,12}$/.test(id || "") || !interaction.guildId) return privado("Essa rifa não está mais disponível.");

    if (acao === "c") {
        const qtd = Number(n);

        if (!PACOTES.includes(qtd)) return privado("Opção inválida.");

        const r = await comprar(client, id, interaction.user.id, interaction.guildId, qtd);

        if (r.erro) return privado(`${emojis.erro || "❌"} ${r.erro}`);

        return privado(`🎟️ Você comprou **${qtd}** bilhete(s) por ${MOEDA} **${formatar(r.custo)}**! Agora você tem **${r.meus}** bilhete(s) nessa rifa. Boa sorte! 🍀`);
    }

    if (acao === "m") {
        await prepararTabelas();

        const [rifas] = await mysqlPool.query("SELECT * FROM rifas WHERE id = ? AND guild_id = ?", [id, interaction.guildId]);

        if (!rifas[0]) return privado("Essa rifa não está mais disponível.");

        const [meus] = await mysqlPool.query("SELECT qtd FROM rifas_bilhetes WHERE rifa_id = ? AND user_id = ?", [id, interaction.user.id]);
        const [[{ vendidos }]] = await mysqlPool.query("SELECT COALESCE(SUM(qtd), 0) AS vendidos FROM rifas_bilhetes WHERE rifa_id = ?", [id]);
        const q = Number(meus[0]?.qtd || 0);

        if (!q) return privado("Você ainda não tem bilhetes nessa rifa.");

        const chance = Number(vendidos) ? ((q / Number(vendidos)) * 100).toFixed(1).replace(".", ",") : "0";

        return privado(`🎟️ Você tem **${q}** bilhete(s) de ${formatar(vendidos)} vendidos. Chance de ganhar agora: **${chance}%**.`);
    }
}

// ---------- verificação periódica ----------

let verificando = false;

async function verificar(client) {
    if (verificando) return;

    verificando = true;

    try {
        await prepararTabelas();

        const [prontas] = await mysqlPool.query(
            "SELECT id FROM rifas WHERE status = 'aberta' AND termina_em <= ? ORDER BY termina_em LIMIT 20",
            [Date.now()]
        );

        for (const p of prontas) {
            try {
                await finalizar(client, p.id);
            } catch (e) {
                console.error(`❌ Rifa ${p.id} ao sortear:`, e?.message || e);
            }
        }
    } catch (e) {
        console.error("❌ Verificação das rifas:", e?.message || e);
    } finally {
        verificando = false;
    }
}

const clientesOuvindo = new WeakSet();

function iniciar(client) {
    if (!client || typeof client.on !== "function" || clientesOuvindo.has(client)) return;

    clientesOuvindo.add(client);

    client.on("interactionCreate", interaction => {
        tratarBotao(client, interaction).catch(e => console.error("❌ Erro nos botões da rifa:", e));
    });

    setTimeout(() => verificar(client), 20 * 1000).unref?.();
    setInterval(() => verificar(client), 30 * 1000).unref?.();
}

module.exports = {
    iniciar,
    ler,
    criar,
    sortearAgora,
    cancelarDoPainel,
    excluir,
    _teste: { validar, comprar, finalizar, cancelar, verificar, montarMensagem, premioAtual, sortearPonderado, tratarBotao }
};
