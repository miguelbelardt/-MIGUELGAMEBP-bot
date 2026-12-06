// =====================================================
// 💎 PREMIUM DE SERVIDOR NO PAINEL
// =====================================================

const {
    getPremiumServidor,
    comprarPremiumServidor,
    saldoDe,
    PRECO_PREMIUM_SERVIDOR,
    DIAS_PREMIUM_SERVIDOR,
    BONUS_MOEDAS_SERVIDOR
} = require("./database/premiumServidor.js");

async function ler(guild, userId) {
    const [premium, saldo] = await Promise.all([
        getPremiumServidor(guild.id),
        saldoDe(userId)
    ]);

    return {
        ativo: premium.ativo,
        expiraEm: premium.expiraEm,
        preco: PRECO_PREMIUM_SERVIDOR,
        dias: DIAS_PREMIUM_SERVIDOR,
        bonusMoedas: Math.round(BONUS_MOEDAS_SERVIDOR * 100),
        saldo
    };
}

async function comprar(guild, userId) {
    const r = await comprarPremiumServidor(guild.id, userId);

    if (!r.ok) return { erro: "Você não tem moedas suficientes para comprar o Premium." };

    return { ok: true };
}

module.exports = { ler, comprar };
