# Contrato de login mobile para homologação

Esta proposta complementa o [PR do contrato de sessão mobile](https://github.com/luisfwdp/Auto-insta/pull/157). Ela recupera do candidato mobile a rota de prontidão, a confirmação do link por e-mail e a conexão TLS com o cache.

O endpoint `GET /api/mobile/auth/readiness` confere a origem do callback, a configuração de e-mail, a lista de endereços permitidos e a presença das tabelas necessárias. Ele retorna indicadores de prontidão com `Cache-Control: private, no-store`. O app de homologação exige lista de acesso obrigatória e Redis disponível. O teste completo inclui a entrega do link pelo provedor configurado.

O link recebido por e-mail abre a tela de confirmação. A pessoa confirma antes que o Auth.js consuma o link. A sessão mobile só é emitida quando o aplicativo apresenta o verificador mantido no aparelho. As sessões anteriores usam o mesmo contrato de armazenamento no Postgres.

No projeto de homologação, configure `PING_CHAT_MOBILE_ENABLED=true`, a origem HTTPS em `NEXTAUTH_URL`, um `NEXTAUTH_SECRET` próprio, `ALLOWED_EMAILS_REQUIRED=true` e os endereços em `ALLOWED_EMAILS`. Configure `RESEND_API_KEY` e `EMAIL_FROM` com o remetente verificado e use o cache isolado em `REDIS_URL` com `rediss://` ou `valkeys://`. A rota de sessão deve ficar acessível ao aparelho sem passar pelo login administrativo da hospedagem. As operações com dados ainda usam a sessão do Ping Chat e as regras do workspace.

Esta proposta cobre o acesso por link. O acesso com senha para a conta de revisão segue no candidato de publicação e tem migração própria. Revise o contrato e as mudanças de conexão Redis antes de liberar a homologação.
