// =====================================================
// 🎨 PERFIL PERSONALIZADO DO BOT (só servidor Premium)
// =====================================================
// Usa o "perfil do bot por servidor" do Discord: nome (apelido),
// foto e banner mudam só naquele servidor. Nada do bot em outros
// servidores é alterado.

const { Routes } = require("discord.js");
const { mysqlPool } = require("./database/database.js");
const { getPremiumServidor } = require("./database/premiumServidor.js");

const MAX_IMAGEM = { avatar: 1024 * 1024, banner: 2 * 1024 * 1024 }; // bytes (já decodificados)
const FORMATO = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/=]+)$/;
const INTERVALO_VARREDURA_MS = 30 * 60 * 1000;

let tabelaPronta = null;

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS premium_perfil_servidor (
                guild_id VARCHAR(30) PRIMARY KEY,
                atualizado_em BIGINT NOT NULL
            )
        `).catch(e => { tabelaPronta = null; throw e; });
    }

    return tabelaPronta;
}

function cdn(guildId, userId, tipo, hash) {
    if (!hash) return null;

    const pasta = tipo === "avatar" ? "avatars" : "banners";
    const ext = String(hash).startsWith("a_") ? "gif" : "png";

    return `https://cdn.discordapp.com/guilds/${guildId}/users/${userId}/${pasta}/${hash}.${ext}?size=512`;
}

async function ler(guild, userId) {
    const premium = await getPremiumServidor(guild.id);
    const meuId = guild.client.user.id;
    let membro = {};

    try {
        membro = await guild.client.rest.get(Routes.guildMember(guild.id, meuId));
    } catch { /* mostra vazio */ }

    return {
        ativo: premium.ativo,
        nome: membro.nick || "",
        bio: membro.bio || "",
        avatar: cdn(guild.id, meuId, "avatar", membro.avatar),
        banner: cdn(guild.id, meuId, "banner", membro.banner),
        padrao: guild.client.user.username
    };
}

function validarImagem(valor, tipo) {
    const m = FORMATO.exec(String(valor));

    if (!m) return `A ${tipo === "avatar" ? "foto" : "imagem do banner"} precisa ser PNG, JPG, GIF ou WEBP.`;

    // tamanho real = 3/4 do base64
    if (Math.floor(m[2].length * 3 / 4) > MAX_IMAGEM[tipo]) return `A ${tipo === "avatar" ? "foto" : "imagem do banner"} é grande demais.`;

    return null;
}

async function salvar(guild, corpo) {
    const premium = await getPremiumServidor(guild.id);

    if (!premium.ativo) return { erro: "Só servidores com Premium podem personalizar o bot." };

    const corpoDiscord = {};

    if (corpo.nome !== undefined) {
        const nome = String(corpo.nome ?? "").trim();

        if (nome.length > 32) return { erro: "O nome pode ter no máximo 32 caracteres." };
        if (/@(everyone|here)|<@/i.test(nome)) return { erro: "O nome não pode ter menções." };

        corpoDiscord.nick = nome || null; // vazio volta ao nome padrão
    }

    if (corpo.bio !== undefined) {
        const bio = String(corpo.bio ?? "").trim();

        if (bio.length > 190) return { erro: "A bio pode ter no máximo 190 caracteres." };
        if (/@(everyone|here)|<@/i.test(bio)) return { erro: "A bio não pode ter menções." };

        corpoDiscord.bio = bio || null; // vazio volta à bio padrão
    }

    for (const tipo of ["avatar", "banner"]) {
        const v = corpo[tipo];

        if (v === undefined) continue;

        if (v === null) {
            corpoDiscord[tipo] = null; // volta ao padrão
            continue;
        }

        const problema = validarImagem(v, tipo);

        if (problema) return { erro: problema };

        corpoDiscord[tipo] = v;
    }

    if (!Object.keys(corpoDiscord).length) return { erro: "Nada para alterar." };

    try {
        await guild.client.rest.patch(Routes.guildMember(guild.id, "@me"), { body: corpoDiscord });
    } catch (e) {
        const motivo = String(e?.rawError?.message || e?.message || "").slice(0, 160);

        return { erro: "O Discord recusou a mudança" + (motivo ? `: ${motivo}` : ".") + " (ele limita trocas muito seguidas de foto/banner)." };
    }

    await prepararTabela();
    await mysqlPool.query(
        "REPLACE INTO premium_perfil_servidor (guild_id, atualizado_em) VALUES (?, ?)",
        [guild.id, Date.now()]
    );

    return { ok: true };
}

// Volta nome, foto, banner e bio ao padrão naquele servidor
async function resetar(client, guildId) {
    try {
        await client.rest.patch(Routes.guildMember(guildId, "@me"), { body: { nick: null, avatar: null, banner: null, bio: null } });
    } catch { /* servidor saiu / sem permissão: segue e limpa o registro */ }

    await prepararTabela();
    await mysqlPool.query("DELETE FROM premium_perfil_servidor WHERE guild_id = ?", [guildId]);
}

// Quem perdeu o Premium volta ao perfil padrão
async function varrer(client) {
    try {
        await prepararTabela();

        const [linhas] = await mysqlPool.query("SELECT guild_id FROM premium_perfil_servidor");

        for (const { guild_id: id } of linhas) {
            const premium = await getPremiumServidor(id);

            if (!premium.ativo) await resetar(client, id);
        }
    } catch (e) {
        console.error("Varredura do perfil Premium:", e?.message || e);
    }
}

function iniciar(client) {
    varrer(client);
    setInterval(() => varrer(client), INTERVALO_VARREDURA_MS).unref?.();
}

module.exports = { ler, salvar, resetar, iniciar, varrer };
