// =====================================================
// 🛠️ ÁREA DO DONO (site)
// =====================================================
// Tudo aqui só roda para o dono do bot (a checagem é feita no painelApi.js).
// `rota()` recebe o caminho depois de /api/dono/ e devolve { status, dados }.

const os = require("os");
const { mysqlPool } = require("./database/database.js");
const monitor = require("./monitor.js");
const { darPremium } = require("./database/premium.js");
const { darPremiumServidor, removerPremiumServidor } = require("./database/premiumServidor.js");

const ID_VALIDO = /^\d{15,25}$/;

const { PermissionFlagsBits } = require("discord.js");

const ok = dados => ({ status: 200, dados });
const erro = (mensagem, status = 400) => ({ status, dados: { erro: mensagem } });

const iniciouEm = Date.now();

// ---------------------------------------------------
// 📊 MONITORAMENTO
// ---------------------------------------------------

async function monitoramento(client) {
    let bancoMs = null;

    try {
        const t = Date.now();

        await mysqlPool.query("SELECT 1");

        bancoMs = Date.now() - t;
    } catch { /* banco fora: mostra "—" */ }

    const mem = process.memoryUsage();
    let versaoDiscord = "";

    try {
        versaoDiscord = require("discord.js").version || "";
    } catch { /* ignora */ }

    const membros = client.guilds.cache.reduce((soma, g) => soma + (g.memberCount || 0), 0);

    return {
        online: client.isReady?.() ?? true,
        nome: client.user?.tag || client.user?.username || "",
        ligadoHaMs: client.uptime ?? Date.now() - iniciouEm,
        processoHaMs: Math.round(process.uptime() * 1000),
        pingWs: Math.round(client.ws.ping),
        pingBanco: bancoMs,
        servidores: client.guilds.cache.size,
        membros,
        comandos: client.commands?.size || 0,
        memoriaMb: Math.round(mem.rss / 1048576),
        heapMb: Math.round(mem.heapUsed / 1048576),
        memoriaSistemaMb: Math.round(os.totalmem() / 1048576),
        cpuCarga: Number((os.loadavg()[0] || 0).toFixed(2)),
        cpus: os.cpus()?.length || 1,
        node: process.version,
        discordJs: versaoDiscord,
        errosRecentes: monitor.listarErros().length
    };
}

// ---------------------------------------------------
// 🏰 SERVIDORES
// ---------------------------------------------------

async function premiumDosServidores() {
    try {
        const [linhas] = await mysqlPool.query("SELECT guild_id, expira_em FROM premium_servidores");

        return new Map(linhas.map(l => [String(l.guild_id), Number(l.expira_em)]));
    } catch {
        return new Map(); // tabela ainda não existe
    }
}

async function servidores(client) {
    const premium = await premiumDosServidores();
    const agora = Date.now();

    return {
        servidores: [...client.guilds.cache.values()]
            .sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0))
            .map(g => ({
                id: g.id,
                nome: g.name,
                membros: g.memberCount || 0,
                donoId: g.ownerId,
                icone: g.icon || null,
                entrouEm: g.joinedTimestamp || null,
                premiumAte: (premium.get(g.id) || 0) > agora ? premium.get(g.id) : null
            }))
    };
}

// Convite de uso único (10 min) para o dono entrar no servidor
async function criarConvite(client, id) {
    if (!ID_VALIDO.test(String(id))) return erro("ID inválido.");

    const guild = client.guilds.cache.get(String(id));

    if (!guild) return erro("O bot não está nesse servidor.", 404);

    const eu = guild.members.me;
    const pode = c => c?.isTextBased?.() && !c.isThread?.() && c.permissionsFor(eu)?.has(PermissionFlagsBits.CreateInstantInvite);

    const canal = pode(guild.systemChannel)
        ? guild.systemChannel
        : [...guild.channels.cache.values()].filter(c => c.type === 0).sort((x, y) => x.rawPosition - y.rawPosition).find(pode);

    if (!canal) return erro("O bot não tem permissão de criar convite em nenhum canal desse servidor.");

    try {
        const convite = await canal.createInvite({ maxAge: 600, maxUses: 1, unique: true, reason: "Convite do dono do bot (área do dono)" });

        return ok({ url: convite.url });
    } catch (e) {
        return erro("Não consegui criar o convite: " + String(e?.message || e).slice(0, 120));
    }
}

async function sairDoServidor(client, id) {
    const guild = client.guilds.cache.get(id);

    if (!guild) return erro("O bot não está nesse servidor.", 404);

    await guild.leave();

    return ok({ ok: true });
}

// ---------------------------------------------------
// 💎 PREMIUM
// ---------------------------------------------------

async function nomeDoUsuario(client, id) {
    const u = client.users.cache.get(id) || await client.users.fetch(id).catch(() => null);

    return u ? (u.globalName || u.username) : null;
}

async function premiumLista(client) {
    const agora = Date.now();
    let usuarios = [];
    let serv = [];

    try {
        [usuarios] = await mysqlPool.query("SELECT user_id, expira_em FROM premium_usuarios ORDER BY expira_em DESC LIMIT 100");
    } catch { /* tabela ainda não existe */ }

    try {
        [serv] = await mysqlPool.query("SELECT guild_id, expira_em FROM premium_servidores ORDER BY expira_em DESC LIMIT 100");
    } catch { /* tabela ainda não existe */ }

    return {
        usuarios: await Promise.all(usuarios.map(async l => ({
            id: String(l.user_id),
            nome: await nomeDoUsuario(client, String(l.user_id)),
            expiraEm: Number(l.expira_em),
            ativo: Number(l.expira_em) > agora
        }))),
        servidores: serv.map(l => ({
            id: String(l.guild_id),
            nome: client.guilds.cache.get(String(l.guild_id))?.name || null,
            expiraEm: Number(l.expira_em),
            ativo: Number(l.expira_em) > agora
        }))
    };
}

async function premiumDar(corpo) {
    const tipo = corpo?.tipo;
    const id = String(corpo?.id || "").trim();
    const dias = Number(corpo?.dias);

    if (tipo !== "usuario" && tipo !== "servidor") return erro("Tipo inválido.");
    if (!ID_VALIDO.test(id)) return erro("ID inválido (só números).");
    if (!Number.isInteger(dias) || dias < 1 || dias > 3650) return erro("Os dias precisam ser de 1 a 3650.");

    const expiraEm = tipo === "usuario" ? await darPremium(id, dias) : await darPremiumServidor(id, dias);

    return ok({ ok: true, expiraEm });
}

async function premiumRemover(client, tipo, id) {
    if (!ID_VALIDO.test(String(id))) return erro("ID inválido.");

    if (tipo === "usuario") {
        await mysqlPool.query("DELETE FROM premium_usuarios WHERE user_id = ?", [id]);
    } else if (tipo === "servidor") {
        await removerPremiumServidor(id);
        await require("./painelPerfilServidor.js").resetar(client, id).catch(() => {});
    } else {
        return erro("Tipo inválido.");
    }

    return ok({ ok: true });
}

// ---------------------------------------------------
// 💰 ECONOMIA E ADMS
// ---------------------------------------------------

async function economiaLer(client, id) {
    if (!ID_VALIDO.test(id)) return erro("ID inválido (só números).");

    const [linhas] = await mysqlPool.query("SELECT saldo, xp, daily_sequencia FROM usuarios WHERE id = ?", [id]);
    const l = linhas[0];

    return ok({
        id,
        nome: await nomeDoUsuario(client, id),
        existe: !!l,
        saldo: l ? Number(l.saldo) : 0,
        xp: l ? Number(l.xp) : 0,
        sequencia: l ? Number(l.daily_sequencia) : 0
    });
}

async function economiaAjustar(client, id, corpo) {
    if (!ID_VALIDO.test(id)) return erro("ID inválido (só números).");

    const modo = corpo?.modo;
    const valor = Number(corpo?.valor);

    if (modo !== "definir" && modo !== "somar") return erro("Modo inválido.");
    if (!Number.isInteger(valor) || Math.abs(valor) > 1e12) return erro("Valor inválido.");

    await mysqlPool.query("INSERT IGNORE INTO usuarios (id, saldo) VALUES (?, 0)", [id]);

    if (modo === "definir") {
        if (valor < 0) return erro("O saldo não pode ser negativo.");

        await mysqlPool.query("UPDATE usuarios SET saldo = ? WHERE id = ?", [valor, id]);
    } else {
        const [r] = await mysqlPool.query(
            "UPDATE usuarios SET saldo = saldo + ? WHERE id = ? AND saldo + ? >= 0",
            [valor, id, valor]
        );

        if (!r.affectedRows) return erro("Esse valor deixaria o saldo negativo.");
    }

    return economiaLer(client, id);
}

async function admsListar(client) {
    const [linhas] = await mysqlPool.query("SELECT id FROM adms");

    return {
        adms: await Promise.all(linhas.map(async l => ({ id: String(l.id), nome: await nomeDoUsuario(client, String(l.id)) })))
    };
}

async function admsMudar(client, metodo, corpo, id) {
    if (metodo === "POST") {
        const novo = String(corpo?.id || "").trim();

        if (!ID_VALIDO.test(novo)) return erro("ID inválido (só números).");

        await mysqlPool.query("INSERT IGNORE INTO adms (id) VALUES (?)", [novo]);
    } else {
        if (!ID_VALIDO.test(String(id))) return erro("ID inválido.");

        await mysqlPool.query("DELETE FROM adms WHERE id = ?", [id]);
    }

    return ok(await admsListar(client));
}

// ---------------------------------------------------
// 📣 AVISO AOS DONOS DOS SERVIDORES
// ---------------------------------------------------

const INTERVALO_AVISO_MS = 10 * 60 * 1000;
const DESTINOS = ["donos", "servidores", "ambos"];
let aviso = { andamento: false, total: 0, enviados: 0, falhas: 0, iniciadoEm: 0, texto: "", destino: "donos" };

// Um registro por dono: quem tem vários servidores recebe UMA mensagem só
// (com o nome de todos). Dono bloqueado não recebe.
function destinatarios(client) {
    const porDono = new Map();

    for (const g of client.guilds.cache.values()) {
        if (!g.ownerId || monitor.estaBloqueado(g.ownerId, g.id)) continue;

        if (!porDono.has(g.ownerId)) porDono.set(g.ownerId, []);

        porDono.get(g.ownerId).push(g.name);
    }

    return [...porDono].map(([id, servidores]) => ({ id, servidores }));
}

// Um canal por servidor: o que o servidor escolheu no site; se não escolheu
// (ou o canal sumiu / o bot não pode escrever), o canal de sistema ou o
// primeiro de texto onde o bot pode escrever.
async function canalDoAviso(guild) {
    const eu = guild.members.me;

    if (!eu) return null;

    const pode = c => c?.isTextBased?.() && !c.isThread?.() && c.permissionsFor(eu)?.has(["ViewChannel", "SendMessages"]);

    try {
        const escolhido = await require("./avisosServidor.js").obter(guild.id);
        const canal = escolhido ? guild.channels.cache.get(escolhido) : null;

        if (pode(canal)) return canal;
    } catch { /* usa o automático */ }

    if (pode(guild.systemChannel)) return guild.systemChannel;

    return [...guild.channels.cache.values()]
        .filter(c => c.type === 0)
        .sort((x, y) => x.rawPosition - y.rawPosition)
        .find(pode) || null;
}

function guildsDoAviso(client) {
    return [...client.guilds.cache.values()].filter(g => !monitor.estaBloqueado(g.ownerId, g.id));
}

function avisoPrevia(client) {
    return ok({
        donos: destinatarios(client).length,
        servidores: guildsDoAviso(client).length,
        destinatarios: destinatarios(client).length,
        aviso: { ...aviso, texto: undefined }
    });
}

async function avisoEnviar(client, corpo) {
    const texto = String(corpo?.texto || "").trim();
    const destino = DESTINOS.includes(corpo?.destino) ? corpo.destino : "donos";

    if (texto.length < 5 || texto.length > 1500) return erro("O aviso precisa ter de 5 a 1500 caracteres.");
    if (corpo?.confirmar !== true) return erro("Falta confirmar o envio.");
    if (aviso.andamento) return erro("Já existe um envio em andamento.");

    if (aviso.iniciadoEm && Date.now() - aviso.iniciadoEm < INTERVALO_AVISO_MS) {
        return erro("Espere alguns minutos antes de enviar outro aviso.");
    }

    const donos = destino === "servidores" ? [] : destinatarios(client);
    const servidores = destino === "donos" ? [] : guildsDoAviso(client);
    const total = donos.length + servidores.length;

    aviso = { andamento: true, total, enviados: 0, falhas: 0, iniciadoEm: Date.now(), texto, destino };

    let nomeDoBot = "o bot";

    try {
        nomeDoBot = require("./botNome.js").nomeBot();
    } catch { /* usa o padrão */ }

    const pausa = () => new Promise(r => setTimeout(r, 1000));

    // Envia em segundo plano, devagar (1 por segundo) para não tomar limite do Discord
    (async () => {
        for (const dono of donos) {
            try {
                const usuario = await client.users.fetch(dono.id);
                const onde = dono.servidores.length > 1
                    ? `Você recebeu isto por ser dono dos servidores: ${dono.servidores.join(", ")}.`
                    : `Você recebeu isto por ser dono do servidor ${dono.servidores[0]}.`;

                await usuario.send({
                    content: `📣 **Aviso de ${nomeDoBot}**\n\n${texto}\n\n-# ${onde}`.slice(0, 2000),
                    allowedMentions: { parse: [] }
                });

                aviso.enviados++;
            } catch {
                aviso.falhas++;
            }

            await pausa();
        }

        for (const guild of servidores) {
            try {
                const canal = await canalDoAviso(guild);

                if (!canal) throw new Error("sem canal");

                await canal.send({
                    content: `📣 **Aviso de ${nomeDoBot}**\n\n${texto}`.slice(0, 2000),
                    allowedMentions: { parse: [] }
                });

                aviso.enviados++;
            } catch {
                aviso.falhas++;
            }

            await pausa();
        }

        aviso.andamento = false;
    })().catch(() => { aviso.andamento = false; });

    return ok({ ok: true, destinatarios: total });
}

// ---------------------------------------------------
// 🧭 ROTAS
// ---------------------------------------------------

// partes: caminho depois de /api/dono/ já separado por "/"
async function rota({ metodo, partes, query, corpo, client }) {
    const [recurso, a, b] = partes;

    if (recurso === "monitor" && metodo === "GET") return ok(await monitoramento(client));

    if (recurso === "servidores") {
        if (metodo === "GET" && !a) return ok(await servidores(client));
        if (metodo === "DELETE" && a && !b) return sairDoServidor(client, a);
        if (metodo === "POST" && a && b === "convite") return criarConvite(client, a);
    }

    if (recurso === "premium") {
        if (metodo === "GET" && !a) return ok(await premiumLista(client));
        if (metodo === "POST" && !a) return premiumDar(corpo);
        if (metodo === "DELETE" && a && b) return premiumRemover(client, a, b);
    }

    if (recurso === "transmissao") {
        const st = require("./statusTransmissao.js");

        if (metodo === "GET") return ok({ atual: await st.atual() });

        if (metodo === "PUT") {
            const r = await st.definir(corpo || {});

            return r.erro ? erro(r.erro) : ok({ atual: r.atual });
        }

        if (metodo === "DELETE") { await st.remover(); return ok({ atual: null }); }
    }

    if (recurso === "erros") {
        if (metodo === "GET") return ok({ erros: monitor.listarErros() });
        if (metodo === "DELETE") { monitor.limparErros(); return ok({ erros: [] }); }
    }

    if (recurso === "uso" && metodo === "GET") return ok(await monitor.usoDosComandos(query?.get?.("dias")));

    if (recurso === "bloqueios") {
        if (metodo === "GET") return ok(await monitor.listarBloqueios());

        if (metodo === "POST") {
            const r = await monitor.bloquear(corpo?.tipo, String(corpo?.id || "").trim(), corpo?.motivo);

            return r.erro ? erro(r.erro) : ok(await monitor.listarBloqueios());
        }

        if (metodo === "DELETE" && a && b) {
            const r = await monitor.desbloquear(a, b);

            return r.erro ? erro(r.erro) : ok(await monitor.listarBloqueios());
        }
    }

    if (recurso === "economia" && a) {
        if (metodo === "GET") return economiaLer(client, a);
        if (metodo === "POST") return economiaAjustar(client, a, corpo);
    }

    if (recurso === "adms") {
        if (metodo === "GET") return ok(await admsListar(client));
        if (metodo === "POST" || (metodo === "DELETE" && a)) return admsMudar(client, metodo, corpo, a);
    }

    if (recurso === "aviso") {
        if (metodo === "GET") return avisoPrevia(client);
        if (metodo === "POST") return avisoEnviar(client, corpo);
    }

    return erro("Rota não encontrada.", 404);
}

module.exports = { rota };
