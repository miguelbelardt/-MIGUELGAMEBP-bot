// =====================================================
// 🔴 STATUS "TRANSMITINDO" (configurado no site, área do dono)
// =====================================================
// O dono escolhe um nome + link (Twitch ou YouTube) + quantos dias.
// Enquanto não vence, o bot aparece "Transmitindo ..." em vez do status normal.

const { mysqlPool } = require("./database/database.js");

const DIA_MS = 24 * 60 * 60 * 1000;
const MAX_DIAS = 365;

let tabelaPronta = null;
let aoMudar = null;

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`CREATE TABLE IF NOT EXISTS status_transmissao (
            id TINYINT PRIMARY KEY,
            nome VARCHAR(128) NOT NULL,
            url VARCHAR(300) NOT NULL,
            expira_em BIGINT NOT NULL
        )`).catch(e => { tabelaPronta = null; throw e; });
    }

    return tabelaPronta;
}

// Só Twitch e YouTube aparecem como "Transmitindo" no Discord.
function validarUrl(texto) {
    let u;

    try { u = new URL(String(texto || "").trim()); } catch { return null; }

    if (u.protocol !== "https:") return null;

    const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, "");

    if (host === "twitch.tv") return u.pathname.length > 1 ? u.toString() : null;

    if (host === "youtube.com") return u.pathname.length > 1 ? u.toString() : null;

    if (host === "youtu.be") {
        const id = u.pathname.slice(1).split("/")[0];

        return /^[\w-]{6,20}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
    }

    return null;
}

async function atual(agora = Date.now()) {
    await prepararTabela();

    const [l] = await mysqlPool.query("SELECT nome, url, expira_em FROM status_transmissao WHERE id = 1");

    if (!l[0] || Number(l[0].expira_em) <= agora) return null;

    return { nome: l[0].nome, url: l[0].url, expiraEm: Number(l[0].expira_em) };
}

async function definir({ nome, url, dias }, agora = Date.now()) {
    const n = String(nome || "").replace(/\s+/g, " ").trim();
    const u = validarUrl(url);
    const d = Number(dias);

    if (!n || n.length > 128) return { erro: "Informe o nome (até 128 caracteres)." };
    if (!u) return { erro: "O link precisa ser https de Twitch (twitch.tv/canal) ou YouTube (youtube.com/watch?v=… ou youtu.be/…)." };
    if (!Number.isInteger(d) || d < 1 || d > MAX_DIAS) return { erro: `Os dias devem ser de 1 a ${MAX_DIAS}.` };

    await prepararTabela();
    await mysqlPool.query(
        `INSERT INTO status_transmissao (id, nome, url, expira_em) VALUES (1, ?, ?, ?)
         ON DUPLICATE KEY UPDATE nome = VALUES(nome), url = VALUES(url), expira_em = VALUES(expira_em)`,
        [n, u, agora + d * DIA_MS]
    );

    avisar();

    return { sucesso: true, atual: await atual(agora) };
}

async function remover() {
    await prepararTabela();
    await mysqlPool.query("DELETE FROM status_transmissao WHERE id = 1");
    avisar();

    return { sucesso: true };
}

function avisar() {
    try { aoMudar?.(); } catch { /* sem problema */ }
}

module.exports = {
    atual, definir, remover, validarUrl,
    aoMudar: fn => { aoMudar = fn; }
};
