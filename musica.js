// =====================================================
// 🎵 MOTOR DE MÚSICA
// =====================================================
// Usado pelos comandos /play, /pause, /resume, /skip, /stop e
// /fila. Toca músicas do YouTube (busca por nome ou link, via
// yt-dlp), do SoundCloud, links de músicas do Spotify (toca a versão
// do YouTube) e links diretos de arquivos de áudio.
//
// Precisa do ffmpeg no servidor. O bot procura, nesta ordem:
//   1) a variável FFMPEG_PATH
//   2) o pacote ffmpeg-static (se estiver no package.json)
//   3) o comando "ffmpeg" do sistema

const { spawn, spawnSync } = require("child_process");
const dns = require("dns").promises;
const net = require("net");
const fs = require("fs");
const path = require("path");
const os = require("os");

const {
    EmbedBuilder,
    MessageFlags,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const {
    joinVoiceChannel,
    getVoiceConnection,
    createAudioPlayer,
    createAudioResource,
    entersState,
    AudioPlayerStatus,
    VoiceConnectionStatus,
    StreamType
} = require("@discordjs/voice");

const emojis = require("./emojis.js");
const configServidor = require("./configServidor.js");

// =====================================================
// ⚙️ CONFIGURAÇÕES
// =====================================================

const COR = 0x5865F2;

const MAX_FILA = 50;
const MAX_TEXTO_BUSCA = 200;

// Tempo parado (sem música) antes do bot sair da call.
const TEMPO_PARA_SAIR = 2 * 60 * 1000;

const TEMPO_LIMITE_REDE = 15 * 1000;

const EMOJIS = {
    musica: "🎵",
    erro: emojis.erro,
    sucesso: emojis.sucesso,
    relogio: emojis.relogio
};

// Só para testes automáticos (permite 127.0.0.1).
const PERMITIR_REDE_LOCAL =
    process.env.MUSICA_TESTE_REDE_LOCAL === "1";

// guildId -> { ...estado da fila }
const filas = new Map();

// =====================================================
// 🎬 FFMPEG
// =====================================================

let ffmpegCache = null;

function localizarFFmpeg() {
    if (ffmpegCache) {
        return ffmpegCache;
    }

    const candidatos = [];

    if (process.env.FFMPEG_PATH) {
        candidatos.push(process.env.FFMPEG_PATH);
    }

    try {
        const estatico = require("ffmpeg-static");

        if (estatico) {
            candidatos.push(estatico);
        }
    } catch {
        // pacote não instalado: segue para o ffmpeg do sistema
    }

    candidatos.push("ffmpeg");

    for (const caminho of candidatos) {
        const versao =
            spawnSync(caminho, ["-version"], {
                encoding: "utf8"
            });

        if (versao.status !== 0) {
            continue;
        }

        const codificadores =
            spawnSync(
                caminho,
                ["-hide_banner", "-encoders"],
                { encoding: "utf8" }
            );

        if (!/libopus/.test(codificadores.stdout || "")) {
            ffmpegCache = {
                ok: false,
                motivo: "O ffmpeg do servidor não tem suporte a libopus."
            };

            continue;
        }

        ffmpegCache = {
            ok: true,
            caminho
        };

        return ffmpegCache;
    }

    return ffmpegCache || {
        ok: false,
        motivo:
            "O ffmpeg não foi encontrado no servidor. " +
            "Adicione `\"ffmpeg-static\": \"^5.2.0\"` nas dependências do package.json."
    };
}

// =====================================================
// 🔒 LINKS PERMITIDOS (links diretos)
// =====================================================

function ipPrivado(ip) {
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split(".").map(Number);

        return (
            a === 10 ||
            a === 127 ||
            a === 0 ||
            (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) ||
            (a === 100 && b >= 64 && b <= 127)
        );
    }

    if (net.isIPv6(ip)) {
        const baixo = ip.toLowerCase();

        return (
            baixo === "::1" ||
            baixo === "::" ||
            baixo.startsWith("fc") ||
            baixo.startsWith("fd") ||
            baixo.startsWith("fe80") ||
            baixo.startsWith("::ffff:")
        );
    }

    return true;
}

// O bot não deve ser usado para "olhar" a rede interna do servidor.
async function linkSeguro(texto) {
    let endereco;

    try {
        endereco = new URL(texto);
    } catch {
        return false;
    }

    if (!/^https?:$/.test(endereco.protocol)) {
        return false;
    }

    const host =
        endereco.hostname
            .replace(/^\[|\]$/g, "")
            .toLowerCase();

    if (PERMITIR_REDE_LOCAL) {
        return true;
    }

    if (
        host === "localhost" ||
        host.endsWith(".local") ||
        host.endsWith(".internal")
    ) {
        return false;
    }

    if (net.isIP(host)) {
        return !ipPrivado(host);
    }

    try {
        const enderecos =
            await dns.lookup(host, { all: true });

        return (
            enderecos.length > 0 &&
            enderecos.every(item => !ipPrivado(item.address))
        );

    } catch {
        return false;
    }
}

// =====================================================
// ☁️ SOUNDCLOUD
// =====================================================
// Usa a API pública do site (a mesma do player do SoundCloud).
// O "client_id" é pego sozinho da página e guardado por 6 horas.

let clientId = null;
let clientIdAte = 0;

async function pedir(url, opcoes = {}) {
    const controle = new AbortController();

    const relogio =
        setTimeout(
            () => controle.abort(),
            TEMPO_LIMITE_REDE
        );

    try {
        return await fetch(url, {
            ...opcoes,
            signal: controle.signal,
            headers: {
                "User-Agent":
                    "Mozilla/5.0 (compatible; DiscordBot)",
                ...(opcoes.headers || {})
            }
        });

    } finally {
        clearTimeout(relogio);
    }
}

async function pegarClientId(forcar = false) {
    if (
        !forcar &&
        clientId &&
        Date.now() < clientIdAte
    ) {
        return clientId;
    }

    const pagina =
        await (await pedir("https://soundcloud.com")).text();

    const scripts =
        [
            ...pagina.matchAll(
                /<script[^>]+src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g
            )
        ].map(achado => achado[1]);

    // O client_id costuma estar nos últimos scripts.
    for (const script of scripts.reverse()) {
        const codigo =
            await (await pedir(script)).text();

        const achado =
            codigo.match(
                /client_id\s*[:=]\s*"([a-zA-Z0-9]{32})"/
            );

        if (achado) {
            clientId = achado[1];
            clientIdAte = Date.now() + 6 * 60 * 60 * 1000;

            return clientId;
        }
    }

    throw new Error(
        "Não consegui obter o client_id do SoundCloud."
    );
}

// Faz o pedido na API; se o client_id expirou (401/403), renova.
async function apiSoundCloud(caminho, parametros = {}) {
    for (let tentativa = 0; tentativa < 2; tentativa++) {
        const id =
            await pegarClientId(tentativa > 0);

        const url = new URL(
            `https://api-v2.soundcloud.com${caminho}`
        );

        for (const [chave, valor] of Object.entries(parametros)) {
            url.searchParams.set(chave, valor);
        }

        url.searchParams.set("client_id", id);

        const resposta = await pedir(url.toString());

        if (resposta.status === 401 || resposta.status === 403) {
            continue;
        }

        if (!resposta.ok) {
            throw new Error(
                `SoundCloud respondeu ${resposta.status}.`
            );
        }

        return resposta.json();
    }

    throw new Error("O SoundCloud recusou o acesso.");
}

function faixaDoSoundCloud(dados) {
    return {
        origem: "soundcloud",
        titulo: dados.title || "Sem título",
        autor: dados.user?.username || "Desconhecido",
        duracaoMs: Number(dados.duration) || 0,
        pagina: dados.permalink_url || null,
        imagem:
            (dados.artwork_url || dados.user?.avatar_url || null),
        transcodings: dados.media?.transcodings || [],
        autorizacao: dados.track_authorization || ""
    };
}

async function buscarNoSoundCloud(texto) {
    const resultado =
        await apiSoundCloud(
            "/search/tracks",
            { q: texto, limit: "5" }
        );

    const achado =
        (resultado.collection || []).find(
            item =>
                item.kind === "track" &&
                item.media?.transcodings?.length > 0
        );

    return achado ? faixaDoSoundCloud(achado) : null;
}

async function resolverLinkSoundCloud(link) {
    let final = link;

    // Links curtos (on.soundcloud.com) redirecionam.
    if (/^https?:\/\/on\.soundcloud\.com\//i.test(link)) {
        const resposta =
            await pedir(link, { redirect: "follow" });

        final = resposta.url || link;
    }

    const dados =
        await apiSoundCloud("/resolve", { url: final });

    if (dados.kind === "track") {
        return faixaDoSoundCloud(dados);
    }

    return { erro: "Por enquanto só toco músicas (não playlists ou perfis) do SoundCloud." };
}

// Pega o endereço de áudio na hora de tocar (ele expira).
async function enderecoDeAudio(faixa) {
    if (faixa.origem === "youtube") {
        return enderecoDoYouTube(faixa);
    }

    if (faixa.origem !== "soundcloud") {
        return faixa.urlAudio;
    }

    // Prefere o formato "progressive" (arquivo mp3 inteiro).
    const ordenadas =
        [...faixa.transcodings].sort(
            (a, b) =>
                Number(b.format?.protocol === "progressive") -
                Number(a.format?.protocol === "progressive")
        );

    for (const transcoding of ordenadas) {
        if (transcoding.snipped) {
            continue;
        }

        try {
            const resposta =
                await apiSoundCloud(
                    new URL(transcoding.url).pathname,
                    faixa.autorizacao
                        ? { track_authorization: faixa.autorizacao }
                        : {}
                );

            if (resposta.url) {
                return resposta.url;
            }

        } catch {
            // tenta o próximo formato
        }
    }

    throw new Error(
        "Não consegui o áudio dessa música (pode ser só prévia ou ter bloqueio)."
    );
}

// =====================================================
// ▶️ YOUTUBE (via yt-dlp) E SPOTIFY (só músicas)
// =====================================================
// O YouTube não tem API de áudio para bots: usamos o programa "yt-dlp".
// Ele é achado sozinho (YTDLP_PATH, pasta bin/ ou comando do sistema) e,
// se não existir, baixado do GitHub para a pasta bin/ na primeira vez.
// Spotify não deixa tocar: o bot lê o nome e o artista da música e toca
// a versão do YouTube.
//
// Variáveis opcionais:
//   YTDLP_PATH     caminho de um yt-dlp que você já tenha
//   YTDLP_COOKIES_B64  conteudo do cookies.txt em base64 (variavel de ambiente)
//   YTDLP_COOKIES  arquivo cookies.txt (ajuda quando o YouTube pede login)
//   YTDLP_PROXY    proxy http/socks para o yt-dlp

const MAX_DURACAO_YT_MS = 3 * 60 * 60 * 1000;
const TENTAR_YTDLP_DE_NOVO_MS = 10 * 60 * 1000;
const IDADE_MAX_YTDLP_MS = 3 * 24 * 60 * 60 * 1000;

let ytdlpPromessa = null;
let ytdlpFalhouEm = 0;

function testarYtDlp(caminho) {
    try {
        const r = spawnSync(caminho, ["--version"], { timeout: 20000 });

        return r.status === 0;

    } catch {
        return false;
    }
}

function pastaYtDlp() {
    const preferida = path.join(__dirname, "bin");

    try {
        fs.mkdirSync(preferida, { recursive: true });
        fs.accessSync(preferida, fs.constants.W_OK);

        return preferida;

    } catch {
        const alternativa = path.join(os.tmpdir(), "zylvekai-bin");

        fs.mkdirSync(alternativa, { recursive: true });

        return alternativa;
    }
}

function nomeDoBinarioYtDlp() {
    if (process.platform === "win32") {
        return { remoto: "yt-dlp.exe", local: "yt-dlp.exe" };
    }

    if (process.platform === "darwin") {
        return { remoto: "yt-dlp_macos", local: "yt-dlp" };
    }

    return {
        remoto:
            process.arch === "arm64"
                ? "yt-dlp_linux_aarch64"
                : "yt-dlp_linux",
        local: "yt-dlp"
    };
}

async function baixarYtDlp(destino, remoto) {
    const controle = new AbortController();
    const relogio = setTimeout(() => controle.abort(), 3 * 60 * 1000);

    try {
        const resposta =
            await fetch(
                `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${remoto}`,
                { signal: controle.signal, redirect: "follow" }
            );

        if (!resposta.ok) {
            throw new Error(`GitHub respondeu ${resposta.status}`);
        }

        const dados = Buffer.from(await resposta.arrayBuffer());

        if (dados.length < 1024 * 1024) {
            throw new Error("Arquivo baixado é pequeno demais.");
        }

        const temporario = `${destino}.baixando`;

        fs.writeFileSync(temporario, dados, { mode: 0o755 });
        fs.renameSync(temporario, destino);
        fs.chmodSync(destino, 0o755);

    } finally {
        clearTimeout(relogio);
    }
}

async function prepararYtDlp() {
    const doUsuario = process.env.YTDLP_PATH;

    if (doUsuario && testarYtDlp(doUsuario)) {
        return { ok: true, caminho: doUsuario, nosso: false };
    }

    const nomes = nomeDoBinarioYtDlp();
    const pasta = pastaYtDlp();
    const nosso = path.join(pasta, nomes.local);

    if (fs.existsSync(nosso) && testarYtDlp(nosso)) {
        return { ok: true, caminho: nosso, nosso: true };
    }

    if (testarYtDlp("yt-dlp")) {
        return { ok: true, caminho: "yt-dlp", nosso: false };
    }

    console.log("⬇️ Música: baixando o yt-dlp (só na primeira vez)...");

    await baixarYtDlp(nosso, nomes.remoto);

    if (!testarYtDlp(nosso)) {
        throw new Error("O yt-dlp baixado não executa neste servidor.");
    }

    console.log("✅ Música: yt-dlp pronto.");

    return { ok: true, caminho: nosso, nosso: true };
}

// O YouTube muda sempre: o yt-dlp baixado por nós se atualiza sozinho.
function atualizarYtDlpSeVelho(info) {
    if (!info.nosso) {
        return;
    }

    try {
        const idade = Date.now() - fs.statSync(info.caminho).mtimeMs;

        if (idade < IDADE_MAX_YTDLP_MS) {
            return;
        }

        const processo =
            spawn(info.caminho, ["-U"], { stdio: "ignore" });

        processo.on("error", () => { });

        setTimeout(() => {
            try { processo.kill("SIGKILL"); } catch { }
        }, 2 * 60 * 1000).unref();

    } catch { }
}

function localizarYtDlp() {
    if (
        ytdlpPromessa &&
        !(ytdlpFalhouEm && Date.now() - ytdlpFalhouEm > TENTAR_YTDLP_DE_NOVO_MS)
    ) {
        return ytdlpPromessa;
    }

    ytdlpFalhouEm = 0;

    ytdlpPromessa =
        prepararYtDlp()
            .then(info => {
                atualizarYtDlpSeVelho(info);
                return info;
            })
            .catch(erro => {
                ytdlpFalhouEm = Date.now();

                console.warn(
                    "⚠️ Música: yt-dlp indisponível:",
                    erro?.message || erro
                );

                return { ok: false, motivo: erro?.message || "erro" };
            });

    return ytdlpPromessa;
}

// Cookies: arquivo em YTDLP_COOKIES ou conteudo em base64 em YTDLP_COOKIES_B64
// (gravado num arquivo temporario; nunca vai para o repositorio).
let arquivoCookies;

function obterCookies() {
    if (arquivoCookies !== undefined) {
        return arquivoCookies;
    }

    arquivoCookies = null;

    try {
        const caminho = process.env.YTDLP_COOKIES;

        if (caminho && fs.existsSync(caminho)) {
            arquivoCookies = caminho;

        } else if (process.env.YTDLP_COOKIES_B64) {
            const destino = path.join(os.tmpdir(), "zylvekai-cookies.txt");

            fs.writeFileSync(
                destino,
                Buffer.from(process.env.YTDLP_COOKIES_B64.trim(), "base64"),
                { mode: 0o600 }
            );

            arquivoCookies = destino;
        }
    } catch (e) {
        console.warn("⚠️ Música: não consegui preparar os cookies:", e.message);
    }

    return arquivoCookies;
}

const CLIENTES_YT = ["", "android_vr", "tv_simply", "mweb", "web_safari", "web_embedded"];

const PEDE_LOGIN = /confirm you.?re not a bot|sign in to confirm|use --cookies/i;

async function rodarYtDlp(caminho, args, limiteMs = 30000) {
    let ultimo;
    let jsRuntime = !process.env.YTDLP_SEM_JS;

    for (const cliente of CLIENTES_YT) {
        const extra = [];

        if (cliente) {
            extra.push("--extractor-args", `youtube:player_client=${cliente}`);
        }

        let r = await rodarYtDlpUma(caminho, [...extra, ...args], limiteMs, jsRuntime);

        if (jsRuntime && /no such option.*js-runtimes|unrecognized arguments.*js-runtimes/i.test(r.erro || "")) {
            jsRuntime = false;
            r = await rodarYtDlpUma(caminho, [...extra, ...args], limiteMs, false);
        }

        if (r.codigo === 0 || !PEDE_LOGIN.test(r.erro || "")) {
            return r;
        }

        ultimo = r;

        console.warn(`⚠️ Música: YouTube pediu login com o cliente "${cliente || "padrão"}", tentando outro...`);
    }

    return ultimo;
}

function rodarYtDlpUma(caminho, args, limiteMs, jsRuntime) {
    return new Promise(resolve => {
        const base = [
            "--ignore-config",
            "--no-warnings",
            "--socket-timeout", "15"
        ];

        if (jsRuntime) {
            base.push("--js-runtimes", "node");
        }

        const cookies = obterCookies();

        if (cookies) {
            base.push("--cookies", cookies);
        }

        if (process.env.YTDLP_PROXY) {
            base.push("--proxy", process.env.YTDLP_PROXY);
        }

        let saida = "";
        let erro = "";
        let acabou = false;

        const fim = resultado => {
            if (acabou) {
                return;
            }

            acabou = true;
            clearTimeout(relogio);
            resolve(resultado);
        };

        let processo;

        try {
            processo =
                spawn(
                    caminho,
                    [...base, ...args],
                    { stdio: ["ignore", "pipe", "pipe"] }
                );

        } catch (e) {
            return resolve({ codigo: -1, saida: "", erro: e.message });
        }

        const relogio = setTimeout(() => {
            try { processo.kill("SIGKILL"); } catch { }

            fim({ codigo: -1, saida, erro: erro || "tempo esgotado" });
        }, limiteMs);

        processo.stdout.on("data", dados => {
            if (saida.length < 4 * 1024 * 1024) {
                saida += dados.toString();
            }
        });

        processo.stderr.on("data", dados => {
            erro = (erro + dados.toString()).slice(-2000);
        });

        processo.on("error", e => fim({ codigo: -1, saida, erro: e.message }));
        processo.on("close", codigo => fim({ codigo, saida, erro }));
    });
}

function mensagemDeErroYouTube(erro) {
    const texto = String(erro || "");

    if (/confirm you.?re not a bot|sign in to confirm|cookies/i.test(texto)) {
        console.warn("⚠️ Música: o YouTube pediu login/cookies:", texto.trim());

        return "O YouTube bloqueou o servidor do bot agora (pede login). Tente de novo mais tarde ou use um link do SoundCloud.";
    }

    if (/private video|video unavailable|been removed|not available|copyright|terminated/i.test(texto)) {
        return "Esse vídeo não está disponível (privado, removido ou bloqueado).";
    }

    if (/age|inappropriate/i.test(texto) && /restrict|confirm/i.test(texto)) {
        return "Esse vídeo tem restrição de idade e eu não consigo tocar.";
    }

    console.warn("⚠️ Música: erro do yt-dlp:", texto.trim().slice(-400));

    return "Não consegui pegar essa música no YouTube agora.";
}

function faixaDoYouTube(d) {
    const id = String(d.id || "");

    return {
        origem: "youtube",
        titulo: String(d.title || "Sem título").slice(0, 200),
        autor: String(d.channel || d.uploader || "YouTube").slice(0, 100),
        duracaoMs: Math.round((Number(d.duration) || 0) * 1000),
        pagina: `https://www.youtube.com/watch?v=${id}`,
        imagem:
            d.thumbnail ||
            d.thumbnails?.[d.thumbnails.length - 1]?.url ||
            `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        idYouTube: id
    };
}

const ID_YOUTUBE = /^[A-Za-z0-9_-]{11}$/;

function validarVideo(d) {
    if (d.is_live || d.live_status === "is_live" || d.live_status === "is_upcoming") {
        return "Transmissões ao vivo não são suportadas.";
    }

    if ((Number(d.duration) || 0) * 1000 > MAX_DURACAO_YT_MS) {
        return "Esse vídeo é longo demais (o máximo é 3 horas).";
    }

    return null;
}

async function buscarNoYouTube(texto) {
    const ytdlp = await localizarYtDlp();

    if (!ytdlp.ok) {
        throw new Error("yt-dlp indisponível");
    }

    const r =
        await rodarYtDlp(
            ytdlp.caminho,
            ["--flat-playlist", "-j", "--", `ytsearch5:${texto}`],
            30000
        );

    if (r.codigo !== 0 && !r.saida.trim()) {
        throw new Error(mensagemDeErroYouTube(r.erro));
    }

    for (const linha of r.saida.split("\n")) {
        let d;

        try {
            d = JSON.parse(linha);
        } catch {
            continue;
        }

        if (!ID_YOUTUBE.test(String(d.id || ""))) {
            continue;
        }

        if (validarVideo(d)) {
            continue;
        }

        return faixaDoYouTube(d);
    }

    return null;
}

function idDoLinkYouTube(endereco) {
    const host = endereco.hostname.toLowerCase();

    let id = null;

    if (host === "youtu.be") {
        id = endereco.pathname.split("/")[1];

    } else if (endereco.pathname === "/watch") {
        id = endereco.searchParams.get("v");

    } else {
        const m =
            endereco.pathname.match(
                /^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/
            );

        id = m ? m[1] : null;
    }

    return ID_YOUTUBE.test(String(id || "")) ? id : null;
}

async function resolverLinkYouTube(endereco) {
    const id = idDoLinkYouTube(endereco);

    if (!id) {
        return {
            erro:
                "Não reconheci esse link do YouTube. Use o link de um vídeo " +
                "(playlists e canais não são suportados)."
        };
    }

    const ytdlp = await localizarYtDlp();

    if (!ytdlp.ok) {
        return { erro: "O YouTube está indisponível no momento (não consegui preparar o yt-dlp)." };
    }

    const r =
        await rodarYtDlp(
            ytdlp.caminho,
            [
                "-j", "--skip-download", "--no-playlist", "--",
                `https://www.youtube.com/watch?v=${id}`
            ],
            30000
        );

    if (r.codigo !== 0 || !r.saida.trim()) {
        return { erro: mensagemDeErroYouTube(r.erro) };
    }

    let d;

    try {
        d = JSON.parse(r.saida.split("\n")[0]);
    } catch {
        return { erro: "Não consegui ler os dados desse vídeo." };
    }

    const problema = validarVideo(d);

    if (problema) {
        return { erro: problema };
    }

    d.id = id;

    return { faixa: faixaDoYouTube(d) };
}

// Spotify: lê "música" e "artista" da página e procura no YouTube.
async function resolverLinkSpotify(endereco) {
    const m =
        endereco.pathname.match(
            /^(?:\/intl-[a-z-]+)?\/track\/([A-Za-z0-9]{22})/
        );

    if (!m) {
        return {
            erro:
                "Do Spotify eu só entendo links de **músicas** (não de álbum, playlist ou artista). " +
                "Eu toco a versão do YouTube."
        };
    }

    const ytdlp = await localizarYtDlp();

    if (!ytdlp.ok) {
        return { erro: "O YouTube está indisponível no momento (não consegui preparar o yt-dlp)." };
    }

    let titulo = null;
    let artista = null;

    try {
        const resposta =
            await pedir(
                `https://open.spotify.com/track/${m[1]}`,
                { headers: { "Accept-Language": "en" } }
            );

        if (resposta.ok) {
            const html = (await resposta.text()).slice(0, 300000);

            const t = html.match(/<title>([^<]{1,300})<\/title>/i);

            const lido =
                t &&
                t[1].match(/^(.+?)\s+-\s+.*?\bby\s+(.+?)\s+\|\s+Spotify/i);

            if (lido) {
                titulo = lido[1];
                artista = lido[2];
            }
        }

    } catch { }

    const decodificar = texto =>
        String(texto)
            .replace(/&amp;/g, "&")
            .replace(/&quot;/g, "\"")
            .replace(/&#x27;|&#39;/g, "'")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .trim();

    if (!titulo) {
        // Plano B: o oEmbed devolve ao menos o nome da música.
        try {
            const resposta =
                await pedir(
                    `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${m[1]}`)}`
                );

            if (resposta.ok) {
                titulo = (await resposta.json()).title || null;
            }

        } catch { }
    }

    if (!titulo) {
        return { erro: "Não consegui ler essa música do Spotify. Escreva o nome dela no comando." };
    }

    const busca =
        `${artista ? `${decodificar(artista)} - ` : ""}${decodificar(titulo)} (official audio)`;

    try {
        const faixa = await buscarNoYouTube(busca);

        return faixa
            ? { faixa }
            : { erro: "Não achei essa música no YouTube." };

    } catch (erro) {
        return { erro: erro?.message || "Não consegui buscar essa música." };
    }
}

// Endereço de áudio do YouTube (expira: pega na hora de tocar).
async function enderecoDoYouTube(faixa) {
    const ytdlp = await localizarYtDlp();

    if (!ytdlp.ok) {
        throw new Error("yt-dlp indisponível.");
    }

    const r =
        await rodarYtDlp(
            ytdlp.caminho,
            [
                "-f", "bestaudio/best", "-g", "--no-playlist", "--",
                `https://www.youtube.com/watch?v=${faixa.idYouTube}`
            ],
            30000
        );

    const endereco =
        r.saida.split("\n").map(l => l.trim()).find(l => /^https:\/\//.test(l));

    if (r.codigo !== 0 || !endereco) {
        throw new Error(mensagemDeErroYouTube(r.erro));
    }

    return endereco;
}

// =====================================================
// 🔎 DESCOBRIR A FAIXA PELO TEXTO DIGITADO
// =====================================================

async function descobrirFaixa(consulta) {
    const texto =
        String(consulta || "").trim().slice(0, MAX_TEXTO_BUSCA);

    if (!texto) {
        return { erro: "Diga o nome da música ou cole um link." };
    }

    if (/^https?:\/\//i.test(texto)) {
        let endereco;

        try {
            endereco = new URL(texto);
        } catch {
            return { erro: "Esse link não é válido." };
        }

        const host = endereco.hostname.toLowerCase();

        if (/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) {
            const resultado = await resolverLinkYouTube(endereco);

            return resultado.erro ? resultado : { faixa: resultado.faixa };
        }

        if (/(^|\.)spotify\.com$/.test(host)) {
            const resultado = await resolverLinkSpotify(endereco);

            return resultado.erro ? resultado : { faixa: resultado.faixa };
        }

        if (/(^|\.)(soundcloud\.com|snd\.sc)$/.test(host)) {
            const faixa =
                await resolverLinkSoundCloud(texto);

            return faixa.erro ? faixa : { faixa };
        }

        if (!(await linkSeguro(texto))) {
            return { erro: "Não posso abrir esse link." };
        }

        const nome =
            decodeURIComponent(
                endereco.pathname.split("/").pop() || ""
            ) || endereco.hostname;

        return {
            faixa: {
                origem: "direto",
                titulo: nome.slice(0, 200),
                autor: endereco.hostname,
                duracaoMs: 0,
                pagina: texto,
                imagem: null,
                urlAudio: texto
            }
        };
    }

    // Busca por nome: YouTube primeiro (catálogo bem maior); se não der, SoundCloud.
    let erroYouTube = null;

    try {
        const doYouTube = await buscarNoYouTube(texto);

        if (doYouTube) {
            return { faixa: doYouTube };
        }

    } catch (erro) {
        erroYouTube = erro?.message || null;
    }

    const faixa = await buscarNoSoundCloud(texto);

    if (!faixa) {
        return {
            erro:
                `Não achei nada para **${texto.slice(0, 80)}**.` +
                (erroYouTube && erroYouTube !== "yt-dlp indisponível"
                    ? ` (${erroYouTube})`
                    : "")
        };
    }

    return { faixa };
}

// =====================================================
// 🧰 FORMATAR
// =====================================================

function duracao(ms) {
    if (!ms) {
        return "ao vivo / desconhecida";
    }

    const total = Math.round(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;

    const dois = n => String(n).padStart(2, "0");

    return h > 0
        ? `${h}:${dois(m)}:${dois(s)}`
        : `${m}:${dois(s)}`;
}

function limpar(texto) {
    // Títulos vêm de fora: nunca podem marcar ninguém.
    return String(texto).replace(/@/g, "@​");
}

function embedFaixa(titulo, faixa, extra = "") {
    const embed =
        new EmbedBuilder()
            .setColor(COR)
            .setTitle(titulo)
            .setDescription(
                `${faixa.pagina
                    ? `[${limpar(faixa.titulo)}](${faixa.pagina})`
                    : `**${limpar(faixa.titulo)}**`}\n` +
                `por ${limpar(faixa.autor)}\n\n` +
                `${EMOJIS.relogio} Duração: **${duracao(faixa.duracaoMs)}**` +
                (extra ? `\n${extra}` : "")
            );

    if (faixa.imagem) {
        embed.setThumbnail(faixa.imagem);
    }

    return embed;
}

// =====================================================
// 🔊 FILA E REPRODUÇÃO
// =====================================================

function encerrar(guildId, motivo = "") {
    const fila = filas.get(guildId);

    if (!fila) {
        return;
    }

    clearTimeout(fila.relogioInativo);
    clearTimeout(fila.relogioVazio);

    desativarPainel(fila);

    fila.faixas = [];
    fila.atual = null;

    matarProcesso(fila);

    try {
        fila.player.stop(true);
    } catch { }

    try {
        if (
            fila.connection.state.status !==
            VoiceConnectionStatus.Destroyed
        ) {
            fila.connection.destroy();
        }
    } catch { }

    filas.delete(guildId);

    if (motivo) {
        console.log(
            `🎵 Música encerrada (${guildId}): ${motivo}`
        );
    }
}

function matarProcesso(fila) {
    if (fila.processo) {
        // Encerrado por nós (kill): o "close" vem com código nulo
        // e por isso não é tratado como erro.
        try {
            fila.processo.kill("SIGKILL");
        } catch { }

        fila.processo = null;
    }
}

function avisar(fila, conteudo) {
    if (!fila.canalTexto) {
        return;
    }

    Promise.resolve(
        fila.canalTexto.send(conteudo)
    ).catch(() => { });
}

// =====================================================
// 🎛️ PAINEL DE CONTROLE (botões na mensagem "Tocando agora")
// =====================================================

const PASSO_VOLUME = 10;

const CICLO_LOOP = { off: "musica", musica: "fila", fila: "off" };

const ROTULO_LOOP = {
    off: "Loop: desligado",
    musica: "Loop: música",
    fila: "Loop: fila"
};

const clientesOuvindo = new WeakSet();
const clientesOuvindoCall = new WeakSet();

// Se todo mundo sair da call, o bot espera um pouco e vai embora.
const TEMPO_CALL_VAZIA = 60 * 1000;

function pessoasNaCall(fila, guild) {
    const canal = guild?.channels?.cache?.get(fila.canalVozId);

    if (!canal?.members) {
        return null;
    }

    return canal.members.filter(m => !m.user?.bot).size;
}

function vigiarCall(client) {
    if (
        !client ||
        typeof client.on !== "function" ||
        clientesOuvindoCall.has(client)
    ) {
        return;
    }

    clientesOuvindoCall.add(client);

    client.on("voiceStateUpdate", (antigo, novo) => {
        const guild = novo?.guild || antigo?.guild;
        const fila = guild && filas.get(guild.id);

        if (!fila) {
            return;
        }

        const pessoas = pessoasNaCall(fila, guild);

        if (pessoas === null) {
            return;
        }

        if (pessoas > 0) {
            clearTimeout(fila.relogioVazio);
            fila.relogioVazio = null;
            return;
        }

        if (fila.relogioVazio) {
            return;
        }

        fila.relogioVazio = setTimeout(() => {
            fila.relogioVazio = null;

            if (
                filas.get(guild.id) !== fila ||
                pessoasNaCall(fila, guild) !== 0
            ) {
                return;
            }

            avisar(
                fila,
                `👋 Todo mundo saiu da call, então parei a música e saí também.`
            );

            encerrar(guild.id, "call vazia");
        }, TEMPO_CALL_VAZIA);
    });
}

function estaPausada(fila) {
    return (
        fila.player.state.status === AudioPlayerStatus.Paused ||
        fila.player.state.status === AudioPlayerStatus.AutoPaused
    );
}

function embedPainel(fila, faixa = fila.atual) {
    const pausada = estaPausada(fila);

    return embedFaixa(
        pausada
            ? "⏸️ Pausada"
            : `${EMOJIS.musica} Tocando agora`,
        faixa,
        `🔊 Volume: **${fila.volume}%**  •  🔁 Loop: **${NOMES_LOOP[fila.loop]}**\\n` +
        `📜 Na fila: **${fila.faixas.length}**`
    );
}

function linhasPainel(fila) {
    const pausada = estaPausada(fila);

    const botao = (id, rotulo, emoji, estilo, desligado = false) =>
        new ButtonBuilder()
            .setCustomId(`mus:${id}`)
            .setLabel(rotulo)
            .setEmoji(emoji)
            .setStyle(estilo)
            .setDisabled(desligado);

    return [
        new ActionRowBuilder().addComponents(
            pausada
                ? botao("pausa", "Continuar", "▶️", ButtonStyle.Success)
                : botao("pausa", "Pausar", "⏸️", ButtonStyle.Primary),
            botao("pular", "Pular", "⏭️", ButtonStyle.Secondary),
            botao("parar", "Parar", "⏹️", ButtonStyle.Danger),
            botao(
                "loop",
                ROTULO_LOOP[fila.loop],
                "🔁",
                fila.loop === "off"
                    ? ButtonStyle.Secondary
                    : ButtonStyle.Success
            ),
            botao("embaralhar", "Embaralhar", "🔀", ButtonStyle.Secondary)
        ),
        new ActionRowBuilder().addComponents(
            botao(
                "menos", "Volume", "🔉", ButtonStyle.Secondary,
                fila.volume <= 1
            ),
            botao(
                "vol", `${fila.volume}%`, "🔊", ButtonStyle.Secondary, true
            ),
            botao(
                "mais", "Volume", "🔊", ButtonStyle.Secondary,
                fila.volume >= 200
            ),
            botao("fila", "Fila", "📜", ButtonStyle.Secondary)
        )
    ];
}

// Tira os botões da mensagem antiga (música acabou ou mudou).
function desativarPainel(fila) {
    const mensagem = fila.painel;

    fila.painel = null;

    if (mensagem) {
        Promise.resolve(
            mensagem.edit({ components: [] })
        ).catch(() => { });
    }
}

// Envia a mensagem "Tocando agora" com os botões.
async function anunciarPainel(fila, faixa) {
    desativarPainel(fila);

    if (!fila.canalTexto) {
        return;
    }

    try {
        const mensagem =
            await fila.canalTexto.send({
                embeds: [embedPainel(fila, faixa)],
                components: linhasPainel(fila)
            });

        // A música pode ter mudado enquanto a mensagem era enviada.
        if (
            filas.get(fila.guildId) === fila &&
            fila.atual === faixa &&
            !fila.painel
        ) {
            fila.painel = mensagem;
        } else {
            Promise.resolve(
                mensagem.edit({ components: [] })
            ).catch(() => { });
        }

    } catch { }
}

function ouvirBotoes(client) {
    if (
        !client ||
        typeof client.on !== "function" ||
        clientesOuvindo.has(client)
    ) {
        return;
    }

    clientesOuvindo.add(client);

    client.on("interactionCreate", interaction => {
        tratarBotao(interaction).catch(erro => {
            console.error("❌ Erro no painel de música:", erro);
        });
    });
}

async function responderPrivado(interaction, conteudo) {
    const payload =
        typeof conteudo === "string"
            ? { content: conteudo }
            : conteudo;

    const dados = { ...payload, flags: MessageFlags.Ephemeral };

    return interaction.deferred || interaction.replied
        ? interaction.followUp(dados)
        : interaction.reply(dados);
}

async function tratarBotao(interaction) {
    if (
        !interaction.isButton?.() ||
        !String(interaction.customId).startsWith("mus:")
    ) {
        return;
    }

    const acao = interaction.customId.slice(4);

    if (!interaction.guild) {
        return;
    }

    try {
        const fila = filas.get(interaction.guild.id);
        const mensagem = interaction.message;

        // Painel de uma música que já passou.
        const velho =
            !fila ||
            !fila.atual ||
            (fila.painel && fila.painel.id !== mensagem?.id);

        if (velho) {
            await interaction.update({ components: [] }).catch(() => { });

            return responderPrivado(
                interaction,
                `${EMOJIS.erro} Esse painel é de uma música que já passou.`
            );
        }

        if (!fila.painel) {
            fila.painel = mensagem;
        }

        const problema =
            exigirMesmaCall(interaction.member, fila);

        if (problema) {
            return responderPrivado(interaction, problema);
        }

        const contexto = {
            guild: interaction.guild,
            membro: interaction.member
        };

        if (acao === "pausa") {
            const r = estaPausada(fila)
                ? retomar(contexto)
                : pausar(contexto);

            if (r.erro) {
                return responderPrivado(interaction, r.erro);
            }

            return interaction.update({
                embeds: [embedPainel(fila)],
                components: linhasPainel(fila)
            });
        }

        if (acao === "loop") {
            const r = loop({ ...contexto, modo: CICLO_LOOP[fila.loop] });

            if (r.erro) {
                return responderPrivado(interaction, r.erro);
            }

            return interaction.update({
                embeds: [embedPainel(fila)],
                components: linhasPainel(fila)
            });
        }

        if (acao === "menos" || acao === "mais") {
            if (fila.mudandoVolume) {
                return responderPrivado(
                    interaction,
                    `${EMOJIS.relogio} Já estou ajustando o volume, espere um instante.`
                );
            }

            const novo = Math.min(
                200,
                Math.max(
                    1,
                    fila.volume +
                    (acao === "mais" ? PASSO_VOLUME : -PASSO_VOLUME)
                )
            );

            await interaction.deferUpdate();

            fila.mudandoVolume = true;

            let r;

            try {
                r = await volume({ ...contexto, valor: novo });
            } finally {
                fila.mudandoVolume = false;
            }

            if (r.erro) {
                return responderPrivado(interaction, r.erro);
            }

            if (filas.get(interaction.guild.id) !== fila || !fila.atual) {
                return;
            }

            return interaction.editReply({
                embeds: [embedPainel(fila)],
                components: linhasPainel(fila)
            });
        }

        if (acao === "parar") {
            const r = parar(contexto);

            if (r.erro) {
                return responderPrivado(interaction, r.erro);
            }

            await interaction.update({ components: [] });

            return interaction.followUp({
                content:
                    `⏹️ **${limpar(interaction.member.displayName || interaction.user.username)}** parou a música, limpou a fila e eu saí da call.`
            });
        }

        const simples = {
            pular,
            embaralhar,
            fila: verFila
        }[acao];

        if (!simples) {
            return;
        }

        const r = simples(contexto);

        if (r.erro) {
            return responderPrivado(interaction, r.erro);
        }

        return responderPrivado(interaction, r.resposta);

    } catch (erro) {
        console.error("❌ Erro num botão de música:", erro);

        await responderPrivado(
            interaction,
            `${EMOJIS.erro} Não foi possível usar esse botão agora.`
        ).catch(() => { });
    }
}

function agendarSaida(fila) {
    clearTimeout(fila.relogioInativo);

    fila.relogioInativo =
        setTimeout(
            () => encerrar(fila.guildId, "inatividade"),
            TEMPO_PARA_SAIR
        );
}

async function tocarProxima(fila, anunciar = true, inicioMs = 0) {
    matarProcesso(fila);

    // O áudio antigo (já sem ffmpeg) vai dar "Idle": isso não pode avançar a fila.
    fila.recurso = null;

    const proxima = fila.faixas.shift();

    if (!proxima) {
        fila.atual = null;
        desativarPainel(fila);
        agendarSaida(fila);
        return;
    }

    clearTimeout(fila.relogioInativo);

    fila.atual = proxima;
    fila.inicioMs = inicioMs;

    try {
        const ffmpeg = localizarFFmpeg();

        if (!ffmpeg.ok) {
            throw new Error(ffmpeg.motivo);
        }

        const endereco =
            await enderecoDeAudio(proxima);

        // Os links diretos são conferidos de novo na hora de tocar.
        if (
            proxima.origem === "direto" &&
            !(await linkSeguro(endereco))
        ) {
            throw new Error("Não posso abrir esse link.");
        }

        const processo =
            spawn(
                ffmpeg.caminho,
                [
                    "-hide_banner",
                    "-loglevel", "error",
                    "-protocol_whitelist",
                    "http,https,tcp,tls,crypto,hls,applehttp",
                    "-reconnect", "1",
                    "-reconnect_streamed", "1",
                    "-reconnect_delay_max", "5",
                    ...(inicioMs > 0
                        ? ["-ss", String(Math.floor(inicioMs / 1000))]
                        : []),
                    "-i", endereco,
                    "-vn",
                    ...(fila.volume !== 100
                        ? ["-af", `volume=${(fila.volume / 100).toFixed(2)}`]
                        : []),
                    "-c:a", "libopus",
                    "-b:a", "96k",
                    "-ar", "48000",
                    "-ac", "2",
                    "-f", "ogg",
                    "pipe:1"
                ],
                { stdio: ["ignore", "pipe", "pipe"] }
            );

        let erroFFmpeg = "";

        processo.stderr.on("data", dados => {
            erroFFmpeg =
                (erroFFmpeg + dados.toString()).slice(-400);
        });

        processo.on("error", erro => {
            erroFFmpeg = erro.message;
        });

        // Se o ffmpeg morrer com erro, só avisa. Quem passa para a
        // próxima música é o evento "Idle" do player (quando o áudio
        // acaba), assim a fila nunca avança duas vezes.
        processo.on("close", codigo => {
            if (
                codigo !== 0 &&
                codigo !== null
            ) {
                console.warn(
                    `⚠️ Música: ffmpeg terminou com erro (${codigo}): ${erroFFmpeg.trim()}`
                );

                proxima.falhou = true;

                avisar(
                    fila,
                    `${EMOJIS.erro} Não consegui tocar **${limpar(proxima.titulo)}**. Pulando...`
                );
            }
        });

        fila.processo = processo;

        const recurso =
            createAudioResource(
                processo.stdout,
                { inputType: StreamType.OggOpus }
            );

        fila.recurso = recurso;

        fila.player.play(recurso);

        if (anunciar) {
            anunciarPainel(fila, proxima);
        }

    } catch (erro) {
        console.error(
            "❌ Música: erro ao iniciar a faixa:",
            erro?.message || erro
        );

        avisar(
            fila,
            `${EMOJIS.erro} Não consegui tocar **${limpar(proxima.titulo)}**: ${erro?.message || "erro desconhecido"}`
        );

        return tocarProxima(fila);
    }
}

function criarFila(guild, membro, canalTexto) {
    const canalDeVoz = membro.voice.channel;

    const conexaoAtual =
        getVoiceConnection(guild.id);

    const connection =
        conexaoAtual &&
        conexaoAtual.joinConfig?.channelId === canalDeVoz.id
            ? conexaoAtual
            : joinVoiceChannel({
                channelId: canalDeVoz.id,
                guildId: guild.id,
                adapterCreator: guild.voiceAdapterCreator,
                selfDeaf: true
            });

    const player = createAudioPlayer();

    connection.subscribe(player);

    ouvirBotoes(guild.client);
    vigiarCall(guild.client);

    const fila = {
        guildId: guild.id,
        canalVozId: canalDeVoz.id,
        canalTexto,
        connection,
        player,
        faixas: [],
        atual: null,
        processo: null,
        recurso: null,
        relogioInativo: null,
        volume: 100,
        loop: "off",
        inicioMs: 0,
        pulando: false,
        painel: null,
        mudandoVolume: false
    };

    // Terminou uma faixa: toca a próxima.
    player.on(AudioPlayerStatus.Idle, antigo => {
        // Ignora o fim de um áudio que já foi trocado por outro.
        if (
            antigo?.resource &&
            antigo.resource !== fila.recurso
        ) {
            return;
        }

        if (filas.get(guild.id) === fila && fila.atual) {
            const terminada = fila.atual;
            const foiPulada = fila.pulando;
            fila.pulando = false;

            let repetindo = false;

            if (!terminada.falhou) {
                if (fila.loop === "musica" && !foiPulada) {
                    fila.faixas.unshift(terminada);
                    repetindo = true;
                } else if (fila.loop === "fila") {
                    fila.faixas.push(terminada);
                    repetindo = fila.faixas.length === 1;
                }
            }

            // Repetindo a mesma música: não anuncia de novo.
            tocarProxima(fila, !repetindo);
        }
    });

    player.on("error", erro => {
        console.error(
            "❌ Música: erro no player:",
            erro?.message || erro
        );
    });

    // Foi desconectado (ex.: /sair-call ou alguém tirou o bot).
    connection.on(
        VoiceConnectionStatus.Disconnected,
        async () => {
            try {
                await Promise.race([
                    entersState(
                        connection,
                        VoiceConnectionStatus.Signalling,
                        5000
                    ),
                    entersState(
                        connection,
                        VoiceConnectionStatus.Connecting,
                        5000
                    )
                ]);
                // está se reconectando sozinho
            } catch {
                encerrar(guild.id, "desconectado");
            }
        }
    );

    connection.on(
        VoiceConnectionStatus.Destroyed,
        () => {
            if (filas.get(guild.id) === fila) {
                encerrar(guild.id, "conexão destruída");
            }
        }
    );

    filas.set(guild.id, fila);

    return fila;
}

// =====================================================
// ✅ VERIFICAÇÕES
// =====================================================

function exigirMesmaCall(membro, fila) {
    const canalDele = membro?.voice?.channelId;

    if (!canalDele) {
        return `${EMOJIS.erro} Entre na call do bot para usar este comando.`;
    }

    if (canalDele !== fila.canalVozId) {
        return `${EMOJIS.erro} Você precisa estar na mesma call que eu: <#${fila.canalVozId}>.`;
    }

    return null;
}

// =====================================================
// 🎮 AÇÕES (usadas pelos comandos)
// =====================================================
// Todas devolvem { erro } (texto) ou { resposta } (payload).

async function tocar({ guild, membro, canalTexto, consulta }) {
    const canalDeVoz = membro?.voice?.channel;

    if (!canalDeVoz) {
        return {
            erro: `${EMOJIS.erro} Entre em uma call antes de pedir música.`
        };
    }

    let existente = filas.get(guild.id);

    // Parado (sem música) em outra call: vai para a call de quem pediu.
    if (
        existente &&
        !existente.atual &&
        existente.canalVozId !== canalDeVoz.id
    ) {
        encerrar(guild.id, "mudou de call");
        existente = null;
    }

    if (existente) {
        const problema =
            exigirMesmaCall(membro, existente);

        if (problema) {
            return { erro: problema };
        }

        if (existente.faixas.length >= MAX_FILA) {
            return {
                erro: `${EMOJIS.erro} A fila está cheia (${MAX_FILA} músicas).`
            };
        }
    } else {
        const permissoes =
            canalDeVoz.permissionsFor(guild.members.me);

        if (
            !permissoes ||
            !permissoes.has("Connect") ||
            !permissoes.has("Speak")
        ) {
            return {
                erro: `${EMOJIS.erro} Eu preciso das permissões **Conectar** e **Falar** em ${canalDeVoz}.`
            };
        }
    }

    const ffmpeg = localizarFFmpeg();

    if (!ffmpeg.ok) {
        return {
            erro: `${EMOJIS.erro} ${ffmpeg.motivo}`
        };
    }

    let descoberta;

    try {
        descoberta = await descobrirFaixa(consulta);

    } catch (erro) {
        console.error(
            "❌ Música: erro ao buscar a faixa:",
            erro?.message || erro
        );

        return {
            erro: `${EMOJIS.erro} Não consegui buscar essa música agora. Tente de novo em instantes.`
        };
    }

    if (descoberta.erro) {
        return {
            erro: `${EMOJIS.erro} ${descoberta.erro}`
        };
    }

    // Outra pessoa pode ter criado a fila enquanto buscávamos.
    let fila = filas.get(guild.id);

    if (!fila) {
        try {
            fila = criarFila(guild, membro, canalTexto);

        } catch (erro) {
            console.error(
                "❌ Música: não consegui entrar na call:",
                erro
            );

            return {
                erro: `${EMOJIS.erro} Não consegui entrar na call.`
            };
        }
    }

    fila.canalTexto = canalTexto;

    const tocandoAgora = !fila.atual;

    fila.faixas.push(descoberta.faixa);

    if (tocandoAgora) {
        // A mensagem "Tocando agora" é a própria resposta do comando.
        await tocarProxima(fila, false);

        if (fila.atual !== descoberta.faixa) {
            // Falhou ao iniciar (o erro já foi avisado no canal).
            return {
                resposta: {
                    embeds: [
                        embedFaixa(
                            `${EMOJIS.musica} Tocando agora`,
                            descoberta.faixa
                        )
                    ]
                }
            };
        }

        return {
            resposta: {
                embeds: [embedPainel(fila, descoberta.faixa)],
                components: linhasPainel(fila)
            },
            // Guarda a mensagem enviada: é o painel desta música.
            aoEnviar: mensagem => {
                if (
                    mensagem &&
                    filas.get(fila.guildId) === fila &&
                    fila.atual === descoberta.faixa
                ) {
                    desativarPainel(fila);
                    fila.painel = mensagem;
                } else if (mensagem?.edit) {
                    Promise.resolve(
                        mensagem.edit({ components: [] })
                    ).catch(() => { });
                }
            }
        };
    }

    return {
        resposta: {
            embeds: [
                embedFaixa(
                    `${EMOJIS.sucesso} Adicionada à fila`,
                    descoberta.faixa,
                    `Posição: **${fila.faixas.length}**`
                )
            ]
        }
    };
}

function pausar({ guild, membro }) {
    const fila = filas.get(guild.id);

    if (!fila || !fila.atual) {
        return { erro: `${EMOJIS.erro} Não tem nada tocando agora.` };
    }

    const problema = exigirMesmaCall(membro, fila);

    if (problema) {
        return { erro: problema };
    }

    if (!fila.player.pause()) {
        return { erro: `${EMOJIS.erro} A música já está pausada.` };
    }

    return { resposta: `⏸️ Pausado. Use \`/resume\` para continuar.` };
}

function retomar({ guild, membro }) {
    const fila = filas.get(guild.id);

    if (!fila || !fila.atual) {
        return { erro: `${EMOJIS.erro} Não tem nada tocando agora.` };
    }

    const problema = exigirMesmaCall(membro, fila);

    if (problema) {
        return { erro: problema };
    }

    if (!fila.player.unpause()) {
        return { erro: `${EMOJIS.erro} A música não está pausada.` };
    }

    return { resposta: `▶️ Continuando a música.` };
}

function pular({ guild, membro }) {
    const fila = filas.get(guild.id);

    if (!fila || !fila.atual) {
        return { erro: `${EMOJIS.erro} Não tem nada tocando agora.` };
    }

    const problema = exigirMesmaCall(membro, fila);

    if (problema) {
        return { erro: problema };
    }

    const pulada = fila.atual;
    fila.pulando = true;

    // Para o áudio atual; o evento "Idle" toca a próxima.
    matarProcesso(fila);
    fila.player.stop(true);

    return {
        resposta:
            `⏭️ Pulei **${limpar(pulada.titulo)}**.`
    };
}

function parar({ guild, membro }) {
    const fila = filas.get(guild.id);

    if (!fila) {
        return { erro: `${EMOJIS.erro} Não estou tocando nada.` };
    }

    const problema = exigirMesmaCall(membro, fila);

    if (problema) {
        return { erro: problema };
    }

    encerrar(guild.id, "comando /stop");

    return {
        resposta: `⏹️ Parei a música, limpei a fila e saí da call.`
    };
}

function validarPosicao(fila, posicao) {
    const n = Math.round(Number(posicao));

    if (!Number.isFinite(n) || n < 1 || n > fila.faixas.length) {
        return null;
    }

    return n;
}

// Tira uma música da fila (pelo número que aparece em /fila).
function remover({ guild, membro, posicao }) {
    const fila = filas.get(guild.id);

    if (!fila || !fila.atual) {
        return { erro: `${EMOJIS.erro} Não tem nada tocando agora.` };
    }

    const problema = exigirMesmaCall(membro, fila);

    if (problema) {
        return { erro: problema };
    }

    if (fila.faixas.length === 0) {
        return { erro: `${EMOJIS.erro} Não tem nada na fila para remover.` };
    }

    const n = validarPosicao(fila, posicao);

    if (!n) {
        return {
            erro: `${EMOJIS.erro} Use um número entre **1** e **${fila.faixas.length}** (veja em \`/fila\`).`
        };
    }

    const [removida] = fila.faixas.splice(n - 1, 1);

    return {
        resposta: `🗑️ Tirei **${limpar(removida.titulo)}** da fila.`
    };
}

// Pula direto para uma música da fila, descartando as que estavam antes.
function pularPara({ guild, membro, posicao }) {
    const fila = filas.get(guild.id);

    if (!fila || !fila.atual) {
        return { erro: `${EMOJIS.erro} Não tem nada tocando agora.` };
    }

    const problema = exigirMesmaCall(membro, fila);

    if (problema) {
        return { erro: problema };
    }

    if (fila.faixas.length === 0) {
        return { erro: `${EMOJIS.erro} Não tem nada na fila para onde pular.` };
    }

    const n = validarPosicao(fila, posicao);

    if (!n) {
        return {
            erro: `${EMOJIS.erro} Use um número entre **1** e **${fila.faixas.length}** (veja em \`/fila\`).`
        };
    }

    const destino = fila.faixas[n - 1];

    // As músicas antes do destino saem da fila (no loop da fila, vão pro fim).
    const puladas = fila.faixas.splice(0, n - 1);

    if (fila.loop === "fila") {
        fila.faixas.push(...puladas);
    }

    // Mesmo caminho do /skip: o evento "Idle" toca a próxima (o destino).
    fila.pulando = true;
    matarProcesso(fila);
    fila.player.stop(true);

    return {
        resposta: `⏭️ Pulando para **${limpar(destino.titulo)}**.`
    };
}

function verFila({ guild }) {
    const fila = filas.get(guild.id);

    if (!fila || (!fila.atual && fila.faixas.length === 0)) {
        return {
            erro: `${EMOJIS.musica} A fila está vazia. Use \`/play\` para tocar algo.`
        };
    }

    const linhas = [];

    if (fila.atual) {
        linhas.push(
            `${EMOJIS.musica} **Tocando agora:** ${limpar(fila.atual.titulo)} (${duracao(fila.atual.duracaoMs)})`
        );
    }

    fila.faixas.slice(0, 15).forEach((faixa, i) => {
        linhas.push(
            `**${i + 1}.** ${limpar(faixa.titulo)} (${duracao(faixa.duracaoMs)})`
        );
    });

    if (fila.faixas.length > 15) {
        linhas.push(
            `… e mais ${fila.faixas.length - 15} música(s).`
        );
    }

    return {
        resposta: {
            embeds: [
                new EmbedBuilder()
                    .setColor(COR)
                    .setTitle(`${EMOJIS.musica} Fila de músicas`)
                    .setDescription(linhas.join("\n").slice(0, 4000))
                    .setFooter({
                        text: `${fila.faixas.length} na fila`
                    })
            ]
        }
    };
}

// =====================================================
// 🔊 VOLUME, LOOP, SHUFFLE E TOCANDO
// =====================================================

function posicaoMs(fila) {
    return fila.inicioMs + (fila.recurso?.playbackDuration || 0);
}

async function volume({ guild, membro, valor }) {
    const fila = filas.get(guild.id);

    if (!fila || !fila.atual) {
        return { erro: `${EMOJIS.erro} Não tem nada tocando agora.` };
    }

    const problema = exigirMesmaCall(membro, fila);

    if (problema) {
        return { erro: problema };
    }

    if (valor === undefined || valor === null) {
        return { resposta: `🔊 Volume atual: **${fila.volume}%**.` };
    }

    const novo = Math.round(Number(valor));

    if (!Number.isFinite(novo) || novo < 1 || novo > 200) {
        return { erro: `${EMOJIS.erro} Use um volume entre **1** e **200**.` };
    }

    fila.volume = novo;

    // O volume vale a partir do próximo trecho: reinicia a música
    // atual do ponto em que ela está (pode dar um soluço rápido).
    const estavaPausada =
        fila.player.state.status === AudioPlayerStatus.Paused ||
        fila.player.state.status === AudioPlayerStatus.AutoPaused;

    const faixa = fila.atual;
    const ponto = posicaoMs(fila);

    fila.faixas.unshift(faixa);
    await tocarProxima(fila, false, ponto);

    if (estavaPausada) {
        fila.player.pause();
    }

    return { resposta: `🔊 Volume em **${novo}%**.` };
}

const NOMES_LOOP = {
    off: "desligado",
    musica: "repetindo a música atual",
    fila: "repetindo a fila toda"
};

function loop({ guild, membro, modo }) {
    const fila = filas.get(guild.id);

    if (!fila || !fila.atual) {
        return { erro: `${EMOJIS.erro} Não tem nada tocando agora.` };
    }

    const problema = exigirMesmaCall(membro, fila);

    if (problema) {
        return { erro: problema };
    }

    const escolhido = String(modo || "").toLowerCase();

    if (!NOMES_LOOP[escolhido]) {
        return {
            erro: `${EMOJIS.erro} Use \`off\`, \`musica\` ou \`fila\`.`
        };
    }

    fila.loop = escolhido;

    return { resposta: `🔁 Loop: **${NOMES_LOOP[escolhido]}**.` };
}

function embaralhar({ guild, membro }) {
    const fila = filas.get(guild.id);

    if (!fila || !fila.atual) {
        return { erro: `${EMOJIS.erro} Não tem nada tocando agora.` };
    }

    const problema = exigirMesmaCall(membro, fila);

    if (problema) {
        return { erro: problema };
    }

    if (fila.faixas.length < 2) {
        return {
            erro: `${EMOJIS.erro} Precisa de pelo menos 2 músicas na fila para embaralhar.`
        };
    }

    for (let i = fila.faixas.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [fila.faixas[i], fila.faixas[j]] = [fila.faixas[j], fila.faixas[i]];
    }

    return {
        resposta: `🔀 Embaralhei **${fila.faixas.length}** músicas da fila.`
    };
}

function barraDeProgresso(atualMs, totalMs, tamanho = 18) {
    const posicao = Math.min(
        tamanho - 1,
        Math.floor((atualMs / totalMs) * tamanho)
    );

    return "▬".repeat(posicao) + "🔘" + "▬".repeat(tamanho - 1 - posicao);
}

function tocando({ guild }) {
    const fila = filas.get(guild.id);

    if (!fila || !fila.atual) {
        return {
            erro: `${EMOJIS.musica} Não tem nada tocando agora. Use \`/play\`.`
        };
    }

    const faixa = fila.atual;
    const atual = Math.min(posicaoMs(fila), faixa.duracaoMs || Infinity);
    const pausada =
        fila.player.state.status === AudioPlayerStatus.Paused ||
        fila.player.state.status === AudioPlayerStatus.AutoPaused;

    const proxima = fila.faixas[0];

    const embed =
        new EmbedBuilder()
            .setColor(COR)
            .setTitle(`${pausada ? "⏸️" : EMOJIS.musica} ${pausada ? "Pausada" : "Tocando agora"}`)
            .setDescription(
                `${faixa.pagina
                    ? `[${limpar(faixa.titulo)}](${faixa.pagina})`
                    : `**${limpar(faixa.titulo)}**`}\n` +
                `por ${limpar(faixa.autor)}\n\n` +
                (faixa.duracaoMs
                    ? `${barraDeProgresso(atual, faixa.duracaoMs)}\n` +
                      `\`${duracao(atual)} / ${duracao(faixa.duracaoMs)}\`\n\n`
                    : `▶️ \`${duracao(atual)}\` • duração desconhecida\n\n`) +
                `🔊 Volume: **${fila.volume}%**  •  🔁 Loop: **${NOMES_LOOP[fila.loop]}**\n` +
                (proxima
                    ? `⏭️ Próxima: **${limpar(proxima.titulo)}** (+${fila.faixas.length - 1})`
                    : `⏭️ Próxima: *nada na fila*`)
            );

    if (faixa.imagem) {
        embed.setThumbnail(faixa.imagem);
    }

    return { resposta: { embeds: [embed] } };
}

// =====================================================
// 💬 RESPONDER (slash e prefixo usam o mesmo caminho)
// =====================================================

function contextoDe(origem) {
    return {
        guild: origem.guild,
        membro: origem.member,
        canalTexto: origem.channel
    };
}

async function rodarSlash(interaction, acao, extra = {}, demorado = false) {
    try {
        if (!interaction.guild) {
            return interaction.reply({
                content: `${EMOJIS.erro} Este comando só funciona dentro de um servidor.`,
                flags: MessageFlags.Ephemeral
            });
        }

        if (!(await configServidor.obter(interaction.guild.id)).musica) {
            return interaction.reply({
                content: `${EMOJIS.erro} A música está desativada neste servidor.`,
                flags: MessageFlags.Ephemeral
            });
        }

        // Buscar a música pode levar mais de 3 segundos.
        if (demorado) {
            await interaction.deferReply();
        }

        const resultado =
            await acao({
                ...contextoDe(interaction),
                ...extra
            });

        if (resultado.erro) {
            if (demorado) {
                await interaction.deleteReply().catch(() => { });

                return interaction.followUp({
                    content: resultado.erro,
                    flags: MessageFlags.Ephemeral
                });
            }

            return interaction.reply({
                content: resultado.erro,
                flags: MessageFlags.Ephemeral
            });
        }

        const payload =
            typeof resultado.resposta === "string"
                ? { content: resultado.resposta }
                : resultado.resposta;

        const enviada =
            demorado
                ? await interaction.editReply(payload)
                : await interaction.reply(payload);

        if (resultado.aoEnviar) {
            resultado.aoEnviar(enviada);
        }

        return enviada;

    } catch (erro) {
        console.error(
            "❌ Erro em um comando de música:",
            erro
        );

        const aviso =
            `${EMOJIS.erro} Não foi possível concluir o comando de música.`;

        if (interaction.deferred || interaction.replied) {
            await interaction.followUp({
                content: aviso,
                flags: MessageFlags.Ephemeral
            }).catch(() => { });
        } else {
            await interaction.reply({
                content: aviso,
                flags: MessageFlags.Ephemeral
            }).catch(() => { });
        }
    }
}

async function rodarPrefixo(message, acao, extra = {}) {
    try {
        if (!message.guild) {
            return;
        }

        if (!(await configServidor.obter(message.guild.id)).musica) {
            return message.reply(`${EMOJIS.erro} A música está desativada neste servidor.`);
        }

        const resultado =
            await acao({
                ...contextoDe(message),
                ...extra
            });

        if (resultado.erro) {
            return message.reply(resultado.erro);
        }

        const enviada =
            await message.reply(
                typeof resultado.resposta === "string"
                    ? { content: resultado.resposta }
                    : resultado.resposta
            );

        if (resultado.aoEnviar) {
            resultado.aoEnviar(enviada);
        }

        return enviada;

    } catch (erro) {
        console.error(
            "❌ Erro em um comando de música (prefixo):",
            erro
        );

        await message.reply(
            `${EMOJIS.erro} Não foi possível concluir o comando de música.`
        ).catch(() => { });
    }
}

// Deixa o yt-dlp pronto logo depois de ligar (a 1ª música não espera o download).
if (!PERMITIR_REDE_LOCAL && process.env.MUSICA_SEM_YTDLP !== "1") {
    setTimeout(() => { localizarYtDlp(); }, 8000).unref();
}

module.exports = {
    rodarSlash,
    rodarPrefixo,

    tocar,
    pausar,
    retomar,
    pular,
    parar,
    verFila,
    remover,
    pularPara,
    volume,
    loop,
    embaralhar,
    tocando,

    tratarBotao,

    // para testes
    _teste: {
        filas,
        descobrirFaixa,
        linkSeguro,
        localizarFFmpeg,
        duracao,
        enderecoDeAudio
    }
};
