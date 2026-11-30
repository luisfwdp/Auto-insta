# Mass Download

A aba /mass-download prepara pedidos de download por perfil ou link direto do
Instagram, e por link de um vídeo individual do YouTube. Para um perfil, a pessoa
escolhe 10, 20, 50, 100 ou 200 Reels. O pedido
é confirmado na extensão Chrome Ping Chat Mass Download. A aba envia somente
a URL canônica e a quantidade. O aplicativo usa a conexão oficial da Meta para
as demais funcionalidades.

## Desenvolvimento e configuração

Carregue a pasta da extensão em chrome://extensions e copie o ID para
**Configurar a extensão do Chrome**. O ID pode ser distribuído com o app por
NEXT_PUBLIC_MASS_DOWNLOAD_EXTENSION_ID. Para testar a integração no ambiente
de desenvolvimento, abra o app em localhost. As origens autorizadas em
produção são pingchatbr.app e www.pingchatbr.app.

A extensão reporta o progresso e salva os arquivos em Downloads/Ping Chat Mass
Download. Para baixar do YouTube, use a extensão 0.4.0 ou posterior com o Modo
HD e o Deno no Mac. A extensão abre um painel para confirmar o download. A
resolução depende das faixas oferecidas pela publicação. Nenhum arquivo ou
credencial passa pelo servidor do Ping Chat.
