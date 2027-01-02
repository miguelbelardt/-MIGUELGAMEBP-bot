// =====================================================
// 🖥️ DASHBOARD (servidores e configurações)
// =====================================================

const app = document.getElementById("app");

// ---------- Anúncios do site (só o dono do bot) ----------

async function telaAnuncios() {
  app.replaceChildren(el("p", { class: "legenda" }, "Carregando…"));

  const base = "/api/anuncios";
  let d;

  try {
    d = await chamar(base + "/todos");
  } catch (e) {
    app.replaceChildren(el("div", { class: "aviso erro" }, e.message), el("button", { class: "botao botao-pequeno botao-claro", type: "button", onclick: telaServidores }, "← Voltar"));
    return;
  }

  const NOMES_TIPO = { novidade: "✨ Novidade", aviso: "⚠️ Aviso", evento: "🎉 Evento", info: "ℹ️ Informação" };
  let editando = null; // null = novo, ou o anúncio

  const titulo = el("input", { type: "text", maxlength: "80", "aria-label": "Título" });
  const texto = el("textarea", { rows: "3", maxlength: "500", "aria-label": "Texto" });
  const tipo = el("select", { "aria-label": "Tipo" }, ...d.tipos.map(t => el("option", { value: t }, NOMES_TIPO[t] || t)));
  const link = el("input", { type: "url", placeholder: "https://… (opcional)", maxlength: "300", "aria-label": "Link" });
  const linkTexto = el("input", { type: "text", placeholder: "Saiba mais", maxlength: "30", "aria-label": "Texto do botão" });
  const ativo = el("input", { type: "checkbox", "aria-label": "Anúncio visível" });
  const enviar = el("button", { class: "botao", type: "button" });
  const cancelar = el("button", { class: "botao botao-claro", type: "button" }, "Cancelar edição");
  const lista = el("div", {});

  function preencher(a) {
    editando = a;
    titulo.value = a?.titulo || "";
    texto.value = a?.texto || "";
    tipo.value = a?.tipo || "novidade";
    link.value = a?.link || "";
    linkTexto.value = a?.link_texto || "";
    ativo.checked = a ? a.ativo : true;
    enviar.textContent = a ? "💾 Salvar alterações" : "➕ Publicar anúncio";
    cancelar.hidden = !a;
  }

  async function mandar(metodo, caminho, corpo, ok) {
    try {
      d = await chamar(base + caminho, { method: metodo, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
      aviso(ok);
      return true;
    } catch (e) {
      aviso(e.message, true);
      return false;
    }
  }

  function desenharLista() {
    lista.replaceChildren(...(d.anuncios.length
      ? d.anuncios.map(a => el("div", { class: "cartao-embed anuncio-adm" },
        el("div", { class: "txt" },
          el("b", {}, a.titulo, el("span", { class: "etiqueta" }, NOMES_TIPO[a.tipo] || a.tipo), el("span", { class: "etiqueta" }, a.ativo ? "visível" : "oculto")),
          el("div", { class: "legenda" }, a.texto)),
        el("div", { class: "acoes-cartao" },
          el("button", { class: "botao botao-pequeno botao-claro", type: "button", onclick: () => { preencher(a); titulo.focus(); } }, "✏️ Editar"),
          el("button", {
            class: "botao botao-pequeno botao-claro", type: "button",
            onclick: async () => {
              if (await mandar("PUT", "/" + a.id, { ...a, ativo: !a.ativo }, a.ativo ? "Anúncio ocultado ✓" : "Anúncio visível ✓")) desenharLista();
            }
          }, a.ativo ? "🙈 Ocultar" : "👁️ Mostrar"),
          el("button", {
            class: "botao botao-pequeno perigo", type: "button",
            onclick: async () => {
              if (!confirm(`Excluir o anúncio “${a.titulo}”?`)) return;
              if (await mandar("DELETE", "/" + a.id, null, "Anúncio excluído ✓")) { if (editando?.id === a.id) preencher(null); desenharLista(); }
            }
          }, "🗑️ Excluir"))))
      : [el("p", { class: "legenda" }, "Nenhum anúncio ainda.")]));
  }

  enviar.addEventListener("click", async () => {
    enviar.disabled = true;

    const corpo = { titulo: titulo.value, texto: texto.value, tipo: tipo.value, link: link.value, link_texto: linkTexto.value, ativo: ativo.checked };
    const ok = editando
      ? await mandar("PUT", "/" + editando.id, corpo, "Anúncio salvo ✓")
      : await mandar("POST", "", corpo, "Anúncio publicado ✓");

    enviar.disabled = false;

    if (ok) { preencher(null); desenharLista(); }
  });

  cancelar.addEventListener("click", () => preencher(null));

  preencher(null);
  desenharLista();

  const campo = (rotulo, input) => el("label", { class: "campo" }, el("span", {}, rotulo), input);

  app.replaceChildren(
    el("button", { class: "botao botao-pequeno botao-claro", type: "button", onclick: telaServidores }, "← Voltar"),
    el("h1", {}, "📢 Anúncios do site"),
    el("p", { class: "legenda" }, `Aparecem como faixa no topo da página do Daily. Os ${d.visiveis} mais recentes que estiverem visíveis são mostrados; quem fecha um anúncio não o vê de novo.`),
    el("div", { class: "secao" },
      campo("Título", titulo),
      campo("Texto", texto),
      campo("Tipo", tipo),
      el("div", { class: "grade-campos" }, campo("Link do botão", link), campo("Texto do botão", linkTexto)),
      el("div", { class: "opcao" },
        el("div", { class: "txt" }, el("b", {}, "Visível no site"), el("span", {}, "Desligado, o anúncio fica guardado mas não aparece.")),
        el("label", { class: "interruptor" }, ativo, el("i"))),
      el("div", { class: "acoes" }, enviar, cancelar),
      el("h2", {}, "Seus anúncios"),
      lista)
  );
}

async function telaServidores() {
  app.replaceChildren(el("p", { class: "legenda" }, "Carregando seus servidores…"));

  let eu, lista;

  try {
    [eu, lista] = await Promise.all([chamar("/api/me"), chamar("/api/guilds")]);
  } catch (e) {
    if (logado()) app.replaceChildren(el("div", { class: "aviso erro" }, "Não consegui falar com o bot: " + e.message));
    return;
  }

  const avatar = eu.avatar
    ? `https://cdn.discordapp.com/avatars/${eu.id}/${eu.avatar}.png?size=64`
    : null;

  const sair = el("button", { class: "link", type: "button", onclick: () => { guardar(null); atualizarCabecalho(); tela(); } }, "Sair");

  app.replaceChildren(
    el("div", { class: "usuario" },
      avatar ? el("img", { src: avatar, alt: "" }) : el("div", { class: "sem-icone" }, iniciais(eu.nome)),
      el("span", {}, eu.nome),
      sair
    ),
    ...(() => {
      // Dono vê tudo; pessoas da equipe só veem o que o dono liberou (aba "Equipe").
      const nivel = aba => eu.dono ? 2 : ((eu.equipe && eu.equipe[aba]) || 0);
      const temAreaDono = eu.dono || ["monitor", "servidores", "premium", "erros", "uso", "bloqueios", "economia", "avisos", "transmissao", "console"].some(a => nivel(a) > 0);
      const botoes = [
        ...(nivel("anuncios") > 0 ? [el("button", { class: "botao botao-pequeno botao-claro", type: "button", onclick: telaAnuncios }, "📢 Anúncios do site")] : []),
        ...(temAreaDono ? [el("button", { class: "botao botao-pequeno botao-claro", type: "button", onclick: telaDono }, "🛠️ Área do dono")] : [])
      ];

      return botoes.length ? [el("div", { class: "botoes-linha" }, ...botoes)] : [];
    })(),
    el("h1", {}, "Seus servidores"),
    el("p", { class: "legenda" }, "Servidores onde o bot está e você tem permissão de Administrador ou Gerenciar Servidor.")
  );

  if (!lista.servidores.length) {
    app.append(el("div", { class: "aviso" }, "Nenhum servidor encontrado. Adicione o bot a um servidor seu e volte aqui."));
    return;
  }

  app.append(
    el("div", { class: "servidores" },
      ...lista.servidores.map(s =>
        el("button", { class: "servidor", type: "button", onclick: () => telaServidor(s.id) },
          icone(s.icone, s.nome), el("b", {}, s.nome)))
    )
  );
}

// ---------- tela do servidor: botão de 3 barras + menu de seções ----------

const SECOES = [
  { chave: "geral", emoji: "⚙️", nome: "Geral" },
  { chave: "mensagens", emoji: "👋", nome: "Boas-vindas e saída" },
  { chave: "tickets", emoji: "🎫", nome: "Tickets" },
  { chave: "reactrole", emoji: "🎭", nome: "Reaction Role" },
  { chave: "logs", emoji: "📜", nome: "Logs" },
  { chave: "sorteios", emoji: "🎉", nome: "Sorteios" },
  { chave: "criarcall", emoji: "📞", nome: "Criar Call" },
  { chave: "embeds", emoji: "🧩", nome: "Embeds" },
  { chave: "idiomas", emoji: "🌍", nome: "Mensagens em idiomas" },
  { chave: "rifas", emoji: "🎟️", nome: "Rifas" },
  { chave: "youtube", emoji: "🎬", nome: "YouTube" },
  { chave: "registro", emoji: "📝", nome: "Registro" },
  { chave: "comandos", emoji: "⌨️", nome: "Comandos" },
  { chave: "minecraft", emoji: "⛏️", nome: "Minecraft" },
  { chave: "estatisticas", emoji: "📈", nome: "Estatísticas" },
  { chave: "loja", emoji: "🛍️", nome: "Loja" },
  { chave: "contadores", emoji: "📊", nome: "Contadores" },
  { chave: "automod", emoji: "🛡️", nome: "Automod" },
  { chave: "aniversarios", emoji: "🎂", nome: "Aniversários" },
  { chave: "starboard", emoji: "⭐", nome: "Starboard" },
  { chave: "autorole", emoji: "🤖", nome: "Autorole" },
  { chave: "premium", emoji: "💎", nome: "Premium" }
];

async function telaServidor(id, secaoInicial = "geral") {
  app.replaceChildren(el("p", { class: "legenda" }, "Carregando…"));

  let info;

  try {
    info = await chamar(`/api/guilds/${id}/config`);
  } catch (e) {
    if (logado()) {
      app.replaceChildren(
        el("div", { class: "aviso erro" }, e.message),
        el("button", { class: "link", type: "button", onclick: telaServidores }, "← Voltar")
      );
    }
    return;
  }

  const servidor = info.servidor;
  const conteudo = el("div", { class: "secao" });
  let secaoAtual = secaoInicial;

  const nomeSecao = el("span", { class: "nome-secao" });
  const botaoMenu = el("button", {
    class: "hamburguer", type: "button", "aria-label": "Abrir menu de configurações",
    "aria-expanded": "false", "aria-haspopup": "true"
  }, el("i"), el("i"), el("i"));

  const menu = el("div", { class: "menu-painel", role: "menu", hidden: "" });

  function fecharMenu() {
    menu.hidden = true;
    botaoMenu.setAttribute("aria-expanded", "false");
  }

  function abrirMenu() {
    menu.hidden = false;
    botaoMenu.setAttribute("aria-expanded", "true");
  }

  botaoMenu.addEventListener("click", e => {
    e.stopPropagation();
    if (menu.hidden) abrirMenu(); else fecharMenu();
  });

  menu.addEventListener("click", e => e.stopPropagation());

  const aoClicarFora = () => { if (!document.body.contains(menu)) return; fecharMenu(); };
  const aoTeclar = e => { if (e.key === "Escape") fecharMenu(); };

  // evita acumular ouvintes ao trocar de servidor
  document.removeEventListener("click", telaServidor.fora);
  document.removeEventListener("keydown", telaServidor.tecla);
  telaServidor.fora = aoClicarFora;
  telaServidor.tecla = aoTeclar;
  document.addEventListener("click", aoClicarFora);
  document.addEventListener("keydown", aoTeclar);

  function desenharMenu() {
    menu.replaceChildren(
      ...SECOES.map(s =>
        el("button", {
          class: "item-menu", type: "button", role: "menuitem",
          "aria-current": s.chave === secaoAtual ? "page" : "false",
          onclick: () => { fecharMenu(); abrirSecao(s.chave); }
        }, `${s.emoji} ${s.nome}`))
    );
  }

  async function abrirSecao(chave) {
    secaoAtual = chave;
    const s = SECOES.find(x => x.chave === chave);

    nomeSecao.textContent = `${s.emoji} ${s.nome}`;
    desenharMenu();
    conteudo.replaceChildren(el("p", { class: "legenda" }, "Carregando…"));

    try {
      if (chave === "geral") await secaoGeral(id, info, conteudo);
      else if (chave === "mensagens") await secaoMensagens(id, servidor, conteudo);
      else if (chave === "tickets") await secaoTickets(id, servidor, conteudo);
      else if (chave === "reactrole") await secaoReactRole(id, servidor, conteudo);
      else if (chave === "logs") await secaoLogs(id, conteudo);
      else if (chave === "sorteios") await secaoSorteios(id, conteudo);
      else if (chave === "criarcall") await secaoCriarCall(id, conteudo);
      else if (chave === "embeds") await secaoEmbeds(id, conteudo);
      else if (chave === "idiomas") await secaoIdiomas(id, conteudo);
      else if (chave === "rifas") await secaoRifas(id, conteudo);
      else if (chave === "youtube") await secaoYouTube(id, conteudo);
      else if (chave === "registro") {
        const topo = el("div", {});
        const lista = el("div", {});

        conteudo.replaceChildren(topo, lista);
        await secaoRegistro(id, topo);
        lista.append(blocoRegistrados(id));
      }
      else if (chave === "comandos") await secaoComandos(id, conteudo);
      else if (chave === "minecraft") await secaoMinecraft(id, conteudo);
      else if (chave === "estatisticas") await secaoEstatisticas(id, conteudo);
      else if (chave === "loja") await secaoLoja(id, conteudo);
      else if (chave === "contadores") await secaoContadores(id, conteudo);
      else if (["automod", "aniversarios", "starboard"].includes(chave)) await secaoModulo(id, conteudo, chave);
      else if (chave === "autorole") await secaoAutorole(id, conteudo);
      else await secaoPremium(id, conteudo);
    } catch (e) {
      if (logado()) conteudo.replaceChildren(el("div", { class: "aviso erro" }, e.message));
    }
  }

  app.replaceChildren(
    el("button", { class: "link", type: "button", onclick: telaServidores }, "← Servidores"),
    el("div", { class: "cab-servidor" },
      el("div", { class: "menu-area" }, botaoMenu, menu),
      icone(servidor.icone, servidor.nome),
      el("div", { class: "titulos" }, el("h1", {}, servidor.nome), nomeSecao)
    ),
    conteudo
  );

  abrirSecao(secaoInicial);
}

// ---------- Geral (server-config) ----------

async function secaoGeral(id, cfg, alvo) {
  async function salvar(dados, desfazer) {
    try {
      await chamar(`/api/guilds/${id}/config`, { method: "PUT", body: JSON.stringify(dados) });
      aviso("Salvo ✓");
    } catch (e) {
      desfazer?.();
      aviso(e.message, true);
    }
  }

  const linhas = cfg.opcoes.map(o => {
    const caixa = el("input", { type: "checkbox", "aria-label": o.nome });
    caixa.checked = o.valor;
    caixa.addEventListener("change", () => salvar({ [o.chave]: caixa.checked }, () => { caixa.checked = !caixa.checked; }));

    return el("div", { class: "opcao" },
      el("div", { class: "txt" }, el("b", {}, `${o.emoji} ${o.nome}`), el("span", {}, o.descricao)),
      el("label", { class: "interruptor" }, caixa, el("i"))
    );
  });

  const canais = el("select", { "aria-label": "Canal dos avisos de nível" },
    el("option", { value: "" }, "Onde a pessoa subiu de nível"),
    ...cfg.canais.map(c => el("option", { value: c.id }, "#" + c.nome))
  );
  canais.value = cfg.canal_nivel || "";

  let canalAtual = canais.value;
  canais.addEventListener("change", () => {
    const anterior = canalAtual;
    canalAtual = canais.value;
    salvar({ canal_nivel: canais.value || null }, () => { canais.value = anterior; canalAtual = anterior; });
  });

  const mult = el("select", { "aria-label": "Multiplicador de XP" },
    ...cfg.multiplicadores.map(m => el("option", { value: String(m) }, "x" + String(m).replace(".", ",")))
  );
  mult.value = String(cfg.multiplicador_xp);
  if (!cfg.premium) mult.disabled = true;

  let multAtual = mult.value;
  mult.addEventListener("change", () => {
    const anterior = multAtual;
    multAtual = mult.value;
    salvar({ multiplicador_xp: Number(mult.value) }, () => { mult.value = anterior; multAtual = anterior; });
  });

  // canal onde chegam os avisos do dono do bot (se vazio, o bot escolhe um)
  const avisosCanal = el("select", { "aria-label": "Canal dos avisos do bot" },
    el("option", { value: "" }, "Automático (canal de sistema ou o primeiro disponível)"),
    ...cfg.canais.map(c => el("option", { value: c.id }, "#" + c.nome))
  );
  const linhaAvisos = el("div", { class: "opcao" },
    el("div", { class: "txt" }, el("b", {}, "📢 Canal dos avisos do bot"), el("span", {}, "Onde o bot manda novidades e avisos importantes. Só 1 canal, sem marcar ninguém.")),
    avisosCanal
  );

  chamar(`/api/guilds/${id}/avisos`).then(d => {
    avisosCanal.value = d.canal || "";
    let atual = avisosCanal.value;

    avisosCanal.addEventListener("change", async () => {
      const anterior = atual;
      atual = avisosCanal.value;

      try {
        await chamar(`/api/guilds/${id}/avisos`, { method: "PUT", body: JSON.stringify({ canal: avisosCanal.value || null }) });
        aviso("Salvo ✓");
      } catch (e) {
        avisosCanal.value = anterior;
        atual = anterior;
        aviso(e.message, true);
      }
    });
  }).catch(() => linhaAvisos.remove());

  const botaoCargo = (texto, campo, ok) => {
    const b = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, texto);

    b.addEventListener("click", async () => {
      b.disabled = true;

      try {
        await chamar(`/api/guilds/${id}/cargo-bot/redefinir`, { method: "POST", body: JSON.stringify({ campo }) });
        aviso(ok);
      } catch (e) {
        aviso(e.message, true);
      } finally {
        b.disabled = false;
      }
    });

    return b;
  };

  const linhaCor = el("div", { class: "opcao" },
    el("div", { class: "txt" }, el("b", {}, "🎨 Cargo do bot"), el("span", {}, "O bot pinta o cargo dele de roxo só quando entra no servidor e nunca mais muda sozinho. Você pode trocar a cor e o nome nas configurações do Discord; estes botões voltam para o roxo padrão e para o nome original do bot.")),
    el("div", { class: "botoes-linha" },
      botaoCargo("🎨 Redefinir cor", "cor", "Cor do cargo do bot redefinida ✓"),
      botaoCargo("🏷️ Redefinir nome", "nome", "Nome do cargo do bot redefinido ✓"))
  );

  // prefixo do servidor (Premium)
  const prefixoCampo = el("input", { type: "text", maxlength: "3", placeholder: "'", "aria-label": "Prefixo do servidor", style: "width:5em;text-align:center" });
  const prefixoSalvar = el("button", { class: "botao botao-pequeno", type: "button" }, "Salvar");
  const prefixoTexto = el("span", {}, "Carregando…");
  const linhaPrefixo = el("div", { class: "opcao" },
    el("div", { class: "txt" }, el("b", {}, "⌨️ Prefixo do servidor 💎"), prefixoTexto),
    el("div", { class: "botoes-linha" }, prefixoCampo, prefixoSalvar)
  );

  function desenharPrefixo(p) {
    prefixoCampo.value = p.salvo || "";
    prefixoCampo.placeholder = p.padrao;
    prefixoCampo.disabled = !p.premium;
    prefixoSalvar.disabled = !p.premium;
    prefixoTexto.textContent = p.premium
      ? `Prefixo atual: ${p.efetivo}  (1 a 3 caracteres; deixe vazio para voltar ao ${p.padrao}). Os comandos com prefixo passam a usar este.`
      : `Só para servidores com Premium (aba 💎 Premium). Hoje vale o prefixo padrão ${p.padrao}.`;
  }

  chamar(`/api/guilds/${id}/prefixo`).then(desenharPrefixo).catch(() => linhaPrefixo.remove());

  prefixoSalvar.addEventListener("click", async () => {
    prefixoSalvar.disabled = true;

    try {
      desenharPrefixo(await chamar(`/api/guilds/${id}/prefixo`, { method: "PUT", body: JSON.stringify({ prefixo: prefixoCampo.value.trim() }) }));
      aviso("Prefixo salvo ✓");
    } catch (e) {
      aviso(e.message, true);
      prefixoSalvar.disabled = false;
    }
  });

  alvo.replaceChildren(
    el("p", { class: "legenda" }, "As mudanças são salvas na hora e valem só para este servidor."),
    ...linhas,
    linhaAvisos,
    linhaPrefixo,
    linhaCor,
    el("div", { class: "opcao" },
      el("div", { class: "txt" }, el("b", {}, "📣 Canal dos avisos de nível"), el("span", {}, "Onde o bot avisa quando alguém sobe de nível.")),
      canais),
    el("div", { class: "opcao" },
      el("div", { class: "txt" }, el("b", {}, "✨ Multiplicador de XP"), el("span", {}, "Vale para o XP ganho conversando aqui.")),
      mult)
  );
}

// ---------- Boas-vindas e saída ----------

const EXEMPLOS = {
  "{user}": "@Membro", "{username}": "membro", "{userid}": "123456789012345678",
  "{members}": "128", "{inviter}": "@Convidador", "{invites}": "5"
};

function textoExemplo(texto, nomeServidor) {
  return String(texto).replace(/\{[a-z]+\}/gi, v => {
    const k = v.toLowerCase();
    if (k === "{server}") return nomeServidor;
    return EXEMPLOS[k] ?? v;
  });
}

async function secaoMensagens(id, servidor, alvo) {
  let tipo = "entrada";

  const abas = el("div", { class: "abas-msg", role: "tablist" });
  const corpo = el("div", {});
  const cartaoCaixa = el("div", {});

  function desenharAbas() {
    abas.replaceChildren(
      ...[["entrada", "🎉 Entrada"], ["saida", "👋 Saída"]].map(([t, nome]) =>
        el("button", {
          class: "aba", type: "button", role: "tab", "aria-selected": String(t === tipo),
          onclick: () => { tipo = t; desenharAbas(); carregar(); }
        }, nome))
    );
  }

  async function carregar() {
    cartaoImagem(id, tipo, cartaoCaixa).catch(() => cartaoCaixa.replaceChildren());
    corpo.replaceChildren(el("p", { class: "legenda" }, "Carregando…"));

    try {
      const dados = await chamar(`/api/guilds/${id}/mensagens/${tipo}`);
      formularioMensagem(id, tipo, servidor, dados, corpo);
    } catch (e) {
      if (logado()) corpo.replaceChildren(el("div", { class: "aviso erro" }, e.message));
    }
  }

  alvo.replaceChildren(
    el("p", { class: "legenda" }, "A mesma configuração do /join e do /leave, agora aqui no site."),
    abas, corpo, cartaoCaixa
  );

  desenharAbas();
  await carregar();
}

// Cartão de imagem anexado à mensagem de entrada/saída
async function cartaoImagem(id, tipo, alvo) {
  const base = `/api/guilds/${id}/cartao/${tipo}`;
  const d = await chamar(base);

  if (!d.canvas) {
    alvo.replaceChildren(el("div", { class: "aviso" }, "🖼️ Cartão de imagem indisponível: o bot está sem a biblioteca @napi-rs/canvas."));
    return;
  }

  const ativo = el("input", { type: "checkbox", "aria-label": "Cartão ligado" });
  ativo.checked = d.ativo;
  const titulo = el("input", { type: "text", maxlength: "40" }); titulo.value = d.titulo;
  const sub = el("input", { type: "text", maxlength: "80" }); sub.value = d.subtitulo;
  const cor = el("input", { type: "color" }); cor.value = d.cor;
  const fundo = el("input", { type: "url", placeholder: "https://…/imagem.png (opcional)" }); fundo.value = d.fundo;
  const previa = el("img", { class: "cartao-previa", alt: "Prévia do cartão" });
  const salvar = el("button", { class: "botao", type: "button" }, "💾 Salvar cartão");
  const ver = el("button", { class: "botao botao-claro", type: "button" }, "👁️ Ver prévia (usa o que está salvo)");
  const rot = (nome, input, dica) => el("label", { class: "campo" }, el("b", {}, nome), input, dica ? el("span", {}, dica) : "");

  async function carregarPrevia() {
    ver.disabled = true;
    try {
      const r = await fetch(API + base + "/previa", { headers: { Authorization: "Bearer " + lerToken() } });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || "Não consegui gerar a prévia.");
      previa.src = URL.createObjectURL(await r.blob());
    } catch (e) { aviso(e.message, true); }
    ver.disabled = false;
  }

  salvar.addEventListener("click", async () => {
    salvar.disabled = true;
    try {
      await chamar(base, { method: "PUT", body: JSON.stringify({ ativo: ativo.checked, titulo: titulo.value, subtitulo: sub.value, cor: cor.value, fundo: fundo.value }) });
      aviso("Cartão salvo ✓");
      await carregarPrevia();
    } catch (e) { aviso(e.message, true); }
    salvar.disabled = false;
  });

  ver.addEventListener("click", carregarPrevia);

  alvo.replaceChildren(el("div", { class: "cartao-embed bloco" },
    el("b", {}, "🖼️ Cartão de imagem"),
    el("p", { class: "legenda" }, "Uma imagem com a sua foto e nome, enviada junto da mensagem. Ela substitui a imagem grande do embed."),
    el("div", { class: "opcao" },
      el("div", { class: "txt" }, el("b", {}, "Enviar cartão"), el("span", {}, "Liga ou desliga o cartão nesta mensagem.")),
      el("label", { class: "interruptor" }, ativo, el("i"))),
    rot("Título", titulo, "Pode usar {username}, {server} e {members}."),
    rot("Frase embaixo do nome", sub, "Ex.: Você é o membro #{members}"),
    rot("Cor de destaque", cor),
    rot("Imagem de fundo", fundo, "Só links https de PNG/JPG até 5 MB. Deixe vazio para o fundo padrão."),
    previa,
    el("div", { class: "acoes-cartao" }, salvar, ver)));
}

function formularioMensagem(id, tipo, servidor, d, alvo) {
  let ultimoCampo = null;
  const campos = {};

  function interruptor(chave, titulo, desc) {
    const caixa = el("input", { type: "checkbox", "aria-label": titulo });
    caixa.checked = !!d[chave];
    campos[chave] = { ler: () => caixa.checked };
    caixa.addEventListener("change", atualizarPreview);

    return el("div", { class: "opcao" },
      el("div", { class: "txt" }, el("b", {}, titulo), desc ? el("span", {}, desc) : ""),
      el("label", { class: "interruptor" }, caixa, el("i")));
  }

  function texto(chave, titulo, { multilinha = false, max = 256, dica = "" } = {}) {
    const campo = multilinha
      ? el("textarea", { rows: "4", maxlength: String(max) })
      : el("input", { type: "text", maxlength: String(max) });
    campo.value = d[chave] ?? "";
    campo.addEventListener("focus", () => { ultimoCampo = campo; });
    campo.addEventListener("input", atualizarPreview);
    campos[chave] = { ler: () => campo.value };

    return el("label", { class: "campo" }, el("b", {}, titulo), campo, dica ? el("span", {}, dica) : "");
  }

  const canal = el("select", { "aria-label": "Canal" },
    el("option", { value: "" }, "— escolha um canal —"),
    ...d.canais.map(c => el("option", { value: c.id }, "#" + c.nome)));
  canal.value = d.canal_id || "";
  campos.canal_id = { ler: () => canal.value || null };

  const cor = el("input", { type: "color", "aria-label": "Cor do embed" });
  cor.value = (d.embed_cor || "#5865F2").toLowerCase();
  cor.addEventListener("input", atualizarPreview);
  campos.embed_cor = { ler: () => cor.value.toUpperCase() };

  const previa = el("div", { class: "previa" });

  function atualizarPreview() {
    const v = k => campos[k].ler();
    const t = s => textoExemplo(s, servidor.nome);
    const partes = [];

    if (v("content").trim()) partes.push(el("p", { class: "previa-texto" }, t(v("content"))));

    if (v("embed_habilitado")) {
      const emb = el("div", { class: "previa-embed" });
      emb.style.borderLeftColor = v("embed_cor");

      if (v("autor_habilitado") && v("autor_nome").trim()) emb.append(el("div", { class: "previa-autor" }, t(v("autor_nome"))));
      if (v("embed_titulo").trim()) emb.append(el("b", {}, t(v("embed_titulo"))));
      if (v("embed_descricao").trim()) emb.append(el("p", {}, t(v("embed_descricao"))));
      if (v("footer_habilitado") && v("footer_texto").trim()) {
        emb.append(el("small", {}, t(v("footer_texto")) + (v("timestamp") ? " • agora" : "")));
      }

      partes.push(emb);
    }

    previa.replaceChildren(el("small", { class: "legenda" }, "Prévia (com dados de exemplo)"), ...partes);
  }

  const botaoSalvar = el("button", { class: "botao", type: "button" }, "💾 Salvar");

  botaoSalvar.addEventListener("click", async () => {
    const corpo = {};
    for (const [k, c] of Object.entries(campos)) corpo[k] = c.ler();

    botaoSalvar.disabled = true;

    try {
      await chamar(`/api/guilds/${id}/mensagens/${tipo}`, { method: "PUT", body: JSON.stringify(corpo) });
      aviso("Salvo ✓");
    } catch (e) {
      aviso(e.message, true);
    } finally {
      botaoSalvar.disabled = false;
    }
  });

  const variaveis = el("div", { class: "variaveis" },
    el("b", {}, "Variáveis (clique para inserir no campo selecionado)"),
    el("div", { class: "chips" },
      ...d.variaveis.map(([nome, desc]) =>
        el("button", {
          class: "chip", type: "button", title: desc,
          onclick: () => {
            if (!ultimoCampo) { aviso("Clique antes em um campo de texto.", true); return; }
            const c = ultimoCampo;
            const ini = c.selectionStart ?? c.value.length;
            const fim = c.selectionEnd ?? c.value.length;
            if (c.value.length - (fim - ini) + nome.length > Number(c.getAttribute("maxlength") || 1e9)) return;
            c.value = c.value.slice(0, ini) + nome + c.value.slice(fim);
            c.focus();
            c.setSelectionRange(ini + nome.length, ini + nome.length);
            atualizarPreview();
          }
        }, nome))),
    el("ul", {}, ...d.variaveis.map(([nome, desc]) => el("li", {}, el("code", {}, nome), " — " + desc))));

  alvo.replaceChildren(
    interruptor("habilitado", tipo === "entrada" ? "Ativar mensagem de boas-vindas" : "Ativar mensagem de saída"),
    el("div", { class: "opcao" },
      el("div", { class: "txt" }, el("b", {}, "📣 Canal"), el("span", {}, "Onde a mensagem será enviada.")), canal),
    el("h2", {}, "Mensagem"),
    texto("content", "Texto fora do embed", { multilinha: true, max: 2000 }),
    interruptor("embed_habilitado", "Usar embed"),
    el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "🎨 Cor do embed")), cor),
    texto("embed_titulo", "Título", { max: 256 }),
    texto("embed_descricao", "Descrição", { multilinha: true, max: 4000 }),
    interruptor("autor_habilitado", "Mostrar autor"),
    texto("autor_nome", "Nome do autor", { max: 256 }),
    texto("autor_icone", "Ícone do autor", { max: 500, dica: "Vazio, uma variável como {avatar} ou um link." }),
    texto("thumbnail", "Miniatura", { max: 500, dica: "Vazio, uma variável como {avatar} ou um link." }),
    texto("imagem", "Imagem grande", { max: 500, dica: "Vazio, uma variável como {banner} ou um link." }),
    interruptor("footer_habilitado", "Mostrar rodapé"),
    texto("footer_texto", "Texto do rodapé", { max: 2048 }),
    texto("footer_icone", "Ícone do rodapé", { max: 500 }),
    interruptor("timestamp", "Mostrar data e hora"),
    variaveis,
    previa,
    el("div", { class: "acoes" }, botaoSalvar)
  );

  atualizarPreview();
}


// ---------- Tickets ----------

const ESTILOS_BOTAO = [["Primary", "Azul"], ["Secondary", "Cinza"], ["Success", "Verde"], ["Danger", "Vermelho"]];

// desliga o botão quando a condição é verdadeira
function semAtributo(botao, desligar) {
  botao.disabled = !!desligar;
  return botao;
}

async function secaoTickets(id, servidor, alvo) {
  let dados = await chamar(`/api/guilds/${id}/tickets`);
  let aba = "config";
  let editando = null; // null = lista, "novo" ou id do modelo

  const base = `/api/guilds/${id}/tickets`;

  // manda para o bot e redesenha com o estado novo
  async function enviar(metodo, caminho, corpo, ok = "Salvo ✓") {
    try {
      dados = await chamar(base + caminho, { method: metodo, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
      aviso(ok);
      return true;
    } catch (e) {
      aviso(e.message, true);
      return false;
    }
  }

  const abas = el("div", { class: "abas-msg", role: "tablist" });
  const corpo = el("div", {});

  function desenhar() {
    abas.replaceChildren(
      ...[["config", "⚙️ Configuração"], ["modelos", "🧩 Modelos"]].map(([k, nome]) =>
        el("button", {
          class: "aba", type: "button", role: "tab", "aria-selected": String(k === aba),
          onclick: () => { aba = k; editando = null; desenhar(); }
        }, nome))
    );

    if (aba === "config") abaConfig();
    else if (editando) abaEditor();
    else abaLista();
  }

  function seletor(opcoes, valor, vazio) {
    const sel = el("select", {}, el("option", { value: "" }, vazio), ...opcoes.map(o => el("option", { value: o.id }, o.nome)));
    sel.value = valor || "";
    return sel;
  }

  function linhaSelect(titulo, desc, sel, chave, valorDe = v => v || null) {
    let atual = sel.value;

    sel.addEventListener("change", async () => {
      const anterior = atual;
      atual = sel.value;
      const ok = await enviar("PUT", "", { [chave]: valorDe(sel.value) });

      if (!ok) { sel.value = anterior; atual = anterior; }
      else desenhar();
    });

    return el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, titulo), el("span", {}, desc)), sel);
  }

  function linhaInterruptor(titulo, desc, chave) {
    const caixa = el("input", { type: "checkbox", "aria-label": titulo });
    caixa.checked = !!dados.config[chave];

    caixa.addEventListener("change", async () => {
      const valor = caixa.checked;
      const ok = await enviar("PUT", "", { [chave]: valor });

      if (!ok) caixa.checked = !valor;
    });

    return el("div", { class: "opcao" },
      el("div", { class: "txt" }, el("b", {}, titulo), el("span", {}, desc)),
      el("label", { class: "interruptor" }, caixa, el("i")));
  }

  function linhaResetContador(c) {
    const botao = el("button", { class: "botao botao-pequeno perigo", type: "button" }, "🔄 Resetar");

    botao.addEventListener("click", async () => {
      if (!confirm("Resetar a numeração? O próximo ticket será o nº 1. Os tickets que já existem não mudam.")) return;

      botao.disabled = true;
      await enviar("POST", "/resetar-contador", null, "Numeração resetada ✓ — o próximo ticket será o nº 1");
      desenhar();
    });

    return el("div", { class: "opcao" },
      el("div", { class: "txt" },
        el("b", {}, "🔄 Resetar o número dos tickets"),
        el("span", {}, c.contador_tickets ? `Último número usado: ${c.contador_tickets}. Ao resetar, o próximo ticket volta a ser o nº 1.` : "A numeração está no começo: o próximo ticket será o nº 1.")),
      botao);
  }

  function abaConfig() {
    const c = dados.config;
    const pronto = c.modelo_id && c.canal_painel_id && c.categoria_id;

    const limite = el("select", { "aria-label": "Tickets por pessoa" },
      ...[1, 2, 3, 4, 5].map(n => el("option", { value: String(n) }, `${n} ticket${n > 1 ? "s" : ""}`)));
    limite.value = String(c.limite_tickets);

    const estiloPainel = el("select", { "aria-label": "Estilo do painel" },
      el("option", { value: "embed" }, "Embed (clássico)"),
      el("option", { value: "v2" }, "Componentes V2 (cartão)"));
    estiloPainel.value = c.estilo_painel === "v2" ? "v2" : "embed";

    const botaoPublicar = el("button", { class: "botao", type: "button" },
      c.publicado ? "📤 Atualizar painel no canal" : "📤 Publicar painel no canal");

    botaoPublicar.disabled = !pronto;

    botaoPublicar.addEventListener("click", async () => {
      botaoPublicar.disabled = true;
      await enviar("POST", "/publicar", null, "Painel enviado ✓");
      desenhar();
    });

    corpo.replaceChildren(
      el("div", { class: "aviso" + (c.publicado ? "" : " erro") },
        c.publicado ? "✅ O painel está publicado no canal escolhido."
          : pronto ? "O painel ainda não foi enviado. Clique em publicar."
            : "Escolha o modelo, o canal e a categoria para poder publicar o painel."),
      el("h2", {}, "Painel"),
      linhaSelect("🧩 Modelo do painel", "Qual modelo aparece no painel (crie na aba Modelos).", seletor(dados.modelos.map(m => ({ id: m.id, nome: m.nome })), c.modelo_id, "— escolha um modelo —"), "modelo_id"),
      linhaSelect("📢 Canal do painel", "Se trocar, o painel antigo é apagado.", seletor(dados.canais.map(x => ({ id: x.id, nome: "#" + x.nome })), c.canal_painel_id, "— escolha um canal —"), "canal_painel_id"),
      linhaSelect("📁 Categoria dos tickets", "Onde os canais dos tickets são criados.", seletor(dados.categorias, c.categoria_id, "— escolha uma categoria —"), "categoria_id"),
      linhaSelect("🎨 Estilo do painel", "Ao trocar, clique em “Atualizar painel”: o painel antigo é apagado e um novo é enviado no formato escolhido.", estiloPainel, "estilo_painel"),
      linhaSelect("👥 Cargo mencionado", "Cargo avisado quando um ticket abre (opcional).", seletor(dados.cargos.map(x => ({ id: x.id, nome: "@" + x.nome })), c.cargo_mencao_id, "Nenhum"), "cargo_mencao_id"),
      linhaInterruptor("🔢 Número no nome do canal", "Ex.: ticket-0012.", "contador_nome"),
      linhaResetContador(c),
      el("div", { class: "acoes" }, botaoPublicar),
      el("h2", {}, "Extras"),
      linhaSelect("👤 Tickets por pessoa", "Quantos tickets abertos cada pessoa pode ter.", limite, "limite_tickets", v => Number(v)),
      linhaSelect("📁 Canal de transcrições", "Recebe aviso de abertura, fechamento e a transcrição.", seletor(dados.canais.map(x => ({ id: x.id, nome: "#" + x.nome })), c.canal_transcricao_id, "Nenhum"), "canal_transcricao_id"),
      linhaInterruptor("📩 Transcrição na DM do dono", "Envia a transcrição para quem abriu o ticket.", "dm_transcricao"),
      linhaInterruptor("⭐ Avaliação do atendimento", "Pede uma nota ao fechar.", "avaliacao"),
      linhaInterruptor("📝 Pedir motivo ao fechar", "Pergunta o motivo antes de fechar.", "pedir_motivo_fechar")
    );
  }

  function abaLista() {
    const ativo = dados.config.modelo_id;

    corpo.replaceChildren(
      el("p", { class: "legenda" }, `Modelos de painel (${dados.modelos.length}/${dados.maxModelos}).`),
      ...dados.modelos.map(m =>
        el("div", { class: "opcao" },
          el("div", { class: "txt" }, el("b", {}, (m.id === ativo ? "✅ " : "🧩 ") + m.nome), el("span", {}, m.id === ativo ? "Em uso no painel" : (m.titulo || "Sem título"))),
          el("div", { class: "botoes-linha" },
            el("button", { class: "botao botao-pequeno", type: "button", onclick: () => { editando = m.id; desenhar(); } }, "Editar"),
            semAtributo(el("button", {
              class: "botao botao-pequeno perigo", type: "button",
              onclick: async () => {
                if (!confirm(`Apagar o modelo "${m.nome}"?`)) return;
                if (await enviar("DELETE", `/modelos/${m.id}`, null, "Modelo apagado ✓")) desenhar();
              }
            }, "Apagar"), m.id === ativo)))),
      el("div", { class: "acoes" },
        semAtributo(el("button", {
          class: "botao", type: "button",
          onclick: () => { editando = "novo"; desenhar(); }
        }, "➕ Novo modelo"), dados.modelos.length >= dados.maxModelos))
    );
  }

  function abaEditor() {
    const novo = editando === "novo";
    const m = novo
      ? { nome: "", autor_nome: "", autor_icone: "", autor_url: "", titulo: "🎫 Abra um Ticket", titulo_url: "", descricao: "Clique no botão abaixo para abrir um ticket.", cor: "#5865F2", imagem: "", thumbnail: "", rodape: "", rodape_icone: "", botao_texto: "Fazer Ticket", botao_emoji: "", botao_estilo: "Primary", mostrar_horario: false, campos: [] }
      : dados.modelos.find(x => x.id === editando);

    if (!m) { editando = null; desenhar(); return; }

    const campos = {};

    function texto(chave, titulo, { multilinha = false, max = 256, dica = "" } = {}) {
      const campo = multilinha ? el("textarea", { rows: "4", maxlength: String(max) }) : el("input", { type: "text", maxlength: String(max) });
      campo.value = m[chave] ?? "";
      campo.addEventListener("input", previa);
      campos[chave] = () => campo.value;
      return el("label", { class: "campo" }, el("b", {}, titulo), campo, dica ? el("span", {}, dica) : "");
    }

    function interruptor(chave, titulo) {
      const caixa = el("input", { type: "checkbox", "aria-label": titulo });
      caixa.checked = !!m[chave];
      caixa.addEventListener("change", previa);
      campos[chave] = () => caixa.checked;
      return el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, titulo)), el("label", { class: "interruptor" }, caixa, el("i")));
    }

    const cor = el("input", { type: "color", "aria-label": "Cor do embed" });
    cor.value = m.cor.toLowerCase();
    cor.addEventListener("input", previa);
    campos.cor = () => cor.value.toUpperCase();

    const estilo = el("select", { "aria-label": "Cor do botão" }, ...ESTILOS_BOTAO.map(([v, n]) => el("option", { value: v }, n)));
    estilo.value = m.botao_estilo;
    campos.botao_estilo = () => estilo.value;

    // campos do embed (nome | valor | lado a lado)
    const listaCampos = el("div", { class: "lista-campos" });
    const linhasCampos = [];

    function novaLinha(c = { nome: "", valor: "", inline: false }) {
      const nome = el("input", { type: "text", maxlength: "256", placeholder: "Nome" });
      const valor = el("input", { type: "text", maxlength: "1024", placeholder: "Valor" });
      const lado = el("input", { type: "checkbox", "aria-label": "Lado a lado" });
      nome.value = c.nome; valor.value = c.valor; lado.checked = !!c.inline;
      nome.addEventListener("input", previa); valor.addEventListener("input", previa);

      const linha = el("div", { class: "linha-campo" }, nome, valor,
        el("label", { class: "lado" }, lado, " lado a lado"),
        el("button", { class: "botao botao-pequeno perigo", type: "button", "aria-label": "Remover campo", onclick: () => { linhasCampos.splice(linhasCampos.indexOf(item), 1); linha.remove(); previa(); } }, "✕"));
      const item = { ler: () => ({ nome: nome.value, valor: valor.value, inline: lado.checked }) };

      linhasCampos.push(item);
      listaCampos.append(linha);
    }

    m.campos.forEach(novaLinha);
    campos.campos = () => linhasCampos.map(i => i.ler());

    const botaoCampo = el("button", { class: "botao botao-pequeno", type: "button", onclick: () => {
      if (linhasCampos.length >= dados.maxCampos) { aviso(`No máximo ${dados.maxCampos} campos.`, true); return; }
      novaLinha(); previa();
    } }, "➕ Adicionar campo");

    const pre = el("div", { class: "previa" });

    function previa() {
      const v = k => campos[k]();
      const emb = el("div", { class: "previa-embed" });
      emb.style.borderLeftColor = v("cor");

      if (v("autor_nome").trim()) emb.append(el("div", { class: "previa-autor" }, v("autor_nome")));
      if (v("titulo").trim()) emb.append(el("b", {}, v("titulo")));
      if (v("descricao").trim()) emb.append(el("p", {}, v("descricao")));
      for (const c of v("campos")) if (c.nome.trim() && c.valor.trim()) emb.append(el("p", {}, el("b", {}, c.nome), "\n" + c.valor));
      if (v("rodape").trim() || v("mostrar_horario")) emb.append(el("small", {}, [v("rodape").trim(), v("mostrar_horario") ? "agora" : ""].filter(Boolean).join(" • ")));

      pre.replaceChildren(el("small", { class: "legenda" }, "Prévia"), emb,
        el("div", {}, el("span", { class: "previa-botao " + v("botao_estilo").toLowerCase() }, `${v("botao_emoji") ? v("botao_emoji") + " " : ""}${v("botao_texto") || "Fazer Ticket"}`)));
    }

    const salvar = el("button", { class: "botao", type: "button" }, novo ? "➕ Criar modelo" : "💾 Salvar");

    salvar.addEventListener("click", async () => {
      const dadosForm = {};
      for (const [k, f] of Object.entries(campos)) dadosForm[k] = f();

      salvar.disabled = true;

      const ok = novo
        ? await enviar("POST", "/modelos", dadosForm, "Modelo criado ✓")
        : await enviar("PUT", `/modelos/${editando}`, dadosForm, dadosForm && dados.config.modelo_id === editando ? "Salvo e painel atualizado ✓" : "Salvo ✓");

      salvar.disabled = false;

      if (ok) { editando = null; desenhar(); }
    });

    corpo.replaceChildren(
      el("button", { class: "link", type: "button", onclick: () => { editando = null; desenhar(); } }, "← Modelos"),
      el("h2", {}, novo ? "Novo modelo" : "Editar modelo"),
      texto("nome", "Nome do modelo (só para você)", { max: 100 }),
      texto("autor_nome", "Autor"),
      texto("autor_icone", "Ícone do autor (link)", { max: 1000 }),
      texto("autor_url", "Link do autor", { max: 1000 }),
      texto("titulo", "Título"),
      texto("titulo_url", "Link do título", { max: 1000 }),
      texto("descricao", "Descrição", { multilinha: true, max: 4000 }),
      el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "🎨 Cor do embed")), cor),
      texto("imagem", "Imagem grande (link)", { max: 1000 }),
      texto("thumbnail", "Miniatura (link)", { max: 1000 }),
      texto("rodape", "Rodapé", { max: 2048 }),
      texto("rodape_icone", "Ícone do rodapé (link)", { max: 1000 }),
      interruptor("mostrar_horario", "Mostrar data e hora"),
      el("h2", {}, "Campos"),
      listaCampos, botaoCampo,
      el("h2", {}, "Botão"),
      texto("botao_texto", "Texto do botão", { max: 80 }),
      texto("botao_emoji", "Emoji do botão", { max: 100, dica: "Um emoji normal ou um personalizado como <:nome:123456789012345678>." }),
      el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "Cor do botão")), estilo),
      pre,
      el("div", { class: "acoes" }, salvar)
    );

    estilo.addEventListener("change", previa);
    previa();
  }

  alvo.replaceChildren(
    el("p", { class: "legenda" }, "O mesmo sistema do /ticket, agora aqui no site."),
    abas, corpo
  );

  desenhar();
}


// ---------- Reaction Role ----------

async function secaoReactRole(id, servidor, alvo) {
  const base = `/api/guilds/${id}/reactroles`;
  let dados = await chamar(base);
  let editando = null; // null = lista | "novo" | id da configuração

  async function enviar(metodo, caminho, corpo, ok) {
    try {
      dados = await chamar(base + caminho, { method: metodo, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });

      const avisos = dados.resultado?.avisos || [];

      if (avisos.length) aviso(avisos[0], true);
      else aviso(ok);

      return true;
    } catch (e) {
      aviso(e.message, true);
      return false;
    }
  }

  const nomeCargo = cid => dados.cargos.find(c => c.id === cid)?.nome || "cargo apagado";
  const nomeCanal = cid => dados.canais.find(c => c.id === cid)?.nome || "canal desconhecido";

  function lista() {
    alvo.replaceChildren(
      el("p", { class: "legenda" }, "Mensagens em que quem reage ganha um cargo. É o mesmo sistema do /reactrole."),
      ...(dados.lista.length ? [] : [el("div", { class: "aviso" }, "Nenhuma mensagem de Reaction Role ainda.")]),
      ...dados.lista.map(c => {
        const resumo = c.somente_reacoes ? "Mensagem já existente no servidor"
          : (c.embed_titulo || c.content || "Sem título").slice(0, 60);

        return el("div", { class: "opcao rr-item" },
          el("div", { class: "txt" },
            el("b", {}, `${c.habilitado ? "🎭" : "⏸️"} ${resumo}`),
            el("span", {}, `#${nomeCanal(c.canal_id)} • ` + c.cargos.map(x => `${x.emoji.includes(":") ? "⭐" : x.emoji} ${nomeCargo(x.cargo_id)}`).join(" • ")),
            el("a", { href: `https://discord.com/channels/${id}/${c.canal_id}/${c.mensagem_id}`, target: "_blank", rel: "noopener noreferrer" }, "Abrir mensagem no Discord")),
          el("div", { class: "botoes-linha" },
            el("button", { class: "botao botao-pequeno", type: "button", onclick: () => { editando = c.id; editor(); } }, "Editar"),
            el("button", {
              class: "botao botao-pequeno perigo", type: "button",
              onclick: async () => {
                if (!confirm(c.somente_reacoes
                  ? "Remover esta configuração? A mensagem NÃO será apagada, só as reações do bot."
                  : "Apagar a mensagem no Discord e esta configuração?")) return;
                if (await enviar("DELETE", `/${c.id}`, null, "Apagado ✓")) lista();
              }
            }, "Apagar")));
      }),
      el("div", { class: "acoes" }, el("button", { class: "botao", type: "button", onclick: () => { editando = "novo"; editor(); } }, "➕ Nova mensagem"))
    );
  }

  function editor() {
    const novo = editando === "novo";
    const c = novo
      ? { modo: "nova", canal_id: "", mensagem_id: "", somente_reacoes: false, habilitado: true, content: "", embed_habilitado: true, embed_titulo: "🎭 Escolha seus cargos", embed_url: "", embed_descricao: "Reaja para receber o cargo.", embed_cor: "#5865F2", embed_autor_nome: "", embed_autor_icone: "", imagem: "", thumbnail: "", footer_habilitado: false, footer_texto: "", footer_icone: "", embed_timestamp: false, embed_campos: [], cargos: [] }
      : { ...dados.lista.find(x => x.id === editando) };

    if (!c.id && !novo) { editando = null; lista(); return; }

    const campos = {};
    const modo = el("select", { "aria-label": "Tipo de mensagem" },
      el("option", { value: "nova" }, "Criar uma mensagem nova"),
      el("option", { value: "existente" }, "Usar uma mensagem que já existe"));
    modo.value = c.somente_reacoes ? "existente" : "nova";

    const canal = el("select", { "aria-label": "Canal" }, el("option", { value: "" }, "— escolha um canal —"),
      ...dados.canais.map(x => el("option", { value: x.id }, "#" + x.nome)));
    canal.value = c.canal_id || "";
    if (!novo) canal.disabled = true;

    const idMsg = el("input", { type: "text", inputmode: "numeric", placeholder: "ID da mensagem", maxlength: "20" });
    idMsg.value = c.mensagem_id || "";
    if (!novo) idMsg.disabled = true;

    const blocoMsg = el("div", {});
    const caixaExistente = el("div", {});

    function texto(chave, titulo, { multilinha = false, max = 256, dica = "" } = {}) {
      const campo = multilinha ? el("textarea", { rows: "4", maxlength: String(max) }) : el("input", { type: "text", maxlength: String(max) });
      campo.value = c[chave] ?? "";
      campo.addEventListener("input", previa);
      campos[chave] = () => campo.value;
      return el("label", { class: "campo" }, el("b", {}, titulo), campo, dica ? el("span", {}, dica) : "");
    }

    function interruptor(chave, titulo) {
      const caixa = el("input", { type: "checkbox", "aria-label": titulo });
      caixa.checked = !!c[chave];
      caixa.addEventListener("change", previa);
      campos[chave] = () => caixa.checked;
      return el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, titulo)), el("label", { class: "interruptor" }, caixa, el("i")));
    }

    const cor = el("input", { type: "color", "aria-label": "Cor do embed" });
    cor.value = c.embed_cor.toLowerCase();
    cor.addEventListener("input", previa);
    campos.embed_cor = () => cor.value.toUpperCase();

    // campos extras do embed
    const listaCampos = el("div", { class: "lista-campos" });
    const linhasCampos = [];

    function novaLinhaCampo(x = { nome: "", valor: "", inline: false }) {
      const nome = el("input", { type: "text", maxlength: "256", placeholder: "Nome" });
      const valor = el("input", { type: "text", maxlength: "1024", placeholder: "Valor" });
      const lado = el("input", { type: "checkbox", "aria-label": "Lado a lado" });
      nome.value = x.nome; valor.value = x.valor; lado.checked = !!x.inline;
      nome.addEventListener("input", previa); valor.addEventListener("input", previa);
      const item = { ler: () => ({ nome: nome.value, valor: valor.value, inline: lado.checked }) };
      const linha = el("div", { class: "linha-campo" }, nome, valor, el("label", { class: "lado" }, lado, " lado a lado"),
        el("button", { class: "botao botao-pequeno perigo", type: "button", "aria-label": "Remover campo", onclick: () => { linhasCampos.splice(linhasCampos.indexOf(item), 1); linha.remove(); previa(); } }, "✕"));
      linhasCampos.push(item);
      listaCampos.append(linha);
    }

    c.embed_campos.forEach(novaLinhaCampo);
    campos.embed_campos = () => linhasCampos.map(i => i.ler());

    // reações e cargos
    const listaPares = el("div", { class: "lista-campos" });
    const pares = [];

    function novoPar(x = { emoji: "", cargo_id: "" }) {
      const emoji = el("input", { type: "text", maxlength: "60", placeholder: "Emoji", "aria-label": "Emoji" });
      emoji.value = x.emoji && x.emoji.includes(":") && !x.emoji.startsWith("<") ? `<:${x.emoji}>` : x.emoji;
      const cargo = el("select", { "aria-label": "Cargo" }, el("option", { value: "" }, "— cargo —"),
        ...dados.cargos.map(r => { const o = el("option", { value: r.id }, "@" + r.nome + (r.gerenciavel ? "" : " (acima do bot)")); o.disabled = !r.gerenciavel; return o; }));
      cargo.value = x.cargo_id;
      const item = { ler: () => ({ emoji: emoji.value, cargo_id: cargo.value }) };
      const linha = el("div", { class: "linha-par" }, emoji, cargo,
        el("button", { class: "botao botao-pequeno perigo", type: "button", "aria-label": "Remover reação", onclick: () => { pares.splice(pares.indexOf(item), 1); linha.remove(); } }, "✕"));
      pares.push(item);
      listaPares.append(linha);
    }

    c.cargos.forEach(novoPar);
    if (!pares.length) novoPar();

    const pre = el("div", { class: "previa" });

    function previa() {
      if (c.somente_reacoes || modo.value === "existente") { pre.replaceChildren(); return; }

      const v = k => campos[k]();
      const parts = [];

      if (v("content").trim()) parts.push(el("p", { class: "previa-texto" }, v("content")));

      if (v("embed_habilitado")) {
        const emb = el("div", { class: "previa-embed" });
        emb.style.borderLeftColor = v("embed_cor");
        if (v("embed_autor_nome").trim()) emb.append(el("div", { class: "previa-autor" }, v("embed_autor_nome")));
        if (v("embed_titulo").trim()) emb.append(el("b", {}, v("embed_titulo")));
        if (v("embed_descricao").trim()) emb.append(el("p", {}, v("embed_descricao")));
        for (const x of v("embed_campos")) if (x.nome.trim() && x.valor.trim()) emb.append(el("p", {}, el("b", {}, x.nome), "\n" + x.valor));
        if (v("footer_habilitado") && v("footer_texto").trim()) emb.append(el("small", {}, v("footer_texto")));
        parts.push(emb);
      }

      pre.replaceChildren(el("small", { class: "legenda" }, "Prévia"), ...parts);
    }

    blocoMsg.append(
      texto("content", "Texto fora do embed", { multilinha: true, max: 2000 }),
      interruptor("embed_habilitado", "Usar embed"),
      el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "🎨 Cor do embed")), cor),
      texto("embed_titulo", "Título"),
      texto("embed_url", "Link do título", { max: 1000 }),
      texto("embed_descricao", "Descrição", { multilinha: true, max: 4000 }),
      texto("embed_autor_nome", "Autor"),
      texto("embed_autor_icone", "Ícone do autor (link)", { max: 1000 }),
      texto("imagem", "Imagem grande (link)", { max: 1000 }),
      texto("thumbnail", "Miniatura (link)", { max: 1000 }),
      interruptor("footer_habilitado", "Mostrar rodapé"),
      texto("footer_texto", "Texto do rodapé", { max: 2048 }),
      texto("footer_icone", "Ícone do rodapé (link)", { max: 1000 }),
      interruptor("embed_timestamp", "Mostrar data e hora"),
      el("h2", {}, "Campos"),
      listaCampos,
      el("button", { class: "botao botao-pequeno", type: "button", onclick: () => {
        if (linhasCampos.length >= dados.maxCampos) { aviso(`No máximo ${dados.maxCampos} campos.`, true); return; }
        novaLinhaCampo(); previa();
      } }, "➕ Adicionar campo"),
      pre
    );

    caixaExistente.append(el("label", { class: "campo" }, el("b", {}, "ID da mensagem"), idMsg,
      el("span", {}, "No Discord: clique com o botão direito na mensagem → Copiar ID da mensagem. O bot só põe as reações; o texto fica como está.")));

    function alternar() {
      const existente = modo.value === "existente";
      blocoMsg.hidden = existente || c.somente_reacoes;
      caixaExistente.hidden = !(existente && novo);
      previa();
    }

    modo.addEventListener("change", alternar);
    if (!novo) modo.disabled = true;

    const habilitado = el("input", { type: "checkbox", "aria-label": "Ativo" });
    habilitado.checked = !!c.habilitado;

    const salvar = el("button", { class: "botao", type: "button" }, novo ? "➕ Criar e enviar" : "💾 Salvar");

    salvar.addEventListener("click", async () => {
      const existente = modo.value === "existente" || c.somente_reacoes;
      const corpo = { cargos: pares.map(p => p.ler()).filter(p => p.emoji.trim() || p.cargo_id) };

      if (!existente) for (const [k, f] of Object.entries(campos)) corpo[k] = f();

      if (novo) {
        corpo.modo = modo.value;
        corpo.canal_id = canal.value;
        if (existente) corpo.mensagem_id = idMsg.value.trim();
      } else {
        corpo.habilitado = habilitado.checked;
      }

      salvar.disabled = true;

      const ok = novo
        ? await enviar("POST", "", corpo, "Criado ✓")
        : await enviar("PUT", `/${editando}`, corpo, "Salvo ✓");

      salvar.disabled = false;

      if (ok) { editando = null; lista(); }
    });

    alvo.replaceChildren(
      el("button", { class: "link", type: "button", onclick: () => { editando = null; lista(); } }, "← Mensagens"),
      el("h2", {}, novo ? "Nova mensagem de Reaction Role" : "Editar Reaction Role"),
      ...(novo ? [el("label", { class: "campo" }, el("b", {}, "Tipo"), modo), el("label", { class: "campo" }, el("b", {}, "Canal"), canal)] : [el("p", { class: "legenda" }, `Canal: #${nomeCanal(c.canal_id)}`)]),
      ...(novo ? [] : [el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "Ativo"), el("span", {}, "Desligado, as reações não dão cargo.")), el("label", { class: "interruptor" }, habilitado, el("i")))]),
      caixaExistente,
      blocoMsg,
      el("h2", {}, "Reações e cargos"),
      el("p", { class: "legenda" }, "Um emoji normal (🎮) ou personalizado no formato <:nome:123456789012345678>. Até " + dados.maxPares + " reações."),
      listaPares,
      el("button", { class: "botao botao-pequeno", type: "button", onclick: () => {
        if (pares.length >= dados.maxPares) { aviso(`No máximo ${dados.maxPares} reações.`, true); return; }
        novoPar();
      } }, "➕ Adicionar reação"),
      el("div", { class: "acoes" }, salvar)
    );

    alternar();
  }

  lista();
}


// ---------- Logs ----------

async function secaoLogs(id, alvo) {
  const base = `/api/guilds/${id}/logs`;
  let dados = await chamar(base);

  async function salvar(tipos) {
    try {
      dados = await chamar(base, { method: "PUT", body: JSON.stringify({ tipos }) });
      aviso("Salvo ✓");
      return true;
    } catch (e) {
      aviso(e.message, true);
      return false;
    }
  }

  function seletor(valor, vazio) {
    const sel = el("select", {}, el("option", { value: "" }, vazio),
      ...dados.canais.map(c => el("option", { value: c.id }, "#" + c.nome)));
    sel.value = valor || "";
    return sel;
  }

  function desenhar() {
    alvo.replaceChildren(
      el("p", { class: "legenda" }, "Escolha o canal de cada log. Sem canal, aquele log fica desligado. As mudanças são salvas na hora."),
      ...dados.grupos.map(g => {
        const todos = seletor("", "Mesmo canal para todos…");

        todos.addEventListener("change", async () => {
          if (!todos.value) return;

          const tipos = {};
          for (const i of g.itens) tipos[i.tipo] = todos.value;

          await salvar(tipos);
          desenhar();
        });

        return el("div", { class: "grupo-log" },
          el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, g.nome)), todos),
          ...g.itens.map(i => {
            const sel = seletor(i.canal_id, "Desligado");
            let atual = sel.value;

            sel.addEventListener("change", async () => {
              const anterior = atual;
              atual = sel.value;

              if (!(await salvar({ [i.tipo]: sel.value || null }))) { sel.value = anterior; atual = anterior; }
            });

            return el("div", { class: "opcao sub" }, el("div", { class: "txt" }, el("b", {}, i.nome), el("span", {}, i.descricao)), sel);
          }));
      })
    );
  }

  desenhar();
}


// ---------- Sorteios ----------

async function secaoSorteios(id, alvo) {
  const base = `/api/guilds/${id}/sorteios`;
  let dados = await chamar(base);
  let editando = null; // null = lista | "novo" | id

  async function enviar(metodo, caminho, corpo, ok) {
    try {
      dados = await chamar(base + caminho, { method: metodo, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
      aviso(dados.resultado?.aviso || ok, !!dados.resultado?.aviso);
      return true;
    } catch (e) {
      aviso(e.message, true);
      return false;
    }
  }

  const nomeCanal = cid => dados.canais.find(c => c.id === cid)?.nome || "canal desconhecido";
  const paraInput = d => d.split("/").reverse().join("-"); // dd/mm/aaaa -> aaaa-mm-dd
  const deInput = v => v.split("-").reverse().join("/");

  function lista() {
    alvo.replaceChildren(
      el("p", { class: "legenda" }, "Sorteios do servidor. O horário de encerramento é o de Brasília."),
      ...(dados.lista.length ? [] : [el("div", { class: "aviso" }, "Nenhum sorteio ainda.")]),
      ...dados.lista.map(s => {
        const detalhe = s.encerrado
          ? `Encerrado • ${s.inscritos} inscrito(s) • ${s.vencedores_ids.length} vencedor(es)`
          : `Termina em ${s.data} às ${s.horario} • ${s.inscritos} inscrito(s) • ${s.vencedores} vencedor(es)`;

        const botoes = [];

        if (!s.encerrado) {
          botoes.push(
            el("button", { class: "botao botao-pequeno", type: "button", onclick: () => { editando = s.id; editor(); } }, "Editar"),
            el("button", {
              class: "botao botao-pequeno perigo", type: "button",
              onclick: async () => {
                if (!confirm("Encerrar este sorteio agora e sortear os vencedores?")) return;
                if (await enviar("POST", `/${s.id}/encerrar`, null, "Sorteio encerrado ✓")) lista();
              }
            }, "Encerrar agora"));
        } else {
          botoes.push(el("button", {
            class: "botao botao-pequeno", type: "button",
            onclick: async () => {
              if (!confirm("Sortear de novo? Só entram quem ainda não foi sorteado nesta rodada.")) return;
              if (await enviar("POST", `/${s.id}/sortear`, null, "Novo sorteio feito ✓")) lista();
            }
          }, "Sortear de novo"));
        }

        return el("div", { class: "opcao rr-item" },
          el("div", { class: "txt" },
            el("b", {}, `${s.encerrado ? "🏁" : "🎉"} ${s.titulo}`),
            el("span", {}, `#${nomeCanal(s.canal_id)} • ${detalhe}`),
            el("a", { href: `https://discord.com/channels/${id}/${s.canal_id}/${s.mensagem_id}`, target: "_blank", rel: "noopener noreferrer" }, "Abrir no Discord")),
          el("div", { class: "botoes-linha" }, ...botoes));
      }),
      el("div", { class: "acoes" }, el("button", { class: "botao", type: "button", onclick: () => { editando = "novo"; editor(); } }, "➕ Novo sorteio"))
    );
  }

  function editor() {
    const novo = editando === "novo";
    const s = novo
      ? { canal_id: "", titulo: "", descricao: "", premio: "", cor: "#5865F2", vencedores: 1, data: "", horario: "", mostrar_participantes: false, estilo: "embed", autor_nome: "", autor_icone: "", imagem: "", thumbnail: "", rodape: "", rodape_icone: "", regras: { permitidos: [], bloqueados: [], bonus: [], min_dias: 0 } }
      : dados.lista.find(x => x.id === editando);

    if (!s) { editando = null; lista(); return; }

    const campos = {};

    function texto(chave, titulo, { multilinha = false, max = 256, dica = "" } = {}) {
      const campo = multilinha ? el("textarea", { rows: "4", maxlength: String(max) }) : el("input", { type: "text", maxlength: String(max) });
      campo.value = s[chave] ?? "";
      campo.addEventListener("input", previa);
      campos[chave] = () => campo.value;
      return el("label", { class: "campo" }, el("b", {}, titulo), campo, dica ? el("span", {}, dica) : "");
    }

    function interruptor(chave, titulo, desc) {
      const caixa = el("input", { type: "checkbox", "aria-label": titulo });
      caixa.checked = !!s[chave];
      campos[chave] = () => caixa.checked;
      return el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, titulo), desc ? el("span", {}, desc) : ""), el("label", { class: "interruptor" }, caixa, el("i")));
    }

    const canal = el("select", { "aria-label": "Canal" }, el("option", { value: "" }, "— escolha um canal —"),
      ...dados.canais.map(x => el("option", { value: x.id }, "#" + x.nome)));
    canal.value = s.canal_id || "";
    if (!novo) canal.disabled = true;

    const estilo = el("select", { "aria-label": "Estilo da mensagem" },
      el("option", { value: "embed" }, "Embed (clássico)"),
      el("option", { value: "v2" }, "Componentes V2 (cartão)"));
    estilo.value = s.estilo === "v2" ? "v2" : "embed";
    if (!novo) estilo.disabled = true;
    campos.estilo = () => estilo.value;

    const cor = el("input", { type: "color", "aria-label": "Cor do embed" });
    cor.value = s.cor.toLowerCase();
    cor.addEventListener("input", previa);
    campos.cor = () => cor.value.toUpperCase();

    const venc = el("input", { type: "number", min: "1", max: "20", step: "1", "aria-label": "Vencedores" });
    venc.value = String(s.vencedores);
    campos.vencedores = () => Number(venc.value);

    const data = el("input", { type: "date", "aria-label": "Data de encerramento" });
    data.value = s.data ? paraInput(s.data) : "";
    const hora = el("input", { type: "time", "aria-label": "Horário de encerramento" });
    hora.value = s.horario || "";

    const pre = el("div", { class: "previa" });

    function previa() {
      const v = k => campos[k]();
      const emb = el("div", { class: "previa-embed" });
      emb.style.borderLeftColor = v("cor");

      if (v("autor_nome").trim()) emb.append(el("div", { class: "previa-autor" }, v("autor_nome")));
      emb.append(el("b", {}, v("titulo") || "Título do sorteio"));
      emb.append(el("p", {}, v("descricao") || "Descrição do sorteio"));
      if (v("premio").trim()) emb.append(el("p", {}, el("b", {}, "Prêmio"), "\n" + v("premio")));
      if (v("rodape").trim()) emb.append(el("small", {}, v("rodape")));

      pre.replaceChildren(el("small", { class: "legenda" }, "Prévia (a mensagem real tem o botão de participar)"), emb);
    }

    // ----- regras por cargo -----
    const reg = s.regras || { permitidos: [], bloqueados: [], bonus: [], min_dias: 0 };
    const cargosDoServidor = dados.cargos || [];

    function listaDeCargos(titulo, dica, marcados) {
      const sel = new Set(marcados || []);
      const caixas = cargosDoServidor.map(c => {
        const i = el("input", { type: "checkbox", value: c.id });
        i.checked = sel.has(c.id);

        return el("label", { class: "legenda", style: "display:block" }, i, " " + c.nome);
      });
      const caixa = el("div", { style: "max-height:160px;overflow:auto;padding:8px 10px;border:1px solid var(--borda);border-radius:10px" },
        ...(caixas.length ? caixas : [el("span", { class: "legenda" }, "Nenhum cargo disponível.")]));

      return {
        no: el("div", { class: "campo" }, el("b", {}, titulo), el("span", {}, dica), caixa),
        valor: () => caixas.filter(l => l.querySelector("input").checked).map(l => l.querySelector("input").value)
      };
    }

    const permitidos = listaDeCargos("✅ Cargos que podem participar", "Se marcar algum, só quem tem pelo menos um deles entra. Deixe vazio para liberar todo mundo.", reg.permitidos);
    const bloqueados = listaDeCargos("🚫 Cargos que NÃO podem participar", "Quem tem qualquer um destes cargos fica de fora.", reg.bloqueados);

    const linhasBonus = el("div", {});
    const bonusAtual = [];

    function novaLinhaBonus(cargo = "", extra = 1) {
      const seletor = el("select", { "aria-label": "Cargo com bônus" }, el("option", { value: "" }, "— cargo —"),
        ...cargosDoServidor.map(c => el("option", { value: c.id }, c.nome)));
      seletor.value = cargo;

      const qtd = el("input", { type: "number", min: "1", max: "50", step: "1", "aria-label": "Entradas extras", style: "width:80px" });
      qtd.value = String(extra);

      const item = { seletor, qtd };
      const remover = el("button", { class: "botao botao-pequeno botao-claro", type: "button", "aria-label": "Remover" }, "✕");
      const linha = el("div", { class: "acoes-topo" }, seletor, el("span", { class: "legenda" }, "+"), qtd, el("span", { class: "legenda" }, "entradas"), remover);

      remover.addEventListener("click", () => { linha.remove(); bonusAtual.splice(bonusAtual.indexOf(item), 1); });
      bonusAtual.push(item);
      linhasBonus.append(linha);
    }

    for (const b of reg.bonus || []) novaLinhaBonus(b.cargo, b.extra);

    const minDias = el("input", { type: "number", min: "0", max: "3650", step: "1", "aria-label": "Dias mínimos no servidor" });
    minDias.value = String(reg.min_dias || 0);

    campos.regras = () => ({
      permitidos: permitidos.valor(),
      bloqueados: bloqueados.valor(),
      bonus: bonusAtual.filter(x => x.seletor.value).map(x => ({ cargo: x.seletor.value, extra: Number(x.qtd.value) })),
      min_dias: Number(minDias.value) || 0
    });

    const blocoRegras = el("div", {},
      el("h3", {}, "🎯 Regras de participação"),
      el("p", { class: "legenda" }, "Valem na hora de clicar em participar e de novo no sorteio (quem saiu do servidor ou perdeu o direito é ignorado)."),
      permitidos.no,
      bloqueados.no,
      el("div", { class: "campo" }, el("b", {}, "✨ Cargos com mais chance"),
        el("span", {}, "Cada cargo dá entradas extras (somam). Ex.: Booster +2 = 3 entradas no total."),
        linhasBonus,
        el("button", { class: "botao botao-pequeno botao-claro", type: "button", onclick: () => novaLinhaBonus() }, "➕ Adicionar cargo com bônus")),
      el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "📆 Tempo mínimo no servidor (dias)"), el("span", {}, "0 = sem exigência.")), minDias));

    const salvar = el("button", { class: "botao", type: "button" }, novo ? "🎉 Criar e enviar" : "💾 Salvar");

    salvar.addEventListener("click", async () => {
      if (!data.value || !hora.value) { aviso("Escolha a data e o horário de encerramento.", true); return; }

      const corpo = {};
      for (const [k, f] of Object.entries(campos)) corpo[k] = f();

      corpo.data = deInput(data.value);
      corpo.horario = hora.value;

      if (novo) corpo.canal_id = canal.value;

      salvar.disabled = true;

      const ok = novo ? await enviar("POST", "", corpo, "Sorteio enviado ✓") : await enviar("PUT", `/${editando}`, corpo, "Salvo ✓");

      salvar.disabled = false;

      if (ok) { editando = null; lista(); }
    });

    alvo.replaceChildren(
      el("button", { class: "link", type: "button", onclick: () => { editando = null; lista(); } }, "← Sorteios"),
      el("h2", {}, novo ? "Novo sorteio" : "Editar sorteio"),
      ...(novo ? [el("label", { class: "campo" }, el("b", {}, "Canal"), canal)] : [el("p", { class: "legenda" }, `Canal: #${nomeCanal(s.canal_id)}`)]),
      texto("titulo", "Título"),
      texto("descricao", "Descrição", { multilinha: true, max: 4000 }),
      texto("premio", "Prêmio", { max: 1024 }),
      el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "🏆 Vencedores"), el("span", {}, "De 1 a 20.")), venc),
      el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "📅 Data de encerramento")), data),
      el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "⏰ Horário (Brasília)")), hora),
      el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "🧩 Estilo da mensagem"), el("span", {}, novo ? "Não dá para trocar depois de enviado." : "Definido na criação: o Discord não troca o formato de uma mensagem já enviada.")), estilo),
      interruptor("mostrar_participantes", "Botão para ver os participantes"),
      ...(novo ? [interruptor("marcar_everyone", "Marcar @everyone", "O bot precisa da permissão de mencionar @everyone no canal.")] : []),
      el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "🎨 Cor do embed")), cor),
      texto("autor_nome", "Autor"),
      texto("autor_icone", "Ícone do autor (link)", { max: 1000 }),
      texto("imagem", "Imagem grande (link)", { max: 1000 }),
      texto("thumbnail", "Miniatura (link)", { max: 1000 }),
      texto("rodape", "Rodapé", { max: 2048 }),
      texto("rodape_icone", "Ícone do rodapé (link)", { max: 1000 }),
      blocoRegras,
      pre,
      el("div", { class: "acoes" }, salvar)
    );

    previa();
  }

  lista();
}

// ---------- Criar Call ----------

async function secaoCriarCall(id, alvo) {
  const base = `/api/guilds/${id}/criarcall`;
  let d = await chamar(base);

  const campos = {};

  function texto(chave, titulo, { multilinha = false, max = 256, dica = "", ph = "" } = {}) {
    const campo = multilinha
      ? el("textarea", { rows: "3", maxlength: String(max) })
      : el("input", { type: "text", maxlength: String(max) });
    campo.value = d[chave] ?? "";
    if (ph) campo.placeholder = ph;
    campo.addEventListener("input", previa);
    campos[chave] = () => campo.value;
    return el("label", { class: "campo" }, el("b", {}, titulo), campo, dica ? el("span", {}, dica) : "");
  }

  function seletor(chave, titulo, lista, vazio, dica) {
    const sel = el("select", { "aria-label": titulo }, el("option", { value: "" }, vazio),
      ...lista.map(c => el("option", { value: c.id }, (chave === "canal_id" ? "#" : "") + c.nome)));
    sel.value = d[chave] || "";
    campos[chave] = () => sel.value || null;
    return el("label", { class: "campo" }, el("b", {}, titulo), sel, dica ? el("span", {}, dica) : "");
  }

  const categoria = seletor("categoria_id", "Categoria das calls", d.categorias, "— sem categoria —", "Onde as calls temporárias serão criadas.");
  const canal = seletor("canal_id", "Canal do painel", d.canais, "— escolha um canal —", "Onde a mensagem com os botões fica.");

  const cor = el("input", { type: "color", "aria-label": "Cor do embed" });
  cor.value = d.embed_cor.toLowerCase();
  cor.addEventListener("input", previa);
  campos.embed_cor = () => cor.value.toUpperCase();

  const emojis = {};
  const gradeEmojis = el("div", { class: "grade-emoji" },
    ...Object.entries(d.emojis).map(([k, e]) => {
      const campo = el("input", { type: "text", maxlength: "64", placeholder: e.padrao });
      campo.value = e.valor === e.padrao ? "" : e.valor;
      campo.addEventListener("input", previa);
      emojis[k] = () => campo.value.trim() || e.padrao;
      return el("label", { class: "campo" }, el("b", {}, e.nome), campo);
    }));

  const caixaPrevia = el("div", { class: "previa" });

  function previa() {
    const emb = el("div", { class: "previa-embed" });
    emb.style.borderLeftColor = campos.embed_cor();

    if (campos.embed_titulo().trim()) emb.append(el("b", {}, campos.embed_titulo()));
    if (campos.embed_descricao().trim()) emb.append(el("p", {}, campos.embed_descricao()));
    if (campos.embed_rodape().trim()) emb.append(el("small", {}, campos.embed_rodape()));

    const botoes = el("div", { class: "previa-botoes" },
      ...Object.entries(d.emojis).map(([k, e]) => el("span", { class: "previa-botao" }, `${emojis[k]()} ${e.nome}`)));

    caixaPrevia.replaceChildren(emb, botoes);
  }

  const titulo = texto("embed_titulo", "Título", { max: 256 });
  const descricao = texto("embed_descricao", "Descrição", { multilinha: true, max: 4096 });
  const rodape = texto("embed_rodape", "Rodapé", { max: 2048 });
  const rodapeIcone = texto("embed_rodape_icone", "Ícone do rodapé (link)", { max: 500, ph: "https://…" });
  const thumb = texto("embed_thumbnail", "Miniatura (link)", { max: 500, ph: "https://…" });
  const imagem = texto("embed_imagem", "Imagem grande (link)", { max: 500, ph: "https://…" });

  const status = el("p", { class: "legenda" });

  function atualizarStatus() {
    status.textContent = d.publicado ? "✅ O painel já está publicado no canal escolhido." : "⚠️ O painel ainda não foi publicado.";
  }

  function montar() {
    const emojisPayload = {};
    for (const k of Object.keys(emojis)) emojisPayload[k] = emojis[k]();

    return {
      categoria_id: campos.categoria_id(),
      canal_id: campos.canal_id(),
      embed_titulo: campos.embed_titulo(),
      embed_descricao: campos.embed_descricao(),
      embed_cor: campos.embed_cor(),
      embed_rodape: campos.embed_rodape(),
      embed_rodape_icone: campos.embed_rodape_icone(),
      embed_thumbnail: campos.embed_thumbnail(),
      embed_imagem: campos.embed_imagem(),
      emojis: emojisPayload
    };
  }

  const salvar = el("button", { class: "botao", type: "button" }, "💾 Salvar");
  const publicar = el("button", { class: "botao botao-claro", type: "button" }, "📤 Publicar / atualizar painel");

  async function enviar(botao, caminho, metodo, ok) {
    botao.disabled = true;

    try {
      d = await chamar(caminho, { method: metodo, body: metodo === "PUT" ? JSON.stringify(montar()) : undefined });
      atualizarStatus();
      aviso(ok);
    } catch (e) {
      aviso(e.message, true);
    } finally {
      botao.disabled = false;
    }
  }

  salvar.addEventListener("click", () => {
    if (!campos.canal_id()) { aviso("Escolha o canal do painel antes de salvar.", true); return; }
    enviar(salvar, base, "PUT", "Salvo ✓ (o painel publicado também foi atualizado)");
  });

  publicar.addEventListener("click", async () => {
    if (!campos.canal_id()) { aviso("Escolha o canal do painel primeiro.", true); return; }

    publicar.disabled = true;

    try {
      d = await chamar(base, { method: "PUT", body: JSON.stringify(montar()) });
      d = await chamar(`${base}/publicar`, { method: "POST" });
      atualizarStatus();
      aviso("Painel publicado ✓");
    } catch (e) {
      aviso(e.message, true);
    } finally {
      publicar.disabled = false;
    }
  });

  alvo.replaceChildren(
    el("p", { class: "legenda" }, "A mesma configuração do antigo /criarcall, agora aqui no site. Os membros criam a call pelos botões do painel."),
    status,
    el("div", { class: "grade-campos" }, categoria, canal),
    titulo, descricao,
    el("label", { class: "campo" }, el("b", {}, "Cor"), cor),
    rodape, rodapeIcone, thumb, imagem,
    el("h2", {}, "Emojis dos botões"),
    el("p", { class: "legenda" }, "Deixe em branco para usar o padrão. Aceita emoji comum ou personalizado (<:nome:id>)."),
    gradeEmojis,
    el("h2", {}, "Prévia"),
    caixaPrevia,
    el("div", { class: "acoes" }, salvar, publicar)
  );

  atualizarStatus();
  previa();
}


// ---------- Embeds: JSON (importar / exportar) ----------

function corParaHex(n) {
  const v = Number(n);
  return Number.isFinite(v) && v >= 0 && v <= 0xFFFFFF ? "#" + v.toString(16).padStart(6, "0").toUpperCase() : "#5865F2";
}

function emojiParaTexto(e) {
  if (!e) return "";
  if (typeof e === "string") return e;
  if (e.id && e.name) return `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`;
  return e.name || "";
}

function botoesDeLinha(linhas) {
  const lista = [];
  for (const linha of linhas || []) {
    for (const c of linha?.components || []) {
      if (c?.type === 2 && c.url) lista.push({ texto: String(c.label || "").slice(0, 80), url: String(c.url), emoji: emojiParaTexto(c.emoji) });
    }
  }
  return lista;
}

function blocosDeComponentes(comps, aviso) {
  const blocos = [];

  for (const c of comps || []) {
    if (c?.type === 10) blocos.push({ tipo: "texto", texto: String(c.content || "") });
    else if (c?.type === 14) blocos.push({ tipo: "separador", linha: c.divider !== false, grande: c.spacing === 2 });
    else if (c?.type === 12) {
      const imagens = (c.items || []).map(i => ({ url: String(i?.media?.url || i?.media || ""), descricao: String(i?.description || "") })).filter(i => i.url);
      if (imagens.length) blocos.push({ tipo: "imagens", imagens: imagens.slice(0, 10) });
    } else if (c?.type === 9) {
      const texto = (c.components || []).map(x => x?.content || "").join("\n");
      const a = c.accessory;

      if (a?.type === 11) blocos.push({ tipo: "secao", texto, acessorio: { tipo: "imagem", url: String(a.media?.url || a.media || "") } });
      else if (a?.type === 2 && a.url) blocos.push({ tipo: "secao", texto, acessorio: { tipo: "botao", texto: String(a.label || "").slice(0, 80), url: String(a.url), emoji: emojiParaTexto(a.emoji) } });
      else { blocos.push({ tipo: "texto", texto }); aviso.push("uma seção sem imagem/botão de link virou texto"); }
    } else if (c?.type === 1) {
      const botoes = botoesDeLinha([c]).slice(0, 5);
      if (botoes.length) blocos.push({ tipo: "botoes", botoes });
      if ((c.components || []).some(x => x?.type !== 2 || !x.url)) aviso.push("botões que não são de link foram ignorados");
    } else if (c?.type === 17) blocos.push(...blocosDeComponentes(c.components, aviso));
    else if (c) aviso.push("alguns componentes não suportados foram ignorados");
  }

  return blocos;
}

// Aceita: mensagem do Discord/Discohook ({content, embeds, components}), um embed solto,
// uma lista de embeds, ou uma mensagem V2 ({flags, components:[{type:17,...}]}).
function converterJSON(texto) {
  const limpo = String(texto || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();

  if (!limpo) throw new Error("Cole um JSON primeiro.");

  let obj;

  try { obj = JSON.parse(limpo); } catch { throw new Error("Esse texto não é um JSON válido."); }

  const avisos = [];
  const comps = Array.isArray(obj) && obj[0]?.type ? obj : obj?.components;
  const ehV2 = Array.isArray(comps) && (comps.some(c => c?.type === 17 || c?.type === 10 || c?.type === 9 || c?.type === 12) || (Number(obj?.flags) & 32768));

  if (ehV2) {
    const container = comps.find(c => c?.type === 17);
    const blocos = blocosDeComponentes(comps, avisos).slice(0, 20);

    if (!blocos.length) throw new Error("Não encontrei blocos V2 nesse JSON.");

    return {
      modo: "v2",
      v2: { cor: container?.accent_color != null ? corParaHex(container.accent_color) : "#5865F2", spoiler: !!container?.spoiler, blocos },
      aviso: avisos.length ? "⚠ Importado, mas " + [...new Set(avisos)].join("; ") + "." : ""
    };
  }

  let lista = Array.isArray(obj) ? obj : obj?.embeds || (obj?.embed ? [obj.embed] : null);
  let emb;

  if (lista) emb = lista[0];
  else if (obj && typeof obj === "object" && ("title" in obj || "description" in obj || "fields" in obj || "author" in obj || "footer" in obj || "image" in obj)) emb = obj;

  if (lista && lista.length > 1) avisos.push(`só o 1º embed foi importado (o JSON tinha ${lista.length})`);

  if (!emb && !obj?.content) throw new Error("Não achei nenhum embed nesse JSON.");

  emb = emb || {};

  const campos = (emb.fields || []).slice(0, 25).map(f => ({ nome: String(f.name || ""), valor: String(f.value || ""), inline: !!f.inline }));

  if ((emb.fields || []).length > 25) avisos.push("só os 25 primeiros campos foram importados");

  return {
    modo: "classico",
    classico: {
      mensagem: String(obj?.content || "").slice(0, 2000),
      titulo: String(emb.title || ""), titulo_url: String(emb.url || ""),
      descricao: String(emb.description || ""),
      cor: corParaHex(emb.color),
      imagem: String(emb.image?.url || ""), thumbnail: String(emb.thumbnail?.url || ""),
      autor: String(emb.author?.name || ""), autor_icone: String(emb.author?.icon_url || ""), autor_url: String(emb.author?.url || ""),
      rodape: String(emb.footer?.text || ""), rodape_icone: String(emb.footer?.icon_url || ""),
      timestamp: !!emb.timestamp,
      campos,
      botoes: botoesDeLinha(obj?.components).slice(0, 5)
    },
    aviso: avisos.length ? "⚠ Importado, mas " + avisos.join("; ") + "." : ""
  };
}

function paraJsonClassico(c) {
  const emb = {};

  if (c.titulo) emb.title = c.titulo;
  if (c.titulo_url) emb.url = c.titulo_url;
  if (c.descricao) emb.description = c.descricao;
  emb.color = parseInt(c.cor.slice(1), 16);
  if (c.autor) emb.author = { name: c.autor, ...(c.autor_icone ? { icon_url: c.autor_icone } : {}), ...(c.autor_url ? { url: c.autor_url } : {}) };
  if (c.rodape) emb.footer = { text: c.rodape, ...(c.rodape_icone ? { icon_url: c.rodape_icone } : {}) };
  if (c.imagem) emb.image = { url: c.imagem };
  if (c.thumbnail) emb.thumbnail = { url: c.thumbnail };
  if (c.timestamp) emb.timestamp = new Date().toISOString();
  if (c.campos.length) emb.fields = c.campos.map(f => ({ name: f.nome, value: f.valor, inline: f.inline }));

  const saida = { content: c.mensagem || undefined, embeds: [emb] };

  if (c.botoes.length) {
    saida.components = [{ type: 1, components: c.botoes.map(b => ({ type: 2, style: 5, label: b.texto, url: b.url, ...(b.emoji ? { emoji: emojiDeTexto(b.emoji) } : {}) })) }];
  }

  return saida;
}

function emojiDeTexto(texto) {
  const m = /^<(a?):(\w{2,32}):(\d{15,25})>$/.exec(texto || "");
  return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : { name: texto };
}

function paraJsonV2(c) {
  const botao = b => ({ type: 2, style: 5, label: b.texto, url: b.url, ...(b.emoji ? { emoji: emojiDeTexto(b.emoji) } : {}) });

  const filhos = c.blocos.map(b => {
    if (b.tipo === "texto") return { type: 10, content: b.texto };
    if (b.tipo === "separador") return { type: 14, divider: b.linha !== false, spacing: b.grande ? 2 : 1 };
    if (b.tipo === "imagens") return { type: 12, items: b.imagens.map(i => ({ media: { url: i.url }, ...(i.descricao ? { description: i.descricao } : {}) })) };
    if (b.tipo === "secao") return { type: 9, components: [{ type: 10, content: b.texto }], accessory: b.acessorio.tipo === "imagem" ? { type: 11, media: { url: b.acessorio.url } } : botao(b.acessorio) };
    return { type: 1, components: b.botoes.map(botao) };
  });

  return { flags: 32768, components: [{ type: 17, accent_color: parseInt(c.cor.slice(1), 16), ...(c.spoiler ? { spoiler: true } : {}), components: filhos }] };
}

// ---------- Embeds ----------

async function secaoEmbeds(id, alvo) {
  const base = `/api/guilds/${id}/embeds`;
  const base_ = base;
  let d = await chamar(base);

  function lista() {
    alvo.replaceChildren(
      el("p", { class: "legenda" }, "Crie mensagens com embed e envie para qualquer canal. É o antigo /embed, agora aqui no site."),
      el("div", { class: "acoes-topo" },
        el("button", { class: "botao botao-pequeno", type: "button", onclick: () => editor(null) }, "➕ Novo embed")),
      ...(d.embeds.length ? d.embeds.map(cartao) : [el("div", { class: "aviso" }, "Nenhum embed ainda. Clique em “Novo embed”.")])
    );
  }

  function cartao(e) {
    const canal = d.canais.find(c => c.id === e.canal_id);

    const apagar = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "🗑️ Apagar");
    apagar.addEventListener("click", async () => {
      if (!confirm(`Apagar o embed “${e.nome}”? A mensagem no Discord também será apagada.`)) return;

      apagar.disabled = true;

      try {
        d = await chamar(`${base}/${e.id}`, { method: "DELETE" });
        aviso("Embed apagado ✓");
        lista();
      } catch (er) {
        apagar.disabled = false;
        aviso(er.message, true);
      }
    });

    return el("div", { class: "cartao-embed" },
      el("div", { class: "txt" },
        el("b", {}, e.nome),
        el("span", {}, [e.modo === "v2" ? "✨ V2 • " + (e.v2?.blocos?.find(b => b.tipo === "texto")?.texto || "").slice(0, 50) : (e.titulo || e.descricao.slice(0, 60) || "(sem título)"), canal ? ` • #${canal.nome}` : " • canal removido"].join(""))),
      el("div", { class: "acoes-cartao" },
        e.link ? el("a", { class: "botao botao-pequeno botao-claro", href: e.link, target: "_blank", rel: "noopener noreferrer" }, "Abrir") : "",
        el("button", { class: "botao botao-pequeno", type: "button", onclick: () => editor(e) }, "✏️ Editar"),
        apagar));
  }

  function editor(e, sobre = null) {
    const novo = !e;
    const base = e || {
      nome: "Embed", mensagem: "", titulo: "", titulo_url: "", descricao: "", cor: "#5865F2", imagem: "", thumbnail: "",
      autor: "", autor_icone: "", autor_url: "", rodape: "", rodape_icone: "", timestamp: false, campos: [], botoes: [], canal_id: null
    };
    const v = sobre?.classico ? { ...base, ...sobre.classico, canal_id: base.canal_id, nome: sobre.classico.nome || base.nome } : base;
    const v2ini = sobre?.v2 || e?.v2 || { cor: "#5865F2", spoiler: false, blocos: [{ tipo: "texto", texto: "" }] };
    let modo = sobre?.modo || e?.modo || "classico";

    const ler = {};

    function txt(chave, titulo, { multi = false, max = 256, ph = "" } = {}) {
      const c = multi ? el("textarea", { rows: "4", maxlength: String(max) }) : el("input", { type: "text", maxlength: String(max) });
      c.value = v[chave] ?? "";
      if (ph) c.placeholder = ph;
      c.addEventListener("input", previa);
      ler[chave] = () => c.value;
      return el("label", { class: "campo" }, el("b", {}, titulo), c);
    }

    const canal = el("select", { "aria-label": "Canal" }, el("option", { value: "" }, "— escolha um canal —"),
      ...d.canais.map(c => el("option", { value: c.id }, "#" + c.nome)));
    canal.value = v.canal_id || "";

    const nomeEmbed = el("input", { type: "text", maxlength: "100" });
    nomeEmbed.value = (sobre?.v2 ? (e?.nome || "Embed") : v.nome) || "Embed";

    const cor = el("input", { type: "color", "aria-label": "Cor" });
    cor.value = v.cor.toLowerCase();
    cor.addEventListener("input", previa);
    ler.cor = () => cor.value.toUpperCase();

    const hora = el("input", { type: "checkbox", "aria-label": "Mostrar horário" });
    hora.checked = !!v.timestamp;
    hora.addEventListener("change", previa);
    ler.timestamp = () => hora.checked;

    // ----- campos -----
    let campos = v.campos.map(c => ({ ...c }));
    const caixaCampos = el("div", {});

    function desenharCampos() {
      caixaCampos.replaceChildren(...campos.map((c, i) => {
        const n = el("input", { type: "text", maxlength: "256", placeholder: "Nome" });
        const val = el("textarea", { rows: "2", maxlength: "1024", placeholder: "Valor" });
        const inl = el("input", { type: "checkbox", "aria-label": "Lado a lado" });
        n.value = c.nome; val.value = c.valor; inl.checked = !!c.inline;
        n.addEventListener("input", () => { c.nome = n.value; previa(); });
        val.addEventListener("input", () => { c.valor = val.value; previa(); });
        inl.addEventListener("change", () => { c.inline = inl.checked; previa(); });

        return el("div", { class: "linha-item" }, n, val,
          el("label", { class: "mini" }, inl, " lado a lado"),
          el("button", { class: "botao botao-pequeno botao-claro", type: "button", "aria-label": "Remover campo",
            onclick: () => { campos.splice(i, 1); desenharCampos(); previa(); } }, "✕"));
      }));
    }

    const addCampo = el("button", { class: "botao botao-pequeno botao-claro", type: "button", onclick: () => {
      if (campos.length >= d.maxCampos) return aviso(`O máximo é ${d.maxCampos} campos.`, true);
      campos.push({ nome: "", valor: "", inline: false }); desenharCampos(); previa();
    } }, "➕ Adicionar campo");

    // ----- botões de link -----
    let botoes = v.botoes.map(b => ({ ...b }));
    const caixaBotoes = el("div", {});

    function desenharBotoes() {
      caixaBotoes.replaceChildren(...botoes.map((b, i) => {
        const t = el("input", { type: "text", maxlength: "80", placeholder: "Texto do botão" });
        const u = el("input", { type: "text", maxlength: "512", placeholder: "https://…" });
        const em = el("input", { type: "text", maxlength: "64", placeholder: "Emoji (opcional)" });
        t.value = b.texto; u.value = b.url; em.value = b.emoji || "";
        t.addEventListener("input", () => { b.texto = t.value; previa(); });
        u.addEventListener("input", () => { b.url = u.value; });
        em.addEventListener("input", () => { b.emoji = em.value; previa(); });

        return el("div", { class: "linha-item" }, t, u, em,
          el("button", { class: "botao botao-pequeno botao-claro", type: "button", "aria-label": "Remover botão",
            onclick: () => { botoes.splice(i, 1); desenharBotoes(); previa(); } }, "✕"));
      }));
    }

    const addBotao = el("button", { class: "botao botao-pequeno botao-claro", type: "button", onclick: () => {
      if (botoes.length >= d.maxBotoes) return aviso(`O máximo é ${d.maxBotoes} botões.`, true);
      botoes.push({ texto: "", url: "", emoji: "" }); desenharBotoes(); previa();
    } }, "➕ Adicionar botão de link");

    // ----- prévia (clássico) -----
    const caixaPrevia = el("div", { class: "previa" });

    function previa() {
      const partes = [];

      if (ler.mensagem().trim()) partes.push(el("p", { class: "previa-texto" }, ler.mensagem()));

      const emb = el("div", { class: "previa-embed" });
      emb.style.borderLeftColor = ler.cor();

      if (ler.autor().trim()) emb.append(el("div", { class: "previa-autor" }, ler.autor()));
      if (ler.titulo().trim()) emb.append(el("b", {}, ler.titulo()));
      if (ler.descricao().trim()) emb.append(el("p", {}, ler.descricao()));

      for (const c of campos) {
        if (c.nome.trim() || c.valor.trim()) emb.append(el("div", { class: "previa-campo" }, el("b", {}, c.nome), el("span", {}, c.valor)));
      }

      if (ler.rodape().trim() || ler.timestamp()) emb.append(el("small", {}, [ler.rodape(), ler.timestamp() ? "agora" : ""].filter(Boolean).join(" • ")));

      partes.push(emb);

      if (botoes.length) {
        partes.push(el("div", { class: "previa-botoes" },
          ...botoes.map(b => el("span", { class: "previa-botao" }, `${b.emoji ? b.emoji + " " : ""}${b.texto || "Botão"}`))));
      }

      caixaPrevia.replaceChildren(...partes);
    }

    const msg = txt("mensagem", "Texto acima do embed (opcional)", { multi: true, max: 2000 });
    const autor = txt("autor", "Autor", { max: 256 });
    const autorIcone = txt("autor_icone", "Ícone do autor (link)", { max: 1000, ph: "https://…" });
    const autorUrl = txt("autor_url", "Link do autor", { max: 1000, ph: "https://…" });
    const titulo = txt("titulo", "Título", { max: 256 });
    const tituloUrl = txt("titulo_url", "Link do título", { max: 1000, ph: "https://…" });
    const descricao = txt("descricao", "Descrição", { multi: true, max: 4096 });
    const thumb = txt("thumbnail", "Miniatura (link)", { max: 1000, ph: "https://…" });
    const imagem = txt("imagem", "Imagem grande (link)", { max: 1000, ph: "https://…" });
    const rodape = txt("rodape", "Rodapé", { max: 2048 });
    const rodapeIcone = txt("rodape_icone", "Ícone do rodapé (link)", { max: 1000, ph: "https://…" });

    function montarClassico() {
      const o = { modo: "classico", nome: nomeEmbed.value, canal_id: canal.value || null };
      for (const k of Object.keys(ler)) o[k] = ler[k]();
      o.campos = campos.map(c => ({ nome: c.nome, valor: c.valor, inline: !!c.inline }));
      o.botoes = botoes.map(b => ({ texto: b.texto, url: b.url, emoji: (b.emoji || "").trim() }));
      return o;
    }

    // ----- V2 -----
    let blocos = JSON.parse(JSON.stringify(v2ini.blocos));
    const corV2 = el("input", { type: "color", "aria-label": "Cor do cartão" });
    corV2.value = (v2ini.cor || "#5865F2").toLowerCase();
    corV2.addEventListener("input", previaV2);
    const spoiler = el("input", { type: "checkbox", "aria-label": "Spoiler" });
    spoiler.checked = !!v2ini.spoiler;
    const listaBlocos = el("div", {});
    const caixaPreviaV2 = el("div", { class: "previa" });

    function campoV2(rotulo, controle) { return el("label", { class: "campo" }, el("b", {}, rotulo), controle); }

    function inputV2(valor, max, ph, aoMudar, multi = false) {
      const c = multi ? el("textarea", { rows: "4", maxlength: String(max) }) : el("input", { type: "text", maxlength: String(max) });
      c.value = valor || "";
      if (ph) c.placeholder = ph;
      c.addEventListener("input", () => { aoMudar(c.value); previaV2(); });
      return c;
    }

    function mini(rotulo, onclick, classe = "botao-claro") {
      return el("button", { class: `botao botao-pequeno ${classe}`.trim(), type: "button", onclick }, rotulo);
    }

    function linhaBotaoV2(lista, i, redesenhar) {
      const b = lista[i];

      return el("div", { class: "linha-item" },
        inputV2(b.texto, 80, "Texto do botão", x => { b.texto = x; }),
        inputV2(b.url, 1000, "https://…", x => { b.url = x; }),
        inputV2(b.emoji, 64, "Emoji (opcional)", x => { b.emoji = x; }),
        mini("✕", () => { lista.splice(i, 1); redesenhar(); }));
    }

    function editorBloco(b, i) {
      const cab = el("div", { class: "cab-bloco" },
        el("b", {}, { texto: "📝 Texto", separador: "➖ Separador", imagens: "🖼️ Imagens", secao: "🧩 Seção", botoes: "🔘 Botões" }[b.tipo]),
        el("span", { class: "acoes-bloco" },
          mini("↑", () => { if (i > 0) { [blocos[i - 1], blocos[i]] = [blocos[i], blocos[i - 1]]; desenharBlocos(); } }),
          mini("↓", () => { if (i < blocos.length - 1) { [blocos[i + 1], blocos[i]] = [blocos[i], blocos[i + 1]]; desenharBlocos(); } }),
          mini("✕", () => { blocos.splice(i, 1); desenharBlocos(); })));

      let corpo = [];

      if (b.tipo === "texto") {
        corpo = [campoV2("Texto (aceita markdown do Discord: # título, **negrito**, etc.)", inputV2(b.texto, 4000, "", x => { b.texto = x; }, true))];
      } else if (b.tipo === "separador") {
        const linha = el("input", { type: "checkbox" }); linha.checked = b.linha !== false;
        const grande = el("input", { type: "checkbox" }); grande.checked = !!b.grande;
        linha.addEventListener("change", () => { b.linha = linha.checked; previaV2(); });
        grande.addEventListener("change", () => { b.grande = grande.checked; previaV2(); });
        corpo = [el("label", { class: "mini" }, linha, " mostrar linha"), el("label", { class: "mini" }, grande, " espaço grande")];
      } else if (b.tipo === "imagens") {
        const area = el("div", {});
        const desenhar = () => {
          area.replaceChildren(...b.imagens.map((im, k) => el("div", { class: "linha-item" },
            inputV2(im.url, 1000, "https://… (link da imagem)", x => { im.url = x; }),
            inputV2(im.descricao, 1024, "Descrição (opcional)", x => { im.descricao = x; }),
            mini("✕", () => { b.imagens.splice(k, 1); desenhar(); previaV2(); }))),
            b.imagens.length < 10 ? mini("➕ Imagem", () => { b.imagens.push({ url: "", descricao: "" }); desenhar(); }) : "");
        };
        desenhar();
        corpo = [area];
      } else if (b.tipo === "secao") {
        const acc = el("div", {});
        const tipoAcc = el("select", {}, el("option", { value: "imagem" }, "Imagem ao lado"), el("option", { value: "botao" }, "Botão de link ao lado"));
        tipoAcc.value = b.acessorio.tipo;
        const desenharAcc = () => {
          const a = b.acessorio;
          acc.replaceChildren(a.tipo === "imagem"
            ? campoV2("Link da imagem", inputV2(a.url, 1000, "https://…", x => { a.url = x; }))
            : el("div", { class: "linha-item" },
              inputV2(a.texto, 80, "Texto do botão", x => { a.texto = x; }),
              inputV2(a.url, 1000, "https://…", x => { a.url = x; }),
              inputV2(a.emoji, 64, "Emoji (opcional)", x => { a.emoji = x; })));
        };
        tipoAcc.addEventListener("change", () => {
          b.acessorio = tipoAcc.value === "imagem" ? { tipo: "imagem", url: "" } : { tipo: "botao", texto: "", url: "", emoji: "" };
          desenharAcc(); previaV2();
        });
        desenharAcc();
        corpo = [campoV2("Texto", inputV2(b.texto, 4000, "", x => { b.texto = x; }, true)), campoV2("Item ao lado do texto", tipoAcc), acc];
      } else {
        const area = el("div", {});
        const desenhar = () => {
          area.replaceChildren(...b.botoes.map((_, k) => linhaBotaoV2(b.botoes, k, () => { desenhar(); previaV2(); })),
            b.botoes.length < 5 ? mini("➕ Botão", () => { b.botoes.push({ texto: "", url: "", emoji: "" }); desenhar(); }) : "");
        };
        desenhar();
        corpo = [area];
      }

      return el("div", { class: "bloco-v2" }, cab, ...corpo);
    }

    function desenharBlocos() {
      listaBlocos.replaceChildren(...blocos.map(editorBloco));
      previaV2();
    }

    function novoBloco(tipo) {
      if (blocos.length >= 20) return aviso("O máximo é 20 blocos.", true);

      blocos.push({
        texto: { tipo: "texto", texto: "" },
        separador: { tipo: "separador", linha: true, grande: false },
        imagens: { tipo: "imagens", imagens: [{ url: "", descricao: "" }] },
        secao: { tipo: "secao", texto: "", acessorio: { tipo: "imagem", url: "" } },
        botoes: { tipo: "botoes", botoes: [{ texto: "", url: "", emoji: "" }] }
      }[tipo]);

      desenharBlocos();
    }

    function previaV2() {
      const cartao = el("div", { class: "previa-v2" });
      cartao.style.borderLeftColor = corV2.value;

      for (const b of blocos) {
        if (b.tipo === "texto") cartao.append(el("div", { class: "v2-texto" }, b.texto));
        else if (b.tipo === "separador") cartao.append(el("hr", { class: b.linha === false ? "sem-linha" : "", style: `margin:${b.grande ? 16 : 6}px 0` }));
        else if (b.tipo === "imagens") {
          cartao.append(el("div", { class: "v2-imagens" }, ...b.imagens.filter(i => /^https?:\/\//i.test(i.url || "")).map(i =>
            el("img", { src: i.url, alt: i.descricao || "", referrerpolicy: "no-referrer", loading: "lazy" }))));
        } else if (b.tipo === "secao") {
          const a = b.acessorio;
          cartao.append(el("div", { class: "v2-secao" },
            el("div", { class: "v2-texto" }, b.texto),
            a.tipo === "imagem"
              ? (/^https?:\/\//i.test(a.url || "") ? el("img", { src: a.url, alt: "", referrerpolicy: "no-referrer", loading: "lazy" }) : "")
              : el("span", { class: "previa-botao" }, `${a.emoji ? a.emoji + " " : ""}${a.texto || "Botão"}`)));
        } else {
          cartao.append(el("div", { class: "previa-botoes" }, ...b.botoes.map(x => el("span", { class: "previa-botao" }, `${x.emoji ? x.emoji + " " : ""}${x.texto || "Botão"}`))));
        }
      }

      caixaPreviaV2.replaceChildren(cartao);
    }

    function montarV2Corpo() {
      return {
        modo: "v2", nome: nomeEmbed.value, canal_id: canal.value || null,
        cor: corV2.value.toUpperCase(), spoiler: spoiler.checked,
        blocos: JSON.parse(JSON.stringify(blocos))
      };
    }

    // ----- JSON (colar / copiar) -----
    const caixaJson = el("textarea", { rows: "8", placeholder: "Cole aqui o JSON (do Discohook, de um embed do Discord, ou de uma mensagem V2) ou clique em “Gerar JSON do formulário”." });
    caixaJson.spellcheck = false;

    const importar = el("button", { class: "botao botao-pequeno", type: "button" }, "📥 Preencher o formulário com este JSON");
    importar.addEventListener("click", () => {
      try {
        const r = converterJSON(caixaJson.value);
        aviso(r.aviso || "JSON importado ✓ — confira e envie.", !!r.aviso && r.aviso.startsWith("⚠"));
        editor(e, { ...r, canal: canal.value });
      } catch (er) {
        aviso(er.message, true);
      }
    });

    const gerar = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "📤 Gerar JSON do formulário");
    gerar.addEventListener("click", () => {
      caixaJson.value = JSON.stringify(modo === "v2" ? paraJsonV2(montarV2Corpo()) : paraJsonClassico(montarClassico()), null, 2);
      aviso("JSON gerado ✓ — é só copiar.");
    });

    const copiar = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "📋 Copiar");
    copiar.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(caixaJson.value); aviso("Copiado ✓"); }
      catch { caixaJson.select(); aviso("Selecionei o texto: use Ctrl+C.", true); }
    });

    // ----- abas e envio -----
    const caixaClassico = el("div", {},
      msg,
      el("div", { class: "grade-campos" }, autor, autorIcone, autorUrl),
      el("div", { class: "grade-campos" }, titulo, tituloUrl),
      descricao,
      el("div", { class: "grade-campos" }, thumb, imagem),
      el("div", { class: "grade-campos" }, rodape, rodapeIcone),
      el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "Cor")), cor),
      el("div", { class: "opcao" },
        el("div", { class: "txt" }, el("b", {}, "Mostrar horário"), el("span", {}, "Aparece no rodapé do embed.")),
        el("label", { class: "interruptor" }, hora, el("i"))),
      el("h2", {}, "Campos"), caixaCampos, addCampo,
      el("h2", {}, "Botões de link"), caixaBotoes, addBotao,
      el("h2", {}, "Prévia"), caixaPrevia);

    const caixaV2 = el("div", {},
      el("p", { class: "legenda" }, "Componentes V2: monte a mensagem com blocos (texto, separador, imagens, seção e botões de link) dentro de um cartão."),
      el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, "Cor do cartão")), corV2),
      el("div", { class: "opcao" },
        el("div", { class: "txt" }, el("b", {}, "Marcar como spoiler"), el("span", {}, "O conteúdo fica escondido até clicar.")),
        el("label", { class: "interruptor" }, spoiler, el("i"))),
      el("h2", {}, "Blocos"), listaBlocos,
      el("div", { class: "acoes-cartao" },
        mini("➕ Texto", () => novoBloco("texto")), mini("➕ Separador", () => novoBloco("separador")),
        mini("➕ Imagens", () => novoBloco("imagens")), mini("➕ Seção", () => novoBloco("secao")),
        mini("➕ Botões", () => novoBloco("botoes"))),
      el("h2", {}, "Prévia"), caixaPreviaV2);

    const abas = el("div", { class: "abas-msg", role: "tablist" });

    function desenharAbas() {
      abas.replaceChildren(...[["classico", "🧩 Embed clássico"], ["v2", "✨ Componentes V2"]].map(([m, nome]) =>
        el("button", {
          class: "aba", type: "button", role: "tab", "aria-selected": String(m === modo),
          onclick: () => { modo = m; desenharAbas(); mostrar(); }
        }, nome)));
    }

    function mostrar() {
      caixaClassico.hidden = modo !== "classico";
      caixaV2.hidden = modo !== "v2";
    }

    const enviar = el("button", { class: "botao", type: "button" }, novo ? "📤 Enviar" : "💾 Salvar e atualizar mensagem");
    const cancelar = el("button", { class: "botao botao-claro", type: "button", onclick: lista }, "← Voltar");

    enviar.addEventListener("click", async () => {
      if (!canal.value) return aviso("Escolha o canal onde será enviado.", true);

      enviar.disabled = true;

      try {
        const corpo = modo === "v2" ? montarV2Corpo() : montarClassico();
        d = await chamar(novo ? base_ : `${base_}/${e.id}`, { method: novo ? "POST" : "PUT", body: JSON.stringify(corpo) });
        aviso(novo ? "Enviado ✓" : "Atualizado ✓");
        lista();
      } catch (er) {
        enviar.disabled = false;
        aviso(er.message, true);
      }
    });

    alvo.replaceChildren(
      el("h2", {}, novo ? "Novo embed" : "Editar embed"),
      abas,
      el("div", { class: "grade-campos" },
        el("label", { class: "campo" }, el("b", {}, "Nome (só para você se organizar)"), nomeEmbed),
        el("label", { class: "campo" }, el("b", {}, "Canal"), canal)),
      !novo ? el("p", { class: "legenda" }, "Se trocar entre clássico e V2, a mensagem antiga é apagada e uma nova é enviada.") : "",
      caixaClassico, caixaV2,
      el("details", { class: "cartao-embed bloco" },
        el("summary", {}, el("b", {}, "📥 Importar / exportar JSON")),
        el("p", { class: "legenda" }, "Cole um JSON para preencher o formulário, ou gere o JSON do que você montou para guardar/compartilhar."),
        caixaJson,
        el("div", { class: "acoes-cartao" }, importar, gerar, copiar)),
      el("div", { class: "acoes" }, cancelar, enviar)
    );

    if (sobre?.canal) canal.value = sobre.canal;

    desenharCampos();
    desenharBotoes();
    previa();
    desenharBlocos();
    desenharAbas();
    mostrar();
  }

  lista();
}


// ---------- YouTube ----------

async function secaoYouTube(id, alvo) {
  const base = `/api/guilds/${id}/youtube`;
  let d = await chamar(base);

  function seletor(valor) {
    const s = el("select", {}, el("option", { value: "" }, "— escolha um canal —"),
      ...d.canais.map(c => el("option", { value: c.id }, "#" + c.nome)));
    s.value = valor || "";
    return s;
  }

  // roda uma ação com o botão travado e já redesenha a tela com a resposta
  async function agir(botao, caminho, metodo, corpo, ok, redesenhar = true) {
    botao.disabled = true;

    try {
      const r = await chamar(caminho, { method: metodo, body: corpo ? JSON.stringify(corpo) : undefined });
      d = r;
      aviso(typeof ok === "function" ? ok(r.resultado) : ok);
      if (redesenhar) desenhar();
      return true;
    } catch (e) {
      aviso(e.message, true);
      return false;
    } finally {
      botao.disabled = false;
    }
  }

  function formularioAdicionar() {
    const canal = el("input", { type: "text", maxlength: "300", placeholder: "https://youtube.com/@nome, @nome ou UC…" });
    const destino = seletor("");
    const msg = el("textarea", { rows: "3", maxlength: "2000" });
    msg.value = d.mensagemPadrao;
    const botao = el("button", { class: "botao", type: "button" }, "➕ Adicionar canal");

    botao.addEventListener("click", async () => {
      if (!canal.value.trim()) return aviso("Informe o canal do YouTube.", true);
      if (!destino.value) return aviso("Escolha o canal do Discord onde os avisos serão enviados.", true);

      botao.textContent = "Procurando o canal…";

      const feito = await agir(botao, base, "POST", { canal: canal.value, destino_id: destino.value, mensagem: msg.value },
        r => `Canal “${r?.nome}” adicionado ✓`);

      if (!feito) botao.textContent = "➕ Adicionar canal";
    });

    return el("div", { class: "cartao-embed bloco" },
      el("b", {}, "Adicionar canal do YouTube"),
      el("label", { class: "campo" }, el("b", {}, "Canal do YouTube"), canal),
      el("label", { class: "campo" }, el("b", {}, "Enviar os avisos em"), destino),
      el("label", { class: "campo" }, el("b", {}, "Mensagem"), msg,
        el("span", {}, "Variáveis: {link} (obrigatória), {titulo} e {canal}.")),
      el("div", { class: "acoes-cartao" }, botao));
  }

  function cartao(i) {
    const destino = seletor(i.destino_id);
    const msg = el("textarea", { rows: "3", maxlength: "2000" });
    msg.value = i.mensagem;

    const salvar = el("button", { class: "botao botao-pequeno", type: "button" }, "💾 Salvar");
    const testar = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "🧪 Testar");
    const remover = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "🗑️ Remover");

    salvar.addEventListener("click", () => {
      if (!destino.value) return aviso("Escolha o canal do Discord.", true);
      agir(salvar, `${base}/${i.id}`, "PUT", { destino_id: destino.value, mensagem: msg.value }, "Salvo ✓", false);
    });

    testar.addEventListener("click", () =>
      agir(testar, `${base}/${i.id}/testar`, "POST", null, r => `Teste enviado em #${r?.destino} ✓ (usa a mensagem salva)`, false));

    remover.addEventListener("click", () => {
      if (!confirm(`Remover “${i.canal_nome}”? O bot para de avisar os vídeos desse canal.`)) return;
      agir(remover, `${base}/${i.id}`, "DELETE", null, "Canal removido ✓");
    });

    return el("div", { class: "cartao-embed bloco" },
      el("a", { href: i.canal_url, target: "_blank", rel: "noopener noreferrer" }, el("b", {}, "📺 " + i.canal_nome)),
      el("label", { class: "campo" }, el("b", {}, "Enviar os avisos em"), destino),
      el("label", { class: "campo" }, el("b", {}, "Mensagem"), msg,
        el("span", {}, "Variáveis: {link} (obrigatória), {titulo} e {canal}.")),
      el("div", { class: "acoes-cartao" }, salvar, testar, remover));
  }

  function desenhar() {
    alvo.replaceChildren(
      el("p", { class: "legenda" }, `Avisa no Discord quando um canal do YouTube posta vídeo novo. O bot confere a cada ${d.intervaloMin} minutos e só avisa vídeos publicados daqui pra frente. Até ${d.max} canais por servidor (${d.inscricoes.length}/${d.max}).`),
      ...d.inscricoes.map(cartao),
      d.inscricoes.length < d.max ? formularioAdicionar() : el("div", { class: "aviso" }, "Limite de canais atingido. Remova um para adicionar outro.")
    );
  }

  desenhar();
}


// ---------- Registro ----------

async function secaoRegistro(id, alvo) {
  const base = `/api/guilds/${id}/registro`;
  let d = await chamar(base);

  const ESTILOS = { PRIMARY: "Azul", SECONDARY: "Cinza", SUCCESS: "Verde", DANGER: "Vermelho" };

  function seletorCanal(valor) {
    const s = el("select", {}, el("option", { value: "" }, "— escolha um canal —"),
      ...d.canais.map(c => el("option", { value: c.id }, "#" + c.nome)));
    s.value = valor || "";
    return s;
  }

  function seletorCargo(valor, vazio) {
    const s = el("select", {}, el("option", { value: "" }, vazio),
      ...d.cargos.map(c => {
        const o = el("option", { value: c.id }, c.nome + (c.gerenciavel ? "" : " (acima do meu cargo)"));
        if (!c.gerenciavel) o.disabled = true;
        return o;
      }));
    s.value = valor || "";
    return s;
  }

  function campo(titulo, controle, dica) {
    return el("label", { class: "campo" }, el("b", {}, titulo), controle, dica ? el("span", {}, dica) : "");
  }

  function texto(valor, max, ph = "") {
    const c = el("input", { type: "text", maxlength: String(max) });
    c.value = valor || "";
    if (ph) c.placeholder = ph;
    return c;
  }

  function area(valor, max) {
    const c = el("textarea", { rows: "3", maxlength: String(max) });
    c.value = valor || "";
    return c;
  }

  function corInput(valor) {
    const c = el("input", { type: "color" });
    c.value = (valor || "#5865F2").toLowerCase();
    return c;
  }

  // chama a API, atualiza os dados e redesenha tudo
  async function agir(botao, caminho, metodo, corpo, ok, redesenhar = true) {
    if (botao) botao.disabled = true;

    try {
      d = await chamar(`${base}${caminho}`, { method: metodo, body: corpo ? JSON.stringify(corpo) : undefined });
      if (ok) aviso(typeof ok === "function" ? ok(d.resultado) : ok);
      if (redesenhar) desenhar();
      return true;
    } catch (e) {
      aviso(e.message, true);
      return false;
    } finally {
      if (botao) botao.disabled = false;
    }
  }

  function botaoAcao(rotulo, classe, onclick) {
    const b = el("button", { class: `botao botao-pequeno ${classe}`.trim(), type: "button" }, rotulo);
    b.addEventListener("click", () => onclick(b));
    return b;
  }

  // ----- configurações gerais -----
  function blocoGeral() {
    const canal = seletorCanal(d.painel.canal_id);
    const cargo = seletorCargo(d.painel.cargo_id, "— nenhum —");
    const perguntas = el("input", { type: "checkbox", "aria-label": "Perguntas em sequência" });
    perguntas.checked = d.painel.perguntas;

    const salvar = botaoAcao("💾 Salvar", "", b => agir(b, "/painel", "PUT", {
      canal_id: canal.value || null, cargo_id: cargo.value || null, perguntas: perguntas.checked
    }, "Salvo ✓"));

    const publicar = botaoAcao(d.painel.publicado ? "📢 Atualizar painel" : "📢 Publicar painel", "botao-claro", async b => {
      if (!canal.value) return aviso("Escolha o canal do painel primeiro.", true);

      b.disabled = true;

      // salva as escolhas antes de publicar
      const ok = await agir(null, "/painel", "PUT", { canal_id: canal.value, cargo_id: cargo.value || null, perguntas: perguntas.checked }, "", false);

      if (ok) await agir(null, "/publicar", "POST", null, r => (r?.atualizado ? "Painel atualizado ✓" : "Painel publicado ✓"));

      b.disabled = false;
    });

    return el("div", { class: "cartao-embed bloco" },
      el("b", {}, "⚙️ Geral"),
      el("p", { class: "legenda" }, d.painel.publicado ? "✅ O painel já está publicado." : "⚠️ O painel ainda não foi publicado."),
      campo("Canal do painel", canal, "Onde a mensagem com o botão de registro fica."),
      campo("Cargo depois do registro", cargo, "Dado a quem concluir o registro (o cargo do bot precisa estar acima dele)."),
      el("div", { class: "opcao" },
        el("div", { class: "txt" }, el("b", {}, "Perguntas em sequência"),
          el("span", {}, "Ligado: cada página vira uma pergunta, uma por vez. Desligado: o 1º botão conclui o registro.")),
        el("label", { class: "interruptor" }, perguntas, el("i"))),
      el("div", { class: "acoes-cartao" }, salvar, publicar));
  }

  // ----- painel inicial -----
  function blocoPainel() {
    const p = d.painel;
    const titulo = texto(p.titulo, 256), url = texto(p.titulo_url, 1000, "https://…"), desc = area(p.descricao, 4096);
    const cor = corInput(p.cor), img = texto(p.imagem, 1000, "https://…"), thumb = texto(p.thumbnail, 1000, "https://…");
    const rod = texto(p.rodape, 2048), rodIc = texto(p.rodape_icone, 1000, "https://…"), btn = texto(p.botao_texto, 80);

    const salvar = botaoAcao("💾 Salvar painel inicial", "", b => agir(b, "/painel", "PUT", {
      titulo: titulo.value, titulo_url: url.value, descricao: desc.value, cor: cor.value.toUpperCase(),
      imagem: img.value, thumbnail: thumb.value, rodape: rod.value, rodape_icone: rodIc.value, botao_texto: btn.value
    }, "Painel inicial salvo ✓ (a mensagem publicada também foi atualizada)"));

    return el("details", { class: "cartao-embed bloco" },
      el("summary", {}, el("b", {}, "🎨 Painel inicial (mensagem com o botão)")),
      campo("Título", titulo), campo("Link do título", url),
      campo("Descrição", desc, "Se ficar vazia, aparece o texto padrão."),
      campo("Cor", cor), campo("Imagem grande (link)", img), campo("Miniatura (link)", thumb),
      campo("Rodapé", rod), campo("Ícone do rodapé (link)", rodIc),
      campo("Texto do botão", btn),
      el("div", { class: "acoes-cartao" }, salvar));
  }

  // ----- páginas -----
  function blocoPagina(pg) {
    const titulo = texto(pg.titulo, 256), url = texto(pg.titulo_url, 1000, "https://…"), desc = area(pg.descricao, 4096);
    const cor = corInput(pg.cor), img = texto(pg.imagem, 1000, "https://…"), thumb = texto(pg.thumbnail, 1000, "https://…");
    const rod = texto(pg.rodape, 2048), rodIc = texto(pg.rodape_icone, 1000, "https://…");
    const opc = el("input", { type: "checkbox", "aria-label": "Pergunta opcional" });
    opc.checked = pg.opcional;

    const salvar = botaoAcao("💾 Salvar página", "", b => agir(b, `/paginas/${pg.numero}`, "PUT", {
      titulo: titulo.value, titulo_url: url.value, descricao: desc.value, cor: cor.value.toUpperCase(),
      imagem: img.value, thumbnail: thumb.value, rodape: rod.value, rodape_icone: rodIc.value, opcional: opc.checked
    }, `Página ${pg.numero} salva ✓`));

    const ultima = d.paginas[d.paginas.length - 1].numero === pg.numero && pg.numero > 1;
    const remover = ultima ? botaoAcao("🗑️ Remover página", "botao-claro", b => {
      if (!confirm(`Remover a página ${pg.numero} e os botões dela?`)) return;
      agir(b, `/paginas/${pg.numero}`, "DELETE", null, "Página removida ✓");
    }) : "";

    return el("details", { class: "cartao-embed bloco" },
      el("summary", {}, el("b", {}, `📄 Página ${pg.numero}`), el("span", { class: "resumo" }, ` — ${pg.titulo || "sem título"} • ${pg.botoes.length} botão(ões)`)),
      campo("Título", titulo), campo("Link do título", url), campo("Descrição", desc),
      campo("Cor", cor), campo("Imagem grande (link)", img), campo("Miniatura (link)", thumb),
      campo("Rodapé", rod), campo("Ícone do rodapé (link)", rodIc),
      el("div", { class: "opcao" },
        el("div", { class: "txt" }, el("b", {}, "Pergunta opcional"), el("span", {}, "No modo perguntas, aparece o botão “Pular”.")),
        el("label", { class: "interruptor" }, opc, el("i"))),
      el("div", { class: "acoes-cartao" }, salvar, remover),
      el("h2", {}, "Botões desta página"),
      ...pg.botoes.map(b => linhaBotao(pg, b)),
      pg.botoes.length < d.maxBotoes ? novoBotao(pg) : el("p", { class: "legenda" }, `Limite de ${d.maxBotoes} botões nesta página.`));
  }

  function controlesBotao(b) {
    const t = texto(b?.texto, 80), e = texto(b?.emoji, 100, "Emoji");
    const est = el("select", {}, ...d.estilos.map(s => el("option", { value: s }, ESTILOS[s] || s)));
    est.value = b?.estilo || "PRIMARY";
    const car = seletorCargo(b?.cargo_id, "Sem cargo");
    return { t, e, est, car, corpo: () => ({ texto: t.value, emoji: e.value, estilo: est.value, cargo_id: car.value || null }) };
  }

  function linhaBotao(pg, b) {
    const c = controlesBotao(b);

    return el("div", { class: "linha-botao" },
      c.t, c.e, c.est, c.car,
      botaoAcao("💾", "", x => agir(x, `/botoes/${b.id}`, "PUT", c.corpo(), "Botão salvo ✓", false)),
      botaoAcao("🗑️", "botao-claro", x => {
        if (!confirm(`Remover o botão “${b.texto}”?`)) return;
        agir(x, `/botoes/${b.id}`, "DELETE", null, "Botão removido ✓");
      }));
  }

  function novoBotao(pg) {
    const c = controlesBotao(null);
    c.t.placeholder = "Texto do botão";

    return el("div", { class: "linha-botao novo" },
      c.t, c.e, c.est, c.car,
      botaoAcao("➕ Adicionar", "", x => {
        if (!c.t.value.trim()) return aviso("Escreva o texto do botão.", true);
        agir(x, `/paginas/${pg.numero}/botoes`, "POST", c.corpo(), "Botão criado ✓");
      }));
  }

  function desenhar() {
    // lembra quais blocos estavam abertos
    const abertos = new Set([...alvo.querySelectorAll("details[open]")].map(x => x.dataset.chave));

    const paginas = d.paginas.map(blocoPagina);
    const painel = blocoPainel();

    painel.dataset.chave = "painel";
    paginas.forEach((p, i) => { p.dataset.chave = `p${d.paginas[i].numero}`; });
    [painel, ...paginas].forEach(x => { if (abertos.has(x.dataset.chave)) x.open = true; });

    const adicionar = botaoAcao("➕ Adicionar página", "", b => agir(b, "/paginas", "POST", null, r => `Página ${r?.numero} criada ✓`));
    if (d.paginas.length >= d.maxPaginas) adicionar.disabled = true;

    const excluir = botaoAcao("🗑️ Excluir todo o sistema de registro", "botao-claro", b => {
      if (!confirm("Excluir TODAS as páginas, botões e o registro dos membros, e apagar o painel publicado? Isso não pode ser desfeito.")) return;
      agir(b, "", "DELETE", null, "Sistema de registro excluído ✓");
    });

    alvo.replaceChildren(
      el("p", { class: "legenda" }, "Configure o registro de membros: o painel inicial, as páginas (ou perguntas) e os botões que dão cargos. É o antigo /registrar, agora aqui no site."),
      blocoGeral(),
      painel,
      el("h2", {}, `Páginas (${d.paginas.length}/${d.maxPaginas})`),
      ...paginas,
      el("div", { class: "acoes-cartao" }, adicionar),
      el("h2", {}, "Zona de perigo"),
      el("div", { class: "acoes-cartao" }, excluir)
    );
  }

  desenhar();
}


// ---------- Módulos genéricos (Automod, Aniversários, Starboard) ----------
// O servidor manda o "esquema" dos campos e o formulário é montado a partir dele.
async function secaoModulo(id, alvo, nome) {
  const base = `/api/guilds/${id}/modulo/${nome}`;
  const d = await chamar(base);
  const campos = [];
  const partes = [];

  const opcoesCanais = () => d.canais.map(x => el("option", { value: x.id }, "#" + x.nome));
  const opcoesCargos = () => d.cargos.map(x => el("option", { value: x.id }, x.nome));

  // lista de caixinhas (cargos/canais com escolha múltipla)
  const multipla = (itens, selecionados, prefixo) => {
    const marcados = new Set(selecionados || []);
    const caixas = itens.map(x => {
      const i = el("input", { type: "checkbox", value: x.id });
      i.checked = marcados.has(x.id);

      return el("label", { class: "legenda", style: "display:block" }, i, " " + prefixo + x.nome);
    });
    const caixa = el("div", { style: "max-height:180px;overflow:auto;padding:8px 10px;border:1px solid var(--borda);border-radius:10px" },
      ...(caixas.length ? caixas : [el("span", { class: "legenda" }, "Nada disponível.")]));
    caixa.valor = () => caixas.filter(l => l.querySelector("input").checked).map(l => l.querySelector("input").value);

    return caixa;
  };

  for (const c of d.esquema) {
    const atual = d.config[c.chave];
    let input;
    let ler;

    if (c.tipo === "bool") {
      input = el("input", { type: "checkbox" });
      input.checked = !!atual;
      ler = () => input.checked;
    } else if (c.tipo === "numero") {
      input = el("input", { type: "number", min: String(c.min), max: String(c.max), value: String(atual) });
      ler = () => Number(input.value);
    } else if (c.tipo === "texto") {
      input = el("input", { type: "text", maxlength: String(c.max_len || 200), value: atual || "" });
      ler = () => input.value;
    } else if (c.tipo === "select") {
      input = el("select", {}, ...c.opcoes.map(o => el("option", { value: o.valor }, o.nome)));
      input.value = atual;
      ler = () => input.value;
    } else if (c.tipo === "canal") {
      input = el("select", {}, el("option", { value: "" }, "— nenhum —"), ...opcoesCanais());
      input.value = atual || "";
      ler = () => input.value;
    } else if (c.tipo === "cargo") {
      input = el("select", {}, el("option", { value: "" }, "— nenhum —"), ...opcoesCargos());
      input.value = atual || "";
      ler = () => input.value;
    } else if (c.tipo === "cargos") {
      input = multipla(d.cargos, atual, "");
      ler = () => input.valor();
    } else if (c.tipo === "canais") {
      input = multipla(d.canais, atual, "#");
      ler = () => input.valor();
    } else {
      input = el("textarea", { rows: "5", placeholder: "Um por linha" });
      input.value = (atual || []).join("\n");
      ler = () => input.value;
    }

    campos.push({ chave: c.chave, ler });

    if (c.secao) partes.push(el("h3", {}, c.secao));

    partes.push(c.tipo === "bool"
      ? el("label", { class: "legenda", style: "display:block;margin:8px 0" }, input, " ", el("b", {}, c.rotulo), c.dica ? el("span", {}, " — " + c.dica) : "")
      : el("label", { class: "campo" }, el("b", {}, c.rotulo), input, c.dica ? el("span", {}, c.dica) : ""));
  }

  const salvar = el("button", { class: "botao", type: "button" }, "💾 Salvar");

  salvar.addEventListener("click", async () => {
    salvar.disabled = true;

    try {
      await chamar(base, { method: "PUT", body: JSON.stringify(Object.fromEntries(campos.map(c => [c.chave, c.ler()]))) });
      aviso("Salvo ✓");
    } catch (e) {
      aviso(e.message, true);
    }

    salvar.disabled = false;
  });

  alvo.replaceChildren(
    el("h2", {}, d.titulo),
    el("p", { class: "legenda" }, d.intro),
    ...partes,
    el("div", { class: "acoes" }, salvar));
}

// ---------- Contadores ----------

async function secaoContadores(id, alvo) {
  const base = `/api/guilds/${id}/contadores`;
  let d = await chamar(base);

  function seletorTipo(valor) {
    const s = el("select", {}, ...d.tipos.map(t => el("option", { value: t.valor }, t.nome)));
    s.value = valor || "membros";
    return s;
  }

  function textoCampo(valor) {
    const c = el("input", { type: "text", maxlength: "80", placeholder: "👤 Membros:" });
    c.value = valor || "";
    return c;
  }

  async function agir(botao, caminho, metodo, corpo, ok) {
    botao.disabled = true;

    try {
      d = await chamar(`${base}${caminho}`, { method: metodo, body: corpo ? JSON.stringify(corpo) : undefined });
      const r = d.resultado;
      aviso(r?.aviso || (typeof ok === "function" ? ok(r) : ok), !!r?.aviso);
      desenhar();
    } catch (e) {
      aviso(e.message, true);
    } finally {
      botao.disabled = false;
    }
  }

  function botao(rotulo, classe, onclick) {
    const b = el("button", { class: `botao botao-pequeno ${classe}`.trim(), type: "button" }, rotulo);
    b.addEventListener("click", () => onclick(b));
    return b;
  }

  function cartao(c) {
    const tipo = seletorTipo(c.tipo);
    const texto = textoCampo(c.texto);

    return el("div", { class: "cartao-embed bloco" },
      el("b", {}, c.existe ? `${c.canal_tipo === "Categoria" ? "📁" : "🔊"} ${c.canal_nome}` : "⚠️ Canal apagado"),
      c.existe ? "" : el("p", { class: "legenda" }, "Esse canal não existe mais. O bot vai esquecer este contador na próxima atualização, ou remova agora."),
      el("label", { class: "campo" }, el("b", {}, "O que contar"), tipo),
      el("label", { class: "campo" }, el("b", {}, "Texto do começo"), texto,
        el("span", {}, "O número entra depois do texto. Se usar {numero}, ele entra naquele lugar.")),
      el("div", { class: "acoes-cartao" },
        c.existe ? botao("💾 Salvar", "", b => {
          if (!texto.value.trim()) return aviso("Escreva o texto do começo.", true);
          agir(b, `/${c.canal_id}`, "PUT", { tipo: tipo.value, texto: texto.value }, r => `Salvo ✓ — o canal agora se chama “${r?.nome}”`);
        }) : "",
        botao("🗑️ Remover", "botao-claro", b => {
          if (!confirm("Remover este contador? O canal continua existindo, só para de ser atualizado.")) return;
          agir(b, `/${c.canal_id}`, "DELETE", null, "Contador removido ✓");
        })));
  }

  function formulario() {
    const canal = el("select", {}, el("option", { value: "" }, "— escolha um canal de voz ou categoria —"),
      ...d.canais.map(c => el("option", { value: c.id }, `${c.tipo === "Categoria" ? "📁" : "🔊"} ${c.nome}`)));
    const tipo = seletorTipo("membros");
    const texto = textoCampo("");

    return el("div", { class: "cartao-embed bloco" },
      el("b", {}, "Novo contador"),
      el("label", { class: "campo" }, el("b", {}, "Canal"), canal,
        el("span", {}, "Crie antes um canal de voz (ou categoria) no Discord; ele vai virar o contador. Canais de texto não servem.")),
      el("label", { class: "campo" }, el("b", {}, "O que contar"), tipo),
      el("label", { class: "campo" }, el("b", {}, "Texto do começo"), texto,
        el("span", {}, "Ex.: 👤 Membros:  → o canal vira “👤 Membros: 128”.")),
      el("div", { class: "acoes-cartao" },
        botao("➕ Criar contador", "", b => {
          if (!canal.value) return aviso("Escolha o canal.", true);
          if (!texto.value.trim()) return aviso("Escreva o texto do começo.", true);
          agir(b, "", "POST", { canal_id: canal.value, tipo: tipo.value, texto: texto.value }, r => `Contador criado ✓ — “${r?.nome}”`);
        })));
  }

  function desenhar() {
    alvo.replaceChildren(
      el("p", { class: "legenda" }, `Canais que mostram números do servidor (membros, bots, canais…) e se atualizam sozinhos a cada 10 minutos — limite do Discord para renomear canais. Até ${d.max} por servidor (${d.contadores.length}/${d.max}).`),
      ...(d.contadores.length ? [el("div", { class: "acoes-topo" },
        botao("🔄 Atualizar agora", "botao-claro", b => agir(b, "/atualizar", "POST", null, "Contadores atualizados ✓")))] : []),
      ...d.contadores.map(cartao),
      d.contadores.length < d.max
        ? (d.canais.length ? formulario() : el("div", { class: "aviso" }, "Não há canais de voz ou categorias livres. Crie um no Discord para virar contador."))
        : el("div", { class: "aviso" }, "Limite de contadores atingido. Remova um para criar outro.")
    );
  }

  desenhar();
}


// ---------- Estatísticas do servidor ----------

function svgEl(tag, attrs = {}, ...filhos) {
  const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  for (const f of filhos) if (f != null) n.append(f);
  return n;
}

function bonito(max) {
  if (max <= 5) return 5;
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  return Math.ceil(max / p) * p;
}

// grade + eixos comuns. Devolve {g, x(i), y(v), topo}
function baseGrafico(rotulos, max, barras, larg = 380, alt = 220) {
  const m = { e: 38, d: 18, t: 10, b: 28 };
  const topo = bonito(max);
  const w = larg - m.e - m.d, h = alt - m.t - m.b;
  const n = rotulos.length;
  const g = svgEl("svg", { viewBox: `0 0 ${larg} ${alt}`, class: "grafico", role: "img", preserveAspectRatio: "xMidYMid meet" });
  const x = i => m.e + (n === 1 ? w / 2 : (i * w) / (n - 1));
  const xb = i => m.e + (i + 0.5) * (w / n);
  const y = v => m.t + h - (v / topo) * h;

  for (let k = 0; k <= 4; k++) {
    const v = (topo / 4) * k;
    g.append(svgEl("line", { x1: m.e, x2: larg - m.d, y1: y(v), y2: y(v), class: "grade" }),
      Object.assign(svgEl("text", { x: m.e - 6, y: y(v) + 4, "text-anchor": "end", class: "eixo" }), { textContent: Number(Math.round(v)).toLocaleString("pt-BR") }));
  }

  const passo = Math.ceil(n / 6);
  rotulos.forEach((r, i) => {
    if (i % passo === 0 || i === n - 1) g.append(Object.assign(svgEl("text", { x: barras ? xb(i) : x(i), y: alt - 8, "text-anchor": "middle", class: "eixo" }), { textContent: r }));
  });

  return { g, x, xb, y, m, w, h, n, base: m.t + h };
}

function graficoLinha(pontos, rotulos, cor) {
  const c = baseGrafico(rotulos, Math.max(...pontos, 1), false);
  const coords = pontos.map((v, i) => [c.x(i), c.y(v)]);
  const linha = coords.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  c.g.append(
    svgEl("path", { d: `${linha} L${coords.at(-1)[0]},${c.base} L${coords[0][0]},${c.base} Z`, fill: cor, opacity: ".15" }),
    svgEl("path", { d: linha, fill: "none", stroke: cor, "stroke-width": "2.5", "stroke-linejoin": "round" }),
    ...coords.map(([x, y], i) => svgEl("circle", { cx: x, cy: y, r: pontos.length > 15 ? 2 : 3.5, fill: cor }, svgEl("title", {}, Object.assign(document.createTextNode(`${rotulos[i]}: ${pontos[i].toLocaleString("pt-BR")}`)))))
  );
  return c.g;
}

function graficoBarras(series, rotulos) {
  const max = Math.max(...series.flatMap(s => s.valores), 1);
  const c = baseGrafico(rotulos, max, true);
  const largTotal = c.w / c.n * 0.8;
  const larg = largTotal / series.length;

  series.forEach((s, si) => s.valores.forEach((v, i) => {
    const xi = c.xb(i) - largTotal / 2 + si * larg;
    c.g.append(svgEl("rect", { x: xi, y: c.y(v), width: Math.max(larg - 1, 1), height: Math.max(c.base - c.y(v), 0), fill: s.cor, rx: 2 },
      svgEl("title", {}, document.createTextNode(`${rotulos[i]} • ${s.nome}: ${v.toLocaleString("pt-BR")}`))));
  }));

  return c.g;
}

async function secaoEstatisticas(id, alvo) {
  let dias = 7;
  const corpo = el("div", {});
  const seletor = el("div", { class: "abas-msg", role: "tablist" });

  const dd = d => d.slice(8, 10) + "/" + d.slice(5, 7);
  const n = v => Number(v).toLocaleString("pt-BR");

  function cartaoNumero(titulo, valor, extra) {
    return el("div", { class: "est-num" }, el("span", { class: "legenda" }, titulo), el("b", {}, n(valor)), extra ? el("span", { class: "legenda" }, extra) : "");
  }

  function bloco(titulo, conteudo, legenda) {
    return el("div", { class: "cartao-embed bloco" }, el("b", {}, titulo), ...(legenda ? [legenda] : []), conteudo);
  }

  function legendaCores(itens) {
    return el("div", { class: "est-legenda" }, ...itens.map(([nome, cor]) => el("span", {}, el("i", { style: `background:${cor}` }), nome)));
  }

  function ranking(lista, vazio) {
    if (!lista.length) return el("p", { class: "legenda" }, vazio);
    const max = Math.max(...lista.map(x => x.qtd), 1);

    return el("div", { class: "est-rank" }, ...lista.map((x, i) => el("div", { class: "est-linha" },
      el("span", { class: "est-pos" }, String(i + 1)),
      ...(x.avatar !== undefined ? [x.avatar ? el("img", { src: x.avatar, alt: "", width: 24, height: 24, loading: "lazy" }) : el("span", { class: "est-pos" }, "·")] : []),
      el("span", { class: "est-nome" }, x.avatar !== undefined ? x.nome : "#" + x.nome),
      el("span", { class: "est-barra" }, el("i", { style: `width:${Math.max((x.qtd / max) * 100, 3)}%` })),
      el("b", {}, n(x.qtd)))));
  }

  async function carregar() {
    corpo.replaceChildren(el("p", { class: "legenda" }, "Carregando…"));
    const d = await chamar(`/api/guilds/${id}/estatisticas?dias=${dias}`);
    const rot = d.serie.map(x => dd(x.dia));
    const saldo = d.totais.entradas - d.totais.saidas;
    const AZUL = "#5865F2", VERDE = "#2ECC71", VERM = "#ED4245";
    const hrot = d.horas.map((_, i) => String(i).padStart(2, "0") + "h");
    const pico = d.horas.indexOf(Math.max(...d.horas));

    corpo.replaceChildren(
      el("div", { class: "est-nums" },
        cartaoNumero("👥 Membros", d.membros),
        cartaoNumero("💬 Mensagens", d.totais.mensagens, `em ${d.dias} dias`),
        cartaoNumero("📥 Entradas", d.totais.entradas),
        cartaoNumero("📤 Saídas", d.totais.saidas, `saldo ${saldo >= 0 ? "+" : ""}${n(saldo)}`)),
      bloco("💬 Mensagens por dia", graficoLinha(d.serie.map(x => x.mensagens), rot, AZUL)),
      bloco("👥 Entradas e saídas por dia", graficoBarras([
        { nome: "Entradas", cor: VERDE, valores: d.serie.map(x => x.entradas) },
        { nome: "Saídas", cor: VERM, valores: d.serie.map(x => x.saidas) }], rot),
        legendaCores([["Entradas", VERDE], ["Saídas", VERM]])),
      bloco("🕒 Horários mais movimentados", graficoBarras([{ nome: "Mensagens", cor: AZUL, valores: d.horas }], hrot),
        d.horas[pico] ? el("p", { class: "legenda" }, `Horário de pico (Brasília): ${hrot[pico]}`) : null),
      bloco("📺 Canais mais ativos", ranking(d.canais, "Ainda sem dados.")),
      bloco("🏅 Quem mais conversa", ranking(d.pessoas, "Ainda sem dados.")),
      el("p", { class: "legenda" }, "O bot só conta mensagens (nunca guarda o texto) a partir de quando esta versão entrou no ar. Horários em Brasília."));
  }

  function desenharSeletor() {
    seletor.replaceChildren(...[[7, "7 dias"], [30, "30 dias"]].map(([v, nome]) =>
      el("button", { class: "aba", type: "button", role: "tab", "aria-selected": String(v === dias), onclick: () => { dias = v; desenharSeletor(); carregar().catch(e => corpo.replaceChildren(el("div", { class: "aviso erro" }, e.message))); } }, nome)));
  }

  alvo.replaceChildren(seletor, corpo);
  desenharSeletor();
  await carregar();
}

// ---------- Loja do servidor ----------

async function secaoLoja(id, alvo) {
  const base = `/api/guilds/${id}/loja`;
  let d = await chamar(base);

  async function agir(botao, caminho, metodo, corpo, ok) {
    botao.disabled = true;

    try {
      d = await chamar(`${base}${caminho}`, { method: metodo, body: corpo ? JSON.stringify(corpo) : undefined });
      aviso(ok);
      desenhar();
    } catch (e) {
      aviso(e.message, true);
    } finally {
      botao.disabled = false;
    }
  }

  function botao(rotulo, classe, onclick) {
    const b = el("button", { class: `botao botao-pequeno ${classe}`.trim(), type: "button" }, rotulo);
    b.addEventListener("click", () => onclick(b));
    return b;
  }

  const entrada = (tipo, valor, extra = {}) => { const i = el("input", { type: tipo, ...extra }); i.value = valor ?? ""; return i; };
  const rotulo = (nome, input, dica) => el("label", { class: "campo" }, el("b", {}, nome), input, dica ? el("span", {}, dica) : "");

  function cartao(i) {
    const nome = entrada("text", i.nome, { maxlength: "60" });
    const desc = entrada("text", i.descricao, { maxlength: "200" });
    const preco = entrada("number", i.preco, { min: "1" });
    const estoque = entrada("number", i.estoque ?? "", { min: "1", placeholder: "ilimitado" });
    const ativo = el("input", { type: "checkbox" });
    ativo.checked = i.ativo;

    const cargoSel = i.tipo === "cargo" ? el("select", {}, ...(
      d.cargos.some(c => c.id === i.cargo_id) ? [] : [el("option", { value: i.cargo_id }, i.cargo_nome ? `${i.cargo_nome} (indisponível)` : "⚠️ cargo apagado")]
    ).concat(d.cargos.map(c => el("option", { value: c.id }, c.nome)))) : null;
    if (cargoSel) cargoSel.value = i.cargo_id;

    return el("div", { class: "cartao-embed bloco" },
      el("b", {}, `${i.tipo === "cargo" ? "🎭" : "🎁"} ${i.nome}`),
      el("span", { class: "legenda" }, ` ${i.vendidos} vendido(s)`),
      rotulo("Nome", nome), rotulo("Descrição", desc), rotulo("Preço (moedas)", preco),
      ...(cargoSel ? [rotulo("Cargo entregue", cargoSel)] : []),
      rotulo("Estoque", estoque, "Vazio = ilimitado."),
      el("label", { class: "legenda" }, ativo, " À venda"),
      el("div", { class: "acoes-cartao" },
        botao("💾 Salvar", "", b => agir(b, `/${i.id}`, "PUT", {
          nome: nome.value, descricao: desc.value, preco: preco.value, estoque: estoque.value,
          ativo: ativo.checked, ...(cargoSel ? { cargo_id: cargoSel.value } : {})
        }, "Item salvo ✓")),
        botao("🗑️ Remover", "botao-claro", b => {
          if (!confirm("Remover este item da loja? Cargos que já foram entregues continuam com as pessoas.")) return;
          agir(b, `/${i.id}`, "DELETE", null, "Item removido ✓");
        })));
  }

  function formulario() {
    const tipo = el("select", {}, el("option", { value: "cargo" }, "🎭 Cargo (o bot entrega ao comprar)"), el("option", { value: "item" }, "🎁 Item (a staff é avisada para entregar)"));
    const nome = entrada("text", "", { maxlength: "60", placeholder: "Ex.: Cargo VIP" });
    const desc = entrada("text", "", { maxlength: "200", placeholder: "O que a pessoa ganha" });
    const preco = entrada("number", "", { min: "1", placeholder: "1000" });
    const estoque = entrada("number", "", { min: "1", placeholder: "ilimitado" });
    const cargo = el("select", {}, el("option", { value: "" }, "— escolha o cargo —"), ...d.cargos.map(c => el("option", { value: c.id }, c.nome)));
    const linhaCargo = rotulo("Cargo entregue", cargo, d.cargos.length ? "Só aparecem cargos abaixo do cargo do bot e sem permissões perigosas (admin, banir, gerenciar...)." : "Nenhum cargo disponível: o bot precisa de “Gerenciar cargos” e o cargo dele deve ficar acima dos que você quer vender.");
    tipo.addEventListener("change", () => { linhaCargo.style.display = tipo.value === "cargo" ? "" : "none"; });

    return el("div", { class: "cartao-embed bloco" },
      el("b", {}, "Novo item"),
      rotulo("Tipo", tipo), rotulo("Nome", nome), rotulo("Descrição", desc), rotulo("Preço (moedas)", preco), linhaCargo,
      rotulo("Estoque", estoque, "Vazio = ilimitado."),
      el("div", { class: "acoes-cartao" },
        botao("➕ Adicionar à loja", "", b => {
          if (!nome.value.trim()) return aviso("Dê um nome ao item.", true);
          if (!preco.value) return aviso("Informe o preço.", true);
          if (tipo.value === "cargo" && !cargo.value) return aviso("Escolha o cargo.", true);
          agir(b, "", "POST", { tipo: tipo.value, nome: nome.value, descricao: desc.value, preco: preco.value, estoque: estoque.value, cargo_id: cargo.value }, "Item criado ✓");
        })));
  }

  function pedidos() {
    const sel = el("select", {}, el("option", { value: "" }, "— não avisar —"), ...d.canais.map(c => el("option", { value: c.id }, "#" + c.nome)));
    sel.value = d.canal_pedidos || "";

    return el("div", { class: "cartao-embed bloco" },
      el("b", {}, "📬 Canal de pedidos"),
      rotulo("Onde avisar a staff quando alguém comprar um item", sel, "Cargos são entregues automaticamente; este canal serve para itens que a staff entrega à mão."),
      el("div", { class: "acoes-cartao" }, botao("💾 Salvar canal", "", b => agir(b, "/config", "PUT", { canal_pedidos: sel.value }, "Canal salvo ✓"))));
  }

  function desenhar() {
    alvo.replaceChildren(
      el("p", { class: "legenda" }, `Crie cargos e itens que o pessoal compra com moedas usando /lojaserver ver. Até ${d.max} itens (${d.itens.length}/${d.max}).`),
      ...d.itens.map(cartao),
      d.itens.length < d.max ? formulario() : el("div", { class: "aviso" }, "Limite de itens atingido."),
      pedidos());
  }

  desenhar();
}

// ---------- Autorole ----------

async function secaoAutorole(id, alvo) {
  const base = `/api/guilds/${id}/autorole`;
  let d = await chamar(base);

  // cópia editável das listas; só vai para o bot ao clicar em Salvar
  let membros = [...d.membros];
  let bots = [...d.bots];
  let ativo = d.ativo;

  const nomeCargo = cid => d.cargos.find(c => c.id === cid)?.nome || "cargo apagado";

  function grupo(titulo, desc, lista) {
    const chips = el("div", { class: "chips" });
    const sel = el("select", { "aria-label": `Adicionar cargo (${titulo})` });

    function desenhar() {
      chips.replaceChildren(...(lista.length
        ? lista.map((cid, i) => el("span", { class: "chip" }, "@" + nomeCargo(cid),
          el("button", { type: "button", "aria-label": "Remover cargo", onclick: () => { lista.splice(i, 1); desenhar(); } }, "✕")))
        : [el("span", { class: "legenda" }, "Nenhum cargo escolhido.")]));

      sel.replaceChildren(el("option", { value: "" }, lista.length >= d.max ? `Limite de ${d.max} cargos` : "➕ Adicionar cargo…"),
        ...d.cargos.filter(c => !lista.includes(c.id)).map(c => {
          const o = el("option", { value: c.id }, "@" + c.nome + (c.gerenciavel ? "" : " (acima do meu cargo)"));
          if (!c.gerenciavel) o.disabled = true;
          return o;
        }));
      sel.disabled = lista.length >= d.max;
      sel.value = "";
    }

    sel.addEventListener("change", () => {
      if (sel.value && lista.length < d.max) lista.push(sel.value);
      desenhar();
    });

    desenhar();

    return el("div", { class: "cartao-embed bloco" }, el("b", {}, titulo), el("span", { class: "legenda" }, desc), chips, sel);
  }

  const interruptor = el("input", { type: "checkbox", "aria-label": "Ligar autorole" });
  interruptor.checked = ativo;
  interruptor.addEventListener("change", () => { ativo = interruptor.checked; });

  const salvar = el("button", { class: "botao", type: "button" }, "💾 Salvar");

  salvar.addEventListener("click", async () => {
    salvar.disabled = true;

    try {
      d = await chamar(base, { method: "PUT", body: JSON.stringify({ ativo, membros, bots }) });
      aviso("Autorole salvo ✓");
    } catch (e) {
      aviso(e.message, true);
    } finally {
      salvar.disabled = false;
    }
  });

  alvo.replaceChildren(
    el("p", { class: "legenda" }, "Dá cargos automaticamente para quem entra no servidor. Se o servidor usa a “Triagem de membros” do Discord, o cargo só é dado depois que a pessoa aceita as regras."),
    d.podeGerenciarCargos ? "" : el("div", { class: "aviso erro" }, "⚠️ Eu não tenho a permissão “Gerenciar Cargos” neste servidor. Sem ela não consigo dar os cargos."),
    el("div", { class: "opcao" },
      el("div", { class: "txt" }, el("b", {}, "Autorole ligado"), el("span", {}, "Desligado, ninguém recebe cargo automático.")),
      el("label", { class: "interruptor" }, interruptor, el("i"))),
    grupo("👤 Cargos para membros", "Dados a toda pessoa que entra.", membros),
    grupo("🤖 Cargos para bots", "Dados a bots que forem adicionados ao servidor.", bots),
    el("p", { class: "legenda" }, "O cargo do bot precisa estar acima dos cargos escolhidos na lista de cargos do servidor."),
    el("div", { class: "acoes" }, salvar)
  );
}


// ---------- Registro: pessoas registradas ----------
function blocoRegistrados(id) {
  const base = `/api/guilds/${id}/registro/registrados`;
  let pagina = 1;
  let busca = "";

  const caixa = el("div", { class: "cartao-embed bloco" });
  const lista = el("div", {});
  const total = el("b", {}, "👥 Pessoas registradas");
  const campoBusca = el("input", { type: "search", placeholder: "Buscar pelo ID da pessoa…", "aria-label": "Buscar pelo ID" });
  const tirarCargo = el("input", { type: "checkbox", checked: "" });
  tirarCargo.checked = true;
  const nav = el("div", { class: "botoes-linha" });

  async function carregar() {
    lista.replaceChildren(el("p", { class: "legenda" }, "Carregando…"));

    try {
      const d = await chamar(`${base}?pagina=${pagina}&busca=${encodeURIComponent(busca)}`);
      pagina = d.pagina;
      total.textContent = `👥 Pessoas registradas (${Number(d.total).toLocaleString("pt-BR")})`;

      lista.replaceChildren(...(d.itens.length ? d.itens.map(linha) : [el("p", { class: "legenda" }, busca ? "Ninguém encontrado com esse ID." : "Ninguém se registrou ainda.")]));

      const anterior = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "← Anterior");
      const proxima = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "Próxima →");
      anterior.disabled = d.pagina <= 1;
      proxima.disabled = d.pagina >= d.paginas;
      anterior.addEventListener("click", () => { pagina--; carregar(); });
      proxima.addEventListener("click", () => { pagina++; carregar(); });
      nav.replaceChildren(anterior, el("span", { class: "legenda" }, `Página ${d.pagina} de ${d.paginas}`), proxima);
    } catch (e) {
      lista.replaceChildren(el("div", { class: "aviso erro" }, e.message));
    }
  }

  function linha(p) {
    const remover = el("button", { class: "botao botao-pequeno perigo", type: "button" }, "Remover registro");
    const nome = p.nome || (p.naoEstaNoServidor ? "(saiu do servidor)" : p.id);

    remover.addEventListener("click", async () => {
      if (!confirm(`Remover o registro de ${nome}?` + (tirarCargo.checked && p.cargo ? `\nO cargo "${p.cargo.nome}" também será tirado.` : ""))) return;

      remover.disabled = true;

      try {
        const r = await chamar(`${base}/${p.id}?cargo=${tirarCargo.checked ? 1 : 0}`, { method: "DELETE" });
        aviso(r.aviso || "Registro removido ✓", !!r.aviso);
        carregar();
      } catch (e) {
        aviso(e.message, true);
        remover.disabled = false;
      }
    });

    return el("div", { class: "opcao" },
      el("div", { class: "txt" },
        el("b", {}, nome),
        el("span", {}, `ID ${p.id} · registrado em ${new Date(p.registradoEm).toLocaleString("pt-BR")}` + (p.cargo ? ` · cargo ${p.cargo.nome}` : ""))),
      remover);
  }

  const buscar = el("button", { class: "botao botao-pequeno", type: "button" }, "🔎 Buscar");
  const buscarAgora = () => { busca = campoBusca.value.trim(); pagina = 1; carregar(); };

  buscar.addEventListener("click", buscarAgora);
  campoBusca.addEventListener("keydown", e => { if (e.key === "Enter") buscarAgora(); });

  caixa.append(
    total,
    el("p", { class: "legenda" }, "Quem já usou os botões do painel de registro. Remover o registro libera a pessoa para se registrar de novo."),
    el("div", { class: "botoes-linha" }, campoBusca, buscar),
    el("label", { class: "legenda" }, tirarCargo, " Tirar também o cargo que o registro deu"),
    lista,
    nav
  );

  carregar();

  return caixa;
}

// ---------- Minecraft ----------
async function secaoMinecraft(id, alvo) {
  const base = `/api/guilds/${id}/minecraft`;
  const d = await chamar(base);
  const c = d.config;
  const campo = (rotulo, input, dica) => el("label", { class: "campo" }, el("b", {}, rotulo), input, dica ? el("span", {}, dica) : "");

  const seletor = valor => {
    const s = el("select", {}, el("option", { value: "" }, "— nenhum —"), ...d.canais.map(x => el("option", { value: x.id }, "#" + x.nome)));
    s.value = valor || "";
    return s;
  };

  const ip = el("input", { type: "text", maxlength: "120", placeholder: "play.exemplo.com ou meuserver.aternos.me", value: c.ip });
  const nome = el("input", { type: "text", maxlength: "60", placeholder: "Ex.: KaizenMC", value: c.nome || "" });
  const linhasLinks = [];
  const listaLinks = el("div", {});
  const novaLinha = (l = {}) => {
    const rotulo = el("input", { type: "text", maxlength: "30", placeholder: "Nome do botão (ex.: Loja)", value: l.rotulo || "" });
    const url = el("input", { type: "url", placeholder: "https://…", value: l.url || "" });
    const tirar = el("button", { class: "botao botao-claro botao-pequeno", type: "button" }, "✖");
    const linha = el("div", { class: "linha-par" }, rotulo, url, tirar);
    const registro = { rotulo, url, linha };

    tirar.addEventListener("click", () => { linha.remove(); linhasLinks.splice(linhasLinks.indexOf(registro), 1); });
    linhasLinks.push(registro);
    listaLinks.append(linha);
  };
  (c.links || []).forEach(novaLinha);
  const maisLink = el("button", { class: "botao botao-claro botao-pequeno", type: "button" }, "➕ Adicionar botão");
  maisLink.addEventListener("click", () => { if (linhasLinks.length >= 5) return aviso("No máximo 5 botões.", true); novaLinha(); });
  const canalStatus = seletor(c.canalStatus);
  const canalLog = seletor(c.canalLog);

  const caixas = Object.entries(d.eventos).map(([chave, nome]) => {
    const i = el("input", { type: "checkbox", value: chave });
    i.checked = !!c.eventos[chave];

    return el("label", { class: "legenda", style: "display:block" }, i, " " + nome);
  });

  const cargoVinculo = el("select", {}, el("option", { value: "" }, "— nenhum —"), ...(d.cargos || []).map(x => el("option", { value: x.id }, x.nome)));
  cargoVinculo.value = c.cargoVinculo || "";
  const ponte = el("input", { type: "checkbox" });
  ponte.checked = !!c.ponte;
  const controle = el("input", { type: "checkbox" });
  controle.checked = !!c.controle;
  const avisoOnline = el("input", { type: "checkbox" });
  avisoOnline.checked = !!c.avisoOnline;

  const salvar = el("button", { class: "botao", type: "button" }, "💾 Salvar");

  salvar.addEventListener("click", async () => {
    salvar.disabled = true;

    try {
      const eventos = Object.fromEntries(caixas.map(l => { const i = l.querySelector("input"); return [i.value, i.checked]; }));

      await chamar(base, { method: "PUT", body: JSON.stringify({ ip: ip.value.trim(), nome: nome.value.trim(), links: linhasLinks.map(l => ({ rotulo: l.rotulo.value, url: l.url.value })), canalStatus: canalStatus.value, canalLog: canalLog.value, ponte: ponte.checked, controle: controle.checked, avisoOnline: avisoOnline.checked, cargoVinculo: cargoVinculo.value, eventos }) });
      aviso("Salvo ✓");
    } catch (e) {
      aviso(e.message, true);
    }

    salvar.disabled = false;
  });

  // token do plugin (aparece só uma vez)
  const caixaToken = el("div", {});
  const gerar = el("button", { class: "botao botao-claro botao-pequeno", type: "button" }, c.temToken ? "🔄 Gerar novo token" : "🔑 Gerar token");
  const revogar = el("button", { class: "botao botao-claro botao-pequeno", type: "button" }, "🗑️ Revogar token");

  gerar.addEventListener("click", async () => {
    if (c.temToken && !confirm("Gerar um novo token invalida o anterior (o plugin para de enviar até você trocar o token). Continuar?")) return;

    try {
      const r = await chamar(`${base}/token`, { method: "POST" });

      c.temToken = true;
      gerar.textContent = "🔄 Gerar novo token";
      caixaToken.replaceChildren(
        el("div", { class: "aviso" }, "Copie agora: este token não aparece de novo."),
        el("input", { type: "text", readonly: "true", value: r.token, "aria-label": "Token", style: "width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--borda);background:var(--fundo2);color:var(--texto);font:inherit", onclick: e => e.target.select() }));
    } catch (e) {
      aviso(e.message, true);
    }
  });

  revogar.addEventListener("click", async () => {
    if (!confirm("Revogar o token? O plugin deixa de enviar o log.")) return;

    try {
      await chamar(`${base}/token`, { method: "DELETE" });
      c.temToken = false;
      caixaToken.replaceChildren(el("div", { class: "legenda" }, "Token revogado."));
    } catch (e) {
      aviso(e.message, true);
    }
  });

  alvo.replaceChildren(
    el("h2", {}, "⛏️ Minecraft"),
    el("p", { class: "legenda" }, "Mostre o status do seu servidor e receba o log dos jogadores no Discord. O comando /minecraft status também usa o IP padrão daqui."),
    el("h3", {}, "📡 Status do servidor"),
    campo("IP do servidor", ip, "Java. Funciona com servidores públicos, inclusive Aternos."),
    campo("Nome do servidor (opcional)", nome, "Aparece no título do painel."),
    el("div", { class: "campo" }, el("b", {}, "Botões com links (opcional)"), listaLinks, maisLink, el("span", {}, "Até 5 botões embaixo do painel (loja, Instagram, TikTok…). Só links https.")),
    campo("Canal do painel de status", canalStatus, "O bot mantém uma mensagem aqui, atualizada a cada 5 minutos."),
    el("h3", {}, "📜 Log do servidor (precisa de plugin)"),
    el("p", { class: "legenda" }, "O log vem de um plugin instalado no servidor de Minecraft (Paper/Spigot 1.21+), que envia os eventos para o bot. No Aternos, use o botão de enviar (seta para cima) na página Plugins."),
    campo("Canal do log", canalLog),
    el("div", { class: "campo" }, el("b", {}, "Eventos que aparecem no log"), ...caixas),
    el("label", { class: "legenda", style: "display:block" }, ponte, " 🔁 Chat de duas vias: o que as pessoas escrevem no canal do log aparece no chat do jogo (como [Discord] nome: texto)."),
    el("label", { class: "legenda", style: "display:block" }, controle, " 🛑 Controle pelo Discord: permite /minecraft parar e /minecraft comando. Só funciona para quem vinculou a conta E é OP no servidor do Minecraft (o plugin confere lá dentro). Precisa do plugin atualizado."),
    el("label", { class: "legenda", style: "display:block" }, avisoOnline, " 🟢 Avisar no canal (status ou log) quando o servidor ficar online."),
    el("p", { class: "legenda" }, c.pluginVisto && Date.now() - c.pluginVisto < 60000 ? "🟢 Plugin conectado agora." : "⚪ O plugin ainda não falou com o bot (ou está desligado)."),
    el("h3", {}, "🔗 Vincular conta"),
    el("p", { class: "legenda" }, `No jogo a pessoa digita /vincular e recebe um código; no Discord ela usa /minecraft vincular com esse código. Contas vinculadas: ${d.vinculados || 0}.`),
    campo("Cargo para quem vincular (opcional)", cargoVinculo, "O bot dá esse cargo ao vincular e tira ao desvincular. O cargo do bot precisa estar acima dele."),
    el("div", { class: "acoes" }, salvar),
    el("h3", {}, "🏆 Quem mais jogou"),
    ...(Array.isArray(d.ranking) && d.ranking.length
      ? [el("p", { class: "legenda" }, "Tempo jogado, somado pelas entradas e saídas que o plugin avisa. É o mesmo ranking do /minecraft ranking. 🟢 = jogando agora."),
         el("ol", { class: "legenda", style: "margin:0 0 16px 20px" }, ...d.ranking.map(j => {
           const h = Math.floor(j.segundos / 3600), m = Math.floor((j.segundos % 3600) / 60);
           return el("li", {}, el("b", {}, j.nome), ` — ${h > 0 ? `${h}h ${String(m).padStart(2, "0")}min` : m > 0 ? `${m}min` : "menos de 1min"}${j.online ? " 🟢" : ""}`);
         }))]
      : [el("p", { class: "legenda" }, "Ainda sem dados. O ranking começa a contar quando o plugin avisa as entradas e saídas dos jogadores.")]),
    el("h3", {}, "⬇️ Plugin do log"),
    el("p", { class: "legenda" }, "Baixe o plugin (Spigot/Paper 1.12.2 em diante), coloque na pasta plugins do seu servidor de Minecraft e ligue o servidor uma vez. Depois gere o token abaixo, cole em plugins/ZylvekaiLog/config.yml e reinicie."),
    el("div", { class: "acoes-cartao", style: "margin-bottom:16px" }, el("a", { class: "botao botao-pequeno", href: "https://github.com/miguelbelardt/zylvekai-log-plugin/releases/latest/download/ZylvekaiLog.jar", rel: "noopener" }, "⬇️ Baixar ZylvekaiLog.jar")),
    el("h3", {}, "🔑 Token do plugin"),
    el("p", { class: "legenda" }, `O plugin envia os eventos para ${API}/api/minecraft/evento usando este token. Guarde-o em segredo: quem tiver o token consegue postar no seu canal de log.`),
    el("div", { class: "acoes-cartao", style: "margin-bottom:12px" }, gerar, ...(c.temToken ? [revogar] : [])),
    caixaToken);
}

// ---------- Comandos do servidor ----------
async function secaoComandos(id, alvo) {
  const base = `/api/guilds/${id}/comandos`;
  let d = await chamar(base);
  let editando = null; // comando em edição

  const campo = (rotulo, input, dica) => el("label", { class: "campo" }, el("b", {}, rotulo), input, dica ? el("span", {}, dica) : "");

  function desenhar() {
    const nome = el("input", { type: "text", maxlength: "32", placeholder: "ex.: regras", value: editando?.nome || "" });
    const descricao = el("input", { type: "text", maxlength: "100", placeholder: "Aparece no /help", value: editando?.descricao || "" });
    const resposta = el("textarea", { rows: "5", maxlength: "1800", placeholder: "O que o bot responde. Ex.: Oi {user}! Bem-vindo ao {server}." });
    resposta.value = editando?.resposta || "";
    const embed = el("input", { type: "checkbox" });
    embed.checked = !!editando?.embed;
    const cor = el("input", { type: "color", value: editando?.cor || "#5865F2" });

    // quem pode usar
    const soStaff = el("input", { type: "checkbox" });
    soStaff.checked = !!editando?.soStaff;

    function listaDeCargos(titulo, marcados) {
      const caixas = d.cargos.map(c => {
        const i = el("input", { type: "checkbox", value: c.id });
        i.checked = marcados.includes(c.id);

        return el("label", { class: "legenda", style: "display:block" }, i, " " + c.nome);
      });

      return { caixas, bloco: el("details", {}, el("summary", {}, titulo), ...(caixas.length ? caixas : [el("p", { class: "legenda" }, "Este servidor não tem cargos.")])) };
    }

    const permitidos = listaDeCargos("✅ Cargos que podem usar (opcional)", editando?.cargosPermitidos || []);
    const bloqueados = listaDeCargos("🚫 Cargos que NÃO podem usar (opcional)", editando?.cargosBloqueados || []);
    const marcados = lista => lista.caixas.map(l => l.querySelector("input")).filter(i => i.checked).map(i => i.value);

    const salvar = el("button", { class: "botao", type: "button" }, editando ? "💾 Salvar alterações" : "➕ Criar comando");

    salvar.addEventListener("click", async () => {
      salvar.disabled = true;

      try {
        const corpo = {
          nome: nome.value, descricao: descricao.value, resposta: resposta.value, embed: embed.checked, cor: cor.value,
          soStaff: soStaff.checked, cargosPermitidos: marcados(permitidos), cargosBloqueados: marcados(bloqueados)
        };

        d = await chamar(editando ? `${base}/${editando.id}` : base, { method: editando ? "PUT" : "POST", body: JSON.stringify(corpo) });
        aviso(editando ? "Comando salvo ✓" : "Comando criado ✓");
        editando = null;
        desenhar();
      } catch (e) {
        aviso(e.message, true);
        salvar.disabled = false;
      }
    });

    const cancelar = editando ? el("button", { class: "botao botao-claro", type: "button", onclick: () => { editando = null; desenhar(); } }, "Cancelar") : "";

    const itens = d.comandos.map(c => {
      const editar = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "✏️ Editar");
      const apagar = el("button", { class: "botao botao-pequeno perigo", type: "button" }, "Apagar");

      editar.addEventListener("click", () => { editando = c; desenhar(); window.scrollTo({ top: 0, behavior: "smooth" }); });
      apagar.addEventListener("click", async () => {
        if (!confirm(`Apagar o comando "${c.nome}"?`)) return;

        apagar.disabled = true;

        try {
          d = await chamar(`${base}/${c.id}`, { method: "DELETE" });
          if (editando?.id === c.id) editando = null;
          aviso("Comando apagado ✓");
          desenhar();
        } catch (e) {
          aviso(e.message, true);
          apagar.disabled = false;
        }
      });

      return el("div", { class: "opcao" },
        el("div", { class: "txt" }, el("b", {}, d.prefixo + c.nome + (c.embed ? "  · embed" : "") + (c.soStaff ? "  · 🔒 staff" : "") + (c.cargosPermitidos.length || c.cargosBloqueados.length ? "  · 🎭 cargos" : "")), el("span", {}, c.resposta.length > 90 ? c.resposta.slice(0, 90) + "…" : c.resposta)),
        el("div", { class: "botoes-linha" }, editar, apagar));
    });

    alvo.replaceChildren(
      el("p", { class: "legenda" }, `Crie comandos só deste servidor. Quem digitar ${d.prefixo}nome recebe a resposta, e todos aparecem numa categoria "⭐ Comandos do servidor" no /help. Até ${d.limite} comandos (${d.comandos.length}/${d.limite}).`),
      ...(itens.length ? itens : [el("p", { class: "legenda" }, "Nenhum comando criado ainda.")]),
      el("div", { class: "cartao-embed bloco" },
        el("b", {}, editando ? `✏️ Editando ${d.prefixo}${editando.nome}` : "➕ Novo comando"),
        campo("Nome do comando", nome, "Letras minúsculas, números, - ou _ (sem o prefixo)."),
        campo("Descrição", descricao, "Texto curto que aparece no /help."),
        campo("Resposta", resposta, "Variáveis: {user} (marca quem usou, sem notificar), {username}, {server}, {members}, {channel}."),
        el("label", { class: "legenda" }, embed, " Enviar a resposta dentro de um embed (caixa colorida) ", cor),
        el("b", {}, "🔒 Quem pode usar"),
        el("label", { class: "legenda" }, soStaff, " Só staff do servidor (quem tem permissão de moderar: Gerenciar Servidor/Cargos/Canais/Mensagens, Expulsar, Banir ou Silenciar)"),
        permitidos.bloco,
        bloqueados.bloco,
        el("p", { class: "legenda" }, "Sem nada marcado, todo mundo usa. Cargo bloqueado nunca usa. O dono e quem tem Administrador sempre podem usar. Com \"só staff\" e/ou cargos permitidos, só esses usam."),
        el("div", { class: "acoes-cartao", style: "margin-top:12px" }, salvar, cancelar))
    );
  }

  desenhar();
}

async function secaoPremium(id, alvo) {
  const base = `/api/guilds/${id}/premium`;
  let d = await chamar(base);

  const fmt = n => Number(n).toLocaleString("pt-BR");
  const botao = el("button", { class: "botao", type: "button" }, `💎 Comprar por ${fmt(d.preco)} moedas`);

  botao.addEventListener("click", async () => {
    if (!confirm(`Comprar ${d.dias} dias de Premium para este servidor por ${fmt(d.preco)} moedas? As moedas saem do seu saldo.`)) return;

    botao.disabled = true;

    try {
      d = await chamar(base, { method: "POST" });
      aviso("Premium ativado ✓");
      desenhar();
    } catch (e) {
      aviso(e.message, true);
    } finally {
      botao.disabled = false;
    }
  });

  function desenhar() {
    const situacao = d.ativo
      ? el("div", { class: "aviso" }, `✅ Premium ativo até ${new Date(d.expiraEm).toLocaleString("pt-BR")}. Comprar de novo soma mais ${d.dias} dias.`)
      : el("div", { class: "aviso erro" }, "Este servidor ainda não tem Premium.");

    alvo.replaceChildren(
      el("p", { class: "legenda" }, "O Premium do servidor dá bônus a todos os membros. Quem compra paga com as próprias moedas."),
      situacao,
      el("div", { class: "cartao-embed bloco" },
        el("b", {}, "Benefícios"),
        el("span", {}, `🪙 +${d.bonusMoedas}% de moedas no /trabalhar`),
        el("span", {}, "✨ Multiplicador de XP do servidor liberado (aba Geral)"),
        el("span", {}, "🎨 Perfil do bot personalizado: nome, foto, banner e bio só neste servidor")),
      el("p", { class: "legenda" }, `Duração: ${d.dias} dias · Seu saldo: ${fmt(d.saldo)} moedas`),
      el("div", { class: "acoes" }, botao),
      ...(d.ativo ? [perfilBot(id)] : [el("p", { class: "legenda" }, "🎨 Com o Premium ativo você personaliza o nome, a foto e o banner do bot neste servidor.")])
    );
  }

  desenhar();
}

// Redimensiona a imagem escolhida no próprio navegador (fica leve e no formato certo)
function prepararImagem(arquivo, largura, altura, formato) {
  return new Promise((resolve, reject) => {
    if (!arquivo || !arquivo.type.startsWith("image/")) { reject(new Error("Escolha um arquivo de imagem.")); return; }

    const url = URL.createObjectURL(arquivo);
    const img = new Image();

    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = largura;
      c.height = altura;

      // recorta no centro para preencher (como o Discord faz)
      const escala = Math.max(largura / img.width, altura / img.height);
      const w = img.width * escala, h = img.height * escala;

      c.getContext("2d").drawImage(img, (largura - w) / 2, (altura - h) / 2, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL(formato, 0.9));
    };

    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Não consegui abrir essa imagem.")); };
    img.src = url;
  });
}

function perfilBot(id) {
  const base = `/api/guilds/${id}/premium/perfil`;
  const campo = (rotulo, input) => el("label", { class: "campo" }, el("span", {}, rotulo), input);
  const caixa = el("div", { class: "cartao-embed bloco perfil-bot" }, el("small", { class: "legenda" }, "Carregando perfil…"));
  let novo = {}; // alterações ainda não salvas: { avatar, banner }

  async function carregar() {
    try {
      desenhar(await chamar(base));
    } catch (e) {
      caixa.replaceChildren(el("div", { class: "aviso erro" }, e.message));
    }
  }

  function desenhar(p) {
    novo = {};

    const nome = el("input", { type: "text", maxlength: "32", value: p.nome || "", placeholder: p.padrao || "Nome do bot", "aria-label": "Nome do bot neste servidor" });
    const bio = el("textarea", { rows: "3", maxlength: "190", placeholder: "Bio do bot neste servidor (até 190 caracteres)", "aria-label": "Bio do bot neste servidor" });
    bio.value = p.bio || "";
    const prevAvatar = el("img", { class: "perfil-avatar", alt: "Foto do bot", ...(p.avatar ? { src: p.avatar } : {}) });
    const prevBanner = el("div", { class: "perfil-banner" });
    if (p.banner) prevBanner.style.backgroundImage = `url("${p.banner}")`;

    const entradaAvatar = el("input", { type: "file", accept: "image/*", "aria-label": "Escolher foto" });
    const entradaBanner = el("input", { type: "file", accept: "image/*", "aria-label": "Escolher banner" });

    entradaAvatar.addEventListener("change", async () => {
      try {
        novo.avatar = await prepararImagem(entradaAvatar.files[0], 512, 512, "image/png");
        prevAvatar.src = novo.avatar;
      } catch (e) { aviso(e.message, true); }
    });

    entradaBanner.addEventListener("change", async () => {
      try {
        novo.banner = await prepararImagem(entradaBanner.files[0], 960, 540, "image/jpeg");
        prevBanner.style.backgroundImage = `url("${novo.banner}")`;
      } catch (e) { aviso(e.message, true); }
    });

    const salvar = el("button", { class: "botao", type: "button" }, "💾 Salvar perfil");
    const resetar = el("button", { class: "botao botao-claro perigo", type: "button" }, "↩ Voltar ao padrão");

    salvar.addEventListener("click", async () => {
      const corpo = {};
      const nomeNovo = nome.value.trim();

      if (nomeNovo !== (p.nome || "")) corpo.nome = nomeNovo;
      if (bio.value.trim() !== (p.bio || "")) corpo.bio = bio.value.trim();
      if (novo.avatar) corpo.avatar = novo.avatar;
      if (novo.banner) corpo.banner = novo.banner;

      if (!Object.keys(corpo).length) { aviso("Nada foi alterado."); return; }

      salvar.disabled = true;

      try {
        desenhar(await chamar(base, { method: "POST", body: JSON.stringify(corpo) }));
        aviso("Perfil atualizado ✓ (o Discord pode levar alguns segundos para mostrar)");
      } catch (e) {
        aviso(e.message, true);
        salvar.disabled = false;
      }
    });

    resetar.addEventListener("click", async () => {
      if (!confirm("Voltar nome, foto, banner e bio do bot ao padrão neste servidor?")) return;

      try {
        desenhar(await chamar(base, { method: "DELETE" }));
        aviso("Perfil restaurado ✓");
      } catch (e) { aviso(e.message, true); }
    });

    caixa.replaceChildren(
      el("b", {}, "🎨 Perfil do bot neste servidor"),
      el("span", { class: "legenda" }, "Muda só aqui. As imagens são ajustadas automaticamente (foto quadrada, banner 16:9; GIF animado não é suportado). O Discord limita trocas muito seguidas."),
      prevBanner,
      el("div", { class: "perfil-linha" }, prevAvatar, el("div", { class: "perfil-campos" },
        campo("Nome", nome), campo("Bio", bio), campo("Foto", entradaAvatar), campo("Banner", entradaBanner))),
      el("div", { class: "acoes" }, salvar, resetar)
    );
  }

  carregar();

  return caixa;
}

// ---------- Área do dono (só o dono do bot) ----------

async function telaDono() {
  const TODAS_AS_ABAS = [
    ["monitor", "📊 Monitor"], ["servidores", "🏰 Servidores"], ["premium", "💎 Premium"], ["erros", "❌ Erros"],
    ["uso", "📈 Comandos"], ["bloqueios", "🚫 Bloqueios"], ["economia", "💰 Economia"], ["avisos", "📣 Avisos"], ["transmissao", "🔴 Transmissão"], ["console", "💬 Console"]
  ];

  let eu;

  try {
    eu = await chamar("/api/me");
  } catch (e) {
    app.replaceChildren(el("div", { class: "aviso erro" }, e.message));
    return;
  }

  // nível de acesso a uma aba: 0 nenhum, 1 ver, 2 gerenciar (o dono sempre tem 2)
  const nivelDa = k => eu.dono ? 2 : ((eu.equipe && eu.equipe[k]) || 0);
  const ABAS = [...TODAS_AS_ABAS.filter(([k]) => nivelDa(k) > 0), ...(eu.dono ? [["equipe", "👥 Equipe"], ["backup", "💾 Backup"], ["rifas", "🎟️ Rifas"]] : [])];

  if (!ABAS.length) {
    app.replaceChildren(
      el("button", { class: "link", type: "button", onclick: telaServidores }, "← Voltar"),
      el("div", { class: "aviso" }, "Você não tem acesso a nenhuma aba da área do dono."));
    return;
  }

  let aba = ABAS[0][0];
  let timer = null;

  const corpo = el("div", {});
  const faixa = el("div", {});
  const abas = el("div", { class: "abas", role: "tablist" });

  const api = (metodo, caminho, dados) =>
    chamar("/api/dono" + caminho, { method: metodo, ...(dados ? { body: JSON.stringify(dados) } : {}) });

  const num = n => Number(n).toLocaleString("pt-BR");
  const data = ms => new Date(ms).toLocaleString("pt-BR");

  function duracao(ms) {
    const s = Math.floor(ms / 1000);
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);

    return (d ? d + "d " : "") + (h || d ? h + "h " : "") + m + "min";
  }

  function parar() { if (timer) { clearInterval(timer); timer = null; } }

  // executa uma ação e mostra o erro (se houver) em vez de quebrar a tela
  async function tentar(fn, ok) {
    try {
      const r = await fn();
      if (ok) aviso(ok);
      return r;
    } catch (e) {
      aviso(e.message, true);
      return null;
    }
  }

  function campo(titulo, entrada) {
    return el("label", { class: "campo" }, el("b", {}, titulo), entrada);
  }

  function barra(rotulo, valor, maximo, extra = "") {
    const f = el("i", {});
    f.style.width = (maximo ? Math.max(2, Math.round(valor / maximo * 100)) : 0) + "%";

    return el("div", { class: "dono-barra" },
      el("span", { class: "dono-barra-rotulo" }, rotulo),
      el("div", { class: "dono-barra-trilho" }, f),
      el("span", { class: "dono-barra-valor" }, num(valor) + extra));
  }

  // ----- Monitor -----
  async function abaMonitor() {
    const grade = el("div", { class: "dono-grade" });

    async function atualizar() {
      const d = await api("GET", "/monitor");
      const itens = [
        ["🟢 Status", d.online ? "Online" : "Offline"],
        ["⏱️ Ligado há", duracao(d.ligadoHaMs)],
        ["🏓 Ping do Discord", d.pingWs >= 0 ? d.pingWs + " ms" : "—"],
        ["🗄️ Ping do banco", d.pingBanco === null ? "—" : d.pingBanco + " ms"],
        ["🏰 Servidores", num(d.servidores)],
        ["👥 Membros (soma)", num(d.membros)],
        ["🧩 Comandos", num(d.comandos)],
        ["💾 Memória", `${d.memoriaMb} MB (heap ${d.heapMb} MB)`],
        ["🖥️ Carga da CPU", `${d.cpuCarga} (${d.cpus} núcleo${d.cpus > 1 ? "s" : ""})`],
        ["🟩 Node", d.node],
        ["📦 discord.js", d.discordJs || "—"],
        ["❌ Erros guardados", num(d.errosRecentes)]
      ];

      grade.replaceChildren(...itens.map(([t, v]) => el("div", { class: "dono-stat" }, el("span", {}, t), el("b", {}, v))));
    }

    corpo.replaceChildren(el("p", { class: "legenda" }, "Atualiza sozinho a cada 5 segundos."), grade);

    await atualizar();

    timer = setInterval(() => {
      if (!document.body.contains(grade)) { parar(); return; }
      atualizar().catch(() => { });
    }, 5000);
  }

  // ----- Servidores -----
  async function abaServidores() {
    const d = await api("GET", "/servidores");
    const busca = el("input", { type: "search", placeholder: "Buscar servidor…", "aria-label": "Buscar servidor" });
    const lista = el("div", {});

    function desenhar() {
      const t = busca.value.trim().toLowerCase();
      const itens = d.servidores.filter(s => !t || s.nome.toLowerCase().includes(t) || s.id.includes(t));

      lista.replaceChildren(...(itens.length ? itens.map(s => {
        const sair = el("button", { class: "botao botao-pequeno perigo", type: "button" }, "Sair");

        sair.addEventListener("click", async () => {
          if (!confirm(`Fazer o bot sair do servidor "${s.nome}"?`)) return;

          sair.disabled = true;

          if (await tentar(() => api("DELETE", "/servidores/" + s.id), "O bot saiu do servidor ✓")) {
            d.servidores = d.servidores.filter(x => x.id !== s.id);
            desenhar();
          } else sair.disabled = false;
        });

        const entrar = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "🔗 Convite");

        entrar.addEventListener("click", async () => {
          entrar.disabled = true;

          try {
            const r = await api("POST", `/servidores/${s.id}/convite`);

            // link em vez de abrir sozinho (o celular bloqueia janela aberta depois de esperar)
            entrar.replaceWith(el("a", { class: "botao botao-pequeno", href: r.url, target: "_blank", rel: "noopener" }, "Entrar ↗"));
          } catch (e) {
            aviso(e.message, true);
            entrar.disabled = false;
          }
        });

        return el("div", { class: "opcao" },
          el("div", { class: "txt" },
            el("b", {}, (s.premiumAte ? "💎 " : "") + s.nome),
            el("span", {}, `${num(s.membros)} membros · ID ${s.id} · dono ${s.donoId}` +
              (s.premiumAte ? ` · Premium até ${data(s.premiumAte)}` : "") +
              (s.entrouEm ? ` · entrou em ${new Date(s.entrouEm).toLocaleDateString("pt-BR")}` : ""))),
          el("div", { class: "botoes-linha" }, entrar, sair));
      }) : [el("p", { class: "legenda" }, "Nenhum servidor encontrado.")]));
    }

    busca.addEventListener("input", desenhar);
    corpo.replaceChildren(el("p", { class: "legenda" }, `${num(d.servidores.length)} servidores`), busca, lista);
    desenhar();
  }

  // ----- Premium -----
  async function abaPremium() {
    let d = await api("GET", "/premium");

    const tipo = el("select", { "aria-label": "Tipo" }, el("option", { value: "usuario" }, "Usuário"), el("option", { value: "servidor" }, "Servidor"));
    const id = el("input", { type: "text", inputmode: "numeric", placeholder: "ID", maxlength: "25", "aria-label": "ID" });
    const dias = el("input", { type: "number", min: "1", max: "3650", value: "30", "aria-label": "Dias" });
    const dar = el("button", { class: "botao", type: "button" }, "💎 Dar Premium");
    const listas = el("div", {});

    dar.addEventListener("click", async () => {
      dar.disabled = true;

      if (await tentar(() => api("POST", "/premium", { tipo: tipo.value, id: id.value.trim(), dias: Number(dias.value) }), "Premium entregue ✓")) {
        d = await api("GET", "/premium");
        desenhar();
      }

      dar.disabled = false;
    });

    function linha(t, x) {
      const tirar = el("button", { class: "botao botao-pequeno perigo", type: "button" }, "Remover");

      tirar.addEventListener("click", async () => {
        if (!confirm("Tirar o Premium agora?")) return;

        if (await tentar(() => api("DELETE", `/premium/${t}/${x.id}`), "Premium removido ✓")) {
          d = await api("GET", "/premium");
          desenhar();
        }
      });

      return el("div", { class: "opcao" },
        el("div", { class: "txt" },
          el("b", {}, (x.ativo ? "✅ " : "⌛ ") + (x.nome || x.id)),
          el("span", {}, `ID ${x.id} · ${x.ativo ? "vence" : "venceu"} em ${data(x.expiraEm)}`)),
        tirar);
    }

    function desenhar() {
      listas.replaceChildren(
        el("h2", {}, `Usuários (${d.usuarios.length})`),
        ...(d.usuarios.length ? d.usuarios.map(x => linha("usuario", x)) : [el("p", { class: "legenda" }, "Ninguém ainda.")]),
        el("h2", {}, `Servidores (${d.servidores.length})`),
        ...(d.servidores.length ? d.servidores.map(x => linha("servidor", x)) : [el("p", { class: "legenda" }, "Nenhum ainda.")]));
    }

    corpo.replaceChildren(
      el("p", { class: "legenda" }, "Se já tem Premium, os dias são somados."),
      campo("Tipo", tipo), campo("ID do usuário ou do servidor", id), campo("Dias", dias),
      el("div", { class: "acoes" }, dar), listas);

    desenhar();
  }

  // ----- Erros -----
  async function abaErros() {
    let d = await api("GET", "/erros");
    const lista = el("div", {});
    const limpar = el("button", { class: "botao botao-pequeno perigo", type: "button" }, "🗑️ Limpar");
    const recarregar = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "🔄 Atualizar");

    function desenhar() {
      lista.replaceChildren(...(d.erros.length ? d.erros.map(e =>
        el("div", { class: "cartao-embed bloco" }, el("small", {}, data(e.em)), el("pre", { class: "dono-erro" }, e.texto)))
        : [el("div", { class: "aviso" }, "✅ Nenhum erro guardado desde que o bot ligou.")]));
    }

    recarregar.addEventListener("click", async () => { const r = await tentar(() => api("GET", "/erros")); if (r) { d = r; desenhar(); } });
    limpar.addEventListener("click", async () => {
      if (!confirm("Limpar a lista de erros?")) return;
      const r = await tentar(() => api("DELETE", "/erros"), "Lista limpa ✓");
      if (r) { d = r; desenhar(); }
    });

    corpo.replaceChildren(
      el("p", { class: "legenda" }, "Últimos erros do console (ficam na memória; somem quando o bot reinicia)."),
      el("div", { class: "botoes-linha" }, recarregar, limpar), lista);

    desenhar();
  }

  // ----- Uso dos comandos -----
  async function abaUso(dias = 7) {
    const d = await api("GET", "/uso?dias=" + dias);
    const sel = el("select", { "aria-label": "Período" }, ...[1, 7, 14, 30, 90].map(n => el("option", { value: String(n) }, n === 1 ? "Hoje" : `Últimos ${n} dias`)));
    sel.value = String(dias);
    sel.addEventListener("change", () => abaUso(Number(sel.value)).catch(e => aviso(e.message, true)));

    const maxCmd = Math.max(1, ...d.comandos.map(c => c.total));
    const maxDia = Math.max(1, ...d.porDia.map(c => c.total));

    corpo.replaceChildren(
      campo("Período", sel),
      el("p", { class: "legenda" }, `${num(d.total)} comandos no período (a contagem começa quando esta versão for ao ar).`),
      el("h2", {}, "Mais usados"),
      ...(d.comandos.length ? d.comandos.map(c => barra("/" + c.comando, c.total, maxCmd)) : [el("p", { class: "legenda" }, "Sem dados ainda.")]),
      el("h2", {}, "Por dia"),
      ...(d.porDia.length ? d.porDia.map(c => barra(c.dia.slice(5).split("-").reverse().join("/"), c.total, maxDia)) : [el("p", { class: "legenda" }, "Sem dados ainda.")]));
  }

  // ----- Bloqueios -----
  async function abaBloqueios() {
    let d = await api("GET", "/bloqueios");

    const tipo = el("select", { "aria-label": "Tipo" }, el("option", { value: "usuario" }, "Usuário"), el("option", { value: "servidor" }, "Servidor"));
    const id = el("input", { type: "text", inputmode: "numeric", placeholder: "ID", maxlength: "25", "aria-label": "ID" });
    const motivo = el("input", { type: "text", maxlength: "200", placeholder: "Motivo (opcional)", "aria-label": "Motivo" });
    const add = el("button", { class: "botao", type: "button" }, "🚫 Bloquear");
    const listas = el("div", {});

    add.addEventListener("click", async () => {
      add.disabled = true;
      const r = await tentar(() => api("POST", "/bloqueios", { tipo: tipo.value, id: id.value.trim(), motivo: motivo.value }), "Bloqueado ✓");
      add.disabled = false;
      if (r) { d = r; id.value = ""; motivo.value = ""; desenhar(); }
    });

    function linha(t, x) {
      const tirar = el("button", { class: "botao botao-pequeno", type: "button" }, "Desbloquear");

      tirar.addEventListener("click", async () => {
        const r = await tentar(() => api("DELETE", `/bloqueios/${t}/${x.id}`), "Desbloqueado ✓");
        if (r) { d = r; desenhar(); }
      });

      return el("div", { class: "opcao" },
        el("div", { class: "txt" }, el("b", {}, x.id), el("span", {}, (x.motivo || "Sem motivo") + (x.criadoEm ? " · " + data(x.criadoEm) : ""))),
        tirar);
    }

    function desenhar() {
      listas.replaceChildren(
        el("h2", {}, `Usuários (${d.usuarios.length})`),
        ...(d.usuarios.length ? d.usuarios.map(x => linha("usuario", x)) : [el("p", { class: "legenda" }, "Nenhum.")]),
        el("h2", {}, `Servidores (${d.servidores.length})`),
        ...(d.servidores.length ? d.servidores.map(x => linha("servidor", x)) : [el("p", { class: "legenda" }, "Nenhum.")]));
    }

    corpo.replaceChildren(
      el("p", { class: "legenda" }, "Quem está bloqueado não consegue usar nenhum comando (o bot ignora). Vale em até 1 minuto."),
      campo("Tipo", tipo), campo("ID", id), campo("Motivo", motivo), el("div", { class: "acoes" }, add), listas);

    desenhar();
  }

  // ----- Economia e ADMs -----
  async function abaEconomia() {
    const id = el("input", { type: "text", inputmode: "numeric", placeholder: "ID do usuário", maxlength: "25", "aria-label": "ID do usuário" });
    const buscar = el("button", { class: "botao", type: "button" }, "🔎 Buscar");
    const resultado = el("div", {});
    const admsBox = el("div", {});

    async function mostrar(u) {
      const modo = el("select", { "aria-label": "Modo" }, el("option", { value: "somar" }, "Somar / tirar"), el("option", { value: "definir" }, "Definir saldo"));
      const valor = el("input", { type: "number", step: "1", placeholder: "Valor (negativo tira)", "aria-label": "Valor" });
      const aplicar = el("button", { class: "botao", type: "button" }, "💾 Aplicar");

      aplicar.addEventListener("click", async () => {
        if (!confirm(`Aplicar a mudança no saldo de ${u.nome || u.id}?`)) return;

        aplicar.disabled = true;
        const r = await tentar(() => api("POST", "/economia/" + u.id, { modo: modo.value, valor: Number(valor.value) }), "Saldo atualizado ✓");
        aplicar.disabled = false;
        if (r) mostrar(r);
      });

      resultado.replaceChildren(
        el("div", { class: "cartao-embed bloco" },
          el("b", {}, u.nome || "Usuário sem nome em cache"),
          el("span", {}, `ID ${u.id}`),
          el("span", {}, `💰 Saldo: ${num(u.saldo)} moedas`),
          el("span", {}, `✨ XP: ${num(u.xp)} · 🔥 Sequência do daily: ${num(u.sequencia)}`),
          u.existe ? "" : el("span", {}, "Ainda não tem registro (será criado ao aplicar).")),
        campo("O que fazer", modo), campo("Valor", valor), el("div", { class: "acoes" }, aplicar));
    }

    buscar.addEventListener("click", async () => {
      const u = await tentar(() => api("GET", "/economia/" + id.value.trim()));
      if (u) mostrar(u);
    });

    async function desenharAdms() {
      const d = await api("GET", "/adms");
      const novo = el("input", { type: "text", inputmode: "numeric", placeholder: "ID do novo ADM", maxlength: "25", "aria-label": "ID do novo ADM" });
      const add = el("button", { class: "botao botao-pequeno", type: "button" }, "➕ Adicionar");

      add.addEventListener("click", async () => {
        if (await tentar(() => api("POST", "/adms", { id: novo.value.trim() }), "ADM adicionado ✓")) desenharAdms();
      });

      admsBox.replaceChildren(
        el("h2", {}, `ADMs do bot (${d.adms.length})`),
        el("p", { class: "legenda" }, "ADMs usam os comandos de administração do bot (como /dar-premium)."),
        ...d.adms.map(a => {
          const tirar = el("button", { class: "botao botao-pequeno perigo", type: "button" }, "Remover");

          tirar.addEventListener("click", async () => {
            if (!confirm(`Remover ${a.nome || a.id} dos ADMs?`)) return;
            if (await tentar(() => api("DELETE", "/adms/" + a.id), "ADM removido ✓")) desenharAdms();
          });

          return el("div", { class: "opcao" }, el("div", { class: "txt" }, el("b", {}, a.nome || a.id), el("span", {}, "ID " + a.id)), tirar);
        }),
        campo("Adicionar ADM", novo), el("div", { class: "acoes" }, add));
    }

    corpo.replaceChildren(
      el("h2", {}, "Saldo de um usuário"), campo("ID", id), el("div", { class: "acoes" }, buscar), resultado, admsBox);

    await desenharAdms();
  }

  // ----- Avisos aos donos dos servidores -----
  async function abaAvisos() {
    let d = await api("GET", "/aviso");
    const texto = el("textarea", { rows: "5", maxlength: "1500", placeholder: "Escreva o aviso…", "aria-label": "Aviso" });
    const enviar = el("button", { class: "botao", type: "button" }, "📣 Enviar aviso");
    const estado = el("div", {});
    const destino = el("select", { "aria-label": "Para onde enviar" },
      el("option", { value: "donos" }, `📩 DM para os donos (${num(d.donos ?? d.destinatarios)} pessoas)`),
      el("option", { value: "servidores" }, `💬 Canal de cada servidor (${num(d.servidores || 0)} servidores)`),
      el("option", { value: "ambos" }, "📩💬 Os dois"));

    function desenharEstado() {
      const a = d.aviso;

      estado.replaceChildren(a.iniciadoEm
        ? el("div", { class: "aviso" + (a.andamento ? "" : "") },
          a.andamento ? `⏳ Enviando… ${num(a.enviados + a.falhas)} de ${num(a.total)}` : `✅ Último envio: ${num(a.enviados)} entregues, ${num(a.falhas)} falhas (DM fechada ou sem canal onde o bot possa escrever) em ${data(a.iniciadoEm)}.`)
        : "");
    }

    async function acompanhar() {
      parar();

      timer = setInterval(async () => {
        if (!document.body.contains(estado)) { parar(); return; }

        try {
          d = await api("GET", "/aviso");
          desenharEstado();
          if (!d.aviso.andamento) parar();
        } catch { parar(); }
      }, 2000);
    }

    enviar.addEventListener("click", async () => {
      const t = texto.value.trim();

      const quantos = destino.value === "donos" ? `${num(d.donos ?? d.destinatarios)} dono(s) por DM`
        : destino.value === "servidores" ? `${num(d.servidores || 0)} servidor(es) (um canal em cada)`
          : `${num(d.donos ?? d.destinatarios)} dono(s) por DM e ${num(d.servidores || 0)} servidor(es)`;

      if (!confirm(`Enviar este aviso para ${quantos}?\n\nIsso não dá para desfazer.`)) return;

      enviar.disabled = true;

      if (await tentar(() => api("POST", "/aviso", { texto: t, destino: destino.value, confirmar: true }), "Envio iniciado ✓")) {
        d = await api("GET", "/aviso");
        desenharEstado();
        acompanhar();
      }

      enviar.disabled = false;
    });

    corpo.replaceChildren(
      el("p", { class: "legenda" }, `Cada dono recebe uma mensagem só, mesmo com vários servidores (a mensagem lista os servidores dele). No canal, vai uma mensagem por servidor (canal de sistema ou o primeiro onde o bot pode escrever; menções são bloqueadas). O envio é devagar (1 por segundo) e só pode ser repetido depois de 10 minutos. Use com moderação: muitos avisos por DM podem incomodar e gerar denúncias.`),
      campo("Para onde enviar", destino), campo("Texto do aviso", texto), el("div", { class: "acoes" }, enviar), estado);

    desenharEstado();

    if (d.aviso.andamento) acompanhar();
  }

  // ----- Status "Transmitindo" -----
  async function abaTransmissao() {
    const { atual } = await api("GET", "/transmissao");
    const nome = el("input", { type: "text", maxlength: "128", placeholder: "Ex.: DESCOBRIRAM O MEU SERVIDOR DE MINECRAFT", "aria-label": "Nome" });
    const url = el("input", { type: "url", placeholder: "https://www.youtube.com/watch?v=… ou https://twitch.tv/canal", "aria-label": "Link" });
    const dias = el("input", { type: "number", min: "1", max: "365", value: "7", "aria-label": "Dias" });
    const salvar = el("button", { class: "botao", type: "button" }, "🔴 Ativar transmissão");
    const tirar = el("button", { class: "botao botao-claro", type: "button" }, "⏹️ Desativar agora");

    salvar.addEventListener("click", async () => {
      salvar.disabled = true;

      if (await tentar(() => api("PUT", "/transmissao", { nome: nome.value, url: url.value, dias: Number(dias.value) }), "Transmissão ativada ✓")) abaTransmissao();

      salvar.disabled = false;
    });

    tirar.addEventListener("click", async () => {
      if (await tentar(() => api("DELETE", "/transmissao"), "Transmissão desativada ✓")) abaTransmissao();
    });

    corpo.replaceChildren(
      el("p", { class: "legenda" }, "O bot aparece como \"Transmitindo …\" (com botão Assistir) pelo número de dias escolhido e depois volta sozinho ao status normal. Só links do YouTube e da Twitch funcionam. A mudança aparece em segundos."),
      atual
        ? el("div", { class: "aviso" }, `🔴 Ativa: "${atual.nome}" até ${data(atual.expiraEm)}`)
        : el("div", { class: "legenda" }, "Nenhuma transmissão ativa (status normal)."),
      campo("Nome", nome), campo("Link do vídeo/canal", url), campo("Dias no ar", dias),
      el("div", { class: "acoes" }, salvar, ...(atual ? [tirar] : [])));
  }

  // ----- Console do bot (um "Discord" dentro do painel; código em console.js) -----
  async function abaConsole() {
    corpo.replaceChildren();
    window.montarConsole(corpo, { api, definirTimer: (fn, ms) => { parar(); timer = setInterval(fn, ms); } });
  }

  // ----- Backup (só o dono) -----
  async function abaBackup() {
    const d = await api("GET", "/backup");
    const estado = el("p", { class: "legenda" });
    const fazer = el("button", { class: "botao", type: "button" }, "💾 Fazer backup agora");

    const mostrar = ultimo => { estado.textContent = ultimo ? `Último backup: ${data(ultimo)}.` : "Ainda não foi feito nenhum backup."; };

    fazer.addEventListener("click", async () => {
      fazer.disabled = true;
      const r = await tentar(() => api("POST", "/backup"), null);

      if (r) {
        mostrar(r.ultimo);
        aviso(`Backup enviado na sua DM ✓ (${r.tabelas} tabelas, ${num(r.linhas)} linhas, ${r.mb} MB)${r.fora?.length ? " — algumas tabelas ficaram de fora por tamanho" : ""}`);
      }

      fazer.disabled = false;
    });

    mostrar(d.ultimo);

    corpo.replaceChildren(
      el("p", { class: "legenda" }, `O bot exporta todas as tabelas do banco (moedas, configurações, aniversários etc.) num arquivo e manda na DM do dono a cada ${d.cada_dias} dias. Colunas de segredo (token, senha…) não entram no arquivo.`),
      el("div", { class: "aviso" }, "Guarde o arquivo num lugar seguro: ele tem dados dos membros. Para receber, a sua DM precisa estar aberta para o bot."),
      estado,
      el("div", { class: "acoes" }, fazer));
  }

  // ----- Rifas globais (só o dono) -----
  async function abaRifas() {
    let d = await api("GET", "/rifas");

    function desenhar() {
      const ativos = {};
      const mins = {};
      const maxs = {};

      const preco = el("input", { type: "number", min: "1", max: "1000000", step: "1", value: String(d.config.preco), "aria-label": "Preço do bilhete" });
      const canal = el("input", { type: "text", inputmode: "numeric", maxlength: "25", placeholder: "ID do canal onde as rifas aparecem (opcional)", "aria-label": "Canal" });

      canal.value = d.config.canal_id || "";

      const linhas = d.tipos.map(t => {
        const lig = el("input", { type: "checkbox", "aria-label": `Ligar rifa ${t.nome}` });
        const mn = el("input", { type: "number", min: "1", step: "1", "aria-label": "Prêmio mínimo" });
        const mx = el("input", { type: "number", min: "1", step: "1", "aria-label": "Prêmio máximo" });

        lig.checked = !!d.config.ativo[t.tipo];
        mn.value = String(d.config.premios[t.tipo].min);
        mx.value = String(d.config.premios[t.tipo].max);
        ativos[t.tipo] = lig; mins[t.tipo] = mn; maxs[t.tipo] = mx;

        return el("div", { class: "equipe-cartao" },
          el("label", { class: "equipe-topo" }, lig, el("b", {}, `${t.emoji} ${t.nome}`)),
          campo("Prêmio mínimo (começa aqui)", mn),
          campo("Prêmio máximo (teto)", mx));
      });

      const salvar = el("button", { class: "botao", type: "button" }, "💾 Salvar");

      salvar.addEventListener("click", async () => {
        salvar.disabled = true;

        const corpoCfg = {
          preco: Number(preco.value), canal_id: canal.value.trim(),
          ativo: Object.fromEntries(d.tipos.map(t => [t.tipo, ativos[t.tipo].checked])),
          premios: Object.fromEntries(d.tipos.map(t => [t.tipo, { min: Number(mins[t.tipo].value), max: Number(maxs[t.tipo].value) }]))
        };

        const r = await tentar(() => api("PUT", "/rifas", corpoCfg), "Salvo ✓ (vale para as próximas rifas)");

        if (r) { d = r; desenhar(); }

        salvar.disabled = false;
      });

      const atuais = d.atuais.length
        ? d.atuais.map(a => {
          const b = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "🎲 Sortear agora");

          b.addEventListener("click", async () => {
            if (!confirm(`Sortear a Rifa ${a.nome} agora? O prêmio é pago na hora e uma nova rifa começa.`)) return;

            b.disabled = true;

            const r = await tentar(() => api("POST", `/rifas/${a.id}/sortear`), "Sorteada ✓");

            if (r) { d = r; desenhar(); } else b.disabled = false;
          });

          return el("div", { class: "equipe-linha" },
            el("span", {}, `${a.nome}: 🏆 ${num(a.premio_atual)} (teto ${num(a.premio_max)}) • ${num(a.bilhetes)} bilhetes • ${a.participantes} pessoa(s) • termina ${data(a.termina_em)}`), b);
        })
        : [el("p", { class: "legenda" }, "Nenhuma rifa aberta agora (elas abrem sozinhas em até 30 segundos).")];

      const hist = d.ganhadores.length
        ? d.ganhadores.map(g => el("p", { class: "legenda" }, `${g.tipo_nome}: ${g.nome || g.ganhador_id} ganhou 🪙 ${num(g.premio)} (${data(g.em)})`))
        : [el("p", { class: "legenda" }, "Ainda não houve nenhum sorteio.")];

      corpo.replaceChildren(
        el("p", { class: "legenda" }, "Rifas do bot inteiro (valem em todos os servidores). Cada uma começa e termina sozinha: a diária à meia-noite, a semanal na segunda, a mensal no dia 1 e a anual em 1º de janeiro (horário de Brasília). O prêmio começa no mínimo e sobe com cada bilhete comprado até o teto. Quem resgata o Daily ganha 1 bilhete grátis na diária."),
        el("b", {}, "Rifas abertas agora"), ...atuais,
        el("b", {}, "Configuração"),
        campo("Preço do bilhete (moedas)", preco),
        campo("Canal para postar as rifas (ID, opcional)", canal),
        ...linhas,
        el("p", { class: "legenda" }, "As mudanças valem a partir da próxima rifa de cada tipo. Desligar um tipo deixa a atual terminar e não abre outra."),
        el("div", { class: "acoes" }, salvar),
        el("b", {}, "Últimos ganhadores"), ...hist);
    }

    desenhar();
  }

  // ----- Equipe (só o dono) -----
  async function abaEquipe() {
    let d = await api("GET", "/equipe");
    const lista = el("div", {});
    const novoId = el("input", { type: "text", inputmode: "numeric", placeholder: "ID do Discord da pessoa (só números)", maxlength: "25", "aria-label": "ID da pessoa" });
    const adicionar = el("button", { class: "botao", type: "button" }, "➕ Adicionar");
    const NIVEIS = [["0", "Sem acesso"], ["1", "👁️ Ver"], ["2", "🛠️ Gerenciar"]];

    function cartao(p) {
      const selects = d.abas.map(a => {
        const s = el("select", { "aria-label": a.nome }, ...NIVEIS.map(([v, n]) => el("option", { value: v }, n)));
        s.value = String(p.permissoes[a.id] || 0);

        return { id: a.id, s, linha: el("label", { class: "equipe-linha" }, el("span", {}, a.nome), s) };
      });

      const salvar = el("button", { class: "botao botao-pequeno", type: "button" }, "💾 Salvar");
      const tirar = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "🗑️ Remover");

      salvar.addEventListener("click", async () => {
        const perms = Object.fromEntries(selects.map(x => [x.id, Number(x.s.value)]));
        const r = await tentar(() => api("PUT", "/equipe/" + p.id, { permissoes: perms }), "Acesso salvo ✓");

        if (r) { d = r; desenhar(); }
      });

      tirar.addEventListener("click", async () => {
        if (!confirm(`Tirar ${p.nome} da equipe? Ela perde todo o acesso.`)) return;

        const r = await tentar(() => api("DELETE", "/equipe/" + p.id), "Pessoa removida ✓");

        if (r) { d = r; desenhar(); }
      });

      return el("div", { class: "dono-stat equipe-cartao" },
        el("div", { class: "equipe-topo" },
          p.avatar ? el("img", { src: p.avatar, alt: "", width: "36", height: "36", style: "border-radius:50%" }) : el("div", { class: "sem-icone" }, "?"),
          el("div", {}, el("b", {}, p.nome), el("div", { class: "legenda" }, (p.usuario ? "@" + p.usuario + " • " : "") + p.id))),
        ...selects.map(x => x.linha),
        el("div", { class: "acoes" }, salvar, tirar));
    }

    function desenhar() {
      lista.replaceChildren(...(d.pessoas.length
        ? d.pessoas.map(cartao)
        : [el("p", { class: "legenda" }, "Ninguém na equipe ainda. Adicione alguém pelo ID abaixo.")]));
    }

    adicionar.addEventListener("click", async () => {
      const r = await tentar(() => api("POST", "/equipe", { id: novoId.value.trim(), permissoes: {} }), "Pessoa adicionada ✓ — agora escolha o que ela pode ver ou gerenciar.");

      if (r) { d = r; novoId.value = ""; desenhar(); }
    });

    corpo.replaceChildren(
      el("p", { class: "legenda" }, "Dê acesso a outras pessoas, aba por aba. 👁️ Ver = só olhar. 🛠️ Gerenciar = também alterar. A aba Equipe é sempre só sua."),
      el("div", { class: "aviso" }, "Cuidado: “Gerenciar” em Console (o bot fala e age como você), Economia (mexe em moedas), Servidores (tirar o bot de um servidor) e Premium dá poder de verdade. “Ver” no Console também deixa ler as conversas privadas do bot."),
      el("h3", {}, "➕ Adicionar pessoa"),
      el("p", { class: "legenda" }, "Para pegar o ID: no Discord ligue o Modo desenvolvedor (Configurações > Avançado), toque na pessoa e escolha “Copiar ID”."),
      el("div", { class: "acoes" }, novoId, adicionar),
      el("h3", {}, `👥 Equipe (${d.pessoas.length}/${d.max})`),
      lista,
      el("h3", {}, "📜 Atividade recente"),
      el("p", { class: "legenda" }, "Tudo que a equipe alterou nos últimos 30 dias (só olhar não aparece aqui). Guardo a ação, não o conteúdo."),
      ...(d.atividade && d.atividade.length
        ? [el("ul", { class: "legenda", style: "margin:0 0 16px 18px" }, ...d.atividade.map(a => {
            const verbo = { POST: "criou/enviou em", PUT: "alterou em", DELETE: "apagou em" }[a.metodo] || a.metodo + " em";

            return el("li", {}, `${data(a.em)} — `, el("b", {}, a.nome), ` ${verbo} ${a.rota || "—"}`);
          }))]
        : [el("p", { class: "legenda" }, "Nenhuma alteração ainda.")]));

    desenhar();
  }

  const RENDER = { rifas: abaRifas, backup: abaBackup, equipe: abaEquipe, monitor: abaMonitor, servidores: abaServidores, premium: abaPremium, erros: abaErros, uso: () => abaUso(7), bloqueios: abaBloqueios, economia: abaEconomia, avisos: abaAvisos, transmissao: abaTransmissao, console: abaConsole };

  async function abrir(nova) {
    aba = nova;
    parar();

    for (const b of abas.children) b.setAttribute("aria-selected", String(b.dataset.aba === aba));

    // Só ver: avisa e esmaece os botões de ação (o servidor também bloqueia qualquer alteração).
    const soLeitura = !eu.dono && nivelDa(aba) === 1;

    corpo.classList.toggle("so-leitura", soLeitura);
    faixa.replaceChildren(...(soLeitura ? [el("div", { class: "aviso" }, "👁️ Você tem acesso só para ver esta aba. Os botões de alterar estão desligados.")] : []));

    corpo.replaceChildren(el("p", { class: "legenda" }, "Carregando…"));

    try {
      await RENDER[aba]();
    } catch (e) {
      corpo.replaceChildren(el("div", { class: "aviso erro" }, e.message));
    }
  }

  abas.replaceChildren(...ABAS.map(([k, nome]) =>
    el("button", { class: "aba", type: "button", role: "tab", "data-aba": k, "aria-selected": String(k === aba), onclick: () => abrir(k) }, nome)));

  app.replaceChildren(
    el("button", { class: "link", type: "button", onclick: () => { parar(); telaServidores(); } }, "← Voltar"),
    el("h1", {}, "🛠️ Área do dono"),
    abas, faixa, corpo);

  await abrir(aba);
}

// ---------- Mensagens em vários idiomas ----------

async function secaoIdiomas(id, alvo) {
  const base = `/api/guilds/${id}/idiomas`;
  let d = await chamar(base);

  const nomeDe = c => d.idiomas.find(i => i.codigo === c)?.nome || c;
  const bandeiraDe = c => d.idiomas.find(i => i.codigo === c)?.bandeira || "🌍";

  function lista() {
    alvo.replaceChildren(
      el("p", { class: "legenda" }, "Escreva uma mensagem uma vez e ofereça vários idiomas: ela sai no canal com um menu de idiomas e cada pessoa vê o texto na língua que escolher (só ela vê). Você pode traduzir automaticamente ou colar o seu próprio texto pronto."),
      el("div", { class: "acoes-topo" },
        el("button", { class: "botao botao-pequeno", type: "button", onclick: () => editor(null) }, "➕ Nova mensagem")),
      ...(d.mensagens.length ? d.mensagens.map(cartao) : [el("div", { class: "aviso" }, "Nenhuma mensagem ainda. Clique em “Nova mensagem”.")])
    );
  }

  function cartao(m) {
    const canal = d.canais.find(c => c.id === m.canal_id);
    const apagar = el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "🗑️ Apagar");

    apagar.addEventListener("click", async () => {
      if (!confirm(`Apagar “${m.nome}”? A mensagem no Discord também será apagada.`)) return;

      apagar.disabled = true;

      try {
        d = await chamar(`${base}/${m.id}`, { method: "DELETE" });
        aviso("Mensagem apagada ✓");
        lista();
      } catch (er) {
        apagar.disabled = false;
        aviso(er.message, true);
      }
    });

    return el("div", { class: "cartao-embed" },
      el("div", { class: "txt" },
        el("b", {}, m.nome),
        el("span", {}, `${m.formato === "embed" ? "🧩 Embed" : "💬 Texto"} • ${m.idiomas.map(bandeiraDe).join(" ")}${canal ? ` • #${canal.nome}` : " • canal removido"}`)),
      el("div", { class: "acoes-cartao" },
        m.link ? el("a", { class: "botao botao-pequeno botao-claro", href: m.link, target: "_blank", rel: "noopener noreferrer" }, "Abrir") : "",
        el("button", { class: "botao botao-pequeno", type: "button", onclick: () => editor(m) }, "✏️ Editar"),
        apagar));
  }

  function editor(m) {
    const novo = !m;
    let formato = m?.formato || "texto";
    let escolhidos = m ? [...m.idiomas] : ["pt", "en"];
    let padrao = m?.padrao || escolhidos[0];
    let aba = padrao;
    const textos = {};

    for (const c of d.idiomas.map(i => i.codigo)) {
      textos[c] = { texto: "", titulo: "", descricao: "", rodape: "", ...(m?.textos?.[c] || {}) };
    }

    const nome = el("input", { type: "text", maxlength: "100" });
    nome.value = m?.nome || "Mensagem";

    const seletorFormato = el("select", { "aria-label": "Formato" },
      el("option", { value: "texto" }, "💬 Texto normal"),
      el("option", { value: "embed" }, "🧩 Embed"));
    seletorFormato.value = formato;

    const canal = el("select", { "aria-label": "Canal" }, el("option", { value: "" }, "— escolha um canal —"),
      ...d.canais.map(c => el("option", { value: c.id }, "#" + c.nome)));
    canal.value = m?.canal_id || "";

    const cor = el("input", { type: "color", "aria-label": "Cor" });
    cor.value = (m?.cor || "#5865F2").toLowerCase();

    const imagem = el("input", { type: "url", placeholder: "https://… (imagem grande, opcional)", maxlength: "1000" });
    imagem.value = m?.imagem || "";

    const thumb = el("input", { type: "url", placeholder: "https://… (imagem pequena, opcional)", maxlength: "1000" });
    thumb.value = m?.thumbnail || "";

    const caixaChips = el("div", { class: "chips-idioma" });
    const seletorPadrao = el("select", { "aria-label": "Idioma padrão" });
    const caixaAbas = el("div", { class: "abas", role: "tablist" });
    const caixaCampos = el("div", {});
    const caixaPrevia = el("div", { class: "previa" });
    const caixaEmbed = el("div", {});
    const sobrescrever = el("input", { type: "checkbox", "aria-label": "Sobrescrever textos já preenchidos" });

    function preenchido(c) {
      const t = textos[c];

      return formato === "texto" ? !!t.texto.trim() : !!(t.titulo.trim() || t.descricao.trim());
    }

    function desenharChips() {
      caixaChips.replaceChildren(...d.idiomas.map(i => {
        const ligado = escolhidos.includes(i.codigo);

        return el("button", {
          class: "aba", type: "button", "aria-selected": ligado ? "true" : "false",
          title: ligado ? "Clique para tirar" : "Clique para adicionar",
          onclick: () => {
            if (ligado) {
              if (escolhidos.length <= 2) return aviso("Escolha pelo menos 2 idiomas.", true);

              escolhidos = escolhidos.filter(x => x !== i.codigo);

              if (padrao === i.codigo) padrao = escolhidos[0];
              if (aba === i.codigo) aba = padrao;
            } else {
              escolhidos.push(i.codigo);
            }

            desenhar();
          }
        }, `${i.bandeira} ${i.nome}`);
      }));

      seletorPadrao.replaceChildren(...escolhidos.map(c => el("option", { value: c }, `${bandeiraDe(c)} ${nomeDe(c)}`)));
      seletorPadrao.value = padrao;
    }

    function desenharAbas() {
      caixaAbas.replaceChildren(...escolhidos.map(c =>
        el("button", {
          class: "aba", type: "button", role: "tab", "aria-selected": c === aba ? "true" : "false",
          onclick: () => { aba = c; desenharAbas(); desenharCampos(); previa(); }
        }, `${bandeiraDe(c)} ${nomeDe(c)}${c === padrao ? " ★" : ""} ${preenchido(c) ? "✓" : "○"}`)));
    }

    function campoTexto(chave, titulo, { multi = false, max = 256 } = {}) {
      const c = multi ? el("textarea", { rows: formato === "texto" ? "8" : "5", maxlength: String(max) }) : el("input", { type: "text", maxlength: String(max) });

      c.value = textos[aba][chave] || "";
      c.addEventListener("input", () => { textos[aba][chave] = c.value; desenharAbas(); previa(); });

      return el("label", { class: "campo" }, el("b", {}, titulo), c);
    }

    function desenharCampos() {
      const t = `${bandeiraDe(aba)} ${nomeDe(aba)}`;

      caixaCampos.replaceChildren(...(formato === "texto"
        ? [campoTexto("texto", `Texto em ${t}`, { multi: true, max: d.limites.texto })]
        : [
          campoTexto("titulo", `Título em ${t}`, { max: d.limites.titulo }),
          campoTexto("descricao", `Descrição em ${t}`, { multi: true, max: d.limites.descricao }),
          campoTexto("rodape", `Rodapé em ${t}`, { max: d.limites.rodape })
        ]));

      caixaEmbed.style.display = formato === "embed" ? "" : "none";
    }

    function previa() {
      const t = textos[aba];
      const menu = el("div", { class: "previa-botoes" },
        el("span", { class: "previa-botao secondary" }, `🌍 Idioma / Language ▾  (${escolhidos.map(bandeiraDe).join(" ")})`));

      let corpo;

      if (formato === "texto") {
        corpo = el("p", { class: "previa-texto" }, t.texto || "(texto vazio)");
      } else {
        const emb = el("div", { class: "previa-embed" });

        emb.style.setProperty("--cor", cor.value);

        if (t.titulo) emb.append(el("b", {}, t.titulo));
        if (t.descricao) emb.append(el("p", {}, t.descricao));
        if (!t.titulo && !t.descricao) emb.append(el("p", { class: "legenda" }, "(embed vazio)"));
        if (t.rodape) emb.append(el("span", { class: "previa-autor" }, t.rodape));

        corpo = emb;
      }

      caixaPrevia.replaceChildren(
        el("span", { class: "legenda" }, aba === padrao
          ? "Prévia no canal (idioma padrão):"
          : `Prévia do que a pessoa recebe ao escolher ${nomeDe(aba)} (resposta privada):`),
        corpo,
        aba === padrao ? menu : "");
    }

    function desenhar() {
      desenharChips();
      desenharAbas();
      desenharCampos();
      previa();
    }

    seletorFormato.addEventListener("change", () => { formato = seletorFormato.value; desenhar(); });
    seletorPadrao.addEventListener("change", () => { padrao = seletorPadrao.value; aba = padrao; desenhar(); });
    cor.addEventListener("input", previa);

    caixaEmbed.append(
      el("label", { class: "campo" }, el("b", {}, "Cor do embed"), cor),
      el("label", { class: "campo" }, el("b", {}, "Imagem"), imagem),
      el("label", { class: "campo" }, el("b", {}, "Imagem pequena (canto)"), thumb));

    // ----- tradução automática -----
    const botaoTraduzir = el("button", { class: "botao botao-pequeno", type: "button" }, "🤖 Traduzir automaticamente");

    botaoTraduzir.addEventListener("click", async () => {
      const origem = textos[padrao];

      if (!preenchido(padrao)) return aviso(`Escreva primeiro o texto em ${nomeDe(padrao)} (idioma padrão).`, true);

      const chaves = formato === "texto" ? ["texto"] : ["titulo", "descricao", "rodape"];
      const destinos = escolhidos.filter(c => c !== padrao && (sobrescrever.checked || !preenchido(c)));

      if (!destinos.length) return aviso("Todos os idiomas já têm texto. Marque “sobrescrever” para traduzir de novo.");

      botaoTraduzir.disabled = true;
      botaoTraduzir.textContent = "Traduzindo…";

      try {
        const campos = {};

        for (const k of chaves) campos[k] = origem[k];

        const r = await chamar(`${base}/traduzir`, { method: "POST", body: JSON.stringify({ de: padrao, para: destinos, campos }) });

        for (const [c, t] of Object.entries(r.traducoes)) {
          for (const k of chaves) textos[c][k] = t[k] ?? "";
        }

        desenhar();

        if (r.falhas?.length) aviso(`Não consegui traduzir: ${r.falhas.map(nomeDe).join(", ")}. Tente de novo ou cole o texto pronto.`, true);
        else aviso("Traduzido ✓ Confira os textos antes de enviar.");
      } catch (er) {
        aviso(er.message, true);
      } finally {
        botaoTraduzir.disabled = false;
        botaoTraduzir.textContent = "🤖 Traduzir automaticamente";
      }
    });

    const enviar = el("button", { class: "botao", type: "button" }, novo ? "📤 Enviar para o canal" : "💾 Salvar e atualizar a mensagem");

    enviar.addEventListener("click", async () => {
      const faltando = escolhidos.filter(c => !preenchido(c));

      if (faltando.length) return aviso(`Falta o texto em: ${faltando.map(nomeDe).join(", ")}. Use “Traduzir automaticamente” ou cole o texto pronto.`, true);

      enviar.disabled = true;

      try {
        const so = {};

        for (const c of escolhidos) so[c] = textos[c];

        const corpo = {
          nome: nome.value, formato, canal_id: canal.value, padrao, idiomas: escolhidos,
          cor: cor.value.toUpperCase(), imagem: imagem.value, thumbnail: thumb.value, textos: so
        };

        d = await chamar(novo ? base : `${base}/${m.id}`, { method: novo ? "POST" : "PUT", body: JSON.stringify(corpo) });
        aviso(novo ? "Mensagem enviada ✓" : "Mensagem atualizada ✓");
        lista();
      } catch (er) {
        enviar.disabled = false;
        aviso(er.message, true);
      }
    });

    alvo.replaceChildren(
      el("button", { class: "link", type: "button", onclick: lista }, "← Mensagens em idiomas"),
      el("label", { class: "campo" }, el("b", {}, "Nome (só pra você achar depois)"), nome),
      el("label", { class: "campo" }, el("b", {}, "Formato"), seletorFormato),
      el("label", { class: "campo" }, el("b", {}, "Canal"), canal),
      el("b", {}, "Idiomas disponíveis (toque pra ligar/desligar)"),
      caixaChips,
      el("label", { class: "campo" }, el("b", {}, "Idioma padrão (o que aparece no canal) ★"), seletorPadrao),
      caixaEmbed,
      el("b", {}, "Texto de cada idioma"),
      el("p", { class: "legenda" }, "Escreva no idioma padrão e traduza, ou cole o texto pronto em cada aba. ✓ = preenchido."),
      caixaAbas,
      caixaCampos,
      el("div", { class: "acoes-topo" }, botaoTraduzir,
        el("label", { class: "mini" }, sobrescrever, " sobrescrever textos já preenchidos")),
      caixaPrevia,
      enviar);

    desenhar();
  }

  lista();
}

// ---------- Rifas ----------

async function secaoRifas(id, alvo) {
  const base = `/api/guilds/${id}/rifas`;
  let d = await chamar(base);

  const num = n => Number(n).toLocaleString("pt-BR");
  const quando = ms => new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const ROTULO = { aberta: "🟢 Aberta", encerrada: "🏁 Encerrada", cancelada: "⚪ Cancelada" };

  function lista() {
    alvo.replaceChildren(
      el("p", { class: "legenda" }, "Crie uma rifa: os membros compram bilhetes com as moedas do bot (botões na mensagem) e, na data marcada, o bot sorteia sozinho, paga o prêmio e avisa o ganhador. Quem tem mais bilhetes tem mais chance."),
      el("div", { class: "acoes-topo" },
        el("button", { class: "botao botao-pequeno", type: "button", onclick: formulario }, "➕ Nova rifa")),
      ...(d.rifas.length ? d.rifas.map(cartao) : [el("div", { class: "aviso" }, "Nenhuma rifa ainda. Clique em “Nova rifa”.")])
    );
  }

  function acao(botao, url, metodo, confirmacao, sucesso) {
    botao.addEventListener("click", async () => {
      if (!confirm(confirmacao)) return;

      botao.disabled = true;

      try {
        d = await chamar(url, { method: metodo });
        aviso(sucesso(d.resultado));
        lista();
      } catch (er) {
        botao.disabled = false;
        aviso(er.message, true);
      }
    });

    return botao;
  }

  function cartao(r) {
    const canal = d.canais.find(c => c.id === r.canal_id);
    const botoes = [];

    if (r.link) botoes.push(el("a", { class: "botao botao-pequeno botao-claro", href: r.link, target: "_blank", rel: "noopener noreferrer" }, "Abrir"));

    if (r.status === "aberta") {
      botoes.push(acao(el("button", { class: "botao botao-pequeno", type: "button" }, "🎲 Sortear agora"),
        `${base}/${r.id}/sortear`, "POST", `Sortear “${r.nome}” agora? O prêmio é pago na hora.`,
        x => x?.ganhador_id ? "Sorteado ✓" : "Encerrada (sem participantes) ✓"));

      botoes.push(acao(el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "✖ Cancelar"),
        `${base}/${r.id}/cancelar`, "POST", `Cancelar “${r.nome}”? Todos os bilhetes serão devolvidos em moedas.`,
        x => `Rifa cancelada ✓ (${x?.devolvidos ?? 0} pessoa(s) reembolsada(s))`));
    } else {
      botoes.push(acao(el("button", { class: "botao botao-pequeno botao-claro", type: "button" }, "🗑️ Apagar"),
        `${base}/${r.id}`, "DELETE", `Apagar “${r.nome}” do histórico? A mensagem no Discord também será apagada.`, () => "Rifa apagada ✓"));
    }

    const linha2 = r.status === "aberta"
      ? `Termina ${quando(r.termina_em)} • ${num(r.vendidos)}/${num(r.max_bilhetes)} bilhetes • ${r.participantes} pessoa(s) • prêmio 🪙 ${num(r.premio_atual)}`
      : r.status === "encerrada"
        ? (r.ganhador_id ? `Ganhador: ${r.ganhador_nome || r.ganhador_id} • prêmio 🪙 ${num(r.premio_atual)}` : "Encerrada sem participantes")
        : "Bilhetes devolvidos";

    return el("div", { class: "cartao-embed" },
      el("div", { class: "txt" },
        el("b", {}, `${ROTULO[r.status] || r.status} — ${r.nome}`),
        el("span", {}, `${linha2}${canal ? ` • #${canal.nome}` : ""}`)),
      el("div", { class: "acoes-cartao" }, ...botoes));
  }

  function formulario() {
    const L = d.limites;

    const campoNum = (titulo, valor, min, max, dica = "") => {
      const i = el("input", { type: "number", min: String(min), max: String(max), step: "1", inputmode: "numeric" });

      i.value = String(valor);

      return { i, no: el("label", { class: "campo" }, el("b", {}, titulo), i, dica ? el("small", { class: "legenda" }, dica) : "") };
    };

    const nome = el("input", { type: "text", maxlength: String(L.nome), placeholder: "Ex.: Rifa de Ano Novo" });
    const desc = el("textarea", { rows: "3", maxlength: String(L.descricao), placeholder: "Conte sobre a rifa (opcional)" });
    const canal = el("select", { "aria-label": "Canal" }, el("option", { value: "" }, "— escolha um canal —"),
      ...d.canais.map(c => el("option", { value: c.id }, "#" + c.nome)));

    const preco = campoNum("Preço do bilhete (moedas)", 100, 1, L.preco);
    const premio = campoNum("Prêmio fixo (moedas)", 1000, 0, L.premio, "As moedas do prêmio são criadas pelo bot (não saem de ninguém).");
    const pct = campoNum("% das vendas somado ao prêmio", 0, 0, 100, "Ex.: 50 = metade do dinheiro dos bilhetes vendidos vai pro prêmio, além do fixo.");
    const total = campoNum("Total de bilhetes", 100, 1, L.bilhetes);
    const por = campoNum("Máximo de bilhetes por pessoa", 10, 1, L.porPessoa);

    const fim = el("input", { type: "datetime-local", "aria-label": "Data do sorteio" });
    const amanha = new Date(Date.now() + 24 * 3600 * 1000 - new Date().getTimezoneOffset() * 60000);

    fim.value = amanha.toISOString().slice(0, 16);

    const enviar = el("button", { class: "botao", type: "button" }, "📤 Criar e enviar para o canal");

    enviar.addEventListener("click", async () => {
      const ms = new Date(fim.value).getTime();

      if (!Number.isFinite(ms)) return aviso("Escolha a data e a hora do sorteio.", true);

      enviar.disabled = true;

      try {
        d = await chamar(base, {
          method: "POST",
          body: JSON.stringify({
            nome: nome.value, descricao: desc.value, canal_id: canal.value,
            preco: Number(preco.i.value), premio_base: Number(premio.i.value), pct_vendas: Number(pct.i.value),
            max_bilhetes: Number(total.i.value), max_por_pessoa: Number(por.i.value), termina_em: ms
          })
        });

        aviso("Rifa criada ✓");
        lista();
      } catch (er) {
        enviar.disabled = false;
        aviso(er.message, true);
      }
    });

    alvo.replaceChildren(
      el("button", { class: "link", type: "button", onclick: lista }, "← Rifas"),
      el("label", { class: "campo" }, el("b", {}, "Nome"), nome),
      el("label", { class: "campo" }, el("b", {}, "Descrição"), desc),
      el("label", { class: "campo" }, el("b", {}, "Canal"), canal),
      preco.no, premio.no, pct.no, total.no, por.no,
      el("label", { class: "campo" }, el("b", {}, "Data e hora do sorteio (no seu fuso)"), fim),
      el("p", { class: "legenda" }, "O sorteio é automático nessa hora (o bot confere a cada 30 segundos). Rifas não podem ser editadas: se errar, cancele (os bilhetes voltam) e crie outra."),
      enviar);
  }

  lista();
}

function tela() {
  if (!logado()) return telaLogin(app, "Autorize o aplicativo para configurar o bot nos servidores onde você é administrador.");

  return telaServidores();
}

window.aoSessaoExpirar = tela;

tela();
