// =====================================================
// ⛏️ MINECRAFT (status do servidor + log de eventos)
// =====================================================
// • Status: o bot consulta o servidor (API pública mcsrvstat.us) e mantém uma
//   mensagem atualizada num canal (a cada 5 min). Funciona com qualquer servidor
//   Java público, inclusive Aternos.
// • Log: um plugin no servidor de Minecraft envia os eventos (entrar, sair, chat,
//   morte, conquista, iniciar, parar) para a API do bot com um token; o bot posta
//   no canal de log. Precisa de plugin, então não funciona no Aternos sem plugins.

const crypto = require("crypto");
const { ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { mysqlPool } = require("./database/database.js");
const { cartao, enviarV2 } = require("./v2.js");

const MAX_LINKS = 5;
const INTERVALO_PAINEL_MS = 5 * 60 * 1000;
const CACHE_STATUS_MS = 60 * 1000;
const LIMITE_EVENTOS = 20;          // por servidor do Discord...
const JANELA_EVENTOS_MS = 10 * 1000; // ...a cada 10 segundos

const EVENTOS = {
    entrada: "🟢 Jogador entrou",
    saida: "🔴 Jogador saiu",
    chat: "💬 Chat",
    morte: "💀 Mortes",
    conquista: "🏆 Conquistas",
    inicio: "✅ Servidor iniciou",
    parada: "⛔ Servidor parou"
};

const PADRAO_EVENTOS = { entrada: true, saida: true, chat: true, morte: true, conquista: true, inicio: true, parada: true };

// ---------- tabela ----------

let tabelaPronta = null;

function prepararTabela() {
    if (!tabelaPronta) {
        tabelaPronta = mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS minecraft_servidor (
                guild_id VARCHAR(30) PRIMARY KEY,
                ip VARCHAR(120) NULL,
                canal_status VARCHAR(30) NULL,
                msg_status VARCHAR(30) NULL,
                canal_log VARCHAR(30) NULL,
                token_hash CHAR(64) NULL,
                eventos TEXT NULL,
                INDEX idx_token (token_hash)
            )
        `).then(() => mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS minecraft_vinculos (
                guild_id VARCHAR(30) NOT NULL,
                user_id VARCHAR(30) NOT NULL,
                uuid CHAR(32) NOT NULL,
                nome VARCHAR(32) NOT NULL,
                em BIGINT NOT NULL,
                PRIMARY KEY (guild_id, user_id),
                UNIQUE KEY uq_uuid (guild_id, uuid)
            )
        `)).then(() => mysqlPool.query(`
            CREATE TABLE IF NOT EXISTS minecraft_tempo (
                guild_id VARCHAR(30) NOT NULL,
                chave VARCHAR(16) NOT NULL,
                nome VARCHAR(16) NOT NULL,
                segundos BIGINT NOT NULL DEFAULT 0,
                sessao_inicio BIGINT NULL,
                PRIMARY KEY (guild_id, chave),
                INDEX idx_tempo (guild_id, segundos)
            )
        `)).then(async () => {
            for (const coluna of ["nome VARCHAR(80) NULL", "links TEXT NULL", "ponte TINYINT NOT NULL DEFAULT 0", "cargo_vinculo VARCHAR(30) NULL", "controle TINYINT NOT NULL DEFAULT 0", "aviso_online TINYINT NOT NULL DEFAULT 0"]) {
                try {
                    await mysqlPool.query(`ALTER TABLE minecraft_servidor ADD COLUMN ${coluna}`);
                } catch (e) {
                    if (e && e.errno !== 1060) throw e; // 1060 = coluna já existe
                }
            }
        }).catch(e => { tabelaPronta = null; throw e; });
    }

    return tabelaPronta;
}

function lerLinks(texto) {
    try {
        const v = JSON.parse(texto || "[]");

        return Array.isArray(v) ? v.filter(l => l && l.rotulo && l.url).slice(0, MAX_LINKS) : [];
    } catch {
        return [];
    }
}

// links dos botões do painel: só https, rótulo curto
function validarLinks(entrada) {
    if (!Array.isArray(entrada)) return { links: [] };

    const links = [];

    for (const l of entrada.slice(0, MAX_LINKS)) {
        const rotulo = String(l?.rotulo || "").replace(/\s+/g, " ").trim();
        const bruto = String(l?.url || "").trim();

        if (!rotulo && !bruto) continue;

        let u;

        try { u = new URL(bruto); } catch { return { erro: `Link inválido: "${bruto}". Use um endereço completo, começando com https://` }; }

        if (u.protocol !== "https:") return { erro: "Os links precisam começar com https://" };
        if (!rotulo || rotulo.length > 30) return { erro: "Cada botão precisa de um nome de até 30 letras." };
        if (u.toString().length > 300) return { erro: "Link muito longo." };

        links.push({ rotulo, url: u.toString() });
    }

    return { links };
}

function lerEventos(texto) {
    try {
        const o = JSON.parse(texto || "{}");

        return Object.fromEntries(Object.keys(EVENTOS).map(k => [k, o[k] === undefined ? PADRAO_EVENTOS[k] : !!o[k]]));
    } catch {
        return { ...PADRAO_EVENTOS };
    }
}

function linhaParaConfig(l) {
    return {
        ip: l?.ip || "",
        nome: l?.nome || "",
        links: lerLinks(l?.links),
        canalStatus: l?.canal_status || "",
        canalLog: l?.canal_log || "",
        ponte: !!l?.ponte,
        cargoVinculo: l?.cargo_vinculo || "",
        controle: !!l?.controle,
        avisoOnline: !!l?.aviso_online,
        pluginVisto: l?.guild_id ? (vistoEm.get(l.guild_id) || 0) : 0,
        eventos: lerEventos(l?.eventos),
        temToken: !!l?.token_hash
    };
}

async function ler(guildId) {
    await prepararTabela();

    const [l] = await mysqlPool.query("SELECT * FROM minecraft_servidor WHERE guild_id = ?", [String(guildId)]);

    return linhaParaConfig(l[0]);
}

// ---------- validações ----------

// nome ou IP (com porta opcional): letras, números, ponto, hífen
const REGEX_IP = /^[a-z0-9]([a-z0-9.-]{0,110}[a-z0-9])?(:\d{1,5})?$/i;

function ipValido(ip) {
    const t = String(ip || "").trim();

    if (!REGEX_IP.test(t)) return null;

    const porta = t.match(/:(\d+)$/);

    if (porta && Number(porta[1]) > 65535) return null;

    return t.toLowerCase();
}

function ehCanalDeTexto(canal) {
    return canal?.type === ChannelType.GuildText || canal?.type === ChannelType.GuildAnnouncement;
}

async function salvar(guild, corpo) {
    await prepararTabela();

    const ip = corpo.ip ? ipValido(corpo.ip) : "";

    if (corpo.ip && !ip) return { erro: "IP inválido. Use algo como play.exemplo.com ou meuserver.aternos.me:25565." };

    const nome = String(corpo.nome || "").replace(/\s+/g, " ").trim();

    if (nome.length > 60) return { erro: "O nome do servidor pode ter até 60 letras." };

    const vl = validarLinks(corpo.links);

    if (vl.erro) return { erro: vl.erro };

    const ponte = !!corpo.ponte;
    const controle = !!corpo.controle;
    const avisoOnline = !!corpo.avisoOnline;
    const cargoVinculo = corpo.cargoVinculo ? String(corpo.cargoVinculo) : "";

    if (cargoVinculo) {
        const cargo = guild.roles.cache.get(cargoVinculo);
        const eu = guild.members.me;

        if (!cargo || cargo.id === guild.id || cargo.managed) return { erro: "Cargo inválido." };
        if (eu && cargo.position >= eu.roles.highest.position) return { erro: "Esse cargo está acima do cargo do bot. Suba o cargo do bot nas configurações do Discord para ele poder dar esse cargo." };
    }

    const canalStatus = corpo.canalStatus ? String(corpo.canalStatus) : "";
    const canalLog = corpo.canalLog ? String(corpo.canalLog) : "";

    for (const id of [canalStatus, canalLog]) {
        if (id && !ehCanalDeTexto(guild.channels.cache.get(id))) return { erro: "Canal inválido." };
    }

    if (ponte && !canalLog) return { erro: "Escolha o canal do log para usar o chat de duas vias (é nele que as mensagens são lidas)." };

    if (avisoOnline && !canalStatus && !canalLog) return { erro: "Para avisar quando o servidor ligar, escolha o canal do painel de status ou do log." };

    if (canalStatus && !ip) return { erro: "Informe o IP do servidor para usar o painel de status." };

    const eventos = lerEventos(JSON.stringify(corpo.eventos || {}));

    const [l] = await mysqlPool.query("SELECT canal_status, ip FROM minecraft_servidor WHERE guild_id = ?", [guild.id]);
    const antes = l[0];

    // trocou de canal: a mensagem antiga não vale mais
    const manterMsg = antes && antes.canal_status === (canalStatus || null);

    await mysqlPool.query(
        `INSERT INTO minecraft_servidor (guild_id, ip, canal_status, canal_log, eventos, nome, links, ponte, cargo_vinculo, controle, aviso_online)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE ip = VALUES(ip), canal_status = VALUES(canal_status),
            canal_log = VALUES(canal_log), eventos = VALUES(eventos),
            nome = VALUES(nome), links = VALUES(links), ponte = VALUES(ponte), cargo_vinculo = VALUES(cargo_vinculo),
            controle = VALUES(controle), aviso_online = VALUES(aviso_online)`,
        [guild.id, ip || null, canalStatus || null, canalLog || null, JSON.stringify(eventos), nome || null, JSON.stringify(vl.links), ponte ? 1 : 0, cargoVinculo || null, controle ? 1 : 0, avisoOnline ? 1 : 0]
    );

    if (!manterMsg) await mysqlPool.query("UPDATE minecraft_servidor SET msg_status = NULL WHERE guild_id = ?", [guild.id]);

    if (ponte && canalLog) canaisPonte.set(canalLog, guild.id);
    for (const [canal, g] of canaisPonte) if (g === guild.id && (!ponte || canal !== canalLog)) canaisPonte.delete(canal);

    atualizarPainel(guild.client, guild.id).catch(() => { });

    return { sucesso: true };
}

// ---------- token do plugin ----------

const hashToken = t => crypto.createHash("sha256").update(String(t)).digest("hex");

async function gerarToken(guildId) {
    await prepararTabela();

    const token = "mc_" + crypto.randomBytes(24).toString("hex");

    await mysqlPool.query(
        `INSERT INTO minecraft_servidor (guild_id, token_hash) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash)`,
        [String(guildId), hashToken(token)]
    );

    return token; // aparece UMA vez; no banco fica só o hash
}

async function removerToken(guildId) {
    await prepararTabela();
    await mysqlPool.query("UPDATE minecraft_servidor SET token_hash = NULL WHERE guild_id = ?", [String(guildId)]);
}

// ---------- consulta de servidor ----------

// permite trocar a função de rede nos testes
const rede = {
    async json(url, tempo = 8000) {
        const r = await fetch(url, {
            headers: { "User-Agent": "Zylvekai-Discord-Bot (github.com/miguelbelardt)" },
            signal: AbortSignal.timeout(tempo)
        });

        if (r.status === 204 || r.status === 404) return null;
        if (!r.ok) throw new Error("HTTP " + r.status);

        return r.json();
    }
};

const cacheStatus = new Map();

function decodificar(t) {
    return String(t || "")
        .replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&quot;/g, "\"")
        .replace(/&#0?39;/g, "'").replace(/&amp;/g, "&");
}

// Aternos (e hosts parecidos) respondem "online" quando o servidor está desligado,
// com uma versão tipo "● Offline" e um texto de propaganda. Aqui isso vira o estado real.
function interpretar(d) {
    const versaoCrua = decodificar(d?.version || "").trim();
    const motd = decodificar((d?.motd?.clean || []).join("\n")).trim();
    const marcador = versaoCrua.match(/^[●•]\s*(.+)$/);

    let estado = d?.online ? "online" : "offline";

    if (marcador) {
        const rotulo = marcador[1].toLowerCase();

        estado = /offline/.test(rotulo) ? "offline" : "iniciando";
    } else if (d?.online && /this server is offline/i.test(motd)) {
        estado = "offline";
    }

    const placeholder = !!marcador || /this server is offline/i.test(motd);

    return {
        estado,
        online: estado === "online",
        versao: placeholder ? "" : versaoCrua,
        motd: placeholder ? "" : motd.split("\n").slice(0, 2).join("\n").slice(0, 200)
    };
}

async function consultar(ip) {
    const chave = String(ip).toLowerCase();
    const guardado = cacheStatus.get(chave);

    if (guardado && Date.now() - guardado.em < CACHE_STATUS_MS) return guardado.dados;

    const d = await rede.json(`https://api.mcsrvstat.us/3/${encodeURIComponent(chave)}`);
    const i = interpretar(d);

    const dados = {
        ip: chave,
        estado: i.estado,
        online: i.online,
        jogadores: i.online ? (d?.players?.online ?? 0) : 0,
        max: i.online ? (d?.players?.max ?? 0) : 0,
        lista: i.online ? (d?.players?.list || []).map(j => j.name).filter(Boolean).slice(0, 40) : [],
        versao: i.versao,
        motd: i.motd,
        icone: `https://api.mcsrvstat.us/icon/${encodeURIComponent(chave)}`
    };

    cacheStatus.set(chave, { em: Date.now(), dados });

    return dados;
}

function escapar(texto) {
    return String(texto).replace(/[\\*_~`|>@#<]/g, m => "\\" + m);
}

function cartaoStatus(dados, opcoes = {}) {
    const estado = dados.estado || (dados.online ? "online" : "offline");
    const cor = { online: 0x57F287, offline: 0xED4245, iniciando: 0xFEE75C }[estado];
    const rotuloEstado = { online: "Online", offline: "Offline", iniciando: "Ligando" }[estado];
    const emojiEstado = { online: "🟢", offline: "🔴", iniciando: "🟡" }[estado];
    const nome = opcoes.nome ? ` — ${escapar(opcoes.nome)}` : "";
    const bloco = v => "```\n" + String(v).replace(/`/g, "'") + "\n```";

    const campos = [
        `**👥 Jogadores online**\n${bloco(estado === "online" ? `${dados.jogadores}/${dados.max}` : "0/0")}`,
        `**🌐 IP do servidor**\n${bloco(dados.ip)}`,
        `**🔧 Versão**\n${bloco(dados.versao || "—")}`,
        `**📶 Status**\n${bloco(rotuloEstado)}`
    ];

    if (estado === "online" && dados.lista.length) {
        campos.push(`**🎮 Jogando agora**\n${dados.lista.map(escapar).join(", ")}`);
    }

    if (estado === "online" && dados.motd) campos.push(`> ${escapar(dados.motd).replace(/\n/g, "\n> ")}`);

    const itens = [
        { secao: `### ${emojiEstado} Servidor ${rotuloEstado}${nome}`, miniatura: dados.icone },
        "---",
        campos.join("\n\n"),
        `✨ Última atualização: <t:${Math.floor((opcoes.atualizadoEm || Date.now()) / 1000)}:R>`
    ];

    const links = (opcoes.links || []).slice(0, MAX_LINKS);

    if (links.length) {
        itens.push("---", new ActionRowBuilder().addComponents(
            links.map(l => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(l.rotulo).setURL(l.url))
        ));
    }

    return enviarV2(cartao({ cor, itens }));
}

// ---------- painel de status (mensagem que se atualiza) ----------

async function atualizarPainel(client, guildId) {
    await prepararTabela();

    const [l] = await mysqlPool.query("SELECT * FROM minecraft_servidor WHERE guild_id = ?", [String(guildId)]);
    const cfg = l[0];

    if (!cfg?.ip || !cfg.canal_status) return false;

    const canal = await client.channels.fetch(cfg.canal_status).catch(() => null);

    if (!ehCanalDeTexto(canal)) return false;

    let dados;

    try {
        dados = await consultar(cfg.ip);
    } catch {
        return false; // API fora do ar: mantém a mensagem como está
    }

    const conteudo = cartaoStatus(dados, { nome: cfg.nome, links: lerLinks(cfg.links), atualizadoEm: Date.now() });

    if (cfg.msg_status) {
        const msg = await canal.messages.fetch(cfg.msg_status).catch(() => null);

        if (msg) {
            await msg.edit(conteudo).catch(() => { });

            return true;
        }
    }

    const nova = await canal.send(conteudo).catch(() => null);

    if (nova) await mysqlPool.query("UPDATE minecraft_servidor SET msg_status = ? WHERE guild_id = ?", [nova.id, String(guildId)]);

    return !!nova;
}

async function varrerPaineis(client) {
    try {
        await prepararTabela();

        const [linhas] = await mysqlPool.query(
            "SELECT guild_id FROM minecraft_servidor WHERE ip IS NOT NULL AND canal_status IS NOT NULL"
        );

        for (const l of linhas) {
            if (!client.guilds.cache.has(l.guild_id)) continue;

            await atualizarPainel(client, l.guild_id).catch(() => { });
            await new Promise(r => setTimeout(r, 1500));
        }
    } catch (e) {
        console.error("❌ Painel do Minecraft:", e.message);
    }
}

function iniciar(client) {
    carregarPontes().catch(e => console.error("❌ Chat de duas vias do Minecraft:", e.message));
    setTimeout(() => varrerPaineis(client), 30 * 1000);
    setInterval(() => varrerPaineis(client), INTERVALO_PAINEL_MS);
    setInterval(() => varrerAvisos(client), 60 * 1000);
}


// ---------- controle do servidor pelo Discord (parar / comando) ----------
// O bot NÃO executa nada sozinho: ele coloca o pedido numa fila e o PLUGIN, dentro do
// servidor, confere se o jogador vinculado é OP de verdade antes de executar.

const acoesFila = new Map();       // guild_id -> [{ id, uuid, tipo, texto, em }]
const acoesPendentes = new Map();  // id -> { resolver, timer }
const ultimaAcao = new Map();      // guild_id -> timestamp
const ESPERA_ACAO_MS = 5000;
const TEMPO_RESPOSTA_MS = 10000;
const PLUGIN_ATIVO_MS = 30000;

function limparComando(bruto) {
    let t = String(bruto || "").trim().replace(/^\/+/, "");

    if (!t) return { erro: "Escreva o comando. Exemplo: `whitelist add Nick`." };
    if (t.length > 200) return { erro: "Comando muito longo (máximo 200 letras)." };
    if (/[\u0000-\u001f\u007f]/.test(t)) return { erro: "O comando não pode ter quebras de linha." };
    if (/^stop\b/i.test(t)) return { erro: "Para desligar o servidor use `/minecraft parar`." };

    return { texto: t };
}

async function pedirAcao(guild, userId, tipo, bruto, agora = Date.now()) {
    if (!["parar", "comando"].includes(tipo)) return { erro: "Ação inválida." };

    const cfg = await ler(guild.id);

    if (!cfg.temToken) return { erro: "O plugin ainda não foi configurado neste servidor (gere o token no site)." };
    if (!cfg.controle) return { erro: "O controle do servidor pelo Discord está desligado. Quem gerencia o servidor liga isso na aba Minecraft do site." };

    const v = await buscarVinculo(guild.id, userId);

    if (!v) return { erro: "Você precisa vincular sua conta do Minecraft primeiro (`/vincular` no jogo e depois `/minecraft vincular`)." };

    let texto = "";

    if (tipo === "comando") {
        const c = limparComando(bruto);

        if (c.erro) return c;

        texto = c.texto;
    }

    if (agora - (vistoEm.get(guild.id) || 0) > PLUGIN_ATIVO_MS) {
        return { erro: "O servidor parece desligado (ou está com uma versão antiga do plugin). Ligue o servidor e tente de novo." };
    }

    if (agora - (ultimaAcao.get(guild.id) || 0) < ESPERA_ACAO_MS) return { erro: "Calma! Espere alguns segundos entre as ações." };

    ultimaAcao.set(guild.id, agora);

    const id = crypto.randomBytes(6).toString("hex");

    const resposta = new Promise(resolver => {
        const timer = setTimeout(() => { acoesPendentes.delete(id); resolver({ erro: "O servidor não respondeu a tempo. Ele pode estar travado ou desligando." }); }, TEMPO_RESPOSTA_MS);

        acoesPendentes.set(id, { resolver, timer });
    });

    const fila = acoesFila.get(guild.id) || [];

    fila.push({ id, uuid: v.uuid, tipo, texto, em: agora });
    acoesFila.set(guild.id, fila.slice(-10));

    const r = await resposta;

    if (!r.erro) await avisarLog(guild, `${tipo === "parar" ? "🛑" : "⌨️"} **${escapar(v.nome)}** ${tipo === "parar" ? "parou o servidor" : `executou \`${texto.replace(/`/g, "'")}\``} pelo Discord.`, cfg);

    return r.erro ? r : { ok: true, mensagem: r.mensagem, nome: v.nome, texto };
}

async function avisarLog(guild, linha, cfg) {
    const canal = cfg.canalLog && guild.channels.cache.get(cfg.canalLog);

    if (ehCanalDeTexto(canal)) await canal.send({ content: linha, allowedMentions: { parse: [] } }).catch(() => { });
}

// plugin -> bot: "tem alguma ação para eu fazer?"
async function buscarAcoes(token) {
    if (!/^mc_[a-f0-9]{48}$/.test(String(token || ""))) return { status: 401, erro: "Token inválido." };

    await prepararTabela();

    const [l] = await mysqlPool.query("SELECT guild_id, controle FROM minecraft_servidor WHERE token_hash = ?", [hashToken(token)]);

    if (!l[0]) return { status: 401, erro: "Token inválido." };

    const guildId = l[0].guild_id;

    vistoEm.set(guildId, Date.now());

    if (!l[0].controle) return { status: 200, linhas: [] };

    const agora = Date.now();
    const fila = (acoesFila.get(guildId) || []).filter(a => agora - a.em < TEMPO_RESPOSTA_MS);

    acoesFila.set(guildId, []);

    return { status: 200, linhas: fila.map(a => `${a.id}\t${a.uuid}\t${a.tipo}\t${a.texto}`) };
}

// plugin -> bot: resultado ({ id, ok, mensagem })
async function resultadoAcao(token, corpo) {
    if (!/^mc_[a-f0-9]{48}$/.test(String(token || ""))) return { status: 401, erro: "Token inválido." };

    await prepararTabela();

    const [l] = await mysqlPool.query("SELECT guild_id FROM minecraft_servidor WHERE token_hash = ?", [hashToken(token)]);

    if (!l[0]) return { status: 401, erro: "Token inválido." };

    const id = String(corpo?.id || "");
    const p = acoesPendentes.get(id);

    if (!p) return { status: 200, ignorado: true };

    clearTimeout(p.timer);
    acoesPendentes.delete(id);

    const mensagem = String(corpo?.mensagem || "").slice(0, 300);

    p.resolver(corpo?.ok === true ? { mensagem } : { erro: mensagem || "O servidor recusou a ação." });

    return { status: 200, ok: true };
}

// ---------- aviso "o servidor ligou" ----------

const ultimoEstado = new Map(); // guild_id -> estado
const ultimoAviso = new Map();  // guild_id -> timestamp

async function avisarOnline(client, cfg, dados) {
    const agora = Date.now();

    if (agora - (ultimoAviso.get(cfg.guild_id) || 0) < 2 * 60 * 1000) return;

    const canal = await client.channels.fetch(cfg.canal_status || cfg.canal_log).catch(() => null);

    if (!ehCanalDeTexto(canal)) return;

    ultimoAviso.set(cfg.guild_id, agora);

    await canal.send({
        content: `🟢 **${escapar(cfg.nome || "O servidor")}** ficou online!${cfg.ip ? ` Entre em \`${cfg.ip}\`` : ""}`,
        allowedMentions: { parse: [] }
    }).catch(() => { });
}

async function varrerAvisos(client) {
    try {
        await prepararTabela();

        const [linhas] = await mysqlPool.query("SELECT * FROM minecraft_servidor WHERE aviso_online = 1 AND ip IS NOT NULL");

        for (const cfg of linhas) {
            if (!client.guilds.cache.has(cfg.guild_id)) continue;

            try {
                const dados = await consultar(cfg.ip);
                const antes = ultimoEstado.get(cfg.guild_id);

                ultimoEstado.set(cfg.guild_id, dados.estado);

                // só avisa na TRANSIÇÃO (offline/iniciando -> online); o primeiro valor só serve de referência
                if (antes && antes !== "online" && dados.estado === "online") await avisarOnline(client, cfg, dados);
            } catch { /* API fora do ar: tenta no próximo ciclo */ }

            await new Promise(r => setTimeout(r, 1500));
        }
    } catch (e) {
        console.error("❌ Aviso de servidor online:", e.message);
    }
}

// ---------- chat de duas vias (Discord -> Minecraft) ----------
// O plugin pergunta ao bot, a cada poucos segundos, se há mensagens novas do Discord.

const canaisPonte = new Map();   // id do canal -> id do servidor
const filas = new Map();         // id do servidor -> [{ autor, texto, em }]
const vistoEm = new Map();       // id do servidor -> última vez que o plugin falou com o bot
const MAX_FILA = 50;
const VALIDADE_MENSAGEM_MS = 2 * 60 * 1000;

async function carregarPontes() {
    await prepararTabela();

    const [linhas] = await mysqlPool.query("SELECT guild_id, canal_log FROM minecraft_servidor WHERE ponte = 1 AND canal_log IS NOT NULL");

    canaisPonte.clear();
    for (const l of linhas) canaisPonte.set(l.canal_log, l.guild_id);
}

// nada de códigos de cor (§), quebras de linha ou texto gigante indo para o jogo
function paraJogo(texto, max) {
    return String(texto ?? "").replace(/[\u0000-\u001f\u007f§]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function aoMensagem(message) {
    const guildId = message.guild && canaisPonte.get(message.channelId);

    if (!guildId || guildId !== message.guild.id || message.author?.bot || message.system) return;

    let texto = paraJogo(message.cleanContent, 200);

    if (message.attachments?.size) texto = (texto + " [anexo]").trim();

    if (!texto) return;

    const autor = paraJogo(message.member?.displayName || message.author.username, 32) || "Discord";
    const fila = filas.get(guildId) || [];

    fila.push({ autor, texto, em: Date.now() });

    while (fila.length > MAX_FILA) fila.shift();

    filas.set(guildId, fila);
}

// o plugin busca (e esvazia) a fila; devolve linhas "autor<TAB>texto"
async function buscarMensagens(token) {
    if (!/^mc_[a-f0-9]{48}$/.test(String(token || ""))) return { status: 401, erro: "Token inválido." };

    await prepararTabela();

    const [l] = await mysqlPool.query("SELECT guild_id, ponte FROM minecraft_servidor WHERE token_hash = ?", [hashToken(token)]);

    if (!l[0]) return { status: 401, erro: "Token inválido." };

    const guildId = l[0].guild_id;

    vistoEm.set(guildId, Date.now());

    if (!l[0].ponte) return { status: 200, linhas: [] };

    const agora = Date.now();
    const fila = (filas.get(guildId) || []).filter(m => agora - m.em < VALIDADE_MENSAGEM_MS);

    filas.set(guildId, []);

    return { status: 200, linhas: fila.map(m => `${m.autor}\t${m.texto}`) };
}

// ---------- log de eventos (vem do plugin) ----------

const janelas = new Map(); // guild_id -> { inicio, qtd }

function dentroDoLimite(guildId, agora = Date.now()) {
    const j = janelas.get(guildId);

    if (!j || agora - j.inicio > JANELA_EVENTOS_MS) {
        janelas.set(guildId, { inicio: agora, qtd: 1 });

        return true;
    }

    j.qtd++;

    return j.qtd <= LIMITE_EVENTOS;
}

function limpar(texto, max) {
    return escapar(String(texto ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max));
}

function montarLinha(tipo, jogador, texto) {
    const j = jogador ? `**${limpar(jogador, 32)}**` : "";
    const t = limpar(texto, 300);

    switch (tipo) {
        case "entrada": return `🟢 ${j} entrou no servidor.`;
        case "saida": return `🔴 ${j} saiu do servidor.`;
        case "chat": return t ? `💬 ${j}: ${t}` : null;
        case "morte": return `💀 ${t || `${j} morreu.`}`;
        case "conquista": return `🏆 ${j} conquistou **${t || "uma conquista"}**.`;
        case "inicio": return "✅ **Servidor iniciado!**";
        case "parada": return "⛔ **Servidor parou.**";
        default: return null;
    }
}

async function registrarEvento(client, token, corpo) {
    if (!/^mc_[a-f0-9]{48}$/.test(String(token || ""))) return { status: 401, erro: "Token inválido." };

    await prepararTabela();

    const [l] = await mysqlPool.query("SELECT * FROM minecraft_servidor WHERE token_hash = ?", [hashToken(token)]);
    const cfg = l[0];

    if (!cfg) return { status: 401, erro: "Token inválido." };

    vistoEm.set(cfg.guild_id, Date.now());

    const tipo = String(corpo?.tipo || "");

    if (!EVENTOS[tipo]) return { status: 400, erro: "Tipo de evento inválido." };

    // Tempo jogado: conta mesmo que o canal de log não esteja configurado.
    await contarTempo(cfg.guild_id, tipo, corpo?.jogador).catch(e => console.error("❌ Minecraft: erro ao contar tempo jogado:", e?.message || e));

    if (tipo === "inicio" && cfg.aviso_online) avisarOnline(client, cfg, null).catch(() => { });

    const eventos = lerEventos(cfg.eventos);

    if (!eventos[tipo] || !cfg.canal_log) return { status: 200, ignorado: true };

    if (!dentroDoLimite(cfg.guild_id)) return { status: 429, erro: "Muitos eventos. Tente de novo em instantes." };

    const linha = montarLinha(tipo, corpo?.jogador, corpo?.texto);

    if (!linha) return { status: 400, erro: "Evento sem conteúdo." };

    const canal = await client.channels.fetch(cfg.canal_log).catch(() => null);

    if (!ehCanalDeTexto(canal)) return { status: 409, erro: "O canal de log não existe mais." };

    await canal.send({ content: linha, allowedMentions: { parse: [] } }).catch(() => { });

    return { status: 200, ok: true };
}

// ---------- tempo jogado ----------
// "entrada" abre uma sessão, "saida" fecha e soma. Se o servidor cair sem avisar,
// a sessão aberta é descartada na próxima entrada/início (e nunca vale mais que 12 h).

const MAX_SESSAO_S = 12 * 60 * 60;

async function contarTempo(guildId, tipo, jogador, agora = Date.now()) {
    const g = String(guildId);

    if (tipo === "inicio") {
        await mysqlPool.query("UPDATE minecraft_tempo SET sessao_inicio = NULL WHERE guild_id = ?", [g]);
        return;
    }

    const fechar = "segundos = segundos + LEAST(?, GREATEST(0, FLOOR((? - sessao_inicio) / 1000))), sessao_inicio = NULL";

    if (tipo === "parada") {
        await mysqlPool.query(`UPDATE minecraft_tempo SET ${fechar} WHERE guild_id = ? AND sessao_inicio IS NOT NULL`, [MAX_SESSAO_S, agora, g]);
        return;
    }

    if (tipo !== "entrada" && tipo !== "saida") return;

    const nome = String(jogador || "").trim();

    if (!/^[A-Za-z0-9_]{1,16}$/.test(nome)) return;

    if (tipo === "entrada") {
        await mysqlPool.query(
            `INSERT INTO minecraft_tempo (guild_id, chave, nome, segundos, sessao_inicio) VALUES (?, ?, ?, 0, ?)
             ON DUPLICATE KEY UPDATE nome = VALUES(nome), sessao_inicio = VALUES(sessao_inicio)`,
            [g, nome.toLowerCase(), nome, agora]
        );
        return;
    }

    await mysqlPool.query(
        `UPDATE minecraft_tempo SET ${fechar} WHERE guild_id = ? AND chave = ? AND sessao_inicio IS NOT NULL`,
        [MAX_SESSAO_S, agora, g, nome.toLowerCase()]
    );
}

async function rankingTempo(guildId, limite = 10, agora = Date.now()) {
    await prepararTabela();

    const [l] = await mysqlPool.query(
        `SELECT nome, segundos + IF(sessao_inicio IS NULL, 0, LEAST(?, GREATEST(0, FLOOR((? - sessao_inicio) / 1000)))) AS total,
                sessao_inicio IS NOT NULL AS online
         FROM minecraft_tempo WHERE guild_id = ?
         ORDER BY total DESC, nome ASC LIMIT ?`,
        [MAX_SESSAO_S, agora, String(guildId), Math.min(25, Math.max(1, Number(limite) || 10))]
    );

    return l.filter(x => Number(x.total) > 0).map(x => ({ nome: x.nome, segundos: Number(x.total), online: Boolean(Number(x.online)) }));
}

async function tempoDe(guildId, nome, agora = Date.now()) {
    await prepararTabela();

    const chave = String(nome || "").toLowerCase();
    const total = "segundos + IF(sessao_inicio IS NULL, 0, LEAST(?, GREATEST(0, FLOOR((? - sessao_inicio) / 1000))))";

    const [l] = await mysqlPool.query(
        `SELECT ${total} AS total FROM minecraft_tempo WHERE guild_id = ? AND chave = ?`,
        [MAX_SESSAO_S, agora, String(guildId), chave]
    );

    if (!l[0]) return null;

    const segundos = Number(l[0].total);

    if (segundos <= 0) return null;

    const [p] = await mysqlPool.query(
        `SELECT COUNT(*) AS n FROM minecraft_tempo WHERE guild_id = ? AND ${total} > ?`,
        [String(guildId), MAX_SESSAO_S, agora, segundos]
    );

    return { segundos, posicao: Number(p[0]?.n || 0) + 1 };
}

function formatarTempo(segundos) {
    const s = Math.max(0, Math.floor(Number(segundos) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);

    if (h > 0) return `${h}h ${String(m).padStart(2, "0")}min`;
    if (m > 0) return `${m}min`;

    return "menos de 1min";
}

// ---------- vincular conta (Minecraft <-> Discord) ----------
// Quem começa é o JOGADOR, dentro do jogo (/vincular): o plugin pede um código ao bot.
// Depois a pessoa usa /minecraft vincular codigo:XXXXXX no Discord. Assim só quem
// realmente está jogando com aquele nick consegue vinculá-lo.

const codigos = new Map(); // código -> { guildId, uuid, nome, expira }
const VALIDADE_CODIGO_MS = 10 * 60 * 1000;
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sem O/0/I/1
const limiteCodigos = new Map();

function novoCodigo() {
    for (let t = 0; t < 20; t++) {
        const c = Array.from(crypto.randomBytes(6), b => ALFABETO[b % ALFABETO.length]).join("");

        if (!codigos.has(c)) return c;
    }

    return null;
}

function limparCodigosVencidos(agora = Date.now()) {
    for (const [c, v] of codigos) if (v.expira <= agora) codigos.delete(c);
}

// chamado pelo plugin: devolve um código para aquele jogador
async function gerarCodigoVinculo(token, corpo, agora = Date.now()) {
    if (!/^mc_[a-f0-9]{48}$/.test(String(token || ""))) return { status: 401, erro: "Token inválido." };

    await prepararTabela();

    const [l] = await mysqlPool.query("SELECT guild_id FROM minecraft_servidor WHERE token_hash = ?", [hashToken(token)]);

    if (!l[0]) return { status: 401, erro: "Token inválido." };

    const guildId = l[0].guild_id;
    const nome = String(corpo?.jogador || "").trim();
    const uuid = String(corpo?.uuid || "").replace(/-/g, "").toLowerCase();

    if (!/^[A-Za-z0-9_.]{1,32}$/.test(nome) || !/^[a-f0-9]{32}$/.test(uuid)) return { status: 400, erro: "Jogador inválido." };

    const j = limiteCodigos.get(guildId);

    if (!j || agora - j.inicio > 60 * 1000) limiteCodigos.set(guildId, { inicio: agora, qtd: 1 });
    else if (++j.qtd > 30) return { status: 429, erro: "Muitos pedidos. Tente de novo em instantes." };

    limparCodigosVencidos(agora);

    // um código por jogador: o novo substitui o antigo
    for (const [c, v] of codigos) if (v.guildId === guildId && v.uuid === uuid) codigos.delete(c);

    const codigo = novoCodigo();

    if (!codigo) return { status: 503, erro: "Tente de novo." };

    codigos.set(codigo, { guildId, uuid, nome, expira: agora + VALIDADE_CODIGO_MS });

    return { status: 200, codigo, minutos: VALIDADE_CODIGO_MS / 60000 };
}

async function vincular(guild, userId, codigoDigitado, agora = Date.now()) {
    await prepararTabela();
    limparCodigosVencidos(agora);

    const codigo = String(codigoDigitado || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    const v = codigos.get(codigo);

    if (!v || v.guildId !== guild.id) return { erro: "Código inválido ou vencido. No jogo, digite /vincular para gerar um novo." };

    const [existente] = await mysqlPool.query("SELECT user_id FROM minecraft_vinculos WHERE guild_id = ? AND uuid = ?", [guild.id, v.uuid]);

    if (existente[0] && existente[0].user_id !== String(userId)) return { erro: "Esse jogador já está vinculado a outra conta do Discord. Peça para ela usar /minecraft desvincular." };

    await mysqlPool.query(
        `INSERT INTO minecraft_vinculos (guild_id, user_id, uuid, nome, em) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE uuid = VALUES(uuid), nome = VALUES(nome), em = VALUES(em)`,
        [guild.id, String(userId), v.uuid, v.nome, agora]
    );

    codigos.delete(codigo);

    // cargo de "vinculado" (opcional, escolhido no site)
    let avisoCargo = "";
    const cfg = await ler(guild.id);

    if (cfg.cargoVinculo) {
        try {
            const membro = await guild.members.fetch(String(userId));

            await membro.roles.add(cfg.cargoVinculo, "Conta do Minecraft vinculada");
        } catch {
            avisoCargo = "Não consegui dar o cargo de vinculado (o cargo do bot precisa estar acima dele).";
        }
    }

    return { sucesso: true, nome: v.nome, avisoCargo };
}

async function desvincular(guild, userId) {
    await prepararTabela();

    const [r] = await mysqlPool.query("DELETE FROM minecraft_vinculos WHERE guild_id = ? AND user_id = ?", [guild.id, String(userId)]);

    if (!r.affectedRows) return { erro: "Você não tem conta vinculada." };

    const cfg = await ler(guild.id);

    if (cfg.cargoVinculo) {
        try {
            const membro = await guild.members.fetch(String(userId));

            await membro.roles.remove(cfg.cargoVinculo, "Conta do Minecraft desvinculada");
        } catch { /* sem problema */ }
    }

    return { sucesso: true };
}

async function buscarVinculo(guildId, userId) {
    await prepararTabela();

    const [l] = await mysqlPool.query("SELECT nome, uuid, em FROM minecraft_vinculos WHERE guild_id = ? AND user_id = ?", [String(guildId), String(userId)]);

    return l[0] ? { nome: l[0].nome, uuid: l[0].uuid, em: Number(l[0].em) } : null;
}

async function contarVinculos(guildId) {
    await prepararTabela();

    const [l] = await mysqlPool.query("SELECT COUNT(*) AS n FROM minecraft_vinculos WHERE guild_id = ?", [String(guildId)]);

    return Number(l[0]?.n || 0);
}

// ---------- skin / uuid ----------

async function perfilJogador(nick) {
    const n = String(nick || "").trim();

    if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) return { erro: "Nick inválido (3 a 16 letras, números ou _)." };

    const d = await rede.json(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(n)}`);

    if (!d?.id) return { erro: "Não encontrei esse jogador (só contas Java)." };

    const uuid = d.id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

    return {
        nome: d.name,
        uuid,
        corpo: `https://mc-heads.net/body/${d.id}/right`,
        cabeca: `https://mc-heads.net/avatar/${d.id}/128`,
        skin: `https://mc-heads.net/skin/${d.id}`
    };
}

module.exports = {
    EVENTOS, ler, salvar, gerarToken, removerToken, consultar, cartaoStatus, atualizarPainel,
    registrarEvento, buscarMensagens, pedirAcao, buscarAcoes, resultadoAcao, gerarCodigoVinculo, vincular, desvincular, buscarVinculo, contarVinculos, rankingTempo, tempoDe, formatarTempo, aoMensagem, perfilJogador, iniciar, ipValido, escapar,
    _teste: { contarTempo, acoesFila, acoesPendentes, ultimaAcao, vistoEm, limparComando, varrerAvisos, ultimoEstado, ultimoAviso, codigos, canaisPonte, filas, rede, cacheStatus, janelas, montarLinha, hashToken, varrerPaineis }
};
