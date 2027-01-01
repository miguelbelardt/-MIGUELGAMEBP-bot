// =====================================================
// 🌐 API DO PAINEL (site → bot)
// =====================================================
// Login com Discord (OAuth2) e rotas para o site configurar o bot.
// Não precisa de nenhum pacote novo: usa só o que já vem no Node.
//
// Variáveis na FadeHost:
//   DISCORD_CLIENT_SECRET  (Developer Portal → OAuth2)
//   SESSION_SECRET         (texto longo e aleatório)
//   CLIENT_ID              (já existe)
// Opcionais (têm valor padrão):
//   API_URL   endereço público do bot   (https://miguelgamebp-bot.fadehost.app)
//   SITE_URL  endereço do site          (https://miguelbelardt.github.io)
//   SITE_PATH pasta do site             (/-MIGUELGAMEBP-bot/)
//
// No Developer Portal, em OAuth2 → Redirecionamentos, cadastre:
//   <API_URL>/auth/callback
//
// Segurança: quem pode mexer em um servidor é sempre conferido AQUI,
// no bot (dono, Administrador ou Gerenciar Servidor). O site nunca decide.

const crypto = require("crypto");

const { PermissionFlagsBits, ChannelType } = require("discord.js");

const configServidor = require("./configServidor.js");
const diamantes = require("./diamantes.js");
const minecraft = require("./minecraft.js");
const painelDaily = require("./painelDaily.js");
const painelMensagens = require("./painelMensagens.js");
const painelTickets = require("./painelTickets.js");
const painelReactRole = require("./painelReactRole.js");
const painelLogs = require("./painelLogs.js");
const painelSorteio = require("./painelSorteio.js");
const painelCriarCall = require("./painelCriarCall.js");
const painelEmbed = require("./painelEmbed.js");
const msgIdiomas = require("./msgIdiomas.js");
const rifas = require("./rifas.js");
const painelYouTube = require("./painelYouTube.js");
const painelRegistro = require("./painelRegistro.js");
const painelContador = require("./painelContador.js");
const painelModulos = require("./painelModulos.js");
const equipeDono = require("./equipeDono.js");
const lojaServidor = require("./lojaServidor.js");
const cartaoBoasVindas = require("./cartaoBoasVindas.js");
const painelAutorole = require("./painelAutorole.js");
const painelPremiumServidor = require("./painelPremiumServidor.js");
const anuncios = require("./anuncios.js");
const painelDono = require("./painelDono.js");
const { getPremiumServidor } = require("./database/premiumServidor.js");
const painelPerfilServidor = require("./painelPerfilServidor.js");
const avisosServidor = require("./avisosServidor.js");
const corCargoBot = require("./corCargoBot.js");
const prefixoServidor = require("./prefixoServidor.js");
const comandosServidor = require("./comandosServidor.js");

const API_URL = (process.env.API_URL || "https://miguelgamebp-bot.fadehost.app").replace(/\/+$/, "");
const SITE_URL = (process.env.SITE_URL || "https://miguelbelardt.github.io").replace(/\/+$/, "");
const SITE_PATH = process.env.SITE_PATH || "/-MIGUELGAMEBP-bot/";

// dono do bot: o único que mexe nos anúncios do site
const DONO_ID = String(process.env.DONO_ID || "1124140396516225044");

// Dono = o ID acima OU quem é dono do aplicativo no Discord Developer Portal
// (inclusive membros do time, se o bot pertencer a um time).
let donosDoApp = { ids: new Set(), em: 0 };

async function ehDono(id) {
    id = String(id);

    if (id === DONO_ID) return true;

    try {
        if (Date.now() - donosDoApp.em > 10 * 60 * 1000 && client?.application) {
            const app = await client.application.fetch();
            const ids = new Set();

            if (app.owner?.members) for (const m of app.owner.members.values()) ids.add(String(m.id ?? m.user?.id));
            else if (app.owner?.id) ids.add(String(app.owner.id));

            if (app.owner?.ownerId) ids.add(String(app.owner.ownerId));

            donosDoApp = { ids, em: Date.now() };
        }
    } catch { /* sem acesso: vale só o DONO_ID */ }

    return donosDoApp.ids.has(id);
}

const REDIRECT_URI = `${API_URL}/auth/callback`;

const SESSAO_MS = 30 * 24 * 60 * 60 * 1000; // fica logado por 30 dias
const STATE_MS = 10 * 60 * 1000;
const LIMITE_CORPO = 24 * 1024;
const LIMITE_REQ_POR_MIN = 90;

let client = null;

function segredo() {
    return process.env.SESSION_SECRET || "";
}

function ligada() {
    return !!(segredo() && process.env.DISCORD_CLIENT_SECRET && process.env.CLIENT_ID);
}

// =====================================================
// 🔏 TOKENS ASSINADOS (sem guardar nada no servidor)
// =====================================================

function b64(texto) {
    return Buffer.from(texto).toString("base64url");
}

function assinar(dados, validadeMs) {
    const corpo = b64(JSON.stringify({ ...dados, exp: Date.now() + validadeMs }));
    const sig = crypto.createHmac("sha256", segredo()).update(corpo).digest("base64url");

    return `${corpo}.${sig}`;
}

function verificar(token) {
    if (typeof token !== "string" || token.length > 2000) return null;

    const [corpo, sig] = token.split(".");

    if (!corpo || !sig) return null;

    const esperado = crypto.createHmac("sha256", segredo()).update(corpo).digest("base64url");

    const a = Buffer.from(sig);
    const b = Buffer.from(esperado);

    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    try {
        const dados = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8"));

        if (!dados.exp || dados.exp < Date.now()) return null;

        return dados;
    } catch {
        return null;
    }
}

// =====================================================
// 🧰 UTILIDADES HTTP
// =====================================================

const visitas = new Map();

function limitado(req) {
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "?")
        .split(",")[0]
        .trim();

    const agora = Date.now();
    const v = visitas.get(ip);

    if (!v || v.ate < agora) {
        visitas.set(ip, { n: 1, ate: agora + 60 * 1000 });

        return false;
    }

    v.n++;

    return v.n > LIMITE_REQ_POR_MIN;
}

setInterval(() => {
    const agora = Date.now();

    for (const [ip, v] of visitas) if (v.ate < agora) visitas.delete(ip);
}, 5 * 60 * 1000).unref();

function cabecalhosCors(req, res) {
    if (req.headers.origin === SITE_URL) {
        res.setHeader("Access-Control-Allow-Origin", SITE_URL);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
        res.setHeader("Access-Control-Max-Age", "600");
    }
}

function json(res, status, dados) {
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
    });

    res.end(JSON.stringify(dados));
}

function lerCorpo(req, limite = LIMITE_CORPO) {
    return new Promise((resolve, reject) => {
        let tamanho = 0;
        const partes = [];

        req.on("data", pedaco => {
            tamanho += pedaco.length;

            if (tamanho > limite) {
                reject(new Error("grande"));
                req.destroy();

                return;
            }

            partes.push(pedaco);
        });

        req.on("end", () => {
            try {
                resolve(partes.length ? JSON.parse(Buffer.concat(partes).toString("utf8")) : {});
            } catch {
                reject(new Error("json"));
            }
        });

        req.on("error", reject);
    });
}

function usuarioDaRequisicao(req) {
    const auth = String(req.headers.authorization || "");

    if (!auth.startsWith("Bearer ")) return null;

    const dados = verificar(auth.slice(7));

    return dados?.tipo === "sessao" ? dados : null;
}

// =====================================================
// 🔐 PERMISSÃO (sempre conferida pelo bot)
// =====================================================

async function podeGerenciar(guild, userId) {
    if (guild.ownerId === userId) return true;

    const membro = await guild.members.fetch(userId).catch(() => null);

    if (!membro) return false;

    return (
        membro.permissions.has(PermissionFlagsBits.Administrator) ||
        membro.permissions.has(PermissionFlagsBits.ManageGuild)
    );
}

async function guildAutorizada(req, res, guildId) {
    const sessao = usuarioDaRequisicao(req);

    if (!sessao) {
        json(res, 401, { erro: "Faça login de novo." });

        return null;
    }

    if (!/^\d{15,25}$/.test(guildId)) {
        json(res, 404, { erro: "Servidor não encontrado." });

        return null;
    }

    const guild = client?.guilds?.cache?.get(guildId);

    // Mesma resposta nos dois casos: não revela em quais servidores o bot está
    if (!guild || !(await podeGerenciar(guild, sessao.id))) {
        json(res, 403, { erro: "Você não pode configurar esse servidor." });

        return null;
    }

    return guild;
}

// =====================================================
// 🔑 LOGIN COM DISCORD
// =====================================================

function rotaLogin(res) {
    const state = assinar({ tipo: "state", n: crypto.randomBytes(8).toString("hex") }, STATE_MS);

    const url = new URL("https://discord.com/oauth2/authorize");

    url.searchParams.set("client_id", process.env.CLIENT_ID);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", REDIRECT_URI);
    url.searchParams.set("scope", "identify");
    url.searchParams.set("state", state);

    res.writeHead(302, { Location: url.toString() });
    res.end();
}

function voltarAoSite(res, fragmento) {
    res.writeHead(302, { Location: `${SITE_URL}${SITE_PATH}painel.html#${fragmento}` });
    res.end();
}

async function rotaCallback(url, res) {
    const code = url.searchParams.get("code");
    const state = verificar(url.searchParams.get("state"));

    if (!code || state?.tipo !== "state") {
        return voltarAoSite(res, "erro=login");
    }

    try {
        const troca = await fetch("https://discord.com/api/v10/oauth2/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                client_id: process.env.CLIENT_ID,
                client_secret: process.env.DISCORD_CLIENT_SECRET,
                grant_type: "authorization_code",
                code,
                redirect_uri: REDIRECT_URI
            })
        });

        if (!troca.ok) throw new Error(`token ${troca.status}`);

        const { access_token: acesso } = await troca.json();

        const resposta = await fetch("https://discord.com/api/v10/users/@me", {
            headers: { Authorization: `Bearer ${acesso}` }
        });

        if (!resposta.ok) throw new Error(`usuario ${resposta.status}`);

        const u = await resposta.json();

        const sessao = assinar(
            {
                tipo: "sessao",
                id: String(u.id),
                nome: u.global_name || u.username,
                avatar: u.avatar || null
            },
            SESSAO_MS
        );

        // No fragmento (#): não vai para logs de servidor
        return voltarAoSite(res, `token=${sessao}`);
    } catch (e) {
        console.error("❌ Painel: falha no login:", e?.message || e);

        return voltarAoSite(res, "erro=login");
    }
}

// =====================================================
// 📡 ROTAS DA API
// =====================================================

function urlIcone(guild) {
    return guild.iconURL?.({ extension: "png", size: 128 }) || null;
}

async function listarServidores(req, res) {
    const sessao = usuarioDaRequisicao(req);

    if (!sessao) return json(res, 401, { erro: "Faça login de novo." });

    const lista = [];

    for (const guild of client.guilds.cache.values()) {
        if (await podeGerenciar(guild, sessao.id)) {
            lista.push({ id: guild.id, nome: guild.name, icone: urlIcone(guild) });
        }
    }

    lista.sort((a, b) => a.nome.localeCompare(b.nome));

    return json(res, 200, { servidores: lista });
}

function ehCanalDeTexto(canal) {
    return canal?.type === ChannelType.GuildText || canal?.type === ChannelType.GuildAnnouncement;
}

function canalValido(guild, id) {
    return ehCanalDeTexto(guild.channels.cache.get(String(id)));
}

function canaisDeTexto(guild) {
    return [...guild.channels.cache.values()]
        .filter(ehCanalDeTexto)
        .sort((a, b) => a.rawPosition - b.rawPosition)
        .map(c => ({ id: c.id, nome: c.name }));
}

async function lerConfig(guild) {
    const config = await configServidor.obter(guild.id);

    return {
        servidor: { id: guild.id, nome: guild.name, icone: urlIcone(guild) },
        opcoes: Object.entries(configServidor.OPCOES).map(([chave, o]) => ({
            chave,
            emoji: o.emoji,
            nome: o.nome,
            descricao: o.descricao,
            valor: !!config[chave]
        })),
        canal_nivel: config.canal_nivel,
        multiplicador_xp: config.multiplicador_xp,
        multiplicadores: [0.5, 1, 1.5, 2, 3],
        premium: (await getPremiumServidor(guild.id).catch(() => ({ ativo: false }))).ativo,
        canais: canaisDeTexto(guild)
    };
}

async function salvarConfig(guild, corpo) {
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) {
        return { erro: "Dados inválidos." };
    }

    const opcoes = configServidor.OPCOES;
    const alteracoes = [];

    for (const [chave, valor] of Object.entries(corpo)) {
        if (opcoes[chave]) {
            if (typeof valor !== "boolean") return { erro: `Valor inválido em "${chave}".` };

            alteracoes.push([chave, valor ? 1 : 0]);
        } else if (chave === "canal_nivel") {
            if (valor !== null) {
                const canal = guild.channels.cache.get(String(valor));

                if (!ehCanalDeTexto(canal)) {
                    return { erro: "Canal inválido." };
                }

                alteracoes.push([chave, canal.id]);
            } else {
                alteracoes.push([chave, null]);
            }
        } else if (chave === "multiplicador_xp") {
            if (![0.5, 1, 1.5, 2, 3].includes(Number(valor))) {
                return { erro: "Multiplicador inválido." };
            }

            if (!(await getPremiumServidor(guild.id).catch(() => ({ ativo: false }))).ativo) {
                return { erro: "O multiplicador de XP é exclusivo de servidores Premium." };
            }

            alteracoes.push([chave, Number(valor)]);
        } else {
            return { erro: `Opção desconhecida: ${String(chave).slice(0, 40)}` };
        }
    }

    if (!alteracoes.length) return { erro: "Nada para salvar." };

    for (const [coluna, valor] of alteracoes) {
        await configServidor.definir(guild.id, coluna, valor);
    }

    return { ok: true };
}

// =====================================================
// 📚 LISTA DE COMANDOS (pública, lida direto dos comandos do bot)
// =====================================================

let cacheComandos = { dados: null, ate: 0 };

function limparDescricao(texto) {
    return String(texto || "")
        .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]+/gu, "")
        .replace(/\s+/g, " ")
        .trim();
}

function listarComandos() {
    if (cacheComandos.dados && cacheComandos.ate > Date.now()) return cacheComandos.dados;

    const lista = [];

    for (const comando of client.commands?.values?.() || []) {
        // comandos "ocultos" (movidos para o painel) não aparecem na lista do site
        if (comando.oculto) continue;

        try {
            const d = comando.data.toJSON();

            lista.push({
                nome: d.name,
                descricao: limparDescricao(d.description),
                adm: d.default_member_permissions != null
            });
        } catch {
            // comando sem "data": ignora
        }
    }

    lista.sort((a, b) => a.nome.localeCompare(b.nome));

    cacheComandos = { dados: lista, ate: Date.now() + 5 * 60 * 1000 };

    return lista;
}

// =====================================================
// 🚦 ENTRADA: devolve true se a requisição era da API
// =====================================================

function tratar(req, res) {
    let url;

    try {
        url = new URL(req.url, API_URL);
    } catch {
        return false;
    }

    const caminho = url.pathname;

    if (!caminho.startsWith("/auth/") && !caminho.startsWith("/api/")) return false;

    cabecalhosCors(req, res);

    if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();

        return true;
    }

    if (limitado(req)) {
        json(res, 429, { erro: "Muitas requisições. Espere um pouco." });

        return true;
    }

    // Lista de comandos: pública (não precisa de login)
    if (req.method === "GET" && caminho === "/api/comandos") {
        if (!client) {
            json(res, 503, { erro: "Bot iniciando." });
        } else {
            json(res, 200, { comandos: listarComandos() });
        }

        return true;
    }

    if (!ligada() || !client) {
        json(res, 503, { erro: "Painel ainda não configurado." });

        return true;
    }

    (async () => {
        if (req.method === "GET" && caminho === "/auth/login") return rotaLogin(res);
        if (req.method === "GET" && caminho === "/auth/callback") return rotaCallback(url, res);

        if (req.method === "GET" && caminho === "/api/me") {
            const s = usuarioDaRequisicao(req);

            if (!s) return json(res, 401, { erro: "Faça login de novo." });

            const dono = await ehDono(s.id);

            return json(res, 200, {
                id: s.id, nome: s.nome, avatar: s.avatar, dono,
                // pessoas da equipe do dono: { aba: 1 (ver) | 2 (gerenciar) }
                equipe: dono ? null : await equipeDono.permissoesDe(s.id).catch(() => null)
            });
        }

        if (req.method === "GET" && caminho === "/api/guilds") return listarServidores(req, res);

        // Plugin do Minecraft -> bot (autenticado por token do servidor, não por login)
        if (caminho === "/api/minecraft/evento" && req.method === "POST") {
            const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
            const corpo = await lerCorpo(req, 8 * 1024);
            const r = await minecraft.registrarEvento(client, token, corpo);

            if (r.erro) return json(res, r.status, { erro: r.erro });

            return json(res, 200, { ok: true, ignorado: !!r.ignorado });
        }

        if (caminho === "/api/minecraft/mensagens" && req.method === "GET") {
            const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
            const r = await minecraft.buscarMensagens(token);

            if (r.erro) return json(res, r.status, { erro: r.erro });

            res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });

            return res.end(r.linhas.join("\n"));
        }

        if (caminho === "/api/minecraft/acoes" && req.method === "GET") {
            const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
            const r = await minecraft.buscarAcoes(token);

            if (r.erro) return json(res, r.status, { erro: r.erro });

            res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });

            return res.end(r.linhas.join("\n"));
        }

        if (caminho === "/api/minecraft/acoes" && req.method === "POST") {
            const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
            const r = await minecraft.resultadoAcao(token, await lerCorpo(req, 4 * 1024));

            return json(res, r.status, r.erro ? { erro: r.erro } : { ok: true });
        }

        if (caminho === "/api/minecraft/vincular" && req.method === "POST") {
            const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
            const corpo = await lerCorpo(req, 2 * 1024);
            const r = await minecraft.gerarCodigoVinculo(token, corpo);

            if (r.erro) return json(res, r.status, { erro: r.erro });

            res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });

            return res.end(`${r.codigo}\t${r.minutos}`);
        }

        const mcRota = caminho.match(/^\/api\/guilds\/(\d+)\/minecraft(\/token)?$/);

        if (mcRota) {
            const guild = await guildAutorizada(req, res, mcRota[1]);

            if (!guild) return;

            if (mcRota[2]) {
                if (req.method === "POST") return json(res, 200, { token: await minecraft.gerarToken(guild.id) });

                if (req.method === "DELETE") {
                    await minecraft.removerToken(guild.id);

                    return json(res, 200, { ok: true });
                }

                return json(res, 405, { erro: "Método não permitido." });
            }

            if (req.method === "PUT") {
                const corpo = await lerCorpo(req);
                const r = await minecraft.salvar(guild, corpo || {});

                if (r.erro) return json(res, 400, r);
            } else if (req.method !== "GET") {
                return json(res, 405, { erro: "Método não permitido." });
            }

            return json(res, 200, {
                config: await minecraft.ler(guild.id),
                vinculados: await minecraft.contarVinculos(guild.id),
                ranking: await minecraft.rankingTempo(guild.id, 10).catch(() => []),
                cargos: [...guild.roles.cache.values()]
                    .filter(c => c.id !== guild.id && !c.managed)
                    .sort((a, b) => b.position - a.position)
                    .map(c => ({ id: c.id, nome: c.name })),
                eventos: minecraft.EVENTOS,
                canais: canaisDeTexto(guild)
            });
        }

        if (caminho === "/api/daily" && req.method === "GET") {
            const s = usuarioDaRequisicao(req);

            if (!s) return json(res, 401, { erro: "Faça login de novo." });

            return json(res, 200, { ...(await painelDaily.status(s.id)), aniversario: await diamantes.status(client, s.id) });
        }

        if (caminho === "/api/daily/aniversario" && req.method === "POST") {
            const s = usuarioDaRequisicao(req);

            if (!s) return json(res, 401, { erro: "Faça login de novo." });

            if (require("./banbot.js")._banidos.has(s.id)) {
                return json(res, 403, { erro: "Você está proibido de usar o bot." });
            }

            const r = await diamantes.resgatar(client, s.id);

            if (r.erro) return json(res, 409, r);

            return json(res, 200, { quantia: r.quantia, aniversario: await diamantes.status(client, s.id) });
        }

        if (caminho === "/api/daily/top" && req.method === "GET") {
            const s = usuarioDaRequisicao(req);

            if (!s) return json(res, 401, { erro: "Faça login de novo." });

            return json(res, 200, { top: await painelDaily.top(client) });
        }

        if (caminho === "/api/daily/resgatar" && req.method === "POST") {
            const s = usuarioDaRequisicao(req);

            if (!s) return json(res, 401, { erro: "Faça login de novo." });

            if (require("./banbot.js")._banidos.has(s.id)) {
                return json(res, 403, { erro: "Você está proibido de usar o bot." });
            }

            const r = await painelDaily.resgatar(s.id);

            if (!r.sucesso) return json(res, 409, { erro: "Você já pegou o daily de hoje." });

            return json(res, 200, {
                resultado: { recompensa: r.recompensa, sequencia: r.sequencia, bilhete: !!r.bilhete },
                ...(await painelDaily.status(s.id))
            });
        }

        if (caminho === "/api/daily/notificacao" && req.method === "PUT") {
            const s = usuarioDaRequisicao(req);

            if (!s) return json(res, 401, { erro: "Faça login de novo." });

            const corpo = await lerCorpo(req);
            const r = await painelDaily.definirNotificacao(s.id, corpo?.ativa);

            if (r.erro) return json(res, 400, r);

            return json(res, 200, await painelDaily.status(s.id));
        }

        const m = caminho.match(/^\/api\/guilds\/(\d+)\/config$/);

        if (m && (req.method === "GET" || req.method === "PUT")) {
            const guild = await guildAutorizada(req, res, m[1]);

            if (!guild) return;

            if (req.method === "GET") return json(res, 200, await lerConfig(guild));

            const corpo = await lerCorpo(req);
            const r = await salvarConfig(guild, corpo);

            if (r.erro) return json(res, 400, r);

            return json(res, 200, await lerConfig(guild));
        }

        const ct = caminho.match(/^\/api\/guilds\/(\d+)\/cartao\/(entrada|saida)(\/previa)?$/);

        if (ct) {
            const guild = await guildAutorizada(req, res, ct[1]);

            if (!guild) return;

            const tipo = ct[2];

            if (ct[3]) {
                // prévia: usa a sua própria foto e nome, com a configuração SALVA
                if (req.method !== "GET") return json(res, 405, { erro: "Método não permitido." });

                const cfg = await cartaoBoasVindas.ler(guild.id, tipo);

                if (!cfg.canvas) return json(res, 400, { erro: "O bot está sem a biblioteca de imagem (@napi-rs/canvas)." });

                const eu = usuarioDaRequisicao(req);
                const usuario = await client.users.fetch(eu.id).catch(() => null);

                if (!usuario) return json(res, 400, { erro: "Não consegui carregar seu perfil." });

                const png = await cartaoBoasVindas.gerar({ guild, usuario, tipo, cfg });

                res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" });

                return res.end(png);
            }

            if (req.method === "PUT") {
                const r = await cartaoBoasVindas.salvar(guild.id, tipo, await lerCorpo(req));

                if (r.erro) return json(res, 400, r);
            } else if (req.method !== "GET") {
                return json(res, 405, { erro: "Método não permitido." });
            }

            return json(res, 200, await cartaoBoasVindas.ler(guild.id, tipo));
        }

        const msg = caminho.match(/^\/api\/guilds\/(\d+)\/mensagens\/(entrada|saida)$/);

        if (msg && (req.method === "GET" || req.method === "PUT")) {
            const guild = await guildAutorizada(req, res, msg[1]);

            if (!guild) return;

            const tipo = msg[2];

            if (req.method === "PUT") {
                const corpo = await lerCorpo(req);
                const r = await painelMensagens.salvar(guild, tipo, corpo, canalValido);

                if (r.erro) return json(res, 400, r);
            }

            return json(res, 200, {
                ...(await painelMensagens.ler(guild, tipo)),
                canais: canaisDeTexto(guild)
            });
        }

        const tk = caminho.match(/^\/api\/guilds\/(\d+)\/tickets(?:\/(publicar|resetar-contador)|\/modelos(?:\/(\d+))?)?$/);

        if (tk) {
            const guild = await guildAutorizada(req, res, tk[1]);

            if (!guild) return;

            const metodo = req.method;
            const ehModelos = caminho.includes("/modelos");
            let r = null;

            if (tk[2] === "publicar") {
                if (metodo !== "POST") return json(res, 405, { erro: "Método não permitido." });

                r = await painelTickets.publicar(guild);
            } else if (tk[2] === "resetar-contador") {
                if (metodo !== "POST") return json(res, 405, { erro: "Método não permitido." });

                r = await painelTickets.resetarContador(guild);
            } else if (ehModelos) {
                if (metodo === "POST" && !tk[3]) r = await painelTickets.criarModelo(guild, await lerCorpo(req));
                else if (metodo === "PUT" && tk[3]) r = await painelTickets.salvarModelo(guild, tk[3], await lerCorpo(req));
                else if (metodo === "DELETE" && tk[3]) r = await painelTickets.apagarModelo(guild, tk[3]);
                else return json(res, 405, { erro: "Método não permitido." });
            } else if (metodo === "PUT") {
                r = await painelTickets.salvarConfig(guild, await lerCorpo(req));
            } else if (metodo !== "GET") {
                return json(res, 405, { erro: "Método não permitido." });
            }

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, { ...(await painelTickets.ler(guild)), resultado: r || undefined });
        }

        const rr = caminho.match(/^\/api\/guilds\/(\d+)\/reactroles(?:\/(\d+))?$/);

        if (rr) {
            const guild = await guildAutorizada(req, res, rr[1]);

            if (!guild) return;

            let r = null;

            if (req.method === "POST" && !rr[2]) r = await painelReactRole.criar(guild, await lerCorpo(req));
            else if (req.method === "PUT" && rr[2]) r = await painelReactRole.salvar(guild, rr[2], await lerCorpo(req));
            else if (req.method === "DELETE" && rr[2]) r = await painelReactRole.apagar(guild, rr[2]);
            else if (req.method !== "GET" || rr[2]) return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, { ...(await painelReactRole.ler(guild)), resultado: r || undefined });
        }

        const lg = caminho.match(/^\/api\/guilds\/(\d+)\/logs$/);

        if (lg) {
            const guild = await guildAutorizada(req, res, lg[1]);

            if (!guild) return;

            if (req.method === "PUT") {
                const r = await painelLogs.salvar(guild, await lerCorpo(req));

                if (r.erro) return json(res, 400, r);
            } else if (req.method !== "GET") {
                return json(res, 405, { erro: "Método não permitido." });
            }

            return json(res, 200, await painelLogs.ler(guild));
        }

        const so = caminho.match(/^\/api\/guilds\/(\d+)\/sorteios(?:\/(\d+)(?:\/(encerrar|sortear))?)?$/);

        if (so) {
            const guild = await guildAutorizada(req, res, so[1]);

            if (!guild) return;

            let r = null;

            if (req.method === "POST" && !so[2]) r = await painelSorteio.criar(guild, await lerCorpo(req), usuarioDaRequisicao(req).id);
            else if (req.method === "PUT" && so[2] && !so[3]) r = await painelSorteio.salvar(guild, so[2], await lerCorpo(req));
            else if (req.method === "POST" && so[2] && so[3] === "encerrar") r = await painelSorteio.encerrar(guild, so[2]);
            else if (req.method === "POST" && so[2] && so[3] === "sortear") r = await painelSorteio.sortearDeNovo(guild, so[2]);
            else if (req.method !== "GET" || so[2]) return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, { ...(await painelSorteio.ler(guild)), resultado: r || undefined });
        }

        const cc = caminho.match(/^\/api\/guilds\/(\d+)\/criarcall(?:\/(publicar))?$/);

        if (cc) {
            const guild = await guildAutorizada(req, res, cc[1]);

            if (!guild) return;

            let r = null;

            if (req.method === "PUT" && !cc[2]) r = await painelCriarCall.salvar(guild, await lerCorpo(req));
            else if (req.method === "POST" && cc[2]) r = await painelCriarCall.publicar(guild);
            else if (req.method !== "GET" || cc[2]) return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, { ...(await painelCriarCall.ler(guild)), resultado: r || undefined });
        }

        const em = caminho.match(/^\/api\/guilds\/(\d+)\/embeds(?:\/(\d+))?$/);

        if (em) {
            const guild = await guildAutorizada(req, res, em[1]);

            if (!guild) return;

            const eu = usuarioDaRequisicao(req);
            const nomeUsuario = guild.members?.cache?.get(eu.id)?.user?.username || null;

            let r = null;

            if (req.method === "POST" && !em[2]) r = await painelEmbed.criar(guild, await lerCorpo(req), eu.id, nomeUsuario);
            else if (req.method === "PUT" && em[2]) r = await painelEmbed.salvar(guild, em[2], await lerCorpo(req), nomeUsuario);
            else if (req.method === "DELETE" && em[2]) r = await painelEmbed.excluir(guild, em[2]);
            else if (req.method !== "GET" || em[2]) return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, { ...(await painelEmbed.ler(guild)), resultado: r || undefined });
        }

        const idm = caminho.match(/^\/api\/guilds\/(\d+)\/idiomas(?:\/(traduzir|\d+))?$/);

        if (idm) {
            const guild = await guildAutorizada(req, res, idm[1]);

            if (!guild) return;

            const eu = usuarioDaRequisicao(req);

            if (idm[2] === "traduzir") {
                if (req.method !== "POST") return json(res, 405, { erro: "Método não permitido." });

                const t = await msgIdiomas.traduzirParaPainel(guild, await lerCorpo(req, 200 * 1024));

                if (t.erro) return json(res, 400, t);

                return json(res, 200, t);
            }

            const idMsg = idm[2];
            let r = null;

            if (req.method === "POST" && !idMsg) r = await msgIdiomas.criar(guild, await lerCorpo(req, 200 * 1024), eu.id);
            else if (req.method === "PUT" && idMsg) r = await msgIdiomas.salvar(guild, idMsg, await lerCorpo(req, 200 * 1024));
            else if (req.method === "DELETE" && idMsg) r = await msgIdiomas.excluir(guild, idMsg);
            else if (req.method !== "GET" || idMsg) return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, { ...(await msgIdiomas.ler(guild)), resultado: r || undefined });
        }

        const rf = caminho.match(/^\/api\/guilds\/(\d+)\/rifas(?:\/(\d+)(?:\/(sortear|cancelar))?)?$/);

        if (rf) {
            const guild = await guildAutorizada(req, res, rf[1]);

            if (!guild) return;

            const eu = usuarioDaRequisicao(req);
            let r = null;

            if (req.method === "POST" && !rf[2]) r = await rifas.criar(client, guild, await lerCorpo(req), eu.id);
            else if (req.method === "POST" && rf[2] && rf[3] === "sortear") r = await rifas.sortearAgora(client, guild, rf[2]);
            else if (req.method === "POST" && rf[2] && rf[3] === "cancelar") r = await rifas.cancelarDoPainel(client, guild, rf[2]);
            else if (req.method === "DELETE" && rf[2] && !rf[3]) r = await rifas.excluir(client, guild, rf[2]);
            else if (req.method !== "GET" || rf[2]) return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, { ...(await rifas.ler(client, guild)), resultado: r || undefined });
        }

        const yt = caminho.match(/^\/api\/guilds\/(\d+)\/youtube(?:\/(\d+)(?:\/(testar))?)?$/);

        if (yt) {
            const guild = await guildAutorizada(req, res, yt[1]);

            if (!guild) return;

            let r = null;

            if (req.method === "POST" && !yt[2]) r = await painelYouTube.adicionar(guild, await lerCorpo(req));
            else if (req.method === "PUT" && yt[2] && !yt[3]) r = await painelYouTube.editar(guild, yt[2], await lerCorpo(req));
            else if (req.method === "DELETE" && yt[2] && !yt[3]) r = await painelYouTube.remover(guild, yt[2]);
            else if (req.method === "POST" && yt[2] && yt[3]) r = await painelYouTube.testar(guild, yt[2]);
            else if (req.method !== "GET" || yt[2]) return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, { ...(await painelYouTube.ler(guild)), resultado: r || undefined });
        }

        const rgl = caminho.match(/^\/api\/guilds\/(\d+)\/registro\/registrados(?:\/(\d+))?$/);

        if (rgl) {
            const guild = await guildAutorizada(req, res, rgl[1]);

            if (!guild) return;

            if (req.method === "GET" && !rgl[2]) {
                const url = new URL(req.url, "http://x");

                return json(res, 200, await painelRegistro.listarRegistrados(guild, url.searchParams.get("pagina"), url.searchParams.get("busca")));
            }

            if (req.method === "DELETE" && rgl[2]) {
                const url = new URL(req.url, "http://x");
                const r = await painelRegistro.removerRegistrado(guild, rgl[2], url.searchParams.get("cargo") === "1");

                if (r?.erro) return json(res, 400, r);

                return json(res, 200, r);
            }

            return json(res, 405, { erro: "Método não permitido." });
        }

        const pf = caminho.match(/^\/api\/guilds\/(\d+)\/prefixo$/);

        if (pf) {
            const guild = await guildAutorizada(req, res, pf[1]);

            if (!guild) return;

            if (req.method === "PUT") {
                const corpo = await lerCorpo(req);
                const r = await prefixoServidor.definir(guild.id, corpo?.prefixo);

                if (r?.erro) return json(res, 400, r);
            } else if (req.method !== "GET") {
                return json(res, 405, { erro: "Método não permitido." });
            }

            return json(res, 200, await prefixoServidor.ler(guild.id));
        }

        const cs = caminho.match(/^\/api\/guilds\/(\d+)\/comandos(?:\/(\d+))?$/);

        if (cs) {
            const guild = await guildAutorizada(req, res, cs[1]);

            if (!guild) return;

            // nomes que o servidor não pode usar (comandos do bot)
            const reservados = new Set([...(client.commands?.keys?.() || []), "help", "ajuda"]);
            let r = null;

            if (req.method === "POST" && !cs[2]) r = await comandosServidor.criar(guild.id, await lerCorpo(req), reservados);
            else if (req.method === "PUT" && cs[2]) r = await comandosServidor.editar(guild.id, cs[2], await lerCorpo(req), reservados);
            else if (req.method === "DELETE" && cs[2]) r = await comandosServidor.remover(guild.id, cs[2]);
            else if (req.method !== "GET" || cs[2]) return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, {
                comandos: await comandosServidor.listar(guild.id),
                cargos: [...guild.roles.cache.values()]
                    .filter(c => c.id !== guild.id && !c.managed)
                    .sort((a, b) => b.position - a.position)
                    .map(c => ({ id: c.id, nome: c.name })),
                limite: comandosServidor.LIMITE,
                prefixo: await prefixoServidor.efetivo(guild.id)
            });
        }

        const rg = caminho.match(/^\/api\/guilds\/(\d+)\/registro(?:\/(painel|publicar|paginas|botoes)(?:\/(\d+)(?:\/(botoes))?)?)?$/);

        if (rg) {
            const guild = await guildAutorizada(req, res, rg[1]);

            if (!guild) return;

            const [, , parte, num, sub] = rg;
            const m = req.method;
            let r = null;

            if (m === "GET" && !parte) r = null;
            else if (m === "DELETE" && !parte) r = await painelRegistro.excluirTudo(guild);
            else if (m === "PUT" && parte === "painel" && !num) r = await painelRegistro.salvarPainel(guild, await lerCorpo(req));
            else if (m === "POST" && parte === "publicar" && !num) r = await painelRegistro.publicar(guild);
            else if (m === "POST" && parte === "paginas" && !num) r = await painelRegistro.adicionarPagina(guild);
            else if (m === "PUT" && parte === "paginas" && num && !sub) r = await painelRegistro.salvarPagina(guild, num, await lerCorpo(req));
            else if (m === "DELETE" && parte === "paginas" && num && !sub) r = await painelRegistro.removerPagina(guild, num);
            else if (m === "POST" && parte === "paginas" && num && sub) r = await painelRegistro.adicionarBotao(guild, num, await lerCorpo(req));
            else if (m === "PUT" && parte === "botoes" && num && !sub) r = await painelRegistro.editarBotao(guild, num, await lerCorpo(req));
            else if (m === "DELETE" && parte === "botoes" && num && !sub) r = await painelRegistro.removerBotao(guild, num);
            else return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, { ...(await painelRegistro.ler(guild)), resultado: r || undefined });
        }

        const es = caminho.match(/^\/api\/guilds\/(\d+)\/estatisticas$/);

        if (es && req.method === "GET") {
            const guild = await guildAutorizada(req, res, es[1]);

            if (!guild) return;

            return json(res, 200, await require("./estatisticas.js").ler(guild, Number(url.searchParams.get("dias"))));
        }

        const lj = caminho.match(/^\/api\/guilds\/(\d+)\/loja(?:\/(config|\d+))?$/);

        if (lj) {
            const guild = await guildAutorizada(req, res, lj[1]);

            if (!guild) return;

            let r = null;

            if (req.method === "POST" && !lj[2]) r = await lojaServidor.criar(guild, await lerCorpo(req));
            else if (req.method === "PUT" && lj[2] === "config") r = await lojaServidor.salvarConfig(guild, await lerCorpo(req), canaisDeTexto(guild));
            else if (req.method === "PUT" && lj[2]) r = await lojaServidor.editar(guild, lj[2], await lerCorpo(req));
            else if (req.method === "DELETE" && lj[2] && lj[2] !== "config") r = await lojaServidor.remover(guild, lj[2]);
            else if (req.method !== "GET" || lj[2]) return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, await lojaServidor.ler(guild, canaisDeTexto(guild)));
        }

        const mod = caminho.match(/^\/api\/guilds\/(\d+)\/modulo\/([a-z]+)$/);

        if (mod) {
            const guild = await guildAutorizada(req, res, mod[1]);

            if (!guild) return;

            if (req.method === "PUT") {
                const r = await painelModulos.salvar(guild, mod[2], await lerCorpo(req));

                if (r.erro) return json(res, r.status || 400, { erro: r.erro });
            } else if (req.method !== "GET") {
                return json(res, 405, { erro: "Método não permitido." });
            }

            const dados = await painelModulos.ler(guild, mod[2]);

            if (dados.erro) return json(res, dados.status || 400, { erro: dados.erro });

            return json(res, 200, dados);
        }

        const co = caminho.match(/^\/api\/guilds\/(\d+)\/contadores(?:\/(atualizar|\d+))?$/);

        if (co) {
            const guild = await guildAutorizada(req, res, co[1]);

            if (!guild) return;

            let r = null;

            if (req.method === "POST" && !co[2]) r = await painelContador.adicionar(guild, await lerCorpo(req));
            else if (req.method === "POST" && co[2] === "atualizar") r = await painelContador.atualizarAgora(guild);
            else if (req.method === "PUT" && co[2] && co[2] !== "atualizar") r = await painelContador.editar(guild, co[2], await lerCorpo(req));
            else if (req.method === "DELETE" && co[2] && co[2] !== "atualizar") r = await painelContador.remover(guild, co[2]);
            else if (req.method !== "GET" || co[2]) return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, { ...(await painelContador.ler(guild)), resultado: r || undefined });
        }

        // Área do dono (monitor, servidores, premium, erros, uso, bloqueios, economia, avisos)
        if (caminho.startsWith("/api/dono/")) {
            const s = usuarioDaRequisicao(req);

            if (!s) return json(res, 401, { erro: "Faça login de novo." });
            const donoDoBot = await ehDono(s.id);

            const partes = caminho.slice("/api/dono/".length).split("/").filter(Boolean).map(decodeURIComponent);

            // Quem não é dono só entra se o dono liberou aquela aba (Ver = só leitura, Gerenciar = tudo).
            if (!donoDoBot) {
                const permissao = partes[0] === "equipe"
                    ? { ok: false, motivo: "Só o dono do bot pode usar esta área." }
                    : await equipeDono.pode(s.id, partes[0], req.method).catch(() => ({ ok: false, motivo: "Não consegui conferir seu acesso." }));

                if (!permissao.ok) return json(res, 403, { erro: permissao.motivo });

                // fica registrado quem da equipe alterou algo (o dono vê na aba Equipe)
                if (req.method !== "GET") equipeDono.registrar(s.id, req.method, partes).catch(() => { });
            }

            let corpo = {};

            // o Console aceita anexos (enviados em base64), então o limite dele é maior
            if (req.method === "POST" || req.method === "PUT") corpo = await lerCorpo(req, partes[0] === "console" ? 12 * 1024 * 1024 : LIMITE_CORPO);

            // o dono nunca pode ser bloqueado
            if (partes[0] === "bloqueios" && req.method === "POST" && corpo?.tipo === "usuario" && (await ehDono(String(corpo.id || "")))) {
                return json(res, 400, { erro: "Não dá para bloquear o dono do bot." });
            }

            if (partes[0] === "backup") {
                if (!donoDoBot) return json(res, 403, { erro: "Só o dono do bot pode usar esta área." });

                const r = await require("./backup.js").rota({ metodo: req.method, client });

                return json(res, r.status, r.dados);
            }

            if (partes[0] === "rifas") {
                if (!donoDoBot) return json(res, 403, { erro: "Só o dono do bot pode usar esta área." });

                const r = await require("./rifasGlobais.js").rota({ metodo: req.method, partes: partes.slice(1), corpo, client });

                return json(res, r.status, r.dados);
            }

            if (partes[0] === "equipe") {
                const r = await equipeDono.rota({ metodo: req.method, partes, corpo, client, ehDono });

                return json(res, r.status, r.dados);
            }

            const r = partes[0] === "console"
                ? await require("./consoleBot.js").rota({ metodo: req.method, partes: partes.slice(1), query: url.searchParams, corpo, client, usuarioId: s.id })
                : await painelDono.rota({ metodo: req.method, partes, query: url.searchParams, corpo, client });

            return json(res, r.status, r.dados);
        }

        // Anúncios do site: leitura pública; criar/editar/excluir só o dono do bot
        const an = caminho.match(/^\/api\/anuncios(?:\/(todos|\d+))?$/);

        if (an) {
            const alvo = an[1];

            if (req.method === "GET" && !alvo) return json(res, 200, { anuncios: await anuncios.listarAtivos() });

            const s = usuarioDaRequisicao(req);

            if (!s) return json(res, 401, { erro: "Faça login de novo." });
            if (!(await ehDono(s.id))) {
                const permissao = await equipeDono.pode(s.id, "anuncios", req.method).catch(() => ({ ok: false, motivo: "Não consegui conferir seu acesso." }));

                if (!permissao.ok) return json(res, 403, { erro: permissao.motivo });

                if (req.method !== "GET") equipeDono.registrar(s.id, req.method, ["anuncios", ...(alvo ? [alvo] : [])]).catch(() => { });
            }

            let r = null;

            if (req.method === "GET" && alvo === "todos") return json(res, 200, await anuncios.listarTodos());
            else if (req.method === "POST" && !alvo) r = await anuncios.criar(await lerCorpo(req));
            else if (req.method === "PUT" && /^\d+$/.test(alvo || "")) r = await anuncios.salvar(alvo, await lerCorpo(req));
            else if (req.method === "DELETE" && /^\d+$/.test(alvo || "")) r = await anuncios.excluir(alvo);
            else return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, await anuncios.listarTodos());
        }

        const au = caminho.match(/^\/api\/guilds\/(\d+)\/autorole$/);

        if (au) {
            const guild = await guildAutorizada(req, res, au[1]);

            if (!guild) return;

            let r = null;

            if (req.method === "PUT") r = await painelAutorole.salvar(guild, await lerCorpo(req));
            else if (req.method !== "GET") return json(res, 405, { erro: "Método não permitido." });

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, await painelAutorole.ler(guild));
        }

        const cb = caminho.match(/^\/api\/guilds\/(\d+)\/cargo-bot\/redefinir$/);

        if (cb) {
            if (req.method !== "POST") return json(res, 405, { erro: "Método não permitido." });

            const guild = await guildAutorizada(req, res, cb[1]);

            if (!guild) return;

            const corpo = await lerCorpo(req).catch(() => null);
            const campo = corpo?.campo === "nome" ? "nome" : "cor";
            const r = campo === "nome" ? await corCargoBot.aplicarNome(guild) : await corCargoBot.aplicar(guild);

            if (r?.erro) return json(res, 400, r);

            return json(res, 200, { ok: true });
        }

        const av = caminho.match(/^\/api\/guilds\/(\d+)\/avisos$/);

        if (av) {
            const guild = await guildAutorizada(req, res, av[1]);

            if (!guild) return;

            if (req.method === "PUT") {
                const corpo = await lerCorpo(req);
                const canal = corpo?.canal ? String(corpo.canal) : null;

                if (canal && !canalValido(guild, canal)) return json(res, 400, { erro: "Canal inválido." });

                await avisosServidor.definir(guild.id, canal);
            } else if (req.method !== "GET") {
                return json(res, 405, { erro: "Método não permitido." });
            }

            return json(res, 200, { canal: await avisosServidor.obter(guild.id), canais: canaisDeTexto(guild) });
        }

        const pp = caminho.match(/^\/api\/guilds\/(\d+)\/premium\/perfil$/);

        if (pp) {
            const guild = await guildAutorizada(req, res, pp[1]);

            if (!guild) return;

            if (req.method === "POST") {
                const corpo = await lerCorpo(req, 4 * 1024 * 1024);
                const r = await painelPerfilServidor.salvar(guild, corpo || {});

                if (r?.erro) return json(res, 400, r);
            } else if (req.method === "DELETE") {
                await painelPerfilServidor.resetar(guild.client, guild.id);
            } else if (req.method !== "GET") {
                return json(res, 405, { erro: "Método não permitido." });
            }

            return json(res, 200, await painelPerfilServidor.ler(guild));
        }

        const ps = caminho.match(/^\/api\/guilds\/(\d+)\/premium$/);

        if (ps) {
            const guild = await guildAutorizada(req, res, ps[1]);

            if (!guild) return;

            const sessao = usuarioDaRequisicao(req);

            if (req.method === "POST") {
                const r = await painelPremiumServidor.comprar(guild, sessao.id);

                if (r?.erro) return json(res, 400, r);
            } else if (req.method !== "GET") {
                return json(res, 405, { erro: "Método não permitido." });
            }

            return json(res, 200, await painelPremiumServidor.ler(guild, sessao.id));
        }

        return json(res, 404, { erro: "Rota não encontrada." });
    })().catch(e => {
        if (!res.headersSent) {
            json(res, e?.message === "json" || e?.message === "grande" ? 400 : 500, {
                erro: e?.message === "json" ? "JSON inválido." : e?.message === "grande" ? "Dados grandes demais." : "Erro interno."
            });
        }

        if (!["json", "grande"].includes(e?.message)) {
            console.error("❌ Painel:", e?.message || e);
        }
    });

    return true;
}

function iniciar(clienteDiscord) {
    client = clienteDiscord;

    if (!ligada()) {
        console.warn(
            "⚠️ Painel: faltam variáveis (DISCORD_CLIENT_SECRET, SESSION_SECRET ou CLIENT_ID). A API do painel está desligada."
        );

        return;
    }

    console.log(`🌐 Painel pronto. Redirecionamento OAuth2: ${REDIRECT_URI}`);
}

module.exports = { iniciar, tratar, _teste: { assinar, verificar, salvarConfig, lerConfig, podeGerenciar } };
