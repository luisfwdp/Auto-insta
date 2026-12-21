# Licença vitalícia de workspace

Uma licença administrativa explícita pode dispensar a assinatura de um workspace,
sem alterar pagamentos, `paidThrough`, status financeiro ou resgates de trial.
Não existe endpoint para concedê-la: o runtime lê `WorkspaceLifetimeAccess`, mas
não tem permissão de inserir, editar, revogar ou apagar concessões. RLS não
concede acesso às funções públicas, autenticadas ou `service_role`.

A licença pertence ao workspace e ao proprietário registrados na concessão.
Transferência de proprietário invalida o vínculo; suspensão continua bloqueando
novas ações. Revogação exige data, operador e motivo e não apaga histórico.
Uma licença revogada permite apenas o acesso pago/trial que já for válido por
seus próprios critérios. Não renova o trial nem cria evidência de pagamento.

## Limites e cobrança

Não há vencimento da licença. As cotas do plano versionado continuam valendo;
o plano Agência atual permite 10 contas, 5 membros, 30 mil DMs, mil publicações,
30 GB de armazenamento e 80 GB de transferência. Os contadores de uso medido
têm janela mensal de calendário em America/Sao_Paulo. Armazenamento retido
continua sujeito ao limite existente; transferência ainda não é medida, conforme
o contrato comercial atual. Os planos ofertados não prometem recurso ilimitado.

Uma modalidade administrativa separada, `agency-unlimited-accounts-v1`, pode
remover **somente** o limite de contas Instagram de uma licença vitalícia
revisada. Ela não é ofertada no checkout nem altera o plano Agência vendido.
As cotas de membros, DMs, publicações, armazenamento e transferência permanecem
iguais às do Agência. A API de uso representa a ausência de limite de contas
como `accounts: null`. O runtime continua exigindo licença ativa, vínculo ao
workspace/proprietário e propriedade da conta antes de qualquer envio.

Reservas usam o ID imutável da concessão e o escopo `workspace-lifetime-v1`,
separados de trial e Asaas. Reenvios conservam a idempotência existente. Jobs
validam a licença novamente antes de despachar; recibos de efeitos já confirmados
continuam recuperáveis. A interface informa `LIFETIME`, sem expor o operador,
motivo, referência administrativa ou ID da concessão. Novos checkouts são
recusados antes de gravar intent ou chamar o provedor.

Uma licença **não cancela** assinaturas ou checkouts existentes no Asaas.
Antes da concessão, o operador deve confirmar que não há assinatura vigente,
checkout aberto/em criação/desconhecido ou sincronização financeira ativa.
Se houver, resolver explicitamente essa pendência antes de conceder a licença.

## Implantação e concessão

1. Revisar o PR, a migração e o SQL específico da concessão com Claude, Codex e
   humano, conforme `AGENTS.md`. Não executar contra produção sem autorização
   específica para a migração e o registro administrativo.
2. Aplicar apenas a migração aditiva `20261123233000_workspace_lifetime_access`.
   Antes, confirmar em Vercel e Fly que a conexão efetiva usa `pingchat_runtime`,
   sem superuser, BYPASSRLS, propriedade das tabelas ou memberships elevados.
   Não inferir isso apenas da existência do papel. Se a conexão usa outro papel,
   interromper a implantação; não contornar RLS nem ampliar privilégios.
   Ela preserva dados e privilégios de outras tabelas. Amplia a função de
   vínculo de reservas para validar também o workspace/owner da concessão,
   mantendo as regras anteriores de trial e pagamento e `SECURITY INVOKER`.
3. Integrar o código aprovado; confirmar Vercel e worker Fly na mesma versão.
   O código anterior ignora a tabela; o novo exige a migração já aplicada.
4. Em transação administrativa, bloquear proprietário e `WorkspaceBilling`,
   conferir o workspace/owner esperados e ausência de suspensão, assinatura,
   checkout ativo e lease de sincronização. Inserir uma concessão única com
   plano, UUID, operador, motivo e referência da autorização. Não sobrescrever
   um registro existente, especialmente se revogado.
5. Validar `/api/billing/status`, cotas e conexão de conta na sessão correta;
   confirmar que outros workspaces e o ledger financeiro não mudaram.

SQL com identificação do cliente fica no pacote privado de operação; não
publicar dados pessoais no PR. Aplicar uma vez e, ao repetir, verificar igualdade
do vínculo e da auditoria antes de considerar a operação idempotente.
O template aborta se restarem IDs ou textos de exemplo; preencher também um
UUID próprio, operador, motivo e referência reais antes da revisão humana.

Para ampliar uma licença já existente, aplicar primeiro a migração aditiva
`20261221191500_lifetime_unlimited_account_plan` conforme o procedimento de
produção, com revisão humana específica. Depois, implantar o código que reconhece
`agency-unlimited-accounts-v1` na janela permitida. Em seguida, em
transação administrativa, confirmar workspace, proprietário, licença ativa,
plano anterior `agency-v1` e ausência de suspensão. Registrar o plano anterior,
novo plano, operador, motivo e referência de aprovação em `OperationalEvent`
antes de atualizar o `planId`. O runtime não pode executar essa alteração.
Não substituir o registro da licença nem alterar seus dados de concessão.
Validar que a conta adicional conecta e pode ser usada; as outras cotas seguem
inalteradas. Para reversão, registrar novo evento e voltar a `agency-v1`; as
contas excedentes ficam armazenadas, porém sem acesso a envios até nova expansão.

## Rollback

Revogar em transação com `revokedAt`, `revokedBy` e `revocationReason`, mantendo
o registro e todos os contadores. Não apagar licenças, reservas ou dados de
clientes. A concessão pode ser revertida sem rollback de código.

Se necessário, retornar Vercel e Fly às imagens anteriores; o código anterior
volta a exigir o acesso comercial ordinário. Deixar tabela, enum e políticas
aditivas no banco. Não remover enum nem executar migração destrutiva.
