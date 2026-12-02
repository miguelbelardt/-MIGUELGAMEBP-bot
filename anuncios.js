// =====================================================
// 📢 ANÚNCIOS DO SITE (faixa na página do Daily)
// =====================================================
// Só o dono do bot cria/edita (pelo painel do site). Qualquer visitante lê
// os que estão ativos. Os dados ficam no banco, então não precisa mexer em
// código nem fazer deploy para trocar um anúncio.

const { mysqlPool } = require("./database/database.js");

const TIPOS = ["novidade", "aviso", "evento", "info"];
const MAX_TOTAL = 20;
const MAX_VISIVEIS = 3;

let tabelaPronta = false;

async function prepararTabela() {
    if (tabelaPronta) return;

    await mysqlPool.query(`
        CREATE TABLE IF NOT EXISTS site_anuncios (
            id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
            titulo VARCHAR(80) NOT NULL,
            texto VARCHAR(500) NOT NULL,
            tipo VARCHAR(20) NOT NULL DEFAULT 'novidade',
            link VARCHAR(300) NULL,
            link_texto VARCHAR(30) NULL,
            ativo TINYINT(1) NOT NULL DEFAULT 1,
            criado_em BIGINT NOT NULL DEFAULT 0
        )
    `);

    tabelaPronta = true;
}

function formatar(l) {
    return {
        id: String(l.id),
        titulo: l.titulo,
        texto: l.texto,
        tipo: l.tipo,
        link: l.link || "",
        link_texto: l.link_texto || "",
        ativo: !!l.ativo,
        criado_em: Number(l.criado_em)
    };
}

// o que qualquer visitante vê
async function listarAtivos() {
    await prepararTabela();

    const [linhas] = await mysqlPool.query(
        "SELECT * FROM site_anuncios WHERE ativo = 1 ORDER BY criado_em DESC, id DESC LIMIT ?",
        [MAX_VISIVEIS]
    );

    return linhas.map(formatar);
}

// o que o dono vê no painel
async function listarTodos() {
    await prepararTabela();

    const [linhas] = await mysqlPool.query("SELECT * FROM site_anuncios ORDER BY criado_em DESC, id DESC");

    return { anuncios: linhas.map(formatar), tipos: TIPOS, max: MAX_TOTAL, visiveis: MAX_VISIVEIS };
}

function validar(dados) {
    if (!dados || typeof dados !== "object") return { erro: "Dados inválidos." };

    const titulo = String(dados.titulo ?? "").trim();
    const texto = String(dados.texto ?? "").trim();
    const tipo = String(dados.tipo ?? "novidade");
    const link = String(dados.link ?? "").trim();
    const linkTexto = String(dados.link_texto ?? "").trim();

    if (!titulo || titulo.length > 80) return { erro: "O título precisa ter de 1 a 80 caracteres." };
    if (!texto || texto.length > 500) return { erro: "O texto precisa ter de 1 a 500 caracteres." };
    if (!TIPOS.includes(tipo)) return { erro: "Tipo inválido." };

    if (link) {
        if (link.length > 300 || !/^https:\/\/[^\s]+$/i.test(link)) return { erro: "O link precisa começar com https:// (máx. 300 caracteres)." };
        if (linkTexto.length > 30) return { erro: "O texto do botão pode ter no máximo 30 caracteres." };
    }

    return { valor: { titulo, texto, tipo, link: link || null, link_texto: link ? (linkTexto || "Saiba mais") : null, ativo: dados.ativo === false ? 0 : 1 } };
}

async function criar(dados) {
    await prepararTabela();

    const v = validar(dados);

    if (v.erro) return v;

    const [[{ total }]] = await mysqlPool.query("SELECT COUNT(*) AS total FROM site_anuncios");

    if (total >= MAX_TOTAL) return { erro: `O limite é ${MAX_TOTAL} anúncios. Exclua algum antigo.` };

    const a = v.valor;

    await mysqlPool.query(
        "INSERT INTO site_anuncios (titulo, texto, tipo, link, link_texto, ativo, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [a.titulo, a.texto, a.tipo, a.link, a.link_texto, a.ativo, Date.now()]
    );

    return { ok: true };
}

async function salvar(id, dados) {
    await prepararTabela();

    const v = validar(dados);

    if (v.erro) return v;

    const a = v.valor;

    const [r] = await mysqlPool.query(
        "UPDATE site_anuncios SET titulo = ?, texto = ?, tipo = ?, link = ?, link_texto = ?, ativo = ? WHERE id = ?",
        [a.titulo, a.texto, a.tipo, a.link, a.link_texto, a.ativo, id]
    );

    if (!r.affectedRows) return { erro: "Anúncio não encontrado." };

    return { ok: true };
}

async function excluir(id) {
    await prepararTabela();

    const [r] = await mysqlPool.query("DELETE FROM site_anuncios WHERE id = ?", [id]);

    if (!r.affectedRows) return { erro: "Anúncio não encontrado." };

    return { ok: true };
}

module.exports = { listarAtivos, listarTodos, criar, salvar, excluir, TIPOS, _teste: { validar } };
