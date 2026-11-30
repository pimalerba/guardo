# Estado do Projeto — Guardô

Este documento consolida o estado atual do aplicativo, sua arquitetura, decisões técnicas fundamentais, pendências e itens que dependem de build nativo. Ele serve como ponto de partida rápido para novas sessões e agentes de desenvolvimento.

---

## 1. Visão Geral e Propósito

- **Nome:** Guardô
- **Proposta:** Aplicativo móvel de controle financeiro pessoal com visual tátil no estilo **Claymorphism minimalista**, com acabamentos em vidro nativo (**Liquid Glass**) no iOS 26+.
- **Princípio Fundamental:** **100% offline, local e privado**.
  - Não há backend, servidores, telemetria nem autenticação remota.
  - Toda a persistência é feita via **SQLite local** (`expo-sqlite`).
  - O backup é manual, exportado/importado via arquivo JSON estruturado com validação de esquema Zod e integridade referencial.
- **Localização e Moeda:**
  - Idioma: Português do Brasil (`pt-BR`).
  - Moeda: Real Brasileiro (`BRL`, `R$`).
  - **Valores monetários sempre em centavos (`INTEGER` no SQLite / `number` inteiro no TypeScript)**. Conversão para BRL apenas na camada de apresentação.

---

## 2. Funcionalidades Implementadas e Prontas

| Módulo | Estado | Detalhes |
|---|---|---|
| **Transações** | Concluído | CRUD completo com valor em centavos, categoria, data e descrição. Listagem agrupada por dia com saldo diário e filtros. |
| **Categorias** | Concluído | 8 categorias padrão com seed idempotente. Criação/edição customizada com ícones Lucide e cores. Proteção contra exclusão com reatribuição para "Outros". |
| **Orçamento** | Concluído | Limite mensal por categoria (`AAAA-MM`). Barra de progresso com alertas aos 80% (atenção) e 100% (excedido). |
| **Metas / Cofrinhos** | Concluído | Cofrinhos com valor-alvo e aportes/retiradas. Regra de saldo disponível: aportes reduzem o saldo em conta e retiradas o restauram. |
| **Recorrentes** | Concluído | Tabela `recurring_rules` (migração 002). Frequências semanal, mensal e anual. Motor idempotente `computeOccurrences` e `RecurringRepository.generateDue`. Gerenciamento em tela dedicada. Despesas recorrentes podem ser lançadas no cartão (`recurring_rules.card_id`, migração 004). |
| **Relatórios e Gráficos** | Concluído | Agregações SQL (`SUM`/`GROUP BY`). Gráfico Donut de despesas por categoria e Gráfico de Barras dos últimos 6 meses. |
| **Exportação de Dados** | Concluído | Exportação CSV (compatível com Excel brasileiro, UTF-8 BOM, ponto-e-vírgula e proteção contra injeção de fórmulas) e Relatório em PDF via `expo-print`. |
| **Backup JSON (v3)** | Concluído | Exportação e importação atômica em transação com validação de esquema Zod, checagem de FKs e rollback em caso de falha. |
| **Modo Escuro** | Concluído | Temas Claro, Escuro e Automático (seguindo o sistema). Persistência local sem flash na abertura. Contraste WCAG AA validado por testes. |
| **Identidade Visual** | Concluído | Ícone do cofrinho e splash screen adaptados para modo claro e escuro. Onboarding com logotipo vetorial. |
| **Camada iOS Nativa** | Concluído | `NativeTabs` com SF Symbols, Liquid Glass no iOS 26+, `DatePicker` nativo `@expo/ui`, `formSheet` nativo, feedback tátil (`expo-haptics`) e layout adaptativo para janelas largas (`useWindowClass`). |

---

## 3. Decisões Técnicas e Arquitetura

1. **Separação Rígida de Camadas:**
   - **`src/app/`**: Rotas do Expo Router v4 (apenas telas e layouts).
   - **`src/components/`**: Componentes reutilizáveis do Design System Claymorphism.
   - **`src/repositories/`**: **Camada EXCLUSIVA de SQL**. Nenhuma tela ou hook executa SQL diretamente.
   - **`src/hooks/`**: TanStack Query v5 consumindo os repositories para cache e invalidação reativa.
   - **`src/store/`**: Zustand exclusivo para estado efêmero de UI (mês selecionado, filtros de busca).
   - **`src/utils/`**: Funções puras e testáveis (moeda, datas, CSV, HTML do PDF, backup).
2. **Ambiente de Desenvolvimento sem Mac:**
   - Todo o código funciona no **Expo Go** no Windows.
   - Código nativo exclusivo de iOS é isolado em arquivos `.ios.tsx` ou condicionado a `Platform.OS === 'ios'` para não quebrar no Android/Web.
3. **Segurança de Dados e Exportação:**
   - Neutralização de injeção de fórmulas no Excel: células de texto iniciadas com `=`, `+`, `-`, `@`, `\t` ou `\r` recebem prefixo `'`.
   - Arquivos temporários de exportação e backup são gravados em `Paths.cache` e gerenciados pelo `expo-sharing`.

---

## 4. O que Depende de Build Nativo (Resumo de `docs/etapa-b.md`)

Os itens abaixo **não funcionam no Expo Go** e exigem build nativo (`development build` ou build de release via EAS/Xcode):
- **Widgets de Tela Inicial / Bloqueio (`expo-widgets`):** Exigem extensão WidgetKit/SwiftUI, App Group compartilhado e conta Apple Developer.
- **Ícone Liquid Glass em camadas (`.icon` via Icon Composer):** Exige Mac e ferramentas da Apple.
- **Visualização do ícone do app e splash screen reais:** No Expo Go, aparecem o ícone e splash do cliente Expo. Os assets configurados em `app.json` só são visíveis em builds compilados.
- **Identificadores de loja e provisionamento:** `ios.bundleIdentifier` e `android.package` não foram definidos ainda no `app.json` para evitar travar configurações antes da criação das contas nas lojas.

---

## 5. Pendências para Lançamento nas Lojas

1. **Definição de Identificadores Definitivos:**
   - Definir `ios.bundleIdentifier` (ex.: `com.<desenvolvedor>.guardo`) e `android.package` no `app.json`.
2. **Contas de Desenvolvedor:**
   - Apple Developer Program (anual, US\$ 99) e Google Play Console (taxa única de US\$ 25).
3. **Configuração de Build (`eas.json`):**
   - Configurar perfis `development`, `preview` e `production` no EAS Build.
4. **Política de Privacidade e Termos:**
   - Hospedar a política de privacidade (documentada em `docs/loja/politica-privacidade.md`) em uma URL pública (ex.: GitHub Pages ou site próprio).
5. **Capturas de Tela e Publicação:**
   - Importar `docs/loja/backup-demo.json` para gerar capturas de tela com dados realistas nas resoluções exigidas pela App Store e Play Store.
   - Preencher metadados conforme `docs/loja/metadados-loja.md`.
