# Auditoria e paridade do Ping Chat

Base auditada em 30 de novembro de 2026. [luisfwdp/Auto-insta, commit 4b2cd0d](https://github.com/luisfwdp/Auto-insta/tree/4b2cd0ddc730db580b27e3a9656604dab1a22272). A árvore de implementação usa a branch `feat/f1-mobile-app`, atualizada com as mudanças de publicação até `babca90`.

## Arquitetura

A web usa Next.js 16 App Router, React 19, TypeScript, Prisma 7 e Postgres. A conta do Ping Chat é autenticada pelo Auth.js com magic link Resend. A Vercel publica o painel, API e webhooks em `gru1`. Redis e BullMQ coordenam o worker separado e os limites. `fly.toml` configura o worker `criaping-worker` em `gru`. Os três crons publicados contemplam renovação de conexão Meta, associação do próximo Reel e snapshots de seguidores.

O produto configura Supabase Storage privado e documenta o pooler Postgres da Supabase. O app acessa os mesmos dados pela mesma API Next.js, com o Prisma e as políticas do backend atuais. Ele usa URLs de upload assinadas por objeto e validação posterior do backend. A auditoria por código não identificou uso de Supabase Auth, Supabase Realtime ou Edge Functions no cliente. Os guias históricos citam alternativas de hospedagem de Postgres. A referência do projeto e as políticas efetivamente aplicadas no ambiente remoto dependem de acesso administrativo.

React Native e Expo SDK 58 renderizam as telas em iOS e Android. Compartilhar a interface Next.js exigiria portar Server Components, CSS, DOM, APIs de navegador e mecanismos de cookies. A implementação compartilha módulos TypeScript portáveis de validação de campanhas, escopo de Stories, importação, modelos, catálogos de validação e tipos. O backend controla papéis, entitlements, integração Meta/Zernio, links, relatórios, webhooks, filas e publicação.

A sessão mobile nasce do mesmo Auth.js. O aplicativo gera um verificador aleatório, envia o desafio, recebe um código de dois minutos por deep link e troca o código uma vez no Redis. O servidor armazena o hash da sessão no Postgres. O aplicativo guarda a credencial no Keychain/Keystore. O adaptador Auth.js impede que o hash seja reutilizado como cookie. O cabeçalho de workspace confere a seleção resolvida pelo servidor, que continua verificando a associação. A flag `PING_CHAT_MOBILE_ENABLED` desativa o contrato.

Depois de mutações, as listas afetadas são atualizadas. A volta ao app e o gesto de atualizar consultam a API novamente. A caixa de entrada consulta os endpoints existentes em intervalos de 12–15 s em primeiro plano. Painel, campanhas, agenda, lotes e sessão também consultam em intervalos com o app ativo. O servidor continua sendo a fonte autoritativa. Não há fila offline nem push nesta versão. A lista de mídia, os arquivos públicos, as chamadas Graph API e os webhooks de terceiros dependem de disponibilidade e autorização dos respectivos serviços.

## Matriz de telas e fluxos

**API testada** indica verificação HTTP local do contrato compartilhado. **Implementado** indica tela ou lógica no código e empacotada pelo Metro. Em ambos os casos, aprovação visual, de acessibilidade e E2E em dispositivo permanecem pendentes.

| Web | iOS | Android | Escopo e dependências |
| --- | --- | --- | --- |
| Login, novo usuário e verificação Resend | API testada, interface implementada | API testada, interface implementada | E-mail e magic link. Reenviar substitui o verificador local. O acesso por senha e recuperação por senha não são fluxos existentes. Entrega Resend e links em aparelhos pendentes. |
| Sessão, retorno e sair | API testada, interface implementada | API testada, interface implementada | Revogação e isolamento comprovados por HTTP. Persistência por Keychain/Keystore e retomada de sessão exigem dispositivo. |
| Onboarding | Implementado em painel e ajustes | Implementado em painel e ajustes | Estado vazio, conectar Instagram, trial gratuito para proprietário quando habilitado. Tela web dedicada e sua composição visual não foram copiadas. |
| Painel | Implementado | Implementado | Filtro por conta, métricas de DMs, cliques, contatos, gráfico, palavras-chave e atividade. Verificar totais com uma conta de homologação. |
| Visão geral, analytics e posts | Implementado | Implementado | Filtro por conta e volume, alcance, engajamento, seguidores e histórico, limitações do provedor e abertura do post no Instagram. Falta reproduzir todas as visualizações, ordenações e filtros da web. Meta/Zernio pendentes. |
| Inbox | Implementado | Implementado | Conta, busca, lista, thread, polling, atualização e envio para administrador/proprietário. A API controla janela, limite e deduplicação comercial. Mensagens de teste reais e acessibilidade da conversa pendentes. |
| Campanhas e aliases /automations | API testada, interface implementada | API testada, interface implementada | Busca, filtro de conta/status, listar, criar, editar, duplicar, ativar, pausar e excluir. CRUD e isolamento verificados em HTTP. |
| Editor de campanha | Implementado | Implementado | Wizard, seletor de publicação, qualquer post, próximo Reel, Story, DM, palavra inteira, links, abertura, respostas, follow gate, follow-up, preview. Seleções e salvamento são explícitos. Draft persistente, autosave, gestos e diferenças finas do editor web permanecem pendentes. |
| Modelos | Implementado | Implementado | Usa catálogo compartilhado e preenche o editor. As páginas públicas de cada modelo permanecem acessíveis no navegador. |
| Importação de campanhas | Implementado | Implementado | Texto ou arquivo CSV, leitura pelo parser compartilhado e revisão por campanha. Não mantém a fila depois de fechar o app. |
| Detalhe e relatórios | Implementado / navegador | Implementado / navegador | Métricas e links no app, relatório público ativado no backend e compartilhado pelo sistema. A página pública mantém o render web. |
| Leads | Implementado | Implementado | Paginação, controle de formulário por link, lista e exclusão. A criptografia e o acesso restrito continuam no servidor. |
| Histórico de envios | Implementado | Implementado | Filtro por conta e status, paginação, detalhes de campanha e falhas. |
| Agenda | API testada, interface implementada | API testada, interface implementada | Rascunho, editar, agendar, publicar pela fila, modo Trial Reel, carrossel, ordenação, filtros, cancelar e reagendar. API de rascunho, agenda e cancelamento testada. Calendário mensal, lista de rascunhos e configuração de colaboradores de Reels em contas habilitadas implementados. A prévia visual completa e a validação Meta na fila permanecem pendentes. |
| Biblioteca / Storage | Implementado | Implementado | Galeria e arquivos, upload JPEG/MP4/MOV por URL assinada, confirmação e remoção. Transferência, interrupção e tamanho máximo pendentes em aparelho e Supabase de homologação. O escopo atual não oferece download da biblioteca por API. |
| Speed Post | Implementado | Implementado | Seleção, ordem manual/sequencial/aleatória, legendas por mídia, colaboradores em contas habilitadas, horários fixos/individuais, agendar, acompanhar, pausar, retomar e cancelar. Prévia avançada, interações de arrastar e operação Meta ponta a ponta permanecem pendentes. |
| Mass Download | Pendente | Pendente | O fluxo atual depende de extensão Chrome, helper desktop/Deno e resolução oferecida pelo provedor. iOS/Android não executam esse contrato. Paridade requer um caminho oficial e autorização de distribuição de mídia pelos provedores. |
| Conta oficial Instagram | Navegador + app | Navegador + app | A conexão OAuth oficial é concluída na página de configurações web em navegador do sistema. Lista atualizada no retorno e desconexão nativa sob confirmação. Conectar e reconectar em aparelho, inclusive troca de navegador e login no navegador, pendentes. |
| Zernio avançado | Implementado / navegador | Implementado / navegador | Chave cifrada no servidor, perfis, autorizar, importar conta, webhook, remoção. Fluxo externo e validação com workspace Zernio de homologação pendentes. |
| Workspace, equipe e convites | Implementado | Implementado | Seleção com associação verificada, lista da equipe, papéis, convidar, compartilhar, colar/aceitar convite, revogar e remover. Os URLs públicos de convites ainda abrem na web. Universal Links/App Links de convites requerem associação de domínio. |
| Assinatura, limites, trial e cancelamento | Implementado parcialmente | Implementado parcialmente | Plano/acesso, limites, teste gratuito sem cartão e cancelamento do proprietário. Compra/upgrade/checkout Asaas e Pulso exclusivos da web enquanto a estratégia de faturamento das lojas estiver pendente. O app não oferece checkout nem link para compra. |
| Diagnósticos e comunicado | Implementado | Implementado | Fila, worker, falhas, eventos e comunicado para operador autorizado. Envio externo deliberadamente não realizado no teste. |
| Dados de contatos, LGPD | Implementado | Implementado | Exportação JSON pelo seletor do sistema e anonimização/exclusão por contato, só para proprietário/administrador. Validar compartilhamento e perfil em aparelho. |
| Privacidade, exclusão de conta e termos | Implementado / navegador | Implementado / navegador | Pedido autenticado iniciado no app via caixa de privacidade configurada. Efetivação, retenção e confirmação dependem do processo operacional. Páginas legais públicas são as existentes. |
| Idioma e tema | PT-BR, tema escuro | PT-BR, tema escuro | A web oferece idiomas adicionais. Inglês, chinês tradicional, seletor persistente e auditoria de Dynamic Type/TalkBack são lacunas. |
| Landing, preços, SEO, convite público, indicação, materiais, verificação Meta | Navegador | Navegador | Superfícies públicas seguem no site. O catálogo de modelos pode ser utilizado dentro do app. Nenhuma página de compra foi embutida no app. |
| MCP, redirecionamento de links e relatório público | Backend/web compartilhado | Backend/web compartilhado | Os agentes e consumidores externos continuam usando o servidor e os URLs publicados. Não são telas de configuração nativas. |
| Push e biometria | Não implementados | Não implementados | Não há equivalente no produto web auditado. O app usa armazenamento seguro sem pedir biometria, câmera ou microfone. |

## Perfis e autorizações

| Perfil | Acesso |
| --- | --- |
| Público | Páginas institucionais, legais, modelos e URLs públicas autorizadas. Login/cadastro obedecem à configuração e à lista de e-mails do Auth.js. |
| Membro | Leitura permitida pelas rotas do workspace e participação na equipe. Backend veda mutations reservadas a administrador e proprietário. |
| Administrador | Campanhas, leads, mídia, publicações, DM manual, equipe, conexões e diagnósticos com escopo e permissões do endpoint. |
| Proprietário | Capacidades administrativas e ações de faturamento. Limites e acessos trial, pago, vitalício e expirado são calculados pelo servidor. |
| Operador | Eventos de instância e comunicados sob `OPERATOR_EMAILS`. Conta de revisão deve ser dedicada e sem acesso de operador. |
| Terceiros | Meta, Zernio, Asaas, Batida/Pulso, Resend e clientes MCP continuam usando os contratos de servidor, incluindo assinaturas e credenciais privadas. |

## Dependências que pedem revisão de release

- A Vercel respondeu 200 em `/privacy` e `/data-deletion`. `/api/mobile/session` respondeu 404 na produção consultada. A API mobile deve ser validada em homologação antes de habilitar a flag de produção.
- Checkout IAP/Google Play Billing exige conciliação com os entitlements compartilhados, recibos e webhooks das lojas. Confirmar com as lojas se o uso de acesso adquirido separadamente é aceito para este produto. A categoria de companion da Apple lista exemplos específicos, então a exceção é condicional. [Apple App Review, regras 3.1 e 4.2](https://developer.apple.com/app-store/review/guidelines/) · [Google Play Payments](https://support.google.com/googleplay/android-developer/answer/9858738)
- Confirmar se a caixa de entrada é tratada como conteúdo gerado por usuários na revisão. Se necessário, fechar mecanismos de denúncia, bloqueio e tratamento de abuso adequados à integração oficial. [Apple App Review, regra 1.2](https://developer.apple.com/app-store/review/guidelines/) · [Políticas Google Play](https://support.google.com/googleplay/android-developer/answer/18265346)
- Confirmar com o responsável de dados o destino do pedido, a efetivação de exclusão, a notificação, dados de terceiros, retenção e conta de revisão. [Apple sobre exclusão de conta](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/) · [Google Play sobre exclusão](https://support.google.com/googleplay/android-developer/answer/13327111)

## Inventário bruto da base

Rotas encontradas em `app/`. Componentes, permissões e endpoints correlatos foram mapeados por fluxo nas tabelas acima.

### Telas e layouts

- `/automations/new`
- `/automations`
- `/billing`
- `/campaigns/[id]/edit`
- `/campaigns/[id]/leads`
- `/campaigns/[id]`
- `/campaigns/import`
- `/campaigns/new`
- `/campaigns`
- `/dashboard`
- `/diagnostics`
- `/inbox`
- `/` (layout)
- `/logs`
- `/mass-download`
- `/onboarding`
- `/overview`
- `/scheduling`
- `/settings`
- `/speed-post`
- `/comment-link-automation`
- `/data-deletion`
- `/design-system/components`
- `/design-system`
- `/design-system/ping-chat`
- `/docs/mcp`
- `/instagram-comment-to-dm-templates`
- `/instagram-dm-automation-agencies`
- `/invite/[token]`
- `/invite` (layout)
- `/` (layout)
- `/login` (layout)
- `/login`
- `/manychat-alternative`
- `/material/[slug]`
- `/meta-review`
- `/`
- `/pricing`
- `/privacy`
- `/reports/[shareSlug]`
- `/reports` (layout)
- `/templates/[slug]`
- `/templates`
- `/support`
- `/terms`
- `/verify-request` (layout)
- `/verify-request`

### Endereço de APIs e callbacks

- `/.well-known/oauth-authorization-server` · GET
- `/.well-known/oauth-protected-resource/mcp` · GET
- `/api/admin/broadcast` · GET, POST
- `/api/admin/diagnostics` · GET
- `/api/auth/[...nextauth]` · GET, POST
- `/api/automations/[id]/leads` · GET, PATCH, DELETE
- `/api/automations/duplicate` · POST
- `/api/automations/import` · POST
- `/api/automations` · GET, POST, PATCH, DELETE
- `/api/billing/cancel` · POST, GET
- `/api/billing/checkout` · POST, GET
- `/api/billing/plans` · GET
- `/api/billing/pulso` · POST
- `/api/billing/status` · GET
- `/api/billing/trial` · POST
- `/api/billing/usage` · GET
- `/api/billing/webhook` · POST
- `/api/cron/attach-next-reel` · GET
- `/api/cron/refresh-tokens` · GET
- `/api/cron/snapshot-followers` · GET
- `/api/dashboard/stats` · GET
- `/api/health` · GET
- `/api/instagram/accounts` · GET
- `/api/instagram/callback` · GET
- `/api/instagram/connect` · GET
- `/api/instagram/conversations/[id]` · GET
- `/api/instagram/conversations` · GET, POST
- `/api/instagram/disconnect` · POST
- `/api/instagram/overview` · GET
- `/api/instagram/posts` · GET
- `/api/instagram/profile` · GET
- `/api/logs` · GET
- `/api/mcp/oauth/authorize` · GET, POST
- `/api/mcp/oauth/register` · POST
- `/api/mcp/oauth/revoke` · POST
- `/api/mcp/oauth/token` · POST
- `/api/mcp` · GET, POST, DELETE
- `/api/mobile/account-deletion` · POST
- `/api/mobile/auth/complete` · GET
- `/api/mobile/auth/exchange` · POST
- `/api/mobile/auth/request` · POST
- `/api/mobile/session` · GET, DELETE
- `/api/publishing/batches/[id]` · GET, PATCH, DELETE
- `/api/publishing/batches` · GET, POST
- `/api/publishing/media` · GET, POST, PATCH, DELETE
- `/api/publishing/publications` · GET, POST, PATCH, DELETE
- `/api/webhook` · GET, POST
- `/api/workspace/contact-data` · GET, DELETE
- `/api/workspace/invitations/accept` · POST
- `/api/workspace/members` · GET, POST, PATCH, DELETE
- `/api/workspace/selection` · GET, POST
- `/api/zernio/accounts` · POST
- `/api/zernio/connect` · POST
- `/api/zernio/settings` · GET, POST, PUT, DELETE
- `/api/zernio/webhook/[workspaceId]` · POST
- `/indicar/[code]` · GET
- `/r/[slug]` · GET, POST
