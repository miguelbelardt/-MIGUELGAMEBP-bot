// =====================================================
// 🎲 MINI-JOGOS DE APOSTA (coinflip, blackjack, rinha)
// =====================================================
// Usa as mesmas moedas do /atm. A aposta é cobrada ANTES do jogo e o prêmio pago no fim.

const crypto = require("crypto");
const { mysqlPool } = require("./database/database.js");

const MIN = 10;
const MAX = 5000;
const ESPERA_MS = 5000;               // intervalo mínimo entre apostas da mesma pessoa
const PAGA_COINFLIP = 1.9;            // retorno total (aposta + lucro) ao ganhar
const PAGA_BLACKJACK = 2.5;           // blackjack natural
const IMPOSTO_RINHA = 0.05;           // 5% do pote

const ocupados = new Set();           // quem já está num jogo (evita jogos simultâneos)
const ultima = new Map();

function sorteio(n) { return crypto.randomInt(n); }

// ---------- valor / saldo ----------

function validarValor(bruto) {
    const v = Math.floor(Number(String(bruto ?? "").replace(/[.,](?=\d{3}\b)/g, "")));

    if (!Number.isInteger(v) || v < MIN) return { erro: `A aposta mínima é **${MIN}** moedas.` };
    if (v > MAX) return { erro: `A aposta máxima é **${MAX.toLocaleString("pt-BR")}** moedas.` };

    return { valor: v };
}

async function cobrar(userId, valor) {
    await mysqlPool.query("INSERT IGNORE INTO usuarios (id, saldo, xp) VALUES (?, 0, 0)", [userId]);

    const [r] = await mysqlPool.query(
        "UPDATE usuarios SET saldo = COALESCE(saldo, 0) - ? WHERE id = ? AND COALESCE(saldo, 0) >= ?",
        [valor, userId, valor]);

    return r.affectedRows > 0;
}

async function pagar(userId, valor) {
    if (valor <= 0) return;

    await mysqlPool.query("UPDATE usuarios SET saldo = COALESCE(saldo, 0) + ? WHERE id = ?", [valor, userId]);
}

async function saldo(userId) {
    const [rows] = await mysqlPool.query("SELECT COALESCE(saldo, 0) AS saldo FROM usuarios WHERE id = ?", [userId]);

    return Number(rows[0]?.saldo || 0);
}

// Pede a vez: devolve texto de erro se a pessoa não pode jogar agora
function entrar(userId, agora = Date.now()) {
    if (ocupados.has(userId)) return "Você já está em um jogo. Termine ele primeiro!";

    const falta = ESPERA_MS - (agora - (ultima.get(userId) || 0));

    if (falta > 0) return `Calma! Espere **${Math.ceil(falta / 1000)}s** para apostar de novo.`;

    ocupados.add(userId);

    return null;
}

function sair(userId) {
    ocupados.delete(userId);
    ultima.set(userId, Date.now());
}

// ---------- coinflip ----------

async function coinflip(userId, valor, lado) {
    if (!["cara", "coroa"].includes(lado)) return { erro: "Escolha **cara** ou **coroa**." };

    if (!(await cobrar(userId, valor))) return { erro: "Saldo insuficiente." };

    const resultado = sorteio(2) === 0 ? "cara" : "coroa";
    const ganhou = resultado === lado;
    const retorno = ganhou ? Math.floor(valor * PAGA_COINFLIP) : 0;

    await pagar(userId, retorno);

    return { resultado, ganhou, lucro: retorno - valor, saldo: await saldo(userId) };
}

// ---------- blackjack ----------

const NAIPES = ["♠️", "♥️", "♦️", "♣️"];
const FACES = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function baralho() {
    const cartas = [];

    for (const n of NAIPES) for (const f of FACES) cartas.push({ f, n });

    for (let i = cartas.length - 1; i > 0; i--) {
        const j = sorteio(i + 1);

        [cartas[i], cartas[j]] = [cartas[j], cartas[i]];
    }

    return cartas;
}

function pontos(mao) {
    let total = 0, ases = 0;

    for (const c of mao) {
        if (c.f === "A") { ases++; total += 11; }
        else if (["J", "Q", "K"].includes(c.f)) total += 10;
        else total += Number(c.f);
    }

    while (total > 21 && ases > 0) { total -= 10; ases--; }

    return total;
}

const ehBlackjack = mao => mao.length === 2 && pontos(mao) === 21;
const texto = mao => mao.map(c => `${c.f}${c.n}`).join(" ");

function novoBlackjack(valor) {
    const b = baralho();

    return { valor, b, jogador: [b.pop(), b.pop()], mesa: [b.pop(), b.pop()], fim: null };
}

// Resolve a rodada se acabou. Devolve { fim: "blackjack"|"estourou"|"ganhou"|"empate"|"perdeu", retorno }
function avaliar(jogo, parou) {
    const pj = pontos(jogo.jogador);

    if (ehBlackjack(jogo.jogador)) {
        if (ehBlackjack(jogo.mesa)) return { fim: "empate", retorno: jogo.valor };

        return { fim: "blackjack", retorno: Math.floor(jogo.valor * PAGA_BLACKJACK) };
    }

    if (pj > 21) return { fim: "estourou", retorno: 0 };

    if (!parou) return null;

    while (pontos(jogo.mesa) < 17) jogo.mesa.push(jogo.b.pop());

    const pm = pontos(jogo.mesa);

    if (pm > 21 || pj > pm) return { fim: "ganhou", retorno: jogo.valor * 2 };
    if (pj === pm) return { fim: "empate", retorno: jogo.valor };

    return { fim: "perdeu", retorno: 0 };
}

// ---------- rinha ----------

function rinha(valor) {
    const pote = valor * 2;
    const premio = Math.floor(pote * (1 - IMPOSTO_RINHA));
    const primeiro = sorteio(2) === 0;

    return { vencedorEhDesafiante: primeiro, premio, imposto: pote - premio };
}

module.exports = {
    MIN, MAX, ESPERA_MS, PAGA_COINFLIP, PAGA_BLACKJACK, IMPOSTO_RINHA,
    validarValor, cobrar, pagar, saldo, entrar, sair,
    coinflip, novoBlackjack, avaliar, pontos, texto, ehBlackjack, baralho, rinha,
    _teste: { ocupados, ultima }
};
