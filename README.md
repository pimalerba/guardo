# Guardô — Controle de Finanças Pessoais (100% Offline)

**Guardô** é um aplicativo móvel de finanças pessoais construído com **Expo (React Native) + TypeScript**, projetado com estética **Claymorphism minimalista e tátil** e funcionamento **100% local (SQLite)** — sem login, sem contas, sem telemetria e sem envio de dados para servidores externos.

**Site de apresentação:** https://guardo.page/ (o endereço antigo do github.io redireciona). O código do site fica em [`site/`](site/README.md), separado do app. O domínio foi registrado no name.com, com os registros A e CNAME do GitHub Pages; a renovação é em novembro de 2027 (renovação automática desligada de propósito) e o registro TXT de verificação do GitHub não deve ser apagado.

---

## 📱 Principais Funcionalidades

1. **Receitas e Despesas**:
   - Cadastro, edição e exclusão de transações com valores em centavos (`amount_cents`), categoria, data e descrição opcional.
   - Listagem agrupada por dia com saldo diário, filtro por mês (`AAAA-MM`), tipo (`Receitas` / `Despesas`), categoria e busca instantânea.
2. **Transações Recorrentes (Contas Fixas e Assinaturas)**:
   - Suporte a frequências semanal, mensal e anual, com dia do mês ou dia da semana customizáveis.
   - Motor de geração automática e idempotente de ocorrências devidas (`computeOccurrences`), com proteção contra anos bissextos e meses curtos.
   - Gerenciamento completo em **Mais → Recorrentes** (pausar, reativar, editar valor/frequência e excluir).
   - Despesas recorrentes podem ser lançadas no cartão de crédito: cada cobrança entra na fatura pela data dela, e a regra fica pausada enquanto o cartão estiver arquivado.
3. **Categorias Inteligentes**:
   - 8 categorias padrão criadas automaticamente de forma idempotente (`Alimentação`, `Transporte`, `Moradia`, `Lazer`, `Saúde`, `Educação`, `Salário`, `Outros`).
   - Criação e edição de categorias com ícones Lucide e paleta de cores clay.
   - Proteção na exclusão: reatribuição automática de transações para a categoria `"Outros"`.
4. **Orçamento Mensal com Alertas**:
   - Definição de limites de gastos por categoria e mês.
   - Barra de progresso animada `ClayProgressBar` com estados visuais claros: Normal (< 80%), **Atenção (80% a 99%)** e **Limite Excedido (≥ 100%)**.
5. **Metas / Cofrinhos com Reserva de Saldo**:
   - Criação de cofrinhos com nome, ícone, valor-alvo e prazo opcional.
   - Aportes e retiradas imediatos com histórico e cálculo do saldo disponível em conta (`Saldo Disponível = Receitas - Despesas - Guardado nos Cofrinhos`).
6. **Gráficos e Relatórios Consolidados**:
   - Consultas agregadas via SQLite (`SUM` e `GROUP BY`) para saldo, total de receitas, total de despesas e maior categoria.
   - Gráfico Donut de despesas por categoria no mês e Gráfico de Barras dos últimos 6 meses.
7. **Exportação de Dados (CSV e Relatório em PDF)**:
   - Exportação de transações em **CSV formatado para o Excel brasileiro** (separador `;`, vírgula decimal, UTF-8 com BOM e **proteção contra injeção de fórmulas**).
   - Relatório mensal detalhado em **PDF** para impressão ou compartilhamento via `expo-print` e `expo-sharing`.
   - Seletor de períodos (mês atual, mês específico, intervalo personalizado ou tudo) e filtros opcionais por tipo e categoria.
8. **Backup Manual JSON (Versão 3)**:
   - Exportação e importação atômica do banco local em formato JSON estruturado com validação de esquema (`zod`) e integridade referencial.
   - Inclui cartões de crédito, compras no cartão, parcelas e pagamentos de fatura. Backups das versões 1 e 2 continuam sendo aceitos.
9. **Modo Escuro Completo (Automático / Claro / Escuro)**:
   - Suporte nativo ao Dark Mode mantendo a identidade tátil claymorphism com contraste rigoroso (WCAG AA).
   - Seletor de aparência em **Mais → Ajustes** persistido localmente e inicialização sem flash visual.
10. **Ícone e Splash Screen do Cofrinho**:
    - Ícone de app e tela de abertura com o mascote do cofrinho, com fundo adaptativo claro (`#F2EFFA`) e escuro (`#140F22`).
11. **Cartões de Crédito e Faturas**:
    - Cadastro de cartões com limite e dias de fechamento e vencimento; as compras entram na fatura certa, com parcelamento em até 24 vezes e assinaturas que se repetem todo mês.
    - Pagamento de fatura (total ou parcial) e limite disponível calculado na hora. O dinheiro só sai da conta quando a fatura é paga.

---

## 🏗️ Arquitetura do Projeto

O Guardô adota uma separação rigorosa de camadas para garantir que a UI seja totalmente independente da persistência:

```text
src/
  app/                 # Rotas do Expo Router v4
    (tabs)/            # 4 abas visíveis: Início, Transações, Orçamento, Mais
      _layout.tsx      # Android/Web: Tabs + ClayTabBar customizada
      _layout.ios.tsx  # iOS: NativeTabs (UITabBarController, SF Symbols, Liquid Glass)
      more/            # Pilha de "Mais": Recorrentes, Metas, Relatórios, Ajustes
    onboarding.tsx     # Onboarding de boas-vindas com o logo Guardô
    transaction-form.tsx  # Criação/edição com opção de recorrência
    category-form.tsx
    goal-form.tsx
    goal-detail.tsx
  components/
    ui/                # Design System Claymorphism (ClayCard, ClayButton, ClayInput, ClayChip, ClayProgressBar, ClayTabBar, ClayModal)
                       # + GlassSurface / GlassContainer / NativeDateField (com variantes .ios.tsx)
    MonthSelector.tsx  # Seletor de mês ativo (AAAA-MM)
    TransactionRow.tsx # Linha de transação com suporte a swipe no iOS
    ExportModal.tsx    # Modal de exportação de dados (CSV e PDF)
  db/
    index.ts           # Inicialização expo-sqlite + PRAGMA foreign_keys = ON
    migrations/        # Migrações versionadas via PRAGMA user_version (001 inicial, 002 recorrentes, 003 cartões e parcelas, 004 recorrentes no cartão)
    seed.ts            # Seed idempotente de categorias padrão
  repositories/        # Camada EXCLUSIVA de SQL (Transaction, Recurring, Category, Budget, Goal, Report, Backup, Export)
  hooks/               # TanStack Query v5 + useLiquidGlass, useWindowClass, useThemePreference, useExportData
  store/               # Zustand para estado efêmero de UI (mês ativo e filtros)
  theme/               # Tokens de cores (light/dark), tipografia Nunito, sombras e raios clay
  utils/               # Funções puras: moeda (centavos), datas pt-BR, CSV, HTML do PDF, backup v2, contraste WCAG
  types/               # Tipos TypeScript do domínio
```

---

## 💻 Como Rodar o Projeto (Windows + Expo Go)

O projeto é desenvolvido e testado no **Windows com Expo Go**, sem exigir Mac ou conta paga da Apple para o ciclo de desenvolvimento:

### Pré-requisitos
- **Windows 10/11** com **Node.js** LTS (v20+ ou v24+) e Git.
- **Expo Go** instalado no seu iPhone ou dispositivo Android (via App Store / Google Play).

### 1. Instalar dependências
```powershell
npm install
```
*(Para instalar novos pacotes use sempre `npx expo install <pacote>` para garantir versões validadas com o Expo SDK 58).*

### 2. Iniciar o servidor de desenvolvimento
```powershell
npx expo start
```
- **iPhone**: Abra a câmera ou o app Expo Go e leia o QR Code. Se estiver em redes Wi-Fi diferentes ou com firewall, utilize o modo túnel:
  ```powershell
  npx expo start --tunnel
  ```
- **Android**: Com o emulador ou aparelho conectado, pressione `a` no terminal.
- Pressione `r` para recarregar ou `j` para abrir o menu do depurador.

### 3. Comandos de Validação e Qualidade
```powershell
npm run check          # Validação completa: TypeScript + Lint + Testes Jest
npm test               # Executa testes unitários (Jest)
npx tsc --noEmit       # Verificação estrita de tipagem TypeScript
npx expo lint          # Verificação de regras ESLint
npx expo-doctor        # Diagnóstico de integridade do ambiente Expo
```

---

## 🍏 Experiência Nativa de iOS

O app inclui aprimoramentos nativos progressivos e exclusivos para iOS sem comprometer a estabilidade no Android ou Web:

| Recurso | iOS | Android / Web |
|---|---|---|
| **Barra de Navegação** | `NativeTabs` com SF Symbols, recolhimento no scroll e suporte a barra lateral adaptativa | `ClayTabBar` tátil personalizada |
| **Efeito de Vidro** | **Liquid Glass** (`expo-glass-effect`) no FAB, seletor de mês e cabeçalhos (iOS 26+) | Superfície sólida claymorphism |
| **Janelas Adaptativas** | Layout em 2 colunas para larguras ≥ 600 pt (iOS 27 e iPhone Duo aberto) | Layout ergonômico de 1 coluna |
| **Formulários** | `formSheet` nativo com arraste e barra de fechamento | Modal clay animado de baixo para cima |
| **Feedback Tátil** | `expo-haptics` em ações críticas (salvar, estourar orçamento, trocar de aba) | Operação silenciosa |
| **Seletor de Data** | `DatePicker` nativo SwiftUI (`@expo/ui`) | Campo com máscara `AAAA-MM-DD` |

Para mais detalhes da arquitetura nativa e passos para build de produção, consulte [docs/ios-regras.md](docs/ios-regras.md), [docs/etapa-b.md](docs/etapa-b.md) e [docs/estado-do-projeto.md](docs/estado-do-projeto.md).
