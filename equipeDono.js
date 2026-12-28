// =====================================================
// 👥 EQUIPE DA ÁREA DO DONO
// =====================================================
// O dono do bot adiciona pessoas pelo ID do Discord e escolhe, aba por aba,
// se cada uma fica sem acesso, só vê (1) ou também gerencia (2) — como no Aternos.
// Regras fixas: a aba "Equipe" é só do dono; o dono não entra na lista; qualquer rota
// que não esteja no mapa abaixo é negada para a equipe.

const { mysqlPool } = require("./database/database.js");

const ID_VALIDO = /^\d{15,25}$/;
const MAX_PESSOAS = 25;
const VALIDADE_CACHE_MS = 30 * 1000;

const ABAS = [
    { id: "monitor", nome: "📊 Monitor" },
    { id: "servidores", nome: "🏰 Servidores" },
    { id: "premium", nome: "💎 Premium" },
    { id: "erros", nome: "❌ Erros" },
    { id: "uso", nome: "📈 Comandos" },
    { id: "bloqueios", nome: "🚫 Bloqueios" },
    { id: "economia", nome: "💰 Economia" },
    { id: "avisos", nome: "📣 Avisos" },
    { id: "transmissao", nome: "🔴 Transmissão" },
    { id: "console", nome: "💬 Console" },
    { id: "anuncios", nome: "📢 Anúncios do site" }
];

// primeiro pedaço da rota (/api/dono/<recurso>) -> aba que controla o acesso
const ROTA_PARA_ABA = {
    monitor: "monitor",
    servidores: "servidores",
    premium: "premium",
    erros: "erros",
    uso: "uso",
    bloqueios: "bloqueios",
    economia: "economia",
    aviso: "avisos",
    adms: "avisos",
    transmissao: "transmissao",
    console: "console",
    anuncios: "anuncios"
};

const NOMES_ABAS = new Set(ABAS.map(a => a.id));

let tabelaPronta = null;
const cache = new Map();

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS dono_equipe (
                user_id VARCHAR(30) NOT NULL PRIMARY KEY,
                permissoes TEXT NOT NULL,
                adicionado_em BIGINT NOT NULL
            )
        `).then(() => mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS dono_equipe_log (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                user_id VARCHAR(30) NOT NULL,
                metodo VARCHAR(10) NOT NULL,
                rota VARCHAR(120) NOT NULL,
                em BIGINT NOT NULL,
                INDEX idx_em (em)
            )
        `)).catch(erro => {
            tabelaPronta = null;
            throw erro;
        });
    }

    return tabelaPronta;
}

const GUARDAR_LOG_MS = 30 * 24 * 60 * 60 * 1000;
let registrosDesdeLimpeza = 0;

// Anota uma alteração feita por alguém da equipe. Guarda só a ação e a rota (sem o conteúdo).
async function registrar(userId, metodo, partes) {
    await prepararTabela();

    const rota = (Array.isArray(partes) ? partes : []).slice(0, 4).join("/").slice(0, 120);

    await mysqlPool.query(
        "INSERT INTO dono_equipe_log (user_id, metodo, rota, em) VALUES (?, ?, ?, ?)",
        [String(userId), String(metodo).slice(0, 10), rota, Date.now()]
    );

    if (++registrosDesdeLimpeza >= 50) {
        registrosDesdeLimpeza = 0;

        await mysqlPool.query("DELETE FROM dono_equipe_log WHERE em < ?", [Date.now() - GUARDAR_LOG_MS]);
    }
}

function limparPermissoes(bruto) {
    const saida = {};

    if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return saida;

    for (const [aba, nivel] of Object.entries(bruto)) {
        const n = Number(nivel);

        if (NOMES_ABAS.has(aba) && (n === 1 || n === 2)) saida[aba] = n;
    }

    return saida;
}

// Permissões de uma pessoa da equipe ({aba: 1|2}) ou null se ela não está na lista.
async function permissoesDe(userId) {
    const id = String(userId);
    const guardado = cache.get(id);

    if (guardado && Date.now() - guardado.em < VALIDADE_CACHE_MS) return guardado.perms;

    await prepararTabela();

    const [linhas] = await mysqlPool.query("SELECT permissoes FROM dono_equipe WHERE user_id = ?", [id]);

    let perms = null;

    if (linhas[0]) {
        try {
            perms = limparPermissoes(JSON.parse(linhas[0].permissoes));
        } catch {
            perms = {};
        }
    }

    cache.set(id, { em: Date.now(), perms });

    return perms;
}

// Esta pessoa da equipe pode fazer este pedido? Devolve { ok } ou { ok:false, motivo }.
async function pode(userId, recurso, metodo) {
    const aba = Object.prototype.hasOwnProperty.call(ROTA_PARA_ABA, recurso) ? ROTA_PARA_ABA[recurso] : null;

    if (!aba) return { ok: false, motivo: "Você não tem acesso a esta área." };

    const perms = await permissoesDe(userId);
    const nivel = perms?.[aba] || 0;

    if (nivel === 0) return { ok: false, motivo: "Você não tem acesso a esta aba." };

    const precisa = metodo === "GET" ? 1 : 2;

    if (nivel < precisa) return { ok: false, motivo: "Você só tem acesso para ver esta aba, não para alterar." };

    return { ok: true };
}

async function infoDaPessoa(client, id) {
    const u = await client.users.fetch(id).catch(() => null);

    return u
        ? { id, nome: u.globalName || u.username, usuario: u.username, avatar: u.displayAvatarURL?.({ extension: "png", size: 64 }) || null, existe: true }
        : { id, nome: "Pessoa não encontrada", usuario: "", avatar: null, existe: false };
}

async function listar(client) {
    await prepararTabela();

    const [linhas] = await mysqlPool.query("SELECT user_id, permissoes FROM dono_equipe ORDER BY adicionado_em ASC");

    const pessoas = [];

    for (const l of linhas) {
        let perms = {};

        try { perms = limparPermissoes(JSON.parse(l.permissoes)); } catch { }

        pessoas.push({ ...(await infoDaPessoa(client, l.user_id)), permissoes: perms });
    }

    const [recentes] = await mysqlPool.query("SELECT user_id, metodo, rota, em FROM dono_equipe_log ORDER BY id DESC LIMIT 50");
    const nomes = new Map(pessoas.map(p => [p.id, p.nome]));
    const atividade = [];

    for (const l of recentes) {
        if (!nomes.has(l.user_id)) nomes.set(l.user_id, (await infoDaPessoa(client, l.user_id)).nome);

        atividade.push({ id: l.user_id, nome: nomes.get(l.user_id), metodo: l.metodo, rota: l.rota, em: Number(l.em) });
    }

    return { pessoas, abas: ABAS, max: MAX_PESSOAS, atividade };
}

async function salvarPessoa(id, permissoes) {
    await prepararTabela();

    await mysqlPool.query(
        `INSERT INTO dono_equipe (user_id, permissoes, adicionado_em) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE permissoes = VALUES(permissoes)`,
        [id, JSON.stringify(permissoes), Date.now()]
    );

    cache.delete(id);
}

// Rota /api/dono/equipe (a checagem de "só o dono" é feita no painelApi.js).
async function rota({ metodo, partes, corpo, client, ehDono }) {
    const erro = (mensagem, status = 400) => ({ status, dados: { erro: mensagem } });
    const [, id] = partes; // partes[0] === "equipe"

    if (metodo === "GET" && !id) return { status: 200, dados: await listar(client) };

    if (metodo === "POST" && !id) {
        const novo = String(corpo?.id || "").trim();

        if (!ID_VALIDO.test(novo)) return erro("Esse ID não parece um ID do Discord (só números, 17 a 20 dígitos).");

        if (await ehDono(novo)) return erro("Essa pessoa já é dona do bot.");

        const [existentes] = await mysqlPool.query("SELECT user_id FROM dono_equipe");

        if (existentes.length >= MAX_PESSOAS && !existentes.some(e => e.user_id === novo)) {
            return erro(`A equipe pode ter no máximo ${MAX_PESSOAS} pessoas.`);
        }

        if (!(await infoDaPessoa(client, novo)).existe) return erro("Não encontrei essa pessoa no Discord. Confira o ID.");

        await salvarPessoa(novo, limparPermissoes(corpo?.permissoes));

        return { status: 200, dados: await listar(client) };
    }

    if (metodo === "PUT" && id) {
        if (!ID_VALIDO.test(id)) return erro("ID inválido.");

        const [linhas] = await mysqlPool.query("SELECT user_id FROM dono_equipe WHERE user_id = ?", [id]);

        if (!linhas[0]) return erro("Essa pessoa não está na equipe.", 404);

        await salvarPessoa(id, limparPermissoes(corpo?.permissoes));

        return { status: 200, dados: await listar(client) };
    }

    if (metodo === "DELETE" && id) {
        if (!ID_VALIDO.test(id)) return erro("ID inválido.");

        await prepararTabela();
        await mysqlPool.query("DELETE FROM dono_equipe WHERE user_id = ?", [id]);

        cache.delete(id);

        return { status: 200, dados: await listar(client) };
    }

    return erro("Pedido inválido.", 405);
}

module.exports = { registrar, ABAS, ROTA_PARA_ABA, permissoesDe, pode, rota, limparPermissoes };
