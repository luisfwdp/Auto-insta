# Ping Chat para iOS e Android

O app usa React Native e Expo SDK 58. As rotas `/api/mobile` e as APIs do produto continuam no Next.js, que autentica e acessa o banco, o Storage e as integrações de cada ambiente.

## Desenvolvimento

Com Node 24, instale as dependências na raiz e em `mobile/`. Configure `EXPO_PUBLIC_PING_CHAT_URL` conforme `.env.example` com a origem HTTPS do Ping Chat de homologação. O valor padrão de desenvolvimento usa um domínio reservado. O backend de homologação deve ter `PING_CHAT_MOBILE_ENABLED=true`, `NEXTAUTH_URL` correspondente e configuração de Resend.

```sh
npm ci
npm --prefix mobile ci
cd mobile
npm run typecheck
../node_modules/.bin/eslint .
npm run start
```

Use um build de desenvolvimento ou distribuição interna para testar o deep link. Os esquemas são `pingchatmobile.dev`, `pingchatmobile.preview` e `pingchatmobile`. A origem HTTPS é incluída na configuração do app. Credenciais de backend ficam na infraestrutura de servidor.

```sh
APP_VARIANT=production npm run export
CI=1 APP_VARIANT=production npx expo prebuild --no-install
```

O primeiro comando escreve bundles Hermes em `dist/`. O segundo gera os projetos em `ios/` e `android/`. O [guia de publicação](../docs/mobile/publicacao.md) cobre o Expo Build, TestFlight e Google Play.

- [Auditoria e paridade](../docs/mobile/paridade.md)
- [Testes e evidências](../docs/mobile/testes.md)
