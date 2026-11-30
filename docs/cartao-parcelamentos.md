# Cartão de crédito e parcelamentos

Registro do desenho e das decisões do recurso, para orientar as próximas etapas.
Valores monetários sempre em centavos (inteiro), como no restante do app.

## Decisões

### Cartão
- Cadastro: nome, limite (centavos), dia de fechamento e dia de vencimento.
- Compra feita **antes** do dia de fechamento entra na fatura atual. Compra no dia do
  fechamento ou **depois** entra na fatura seguinte.
- Se o dia não existe no mês (ex.: 31 em fevereiro), usa-se o último dia do mês.
- A fatura **não tem tabela própria**: é calculada a partir das compras e identificada por
  `(cartão, mês de referência)`.
- Vários cartões; cada um com fatura independente.
- Apagar cartão que tem compras é bloqueado. O cartão pode ser **arquivado**.

### Compra no cartão e saldo
- Compra no cartão é uma linha em `transactions` com `card_id` preenchido e **não entra** no
  saldo da conta.
- O pagamento da fatura fica em `card_payments`, **desconta** do saldo e **não** é uma despesa
  em `transactions` (assim o gasto não é contado duas vezes).
- Aceita pagamento total e parcial, sempre do saldo geral.

### Limite
- O limite só avisa; não bloqueia a compra.

### Parcelamento
- O valor informado é o **total**, sem juros, em até **24 parcelas**.
- Gera N linhas em `transactions` com `installment_group_id`, `installment_no` e
  `installment_total`.
- Os centavos que sobram da divisão ficam na **primeira** parcela
  (`resto = total - N * floor(total / N)`).

### Orçamento e relatórios
- Contam pela **data da compra**. Cada parcela conta no mês dela.

### Totais do mês (decidido na etapa 3)
- O card Despesas da Home e dos Relatórios **inclui** as compras no cartão, pela data da compra,
  com um texto explicando que esse valor só sai da conta quando a fatura for paga.
- O saldo em conta e o saldo líquido do mês **não** descontam as compras no cartão.
- Na lista de Transações, o total do dia e o resumo lateral mostram o movimento da conta, e a
  compra no cartão aparece marcada com o nome do cartão.

### Fatura e pagamento (etapa 4)
- Estados: sem compras, aberta (antes da data de fechamento), fechada (no dia do fechamento ou
  depois, com valor a pagar) e paga (nada a pagar).
- Vencimento: se o dia de vencimento é maior que o de fechamento, vence no mesmo mês em que
  fecha; senão, no mês seguinte. Dia inexistente usa o último dia do mês.
- Pagamento (`card_payments`): total ou parcial, vários por fatura, sempre do saldo geral. Recusa
  valor zero, valor acima do saldo a pagar e fatura sem compras. Pode ser desfeito (apaga a linha).
  Se o saldo da conta não cobrir, o app avisa mas deixa pagar.
- Saldo da conta = receitas - despesas da conta - cofrinhos - pagamentos de fatura. O pagamento
  não é despesa em `transactions` (não entra no orçamento nem nos relatórios de gasto).
- Saldo líquido do mês também desconta as faturas pagas no mês (pela data do pagamento).
- Limite disponível = limite - tudo o que está em aberto (faturas ainda não pagas por completo,
  inclusive futuras). Compra que passa do limite só gera aviso.
- Compra em fatura totalmente paga: valor, data, cartão e exclusão ficam bloqueados (descrição e
  categoria podem mudar). Desfazer o pagamento libera.
- Lista de cartões destaca a fatura fechada mais antiga com valor a pagar; se não houver, a
  fatura em que uma compra de hoje entraria.
- Limpar todos os dados (e restaurar um backup) também apaga os pagamentos de fatura, para eles
  não continuarem descontando do saldo. O backup dos cartões entrou na etapa 7.

### Parcelamento (etapa 5)
- Só existe com cartão; de 2 a 24 parcelas (1 é compra à vista). O valor digitado é o total.
- Divisão: `floor(total / N)` em todas e a diferença na primeira (a soma é sempre o total).
- Datas: parcela k = data da compra + (k-1) meses, sempre a partir da data original (31/01 vira
  28/02 ou 29/02 e a seguinte volta para 31/03). Cada parcela cai na fatura pela regra de
  fechamento aplicada à data dela.
- Criação atômica (transação do banco). Limite: o total da compra fica reservado.
- Orçamento e relatórios: cada parcela conta no mês da sua data, com o valor da parcela. O saldo
  da conta só muda quando a fatura é paga. A Home esconde parcelas futuras em Últimas Transações.
- Editar e excluir: modos só esta, esta e as seguintes e todas. Descrição e categoria mudam em
  qualquer modo (inclusive em parcela paga). Valor total, data e cartão só no modo todas e só se
  nenhuma parcela estiver em fatura paga (o grupo é regerado, mantendo os mesmos registros).
  Excluir poupa parcelas de fatura paga e informa quantas ficaram de fora; a própria parcela
  aberta em fatura paga não pode ser excluída.
- O número de parcelas não muda na edição: exclua o grupo e lance de novo.

### Pagamentos de fatura na lista de Transações
- Cada pagamento aparece como uma linha própria, na data do pagamento: título "Pagamento de
  fatura", subtítulo com o cartão e o mês da fatura, valor com sinal de menos em cor neutra e
  ícone de cartão (para não parecer gasto). Tocar abre a fatura; desfazer fica só na tela da fatura.
- Só aparece no filtro Todos e sem categoria escolhida. Em Despesas, em Receitas ou com categoria,
  não aparece. A busca encontra pelo nome do cartão e pelas palavras pagamento e fatura.
- O total do dia mede o movimento da conta: receitas, menos despesas da conta, menos pagamentos
  de fatura. Compras no cartão não entram. O pagamento segue fora de orçamento, relatórios,
  gráfico de 6 meses, card de Despesas e Últimas Transações da Home.

### Exportação e gráfico (etapa 6)
- CSV de transações: as colunas antigas ficam na mesma ordem e Cartão e Parcela ("3 de 10") entram
  no fim. O CSV não usa "3/10" porque o Excel em português converte isso em data; nas telas e no
  PDF a marca continua "3/10". O pagamento de fatura é uma linha própria (Tipo "Pagamento de fatura", Descrição "Fatura de
  nov/2026", data do pagamento, sem categoria), só no tipo Todos e sem categoria escolhida. Não
  há totais no arquivo, então o pagamento não conta como despesa.
- Relatório mensal (PDF e CSV): Receitas, Despesas (incluem compras no cartão, pela data da
  compra), Faturas pagas no mês e Saldo do período = receitas - despesas pagas na conta - faturas
  pagas. Os cofrinhos continuam fora deste saldo, como antes. Com cartão, o relatório traz uma
  frase explicando que a compra só sai da conta quando a fatura é paga, a seção "Cartões" (fatura
  que fecha no mês, limite e comprometido em parcelas futuras) e "Pagamentos de fatura".
- Sem nenhum cartão no app, o PDF sai idêntico byte a byte ao de antes (conferido por hash).
- Gráfico de 6 meses: só despesas pela data da compra, com o texto "Pagamento de fatura não é gasto
  e não entra neste gráfico." abaixo.

### Edição e exclusão
- Parcelas de fatura já paga ficam bloqueadas.
- Nas demais, três modos: só esta, esta e as futuras, todas.

### Recorrentes no cartão (etapa 8)
- Só despesa pode ter cartão. Recorrente nunca é parcelada (a regra não tem campos de parcela).
- A ocorrência vira uma compra comum no cartão e a fatura sai da data dela, pela regra da etapa 3.
- Ocorrência que cairia numa fatura já paga: é gerada mesmo assim e a fatura reabre com valor a
  pagar, mantendo o histórico de pagamentos.
- Cartão arquivado: a regra pausa (nada é gerado) e, ao desarquivar, o atraso é gerado (até 24 por
  regra e por abertura do app). Apagar um cartão com regras continua bloqueado, com mensagem
  pedindo para excluir ou trocar a regra.
- Trocar o cartão da regra vale só para as próximas ocorrências. O cartão de uma ocorrência já
  gerada não muda individualmente, só pela regra. Descrição e categoria da ocorrência continuam
  editáveis; valor e data em fatura paga continuam travados.
- Ocorrências contam no limite como compras comuns e nunca bloqueiam. Regras semanais são
  permitidas.
- Editar uma regra sem informar o cartão mantém o cartão; mudar a regra para receita descarta o
  cartão. Trocar a regra para um cartão arquivado é recusado (editar a regra de um cartão que já
  estava arquivado é permitido).

### Fora da primeira versão
- Estorno.

## Esquema (migração 004)
- `recurring_rules.card_id` (nulo, chave estrangeira para `credit_cards`, `ON DELETE RESTRICT`) e
  índice `idx_recurring_rules_card_id`. Só `ADD COLUMN`: as regras existentes continuam na conta.

## Esquema (migração 003)
- `credit_cards(id, name, limit_cents, closing_day, due_day, archived, created_at)`
- `card_payments(id, card_id, invoice_month, amount_cents, paid_date, created_at)`, com chave
  estrangeira para `credit_cards` (`ON DELETE RESTRICT`).
- Colunas novas, todas nulas, em `transactions`: `card_id` (chave estrangeira para
  `credit_cards`, `ON DELETE RESTRICT`), `installment_group_id`, `installment_no`,
  `installment_total`.
- Índices em `transactions(card_id)` e `transactions(installment_group_id)`.

## Etapas

| # | Etapa | Branch | Estado |
|---|-------|--------|--------|
| 1 | Esquema, migração 003 e tipos | `cartao-1-esquema` | Concluída |
| 2 | Cadastro de cartão (CRUD, tela, entrada no menu Mais) | `cartao-2-cadastro` | Concluída |
| 3 | Compra no cartão e regra de fatura; saldo ignora `card_id` | `cartao-3-compra` | Concluída |
| 4 | Fatura e pagamento (tela, `card_payments`, saldo, aviso de limite) | `cartao-4-fatura` | Concluída |
| 5 | Parcelamento (geração, centavos, edição e exclusão em 3 modos) | `cartao-5-parcelamento` | Concluída |
| 6 | Orçamento, relatórios e exportação CSV e PDF | `cartao-6-exportacao` | Concluída |
| 7 | Backup versão 3 (exportar, importar, validar; continua importando v1 e v2) | `cartao-7-backup` | Concluída |
| 8 | Opcional: recorrentes no cartão (subetapas abaixo) | | Concluída |

Subetapas da etapa 8:

| # | Subetapa | Branch | Estado |
|---|----------|--------|--------|
| 8.1 | Dados e geração (migração 004, repositórios, `generateDue`) | `cartao-8-dados` | Concluída |
| 8.2 | Backup (`card_id` opcional da regra na versão 3, validação, demo) | `cartao-8-dados` | Concluída |
| 8.3 | Tela da regra recorrente (Pagar com, aviso de limite, selo do cartão e Pausada) | `cartao-8-tela-regra` | Concluída |
| 8.4 | Formulário da transação (Repetir também no cartão, primeira ocorrência, esta e as seguintes) | `cartao-8-form-transacao` | Concluída |
| 8.5 | Home (Próximas Contas), cartão e textos (Como usar) | `cartao-8-acabamento` | Concluída |

Todas as etapas (1 a 8) estão concluídas. Restam só as pendências pequenas abaixo: seletor de data
em inglês; gráfico de 6 meses; saldo do PDF sem cofrinhos; relatório de um mês mostra a fatura que
fecha; cards de Despesas com parcelas de data futura; excluir a última ocorrência de uma regra a
recria.

## Pendências para depois
- ~~**"Sem ocorrência futura" em regra pausada por cartão arquivado**~~ Resolvido na 8.5: a lista
  mostra "Pausada" no campo da próxima data.
- **Decisão da 8.3 (geração na hora):** ao salvar uma regra com cartão, o app gera na hora as
  ocorrências devidas (a primeira cai na fatura certa), em vez de esperar a próxima abertura do
  app; o mesmo vale ao desarquivar um cartão (o atraso de suas regras, até 24 por regra, entra
  na hora). Regras da conta continuam gerando só ao abrir o app.
- ~~**Lista de recorrentes sem o cartão (8.3)**~~ Feito na 8.3: a lista mostra o selo do cartão e
  "Pausada: cartão arquivado" (atenuada, ainda editável); o formulário tem "Pagar com" (só
  despesa, com cartão ativo; receita volta para Conta), os avisos de fatura e de "próximas
  ocorrências" e o aviso de limite depois de salvar (sem bloquear; regra já existente no mesmo
  cartão só conta o aumento do valor). Ao salvar uma regra no cartão e ao desarquivar um cartão, o
  app gera as ocorrências devidas na hora; regras da conta seguem gerando só ao abrir o app.
- ~~**Formulário de transação (8.4)**~~ Feito na 8.4: "Repetir" aparece também com cartão (só
  despesa) e cria a regra com o cartão e a primeira ocorrência na fatura certa; repetição e
  parcelas se excluem (frases "Compra parcelada não se repete." e "Compra recorrente não se
  parcela."); trocar para Receita zera cartão, parcelas e repetição; ao editar uma ocorrência no
  cartão o cartão aparece só como informação, com a orientação de editar a regra em Recorrentes.
  Os avisos antigos ("ficam sempre na conta" e "não podem se repetir") saíram.
- **Excluir a última ocorrência de uma regra a recria ao abrir o app (para parar, é preciso
  pausar ou excluir a regra em Recorrentes):** a geração parte da última
  ocorrência que existe, então a excluída volta (vale para a conta e para o cartão; confirmado em
  teste). Excluir uma ocorrência não encerra a regra; para parar, pausar ou excluir a regra em
  Recorrentes. Decidir se excluir a última deve pausar a regra ou guardar a data pulada.
- ~~**Próximas Contas com despesa em dobro (8.5)**~~ Resolvido na 8.5: o card (montado por
  `buildUpcomingBills`) não repete o que já foi gerado (inclusive a ocorrência de hoje, que também
  duplicava para regras da conta). Regra de cartão mostra só as futuras ainda não geradas, com
  "No cartão <nome> · entra na fatura de <mês/ano>", sem contar como saída de caixa; regra de
  cartão arquivado não aparece; tocar numa fatura abre a fatura e tocar numa regra abre a regra.
  Na 8.5 também: a exclusão de uma ocorrência avisa que, para parar a assinatura, é preciso pausar
  ou excluir a regra; a mensagem de apagar cartão com regras oferece arquivar; o "Como usar" ganhou
  a seção "Assinaturas no cartão".
- **Saldo do PDF não desconta os cofrinhos, mas o saldo líquido do app desconta:** o "Saldo do
  período" do relatório mensal (PDF e CSV) é receitas - despesas pagas na conta - faturas pagas,
  como era antes, sem descontar os aportes nos cofrinhos. O saldo líquido do mês do app também
  desconta os cofrinhos. Conferir quando houver cofrinhos no mês e decidir se o relatório deve
  acompanhar o app (isso muda a saída do PDF sem cartão, hoje idêntica à anterior).
- **Relatório de um mês mostra a fatura que fecha naquele mês, não a que vence:** na seção
  "Cartões" do relatório mensal, a fatura é a de mês de referência igual ao mês do relatório
  (a que fecha nele). A fatura que vence naquele mês pode ser a do mês anterior. Decidir se mostra
  a que vence, a que fecha ou as duas.
- ~~**O backup transformava parcelas em despesas comuns e mudava o saldo na restauração**~~
  Resolvido na etapa 7: o backup versão 3 guarda cartões, compras, parcelas e pagamentos, então
  as parcelas não viram mais despesas comuns na restauração (testado também no iPhone). O teste
  de `cardInstallments.test.ts` agora confere que R$ 1.000,00 continuam R$ 1.000,00 depois de
  exportar e restaurar.
- ~~**Exportação CSV e PDF sem a marca de parcela**~~ Resolvido na etapa 6: o CSV ganhou as
  colunas Cartão e Parcela e o PDF mostra o cartão e a marca na lista de transações.
- **Cards de Despesas do mês atual incluem parcelas com data ainda futura:** no mês corrente, o
  resumo, o orçamento e os cards de Despesas da Home e dos Relatórios já contam parcelas com data
  depois de hoje dentro do mês (regra "cada parcela conta no mês da sua data"). Decisão a rever
  depois de usar o app.
- **Idioma do seletor de data no iOS:** o modificador `environment('locale', 'pt-BR')` em
  `NativeDateField.ios.tsx` provavelmente não tem efeito, porque o Swift só reconhece
  identificadores como `pt_BR` (com sublinhado). Confirmado no teste: a data do formulário de
  pagamento aparece em inglês. Trocar para `pt_BR` e conferir no aparelho (vale para todos os
  formulários com data).
- ~~**Fatura vencida e não paga some de Próximas Contas**~~ Resolvido na 8.5: a fatura vencida com
  valor a pagar continua na lista, com a marca "Vencida", até ser paga (`listUpcoming` devolve
  `overdue`).
- ~~**Texto da fatura cortado em Próximas Contas**~~ Resolvido na 8.5: os textos quebram em até
  duas linhas, sem reticências.
- ~~**Exportação CSV e PDF sem os pagamentos de fatura**~~ Resolvido na etapa 6: os pagamentos
  saem como linhas próprias no CSV e numa seção do PDF, sem contar como despesa.
- ~~**Gráfico de 6 meses sem pagamentos de fatura**~~ Resolvido na etapa 6: o gráfico continua só
  com despesas pela data da compra, com um texto dizendo que pagamento de fatura não é gasto.
- ~~**Limpar dados e importação de backup (revisar na etapa 7)**~~ Revisado na etapa 7: a mudança
  da etapa 4 estava incompleta (a importação apagava `card_payments`, mas deixava `credit_cards`
  para trás). Agora `clearAllData` e a importação apagam `card_payments`, `transactions` e
  `credit_cards`, nessa ordem.

### Backup versão 3 (etapa 7)
- O arquivo ganha `credit_cards`, `card_payments` e, em `transactions`, `card_id`,
  `installment_group_id`, `installment_no` e `installment_total`. Campos antigos não mudam.
- Versões 1 e 2 continuam sendo importadas: cartões e pagamentos ficam vazios e os campos novos
  das transações ficam nulos (qualquer campo de cartão que venha nesses arquivos é descartado).
  Na versão 3 as listas e os campos novos são obrigatórios (podem ser vazios ou nulos).
- A restauração valida o arquivo inteiro antes de apagar algo e apaga e insere numa única
  transação, com rollback em caso de erro. O repositório valida de novo, sem confiar na tela.
- Recusa, com mensagem em português: cartão ou pagamento que aponta para cartão inexistente,
  parcela maior que o total, parcela sem cartão ou incompleta, grupo com cartões diferentes ou
  números repetidos, IDs repetidos, centavos não inteiros ou negativos, dias fora de 1 a 31 e
  limite menor ou igual a zero.
- Depois de restaurar ou limpar, todos os caches do react-query são atualizados (inclusive os
  das telas que estão abertas por baixo).
- `backup-demo.json` passou para a versão 3, com um cartão, uma compra à vista, uma parcelada em
  3x e um pagamento de fatura.
- ~~**Exportação CSV e PDF (saldo)**~~ Resolvido na etapa 6: o saldo do PDF só desconta as
  despesas pagas na conta e as faturas pagas no mês.
- ~~**Botão aninhado na lista de cartões**~~ Resolvido na etapa 4: a área de cima do card abre a
  fatura e os botões Editar e Desarquivar ficam ao lado, não dentro dela.

### Backup e recorrentes no cartão (8.2)
- `recurring_rules` passa a ter `card_id` na versão 3 (a exportação sempre grava, nulo para regras
  da conta). Ausente num backup v3 antigo vira nulo; nas versões 1 e 2 o campo é descartado.
  Sem versão nova: o app ainda não foi publicado.
- Recusa, com mensagem em português: regra apontando para cartão inexistente, regra de receita com
  cartão e parcela que também pertence a uma regra recorrente.
- Ordem das chaves estrangeiras: ao apagar (e em `clearAllData`) saem transações e regras antes dos
  cartões; ao inserir, entram cartões, regras, transações e pagamentos.
- `backup-demo.json` ganhou a regra "Assinatura de Livros Digitais" no cartão, com uma ocorrência.

## Compatibilidade
- Migração só com `ADD COLUMN` nulos e tabelas novas: dados existentes são preservados.
- Backups antigos (v1 e v2) continuam sendo importados; os campos novos serão opcionais.
