// =====================================================
// 🎨 COR DO CARGO DO BOT
// =====================================================
// Ao ENTRAR em um servidor, o bot pinta o próprio cargo com a cor
// padrão (roxo). Depois disso ele nunca mais mexe sozinho: o servidor
// pode trocar a cor nas configurações do Discord, e só volta para o
// roxo se alguém clicar em "Redefinir" no site.

const { Events } = require("discord.js");

const COR_PADRAO = 0x8B7BFF;
const JANELA_ENTRADA_MS = 2 * 60 * 1000; // só conta como "acabou de entrar"

async function aplicar(guild) {
    const membro = guild.members.me || await guild.members.fetchMe().catch(() => null);
    const cargo = membro?.roles?.botRole;

    if (!cargo) return { erro: "Não encontrei o cargo do bot neste servidor." };

    if (cargo.color === COR_PADRAO) return { ok: true };

    try {
        await cargo.edit({ colors: { primaryColor: COR_PADRAO }, reason: "Cor padrão do cargo do bot" });
    } catch (e) {
        const motivo = String(e?.rawError?.message || e?.message || "").slice(0, 120);

        return { erro: "O Discord não deixou o bot mudar a cor do próprio cargo" + (motivo ? `: ${motivo}` : ".") + " (ele precisa da permissão Gerenciar Cargos)." };
    }

    return { ok: true };
}

// Volta o nome do cargo do bot para o nome original do bot (é assim que o Discord cria o cargo).
async function aplicarNome(guild) {
    const membro = guild.members.me || await guild.members.fetchMe().catch(() => null);
    const cargo = membro?.roles?.botRole;

    if (!cargo) return { erro: "Não encontrei o cargo do bot neste servidor." };

    const nome = guild.client.user.username;

    if (cargo.name === nome) return { ok: true };

    try {
        await cargo.edit({ name: nome, reason: "Nome padrão do cargo do bot" });
    } catch (e) {
        const motivo = String(e?.rawError?.message || e?.message || "").slice(0, 120);

        return { erro: "O Discord não deixou o bot mudar o nome do próprio cargo" + (motivo ? `: ${motivo}` : ".") + " (ele precisa da permissão Gerenciar Cargos)." };
    }

    return { ok: true };
}

function iniciar(client) {
    client.on(Events.GuildCreate, guild => {
        // ignora o "carregamento" de servidores antigos: só vale para entrada nova
        if (!guild.joinedTimestamp || Date.now() - guild.joinedTimestamp > JANELA_ENTRADA_MS) return;

        aplicar(guild).then(r => {
            if (r?.erro) console.error(`Cor do cargo (${guild.name}):`, r.erro);
        }).catch(e => console.error("Cor do cargo:", e?.message || e));
    });
}

module.exports = { aplicar, aplicarNome, iniciar, COR_PADRAO };
