// =====================================================
// 💬 CONSOLE DO BOT — um "Discord" dentro do painel (só o dono)
// =====================================================
// Usa os helpers de auth.js (el, aviso) e recebe `api` do painel.js.
// Todo texto vem do Discord e é desenhado com textContent/nós DOM (nunca innerHTML).

(function () {
  const CDN = "https://cdn.discordapp.com";
  const hora = ms => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const dataHora = ms => {
    const d = new Date(ms), hoje = new Date();
    return d.toDateString() === hoje.toDateString() ? "Hoje às " + hora(ms) : d.toLocaleDateString("pt-BR") + " " + hora(ms);
  };
  const hex = n => (n == null ? null : "#" + Number(n).toString(16).padStart(6, "0"));
  const tamanho = b => (b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");
  const seguro = u => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? u : null; } catch { return null; } };

  // ---------- markdown do Discord -> nós DOM ----------

  const RE = new RegExp([
    "(`+)([\\s\\S]*?[^`])\\1(?!`)",          // 1,2 código
    "\\*\\*([\\s\\S]+?)\\*\\*(?!\\*)",       // 3 negrito
    "__([\\s\\S]+?)__(?!_)",                  // 4 sublinhado
    "\\*(?!\\s)([^*\\n]+?)\\*(?!\\*)",       // 5 itálico
    "\\b_(?!\\s)([^_\\n]+?)_\\b",            // 6 itálico _
    "~~([\\s\\S]+?)~~",                       // 7 riscado
    "\\|\\|([\\s\\S]+?)\\|\\|",              // 8 spoiler
    "<@!?(\\d+)>",                            // 9 usuário
    "<@&(\\d+)>",                             // 10 cargo
    "<#(\\d+)>",                              // 11 canal
    "<(a?):(\\w+):(\\d+)>",                   // 12,13,14 emoji
    "<t:(\\d+)(?::([tTdDfFR]))?>",           // 15,16 horário
    "(https?:\\/\\/[^\\s<>]+[^\\s<>.,;:!?)\\]])", // 17 link
    "(@everyone|@here)"                       // 18
  ].join("|"), "g");

  function formatarHorario(seg, estilo) {
    const d = new Date(seg * 1000);
    const o = {
      t: d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
      T: d.toLocaleTimeString("pt-BR"),
      d: d.toLocaleDateString("pt-BR"),
      D: d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" }),
      f: d.toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "short" }),
      F: d.toLocaleString("pt-BR", { dateStyle: "full", timeStyle: "short" })
    };
    if (estilo === "R") {
      const s = Math.round((d - Date.now()) / 1000), a = Math.abs(s);
      const [v, u] = a < 60 ? [a, "segundo"] : a < 3600 ? [Math.round(a / 60), "minuto"] : a < 86400 ? [Math.round(a / 3600), "hora"] : [Math.round(a / 86400), "dia"];
      const t = `${v} ${u}${v === 1 ? "" : "s"}`;
      return s < 0 ? `há ${t}` : `em ${t}`;
    }
    return o[estilo || "f"];
  }

  function inline(texto, ctx, pai) {
    let ultimo = 0, m;
    const re = new RegExp(RE.source, "g");   // uma por chamada: o markdown é recursivo

    const txt = t => { if (t) pai.append(document.createTextNode(t)); };

    while ((m = re.exec(texto))) {
      txt(texto.slice(ultimo, m.index));
      ultimo = re.lastIndex;

      let no;
      if (m[2] !== undefined) no = el("code", { class: "dc-codigo-i" }, m[2]);
      else if (m[3] !== undefined) { no = el("strong"); inline(m[3], ctx, no); }
      else if (m[4] !== undefined) { no = el("u"); inline(m[4], ctx, no); }
      else if (m[5] !== undefined || m[6] !== undefined) { no = el("em"); inline(m[5] ?? m[6], ctx, no); }
      else if (m[7] !== undefined) { no = el("s"); inline(m[7], ctx, no); }
      else if (m[8] !== undefined) {
        no = el("span", { class: "dc-spoiler", title: "Clique para revelar" }); inline(m[8], ctx, no);
        no.addEventListener("click", () => no.classList.add("aberto"));
      }
      else if (m[9] !== undefined) no = el("span", { class: "dc-mencao" }, "@" + (ctx.mencoes?.usuarios?.[m[9]] || "usuário"));
      else if (m[10] !== undefined) {
        const c = ctx.mencoes?.cargos?.[m[10]];
        no = el("span", { class: "dc-mencao", style: c?.cor ? `color:${hex(c.cor)}` : "" }, "@" + (c?.nome || "cargo"));
      }
      else if (m[11] !== undefined) no = el("span", { class: "dc-mencao" }, "#" + (ctx.mencoes?.canais?.[m[11]] || "canal"));
      else if (m[14] !== undefined) no = el("img", { class: "dc-emoji", src: `${CDN}/emojis/${m[14]}.${m[12] ? "gif" : "png"}?size=48`, alt: ":" + m[13] + ":", title: ":" + m[13] + ":", loading: "lazy" });
      else if (m[15] !== undefined) no = el("span", { class: "dc-horario" }, formatarHorario(Number(m[15]), m[16]));
      else if (m[17] !== undefined) {
        const u = seguro(m[17]);
        no = u ? el("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, m[17]) : document.createTextNode(m[17]);
      }
      else no = el("span", { class: "dc-mencao" }, m[18]);

      pai.append(no);
    }

    txt(texto.slice(ultimo));
  }

  function markdown(texto, ctx = {}) {
    const raiz = el("div", { class: "dc-md" });
    const partes = String(texto || "").split(/```(?:[\w+-]*\n)?([\s\S]*?)```/);

    partes.forEach((p, i) => {
      if (i % 2) { raiz.append(el("pre", { class: "dc-codigo" }, p.replace(/\n$/, ""))); return; }

      const linhas = p.split("\n");
      let citacao = null;

      linhas.forEach((l, k) => {
        const q = l.match(/^>{1,3} ?(.*)$/);

        if (q) {
          if (!citacao) { citacao = el("blockquote", { class: "dc-citacao" }); raiz.append(citacao); }
          else citacao.append(document.createElement("br"));
          inline(q[1], ctx, citacao);
          return;
        }

        citacao = null;

        const h = l.match(/^(#{1,3}) (.+)$/), pequeno = l.match(/^-# (.+)$/), lista = l.match(/^[-*] (.+)$/);
        const linha = el("div", { class: h ? "dc-h dc-h" + h[1].length : pequeno ? "dc-pequeno" : "dc-linha" });

        if (lista) linha.append(document.createTextNode("• "));
        inline(h ? h[2] : pequeno ? pequeno[1] : lista ? lista[1] : l, ctx, linha);

        if (!l && !(k === linhas.length - 1)) linha.append(document.createElement("br"));
        if (l || k < linhas.length - 1) raiz.append(linha);
      });
    });

    return raiz;
  }

  // ---------- embeds, anexos, componentes ----------

  function emojiNo(e) {
    if (!e) return null;
    if (e.id) return el("img", { class: "dc-emoji", src: `${CDN}/emojis/${e.id}.${e.animado ? "gif" : "png"}?size=48`, alt: e.nome || "", loading: "lazy" });
    return document.createTextNode(e.nome || "");
  }

  function imagem(url, classe) {
    const u = seguro(url);
    if (!u) return null;
    const a = el("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, el("img", { class: classe, src: u, alt: "", loading: "lazy" }));
    return a;
  }

  function embedNo(e, ctx) {
    const cor = hex(e.cor) || "#4e5058";
    const lado = el("div", { class: "dc-embed-corpo" });

    if (e.autor?.nome) lado.append(el("div", { class: "dc-embed-autor" }, ...(e.autor.icone && seguro(e.autor.icone) ? [el("img", { src: e.autor.icone, alt: "", width: 24, height: 24 })] : []), e.autor.nome));
    if (e.titulo) {
      const t = el("div", { class: "dc-embed-titulo" });
      inline(e.titulo, ctx, t);
      lado.append(e.url && seguro(e.url) ? el("a", { href: e.url, target: "_blank", rel: "noopener noreferrer" }, t) : t);
    }
    if (e.descricao) lado.append(markdown(e.descricao, ctx));

    if (e.campos.length) {
      const g = el("div", { class: "dc-campos" });
      for (const c of e.campos) {
        const f = el("div", { class: "dc-campo" + (c.lado ? " lado" : "") }, el("div", { class: "dc-campo-nome" }, c.nome));
        f.append(markdown(c.valor, ctx));
        g.append(f);
      }
      lado.append(g);
    }

    const img = e.imagem && imagem(e.imagem, "dc-embed-img");
    if (img) lado.append(img);
    if (e.rodape?.texto || e.timestamp) {
      lado.append(el("div", { class: "dc-embed-rodape" }, [e.rodape?.texto, e.timestamp ? new Date(e.timestamp).toLocaleString("pt-BR") : ""].filter(Boolean).join(" • ")));
    }

    const caixa = el("div", { class: "dc-embed", style: `border-left-color:${cor}` }, lado);
    const mini = e.miniatura && imagem(e.miniatura, "dc-embed-mini");
    if (mini) caixa.append(mini);

    return caixa;
  }

  function anexoNo(a) {
    const u = seguro(a.url);
    if (!u) return null;
    if (/^image\//.test(a.tipo)) return el("div", { class: "dc-anexo" + (a.spoiler ? " dc-spoiler" : "") }, imagem(u, "dc-img"));
    if (/^video\//.test(a.tipo)) return el("video", { class: "dc-img", src: u, controls: "", preload: "metadata" });
    if (/^audio\//.test(a.tipo)) return el("audio", { src: u, controls: "", preload: "none" });
    return el("a", { class: "dc-arquivo", href: u, target: "_blank", rel: "noopener noreferrer" }, "📎 ", el("b", {}, a.nome), el("span", {}, " " + tamanho(a.tamanho)));
  }

  const ESTILOS_BOTAO = { 1: "primario", 2: "secundario", 3: "sucesso", 4: "perigo", 5: "link" };

  function componenteNo(c, ctx) {
    switch (c.tipo) {
      case 1: return el("div", { class: "dc-linha-comp" }, ...(c.filhos || []).map(x => componenteNo(x, ctx)));
      case 2: {
        const b = el(c.url && seguro(c.url) ? "a" : "span", {
          class: `dc-botao ${ESTILOS_BOTAO[c.estilo] || "secundario"}${c.desativado ? " off" : ""}`,
          title: c.url ? c.url : "Botão (só visualização)",
          ...(c.url && seguro(c.url) ? { href: c.url, target: "_blank", rel: "noopener noreferrer" } : {})
        });
        const e = emojiNo(c.emoji);
        if (e) b.append(e, " ");
        if (c.rotulo) b.append(c.rotulo);
        return b;
      }
      case 3: case 5: case 6: case 7: case 8:
        return el("div", { class: "dc-select" }, c.placeholder || "Selecione…", el("span", {}, "▾"));
      case 9: {
        const s = el("div", { class: "dc-secao" }, el("div", { class: "dc-secao-txt" }, ...(c.filhos || []).map(x => componenteNo(x, ctx))));
        if (c.acessorio) s.append(componenteNo(c.acessorio, ctx));
        return s;
      }
      case 10: return markdown(c.texto, ctx);
      case 11: return imagem(c.midia, "dc-embed-mini") || document.createTextNode("");
      case 12: {
        const g = el("div", { class: "dc-galeria" });
        for (const i of c.itens || []) { const n = imagem(i.url, "dc-img"); if (n) g.append(n); }
        return g;
      }
      case 13: return c.arquivo && seguro(c.arquivo) ? el("a", { class: "dc-arquivo", href: c.arquivo, target: "_blank", rel: "noopener noreferrer" }, "📎 arquivo") : document.createTextNode("");
      case 14: return el("hr", { class: "dc-sep" + (c.divisor === false ? " invisivel" : "") });
      case 17: return el("div", { class: "dc-embed dc-container", style: `border-left-color:${hex(c.cor) || "#4e5058"}` }, ...(c.filhos || []).map(x => componenteNo(x, ctx)));
      default: return document.createTextNode("");
    }
  }

  // ---------- montagem ----------

  window.montarConsole = function (alvo, { api, definirTimer }) {
    let servidores = [], eu = null, dms = [];
    let modo = "servidor", servidorId = null, alvoId = null, canalInfo = null;
    let msgs = [], temMais = false, assinatura = "";
    let respondendo = null, editando = null, arquivos = [], carregandoCanal = 0;

    const raiz = el("div", { class: "dc", "data-vista": "lista" });
    const trilho = el("div", { class: "dc-trilho" });
    const lateral = el("div", { class: "dc-lateral" });
    const topo = el("div", { class: "dc-topo" });
    const lista = el("div", { class: "dc-msgs", "aria-live": "polite" });
    const faixa = el("div", { class: "dc-faixa", hidden: "" });
    const chips = el("div", { class: "dc-chips" });
    const texto = el("textarea", { rows: "1", maxlength: "2000", placeholder: "Escrever como o bot…", "aria-label": "Mensagem" });
    const btnEnviar = el("button", { class: "dc-enviar", type: "button", "aria-label": "Enviar" }, "➤");
    const btnAnexo = el("button", { class: "dc-ico", type: "button", title: "Anexar arquivo", "aria-label": "Anexar arquivo" }, "📎");
    const btnEmbed = el("button", { class: "dc-ico", type: "button", title: "Montar embed", "aria-label": "Montar embed" }, "🧩");
    const entradaArq = el("input", { type: "file", multiple: "", hidden: "" });
    const mencoes = el("input", { type: "checkbox", id: "dc-menc" });
    const f = { titulo: el("input", { type: "text", maxlength: "256", placeholder: "Título" }), desc: el("textarea", { rows: "3", maxlength: "4000", placeholder: "Descrição do embed" }), cor: el("input", { type: "color", value: "#5865f2" }), img: el("input", { type: "url", placeholder: "Imagem (https://…)" }), rod: el("input", { type: "text", maxlength: "200", placeholder: "Rodapé" }) };
    const painelEmbed = el("div", { class: "dc-embed-form", hidden: "" }, f.titulo, f.desc, el("label", { class: "dc-cor" }, "Cor ", f.cor), f.img, f.rod);

    // ----- lateral -----

    const totalNaoLidas = () => dms.reduce((a, c) => a + c.naoLidas, 0);

    function desenharTrilho() {
      const dmBtn = el("button", { class: "dc-srv dc-srv-dm" + (modo === "dm" ? " ativo" : ""), type: "button", title: "Mensagens diretas", onclick: () => { modo = "dm"; servidorId = null; desenharTudo(); } }, "💬");
      if (totalNaoLidas()) dmBtn.append(el("span", { class: "dc-badge" }, String(totalNaoLidas())));
      trilho.replaceChildren(dmBtn, el("div", { class: "dc-div" }), ...servidores.map(s => el("button", {
        class: "dc-srv" + (modo === "servidor" && s.id === servidorId ? " ativo" : ""), type: "button", title: s.nome,
        onclick: () => { modo = "servidor"; servidorId = s.id; desenharTudo(); }
      }, s.icone ? el("img", { src: s.icone, alt: s.nome }) : (s.nome[0] || "?").toUpperCase())));
    }

    function abrirChat() { raiz.dataset.vista = "chat"; }

    function desenharLateral() {
      if (modo === "dm") {
        const entrada = el("input", { type: "text", placeholder: "ID do usuário…", inputmode: "numeric", "aria-label": "ID do usuário" });
        const novo = el("button", { class: "dc-mini", type: "button" }, "Abrir");
        novo.addEventListener("click", async () => {
          try {
            const r = await api("POST", "/console/dms", { usuario: entrada.value });
            entrada.value = ""; await carregarDMs(); selecionarDM(r.id);
          } catch (e) { aviso(e.message, true); }
        });

        lateral.replaceChildren(
          el("div", { class: "dc-lat-titulo" }, "Mensagens diretas"),
          el("div", { class: "dc-nova" }, entrada, novo),
          ...(dms.length ? dms.map(c => el("button", { class: "dc-canal dc-dm" + (c.id === alvoId ? " ativo" : ""), type: "button", onclick: () => selecionarDM(c.id) },
            el("img", { src: c.avatar || "", alt: "" }), el("span", { class: "dc-dm-txt" }, el("b", {}, c.nome), el("small", {}, c.ultimo || "")),
            c.naoLidas ? el("span", { class: "dc-badge" }, String(c.naoLidas)) : "")) : [el("p", { class: "dc-vazio" }, "Nenhuma conversa ainda. Quando alguém mandar DM para o bot, aparece aqui. Ou abra uma pelo ID do usuário.")]));
        return;
      }

      const s = servidores.find(x => x.id === servidorId);
      if (!s) { lateral.replaceChildren(el("p", { class: "dc-vazio" }, "Escolha um servidor.")); return; }

      const nos = [el("div", { class: "dc-lat-titulo" }, s.nome)];
      let cat = null;
      for (const c of s.canais) {
        if (c.categoria !== cat) { cat = c.categoria; if (cat) nos.push(el("div", { class: "dc-cat" }, cat.toUpperCase())); }
        nos.push(el("button", { class: "dc-canal" + (c.id === alvoId ? " ativo" : ""), type: "button", onclick: () => selecionarCanal(c) }, (c.aviso ? "📢 " : "# ") + c.nome, c.enviar ? "" : " 🔒"));
      }
      lateral.replaceChildren(...nos);
    }

    function desenharTudo() { desenharTrilho(); desenharLateral(); if (!alvoId) desenharVazio(); }

    function desenharVazio() {
      topo.replaceChildren(el("button", { class: "dc-voltar", type: "button", onclick: () => { raiz.dataset.vista = "lista"; } }, "←"), el("b", {}, "Console do bot"));
      lista.replaceChildren(el("p", { class: "dc-vazio" }, "Escolha um canal ou uma conversa para começar. Você fala como o bot, pela API oficial do Discord."));
    }

    // ----- mensagens -----

    function caminhoAtual(extra = "") {
      return modo === "dm" ? `/console/dm/${alvoId}${extra}` : `/console/${alvoId}${extra}`;
    }

    function assinar(lista) {
      return lista.map(m => [m.id, m.editada || 0, m.texto.length, m.embeds.length, m.anexos.length, m.reacoes.map(r => (r.emoji.id || r.emoji.nome) + r.qtd + r.eu).join(",")].join(":")).join("|");
    }

    async function selecionarCanal(c) {
      modo = "servidor"; alvoId = c.id; canalInfo = c; limparComposicao(); abrirChat(); desenharTudo();
      await carregar(true);
    }

    async function selecionarDM(id) {
      modo = "dm"; alvoId = id; canalInfo = null; limparComposicao(); abrirChat(); desenharTudo();
      await carregar(true);
      await carregarDMs();
    }

    async function carregar(tudo) {
      if (!alvoId) return;
      const minha = ++carregandoCanal;
      const aqui = alvoId + modo;
      try {
        const r = await api("GET", caminhoAtual());
        if (aqui !== alvoId + modo) return;          // trocou de canal enquanto carregava
        if (minha !== carregandoCanal && tudo) return;
        canalInfo = { ...canalInfo, ...r.canal };
        temMais = r.temMais;

        const nova = assinar(r.mensagens);
        if (!tudo && nova === assinatura) return;

        // mantém mensagens antigas já carregadas ("carregar mais") que estão antes da janela atual
        const primeiro = r.mensagens[0]?.em ?? Infinity;
        msgs = tudo ? r.mensagens : [...msgs.filter(m => m.em < primeiro), ...r.mensagens];
        assinatura = nova;
        desenharMensagens(tudo);
      } catch (e) {
        if (tudo) lista.replaceChildren(el("div", { class: "aviso erro" }, e.message));
      }
    }

    async function carregarMais() {
      if (!msgs.length) return;
      try {
        const r = await api("GET", caminhoAtual(`?antes=${msgs[0].id}`));
        const antes = lista.scrollHeight;
        temMais = r.temMais; msgs = [...r.mensagens, ...msgs];
        desenharMensagens(false); lista.scrollTop = lista.scrollHeight - antes;
      } catch (e) { aviso(e.message, true); }
    }

    function nomeCanal() {
      if (modo === "dm") return "@" + (canalInfo?.nome || dms.find(d => d.id === alvoId)?.nome || "dm");
      return "# " + (canalInfo?.nome || "");
    }

    function desenharTopo() {
      topo.replaceChildren(el("button", { class: "dc-voltar", type: "button", onclick: () => { raiz.dataset.vista = "lista"; } }, "←"), el("b", {}, nomeCanal()),
        el("span", { class: "dc-topo-info" }, canalInfo && canalInfo.enviar === false ? "🔒 somente leitura" : ""));
    }

    function desenharMensagens(rolarFim) {
      desenharTopo();
      const perto = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 120;
      const guarda = lista.scrollTop;
      const nos = [];

      if (temMais) nos.push(el("button", { class: "dc-mais", type: "button", onclick: carregarMais }, "↑ Carregar mensagens anteriores"));
      if (!msgs.length) nos.push(el("p", { class: "dc-vazio" }, "Sem mensagens recentes."));

      let anterior = null;
      for (const m of msgs) {
        const novoDia = !anterior || new Date(anterior.em).toDateString() !== new Date(m.em).toDateString();
        if (novoDia) nos.push(el("div", { class: "dc-dia" }, el("span", {}, new Date(m.em).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" }))));
        const agrupa = !novoDia && anterior && anterior.autorId === m.autorId && m.em - anterior.em < 7 * 60000 && !m.resposta && !m.sistema && !anterior.sistema;
        nos.push(mensagemNo(m, agrupa));
        anterior = m;
      }

      lista.replaceChildren(...nos);
      if (rolarFim || perto) lista.scrollTop = lista.scrollHeight; else lista.scrollTop = guarda;
    }

    function mensagemNo(m, agrupa) {
      const ctx = { mencoes: m.mencoes };
      const corpo = el("div", { class: "dc-corpo" });

      if (m.sistema) {
        return el("div", { class: "dc-msg dc-sistema", "data-id": m.id }, el("span", { class: "dc-sis-ico" }, "➜"), el("span", {}, el("b", {}, m.autor), " " + m.sistema, " ", el("small", {}, dataHora(m.em))));
      }

      if (m.resposta) {
        corpo.append(el("div", { class: "dc-resp" }, "↪ ", el("b", {}, m.resposta.autor ? "@" + m.resposta.autor : "mensagem apagada"), " " + (m.resposta.texto || "")));
      }

      if (!agrupa) {
        corpo.append(el("div", { class: "dc-cab" },
          el("b", { class: "dc-autor", style: m.cor ? `color:${m.cor}` : "" }, m.autor),
          m.bot ? el("span", { class: "dc-tag" }, m.eu ? "EU" : "BOT") : "",
          el("small", {}, dataHora(m.em)), m.fixada ? el("small", {}, " 📌") : ""));
      }

      if (m.texto) {
        const t = markdown(m.texto, ctx);
        if (m.editada) t.append(el("small", { class: "dc-editada" }, " (editada)"));
        corpo.append(t);
      }

      for (const a of m.anexos) { const n = anexoNo(a); if (n) corpo.append(n); }
      for (const e of m.embeds) corpo.append(embedNo(e, ctx));
      for (const fg of m.figurinhas) if (fg.url) corpo.append(el("img", { class: "dc-figurinha", src: fg.url, alt: fg.nome, loading: "lazy" }));
      for (const c of m.componentes) corpo.append(componenteNo(c, ctx));

      if (m.reacoes.length) {
        corpo.append(el("div", { class: "dc-reacoes" }, ...m.reacoes.map(r => {
          const b = el("button", { class: "dc-reacao" + (r.eu ? " eu" : ""), type: "button", onclick: () => reagir(m, r.emoji.id ? `${r.emoji.nome}:${r.emoji.id}` : r.emoji.nome) });
          b.append(emojiNo(r.emoji), " " + r.qtd);
          return b;
        })));
      }

      const acoes = el("div", { class: "dc-acoes" },
        acao("↩️", "Responder", () => { respondendo = m; editando = null; atualizarFaixa(); texto.focus(); }),
        acao("😀", "Reagir", () => { const e = prompt("Emoji (cole um emoji ou <:nome:id>):"); if (e) reagir(m, e.trim()); }),
        ...(m.eu && !m.v2 && m.texto ? [acao("✏️", "Editar", () => { editando = m; respondendo = null; texto.value = m.texto; atualizarFaixa(); texto.focus(); })] : []),
        ...(m.eu || canalInfo?.apagar ? [acao("🗑️", "Apagar", () => apagar(m))] : []),
        acao("🆔", "Copiar ID", () => { navigator.clipboard?.writeText(m.id).then(() => aviso("ID copiado ✓")).catch(() => aviso(m.id)); }));

      const linha = el("div", { class: "dc-msg" + (agrupa ? " agrupada" : "") + (m.eu ? " minha" : ""), "data-id": m.id },
        agrupa ? el("span", { class: "dc-hora" }, hora(m.em)) : el("img", { class: "dc-avatar", src: m.avatar, alt: "", loading: "lazy" }),
        corpo, acoes);

      linha.addEventListener("click", ev => { if (!ev.target.closest("a,button,.dc-spoiler")) linha.classList.toggle("toque"); });

      return linha;
    }

    const acao = (ico, titulo, fn) => el("button", { class: "dc-acao", type: "button", title: titulo, "aria-label": titulo, onclick: ev => { ev.stopPropagation(); fn(); } }, ico);

    async function reagir(m, emoji) {
      try { await api("PUT", caminhoAtual(`/${m.id}/reacao`), { emoji }); await carregar(false); } catch (e) { aviso(e.message, true); }
    }

    async function apagar(m) {
      if (!confirm("Apagar essa mensagem?")) return;
      try { await api("DELETE", caminhoAtual(`/${m.id}`)); aviso("Apagada ✓"); await carregar(false); } catch (e) { aviso(e.message, true); }
    }

    // ----- compositor -----

    function atualizarFaixa() {
      faixa.hidden = !respondendo && !editando;
      faixa.replaceChildren();
      if (respondendo) faixa.append("↪ Respondendo a ", el("b", {}, respondendo.autor));
      if (editando) faixa.append("✏️ Editando mensagem");
      if (!faixa.hidden) faixa.append(el("button", { class: "dc-x", type: "button", "aria-label": "Cancelar", onclick: () => { respondendo = null; if (editando) texto.value = ""; editando = null; atualizarFaixa(); } }, "✕"));
    }

    function desenharChips() {
      chips.hidden = !arquivos.length;
      chips.replaceChildren(...arquivos.map((a, i) => el("span", { class: "dc-chip" }, `📎 ${a.nome} (${tamanho(a.tamanho)}) `, el("button", { type: "button", "aria-label": "Remover", onclick: () => { arquivos.splice(i, 1); desenharChips(); } }, "✕"))));
    }

    function limparComposicao() {
      respondendo = null; editando = null; arquivos = []; texto.value = "";
      for (const k of ["titulo", "desc", "img", "rod"]) f[k].value = "";
      atualizarFaixa(); desenharChips(); autoAltura();
    }

    function autoAltura() { texto.style.height = "auto"; texto.style.height = Math.min(texto.scrollHeight, 160) + "px"; }

    btnAnexo.addEventListener("click", () => entradaArq.click());
    btnEmbed.addEventListener("click", () => { painelEmbed.hidden = !painelEmbed.hidden; });

    entradaArq.addEventListener("change", async () => {
      for (const arq of entradaArq.files) {
        if (arquivos.length >= 4) { aviso("No máximo 4 arquivos.", true); break; }
        if (arquivos.reduce((s, x) => s + x.tamanho, arq.size) > 8 * 1048576) { aviso("Os arquivos passam de 8 MB.", true); break; }
        const dados = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(arq); });
        arquivos.push({ nome: arq.name, tamanho: arq.size, tipo: arq.type, dados });
      }
      entradaArq.value = ""; desenharChips();
    });

    async function enviar() {
      if (!alvoId) return;
      btnEnviar.disabled = true;
      try {
        if (editando) {
          await api("PUT", caminhoAtual(`/${editando.id}`), { texto: texto.value });
          editando = null;
        } else {
          const embed = { titulo: f.titulo.value, descricao: f.desc.value, cor: f.cor.value, imagem: f.img.value, rodape: f.rod.value };
          const temEmbed = !painelEmbed.hidden && (embed.titulo || embed.descricao || embed.imagem);
          await api("POST", caminhoAtual(), {
            texto: texto.value, responderA: respondendo?.id, mencoes: mencoes.checked,
            arquivos: arquivos.map(({ nome, dados }) => ({ nome, dados })), ...(temEmbed ? { embed } : {})
          });
          respondendo = null; arquivos = [];
          for (const k of ["titulo", "desc", "img", "rod"]) f[k].value = "";
          painelEmbed.hidden = true;
        }
        texto.value = ""; atualizarFaixa(); desenharChips(); autoAltura();
        await carregar(false); lista.scrollTop = lista.scrollHeight;
      } catch (e) { aviso(e.message, true); }
      btnEnviar.disabled = false;
    }

    btnEnviar.addEventListener("click", enviar);
    texto.addEventListener("input", autoAltura);
    texto.addEventListener("keydown", e => {
      const teclado = window.matchMedia("(pointer:fine)").matches;
      if (e.key === "Enter" && ((teclado && !e.shiftKey) || e.ctrlKey || e.metaKey)) { e.preventDefault(); enviar(); }
    });

    // ----- dados -----

    async function carregarDMs() {
      try { dms = (await api("GET", "/console/dms")).conversas; desenharTrilho(); if (modo === "dm") desenharLateral(); } catch { /* ignora */ }
    }

    const compositor = el("div", { class: "dc-compositor" },
      faixa, chips, painelEmbed,
      el("div", { class: "dc-linha-entrada" }, btnAnexo, btnEmbed, texto, btnEnviar),
      el("label", { class: "dc-opc", for: "dc-menc" }, mencoes, " Permitir @everyone/@cargos"),
      entradaArq);

    raiz.append(trilho, lateral, el("div", { class: "dc-chat" }, topo, lista, compositor));
    alvo.replaceChildren(
      el("p", { class: "legenda" }, "Você fala como o bot pela API oficial (o token nunca chega ao site). Tudo que enviar, editar ou apagar fica registrado. Embeds, cartões do bot, reações e anexos aparecem como no Discord."),
      raiz);

    desenharVazio();

    (async () => {
      try {
        const r = await api("GET", "/console");
        servidores = r.servidores; eu = r.eu;
        servidorId = servidores[0]?.id || null;
        await carregarDMs();
        desenharTudo();
      } catch (e) { lista.replaceChildren(el("div", { class: "aviso erro" }, e.message)); }
    })();

    let tic = 0;
    definirTimer(() => {
      if (!document.body.contains(raiz)) return;
      tic++;
      if (alvoId && tic % 2 === 0) carregar(false);
      if (tic % 5 === 0) carregarDMs();
    }, 2000);
  };
})();
