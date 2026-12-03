/**
 * Conteúdo textual do "Como usar" e dos slides de uso do onboarding.
 * Mantido como dados puros (sem React) para facilitar testes.
 */

export type HowToIconKey =
  | 'receipt'
  | 'categories'
  | 'budget'
  | 'goals'
  | 'recurring'
  | 'cards'
  | 'installments'
  | 'reports'
  | 'backup'
  | 'navigation';

export interface HowToSection {
  id: string;
  icon: HowToIconKey;
  title: string;
  summary: string;
  steps: string[];
}

export const HOW_TO_SECTIONS: HowToSection[] = [
  {
    id: 'transactions',
    icon: 'receipt',
    title: 'Lançar receitas e despesas',
    summary: 'Tudo começa registrando o que entra e o que sai.',
    steps: [
      'Na aba Início ou Transações, toque em "Registrar Transação" ou "Nova Transação".',
      'Escolha se é receita ou despesa, informe o valor, a categoria e a data.',
      'Para corrigir um lançamento, toque nele na lista e edite ou exclua.',
    ],
  },
  {
    id: 'categories',
    icon: 'categories',
    title: 'Categorias',
    summary: 'Organize seus lançamentos com ícones e cores.',
    steps: [
      'O Guardô já traz categorias padrão para você começar.',
      'Em Mais, toque em "Criar Nova Categoria" para personalizar ícone e cor.',
      'Se excluir uma categoria com lançamentos, eles passam para "Outros". A categoria "Outros" não pode ser excluída.',
    ],
  },
  {
    id: 'budgets',
    icon: 'budget',
    title: 'Orçamento mensal e alertas',
    summary: 'Defina um limite de gastos por categoria em cada mês.',
    steps: [
      'Na aba Orçamento, toque em "Definir Primeiro Limite" e escolha a categoria e o valor.',
      'Com 80% do limite gasto, o orçamento ganha um aviso de atenção.',
      'Com 100% ou mais, o limite aparece como excedido.',
    ],
  },
  {
    id: 'goals',
    icon: 'goals',
    title: 'Cofrinhos',
    summary: 'Guarde dinheiro para objetivos como reserva ou viagem.',
    steps: [
      'Em Mais, abra "Metas & Cofrinhos" e crie um cofrinho com o valor que deseja alcançar.',
      'Ao guardar dinheiro, o valor sai do saldo da conta: Saldo disponível = receitas − despesas − total guardado nos cofrinhos.',
      'Só dá para guardar até o saldo disponível em conta.',
      'Ao retirar, o valor volta para o saldo da conta. Você pode retirar até o que já está guardado no cofrinho.',
    ],
  },
  {
    id: 'recurring',
    icon: 'recurring',
    title: 'Transações recorrentes',
    summary: 'Para salários e contas fixas que se repetem.',
    steps: [
      'Em Mais, abra "Transações Recorrentes" e toque em "Nova".',
      'Informe o valor, a categoria e a frequência.',
      'Você pode pausar ou reativar uma regra quando quiser.',
    ],
  },
  {
    id: 'cards',
    icon: 'cards',
    title: 'Cartão de crédito e fatura',
    summary: 'Cadastre seus cartões, lance compras e acompanhe e pague a fatura.',
    steps: [
      'Em Mais, abra "Cartões" e toque em "Adicionar cartão". Informe o nome, o limite e os dias de fechamento e de vencimento.',
      'Ao lançar uma despesa, escolha "Pagar com" e selecione o cartão. A compra feita antes do dia de fechamento entra na fatura do mês; no dia do fechamento ou depois, entra na fatura seguinte.',
      'Compras no cartão não saem da conta na hora: o dinheiro só sai quando você paga a fatura. Elas contam como gasto no orçamento e nos relatórios, pela data da compra.',
      'Toque no cartão para abrir a fatura: veja as compras, o total, o que já foi pago e o saldo a pagar. Use os botões de mês para ver faturas anteriores e futuras.',
      'Em "Pagar fatura", confirme o valor e a data. Você pode pagar o valor total ou só uma parte, e fazer vários pagamentos. Se o saldo da conta não cobrir, o app avisa, mas deixa pagar.',
      'Errou um pagamento? Na fatura, toque em "Desfazer" ao lado dele.',
      'O app avisa quando uma compra passa do limite disponível, sem bloquear. Compras de uma fatura já paga não podem ser alteradas nem excluídas.',
      'As faturas que vencem nos próximos 30 dias aparecem em "Próximas Contas", na tela inicial.',
    ],
  },
  {
    id: 'installments',
    icon: 'installments',
    title: 'Compras parceladas',
    summary: 'Divida uma compra no cartão em até 24 parcelas, sem juros.',
    steps: [
      'Ao lançar uma despesa no cartão, use o seletor "Parcelas". O valor digitado é o total da compra: o app divide em parcelas iguais e os centavos que sobram ficam na primeira.',
      'A primeira parcela tem a data da compra e as demais caem uma por mês. Cada parcela entra na fatura certa pelo dia de fechamento e conta no orçamento e nos relatórios no mês da sua data.',
      'O limite do cartão reserva o total da compra desde o início. O dinheiro só sai da conta quando você paga cada fatura.',
      'Ao abrir uma parcela, escolha se a mudança vale para "Só esta parcela", "Esta e as seguintes" ou "Todas as parcelas". Descrição e categoria mudam em qualquer modo; valor total, data e cartão só em "Todas as parcelas" e apenas se nenhuma parcela estiver em fatura paga.',
      'O número de parcelas não muda depois: para mudar, exclua as parcelas e lance a compra de novo. Parcelas de fatura já paga não podem ser excluídas.',
    ],
  },
  {
    id: 'card-subscriptions',
    icon: 'recurring',
    title: 'Assinaturas no cartão',
    summary: 'Contas fixas que cobram no cartão de crédito todo mês.',
    steps: [
      'Para criar, abra "Recorrentes" em Mais, toque em "Nova" e, em "Pagar com", escolha o cartão. Ou, em "Nova Transação", escolha uma despesa, o cartão e uma repetição (Semanal, Mensal ou Anual).',
      'Cada cobrança entra na fatura do cartão pela data dela, como uma compra comum, e só sai da conta quando você paga a fatura. Compra recorrente não se parcela.',
      'As próximas cobranças aparecem em "Próximas Contas", na tela inicial, com o nome do cartão e a fatura em que entram. Depois de lançadas, ficam só dentro da fatura.',
      'Trocar o cartão da regra vale só para as próximas cobranças: as que já foram lançadas não mudam. O cartão de uma cobrança isolada não muda; para isso, edite a regra em Recorrentes.',
      'Se o cartão for arquivado, a regra fica pausada e volta a lançar as cobranças atrasadas quando o cartão for desarquivado.',
      'Para parar uma assinatura, pause ou exclua a regra em Recorrentes. Apagar só uma cobrança não encerra a regra, e ela pode voltar.',
    ],
  },
  {
    id: 'reports',
    icon: 'reports',
    title: 'Relatórios e exportação',
    summary: 'Veja para onde seu dinheiro está indo.',
    steps: [
      'Em Mais, abra "Relatórios & Gráficos" para ver despesas por categoria e o fluxo dos últimos 6 meses.',
      'Para levar seus dados para fora do app, use "Exportar Dados (CSV / PDF)" em Ajustes.',
      'O CSV abre em planilhas como o Excel. O PDF gera um relatório mensal para imprimir ou compartilhar.',
    ],
  },
  {
    id: 'backup',
    icon: 'backup',
    title: 'Backup',
    summary: 'Seus dados ficam só neste aparelho, então guarde uma cópia.',
    steps: [
      'Em Mais, abra "Ajustes, Categorias & Backup" e toque em "Exportar Backup" para salvar um arquivo JSON.',
      'O arquivo guarda tudo: transações, orçamentos, metas, cartões, faturas, parcelas e pagamentos de fatura. Esses dados continuam só no seu aparelho.',
      'Guarde esse arquivo em um lugar seguro, como seu e-mail ou a nuvem de sua preferência.',
      'Para restaurar, toque em "Importar de Arquivo JSON" e escolha o arquivo salvo.',
    ],
  },
  {
    id: 'navigation',
    icon: 'navigation',
    title: 'Onde fica cada coisa',
    summary: 'A barra inferior tem 4 abas: Início, Transações, Orçamento e Mais.',
    steps: [
      'Metas, Recorrentes, Cartões, Relatórios e Ajustes ficam dentro da aba Mais.',
      'Metas & Cofrinhos: seus objetivos e aportes.',
      'Transações Recorrentes: contas fixas e salários.',
      'Cartões: seus cartões de crédito, faturas e pagamentos.',
      'Relatórios & Gráficos: resumos e gráficos do mês.',
      'Ajustes, Categorias & Backup: categorias, backup, exportação e limpeza de dados.',
      'Bloqueio do app: ligue em Mais para o Guardô pedir Face ID ou a senha do aparelho ao abrir. Seus dados continuam só no aparelho.',
      'Lembretes de contas: ligue em Mais para receber um aviso antes do vencimento de despesas recorrentes e faturas, criado no próprio aparelho.',
      'Rever introdução: os slides de boas-vindas, quando você quiser vê-los de novo.',
    ],
  },
];

export interface UsageSlide {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  icon: 'receipt' | 'card' | 'navigation';
}

/** Slides de uso apresentados no onboarding, depois dos slides iniciais. */
export const USAGE_SLIDES: UsageSlide[] = [
  {
    id: 'first-steps',
    badge: 'Primeiros Passos',
    title: 'Registre e acompanhe',
    subtitle:
      'Lance suas receitas e despesas, defina limites mensais no Orçamento e guarde dinheiro nos cofrinhos. O saldo da conta já desconta o que está guardado.',
    icon: 'receipt',
  },
  {
    id: 'credit-cards',
    badge: 'Cartão de Crédito',
    title: 'Cartões e Faturas',
    subtitle:
      'Cadastre seus cartões com limite e fechamento. As compras entram na fatura certa, em até 24 parcelas ou como assinatura mensal. O dinheiro só sai da conta ao pagar a fatura, e o limite disponível aparece na hora.',
    icon: 'card',
  },
  {
    id: 'where-things-are',
    badge: 'Como Usar',
    title: 'Tem mais na aba Mais',
    subtitle:
      'Metas, Recorrentes, Relatórios e Ajustes ficam na aba Mais. Lá você também encontra o guia "Como usar" para rever estas dicas quando quiser.',
    icon: 'navigation',
  },
];
