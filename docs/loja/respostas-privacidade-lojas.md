# Respostas aos Questionários de Privacidade das Lojas — Guardô

Este guia prático fornece as respostas exatas para preenchimento dos formulários regulatórios de privacidade na **Apple App Store** ("App Privacy") e no **Google Play Console** ("Data safety / Segurança dos dados"), com base na auditoria estrita do código-fonte do Guardô.

---

## 1. Auditoria Técnica do Código-Fonte

Realizamos uma varredura completa na pasta `src/` e em todas as dependências do `package.json`:
- **Chamadas de Rede HTTP/HTTPS (`fetch`, `XMLHttpRequest`, `axios`, etc.):** **Zero** ocorrências em todo o código-fonte (a busca por `fetch` detectou apenas a função local `refetch()` do TanStack Query para reconsulta ao SQLite local).
- **SDKs de Terceiros e Telemetria:** Nenhuma biblioteca de rastreamento de comportamento (Google Analytics, Firebase Analytics, Mixpanel, Sentry, Facebook SDK) está instalada ou importada. No build Android, a `expo-notifications` (usada só para notificações locais) traz como dependência nativa o `firebase-messaging`; o app não tem arquivo de configuração do Firebase (`google-services.json`), não pede token e não usa push.
- **Identificadores de Dispositivo:** Não são acessados `IDFA`, `GAID` ou número de série do aparelho.
- **Armazenamento:** 100% dos dados residem no banco de dados SQLite local no próprio aparelho (`expo-sqlite`).

---

## 2. Apple App Store: "App Privacy" (Privacidade do App)

No painel do **App Store Connect**, na seção **Privacidade do App**:

1. **Pergunta Inicial:**
   - *"Você ou seus parceiros terceirizados coletam dados deste app?"*  
   - **Resposta:** **Não, não coletamos dados deste app** (*No, we do not collect data from this app*).
2. **Resultado no rótulo da App Store:**
   - O aplicativo receberá o selo de privacidade máxima da Apple: **"Dados Não Coletados"** (*Data Not Collected*).

---

## 3. Google Play Console: "Data Safety" (Segurança dos Dados)

No painel do **Google Play Console**, na seção **Conteúdo do app** → **Segurança dos dados**:

### 3.1 Coleta e Compartilhamento de Dados
- **Pergunta 1:** *"Seu app coleta ou compartilha algum dos tipos de dados de usuário necessários?"*
  - **Resposta:** **Não** (*No*).
  - *(Justificativa: todos os dados financeiros e cadastrais permanecem no SQLite local no aparelho; nenhuma informação é transmitida pela rede).*
- **Pergunta 2:** *"Todos os dados do usuário coletados pelo seu app são criptografados em trânsito?"*
  - **Resposta:** **Não aplicável** (o app não coleta nem transmite dados pela internet).
- **Pergunta 3:** *"Você oferece aos usuários uma forma de solicitar a exclusão dos dados?"*
  - **Resposta:** **Sim** (os usuários podem apagar qualquer dado diretamente no app ou excluir todos os dados desinstalando o app ou limpando os dados do aplicativo nas configurações do sistema Android).

### 3.2 Seção de Práticas de Segurança
- O app não transfere dados por conexões de rede externas.
- Todos os arquivos exportados pelo usuário (CSV, PDF e backups JSON) são gerados localmente e gerenciados exclusivamente pelo usuário através das opções do sistema operacional.

---

## 4. Declaração de Permissões no Android e iOS

- **Android:** Nenhuma permissão sensível de localização, contatos, microfone ou câmera é solicitada. Componentes técnicos do Expo declaram permissões padrão no `AndroidManifest.xml` do build (acesso à internet, vibração e, em versões antigas do Android, leitura e gravação de armazenamento), que o Guardô não utiliza para transmitir informações. O bloqueio opcional do app adiciona `USE_BIOMETRIC` e `USE_FINGERPRINT` (via `expo-local-authentication`), usadas só para pedir ao sistema a biometria ou a senha do aparelho; o Guardô não recebe dados biométricos. Os lembretes de contas (notificações locais, opcionais) acrescentam `POST_NOTIFICATIONS` e `RECEIVE_BOOT_COMPLETED` (manifest da `expo-notifications`); as dependências dela (`firebase-messaging` e `ShortcutBadger`) declaram ainda `WAKE_LOCK`, `ACCESS_NETWORK_STATE`, `com.google.android.c2dm.permission.RECEIVE` e permissões de contador no ícone de vários fabricantes. O app não declara `SCHEDULE_EXACT_ALARM`. Confira o manifest final do build antes de responder ao formulário da Google Play.
- **iOS:** Nenhuma chave de autorização sensível no `Info.plist` além de `NSFaceIDUsageDescription` ("O Guardô usa o Face ID para desbloquear o app."), usada só no bloqueio opcional do app. Sem `NSLocationWhenInUseUsageDescription`, `NSCameraUsageDescription`, `NSUserTrackingUsageDescription`, etc. O Guardô não recebe dados biométricos: quem confere o rosto é o sistema, e o app só recebe "autenticado" ou "não". As notificações locais não exigem chave no `Info.plist`: o iOS pede a autorização quando a pessoa liga os lembretes. O plugin está com `enableRemoteNotifications: false`, então o build não recebe o direito `aps-environment` (push).
