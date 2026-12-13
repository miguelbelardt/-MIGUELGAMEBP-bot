// =====================================================
// 📊 MONITOR DO BOT (área do dono no site)
// =====================================================
// Guarda na memória os últimos erros do console, conta o uso dos comandos
// (gravando no banco de tempos em tempos) e mantém a lista de bloqueados.
//
// Importante: este arquivo precisa ser carregado logo no começo do index.js
// (require("./monitor.js")), para pegar os erros desde a inicialização.

const { mysqlPool } = require("./database/database.js");

// ---------------------------------------------------
// ❌ ERROS RECENTES
// ---------------------------------------------------

const MAX_ERROS = 100;
const erros = [];

function textoDoErro(argumentos) {
    return argumentos
        .map(a => {
            if (a instanceof Error) return a.stack || a.message;

            if (typeof a === "string") return a;

            try {
                return JSON.stringify(a);
            } catch {
                return String(a);
            }
        })
        .join(" ")
        .slice(0, 1800);
}

let ganchoInstalado = false;

function instalarGancho() {
    if (ganchoInstalado) return;

    ganchoInstalado = true;

    const original = console.error.bind(console);

    console.error = (...argumentos) => {
        try {
            erros.push({ em: Date.now(), texto: textoDoErro(argumentos) });

            if (erros.length > MAX_ERROS) erros.shift();
        } catch { /* nunca atrapalha o log normal */ }

        original(...argumentos);
    };
}

function listarErros() {
    return [...erros].reverse();
}

function limparErros() {
    erros.length = 0;
}

// ---------------------------------------------------
// 📈 USO DOS COMANDOS
// ---------------------------------------------------

let tabelaUsoPronta = null;
let pendentes = new Map();

function diaBrasilia(data = new Date()) {
    // YYYY-MM-DD no fuso de Brasília
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(data);
}

function prepararUso() {
    if (!tabelaUsoPronta) {
        tabelaUsoPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS uso_comandos (
                dia DATE NOT NULL,
                comando VARCHAR(64) NOT NULL,
                qtd INT NOT NULL DEFAULT 0,
                PRIMARY KEY (dia, comando)
            )
        `).catch(erro => {
            tabelaUsoPronta = null;
            throw erro;
        });
    }

    return tabelaUsoPronta;
}

function registrarUso(comando) {
    const nome = String(comando || "").toLowerCase().slice(0, 64);

    if (!nome) return;

    const chave = `${diaBrasilia()}|${nome}`;

    pendentes.set(chave, (pendentes.get(chave) || 0) + 1);
}

async function gravarUso() {
    if (!pendentes.size) return;

    const lote = pendentes;

    pendentes = new Map();

    try {
        await prepararUso();

        for (const [chave, qtd] of lote) {
            const [dia, comando] = chave.split("|");

            await mysqlPool.query(
                `INSERT INTO uso_comandos (dia, comando, qtd) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE qtd = qtd + VALUES(qtd)`,
                [dia, comando, qtd]
            );
        }
    } catch (erro) {
        // devolve para tentar de novo na próxima gravação
        for (const [chave, qtd] of lote) pendentes.set(chave, (pendentes.get(chave) || 0) + qtd);

        console.error("❌ Erro ao gravar o uso dos comandos:", erro);
    }
}

async function usoDosComandos(dias = 7) {
    await gravarUso();
    await prepararUso();

    dias = Math.min(90, Math.max(1, Number(dias) || 7));

    const desde = diaBrasilia(new Date(Date.now() - (dias - 1) * 86400000));

    const [porComando] = await mysqlPool.query(
        `SELECT comando, SUM(qtd) AS total FROM uso_comandos
         WHERE dia >= ? GROUP BY comando ORDER BY total DESC LIMIT 25`,
        [desde]
    );

    const [porDia] = await mysqlPool.query(
        `SELECT DATE_FORMAT(dia, '%Y-%m-%d') AS dia, SUM(qtd) AS total FROM uso_comandos
         WHERE dia >= ? GROUP BY dia ORDER BY dia`,
        [desde]
    );

    return {
        dias,
        total: porDia.reduce((s, l) => s + Number(l.total), 0),
        comandos: porComando.map(l => ({ comando: l.comando, total: Number(l.total) })),
        porDia: porDia.map(l => ({ dia: l.dia, total: Number(l.total) }))
    };
}

// ---------------------------------------------------
// 🚫 BLOQUEIOS (usuários e servidores)
// ---------------------------------------------------

let tabelaBloqueioPronta = null;
let bloqueados = { usuario: new Map(), servidor: new Map() };
let carregadoEm = 0;

function prepararBloqueios() {
    if (!tabelaBloqueioPronta) {
        tabelaBloqueioPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS bloqueios (
                tipo VARCHAR(10) NOT NULL,
                id VARCHAR(30) NOT NULL,
                motivo VARCHAR(200) NULL,
                criado_em BIGINT NOT NULL DEFAULT 0,
                PRIMARY KEY (tipo, id)
            )
        `).catch(erro => {
            tabelaBloqueioPronta = null;
            throw erro;
        });
    }

    return tabelaBloqueioPronta;
}

async function carregarBloqueios() {
    await prepararBloqueios();

    const [linhas] = await mysqlPool.query("SELECT tipo, id, motivo, criado_em FROM bloqueios");

    const novo = { usuario: new Map(), servidor: new Map() };

    for (const l of linhas) {
        if (novo[l.tipo]) novo[l.tipo].set(String(l.id), { motivo: l.motivo || "", criadoEm: Number(l.criado_em) });
    }

    bloqueados = novo;
    carregadoEm = Date.now();
}

// Consulta rápida (usa a lista em memória, que se atualiza sozinha a cada 60 s)
function estaBloqueado(userId, guildId) {
    if (Date.now() - carregadoEm > 60000) {
        carregadoEm = Date.now(); // evita várias cargas ao mesmo tempo
        carregarBloqueios().catch(erro => console.error("❌ Erro ao carregar bloqueios:", erro));
    }

    if (userId && bloqueados.usuario.has(String(userId))) return "usuario";
    if (guildId && bloqueados.servidor.has(String(guildId))) return "servidor";

    return null;
}

async function listarBloqueios() {
    await carregarBloqueios();

    const lista = tipo => [...bloqueados[tipo].entries()].map(([id, d]) => ({ id, ...d }));

    return { usuarios: lista("usuario"), servidores: lista("servidor") };
}

async function bloquear(tipo, id, motivo) {
    if (tipo !== "usuario" && tipo !== "servidor") return { erro: "Tipo inválido." };
    if (!/^\d{15,25}$/.test(String(id || ""))) return { erro: "ID inválido (só números)." };

    await prepararBloqueios();

    await mysqlPool.query(
        `INSERT INTO bloqueios (tipo, id, motivo, criado_em) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE motivo = VALUES(motivo)`,
        [tipo, String(id), String(motivo || "").slice(0, 200) || null, Date.now()]
    );

    await carregarBloqueios();

    return { ok: true };
}

async function desbloquear(tipo, id) {
    if (tipo !== "usuario" && tipo !== "servidor") return { erro: "Tipo inválido." };

    await prepararBloqueios();
    await mysqlPool.query("DELETE FROM bloqueios WHERE tipo = ? AND id = ?", [tipo, String(id)]);
    await carregarBloqueios();

    return { ok: true };
}

// ---------------------------------------------------
// ⏱️ INÍCIO
// ---------------------------------------------------

instalarGancho();

setInterval(() => { gravarUso().catch(() => { }); }, 60000).unref();

// grava o que sobrou quando o bot é desligado normalmente
for (const sinal of ["SIGTERM", "SIGINT"]) {
    process.once(sinal, () => {
        // espera até 3 s para gravar; depois sai de qualquer jeito
        Promise.race([gravarUso(), new Promise(r => setTimeout(r, 3000))]).finally(() => process.exit(0));
    });
}

module.exports = {
    listarErros,
    limparErros,
    registrarUso,
    usoDosComandos,
    estaBloqueado,
    listarBloqueios,
    bloquear,
    desbloquear,
    carregarBloqueios
};
