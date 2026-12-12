// =====================================================
// 🧩 COMPONENTES V2 (cartões)
// =====================================================
// Ajuda para montar mensagens no estilo "Componentes V2" do Discord.
//
// Regras do V2 (importante):
//  • a mensagem NÃO pode ter `content` nem `embeds`: o texto vai dentro do cartão;
//  • precisa do flag IsComponentsV2 já no envio (não dá para trocar depois);
//  • menções dentro do texto avisam a pessoa: por isso usamos SEM_MENCOES.
//
// Uso:
//   const { cartao, enviarV2 } = require("./v2.js");
//   interaction.reply(enviarV2(cartao({ cor: 0xFEE75C, itens: ["# Título", "texto", "---", linhaDeBotoes] })));

const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    SectionBuilder,
    ThumbnailBuilder,
    MediaGalleryBuilder,
    MediaGalleryItemBuilder,
    MessageFlags
} = require("discord.js");

const SEM_MENCOES = { parse: [], repliedUser: false };

// Limite do Discord: 4000 caracteres de texto somados na mensagem
const LIMITE_TEXTO = 4000;

// itens: texto (string), "---" (linha separadora), uma ActionRowBuilder
// { secao: "texto", botao: ButtonBuilder } (texto com um botão ao lado),
// { secao: "texto", miniatura: "https://..." } (texto com uma miniatura ao lado)
// ou { imagem: "https://..." } (imagem grande).
function cartao({ cor, itens }) {
    const c = new ContainerBuilder();

    if (cor !== undefined) c.setAccentColor(cor);

    for (const item of itens) {
        if (!item) continue;

        if (item === "---") {
            c.addSeparatorComponents(
                new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
            );
        } else if (typeof item === "string") {
            c.addTextDisplayComponents(new TextDisplayBuilder().setContent(item.slice(0, LIMITE_TEXTO)));
        } else if (item.imagem) {
            c.addMediaGalleryComponents(
                new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(item.imagem))
            );
        } else if (item.secao !== undefined) {
            const secao =
                new SectionBuilder()
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(String(item.secao).slice(0, LIMITE_TEXTO)));

            if (item.miniatura) secao.setThumbnailAccessory(new ThumbnailBuilder().setURL(item.miniatura));
            else secao.setButtonAccessory(item.botao);

            c.addSectionComponents(secao);
        } else {
            c.addActionRowComponents(item);
        }
    }

    return c;
}

// Dados prontos para reply / update / edit / message.reply
function enviarV2(...cartoes) {
    return {
        components: cartoes,
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: SEM_MENCOES
    };
}

// Converte um embed (embed.toJSON()) num cartão V2, com as linhas de botões no meio.
// Título e descrição viram texto, os campos viram "**nome** valor", a miniatura vai
// ao lado do texto, a imagem fica grande e o rodapé vira texto pequeno no fim.
function mensagemDeEmbed(dados, linhas = []) {
    let principal = `# ${dados.title || ""}\n${dados.description || ""}`;

    for (const campo of dados.fields || []) {
        principal += `\n\n**${campo.name}**\n${campo.value}`;
    }

    principal = principal.slice(0, 3400);

    const itens = [];

    if (dados.author?.name) itens.push(`-# ${dados.author.name}`);

    itens.push(dados.thumbnail?.url ? { secao: principal, miniatura: dados.thumbnail.url } : principal);

    if (dados.image?.url) itens.push({ imagem: dados.image.url });

    itens.push("---", ...linhas);

    if (dados.footer?.text) itens.push(`-# ${dados.footer.text}`);

    return enviarV2(cartao({ cor: dados.color, itens }));
}

module.exports = { cartao, enviarV2, mensagemDeEmbed, SEM_MENCOES, LIMITE_TEXTO };
