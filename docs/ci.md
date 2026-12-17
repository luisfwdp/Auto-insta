# CI: o que roda, quando e quanto custa

Regra da casa: **tudo é checado localmente antes do push**, e o GitHub Actions confirma.
Cada execução cobra minutos, arredondados para cima **por job**.

## Fluxo de um PR

1. Rode localmente:

   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run build   # quando tocar rotas, configuração ou dependências
   ```

   Testes de banco: `TEST_DATABASE_URL` apontando para um Postgres descartável (veja o
   cabeçalho de `__tests__/tracked-link-order.db.test.ts`).
2. Agrupe o trabalho e faça **um push** por bloco grande, salvo urgência.
3. Abra o PR como **rascunho**. Em rascunho, o CI não roda.
4. Com os checks locais verdes, marque **Pronto para revisão**. O CI roda nesse momento e em
   cada push seguinte. O merge (sempre humano) só acontece com CI verde.
5. Precisa do CI num rascunho? Aba *Actions* → *CI* → *Run workflow* na branch do PR.

## O que o `ci.yml` faz

| Item | Comportamento |
| --- | --- |
| Gatilhos | `pull_request` para `main` (abertura, push, reabertura, pronto para revisão), `push` na `main` depois do merge, disparo manual |
| Rascunho | job pulado (`draft == false`); roda ao marcar pronto |
| Push novo no mesmo PR | cancela a execução anterior (`concurrency`). Na `main`, cada merge termina a sua |
| Só documentação | não roda: `**/*.md`, imagens em `docs/`, `founder/**`, `graphify-out/**`. `docs/**/*.sql` **roda**, porque `__tests__/billing-lifetime.db.test.ts` lê esse SQL |
| Job | um só, com Postgres 16 e Redis 7 descartáveis: typecheck → lint → migrações → drift do schema → `npm test` (todas as suítes, com e sem banco) → build |
| Limite | `timeout-minutes: 20` |
| Cache | `actions/setup-node` com `cache: npm` |

Nenhuma verificação saiu. Antes havia dois jobs, e ambos rodavam o `npm test` inteiro: um sem
banco e outro com `TEST_DATABASE_URL`, que já inclui as suítes sem banco. Agora a suíte roda
uma vez, completa.

`docker-publish.yml` também ignora mudanças só de documentação e cancela a imagem anterior
quando dois merges chegam seguidos. Tags `v*` sempre publicam. `production-database.yml` não
mudou: é manual, nunca cancela (`cancel-in-progress: false`) e não ganhou limite de tempo,
para não interromper uma migração no meio.

## Estimativa por PR

Base: execuções de 13/11 a 01/12/2026 (153 execuções de PR em 91 branches, média de 1,7
execuções por PR; cada job durou ~1,5 min e foi cobrado como 2).

| Cenário | Antes | Depois |
| --- | --- | --- |
| PR de código, 2 pushes enquanto rascunho + marcar pronto | 3 execuções × 2 jobs × 2 min = **12 min** | 1 execução × 1 job × ~3 min = **~3 min** |
| PR de código, típico (1,7 execuções) | 1,7 × 4 min ≈ **7 min** | ≤ 1,7 × 3 min ≈ **≤ 5 min** (menos quando houve push em rascunho) |
| PR só de documentação | 1,7 × 4 min ≈ **7 min** | **0** |
| Merge na `main` | **4 min** | **~3 min** (0 se só documentação) |
| Push corrigindo um push que ainda roda | as duas execuções completas | a anterior é cancelada |

## Workflows mobile (quando chegarem à `main`)

Hoje eles vivem só nas branches mobile. Runners macOS custam **10×** o Linux por minuto em
repositório privado, e o iOS Simulator leva ~12 min (= 120 min Linux). Ao trazê-los:

- iOS (`macos-*`) só por `workflow_dispatch` ou em PR com rótulo, nunca em todo push.
- `paths` restrito a `mobile/**` e aos contratos que o app consome.
- `concurrency` com `cancel-in-progress: true` e `timeout-minutes` em todo job.
- Smokes pontuais (`test/*`) apagados quando a evidência for registrada em `docs/`.

## Repositório público × privado

Em repositório **público**, os runners padrão do GitHub (Linux, Windows e macOS) não cobram
minutos. Em repositório **privado**, o plano inclui uma cota mensal, e o que passa dela é
cobrado: Linux 1×, Windows 2×, macOS 10×. As regras acima valem nos dois casos.
