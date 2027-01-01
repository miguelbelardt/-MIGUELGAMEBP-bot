// =====================================================
// 🎟️ RIFAS GLOBAIS (diária, semanal, mensal e anual)
// =====================================================
// Valem para todos os servidores (as moedas do bot já são globais).
// - O bilhete custa moedas; o 1º bilhete do dia vem grátis ao resgatar o Daily (rifa diária).
// - O prêmio começa no valor mínimo e cresce com os bilhetes COMPRADOS até o teto.
// - Cada rifa termina à meia-noite de Brasília (diária), na virada da semana (segunda),
//   do mês ou do ano, e a seguinte já começa sozinha.
// Todo movimento de moedas acontece dentro de uma transação, com a rifa travada.

const crypto = require("crypto");
const { ChannelType, MessageFlags } = require("discord.js");

const { mysqlPool } = require("./database/database.js");
const emojis = require("./emojis.js");

const MOEDA = emojis.moedas || "🪙";
const BRASILIA_MS = 3 * 60 * 60 * 1000;

const MAX_POR_PESSOA = 1000000;
const PACOTES = [1, 10, 100];

const TIPOS = {
    diaria: { nome: "Diária", emoji: "☀️", min: 100000, max: 250000 },
    semanal: { nome: "Semanal", emoji: "📅", min: 250001, max: 500000 },
    mensal: { nome: "Mensal", emoji: "🗓️", min: 500001, max: 1000000 },
    anual: { nome: "Anual", emoji: "🎆", min: 1000000, max: 10000000 }
};

const ORDEM = ["diaria", "semanal", "mensal", "anual"];

const PRECO_PADRAO = 1000;
const LIM_PRECO = 1000000;
const LIM_PREMIO = 1000000000;

let tabelasProntas = null;

function prepararTabelas() {
    if (!tabelasProntas) {
        tabelasProntas = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS rifas_globais (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tipo VARCHAR(10) NOT NULL,
                inicia_em BIGINT NOT NULL,
                termina_em BIGINT NOT NULL,
                premio_min BIGINT NOT NULL,
                premio_max BIGINT NOT NULL,
                preco INT NOT NULL,
                status VARCHAR(12) NOT NULL DEFAULT 'aberta',
                ganhador_id VARCHAR(30) NULL,
                premio_final BIGINT NULL,
                canal_id VARCHAR(30) NULL,
                mensagem_id VARCHAR(30) NULL,
                vendidos BIGINT NOT NULL DEFAULT 0,
                total_bilhetes BIGINT NOT NULL DEFAULT 0,
                criado_em BIGINT NOT NULL,
                INDEX idx_status (status, tipo)
            )
        `).then(() => mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS rifas_globais_bilhetes (
                rifa_id INT NOT NULL,
                user_id VARCHAR(30) NOT NULL,
                pagos INT NOT NULL DEFAULT 0,
                gratis INT NOT NULL DEFAULT 0,
                PRIMARY KEY (rifa_id, user_id)
            )
        `)).then(() => mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS rifas_globais_config (
                id TINYINT NOT NULL PRIMARY KEY,
                dados LONGTEXT NOT NULL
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

// ---------- ciclos (horário de Brasília) ----------

function fimDoCiclo(tipo, agora = Date.now()) {
    const b = new Date(agora - BRASILIA_MS);
    const y = b.getUTCFullYear();
    const m = b.getUTCMonth();
    const d = b.getUTCDate();

    let fim;

    if (tipo === "diaria") fim = Date.UTC(y, m, d + 1);
    else if (tipo === "semanal") fim = Date.UTC(y, m, d + (7 - ((b.getUTCDay() + 6) % 7)));   // vira na segunda 00:00
    else if (tipo === "mensal") fim = Date.UTC(y, m + 1, 1);
    else fim = Date.UTC(y + 1, 0, 1);

    return fim + BRASILIA_MS;
}

// ---------- configuração (editável pelo dono no painel) ----------

function configPadrao() {
    return {
        ativo: { diaria: true, semanal: true, mensal: true, anual: true },
        canal_id: "",
        preco: PRECO_PADRAO,
        premios: Object.fromEntries(ORDEM.map(t => [t, { min: TIPOS[t].min, max: TIPOS[t].max }]))
    };
}

let cacheConfig = null;

async function lerConfig() {
    if (cacheConfig && Date.now() - cacheConfig.em < 30000) return cacheConfig.dados;

    await prepararTabelas();

    const [linhas] = await mysqlPool.query("SELECT dados FROM rifas_globais_config WHERE id = 1");
    const padrao = configPadrao();
    let salvo = {};

    try { salvo = JSON.parse(linhas[0]?.dados || "{}"); } catch { /* usa o padrão */ }

    const dados = {
        ativo: { ...padrao.ativo, ...(salvo.ativo || {}) },
        canal_id: typeof salvo.canal_id === "string" ? salvo.canal_id : "",
        preco: Number.isInteger(salvo.preco) ? salvo.preco : padrao.preco,
        premios: Object.fromEntries(ORDEM.map(t => [t, { ...padrao.premios[t], ...(salvo.premios?.[t] || {}) }]))
    };

    cacheConfig = { dados, em: Date.now() };

    return dados;
}

function inteiro(v, nome, min, max) {
    const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,12}$/.test(v.trim()) ? Number(v) : NaN;

    if (!Number.isInteger(n) || n < min || n > max) return { erro: `"${nome}" precisa ser um número inteiro de ${formatar(min)} a ${formatar(max)}.` };

    return { v: n };
}

async function validarConfig(client, corpo) {
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return { erro: "Dados inválidos." };

    for (const k of Object.keys(corpo)) {
        if (!["ativo", "canal_id", "preco", "premios"].includes(k)) return { erro: `Opção desconhecida: ${String(k).slice(0, 40)}` };
    }

    const cfg = configPadrao();

    const preco = inteiro(corpo.preco, "Preço do bilhete", 1, LIM_PRECO);

    if (preco.erro) return preco;

    cfg.preco = preco.v;

    for (const t of ORDEM) {
        if (typeof corpo.ativo?.[t] !== "boolean") return { erro: "Opção de ligar/desligar inválida." };

        cfg.ativo[t] = corpo.ativo[t];

        const mn = inteiro(corpo.premios?.[t]?.min, `Prêmio mínimo (${TIPOS[t].nome})`, 1, LIM_PREMIO);
        const mx = inteiro(corpo.premios?.[t]?.max, `Prêmio máximo (${TIPOS[t].nome})`, 1, LIM_PREMIO);

        if (mn.erro) return mn;
        if (mx.erro) return mx;
        if (mn.v > mx.v) return { erro: `${TIPOS[t].nome}: o prêmio mínimo não pode ser maior que o máximo.` };

        cfg.premios[t] = { min: mn.v, max: mx.v };
    }

    const canal = typeof corpo.canal_id === "string" ? corpo.canal_id.trim() : "";

    if (canal) {
        if (!/^\d{15,25}$/.test(canal)) return { erro: "O ID do canal precisa ter só números." };

        const c = await client.channels.fetch(canal).catch(() => null);

        if (!c?.guild || ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(c.type)) {
            return { erro: "Não achei esse canal de texto (o bot precisa estar no servidor e poder ver o canal)." };
        }
    }

    cfg.canal_id = canal;

    return { cfg };
}

async function salvarConfig(client, corpo) {
    const v = await validarConfig(client, corpo);

    if (v.erro) return v;

    await prepararTabelas();
    await mysqlPool.query(
        "INSERT INTO rifas_globais_config (id, dados) VALUES (1, ?) ON DUPLICATE KEY UPDATE dados = VALUES(dados)",
        [JSON.stringify(v.cfg)]
    );

    cacheConfig = null;

    verificar(client).catch(() => { });

    return { ok: true };
}

// ---------- mensagem ----------

function premioAtual(r) {
    return Math.min(Number(r.premio_max), Number(r.premio_min) + Number(r.vendidos) * Number(r.preco));
}

function botoesDeCompra(r) {
    return {
        type: 1,
        components: [
            ...PACOTES.map(n => ({ type: 2, style: 3, label: `Comprar ${n}`, emoji: { name: "🎟️" }, custom_id: `rg:c:${r.id}:${n}` })),
            { type: 2, style: 1, label: "Outra quantidade", custom_id: `rg:q:${r.id}` },
            { type: 2, style: 2, label: "Meus bilhetes", custom_id: `rg:m:${r.id}` }
        ]
    };
}

function montarMensagem(r) {
    const t = TIPOS[r.tipo];
    const ts = Math.floor(Number(r.termina_em) / 1000);
    const aberta = r.status === "aberta";

    const embed = {
        title: `${t.emoji} Rifa ${t.nome}`,
        color: aberta ? 0xF1C40F : 0x2ECC71,
        description: aberta
            ? `Sorteio <t:${ts}:R> (<t:${ts}:f>)\nO prêmio cresce a cada bilhete comprado, até o teto de ${MOEDA} **${formatar(r.premio_max)}**.`
            : `Sorteada <t:${ts}:f>.`,
        fields: [
            { name: "🏆 Prêmio", value: `${MOEDA} **${formatar(aberta ? premioAtual(r) : (r.premio_final ?? premioAtual(r)))}**`, inline: true },
            { name: "🎟️ Bilhete", value: `${MOEDA} **${formatar(r.preco)}**`, inline: true },
            { name: "📦 Bilhetes", value: `**${formatar(r.total_bilhetes)}** no total`, inline: true }
        ]
    };

    if (!aberta) {
        embed.fields.push(r.ganhador_id
            ? { name: "🎉 Ganhador", value: `<@${r.ganhador_id}> levou ${MOEDA} **${formatar(r.premio_final || 0)}**!` }
            : { name: "Resultado", value: "Ninguém participou dessa vez." });
    } else if (r.tipo === "diaria") {
        embed.footer = { text: "Resgatou o Daily hoje? Você ganhou 1 bilhete grátis nesta rifa!" };
    }

    return { embeds: [embed], components: aberta ? [botoesDeCompra(r)] : [] };
}

async function buscarMensagem(client, r) {
    if (!r.canal_id || !r.mensagem_id) return null;

    const canal = await client.channels.fetch(r.canal_id).catch(() => null);

    if (!canal?.isTextBased?.()) return null;

    return canal.messages.fetch(r.mensagem_id).catch(() => null);
}

const editando = new Map();

async function atualizarMensagem(client, rifaId) {
    const [linhas] = await mysqlPool.query("SELECT * FROM rifas_globais WHERE id = ?", [rifaId]);

    if (!linhas[0] || linhas[0].status !== "aberta") return;

    const m = await buscarMensagem(client, linhas[0]);

    if (m) await m.edit(montarMensagem(linhas[0])).catch(() => { });
}

// no máximo uma edição a cada 5 s por rifa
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

// ---------- criar / comprar / sortear ----------

async function criarRifa(client, tipo, agora = Date.now()) {
    const cfg = await lerConfig();
    const p = cfg.premios[tipo];

    const [ins] = await mysqlPool.query(
        `INSERT INTO rifas_globais (tipo, inicia_em, termina_em, premio_min, premio_max, preco, status, canal_id, criado_em)
         VALUES (?, ?, ?, ?, ?, ?, 'aberta', ?, ?)`,
        [tipo, agora, fimDoCiclo(tipo, agora), p.min, p.max, cfg.preco, cfg.canal_id || null, agora]
    );

    const id = ins.insertId;

    if (cfg.canal_id) {
        try {
            const canal = await client.channels.fetch(cfg.canal_id).catch(() => null);

            if (canal?.isTextBased?.()) {
                const [linhas] = await mysqlPool.query("SELECT * FROM rifas_globais WHERE id = ?", [id]);
                const msg = await canal.send(montarMensagem(linhas[0]));

                await mysqlPool.query("UPDATE rifas_globais SET mensagem_id = ? WHERE id = ?", [msg.id, id]);
            }
        } catch (e) {
            console.error(`❌ Rifa ${tipo}: não consegui postar no canal:`, e?.message || e);
        }
    }

    return id;
}

// Rifas abertas que ainda não têm mensagem (o canal foi configurado depois que elas abriram)
async function postarPendentes(client, cfg) {
    if (!cfg.canal_id) return;

    const [pendentes] = await mysqlPool.query("SELECT * FROM rifas_globais WHERE status = 'aberta' AND mensagem_id IS NULL");

    if (!pendentes.length) return;

    const canal = await client.channels.fetch(cfg.canal_id).catch(() => null);

    if (!canal?.isTextBased?.()) return;

    for (const r of pendentes) {
        try {
            const msg = await canal.send(montarMensagem(r));

            await mysqlPool.query("UPDATE rifas_globais SET canal_id = ?, mensagem_id = ? WHERE id = ?", [cfg.canal_id, msg.id, r.id]);
        } catch (e) {
            console.error(`❌ Rifa ${r.tipo}: não consegui postar no canal:`, e?.message || e);
        }
    }
}

async function comprar(client, rifaId, userId, quantidade) {
    const qtd = Math.floor(Number(quantidade));

    if (!Number.isInteger(qtd) || qtd < 1) return { erro: "Quantidade inválida." };
    if (qtd > MAX_POR_PESSOA) return { erro: `O máximo é ${formatar(MAX_POR_PESSOA)} bilhetes por pessoa.` };

    const r = await comTransacao(async con => {
        const [linhas] = await con.query("SELECT * FROM rifas_globais WHERE id = ? FOR UPDATE", [rifaId]);
        const rifa = linhas[0];

        if (!rifa) return { desfazer: true, erro: "Essa rifa não existe mais." };
        if (rifa.status !== "aberta" || Number(rifa.termina_em) <= Date.now()) return { desfazer: true, erro: "Essa rifa já foi encerrada. Veja a nova em /rifa." };

        const [meus] = await con.query("SELECT pagos, gratis FROM rifas_globais_bilhetes WHERE rifa_id = ? AND user_id = ?", [rifa.id, userId]);
        const tenho = Number(meus[0]?.pagos || 0) + Number(meus[0]?.gratis || 0);

        if (tenho + qtd > MAX_POR_PESSOA) {
            return { desfazer: true, erro: `O limite é **${formatar(MAX_POR_PESSOA)}** bilhetes por pessoa (você já tem ${formatar(tenho)}).` };
        }

        const custo = qtd * Number(rifa.preco);

        await con.query("INSERT IGNORE INTO usuarios (id, saldo, xp) VALUES (?, 0, 0)", [userId]);

        const [debito] = await con.query(
            "UPDATE usuarios SET saldo = COALESCE(saldo, 0) - ? WHERE id = ? AND COALESCE(saldo, 0) >= ?",
            [custo, userId, custo]
        );

        if (!debito.affectedRows) return { desfazer: true, erro: `Saldo insuficiente. Você precisa de ${MOEDA} **${formatar(custo)}**.` };

        await con.query(
            "INSERT INTO rifas_globais_bilhetes (rifa_id, user_id, pagos, gratis) VALUES (?, ?, ?, 0) ON DUPLICATE KEY UPDATE pagos = pagos + VALUES(pagos)",
            [rifa.id, userId, qtd]
        );

        await con.query("UPDATE rifas_globais SET vendidos = vendidos + ?, total_bilhetes = total_bilhetes + ? WHERE id = ?", [qtd, qtd, rifa.id]);

        return { ok: true, custo, tenho: tenho + qtd, rifa };
    });

    if (r.erro) return { erro: r.erro };

    pedirAtualizacao(client, Number(rifaId));

    return r;
}

// Chamado quando a pessoa resgata o Daily. Devolve true se ganhou o bilhete.
let clienteAtual = null;

async function darBilheteGratis(userId, client = clienteAtual) {
    try {
        const r = await comTransacao(async con => {
            const [linhas] = await con.query("SELECT * FROM rifas_globais WHERE tipo = 'diaria' AND status = 'aberta' ORDER BY id DESC LIMIT 1 FOR UPDATE");
            const rifa = linhas[0];

            if (!rifa || Number(rifa.termina_em) <= Date.now()) return { desfazer: true };

            const [meus] = await con.query("SELECT pagos, gratis FROM rifas_globais_bilhetes WHERE rifa_id = ? AND user_id = ?", [rifa.id, userId]);

            if (Number(meus[0]?.pagos || 0) + Number(meus[0]?.gratis || 0) >= MAX_POR_PESSOA) return { desfazer: true };

            await con.query(
                "INSERT INTO rifas_globais_bilhetes (rifa_id, user_id, pagos, gratis) VALUES (?, ?, 0, 1) ON DUPLICATE KEY UPDATE gratis = gratis + 1",
                [rifa.id, userId]
            );

            await con.query("UPDATE rifas_globais SET total_bilhetes = total_bilhetes + 1 WHERE id = ?", [rifa.id]);

            return { ok: true, id: rifa.id };
        });

        if (r.ok && client) pedirAtualizacao(client, Number(r.id));

        return !!r.ok;
    } catch (e) {
        console.error("❌ Bilhete grátis da rifa:", e?.message || e);

        return false;
    }
}

function sortearPonderado(participantes) {
    const peso = p => Number(p.pagos) + Number(p.gratis);
    const total = participantes.reduce((s, p) => s + peso(p), 0);
    let n = crypto.randomInt(total);

    for (const p of participantes) {
        if (n < peso(p)) return p.user_id;

        n -= peso(p);
    }

    return participantes[participantes.length - 1].user_id;
}

async function finalizar(client, rifaId) {
    const r = await comTransacao(async con => {
        const [linhas] = await con.query("SELECT * FROM rifas_globais WHERE id = ? FOR UPDATE", [rifaId]);
        const rifa = linhas[0];

        if (!rifa || rifa.status !== "aberta") return { desfazer: true, jaFeita: true };

        const [part] = await con.query("SELECT user_id, pagos, gratis FROM rifas_globais_bilhetes WHERE rifa_id = ?", [rifa.id]);

        if (!part.length) {
            await con.query("UPDATE rifas_globais SET status = 'encerrada', ganhador_id = NULL, premio_final = 0 WHERE id = ?", [rifa.id]);

            return { ok: true, rifa: { ...rifa, status: "encerrada", ganhador_id: null, premio_final: 0 } };
        }

        const ganhador = sortearPonderado(part);
        const premio = premioAtual(rifa);

        await con.query("INSERT IGNORE INTO usuarios (id, saldo, xp) VALUES (?, 0, 0)", [ganhador]);
        await con.query("UPDATE usuarios SET saldo = COALESCE(saldo, 0) + ? WHERE id = ?", [premio, ganhador]);
        await con.query("UPDATE rifas_globais SET status = 'encerrada', ganhador_id = ?, premio_final = ? WHERE id = ?", [ganhador, premio, rifa.id]);

        return { ok: true, rifa: { ...rifa, status: "encerrada", ganhador_id: ganhador, premio_final: premio }, participantes: part.length };
    });

    if (!r.ok) return r;

    const e = editando.get(Number(rifaId));

    if (e?.timer) clearTimeout(e.timer);

    editando.delete(Number(rifaId));

    const m = await buscarMensagem(client, r.rifa);

    if (m) await m.edit(montarMensagem(r.rifa)).catch(() => { });

    const t = TIPOS[r.rifa.tipo];

    if (r.rifa.canal_id) {
        const canal = await client.channels.fetch(r.rifa.canal_id).catch(() => null);

        if (canal?.isTextBased?.()) {
            const texto = r.rifa.ganhador_id
                ? `🎉 A Rifa ${t.nome} acabou! <@${r.rifa.ganhador_id}> ganhou ${MOEDA} **${formatar(r.rifa.premio_final)}**! Parabéns! 🎊`
                : `😕 A Rifa ${t.nome} acabou sem nenhum bilhete.`;

            await canal.send({ content: texto, allowedMentions: { users: r.rifa.ganhador_id ? [r.rifa.ganhador_id] : [] } }).catch(() => { });
        }
    }

    if (r.rifa.ganhador_id) avisarPorDM(client, r.rifa).catch(() => { });

    return r;
}

async function avisarPorDM(client, rifa) {
    let recebe = true;

    try {
        const config = await require("./configUsuario.js").obter(rifa.ganhador_id);

        recebe = config.receber_dm !== false;
    } catch { /* sem config: avisa */ }

    if (!recebe) return;

    const u = await client.users.fetch(rifa.ganhador_id);

    await u.send(`🎉 Você ganhou a **Rifa ${TIPOS[rifa.tipo].nome}** e levou ${MOEDA} **${formatar(rifa.premio_final)}**! As moedas já estão na sua conta. 🎊`);
}

// ---------- verificação periódica ----------

let verificando = false;

async function verificar(client, agora = Date.now()) {
    if (verificando) return;

    verificando = true;

    try {
        await prepararTabelas();

        const cfg = await lerConfig();

        await postarPendentes(client, cfg).catch(e => console.error("❌ Rifas pendentes:", e?.message || e));

        for (const tipo of ORDEM) {
            try {
                const [abertas] = await mysqlPool.query(
                    "SELECT id, termina_em FROM rifas_globais WHERE tipo = ? AND status = 'aberta' ORDER BY id DESC",
                    [tipo]
                );

                let temAberta = false;

                for (const a of abertas) {
                    if (Number(a.termina_em) <= agora) await finalizar(client, a.id);
                    else temAberta = true;
                }

                if (!temAberta && cfg.ativo[tipo]) await criarRifa(client, tipo, agora);
            } catch (e) {
                console.error(`❌ Rifa ${tipo}:`, e?.message || e);
            }
        }
    } catch (e) {
        console.error("❌ Verificação das rifas globais:", e?.message || e);
    } finally {
        verificando = false;
    }
}

// ---------- consulta (comando /rifa e painel) ----------

async function abertasAgora() {
    await prepararTabelas();

    const [linhas] = await mysqlPool.query("SELECT * FROM rifas_globais WHERE status = 'aberta' AND termina_em > ? ORDER BY id DESC", [Date.now()]);
    const porTipo = {};

    for (const l of linhas) if (!porTipo[l.tipo]) porTipo[l.tipo] = l;

    return porTipo;
}

async function bilhetesDe(rifaId, userId) {
    const [l] = await mysqlPool.query("SELECT pagos, gratis FROM rifas_globais_bilhetes WHERE rifa_id = ? AND user_id = ?", [rifaId, userId]);

    return { pagos: Number(l[0]?.pagos || 0), gratis: Number(l[0]?.gratis || 0) };
}

async function ultimosGanhadores(limite = 5) {
    await prepararTabelas();

    const [l] = await mysqlPool.query(
        "SELECT tipo, ganhador_id, premio_final, termina_em FROM rifas_globais WHERE status = 'encerrada' AND ganhador_id IS NOT NULL ORDER BY id DESC LIMIT ?",
        [limite]
    );

    return l.map(x => ({ tipo: x.tipo, ganhador_id: x.ganhador_id, premio: Number(x.premio_final), em: Number(x.termina_em) }));
}

// Painel do /rifa: { embeds, components } (para o usuário `userId`)
async function painelDeRifas(userId) {
    const abertas = await abertasAgora();
    const ganhadores = await ultimosGanhadores(5);
    const campos = [];
    const linhas = [];

    for (const tipo of ORDEM) {
        const r = abertas[tipo];
        const t = TIPOS[tipo];

        if (!r) {
            campos.push({ name: `${t.emoji} ${t.nome}`, value: "Nenhuma rifa aberta agora.", inline: false });

            continue;
        }

        const meus = await bilhetesDe(r.id, userId);
        const ts = Math.floor(Number(r.termina_em) / 1000);
        const tenho = meus.pagos + meus.gratis;

        campos.push({
            name: `${t.emoji} ${t.nome}`,
            value: `🏆 ${MOEDA} **${formatar(premioAtual(r))}** (teto ${formatar(r.premio_max)})\n🎟️ ${formatar(r.total_bilhetes)} bilhetes • ⏰ <t:${ts}:R>\n👤 Seus bilhetes: **${formatar(tenho)}**${meus.gratis ? ` (${formatar(meus.gratis)} grátis)` : ""}`,
            inline: false
        });

        linhas.push({
            type: 1,
            components: [
                ...PACOTES.map(n => ({ type: 2, style: 3, label: `${t.nome} ×${n}`, emoji: { name: t.emoji }, custom_id: `rg:c:${r.id}:${n}` })),
                { type: 2, style: 1, label: "Outra qtd.", custom_id: `rg:q:${r.id}` }
            ]
        });
    }

    const preco = Object.values(abertas)[0]?.preco || PRECO_PADRAO;

    const embed = {
        title: "🎟️ Rifas do Zylvekai",
        color: 0xF1C40F,
        description: `Bilhete: ${MOEDA} **${formatar(preco)}** • até ${formatar(MAX_POR_PESSOA)} por pessoa.\nO prêmio cresce com cada bilhete **comprado**. Resgate o Daily no site e ganhe **1 bilhete grátis** na rifa diária!`,
        fields: campos
    };

    if (ganhadores.length) {
        embed.fields.push({
            name: "🏅 Últimos ganhadores",
            value: ganhadores.map(g => `${TIPOS[g.tipo].emoji} <@${g.ganhador_id}> — ${MOEDA} ${formatar(g.premio)}`).join("\n")
        });
    }

    return { embeds: [embed], components: linhas, allowedMentions: { parse: [] } };
}

// ---------- botões e janelinha no Discord ----------

async function responderCompra(client, interaction, rifaId, qtd) {
    const r = await comprar(client, rifaId, interaction.user.id, qtd);

    if (r.erro) return interaction.reply({ content: `${emojis.erro || "❌"} ${r.erro}`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

    return interaction.reply({
        content: `🎟️ Você comprou **${formatar(qtd)}** bilhete(s) por ${MOEDA} **${formatar(r.custo)}**! Agora você tem **${formatar(r.tenho)}** nessa rifa. Boa sorte! 🍀`,
        flags: MessageFlags.Ephemeral
    });
}

async function tratarInteracao(client, interaction) {
    const id = interaction.customId;

    if (typeof id !== "string" || !id.startsWith("rg:")) return;

    const privado = texto => interaction.reply({ content: texto, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } }).catch(() => { });
    const [, acao, rifaId, n] = id.split(":");

    if (!/^\d{1,12}$/.test(rifaId || "")) return privado("Essa rifa não está mais disponível.");

    if (interaction.isModalSubmit?.() && acao === "qs") {
        const bruto = String(interaction.fields.getTextInputValue("qtd") || "").replace(/[.\s]/g, "");

        if (!/^\d{1,7}$/.test(bruto)) return privado("Digite só números, por exemplo 25.");

        return responderCompra(client, interaction, rifaId, Number(bruto));
    }

    if (!interaction.isButton?.()) return;

    if (acao === "c") {
        const qtd = Number(n);

        if (!PACOTES.includes(qtd)) return privado("Opção inválida.");

        return responderCompra(client, interaction, rifaId, qtd);
    }

    if (acao === "q") {
        return interaction.showModal({
            title: "Quantos bilhetes?",
            custom_id: `rg:qs:${rifaId}`,
            components: [{
                type: 1,
                components: [{ type: 4, custom_id: "qtd", label: "Quantidade de bilhetes", style: 1, min_length: 1, max_length: 9, required: true, placeholder: "Ex.: 25" }]
            }]
        });
    }

    if (acao === "m") {
        await prepararTabelas();

        const [linhas] = await mysqlPool.query("SELECT * FROM rifas_globais WHERE id = ?", [rifaId]);
        const r = linhas[0];

        if (!r) return privado("Essa rifa não está mais disponível.");

        const m = await bilhetesDe(r.id, interaction.user.id);
        const tenho = m.pagos + m.gratis;

        if (!tenho) return privado("Você ainda não tem bilhetes nessa rifa.");

        const chance = Number(r.total_bilhetes) ? ((tenho / Number(r.total_bilhetes)) * 100).toFixed(2).replace(".", ",") : "0";

        return privado(`🎟️ Você tem **${formatar(tenho)}** bilhete(s)${m.gratis ? ` (${formatar(m.gratis)} grátis)` : ""} de ${formatar(r.total_bilhetes)} no total. Chance de ganhar agora: **${chance}%**.`);
    }
}

const clientesOuvindo = new WeakSet();

function iniciar(client) {
    if (!client || typeof client.on !== "function" || clientesOuvindo.has(client)) return;

    clientesOuvindo.add(client);
    clienteAtual = client;

    client.on("interactionCreate", interaction => {
        tratarInteracao(client, interaction).catch(e => console.error("❌ Erro nas rifas globais:", e));
    });

    setTimeout(() => verificar(client), 25 * 1000).unref?.();
    setInterval(() => verificar(client), 30 * 1000).unref?.();
}

// ---------- painel do dono ----------

async function nomeDe(client, id) {
    if (!id) return null;

    const u = client.users?.cache?.get(id) || await client.users?.fetch?.(id).catch(() => null);

    return u?.username || null;
}

async function estadoParaPainel(client) {
    await prepararTabelas();

    const cfg = await lerConfig();
    const abertas = await abertasAgora();
    const atuais = [];

    for (const tipo of ORDEM) {
        const r = abertas[tipo];

        if (!r) continue;

        const [[{ participantes }]] = await mysqlPool.query("SELECT COUNT(*) AS participantes FROM rifas_globais_bilhetes WHERE rifa_id = ?", [r.id]);

        atuais.push({
            id: String(r.id), tipo, nome: TIPOS[tipo].nome, termina_em: Number(r.termina_em), premio_atual: premioAtual(r),
            premio_max: Number(r.premio_max), preco: Number(r.preco), bilhetes: Number(r.total_bilhetes),
            vendidos: Number(r.vendidos), participantes: Number(participantes)
        });
    }

    const ganhadores = [];

    for (const g of await ultimosGanhadores(10)) {
        ganhadores.push({ ...g, nome: await nomeDe(client, g.ganhador_id), tipo_nome: TIPOS[g.tipo].nome });
    }

    return {
        config: cfg,
        tipos: ORDEM.map(t => ({ tipo: t, nome: TIPOS[t].nome, emoji: TIPOS[t].emoji })),
        atuais,
        ganhadores
    };
}

async function rota({ metodo, partes, corpo, client }) {
    const [id, acao] = partes || [];

    if (metodo === "GET" && !id) return { status: 200, dados: await estadoParaPainel(client) };

    if (metodo === "PUT" && !id) {
        const r = await salvarConfig(client, corpo);

        if (r.erro) return { status: 400, dados: r };

        return { status: 200, dados: await estadoParaPainel(client) };
    }

    if (metodo === "POST" && id && acao === "sortear" && /^\d{1,12}$/.test(id)) {
        await prepararTabelas();

        const r = await finalizar(client, Number(id));

        if (!r.ok) return { status: 400, dados: { erro: "Essa rifa já terminou ou não existe." } };

        // a próxima já abre na hora
        verificar(client).catch(() => { });

        return { status: 200, dados: { ...(await estadoParaPainel(client)), resultado: { ganhador_id: r.rifa.ganhador_id, premio: r.rifa.premio_final } } };
    }

    return { status: 405, dados: { erro: "Pedido inválido." } };
}

module.exports = {
    TIPOS,
    iniciar,
    darBilheteGratis,
    painelDeRifas,
    rota,
    _teste: { fimDoCiclo, premioAtual, comprar, finalizar, verificar, tratarInteracao, montarMensagem, sortearPonderado, validarConfig, lerConfig, configPadrao, painelDeRifas }
};
