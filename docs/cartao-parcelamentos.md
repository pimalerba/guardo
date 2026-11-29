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

### Edição e exclusão
- Parcelas de fatura já paga ficam bloqueadas.
- Nas demais, três modos: só esta, esta e as futuras, todas.

### Fora da primeira versão
- Estorno.
- Recorrentes no cartão.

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
| 3 | Compra no cartão e regra de fatura; saldo ignora `card_id` | `cartao-3-compra` | Em andamento |
| 4 | Fatura e pagamento (tela, `card_payments`, saldo, aviso de limite) | `cartao-4-fatura` | Pendente |
| 5 | Parcelamento (geração, centavos, edição e exclusão em 3 modos) | `cartao-5-parcelamento` | Pendente |
| 6 | Orçamento, relatórios e exportação CSV e PDF | `cartao-6-relatorios` | Pendente |
| 7 | Backup versão 3 (exportar, importar, validar; continua importando v1 e v2) | `cartao-7-backup` | Pendente |
| 8 | Ajustes finais e revisão geral | `cartao-8-ajustes` | Pendente |

## Compatibilidade
- Migração só com `ADD COLUMN` nulos e tabelas novas: dados existentes são preservados.
- Backups antigos (v1 e v2) continuam sendo importados; os campos novos serão opcionais.
