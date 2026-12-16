// =====================================================
// ⭐ COMANDOS DO SERVIDOR
// =====================================================
// Cada servidor cria os próprios comandos no site (nome + resposta).
// Funcionam pelo prefixo e aparecem numa categoria do /help.

const { EmbedBuilder } = require("discord.js");
const { mysqlPool } = require("./database/database.js");

const LIMITE = 25;
const CACHE_MS = 60 * 1000;
const NOME_VALIDO = /^[a-z0-9_-]{1,32}$/;

const cache = new Map(); // guildId -> { lista, ate }
let tabelaPronta = null;

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS comandos_servidor (
                id INT AUTO_INCREMENT PRIMARY KEY,
                guild_id VARCHAR(30) NOT NULL,
                nome VARCHAR(32) NOT NULL,
                descricao VARCHAR(100) NOT NULL,
                resposta TEXT NOT NULL,
                embed TINYINT(1) NOT NULL DEFAULT 0,
                cor VARCHAR(7) NOT NULL DEFAULT '#5865F2',
                criado_em BIGINT NOT NULL,
                UNIQUE KEY uq_cmd_servidor (guild_id, nome)
            )
        `).catch(e => { tabelaPronta = null; throw e; });
    }

    return tabelaPronta;
}

async function listar(guildId) {
    const guardado = cache.get(guildId);

    if (guardado && guardado.ate > Date.now()) return guardado.lista;

    await prepararTabela();

    const [linhas] = await mysqlPool.query(
        "SELECT id, nome, descricao, resposta, embed, cor FROM comandos_servidor WHERE guild_id = ? ORDER BY nome ASC",
        [guildId]
    );

    const lista = linhas.map(l => ({ ...l, embed: !!l.embed }));

    cache.set(guildId, { lista, ate: Date.now() + CACHE_MS });

    return lista;
}

async function achar(guildId, nome) {
    return (await listar(guildId)).find(c => c.nome === nome) || null;
}

function validar(corpo, reservados) {
    const nome = String(corpo?.nome ?? "").trim().toLowerCase().replace(/^\/+/, "");
    const descricao = String(corpo?.descricao ?? "").trim().slice(0, 100) || "Comando do servidor.";
    const resposta = String(corpo?.resposta ?? "").trim();
    const embed = corpo?.embed === true;
    const cor = /^#[0-9a-f]{6}$/i.test(String(corpo?.cor ?? "")) ? String(corpo.cor) : "#5865F2";

    if (!NOME_VALIDO.test(nome)) return { erro: "O nome precisa ter de 1 a 32 caracteres: letras minúsculas, números, - ou _." };
    if (reservados.has(nome)) return { erro: `"${nome}" já é um comando do bot. Escolha outro nome.` };
    if (!resposta) return { erro: "Escreva a resposta do comando." };
    if (resposta.length > 1800) return { erro: "A resposta pode ter no máximo 1800 caracteres." };

    return { dados: { nome, descricao, resposta, embed, cor } };
}

async function criar(guildId, corpo, reservados) {
    const v = validar(corpo, reservados);

    if (v.erro) return v;

    const atuais = await listar(guildId);

    if (atuais.length >= LIMITE) return { erro: `Cada servidor pode ter até ${LIMITE} comandos.` };
    if (atuais.some(c => c.nome === v.dados.nome)) return { erro: `Já existe um comando chamado "${v.dados.nome}".` };

    const d = v.dados;

    await mysqlPool.query(
        "INSERT INTO comandos_servidor (guild_id, nome, descricao, resposta, embed, cor, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [guildId, d.nome, d.descricao, d.resposta, d.embed ? 1 : 0, d.cor, Date.now()]
    );

    cache.delete(guildId);

    return { ok: true };
}

async function editar(guildId, id, corpo, reservados) {
    const v = validar(corpo, reservados);

    if (v.erro) return v;

    const atuais = await listar(guildId);
    const atual = atuais.find(c => String(c.id) === String(id));

    if (!atual) return { erro: "Comando não encontrado." };
    if (atuais.some(c => c.nome === v.dados.nome && c.id !== atual.id)) return { erro: `Já existe um comando chamado "${v.dados.nome}".` };

    const d = v.dados;

    await mysqlPool.query(
        "UPDATE comandos_servidor SET nome = ?, descricao = ?, resposta = ?, embed = ?, cor = ? WHERE id = ? AND guild_id = ?",
        [d.nome, d.descricao, d.resposta, d.embed ? 1 : 0, d.cor, atual.id, guildId]
    );

    cache.delete(guildId);

    return { ok: true };
}

async function remover(guildId, id) {
    const atuais = await listar(guildId);
    const atual = atuais.find(c => String(c.id) === String(id));

    if (!atual) return { erro: "Comando não encontrado." };

    await mysqlPool.query("DELETE FROM comandos_servidor WHERE id = ? AND guild_id = ?", [atual.id, guildId]);

    cache.delete(guildId);

    return { ok: true };
}

// {user} {username} {server} {members} {channel}
function preencher(texto, message) {
    return String(texto)
        .replace(/\{user\}/gi, `<@${message.author.id}>`)
        .replace(/\{username\}/gi, message.member?.displayName || message.author.username)
        .replace(/\{server\}/gi, message.guild?.name || "")
        .replace(/\{members\}/gi, String(message.guild?.memberCount ?? ""))
        .replace(/\{channel\}/gi, `<#${message.channelId}>`);
}

// Mensagem pronta para responder (sem pingar ninguém)
function montarResposta(comando, message) {
    const texto = preencher(comando.resposta, message).slice(0, comando.embed ? 4000 : 2000);
    const base = { allowedMentions: { parse: [], repliedUser: false } };

    if (comando.embed) {
        return { ...base, embeds: [new EmbedBuilder().setColor(comando.cor).setDescription(texto)] };
    }

    return { ...base, content: texto };
}

module.exports = { LIMITE, listar, achar, criar, editar, remover, montarResposta, preencher };
