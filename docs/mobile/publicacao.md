# Publicação do Ping Chat Mobile

## Configuração disponível

| Ambiente | Identificador | Perfil Expo Build |
| --- | --- | --- |
| Desenvolvimento | `app.pingchatbr.mobile.dev` | `development`, simulador iOS e APK Android |
| Homologação | `app.pingchatbr.mobile.preview` | `preview`, distribuição interna |
| Produção | `app.pingchatbr.mobile` | `production`, IPA/AAB para loja |

Versão inicial `0.1.0`, build numbers de produção incrementados no Expo. iOS inclui iPad, ícone opaco de 1024 px e splash da marca. O Android usa ícone adaptativo e alvo SDK 36 conforme configuração do React Native 0.88. A exportação Metro gera os bundles Hermes. IPA e AAB exigem compilação nativa e assinatura. [Apple, SDK mínimo](https://developer.apple.com/news/upcoming-requirements/?id=04282026a) · [Google Play, API alvo](https://support.google.com/googleplay/android-developer/answer/11926878)

1. Hospedar o backend em homologação HTTPS, com Postgres/Storage/Redis daquele ambiente e Resend habilitado. Configurar `NEXTAUTH_URL` com o domínio efetivo do build, `PING_CHAT_MOBILE_ENABLED=true` e `PING_CHAT_PRIVACY_REQUEST_EMAIL` com a caixa oficial de solicitações, confirmando o fluxo de atendimento. Testar em instância com o mesmo código e schema de produção. Em produção o app aponta para o backend atual do Ping Chat.
2. Vincular o app à organização Expo. Definir `EAS_PROJECT_ID`, `EAS_PROJECT_OWNER` e `EXPO_PUBLIC_PING_CHAT_URL` tanto no ambiente protegido do GitHub quanto no ambiente Expo correspondente. `EXPO_TOKEN` é um segredo do GitHub. O identificador de projeto é público. Usar a configuração já existente de autenticação, Storage e banco somente no backend. [Expo, variáveis de ambiente](https://docs.expo.dev/eas/environment-variables/usage/)
3. Registrar a versão de produção no App Store Connect e Play Console. Associar o Team ID Apple, certificado, perfil e credenciais de upload no Expo. Registrar o pacote Android e configurar a chave de upload/Play App Signing. Conferir o identificador escolhido em cada console. Abrir AAB/IPA assinados pelo fluxo protegido.
4. Executar o workflow **Mobile** no perfil autorizado. O job de compilação remota usa Expo Build e não é acionado por PR. Validar o IPA em TestFlight e o AAB no teste interno da Play Console. Capturar screenshots reais da versão homologada. Para Android, checar se a conta também exige teste fechado de acesso à produção. [Expo Build](https://docs.expo.dev/build/introduction/) · [TestFlight](https://developer.apple.com/testflight/) · [Testes internos no Google Play](https://support.google.com/googleplay/android-developer/answer/9845334)
5. Preencher a listagem e privacidade nos consoles. Validar uma conta de revisão real com a equipe, dados não sensíveis, conta profissional Instagram de teste, mídias exemplo e acesso temporário às funções. Fornecer à revisão um modo aprovado de acessar a conta com magic link, e manter o backend ativo durante a revisão. A aprovação do titular é necessária antes do envio definitivo. [Apple, informações para revisão](https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review/)

## Rascunho da listagem

| Campo | Proposta |
| --- | --- |
| Nome | Ping Chat |
| Subtítulo iOS | Automação para Instagram |
| Descrição curta Android | Gerencie campanhas, conversas e publicações do seu Instagram profissional. |
| Categoria primária Apple e Play | Business / Negócios |
| Categoria secundária Apple | Productivity / Produtividade, se aplicável |
| Palavras-chave iOS | automação,instagram,campanhas,mensagens,reels,publicação,agenda,leads |
| Idioma base | Português do Brasil |
| Website | https://www.pingchatbr.app |
| Privacidade | https://www.pingchatbr.app/privacy |
| Termos | https://www.pingchatbr.app/terms |
| Exclusão de conta | https://www.pingchatbr.app/data-deletion |
| Suporte | https://www.pingchatbr.app/support (rota implementada, aguarda deploy). |

O Ping Chat ajuda criadores, equipes e agências a gerenciar contas profissionais do Instagram. Crie campanhas a partir de comentários ou palavras-chave, acompanhe cliques e leads e responda conversas pelo celular. Organize sua biblioteca, agende publicações e programe lotes de Reels. As alterações ficam disponíveis para a equipe no mesmo espaço de trabalho que ela já usa na web.

O Ping Chat requer uma conta e usa a integração oficial da Meta para operar contas profissionais conectadas. A disponibilidade de métricas e automações depende das permissões concedidas à conta.

## Imagens e privacidade das lojas

Capturas pendentes em dispositivos reais ou simuladores compatíveis. Usar conta de revisão, interface em português e dados de teste que não identifiquem clientes. Capturar login ou onboarding, painel de métricas, edição de campanha, caixa de entrada, agenda e Speed Post. Exportar os tamanhos aceitos em iPhone, iPad de 13 polegadas e Android. Verificar requisitos de ícone, gráfico de recursos e screenshots no console, pois variam por canal e dispositivo. As imagens de marca em `mobile/assets/` podem ser reutilizadas para preparar a listagem. [Apple, especificações de screenshots](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) · [Google Play, recursos de prévia](https://support.google.com/googleplay/android-developer/answer/9866151)

Inventariar com o controlador os dados coletados e compartilhados no produto e nos SDKs, incluindo e-mail/ID da conta, workspace, conteúdo do Instagram, conversas, mídia escolhida, métricas, leads e solicitações de privacidade. Documentar finalidade, vínculo à identidade, retenção, exclusão e compartilhamento com Meta, Resend, Supabase e outros provedores conforme o ambiente. O app não solicita câmera, microfone ou localização. Replicar as respostas no App Privacy e Data Safety somente após validação e confirmar a classificação etária e as regras de moderação. [Apple App Privacy](https://developer.apple.com/app-store/app-privacy-details/) · [Google Play Data safety](https://support.google.com/googleplay/android-developer/answer/10787469)

## Checklist em aparelhos

1. iPhone, iPad e Android. Entrada de e-mail, abrir magic link no mesmo dispositivo, voltar pelo link, reinstalar, relançar app e sair. Testar um link vencido, uma tentativa nova e o verificador de outra tentativa.
2. OWNER, ADMIN e MEMBER. Alternar workspace, revogar perfil em outra sessão, verificar operações negadas e conferir campanhas criadas, editadas, removidas e publicações agendadas pelos dois clientes.
3. Conectar/reconectar Meta no navegador do sistema e voltar para o app. Confirmar escopo, inbox, janela da Meta, falha de provedor e webhook. Fazer a mesma validação para Zernio quando estiver habilitado.
4. Testar JPEG, MP4 e MOV selecionados na galeria e nos arquivos, cancelar o seletor, negar acesso pertinente, interromper rede durante o upload e retomar. Validar carrossel, Trial Reel, agendamento no fuso indicado, lote parcial e estados do worker.
5. Verificar relatórios e exportar JSON com o menu nativo, solicitar exclusão de uma conta de teste, conferir a entrega à equipe e confirmar procedimento de retenção. Revisar o trial e o cancelamento pela cota e condição real da homologação.
6. Testar rotação, teclado, leitor de tela, fonte ampliada, toque, navegação de volta, rede indisponível e transição entre segundo e primeiro plano. Registrar resultados e screenshots reais com o build ID.

## Atualizações e rollback

O contrato mobile deve permanecer compatível com a versão anterior durante rollouts nas lojas. Publicar primeiro o backend compatível em homologação, depois o build interno e por último a release aprovada. Usar liberação gradual onde disponível. Em incidente, interromper rollout e desativar o acesso mobile com `PING_CHAT_MOBILE_ENABLED=false` se o problema afetar o backend. Preservar o banco, fila e assinaturas do serviço. Para falha em código nativo, preparar um binário corrigido com número superior e promover pelos testes internos. Não se usa atualização OTA nesta versão.

## APK de homologação conectado

No repositório GitHub, configure a variável pública `PING_CHAT_ANDROID_PREVIEW_URL` com a origem HTTPS do ambiente de homologação. O workflow **Mobile Android** na branch `feat/f1-mobile-app` verifica se as rotas alcançam a API do Ping Chat, se Postgres e Redis respondem e se o APK inclui a origem esperada. O artefato de homologação usa o identificador `app.pingchatbr.mobile.preview`.

O backend precisa ter `PING_CHAT_MOBILE_ENABLED=true`, `NEXTAUTH_URL` igual à origem pública, Postgres e Redis isolados, remetente verificado no Resend e o e-mail de teste autorizado. A verificação do workflow faz uma requisição de login inválida para exercitar a validação sem disparar e-mail.
