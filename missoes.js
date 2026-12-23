// =====================================================
// 🎯 MISSÕES DIÁRIAS E CONQUISTAS
// =====================================================
// Todo dia (horário de Brasília) saem 3 missões iguais para todo mundo.
// O progresso é contado sozinho (mensagens, comandos, reações, trabalhar, daily).
// A recompensa em moedas é pega com o botão do /missoes. Conquistas são permanentes.

const { mysqlPool } = require("./database/database.js");

const DIA_MS = 86400000;

const POOL = [
    { id: "msg20", tipo: "mensagens", meta: 20, nome: "Bater papo", desc: "Envie 20 mensagens", premio: 150 },
    { id: "msg50", tipo: "mensagens", meta: 50, nome: "Tagarela", desc: "Envie 50 mensagens", premio: 300 },
    { id: "cmd5", tipo: "comandos", meta: 5, nome: "Explorador", desc: "Use 5 comandos do bot", premio: 100 },
    { id: "cmd10", tipo: "comandos", meta: 10, nome: "Viciado em comandos", desc: "Use 10 comandos do bot", premio: 200 },
    { id: "rea5", tipo: "reacoes", meta: 5, nome: "Reagindo", desc: "Reaja a 5 mensagens", premio: 100 },
    { id: "trab1", tipo: "trabalhar", meta: 1, nome: "Mão na massa", desc: "Trabalhe 1 vez (`/trabalhar`)", premio: 120 },
    { id: "daily1", tipo: "daily", meta: 1, nome: "Pontual", desc: "Pegue seu daily", premio: 100 }
];

const BONUS_TUDO = 300;

const CONQUISTAS = [
    { id: "msg100", tipo: "mensagens", meta: 100, nome: "Primeiras palavras", premio: 200 },
    { id: "msg1000", tipo: "mensagens", meta: 1000, nome: "Papo firme", premio: 1000 },
    { id: "msg10000", tipo: "mensagens", meta: 10000, nome: "Lenda do chat", premio: 5000 },
    { id: "cmd50", tipo: "comandos", meta: 50, nome: "Usuário frequente", premio: 300 },
    { id: "cmd500", tipo: "comandos", meta: 500, nome: "Mestre dos comandos", premio: 2000 },
    { id: "trab10", tipo: "trabalhar", meta: 10, nome: "Trabalhador", premio: 400 },
    { id: "trab100", tipo: "trabalhar", meta: 100, nome: "Workaholic", premio: 3000 },
    { id: "rea100", tipo: "reacoes", meta: 100, nome: "Reator", premio: 400 },
    { id: "daily30", tipo: "daily", meta: 30, nome: "Fiel ao daily", premio: 2000 },
    { id: "miss10", tipo: "missoes", meta: 10, nome: "Cumpridor", premio: 500 },
    { id: "miss100", tipo: "missoes", meta: 100, nome: "Imparável", premio: 5000 }
];

const TIPOS = new Set(["mensagens", "comandos", "reacoes", "trabalhar", "daily", "missoes"]);

// ---------- dia / sorteio ----------

function diaBrasilia(agora = Date.now()) {
    return new Date(agora - 3 * 3600000).toISOString().slice(0, 10);
}

function hash(texto) {
    let h = 2166136261;

    for (const c of texto) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;

    return h;
}

// 3 missões de tipos diferentes, as mesmas para todos no mesmo dia
function missoesDoDia(dia = diaBrasilia()) {
    const escolhidas = [];
    const usados = new Set();
    let seed = hash("missoes|" + dia);

    for (let i = 0; escolhidas.length < 3 && i < 100; i++) {
        seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0;

        const m = POOL[seed % POOL.length];

        if (usados.has(m.tipo)) continue;

        usados.add(m.tipo);
        escolhidas.push(m);
    }

    return escolhidas;
}

// ---------- tabelas ----------

let pronto = false;

async function preparar() {
    if (pronto) return;

    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS missoes_dia (
        user_id VARCHAR(25) NOT NULL, dia CHAR(10) NOT NULL, tipo VARCHAR(12) NOT NULL, qtd INT NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, dia, tipo))`);
    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS missoes_totais (
        user_id VARCHAR(25) NOT NULL, tipo VARCHAR(12) NOT NULL, qtd INT NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, tipo))`);
    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS missoes_resgates (
        user_id VARCHAR(25) NOT NULL, chave VARCHAR(40) NOT NULL, em BIGINT NOT NULL,
        PRIMARY KEY (user_id, chave))`);

    pronto = true;
}

// ---------- contagem (em memória, gravada em lote) ----------

let buffer = new Map();          // "user|dia|tipo" -> qtd
const ultimaMsg = new Map();     // anti-spam: user -> timestamp

function contar(userId, tipo, qtd = 1) {
    if (!userId || !TIPOS.has(tipo)) return;

    const chave = `${userId}|${diaBrasilia()}|${tipo}`;

    buffer.set(chave, (buffer.get(chave) || 0) + qtd);
}

function aoMensagem(message) {
    if (!message.guild || message.author?.bot) return;
    if (String(message.content || "").trim().length < 3) return;

    const agora = Date.now();

    // no máximo 1 mensagem contada a cada 4 s por pessoa
    if (agora - (ultimaMsg.get(message.author.id) || 0) < 4000) return;

    ultimaMsg.set(message.author.id, agora);

    if (ultimaMsg.size > 5000) for (const [k, t] of ultimaMsg) if (agora - t > 60000) ultimaMsg.delete(k);

    contar(message.author.id, "mensagens");
}

async function gravar() {
    if (!buffer.size) return;

    const lote = buffer;

    buffer = new Map();

    try {
        await preparar();

        for (const [chave, qtd] of lote) {
            const [user, dia, tipo] = chave.split("|");

            await mysqlPool.query(
                "INSERT INTO missoes_dia (user_id, dia, tipo, qtd) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE qtd = qtd + VALUES(qtd)",
                [user, dia, tipo, qtd]);
            await mysqlPool.query(
                "INSERT INTO missoes_totais (user_id, tipo, qtd) VALUES (?,?,?) ON DUPLICATE KEY UPDATE qtd = qtd + VALUES(qtd)",
                [user, tipo, qtd]);
        }
    } catch (e) {
        for (const [chave, qtd] of lote) buffer.set(chave, (buffer.get(chave) || 0) + qtd);

        console.error("❌ Erro ao gravar missões:", e.message);
    }
}

function iniciar() {
    setInterval(() => gravar().catch(() => { }), 20000).unref?.();
}

// ---------- leitura ----------

async function estado(userId, agora = Date.now()) {
    await gravar();
    await preparar();

    const dia = diaBrasilia(agora);
    const [dias] = await mysqlPool.query("SELECT tipo, qtd FROM missoes_dia WHERE user_id = ? AND dia = ?", [userId, dia]);
    const [tot] = await mysqlPool.query("SELECT tipo, qtd FROM missoes_totais WHERE user_id = ?", [userId]);
    const [res] = await mysqlPool.query("SELECT chave FROM missoes_resgates WHERE user_id = ?", [userId]);

    const hoje = Object.fromEntries(dias.map(r => [r.tipo, Number(r.qtd)]));
    const totais = Object.fromEntries(tot.map(r => [r.tipo, Number(r.qtd)]));
    const pegos = new Set(res.map(r => r.chave));

    const missoes = missoesDoDia(dia).map(m => {
        const feito = Math.min(hoje[m.tipo] || 0, m.meta);

        return { ...m, feito, completa: feito >= m.meta, resgatada: pegos.has(`m:${dia}:${m.id}`) };
    });

    const conquistas = CONQUISTAS.map(c => {
        const feito = Math.min(totais[c.tipo] || 0, c.meta);

        return { ...c, feito, completa: feito >= c.meta, resgatada: pegos.has(`c:${c.id}`) };
    });

    return {
        dia, missoes, conquistas,
        bonusPego: pegos.has(`b:${dia}`),
        renovaEm: (Math.floor((agora - 3 * 3600000) / DIA_MS) + 1) * DIA_MS + 3 * 3600000
    };
}

// ---------- resgate ----------

// grava a chave; se já existe, outro pedido passou na frente
async function pegar(userId, chave) {
    try {
        await mysqlPool.query("INSERT INTO missoes_resgates (user_id, chave, em) VALUES (?,?,?)", [userId, chave, Date.now()]);

        return true;
    } catch (e) {
        if (e && (e.code === "ER_DUP_ENTRY" || e.errno === 1062)) return false;

        throw e;
    }
}

async function pagar(userId, moedas) {
    await mysqlPool.query("INSERT IGNORE INTO usuarios (id, saldo, xp) VALUES (?, 0, 0)", [userId]);
    await mysqlPool.query("UPDATE usuarios SET saldo = COALESCE(saldo, 0) + ? WHERE id = ?", [moedas, userId]);
}

async function resgatar(userId, agora = Date.now()) {
    const e = await estado(userId, agora);
    let total = 0;
    const itens = [];

    for (const m of e.missoes) {
        if (!m.completa || m.resgatada) continue;

        if (await pegar(userId, `m:${e.dia}:${m.id}`)) {
            total += m.premio;
            itens.push(`🎯 ${m.nome} (+${m.premio})`);
            contar(userId, "missoes");
            m.resgatada = true;
        }
    }

    if (e.missoes.every(m => m.resgatada) && !e.bonusPego && await pegar(userId, `b:${e.dia}`)) {
        total += BONUS_TUDO;
        itens.push(`🌟 Bônus das 3 missões (+${BONUS_TUDO})`);
    }

    for (const c of e.conquistas) {
        if (!c.completa || c.resgatada) continue;

        if (await pegar(userId, `c:${c.id}`)) {
            total += c.premio;
            itens.push(`🏆 Conquista “${c.nome}” (+${c.premio})`);
        }
    }

    if (total > 0) await pagar(userId, total);

    return { total, itens };
}

module.exports = { POOL, CONQUISTAS, BONUS_TUDO, contar, aoMensagem, gravar, iniciar, estado, resgatar, missoesDoDia, _teste: { diaBrasilia } };
