// =====================================================
// 💎 DIAMANTES (Daily de aniversário do bot)
// =====================================================
// Uma vez por ano, no aniversário do bot, cada pessoa pode pegar até 100 💎.
// Uso: trocar por moedas (/diamantes trocar). 1 💎 = TAXA_TROCA moedas.
//
// Dia do aniversário: 01/05 (criação do bot). Para mudar, coloque nas variáveis de ambiente:
//   DIAMANTES_DIA=DD/MM      (ex.: DIAMANTES_DIA=25/12)

const { mysqlPool } = require("./database/database.js");

const MIN_DIAMANTES = 20;
const MAX_DIAMANTES = 100;
const TAXA_TROCA = 1000;
const OFFSET_BRASILIA = 3 * 60 * 60 * 1000;

let tabelaPronta = null;

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = (async () => {
            await mysqlPool.query(`CREATE TABLE IF NOT EXISTS diamantes (
                user_id VARCHAR(30) PRIMARY KEY,
                saldo BIGINT NOT NULL DEFAULT 0
            )`);
            await mysqlPool.query(`CREATE TABLE IF NOT EXISTS diamantes_aniversario (
                user_id VARCHAR(30) NOT NULL,
                ano INT NOT NULL,
                quantia INT NOT NULL,
                em BIGINT NOT NULL,
                PRIMARY KEY (user_id, ano)
            )`);
        })().catch(e => { tabelaPronta = null; throw e; });
    }

    return tabelaPronta;
}

// data (dia/mês/ano) no horário de Brasília
function dataBrasilia(ts = Date.now()) {
    const d = new Date(ts - OFFSET_BRASILIA);

    return { dia: d.getUTCDate(), mes: d.getUTCMonth() + 1, ano: d.getUTCFullYear() };
}

function diaDoAniversario(client) {
    const env = String(process.env.DIAMANTES_DIA || "").match(/^(\d{1,2})\/(\d{1,2})$/);

    if (env) {
        const dia = Number(env[1]), mes = Number(env[2]);

        if (mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31) return { dia, mes };
    }

    // 01/05/2025: data de criação do bot (perfil do Discord). Se um dia mudar, use DIAMANTES_DIA.
    if (!process.env.DIAMANTES_USAR_CRIACAO) return { dia: 1, mes: 5 };

    const criado = client?.user?.createdTimestamp;

    if (!criado) return null;

    const { dia, mes } = dataBrasilia(criado);

    return { dia, mes };
}

function bissexto(a) { return (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0; }

// início (ms, UTC) do dia de aniversário de um ano
function inicioDoAniversario(a, { dia, mes }) {
    // 29/02 em ano não bissexto cai em 28/02
    const d = mes === 2 && dia === 29 && !bissexto(a) ? 28 : dia;

    return Date.UTC(a, mes - 1, d) + OFFSET_BRASILIA;
}

async function saldo(userId) {
    await prepararTabela();
    const [l] = await mysqlPool.query("SELECT saldo FROM diamantes WHERE user_id = ?", [String(userId)]);

    return l[0] ? Number(l[0].saldo) : 0;
}

async function status(client, userId, agora = Date.now()) {
    const aniv = diaDoAniversario(client);
    const hoje = dataBrasilia(agora);
    const total = await saldo(userId);

    if (!aniv) return { diamantes: total, hoje: false, jaPegou: false, proximoEm: null, maximo: MAX_DIAMANTES, taxa: TAXA_TROCA };

    let inicio = inicioDoAniversario(hoje.ano, aniv);
    const ehHoje = agora >= inicio && agora < inicio + 86400000;
    let proximo = inicio;

    if (agora >= inicio + 86400000) proximo = inicioDoAniversario(hoje.ano + 1, aniv);

    const [l] = await mysqlPool.query(
        "SELECT quantia FROM diamantes_aniversario WHERE user_id = ? AND ano = ?",
        [String(userId), hoje.ano]
    );

    return {
        diamantes: total,
        hoje: ehHoje,
        jaPegou: !!l[0],
        quantia: l[0] ? Number(l[0].quantia) : null,
        proximoEm: ehHoje ? null : proximo,
        data: `${String(aniv.dia).padStart(2, "0")}/${String(aniv.mes).padStart(2, "0")}`,
        maximo: MAX_DIAMANTES,
        taxa: TAXA_TROCA
    };
}

function sortear() {
    return MIN_DIAMANTES + Math.floor(Math.random() * (MAX_DIAMANTES - MIN_DIAMANTES + 1));
}

async function resgatar(client, userId, agora = Date.now()) {
    await prepararTabela();

    const s = await status(client, userId, agora);

    if (!s.hoje) return { erro: "Hoje não é o aniversário do bot." };
    if (s.jaPegou) return { erro: "Você já pegou seus diamantes deste ano." };

    const quantia = sortear();
    const ano = dataBrasilia(agora).ano;

    try {
        // chave (user, ano): segundo pedido falha aqui
        await mysqlPool.query(
            "INSERT INTO diamantes_aniversario (user_id, ano, quantia, em) VALUES (?, ?, ?, ?)",
            [String(userId), ano, quantia, agora]
        );
    } catch (e) {
        if (e && (e.code === "ER_DUP_ENTRY" || e.errno === 1062)) return { erro: "Você já pegou seus diamantes deste ano." };
        throw e;
    }

    await mysqlPool.query(
        "INSERT INTO diamantes (user_id, saldo) VALUES (?, ?) ON DUPLICATE KEY UPDATE saldo = saldo + VALUES(saldo)",
        [String(userId), quantia]
    );

    return { sucesso: true, quantia };
}

async function trocar(userId, quantidade) {
    await prepararTabela();

    const q = Number(quantidade);

    if (!Number.isInteger(q) || q < 1) return { erro: "Informe uma quantidade válida de diamantes." };

    const [r] = await mysqlPool.query(
        "UPDATE diamantes SET saldo = saldo - ? WHERE user_id = ? AND saldo >= ?",
        [q, String(userId), q]
    );

    if (!r.affectedRows) return { erro: "Você não tem diamantes suficientes." };

    const moedas = q * TAXA_TROCA;

    await mysqlPool.query(
        `INSERT INTO usuarios (id, saldo) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE saldo = COALESCE(saldo, 0) + VALUES(saldo)`,
        [String(userId), moedas]
    );

    return { sucesso: true, moedas, restante: await saldo(userId) };
}

module.exports = { status, resgatar, trocar, saldo, TAXA_TROCA, MAX_DIAMANTES, _teste: { inicioDoAniversario, dataBrasilia, diaDoAniversario } };
