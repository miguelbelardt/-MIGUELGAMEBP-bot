// =====================================================
// 🎰 MINI-JOGOS (slots, forca, quiz) — lógica pura
// =====================================================
// Os comandos (/slots, /forca, /quiz) usam estas funções. Moedas: as mesmas do /atm.

const crypto = require("crypto");

const sorteio = n => crypto.randomInt(n);

// ---------- slots ----------

const SIMBOLOS = [
    { emoji: "🍒", peso: 30, multiplicador: 3 },
    { emoji: "🍋", peso: 25, multiplicador: 4 },
    { emoji: "🍇", peso: 20, multiplicador: 5 },
    { emoji: "🔔", peso: 12, multiplicador: 8 },
    { emoji: "💎", peso: 8, multiplicador: 15 },
    { emoji: "7️⃣", peso: 5, multiplicador: 30 }
];

const PAGA_PAR = 1.2; // duas figuras iguais devolvem a aposta + 20%

function girarUm(aleatorio = sorteio) {
    let n = aleatorio(100);

    for (const s of SIMBOLOS) {
        if (n < s.peso) return s;

        n -= s.peso;
    }

    return SIMBOLOS[0];
}

// Calcula o resultado de 3 símbolos. Devolve { premio, tipo }.
function resultadoSlots(rolos, aposta) {
    const [a, b, c] = rolos;

    if (a.emoji === b.emoji && b.emoji === c.emoji) {
        return { tipo: "trinca", premio: aposta * a.multiplicador, multiplicador: a.multiplicador };
    }

    if (a.emoji === b.emoji || b.emoji === c.emoji || a.emoji === c.emoji) {
        return { tipo: "par", premio: Math.floor(aposta * PAGA_PAR), multiplicador: PAGA_PAR };
    }

    return { tipo: "nada", premio: 0, multiplicador: 0 };
}

// ---------- forca ----------

const PALAVRAS = [
    ["Animal", "cachorro"], ["Animal", "elefante"], ["Animal", "borboleta"], ["Animal", "tartaruga"], ["Animal", "papagaio"],
    ["Animal", "golfinho"], ["Animal", "crocodilo"], ["Animal", "esquilo"], ["Animal", "morcego"], ["Animal", "camaleao"],
    ["Fruta", "abacaxi"], ["Fruta", "morango"], ["Fruta", "melancia"], ["Fruta", "maracuja"], ["Fruta", "goiaba"],
    ["Comida", "brigadeiro"], ["Comida", "feijoada"], ["Comida", "hamburguer"], ["Comida", "macarrao"], ["Comida", "pastel"],
    ["Objeto", "guarda-chuva"], ["Objeto", "computador"], ["Objeto", "geladeira"], ["Objeto", "travesseiro"], ["Objeto", "controle"],
    ["Lugar", "biblioteca"], ["Lugar", "aeroporto"], ["Lugar", "praia"], ["Lugar", "montanha"], ["Lugar", "cachoeira"],
    ["Minecraft", "creeper"], ["Minecraft", "diamante"], ["Minecraft", "redstone"], ["Minecraft", "esqueleto"], ["Minecraft", "picareta"],
    ["Minecraft", "enderman"], ["Minecraft", "fornalha"], ["Minecraft", "aldeao"],
    ["Jogos", "videogame"], ["Jogos", "campeonato"], ["Jogos", "personagem"], ["Jogos", "multiplayer"], ["Jogos", "servidor"],
    ["Discord", "mensagem"], ["Discord", "moderador"], ["Discord", "emoji"], ["Discord", "notificacao"],
    ["Profissão", "bombeiro"], ["Profissão", "professora"], ["Profissão", "astronauta"], ["Profissão", "engenheiro"],
    ["Natureza", "tempestade"], ["Natureza", "arco-iris"], ["Natureza", "vulcao"], ["Natureza", "floresta"]
];

const MAX_ERROS = 6;

function semAcento(t) {
    return String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function novaForca(aleatorio = sorteio) {
    const [categoria, palavra] = PALAVRAS[aleatorio(PALAVRAS.length)];

    return { categoria, palavra: semAcento(palavra), letras: new Set(), erros: 0, terminou: false, venceu: false };
}

function mascara(jogo) {
    return [...jogo.palavra]
        .map(c => (/[a-z]/.test(c) ? (jogo.letras.has(c) ? c.toUpperCase() : "＿") : c))
        .join(" ");
}

// Chute: uma letra ou a palavra inteira. Devolve { tipo, ... } sem mexer se o jogo acabou.
function chutar(jogo, texto) {
    if (jogo.terminou) return { tipo: "fim" };

    const chute = semAcento(texto).trim();

    if (/^[a-z]$/.test(chute)) {
        if (jogo.letras.has(chute)) return { tipo: "repetida" };

        jogo.letras.add(chute);

        if (!jogo.palavra.includes(chute)) {
            jogo.erros++;

            if (jogo.erros >= MAX_ERROS) jogo.terminou = true;

            return { tipo: "errou" };
        }

        if ([...jogo.palavra].every(c => !/[a-z]/.test(c) || jogo.letras.has(c))) {
            jogo.terminou = true;
            jogo.venceu = true;

            return { tipo: "venceu" };
        }

        return { tipo: "acertou" };
    }

    if (chute.length >= 3 && /^[a-z-]+$/.test(chute)) {
        if (chute === jogo.palavra) {
            for (const c of jogo.palavra) jogo.letras.add(c);

            jogo.terminou = true;
            jogo.venceu = true;

            return { tipo: "venceu" };
        }

        jogo.erros++;

        if (jogo.erros >= MAX_ERROS) jogo.terminou = true;

        return { tipo: "errou" };
    }

    return { tipo: "ignorar" };
}

const BONECO = ["😀", "😐", "😟", "😨", "😰", "😱", "💀"];

// ---------- quiz ----------

const PERGUNTAS = [
    { p: "Qual é o maior planeta do Sistema Solar?", r: "Júpiter", e: ["Saturno", "Netuno", "Terra"] },
    { p: "Quantos lados tem um hexágono?", r: "6", e: ["5", "7", "8"] },
    { p: "Qual é a capital do Brasil?", r: "Brasília", e: ["Rio de Janeiro", "São Paulo", "Salvador"] },
    { p: "Quem pintou a Mona Lisa?", r: "Leonardo da Vinci", e: ["Michelangelo", "Van Gogh", "Picasso"] },
    { p: "Qual é o maior oceano da Terra?", r: "Pacífico", e: ["Atlântico", "Índico", "Ártico"] },
    { p: "Quantos jogadores um time de futebol tem em campo?", r: "11", e: ["10", "12", "9"] },
    { p: "Qual gás as plantas absorvem para fazer fotossíntese?", r: "Gás carbônico", e: ["Oxigênio", "Nitrogênio", "Hélio"] },
    { p: "Em que continente fica o Egito?", r: "África", e: ["Ásia", "Europa", "Oceania"] },
    { p: "Quantos dias tem um ano bissexto?", r: "366", e: ["365", "364", "367"] },
    { p: "Qual é o animal terrestre mais rápido?", r: "Guepardo", e: ["Leão", "Cavalo", "Antílope"] },
    { p: "Qual é o resultado de 7 x 8?", r: "56", e: ["54", "58", "48"] },
    { p: "Quem escreveu “Dom Casmurro”?", r: "Machado de Assis", e: ["José de Alencar", "Monteiro Lobato", "Clarice Lispector"] },
    { p: "Qual é o ponto de ebulição da água ao nível do mar?", r: "100 °C", e: ["90 °C", "120 °C", "80 °C"] },
    { p: "Quantas cores tem o arco-íris?", r: "7", e: ["5", "6", "8"] },
    { p: "Qual é o maior mamífero do mundo?", r: "Baleia-azul", e: ["Elefante", "Tubarão-branco", "Girafa"] },
    { p: "Em que ano o Brasil ganhou seu primeiro título mundial de futebol?", r: "1958", e: ["1950", "1962", "1970"] },
    { p: "Qual é o elemento químico de símbolo “O”?", r: "Oxigênio", e: ["Ouro", "Osmio", "Ozônio"] },
    { p: "Qual planeta é conhecido como Planeta Vermelho?", r: "Marte", e: ["Vênus", "Mercúrio", "Júpiter"] },
    { p: "Quantos ossos tem o corpo de um adulto (aproximadamente)?", r: "206", e: ["150", "300", "180"] },
    { p: "Qual país tem o formato de uma bota?", r: "Itália", e: ["Grécia", "Espanha", "Portugal"] },
    { p: "No Minecraft, qual minério é usado para fazer a melhor ferramenta comum (antes da netherita)?", r: "Diamante", e: ["Ferro", "Ouro", "Esmeralda"] },
    { p: "No Minecraft, qual mob explode ao chegar perto do jogador?", r: "Creeper", e: ["Zumbi", "Esqueleto", "Aranha"] },
    { p: "No Minecraft, qual item você precisa para entrar no Nether?", r: "Portal de obsidiana", e: ["Portal de pedra", "Cama", "Bússola"] },
    { p: "No Minecraft, qual item é colocado nos blocos do portal para ativar o portal do End?", r: "Olho do Ender", e: ["Pérola do Ender", "Bola de lama", "Ovo de dragão"] },
    { p: "Qual é o nome do encanador mais famoso dos videogames?", r: "Mario", e: ["Luigi", "Sonic", "Link"] },
    { p: "Qual empresa criou o Pokémon?", r: "Nintendo / Game Freak", e: ["Sega", "Sony", "Capcom"] },
    { p: "Em Among Us, como se chamam os impostores?", r: "Impostor", e: ["Traidor", "Espião", "Sabotador"] },
    { p: "Qual jogo tem o modo “Battle Royale” com a ilha onde se constrói paredes?", r: "Fortnite", e: ["Free Fire", "Minecraft", "Roblox"] },
    { p: "Qual é a linguagem usada para escrever bots de Discord com discord.js?", r: "JavaScript", e: ["Python", "Java", "C#"] },
    { p: "Qual é a forma de “linkar” uma pessoa no Discord para notificá-la?", r: "Menção (@)", e: ["Hashtag (#)", "Barra (/)", "Asterisco (*)"] },
    { p: "Quantos minutos tem uma hora?", r: "60", e: ["50", "100", "30"] },
    { p: "Qual é o menor número primo?", r: "2", e: ["1", "3", "0"] },
    { p: "Qual é o rio mais extenso do Brasil?", r: "Amazonas", e: ["São Francisco", "Paraná", "Tocantins"] },
    { p: "Quem foi o primeiro homem a pisar na Lua?", r: "Neil Armstrong", e: ["Buzz Aldrin", "Yuri Gagarin", "Alan Shepard"] },
    { p: "Qual é a moeda oficial do Japão?", r: "Iene", e: ["Won", "Yuan", "Dólar"] },
    { p: "Quantos jogadores tem um time de vôlei em quadra?", r: "6", e: ["5", "7", "8"] },
    { p: "Qual é o idioma mais falado no mundo (por falantes nativos)?", r: "Mandarim", e: ["Inglês", "Espanhol", "Hindi"] },
    { p: "Qual é a fórmula química da água?", r: "H2O", e: ["CO2", "O2", "HO"] },
    { p: "Qual é o nome do satélite natural da Terra?", r: "Lua", e: ["Fobos", "Europa", "Titã"] },
    { p: "Qual é a cor que se obtém misturando azul e amarelo?", r: "Verde", e: ["Roxo", "Laranja", "Marrom"] },
    { p: "No Roblox, qual é o nome da moeda do jogo?", r: "Robux", e: ["Coins", "Gems", "Vbucks"] }
];

// Embaralha as alternativas e diz qual índice é a certa.
function montarPergunta(aleatorio = sorteio) {
    const q = PERGUNTAS[aleatorio(PERGUNTAS.length)];
    const alternativas = [q.r, ...q.e];

    for (let i = alternativas.length - 1; i > 0; i--) {
        const j = aleatorio(i + 1);

        [alternativas[i], alternativas[j]] = [alternativas[j], alternativas[i]];
    }

    return { pergunta: q.p, alternativas, correta: alternativas.indexOf(q.r) };
}

module.exports = {
    SIMBOLOS, PAGA_PAR, girarUm, resultadoSlots,
    PALAVRAS, MAX_ERROS, BONECO, novaForca, mascara, chutar, semAcento,
    PERGUNTAS, montarPergunta
};
