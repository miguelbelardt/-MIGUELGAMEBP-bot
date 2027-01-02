// =====================================================
// 🎯 REGRAS DE SORTEIO (cargos)
// =====================================================
// - permitidos: se tiver algum, só quem tem PELO MENOS UM desses cargos participa
// - bloqueados: quem tem QUALQUER um desses cargos não participa
// - bonus: cada cargo dá entradas extras (somam; quem tem mais entradas tem mais chance)
// - min_dias: tempo mínimo no servidor
// Valem quando a pessoa clica em participar e de novo na hora de sortear
// (quem saiu do servidor ou perdeu o direito é ignorado).

const crypto = require("crypto");

const MAX_CARGOS = 25;
const MAX_EXTRA = 50;
const MAX_ENTRADAS = 100;
const MAX_DIAS = 3650;

function lerJson(valor) {
    if (!valor) return {};
    if (typeof valor === "object") return valor;

    try {
        return JSON.parse(valor) || {};
    } catch {
        return {};
    }
}

function ids(lista) {
    return [...new Set((Array.isArray(lista) ? lista : []).map(String).filter(x => /^\d{5,25}$/.test(x)))].slice(0, MAX_CARGOS);
}

function normalizar(bruto) {
    const r = lerJson(bruto);
    const bonus = [];
    const vistos = new Set();

    for (const b of Array.isArray(r.bonus) ? r.bonus : []) {
        const cargo = String(b?.cargo ?? "");
        const extra = Number(b?.extra);

        if (!/^\d{5,25}$/.test(cargo) || vistos.has(cargo) || !Number.isInteger(extra) || extra < 1 || extra > MAX_EXTRA) continue;

        vistos.add(cargo);
        bonus.push({ cargo, extra });

        if (bonus.length >= MAX_CARGOS) break;
    }

    const dias = Number(r.min_dias);

    return {
        permitidos: ids(r.permitidos),
        bloqueados: ids(r.bloqueados),
        bonus,
        min_dias: Number.isInteger(dias) && dias > 0 ? Math.min(dias, MAX_DIAS) : 0
    };
}

function vazia(regras) {
    const r = normalizar(regras);

    return !r.permitidos.length && !r.bloqueados.length && !r.bonus.length && !r.min_dias;
}

// Valida o que veio do painel. `existeCargo(id)` diz se o cargo é do servidor.
function validar(bruto, existeCargo) {
    if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return { erro: "Regras inválidas." };

    for (const k of Object.keys(bruto)) {
        if (!["permitidos", "bloqueados", "bonus", "min_dias"].includes(k)) return { erro: `Regra desconhecida: ${String(k).slice(0, 40)}` };
    }

    for (const k of ["permitidos", "bloqueados"]) {
        const lista = bruto[k] ?? [];

        if (!Array.isArray(lista) || lista.length > MAX_CARGOS) return { erro: `Escolha no máximo ${MAX_CARGOS} cargos em "${k}".` };

        for (const id of lista) {
            if (typeof id !== "string" || !existeCargo(id)) return { erro: "Um dos cargos escolhidos não existe mais." };
        }
    }

    const bonus = bruto.bonus ?? [];

    if (!Array.isArray(bonus) || bonus.length > MAX_CARGOS) return { erro: `No máximo ${MAX_CARGOS} cargos com bônus.` };

    const repetidos = new Set();

    for (const b of bonus) {
        if (!b || typeof b.cargo !== "string" || !existeCargo(b.cargo)) return { erro: "Um dos cargos com bônus não existe mais." };
        if (repetidos.has(b.cargo)) return { erro: "Um cargo aparece duas vezes nos bônus." };
        if (!Number.isInteger(b.extra) || b.extra < 1 || b.extra > MAX_EXTRA) return { erro: `O bônus precisa ser de 1 a ${MAX_EXTRA} entradas extras.` };

        repetidos.add(b.cargo);
    }

    const dias = bruto.min_dias ?? 0;

    if (!Number.isInteger(dias) || dias < 0 || dias > MAX_DIAS) return { erro: `O tempo mínimo no servidor precisa ser de 0 a ${MAX_DIAS} dias.` };

    const r = normalizar(bruto);

    const cruzados = r.permitidos.filter(c => r.bloqueados.includes(c));

    if (cruzados.length) return { erro: "Um mesmo cargo não pode estar em “podem participar” e em “bloqueados”." };

    return { regras: r };
}

// Linhas para mostrar na mensagem do sorteio
function linhas(bruto) {
    const r = normalizar(bruto);
    const cargos = l => l.map(id => `<@&${id}>`).join(" ");
    const saida = [];

    if (r.permitidos.length) saida.push(`> ✅ **Só participa quem tem:** ${cargos(r.permitidos)}`);
    if (r.bloqueados.length) saida.push(`> 🚫 **Não participa quem tem:** ${cargos(r.bloqueados)}`);
    if (r.bonus.length) saida.push(`> ✨ **Mais chance:** ${r.bonus.map(b => `<@&${b.cargo}> **+${b.extra}**`).join(" ")}`);
    if (r.min_dias) saida.push(`> 📆 **Precisa estar no servidor há:** ${r.min_dias} dia(s)`);

    return saida;
}

// `membro` = { cargos: Set|Array de ids, entrouEm: ms|null }
// Devolve { pode, motivo, entradas }
function avaliar(bruto, membro, agora = Date.now()) {
    const r = normalizar(bruto);
    const meus = new Set(membro?.cargos || []);

    if (r.bloqueados.some(c => meus.has(c))) return { pode: false, motivo: "Você tem um cargo que não pode participar desse sorteio.", entradas: 0 };

    if (r.permitidos.length && !r.permitidos.some(c => meus.has(c))) {
        return { pode: false, motivo: `Esse sorteio é só para quem tem ${r.permitidos.map(c => `<@&${c}>`).join(" ou ")}.`, entradas: 0 };
    }

    if (r.min_dias) {
        const entrou = Number(membro?.entrouEm) || 0;
        const dias = entrou ? Math.floor((agora - entrou) / 86400000) : 0;

        if (dias < r.min_dias) return { pode: false, motivo: `Você precisa estar no servidor há pelo menos ${r.min_dias} dia(s) (você tem ${dias}).`, entradas: 0 };
    }

    const extra = r.bonus.filter(b => meus.has(b.cargo)).reduce((s, b) => s + b.extra, 0);

    return { pode: true, motivo: "", entradas: Math.min(1 + extra, MAX_ENTRADAS) };
}

// Sorteio com pesos, sem repetir ninguém. itens = [{ id, peso }]
function sortearPonderado(itens, quantidade) {
    const restantes = itens.filter(i => i.peso > 0).map(i => ({ ...i }));
    const escolhidos = [];
    const total = Math.min(Math.max(Number(quantidade) || 1, 1), 20, restantes.length);

    while (escolhidos.length < total) {
        const soma = restantes.reduce((s, i) => s + i.peso, 0);
        let n = crypto.randomInt(soma);
        let idx = 0;

        for (; idx < restantes.length; idx++) {
            if (n < restantes[idx].peso) break;

            n -= restantes[idx].peso;
        }

        escolhidos.push(restantes[idx].id);
        restantes.splice(idx, 1);
    }

    return escolhidos;
}

module.exports = { normalizar, vazia, validar, linhas, avaliar, sortearPonderado, MAX_CARGOS, MAX_EXTRA, MAX_DIAS };
