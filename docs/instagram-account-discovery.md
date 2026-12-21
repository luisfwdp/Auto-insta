# Descoberta de contas no Login Unificado da Meta

O Ping Chat consulta `me/assigned_instagram_accounts` para listar apenas os
perfis compartilhados com o aplicativo pelo usuário na autorização da Meta.
Essa lista pode vir em várias páginas. A consulta percorre os cursores `after`,
remove IDs repetidos e falha se a paginação não puder ser concluída; assim a
interface não apresenta uma lista parcial como se estivesse completa.

A mudança não amplia permissões nem conecta perfis que não foram compartilhados
na autorização. Depois de disponibilizar a correção, reconecte a conta no
Ping Chat e confira a lista em **Configurações → Contas do Instagram**. Se um
perfil continuar ausente, confira se ele foi selecionado na autorização da
Meta e se está elegível para a integração.

Referência: [Paginação da Graph API](https://developers.facebook.com/docs/graph-api/results/#paging).
