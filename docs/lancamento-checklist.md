# Checklist de Lançamento para as Lojas — Clayfin

Este checklist reúne todos os passos e pendências para levar o **Clayfin** do ambiente de desenvolvimento Expo Go para publicação oficial na **Apple App Store** e **Google Play Store**.

---

## 📋 Divisão de Responsabilidades

### 👤 O que depende exclusivamente de VOCÊ (Desenvolvedor):
1. **Contas de Desenvolvedor:**
   - **Apple Developer Program:** Assinatura individual ou empresarial (US\$ 99/ano) em [developer.apple.com](https://developer.apple.com).
   - **Google Play Console:** Taxa única de registro (US\$ 25) em [play.google.com/console](https://play.google.com/console).
2. **Definição dos Identificadores Únicos:**
   - Escolha do `ios.bundleIdentifier` (ex.: `com.seudominio.clayfin`).
   - Escolha do `android.package` (ex.: `com.seudominio.clayfin`).
   - *(Dica: use o mesmo domínio reverso nas duas plataformas para manter consistência).*
3. **Hospedagem da Política de Privacidade:**
   - Publicar o conteúdo de `docs/loja/politica-privacidade.md` em uma URL pública acessível (ex.: GitHub Pages do repositório, Notion público ou site pessoal). As duas lojas exigem uma URL válida no momento da submissão.
4. **Capturas de Tela Reais:**
   - Importar `docs/loja/backup-demo.json` em um aparelho ou emulador para capturar as 8 telas descritas em `docs/loja/metadados-loja.md`.

---

## 🛠️ Passo a Passo Técnico de Configuração e Build

### Fase 1: Identificadores e EAS CLI
1. Adicione os identificadores em `app.json`:
   ```json
   {
     "expo": {
       "ios": {
         "bundleIdentifier": "com.seu-nome.clayfin",
         "supportsTablet": false
       },
       "android": {
         "package": "com.seu-nome.clayfin"
       }
     }
   }
   ```
2. Instale o EAS CLI globalmente (ou utilize via `npx`):
   ```powershell
   npm install -g eas-cli
   eas login
   ```
3. Inicialize a configuração de compilação na nuvem:
   ```powershell
   eas build:configure
   ```
   Isso criará o arquivo `eas.json` com os perfis de compilação.

### Fase 2: Builds de Teste (TestFlight e Faixa Interna)
1. **Android (Build interno sem custos):**
   ```powershell
   eas build --platform android --profile preview
   ```
   *(Gera um arquivo `.apk` diretamente para download e instalação em qualquer aparelho Android para validação).*
2. **iOS (TestFlight):**
   ```powershell
   eas build --platform ios --profile production
   ```
   *(Envia o `.ipa` assinado diretamente para o TestFlight no App Store Connect para testes internos e com convidados).*

### Fase 3: Preenchimento de Metadados nas Lojas
1. **App Store Connect:**
   - Criar Novo App (iOS).
   - Copiar textos de `docs/loja/metadados-loja.md` (Nome, Subtítulo, Descrição, Palavras-chave, Categoria Finanças).
   - Inserir a URL da Política de Privacidade.
   - Preencher o questionário "Privacidade do App" conforme `docs/loja/respostas-privacidade-lojas.md` (selecionar "Dados Não Coletados").
   - Fazer upload das capturas de tela do iPhone 6.7" / 6.9".
   - Adicionar as notas para o revisor da Apple.
2. **Google Play Console:**
   - Criar Novo App (Android, Gratuito).
   - Preencher a Ficha da Loja com os textos de `docs/loja/metadados-loja.md`.
   - Preencher a seção "Segurança dos dados" selecionando "Não coleta dados".
   - Preencher a classificação de conteúdo (Questionário IARC — o app é classificado como Livre / Todas as idades por não ter violência, conteúdo adulto ou compras).
   - Upload das capturas de tela e do ícone de alta resolução (512x512).

---

## 🚀 Fase 4: Submissão e Aprovação

1. Enviar build do TestFlight para Revisão da App Store.
2. Enviar release de produção ou faixa de teste no Google Play Console.
3. Aguardar aprovação (normalmente 24 a 48 horas úteis).
