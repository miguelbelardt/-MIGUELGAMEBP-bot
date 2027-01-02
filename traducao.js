// =====================================================
// 🌍 TRADUÇÃO AUTOMÁTICA
// =====================================================
// Usa o tradutor gratuito do Google (sem chave) e, se ele falhar, o MyMemory.
// Menções, emojis do servidor e links são protegidos para não serem traduzidos.

const IDIOMAS = [
    { codigo: "pt", nome: "Português", bandeira: "🇧🇷" },
    { codigo: "en", nome: "English", bandeira: "🇺🇸" },
    { codigo: "es", nome: "Español", bandeira: "🇪🇸" },
    { codigo: "fr", nome: "Français", bandeira: "🇫🇷" },
    { codigo: "de", nome: "Deutsch", bandeira: "🇩🇪" },
    { codigo: "it", nome: "Italiano", bandeira: "🇮🇹" },
    { codigo: "ru", nome: "Русский", bandeira: "🇷🇺" },
    { codigo: "uk", nome: "Українська", bandeira: "🇺🇦" },
    { codigo: "pl", nome: "Polski", bandeira: "🇵🇱" },
    { codigo: "nl", nome: "Nederlands", bandeira: "🇳🇱" },
    { codigo: "tr", nome: "Türkçe", bandeira: "🇹🇷" },
    { codigo: "ar", nome: "العربية", bandeira: "🇸🇦" },
    { codigo: "hi", nome: "हिन्दी", bandeira: "🇮🇳" },
    { codigo: "id", nome: "Bahasa Indonesia", bandeira: "🇮🇩" },
    { codigo: "vi", nome: "Tiếng Việt", bandeira: "🇻🇳" },
    { codigo: "ja", nome: "日本語", bandeira: "🇯🇵" },
    { codigo: "ko", nome: "한국어", bandeira: "🇰🇷" },
    { codigo: "zh", nome: "中文", bandeira: "🇨🇳" }
];

const CODIGOS = new Set(IDIOMAS.map(i => i.codigo));

// código do idioma no tradutor (o chinês precisa de zh-CN)
const CODIGO_API = { zh: "zh-CN" };

const PROTEGER = /<(?:@[!&]?|#|a?:\w{2,32}:|t:)\d{1,25}(?::[a-zA-Z])?>|@everyone|@here|https?:\/\/\S+/g;

function proteger(texto) {
    const itens = [];

    const novo = String(texto).replace(PROTEGER, m => {
        itens.push(m);

        return `⟦${itens.length - 1}⟧`;
    });

    return { texto: novo, itens };
}

function restaurar(texto, itens) {
    const usados = new Set();

    let saida = String(texto).replace(/⟦\s*(\d+)\s*⟧/g, (m, n) => {
        const i = Number(n);

        if (i >= itens.length) {
            return "";
        }

        usados.add(i);

        return itens[i];
    });

    // se o tradutor engoliu algum item, coloca no fim para não perder menção/link
    const faltando = itens.filter((_, i) => !usados.has(i));

    if (faltando.length) {
        saida += " " + faltando.join(" ");
    }

    return saida;
}

function dividir(texto, limite) {
    if (texto.length <= limite) {
        return [texto];
    }

    const pedacos = [];
    let atual = "";

    for (const linha of texto.split("\n")) {
        const candidata = atual ? atual + "\n" + linha : linha;

        if (candidata.length <= limite) {
            atual = candidata;
            continue;
        }

        if (atual) {
            pedacos.push(atual);
            atual = "";
        }

        let resto = linha;

        while (resto.length > limite) {
            pedacos.push(resto.slice(0, limite));
            resto = resto.slice(limite);
        }

        atual = resto;
    }

    if (atual) {
        pedacos.push(atual);
    }

    return pedacos;
}

async function viaGoogle(texto, de, para) {
    const corpo = new URLSearchParams({ q: texto });

    const url =
        "https://translate.googleapis.com/translate_a/single?client=gtx&dt=t" +
        `&sl=${de === "auto" ? "auto" : encodeURIComponent(CODIGO_API[de] || de)}&tl=${encodeURIComponent(CODIGO_API[para] || para)}`;

    const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: corpo,
        signal: AbortSignal.timeout(12000)
    });

    if (!r.ok) {
        throw new Error(`Google respondeu ${r.status}`);
    }

    const dados = await r.json();

    if (!Array.isArray(dados?.[0])) {
        throw new Error("Resposta inesperada do tradutor");
    }

    return dados[0].map(p => p?.[0] || "").join("");
}

async function viaMyMemory(texto, de, para) {
    const partes = dividir(texto, 450);
    const saida = [];

    for (const parte of partes) {
        const url =
            "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(parte) +
            `&langpair=${de === "auto" ? "Autodetect" : encodeURIComponent(CODIGO_API[de] || de)}|${encodeURIComponent(CODIGO_API[para] || para)}`;

        const r = await fetch(url, { signal: AbortSignal.timeout(12000) });

        if (!r.ok) {
            throw new Error(`MyMemory respondeu ${r.status}`);
        }

        const dados = await r.json();
        const t = dados?.responseData?.translatedText;

        if (typeof t !== "string" || !t || Number(dados?.responseStatus) >= 400) {
            throw new Error("MyMemory não traduziu");
        }

        saida.push(t);
    }

    return saida.join("\n");
}

// Traduz um texto. Devolve a tradução ou lança erro.
async function traduzir(texto, de, para) {
    const original = String(texto ?? "");

    if (!original.trim() || de === para) {
        return original;
    }

    if ((de !== "auto" && !CODIGOS.has(de)) || !CODIGOS.has(para)) {
        throw new Error("Idioma não suportado.");
    }

    const p = proteger(original);
    const partes = dividir(p.texto, 3500);
    const saida = [];

    for (const parte of partes) {
        if (!parte.trim()) {
            saida.push(parte);
            continue;
        }

        let t;

        try {
            t = await viaGoogle(parte, de, para);
        } catch (e1) {
            try {
                t = await viaMyMemory(parte, de, para);
            } catch (e2) {
                console.warn("⚠️ Tradução falhou:", e1?.message || e1, "|", e2?.message || e2);
                throw new Error("O tradutor automático não respondeu agora. Tente de novo ou cole o texto pronto.");
            }
        }

        saida.push(t);
    }

    return restaurar(saida.join("\n"), p.itens);
}

module.exports = { IDIOMAS, CODIGOS, traduzir, _teste: { proteger, restaurar, dividir } };
