// =====================================================
// 🧩 PAINEL GENÉRICO DOS MÓDULOS
// =====================================================
// Cada módulo (automod, aniversarios, starboard) exporta:
//   TITULO, INTRO, ESQUEMA (lista de campos), PADRAO e, opcionalmente,
//   validarExtra(config, guild) -> texto de erro ou null.
// Tipos de campo: bool, numero, texto, select, canal, cargo, cargos, canais, lista.
// O site desenha o formulário a partir do esquema; aqui validamos tudo no servidor.

const { ChannelType } = require("discord.js");

const cfg = require("./modulosConfig.js");

const MODULOS = {
    automod: require("./automod.js"),
    aniversarios: require("./aniversarios.js"),
    starboard: require("./starboard.js")
};

const ehTexto = c =>
    c?.type === ChannelType.GuildText || c?.type === ChannelType.GuildAnnouncement;

function canais(guild) {
    return [...guild.channels.cache.values()]
        .filter(ehTexto)
        .sort((a, b) => a.rawPosition - b.rawPosition)
        .map(c => ({ id: c.id, nome: c.name }));
}

function cargos(guild) {
    return [...guild.roles.cache.values()]
        .filter(c => c.id !== guild.id && !c.managed)
        .sort((a, b) => b.position - a.position)
        .map(c => ({ id: c.id, nome: c.name }));
}

function existe(nome) {
    return Object.prototype.hasOwnProperty.call(MODULOS, nome) ? MODULOS[nome] : null;
}

async function ler(guild, nome) {
    const modulo = existe(nome);

    if (!modulo) return { erro: "Módulo desconhecido.", status: 404 };

    return {
        titulo: modulo.TITULO,
        intro: modulo.INTRO,
        esquema: modulo.ESQUEMA,
        config: await cfg.ler(guild.id, nome, modulo.PADRAO),
        canais: canais(guild),
        cargos: cargos(guild)
    };
}

function limparCampo(campo, valor, guild) {
    const nomeCampo = campo.rotulo || campo.chave;

    switch (campo.tipo) {
        case "bool":
            return { valor: valor === true || valor === "true" };

        case "numero": {
            const n = Math.round(Number(valor));

            if (!Number.isFinite(n) || n < campo.min || n > campo.max) {
                return { erro: `“${nomeCampo}” precisa ficar entre ${campo.min} e ${campo.max}.` };
            }

            return { valor: n };
        }

        case "texto": {
            const t = String(valor ?? "").replace(/\r/g, "").trim();

            if (t.length > (campo.max_len || 200)) {
                return { erro: `“${nomeCampo}” passou de ${campo.max_len || 200} caracteres.` };
            }

            return { valor: t };
        }

        case "select": {
            const v = String(valor ?? "");

            if (!campo.opcoes.some(o => o.valor === v)) return { erro: `Opção inválida em “${nomeCampo}”.` };

            return { valor: v };
        }

        case "canal": {
            const v = String(valor ?? "");

            if (v && !ehTexto(guild.channels.cache.get(v))) return { erro: `Canal inválido em “${nomeCampo}”.` };

            return { valor: v };
        }

        case "cargo": {
            const v = String(valor ?? "");
            const r = v && guild.roles.cache.get(v);

            if (v && (!r || r.id === guild.id || r.managed)) return { erro: `Cargo inválido em “${nomeCampo}”.` };

            return { valor: v };
        }

        case "cargos": {
            const lista = [...new Set((Array.isArray(valor) ? valor : []).map(String))];

            if (lista.length > 25) return { erro: `Escolha no máximo 25 cargos em “${nomeCampo}”.` };

            for (const id of lista) {
                const r = guild.roles.cache.get(id);

                if (!r || r.id === guild.id) return { erro: `Cargo inválido em “${nomeCampo}”.` };
            }

            return { valor: lista };
        }

        case "canais": {
            const lista = [...new Set((Array.isArray(valor) ? valor : []).map(String))];

            if (lista.length > 50) return { erro: `Escolha no máximo 50 canais em “${nomeCampo}”.` };

            for (const id of lista) {
                if (!ehTexto(guild.channels.cache.get(id))) return { erro: `Canal inválido em “${nomeCampo}”.` };
            }

            return { valor: lista };
        }

        case "lista": {
            const bruto = Array.isArray(valor) ? valor : String(valor ?? "").split(/[\n,;]+/);
            const lista = [...new Set(bruto.map(x => String(x).trim().toLowerCase()).filter(Boolean))];

            if (lista.length > (campo.max_itens || 100)) return { erro: `“${nomeCampo}” aceita no máximo ${campo.max_itens || 100} itens.` };

            if (lista.some(x => x.length > (campo.max_len || 40))) return { erro: `Cada item de “${nomeCampo}” pode ter até ${campo.max_len || 40} caracteres.` };

            return { valor: lista };
        }

        default:
            return { erro: "Campo desconhecido." };
    }
}

async function salvar(guild, nome, corpo) {
    const modulo = existe(nome);

    if (!modulo) return { erro: "Módulo desconhecido.", status: 404 };

    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return { erro: "Dados inválidos." };

    const anterior = await cfg.ler(guild.id, nome, modulo.PADRAO);
    const novo = { ...anterior };

    for (const campo of modulo.ESQUEMA) {
        if (!(campo.chave in corpo)) continue;

        const r = limparCampo(campo, corpo[campo.chave], guild);

        if (r.erro) return { erro: r.erro };

        novo[campo.chave] = r.valor;
    }

    const problema = modulo.validarExtra ? modulo.validarExtra(novo, guild) : null;

    if (problema) return { erro: problema };

    await cfg.salvar(guild.id, nome, novo);

    return { config: novo };
}

module.exports = { MODULOS, ler, salvar, limparCampo, canais, cargos };
