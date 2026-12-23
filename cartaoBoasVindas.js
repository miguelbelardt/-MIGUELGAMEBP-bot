// =====================================================
// 🖼️ CARTÃO DE IMAGEM DAS BOAS-VINDAS / SAÍDA
// =====================================================
// Desenha uma imagem com a foto e o nome da pessoa e a anexa à mensagem de /join e /leave.
// Configurado pelo site (aba "Boas-vindas e saída"). Sem @napi-rs/canvas, não faz nada.

const dns = require("dns").promises;
const net = require("net");
const { AttachmentBuilder } = require("discord.js");
const { mysqlPool } = require("./database/database.js");

let canvasLib = null;

try { canvasLib = require("@napi-rs/canvas"); } catch { /* sem imagem */ }

const FONTE = "'Inter', 'Noto Sans', 'DejaVu Sans', 'Segoe UI', sans-serif";
const L = 900, A = 300;

const PADROES = {
    entrada: { titulo: "BEM-VINDO(A)", subtitulo: "Você é o membro #{members}", cor: "#5865F2" },
    saida: { titulo: "ATÉ MAIS", subtitulo: "Esperamos te ver de novo!", cor: "#ED4245" }
};

let pronto = false;

async function preparar() {
    if (pronto) return;

    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS cartao_mensagens (
        guild_id VARCHAR(25) NOT NULL,
        tipo VARCHAR(10) NOT NULL,
        ativo TINYINT NOT NULL DEFAULT 0,
        titulo VARCHAR(40) NULL,
        subtitulo VARCHAR(80) NULL,
        cor VARCHAR(7) NULL,
        fundo VARCHAR(500) NULL,
        PRIMARY KEY (guild_id, tipo))`);

    pronto = true;
}

// ---------- config ----------

async function ler(guildId, tipo) {
    await preparar();

    const [rows] = await mysqlPool.query("SELECT * FROM cartao_mensagens WHERE guild_id = ? AND tipo = ?", [guildId, tipo]);
    const r = rows[0];
    const p = PADROES[tipo];

    return {
        ativo: !!Number(r?.ativo),
        titulo: r?.titulo ?? p.titulo,
        subtitulo: r?.subtitulo ?? p.subtitulo,
        cor: r?.cor || p.cor,
        fundo: r?.fundo || "",
        canvas: !!canvasLib,
        variaveis: ["{username}", "{server}", "{members}"]
    };
}

function urlPublicaSintaxe(valor) {
    try {
        const u = new URL(valor);

        return u.protocol === "https:" && !net.isIP(u.hostname) && u.hostname.includes(".") && !/^(localhost|.*\.(local|internal|lan))$/i.test(u.hostname);
    } catch {
        return false;
    }
}

async function salvar(guildId, tipo, corpo) {
    if (!PADROES[tipo]) return { erro: "Tipo inválido." };
    if (!corpo || typeof corpo !== "object") return { erro: "Dados inválidos." };

    const atual = await ler(guildId, tipo);
    const titulo = String(corpo.titulo ?? atual.titulo).trim().slice(0, 40);
    const subtitulo = String(corpo.subtitulo ?? atual.subtitulo).trim().slice(0, 80);
    const cor = String(corpo.cor ?? atual.cor);
    const fundo = String(corpo.fundo ?? atual.fundo).trim();
    const ativo = corpo.ativo === undefined ? atual.ativo : corpo.ativo === true;

    if (!/^#[0-9a-fA-F]{6}$/.test(cor)) return { erro: "Cor inválida. Use o formato #RRGGBB." };
    if (fundo && (fundo.length > 500 || !urlPublicaSintaxe(fundo))) return { erro: "O fundo precisa ser um link https de uma imagem (PNG ou JPG)." };

    await mysqlPool.query(
        `INSERT INTO cartao_mensagens (guild_id, tipo, ativo, titulo, subtitulo, cor, fundo) VALUES (?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE ativo = VALUES(ativo), titulo = VALUES(titulo), subtitulo = VALUES(subtitulo), cor = VALUES(cor), fundo = VALUES(fundo)`,
        [guildId, tipo, ativo ? 1 : 0, titulo, subtitulo, cor.toUpperCase(), fundo || null]);

    return { ok: true };
}

// ---------- imagens ----------

function ipPrivado(ip) {
    if (net.isIPv6(ip)) return ip === "::1" || /^f[cd]/i.test(ip) || /^fe80/i.test(ip) || ip.startsWith("::ffff:");

    const [a, b] = ip.split(".").map(Number);

    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
}

async function baixar(url, { limite, publico }) {
    if (!url) return null;

    const controle = new AbortController();
    const relogio = setTimeout(() => controle.abort(), 6000);

    try {
        if (publico) {
            // impede que o site faça o bot acessar a rede interna
            const hosts = await dns.lookup(new URL(url).hostname, { all: true });

            if (!hosts.length || hosts.some(h => ipPrivado(h.address))) return null;
        }

        const r = await fetch(url, { signal: controle.signal, redirect: publico ? "error" : "follow" });

        if (!r.ok) return null;
        if (publico && !/^image\/(png|jpe?g|webp|gif)/i.test(r.headers.get("content-type") || "")) return null;

        const buf = Buffer.from(await r.arrayBuffer());

        if (buf.length > limite) return null;

        return await canvasLib.loadImage(buf);
    } catch {
        return null;
    } finally {
        clearTimeout(relogio);
    }
}

const limpo = t => String(t || "").replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, "").trim();

function trocar(t, v) {
    return String(t || "").replace(/\{(username|server|members)\}/g, (_, k) => v[k]);
}

function ajustar(ctx, texto, peso, tamanho, largura) {
    let t = tamanho;

    do { ctx.font = `${peso} ${t}px ${FONTE}`; t -= 2; } while (ctx.measureText(texto).width > largura && t > 18);

    return texto;
}

async function desenhar({ cfg, nome, avatarUrl, servidor, membros }) {
    const canvas = canvasLib.createCanvas(L, A);
    const ctx = canvas.getContext("2d");
    const cor = cfg.cor;

    // fundo
    const g = ctx.createLinearGradient(0, 0, L, A);

    g.addColorStop(0, "#14161c");
    g.addColorStop(1, "#23262f");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, L, A);

    const fundo = await baixar(cfg.fundo, { limite: 5 * 1024 * 1024, publico: true });

    if (fundo) {
        const esc = Math.max(L / fundo.width, A / fundo.height);

        ctx.drawImage(fundo, (L - fundo.width * esc) / 2, (A - fundo.height * esc) / 2, fundo.width * esc, fundo.height * esc);
        ctx.fillStyle = "rgba(10,10,14,0.55)";
        ctx.fillRect(0, 0, L, A);
    }

    // barra de destaque
    ctx.fillStyle = cor;
    ctx.fillRect(0, 0, 10, A);

    // avatar redondo com anel
    const cx = 160, cy = 150, raio = 100;

    ctx.beginPath();
    ctx.arc(cx, cy, raio + 8, 0, Math.PI * 2);
    ctx.fillStyle = cor;
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, raio, 0, Math.PI * 2);
    ctx.clip();

    const av = await baixar(avatarUrl, { limite: 2 * 1024 * 1024, publico: false });

    if (av) {
        ctx.drawImage(av, cx - raio, cy - raio, raio * 2, raio * 2);
    } else {
        ctx.fillStyle = "#3a3d46";
        ctx.fillRect(cx - raio, cy - raio, raio * 2, raio * 2);
    }

    ctx.restore();

    // textos
    const vars = { username: limpo(nome) || "Membro", server: limpo(servidor) || "Servidor", members: String(membros) };
    const x = 300, largura = L - x - 40;

    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = cor;
    ctx.fillText(ajustar(ctx, limpo(trocar(cfg.titulo, vars)).toUpperCase(), "bold", 34, largura), x, 115);

    ctx.fillStyle = "#ffffff";
    ctx.fillText(ajustar(ctx, vars.username, "bold", 62, largura), x, 185);

    ctx.fillStyle = "#c4c8d4";
    ctx.fillText(ajustar(ctx, limpo(trocar(cfg.subtitulo, vars)), "normal", 28, largura), x, 235);

    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.textAlign = "right";
    ctx.font = `normal 18px ${FONTE}`;
    ctx.fillText(vars.server, L - 24, A - 18);

    return canvas.toBuffer("image/png");
}

// Cartão pronto (Buffer) ou null
async function gerar({ guild, usuario, tipo, cfg }) {
    if (!canvasLib) return null;

    return desenhar({
        cfg,
        nome: usuario.displayName || usuario.globalName || usuario.username,
        avatarUrl: usuario.displayAvatarURL({ extension: "png", size: 256 }),
        servidor: guild.name,
        membros: guild.memberCount
    });
}

// Chamado por /join e /leave antes de enviar: anexa o cartão se estiver ligado
async function anexar(mensagem, membro, tipo, embed) {
    if (!canvasLib) return;

    const cfg = await ler(membro.guild.id, tipo);

    if (!cfg.ativo) return;

    const png = await gerar({ guild: membro.guild, usuario: membro.user, tipo, cfg });

    if (!png) return;

    mensagem.files = [new AttachmentBuilder(png, { name: "cartao.png" })];

    if (embed && typeof embed.setImage === "function") embed.setImage("attachment://cartao.png");
}

module.exports = { ler, salvar, gerar, anexar, PADROES, _teste: { ipPrivado, urlPublicaSintaxe } };
