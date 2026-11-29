# Recuperação de respostas a Stories

O editor guarda o permalink público do Story. A Meta também pode retornar um ID
Graph distinto. Para relacionar os dois IDs, o worker lê os Stories do perfil
conectado e compara os permalinks retornados pela API oficial. O worker
reaproveita cada consulta por conta por até 30 segundos, inclusive quando a
lista está vazia ou a leitura falha, e compartilha a consulta entre jobs
concorrentes. O endpoint é lido em uma página de até 100 Stories.

Quando o webhook não chega, o processo existente de recuperação consulta as
conversas recentes dos perfis com campanhas ativas de Story. Ele exige uma
resposta de texto com um ID de Story verificável, dentro dos dez minutos
anteriores e posterior à última configuração ou ativação da campanha. A
mensagem entra na mesma fila com o mesmo identificador usado pelo webhook,
preservando a deduplicação e os limites de envio. O worker verifica de novo o
Story e usa a conexão e o workspace que já delimitam o job. Uma falha na
leitura de Stories preserva o processamento das demais conversas. No webhook,
a fila pode tentar novamente a consulta que falhou.

A recuperação não responde a menções, reações, DMs comuns ou respostas a outro
Story. O evento de diagnóstico registra somente o total recuperado. A consulta
usa os campos documentados nas referências de
[Message](https://developers.facebook.com/docs/graph-api/reference/message) e
[IGUser Stories](https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user/stories/).
