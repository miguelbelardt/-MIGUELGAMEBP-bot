// =====================================================
// 🎆 ANO NOVO
// =====================================================
// Na virada do ano (00:00 de 1º de janeiro, horário de Brasília) o bot manda uma mensagem
// no canal das rifas globais (o mesmo configurado em Dono → 🎟️ Rifas).
// Se o bot estiver fora do ar na hora, manda assim que voltar, ainda no dia 1º.
// Cada ano é enviado uma única vez.

const { mysqlPool } = require("./database/database.js");

const BRASILIA_MS = 3 * 60 * 60 * 1000;

let tabelaPronta = null;

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS eventos_enviados (
                chave VARCHAR(60) NOT NULL PRIMARY KEY,
                enviado_em BIGINT NOT NULL
            )
        `).catch(erro => {
            tabelaPronta = null;
            throw erro;
        });
    }

    return tabelaPronta;
}

function dataBrasilia(agora = Date.now()) {
    const b = new Date(agora - BRASILIA_MS);

    return { ano: b.getUTCFullYear(), mes: b.getUTCMonth() + 1, dia: b.getUTCDate() };
}

function montarMensagem(ano) {
    return {
        embeds: [{
            title: `🎆 Feliz ${ano}! 🎉`,
            color: 0xF1C40F,
            description:
                `O **Zylvekai** deseja a todos um ano novo cheio de conquistas, boas risadas e muitas vitórias! 🥂\n\n` +
                `🎟️ As **rifas do ano** já estão abertas: use **/rifa** e tente a sorte.\n` +
                `🎁 Resgate seu **Daily** no site e ganhe 1 bilhete grátis na rifa diária.\n\n` +
                `Obrigado por fazer parte desse ano com a gente! 💜`,
            footer: { text: `Feliz ${ano}!` }
        }]
    };
}

async function verificar(client, agora = Date.now()) {
    const { ano, mes, dia } = dataBrasilia(agora);

    if (mes !== 1 || dia !== 1) return { enviou: false };

    await prepararTabela();

    const rifas = require("./rifasGlobais.js");
    const cfg = await rifas._teste.lerConfig();

    if (!cfg.canal_id) return { enviou: false, motivo: "sem canal" };

    const canal = await client.channels.fetch(cfg.canal_id).catch(() => null);

    if (!canal?.isTextBased?.()) return { enviou: false, motivo: "canal inacessível" };

    // reserva o ano antes de enviar (só uma instância envia)
    const [r] = await mysqlPool.query("INSERT IGNORE INTO eventos_enviados (chave, enviado_em) VALUES (?, ?)", [`ano-novo-${ano}`, agora]);

    if (!r.affectedRows) return { enviou: false, motivo: "já enviado" };

    try {
        await canal.send(montarMensagem(ano));

        return { enviou: true };
    } catch (e) {
        // não conseguiu enviar: libera para tentar de novo no próximo minuto
        await mysqlPool.query("DELETE FROM eventos_enviados WHERE chave = ?", [`ano-novo-${ano}`]).catch(() => { });
        console.error("❌ Mensagem de ano novo:", e?.message || e);

        return { enviou: false, motivo: "erro ao enviar" };
    }
}

const clientesOuvindo = new WeakSet();

function iniciar(client) {
    if (!client || clientesOuvindo.has(client)) return;

    clientesOuvindo.add(client);

    const rodar = () => verificar(client).catch(e => console.error("❌ Ano novo:", e?.message || e));

    setTimeout(rodar, 40 * 1000).unref?.();
    setInterval(rodar, 60 * 1000).unref?.();
}

module.exports = { iniciar, _teste: { verificar, montarMensagem, dataBrasilia } };
