# Evidências de validação

Executado em 30 de novembro de 2026 na cópia local de `luisfwdp/Auto-insta` a partir de `4b2cd0d`. Node 24.22.3, Expo SDK 58, Postgres descartável e Redis em loopback.

| Verificação | Resultado |
| --- | --- |
| Web `npm run typecheck` | Passou. |
| Web `npm run lint` | Passou com um aviso preexistente de navegação em `components/invitation-accept-card.tsx`. |
| Web `npm run build` | Passou em Next.js 16.4.6. Incluiu API mobile e página de suporte. A checagem de privacidade do pacote web comparou quatro valores de backend de teste. |
| `npm test` com Postgres e Redis | 2.203 testes passaram, 3 falharam, 139 arquivos avaliados. As três falhas estão em `billing-lifetime.db.test.ts` e também ocorreram na cópia intacta da `main` usando os mesmos serviços locais. Erro `23514`, `Usage reservation binding mismatch`. |
| Migrações Prisma | 32 migrações existentes aplicadas com sucesso no Postgres descartável. |
| Teste HTTP de paridade | Passou usando Next.js, Auth.js, Postgres e Redis reais em loopback. A entrega externa de e-mail foi substituída por uma caixa local de captura e a mídia de teste foi registrada como fixture, sem Supabase remoto. |
| Suporte | HTTP 200 na rota local `/support`. |
| Mobile `npm ci`, TypeScript, ESLint e `expo install --check` | Passaram com o lockfile final. |
| Mobile `npm audit --omit=dev` | Zero vulnerabilidades reportadas após fixar o minimatch usado pelo Expo Fingerprint em 11.0.1. [Aviso do GitHub](https://github.com/advisories/GHSA-g3hv-75wg-m249) |
| Expo prebuild | Gerou iOS e Android, validou o identificador de produção e o esquema `pingchatmobile`. Projeto configurado para Android API 36, com permissões de câmera, microfone, armazenamento legado, sobreposição e vibração removidas no manifesto resultante. |
| Exportação Metro | Bundles Hermes gerados para ambas as plataformas com `APP_VARIANT=production`. |
| IPA / AAB assinados | Pendentes. Os artefatos de teste abaixo foram gerados sem assinatura de distribuição. |
| Produção pública | Projeto Vercel `auto-insta` com deploys de produção em estado Ready. `/privacy` e `/data-deletion` responderam 200 e `/api/mobile/session` respondeu 404. |

## Homologação Android

- O [build de homologação](https://github.com/luisfwdp/Auto-insta/actions/runs/46535538992) gerou um APK instalável com pacote `app.pingchatbr.mobile.preview`, `targetSdkVersion` 36 e URL HTTPS do backend isolado. SHA-256 do APK `3562c7baaa9cdd83befb83f26e80f4ae94f060f34bb740457e72c4ac41bf49cd`.
- O [teste em emulador Android 15](https://github.com/luisfwdp/Auto-insta/actions/runs/46540028915) instalou o mesmo arquivo, abriu a tela de login e solicitou um magic link para uma conta sintética. A API aceitou a solicitação e a caixa de teste registrou a mensagem. Nessa execução, a caixa foi observada no Mac e o aplicativo foi executado no GitHub Actions.
- O [teste Android ponta a ponta](https://github.com/luisfwdp/Auto-insta/actions/runs/46543550688) compilou a variante `preview` em x86_64 com um backend HTTPS local ao runner, Postgres e Redis descartáveis, certificado local e captura de e-mail. O app iniciou a autenticação e, após fechar o processo, abriu pelo deep link emitido pelo Auth.js e carregou os dados do painel. A sessão persistiu após reiniciar. Depois do logout, outra reinicialização abriu a tela de login.
- O teste HTTP via HTTPS confirmou o callback Auth.js, a emissão do deep link `pingchatmobile.preview`, a troca do código de uso único, a leitura do painel com a sessão mobile e a revogação da sessão. O ambiente usou Postgres e Redis descartáveis. A caixa capturou o e-mail localmente e o worker de produção ficou fora do teste.
- O APK e a caixa de homologação configurados para o teste no telefone dependem do túnel temporário, disponível até 1º de dezembro de 2026 às 00h17 (Brasília). O teste em aparelho físico e a entrega pelo Resend em uma caixa real seguem pendentes.

## Simulador iOS

- O [build iOS para simulador](https://github.com/luisfwdp/Auto-insta/actions/runs/46531271343/artifacts/15433201780) compilou o app sem certificado de distribuição.
- A [primeira execução no simulador](https://github.com/luisfwdp/Auto-insta/actions/runs/46540669265) exibiu um aviso de falha ao restaurar a sessão na primeira abertura. A [nova compilação](https://github.com/luisfwdp/Auto-insta/actions/runs/46544516577) usou a assinatura local padrão do Xcode e passou na verificação da tela inicial, incluindo a ausência do aviso. A [captura da tela](https://github.com/luisfwdp/Auto-insta/actions/runs/46544516577/artifacts/15439171951) foi salva como evidência. A troca do magic link e a retomada de sessão no iOS seguem pendentes.

## O que o teste HTTP confirmou

- Solicitação de magic link pelo endpoint mobile, conteúdo real emitido pelo provedor Auth.js, callback Auth.js, cookie web e troca de código vinculado ao verificador correto.
- Rejeição sem sessão e para verificador incorreto. Duas trocas concorrentes do mesmo código produziram um sucesso e uma rejeição.
- Sessão mobile armazenada como hash, rejeição do hash como cookie web ou bearer, revogação da sessão mobile e continuidade da sessão web.
- OWNER e MEMBER, criação vedada ao MEMBER, rejeição de conta Instagram de outro workspace e rejeição de expectativa de workspace divergente.
- Criar campanha na web, consultar e editar com a sessão mobile, consultar o resultado na web e excluir com a sessão mobile. Criar com sessão mobile, consultar e excluir com sessão web, e confirmar a exclusão no mobile.
- Criar rascunho de publicação na web, consultar com a sessão mobile, agendar e cancelar, com atualização confirmada na web.
- Convite aceito apenas pelo e-mail convidado. Repetição rejeitada.
- Pedido autenticado de exclusão encaminhado uma vez para a caixa local de captura, com aceitação idempotente. Nenhuma conta produtiva foi excluída.

## Como repetir

O workflow **Mobile** provisiona Postgres e Redis efêmeros, aplica as migrações, inicia o Next.js em loopback com captura de e-mail e roda `node --test scripts/test-mobile-http.mjs`. Para repetir localmente, usar a mesma configuração definida em `.github/workflows/mobile.yml`, com os serviços descartáveis e um arquivo temporário em `PING_CHAT_SMOKE_MAILBOX`. O teste verifica explicitamente que os hosts de banco e servidor são locais.

## Bundles de produção exportados

| Plataforma | Caminho relativo a `mobile/dist/` | SHA-256 |
| --- | --- | --- |
| iOS | `_expo/static/js/ios/index-06ddc7533a422932ecae3d626336c11d.hbc` | `87a1622d29be13eb31c068d4dc7553020ff03d8d1eb55742ee7233c0290f9c10` |
| Android | `_expo/static/js/android/index-432fafbe085788bc1411900f8d31c3e2.hbc` | `f3a3cd0e1902fb9113b9247113e1767f10761328a00fd0b929a1195d7363d933` |

Arquivo ZIP dos bundles validado por `unzip -t`. SHA-256 `e2bf8051fe7d8616b4bc6cd25cb13c0f45b3bbc9a667ebec3bd4249e7854c8dd`.

O checklist de aparelhos, as credenciais, as capturas e os passos de loja estão no [guia de publicação](publicacao.md).
