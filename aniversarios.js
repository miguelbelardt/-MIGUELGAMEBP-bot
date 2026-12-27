// =====================================================
// 🎂 ANIVERSÁRIOS
// =====================================================
// Cada pessoa define o dia e o mês uma vez (/aniversario definir) e vale em todos os
// servidores. No site, cada servidor escolhe o canal, a mensagem, a hora e um cargo
// opcional que fica 24 horas. A data de hoje segue o horário de Brasília.

const { EmbedBuilder } = require("discord.js");

const { mysqlPool } = require("./database/database.js");
const cfg = require("./modulosConfig.js");

const NOME = "aniversarios";
const MS_DIA = 24 * 60 * 60 * 1000;

const ESQUEMA = [
    { chave: "ativo", tipo: "bool", rotulo: "Ligar os parabéns automáticos", padrao: false },
    { chave: "canal", tipo: "canal", rotulo: "Canal dos parabéns" },
    { chave: "mensagem", tipo: "texto", rotulo: "Mensagem", dica: "Use {usuario} para marcar a pessoa e {servidor} para o nome do servidor.", padrao: "🎂 Hoje é aniversário de {usuario}! Parabéns, muita saúde e felicidades! 🎉🥳", max_len: 300 },
    { chave: "hora", tipo: "numero", rotulo: "Hora do aviso (horário de Brasília)", dica: "O bot avisa a partir dessa hora (0 a 23).", padrao: 9, min: 0, max: 23 },
    { chave: "cargo", tipo: "cargo", rotulo: "Cargo do aniversariante (opcional)", dica: "Fica 24 horas com a pessoa. O cargo do bot precisa estar acima dele." }
];

const PADRAO = cfg.padraoDoEsquema(ESQUEMA);

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

let tabelasProntas = null;

function prepararTabelas() {
    if (!tabelasProntas) {
        tabelasProntas = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS aniversarios_usuarios (
                user_id VARCHAR(30) NOT NULL PRIMARY KEY,
                dia TINYINT NOT NULL,
                mes TINYINT NOT NULL,
                INDEX idx_data (mes, dia)
            )
        `).then(() => mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS aniversarios_cargos (
                guild_id VARCHAR(30) NOT NULL,
                user_id VARCHAR(30) NOT NULL,
                cargo_id VARCHAR(30) NOT NULL,
                remover_em BIGINT NOT NULL,
                PRIMARY KEY (guild_id, user_id)
            )
        `)).catch(erro => {
            tabelasProntas = null;
            throw erro;
        });
    }

    return tabelasProntas;
}

// ---------- datas ----------

function bissexto(ano) {
    return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

function diasNoMes(mes, ano = 2024) {
    return [31, bissexto(ano) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1];
}

function dataValida(dia, mes) {
    return Number.isInteger(dia) && Number.isInteger(mes) && mes >= 1 && mes <= 12 && dia >= 1 && dia <= diasNoMes(mes, 2024);
}

// "Agora" em Brasília (UTC-3), como partes numéricas.
function hojeBrasilia(agora = Date.now()) {
    const d = new Date(agora - 3 * 60 * 60 * 1000);

    return {
        ano: d.getUTCFullYear(),
        mes: d.getUTCMonth() + 1,
        dia: d.getUTCDate(),
        hora: d.getUTCHours(),
        chave: d.toISOString().slice(0, 10)
    };
}

// Quem faz 29/02 comemora em 28/02 nos anos não bissextos.
function ehHoje(dia, mes, hoje) {
    if (dia === hoje.dia && mes === hoje.mes) return true;

    return dia === 29 && mes === 2 && !bissexto(hoje.ano) && hoje.dia === 28 && hoje.mes === 2;
}

// Quantos dias faltam (0 = hoje).
function diasAte(dia, mes, hoje) {
    const dataHoje = Date.UTC(hoje.ano, hoje.mes - 1, hoje.dia);

    for (const ano of [hoje.ano, hoje.ano + 1]) {
        let d = dia;

        if (dia === 29 && mes === 2 && !bissexto(ano)) d = 28;

        const alvo = Date.UTC(ano, mes - 1, d);

        if (alvo >= dataHoje) return Math.round((alvo - dataHoje) / MS_DIA);
    }

    return 365;
}

const formatarData = (dia, mes) => `${String(dia).padStart(2, "0")} de ${MESES[mes - 1]}`;

// ---------- dados ----------

async function definir(userId, dia, mes) {
    if (!dataValida(dia, mes)) return { erro: "Essa data não existe. Confira o dia e o mês." };

    await prepararTabelas();

    await mysqlPool.query(
        `INSERT INTO aniversarios_usuarios (user_id, dia, mes) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE dia = VALUES(dia), mes = VALUES(mes)`,
        [String(userId), dia, mes]
    );

    return { dia, mes };
}

async function remover(userId) {
    await prepararTabelas();

    const [r] = await mysqlPool.query("DELETE FROM aniversarios_usuarios WHERE user_id = ?", [String(userId)]);

    return r.affectedRows > 0;
}

async function buscar(userId) {
    await prepararTabelas();

    const [l] = await mysqlPool.query("SELECT dia, mes FROM aniversarios_usuarios WHERE user_id = ?", [String(userId)]);

    return l[0] ? { dia: Number(l[0].dia), mes: Number(l[0].mes) } : null;
}

// Próximos aniversários de quem está no servidor.
async function proximos(guild, limite = 10, agora = Date.now()) {
    await prepararTabelas();

    const hoje = hojeBrasilia(agora);
    const [linhas] = await mysqlPool.query("SELECT user_id, dia, mes FROM aniversarios_usuarios");

    const ordenados = linhas
        .map(l => ({ id: l.user_id, dia: Number(l.dia), mes: Number(l.mes) }))
        .map(l => ({ ...l, faltam: diasAte(l.dia, l.mes, hoje) }))
        .sort((a, b) => a.faltam - b.faltam);

    const achados = [];

    // Confere em lotes (o servidor pode ter só parte das pessoas cadastradas).
    for (let i = 0; i < ordenados.length && achados.length < limite; i += 100) {
        const lote = ordenados.slice(i, i + 100);
        const membros = await guild.members.fetch({ user: lote.map(l => l.id) }).catch(() => null);

        if (!membros) break;

        for (const l of lote) {
            if (membros.has(l.id)) achados.push(l);
        }
    }

    return achados.slice(0, limite);
}

// ---------- parabéns automáticos ----------

async function tirarCargosVencidos(client, agora) {
    const [vencidos] = await mysqlPool.query("SELECT guild_id, user_id, cargo_id FROM aniversarios_cargos WHERE remover_em <= ?", [agora]);

    for (const v of vencidos) {
        const guild = client.guilds.cache.get(v.guild_id);
        const membro = guild && await guild.members.fetch(v.user_id).catch(() => null);

        if (membro) await membro.roles.remove(v.cargo_id, "Fim do aniversário").catch(() => { });

        await mysqlPool.query("DELETE FROM aniversarios_cargos WHERE guild_id = ? AND user_id = ?", [v.guild_id, v.user_id]);
    }
}

async function parabenizar(guild, config, aniversariantes, agora) {
    const canal = guild.channels.cache.get(config.canal);

    if (!canal?.isTextBased()) return;

    for (const { id } of aniversariantes.slice(0, 50)) {
        const membro = await guild.members.fetch(id).catch(() => null);

        if (!membro || membro.user.bot) continue;

        const texto = String(config.mensagem || PADRAO.mensagem)
            .replaceAll("{usuario}", `<@${id}>`)
            .replaceAll("{servidor}", guild.name);

        await canal.send({ content: texto, allowedMentions: { users: [id] } }).catch(() => { });

        if (config.cargo) {
            const deu = await membro.roles.add(config.cargo, "Aniversário").then(() => true, () => false);

            if (deu) {
                await mysqlPool.query(
                    `INSERT INTO aniversarios_cargos (guild_id, user_id, cargo_id, remover_em) VALUES (?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE cargo_id = VALUES(cargo_id), remover_em = VALUES(remover_em)`,
                    [guild.id, id, config.cargo, agora + MS_DIA]
                );
            }
        }
    }
}

async function verificar(client, agora = Date.now()) {
    await prepararTabelas();
    await tirarCargosVencidos(client, agora);

    const hoje = hojeBrasilia(agora);

    const [linhas] = await mysqlPool.query(
        "SELECT user_id, dia, mes FROM aniversarios_usuarios WHERE (mes = ? AND dia = ?) OR (mes = 2 AND dia = 29)",
        [hoje.mes, hoje.dia]
    );

    const doDia = linhas
        .map(l => ({ id: l.user_id, dia: Number(l.dia), mes: Number(l.mes) }))
        .filter(l => ehHoje(l.dia, l.mes, hoje));

    for (const guild of client.guilds.cache.values()) {
        const config = await cfg.ler(guild.id, NOME, PADRAO);

        if (!config.ativo || !config.canal || hoje.hora < config.hora || config._feito === hoje.chave) continue;

        // Marca antes de enviar: se algo falhar no meio, não repete os parabéns.
        await cfg.mesclar(guild.id, NOME, PADRAO, { _feito: hoje.chave });

        if (doDia.length) await parabenizar(guild, config, doDia, agora);
    }
}

function iniciar(client) {
    const rodar = () => verificar(client).catch(e => console.error("❌ Aniversários:", e?.message || e));

    setTimeout(rodar, 30 * 1000).unref();
    setInterval(rodar, 10 * 60 * 1000).unref();
}

function validarExtra(config) {
    if (config.ativo && !config.canal) return "Escolha o canal dos parabéns para ligar.";

    return null;
}

function embedProximos(lista, hoje) {
    const linhas = lista.map(l =>
        `${l.faltam === 0 ? "🎉" : "🎂"} <@${l.id}> — **${formatarData(l.dia, l.mes)}**${l.faltam === 0 ? " (**hoje!**)" : l.faltam === 1 ? " (amanhã)" : ` (em ${l.faltam} dias)`}`
    );

    return new EmbedBuilder()
        .setColor(0xFF69B4)
        .setTitle("🎂 Próximos aniversários")
        .setDescription(linhas.join("\n"));
}

module.exports = {
    TITULO: "🎂 Aniversários",
    INTRO: "O bot dá os parabéns no canal escolhido no dia do aniversário de cada pessoa. Cada um cadastra a própria data com /aniversario definir (vale em todos os servidores).",
    ESQUEMA,
    PADRAO,
    validarExtra,
    iniciar,
    definir,
    remover,
    buscar,
    proximos,
    embedProximos,
    formatarData,
    dataValida,
    hojeBrasilia,
    _teste: { diasAte, ehHoje, verificar, tirarCargosVencidos }
};
