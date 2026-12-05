// =====================================================
// 🎁 DAILY (resgate e aviso)
// =====================================================

const app = document.getElementById("app");

// ---------- daily ----------

let relogio = null;
let animando = false;
let ultimoResultado = null; // { recompensa, sequencia } do resgate feito nesta visita

function formatarRestante(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const dois = n => String(n).padStart(2, "0");

  return `${dois(h)}:${dois(m)}:${dois(s)}`;
}

function formatarHora(ts) {
  return new Date(ts).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

const numero = n => Number(n).toLocaleString("pt-BR");

// O número sobe rápido e vai desacelerando até parar no valor sorteado pelo bot.
// (O valor já foi decidido e pago pelo bot: a animação é só visual.)
function animarContagem(alvo, destino, duracao = 4800) {
  return new Promise(resolve => {
    const reduzir = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (reduzir) {
      alvo.textContent = numero(destino);
      resolve();

      return;
    }

    const inicio = performance.now();

    function passo(agora) {
      const t = Math.min(1, (agora - inicio) / duracao);
      const suave = 1 - Math.pow(1 - t, 4); // ease-out forte: começa veloz e freia

      alvo.textContent = numero(Math.round(destino * suave));

      if (t < 1) requestAnimationFrame(passo);
      else resolve();
    }

    requestAnimationFrame(passo);
  });
}

async function resgatarDaily(botao, caixaResultado) {
  if (animando) return;

  animando = true;
  botao.disabled = true;
  botao.textContent = "Resgatando…";

  let dados;

  try {
    dados = await chamar("/api/daily/resgatar", { method: "POST" });
  } catch (e) {
    animando = false;
    aviso(e.message, true);
    montarDaily();

    return;
  }

  const ganho = dados.resultado.recompensa;

  const contador = el("span", { class: "contador" }, "0");

  caixaResultado.replaceChildren(
    el("div", { class: "ganho" },
      el("small", {}, "Você ganhou"),
      el("div", { class: "valor" }, "💰 ", contador, " moedas"))
  );

  botao.remove();

  await animarContagem(contador, ganho);

  ultimoResultado = { recompensa: ganho, sequencia: dados.resultado.sequencia };
  animando = false;

  aviso("Daily resgatado ✓");
  montarDaily();
}

async function montarDaily() {
  const alvo = document.getElementById("daily");

  if (!alvo || animando) return;

  clearInterval(relogio);

  let d;

  try {
    d = await chamar("/api/daily");
  } catch {
    alvo.replaceChildren();
    pilula("espera", "Indisponível", "tente de novo em instantes");

    return;
  }

  const sequencia = d.nuncaPegou
    ? "Você ainda não pegou nenhum daily."
    : d.sequenciaPerdida
      ? "Sequência perdida. Pegue hoje pra recomeçar!"
      : `🔥 Sequência: ${d.sequencia} dia(s)`;

  const estado = el("b", {});
  const caixaResultado = el("div", { class: "resultado-daily" });

  if (ultimoResultado && !d.disponivel) {
    caixaResultado.append(
      el("div", { class: "ganho" },
        el("small", {}, "Você ganhou hoje"),
        el("div", { class: "valor" }, `💰 ${numero(ultimoResultado.recompensa)} moedas`))
    );
  }

  function desenharEstado() {
    if (d.disponivel) {
      estado.textContent = "🎁 Seu daily está disponível!";
      pilula("ok", "Disponível agora", "Reseta à meia-noite");

      return;
    }

    const restante = d.proximoEm - Date.now();

    if (restante <= 0) {
      montarDaily();

      return;
    }

    estado.textContent = `⏳ Próximo daily em ${formatarRestante(restante)}`;
    pilula("espera", "Já coletado", `Reseta em ${formatarRestante(restante)}`);
  }

  desenharEstado();
  relogio = setInterval(desenharEstado, 1000);

  const botao = d.disponivel
    ? el("button", { class: "botao botao-daily", type: "button" }, "🎁 Resgatar daily")
    : null;

  botao?.addEventListener("click", () => resgatarDaily(botao, caixaResultado));

  const caixa = el("input", { type: "checkbox", "aria-label": "Avisar por DM quando o daily estiver disponível" });
  caixa.checked = d.notificacao.ativa;
  caixa.disabled = !d.notificacao.ativa && !d.notificacao.podeLigar;

  caixa.addEventListener("change", async () => {
    const valor = caixa.checked;

    try {
      await chamar("/api/daily/notificacao", { method: "PUT", body: JSON.stringify({ ativa: valor }) });
      aviso(valor ? "Aviso ligado ✓" : "Aviso desligado ✓");
      montarDaily();
    } catch (e) {
      caixa.checked = !valor;
      aviso(e.message, true);
    }
  });

  const dica = d.notificacao.ativa
    ? (d.notificacao.em ? `Você recebe uma DM depois das 00:00 (previsto: ${formatarHora(d.notificacao.em)}).` : "Aviso por DM ligado.")
    : d.notificacao.podeLigar
      ? "Receba uma DM quando o próximo daily estiver disponível."
      : "O aviso liga sozinho quando você resgatar o daily.";

  alvo.replaceChildren(
    el("div", { class: "opcao" },
      el("div", { class: "txt" }, el("b", {}, `💰 Saldo: ${numero(d.saldo)} moedas`), el("span", {}, sequencia))),
    el("div", { class: "opcao daily-centro" }, estado, ...(botao ? [botao] : []), caixaResultado),
    ...(d.disponivel ? [] : [el("div", { class: "opcao" },
      el("div", { class: "txt" }, el("b", {}, "✅ Você já coletou hoje"), el("span", {}, "Volte amanhã depois das 00:00 (horário de Brasília) para uma nova coleta.")))]),
    el("div", { class: "opcao" },
      el("div", { class: "txt" }, el("b", {}, "🔔 Aviso por DM"), el("span", {}, dica)),
      el("label", { class: "interruptor" }, caixa, el("i")))
  );
}

// ---------- anúncios (faixa no topo, feitos pelo dono no painel) ----------

const ICONES_ANUNCIO = { novidade: "✨", aviso: "⚠️", evento: "🎉", info: "ℹ️" };

function anunciosFechados() {
  try { return JSON.parse(localStorage.getItem("anuncios_fechados") || "[]"); } catch { return []; }
}

function fecharAnuncio(id) {
  try { localStorage.setItem("anuncios_fechados", JSON.stringify([...anunciosFechados(), id].slice(-50))); } catch { /* sem armazenamento */ }
}

async function mostrarAnuncios() {
  const faixa = el("div", { class: "faixa-anuncios", "aria-label": "Anúncios" });

  app.before(faixa);

  try {
    const { anuncios } = await chamar("/api/anuncios");
    const fechados = anunciosFechados();

    faixa.replaceChildren(...anuncios.filter(a => !fechados.includes(a.id)).map(a => {
      const cartao = el("div", { class: "anuncio " + (a.tipo === "aviso" ? "aviso-a" : a.tipo), role: "note" },
        el("div", { class: "ico", "aria-hidden": "true" }, ICONES_ANUNCIO[a.tipo] || "📢"),
        el("div", { class: "corpo" },
          el("b", {}, a.titulo),
          el("span", {}, a.texto),
          ...(a.link ? [el("a", { class: "botao botao-pequeno", href: a.link, target: "_blank", rel: "noopener noreferrer" }, a.link_texto || "Saiba mais")] : [])),
        el("button", {
          class: "fechar", type: "button", "aria-label": "Dispensar anúncio",
          onclick: () => { fecharAnuncio(a.id); cartao.remove(); }
        }, "✕"));

      return cartao;
    }));
  } catch { /* sem anúncios: a página funciona igual */ }
}

// ---------- visual da página: título, pílula de status e informações ----------

function pilula(tipo, texto, detalhe) {
  const alvo = document.getElementById("pilula");

  if (!alvo) return;

  alvo.className = "pilula " + tipo;
  alvo.replaceChildren(el("i", { "aria-hidden": "true" }), el("b", {}, texto), ...(detalhe ? [el("span", {}, "· " + detalhe)] : []));
}

const LINK_SERVIDOR = "https://discord.gg/fHV6nGFFyc";

function heroi() {
  return el("section", { class: "heroi-daily" },
    el("div", { id: "pilula", class: "pilula espera", role: "status" }),
    el("small", { class: "sobre" }, "RECOMPENSA"),
    el("h1", { class: "titulo-daily" }, "DAILY"),
    el("p", { class: "legenda" }, "Resgate moedas todo dia e suba no ranking do ", el("b", {}, "Yogiri Takatou"), "."),
    el("a", { class: "botao botao-pequeno botao-claro", href: LINK_SERVIDOR, target: "_blank", rel: "noopener noreferrer" }, "💬 Entrar no servidor"));
}

// Chances reais do sorteio (iguais às de painelDaily.js → sortearRecompensa)
const FAIXAS_DAILY = [
  ["100 – 500", 45],
  ["501 – 2.000", 30],
  ["2.001 – 5.000", 15],
  ["5.001 – 10.000", 7],
  ["10.001 – 20.000", 2.5],
  ["20.001 – 30.000", 0.5]
];

function sanfona(titulo, conteudo, classe = "") {
  return el("details", { class: "sanfona " + classe }, el("summary", {}, titulo), el("div", { class: "sanfona-corpo" }, ...conteudo));
}

function blocoInformacoes() {
  const chances = el("div", { class: "chances" },
    ...FAIXAS_DAILY.map(([faixa, pct]) => el("div", { class: "faixa" },
      el("span", {}, `💰 ${faixa}`),
      el("div", { class: "barra", "aria-hidden": "true" }, el("i", { style: `width:${Math.max(pct, 2)}%` })),
      el("b", {}, pct.toLocaleString("pt-BR") + "%"))));

  const p = texto => el("p", {}, texto);

  return el("div", { class: "info-daily" },
    sanfona("⚠️ Regras importantes", [
      el("ul", {},
        el("li", {}, "Um daily por dia. O dia vira à meia-noite, no horário de Brasília."),
        el("li", {}, "Pegar em dias seguidos aumenta a sua sequência 🔥. Pulou um dia? A sequência recomeça do 1."),
        el("li", {}, "Quem está proibido de usar o bot não consegue resgatar."),
        el("li", {}, "As moedas são suas em todos os servidores onde o bot está."))
    ], "regras"),
    el("h2", { class: "rotulo" }, "CHANCES DA RECOMPENSA"),
    chances,
    el("h2", { class: "rotulo" }, "PERGUNTAS FREQUENTES"),
    sanfona("Como funciona o daily?", [p("Entre com o Discord e clique em “Resgatar daily”. Você ganha uma quantia sorteada de moedas, uma vez por dia.")]),
    sanfona("Como gasto minhas moedas?", [p("Use /loja para comprar itens, /pay para mandar moedas a outra pessoa e /atm para ver o seu saldo.")]),
    sanfona("Como funciona o aviso por DM?", [p("Ao resgatar, o bot liga um aviso: depois das 00:00 você recebe uma DM dizendo que o próximo daily já está disponível. Dá para desligar na própria página.")]),
    sanfona("Preciso de ajuda. Onde falo?", [p("Entre no servidor oficial do bot para tirar dúvidas, sugerir ideias e falar com a gente: "), el("a", { href: LINK_SERVIDOR, target: "_blank", rel: "noopener noreferrer", style: "color:var(--cor);font-weight:700" }, "discord.gg/fHV6nGFFyc")]),
    sanfona("Como apareço no ranking?", [p("O ranking de moedas é global e ordena pelo saldo. Quanto mais moedas, mais alto você fica.")]));
}

async function montarTop() {
  const alvo = document.getElementById("top-daily");

  if (!alvo) return;

  let dados;

  try {
    dados = await chamar("/api/daily/top");
  } catch {
    return;
  }

  if (!dados.top?.length) return;

  alvo.replaceChildren(
    el("h2", { class: "rotulo" }, "TOP DE MOEDAS"),
    ...dados.top.map((u, i) => el("div", { class: "linha-top" + (i === 0 ? " primeiro" : "") },
      el("b", { class: "pos" }, ["🥇", "🥈", "🥉"][i] || `#${i + 1}`),
      u.avatar ? el("img", { src: u.avatar, alt: "", width: 40, height: 40, loading: "lazy" }) : el("div", { class: "sem-icone" }, iniciais(u.nome)),
      el("span", { class: "nome" }, u.nome),
      el("b", { class: "saldo" }, `💰 ${numero(u.saldo)}`))));
}

function tela() {
  clearInterval(relogio);

  if (!logado()) {
    app.replaceChildren(heroi(), el("div", { id: "login-daily" }), blocoInformacoes());
    pilula("espera", "Entre para resgatar", "é rápido, só o Discord");
    telaLogin(document.getElementById("login-daily"), "Autorize o aplicativo para resgatar o seu daily.");
    document.querySelector("#login-daily h1")?.remove();

    return;
  }

  app.replaceChildren(heroi(), el("div", { id: "daily" }), el("div", { id: "top-daily" }), blocoInformacoes());
  montarTop();

  return montarDaily();
}

window.aoSessaoExpirar = tela;

mostrarAnuncios();
tela();
