// =====================================================
// 💾 BACKUP DO BANCO (enviado na DM do dono)
// =====================================================
// A cada 7 dias (e quando o dono pedir na aba "Backup" do site) o bot exporta todas as
// tabelas do MySQL num arquivo .json.gz e manda na DM do dono. Colunas que parecem segredo
// (token, senha, secret, hash) NÃO entram no arquivo.

const zlib = require("zlib");
const { AttachmentBuilder } = require("discord.js");

const { mysqlPool } = require("./database/database.js");
const cfg = require("./modulosConfig.js");

const DONO_ID = String(process.env.DONO_ID || "1124140396516225044");
const SEMANA_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_LINHAS_POR_TABELA = 100000;
const MAX_BYTES_ANEXO = 24 * 1024 * 1024;
const SEGREDO = /token|senha|password|secret|hash|api_?key/i;

let rodando = false;

function trocarEspeciais(_, valor) {
    return typeof valor === "bigint" ? valor.toString() : valor;
}

// Lê todas as tabelas. Devolve { tabelas: { nome: { linhas, truncada } }, ignorados: [colunas] }.
async function exportar() {
    const [lista] = await mysqlPool.query("SHOW TABLES");
    const nomes = lista.map(l => String(Object.values(l)[0])).filter(n => /^[A-Za-z0-9_]+$/.test(n));

    const tabelas = {};
    const ignorados = [];

    for (const nome of nomes) {
        const [linhas] = await mysqlPool.query(`SELECT * FROM \`${nome}\` LIMIT ${MAX_LINHAS_POR_TABELA + 1}`);
        const truncada = linhas.length > MAX_LINHAS_POR_TABELA;

        const limpas = linhas.slice(0, MAX_LINHAS_POR_TABELA).map(l => {
            const copia = { ...l };

            for (const coluna of Object.keys(copia)) {
                if (SEGREDO.test(coluna)) {
                    delete copia[coluna];

                    if (!ignorados.includes(`${nome}.${coluna}`)) ignorados.push(`${nome}.${coluna}`);
                }
            }

            return copia;
        });

        tabelas[nome] = { linhas: limpas, truncada };
    }

    return { tabelas, ignorados };
}

// Monta o arquivo comprimido. Se passar do limite do Discord, tira as maiores tabelas.
function empacotar({ tabelas, ignorados }, agora = Date.now()) {
    const lista = Object.entries(tabelas);
    const fora = [];

    for (;;) {
        const conteudo = {
            gerado_em: new Date(agora).toISOString(),
            aviso: "Colunas de segredo (token, senha…) foram removidas.",
            colunas_removidas: ignorados,
            tabelas_de_fora_por_tamanho: fora,
            tabelas: Object.fromEntries(lista)
        };

        const gz = zlib.gzipSync(Buffer.from(JSON.stringify(conteudo, trocarEspeciais)));

        if (gz.length <= MAX_BYTES_ANEXO || !lista.length) {
            return { gz, tabelas: lista.length, fora, totalLinhas: lista.reduce((s, [, t]) => s + t.linhas.length, 0) };
        }

        // tira a tabela com mais linhas
        lista.sort((a, b) => b[1].linhas.length - a[1].linhas.length);

        fora.push(lista.shift()[0]);
    }
}

async function executar(client, agora = Date.now()) {
    if (rodando) return { erro: "Já tem um backup em andamento." };

    rodando = true;

    try {
        const dados = await exportar();
        const pacote = empacotar(dados, agora);
        const dono = await client.users.fetch(DONO_ID).catch(() => null);

        if (!dono) return { erro: "Não consegui achar o dono no Discord para enviar a DM." };

        const data = new Date(agora - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const mb = (pacote.gz.length / 1024 / 1024).toFixed(2);

        await dono.send({
            content:
                `💾 **Backup do bot** — ${pacote.tabelas} tabelas, ${pacote.totalLinhas.toLocaleString("pt-BR")} linhas (${mb} MB).` +
                (pacote.fora.length ? `\n⚠️ Ficaram de fora por tamanho: ${pacote.fora.join(", ")}.` : "") +
                (dados.ignorados.length ? `\n🔒 Colunas de segredo removidas: ${dados.ignorados.length}.` : "") +
                `\n-# Guarde este arquivo num lugar seguro: ele tem dados dos seus membros.`,
            files: [new AttachmentBuilder(pacote.gz, { name: `backup-zylvekai-${data}.json.gz` })]
        });

        await cfg.salvar("global", "backup", { ultimo: agora });

        return { ok: true, tabelas: pacote.tabelas, linhas: pacote.totalLinhas, mb: Number(mb), fora: pacote.fora };

    } catch (erro) {
        console.error("❌ Backup:", erro?.message || erro);

        return { erro: "O backup falhou (veja o console do bot). Se a sua DM estiver fechada para o bot, abra e tente de novo." };

    } finally {
        rodando = false;
    }
}

async function ultimo() {
    return Number((await cfg.ler("global", "backup", { ultimo: 0 })).ultimo) || 0;
}

function iniciar(client) {
    const checar = async () => {
        try {
            if (Date.now() - (await ultimo()) >= SEMANA_MS) await executar(client);
        } catch (e) {
            console.error("❌ Backup (agendado):", e?.message || e);
        }
    };

    setTimeout(checar, 10 * 60 * 1000).unref();
    setInterval(checar, 6 * 60 * 60 * 1000).unref();
}

async function rota({ metodo, client }) {
    if (metodo === "GET") return { status: 200, dados: { ultimo: await ultimo(), cada_dias: 7 } };

    if (metodo === "POST") {
        const r = await executar(client);

        return r.erro ? { status: 500, dados: r } : { status: 200, dados: { ...r, ultimo: await ultimo() } };
    }

    return { status: 405, dados: { erro: "Pedido inválido." } };
}

module.exports = { iniciar, executar, exportar, empacotar, rota, _teste: { SEGREDO } };
