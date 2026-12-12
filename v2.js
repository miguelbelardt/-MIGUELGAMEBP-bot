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
    MessageFlags
} = require("discord.js");

const SEM_MENCOES = { parse: [], repliedUser: false };

// Limite do Discord: 4000 caracteres de texto somados na mensagem
const LIMITE_TEXTO = 4000;

// itens: texto (string), "---" (linha separadora), uma ActionRowBuilder
// ou { secao: "texto", botao: ButtonBuilder } (texto com um botão ao lado).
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
        } else if (item.secao !== undefined) {
            c.addSectionComponents(
                new SectionBuilder()
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(String(item.secao).slice(0, LIMITE_TEXTO)))
                    .setButtonAccessory(item.botao)
            );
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

module.exports = { cartao, enviarV2, SEM_MENCOES, LIMITE_TEXTO };
