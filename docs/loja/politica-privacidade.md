# Política de Privacidade — Guardô

> **Última Atualização:** 2 de dezembro de 2026  
> **Desenvolvedor Responsável:** Pietro Malerba  
> **Contato para Privacidade:** contato.guardo@proton.me  

---

Esta Política de Privacidade descreve de forma clara e transparente como o aplicativo **Guardô** trata suas informações. 

Nosso compromisso é absoluto: **o Guardô foi concebido sob o princípio de Privacidade por Padrão (Privacy by Design). Não coletamos, não armazenamos em servidores remotos e não compartilhamos seus dados com terceiros.**

---

## 1. Armazenamento 100% Local no Dispositivo

1. **Sem Criação de Conta:** O Guardô não exige cadastro, nome, e-mail, telefone, CPF, senhas ou qualquer dado de identificação pessoal.
2. **Banco de Dados no Dispositivo:** Todas as informações registradas no aplicativo — incluindo transações, valores, categorias, orçamentos, metas de economia, regras recorrentes, cartões de crédito, parcelas e pagamentos de fatura — são gravadas **exclusivamente na memória interna do seu próprio dispositivo**, utilizando um banco de dados SQLite local.
3. **Sem Servidores ou Nuvem:** O aplicativo não se comunica com servidores externos, APIs de terceiros ou serviços em nuvem para sincronização de dados. Se o seu dispositivo estiver sem conexão com a internet, o Guardô continuará funcionando normalmente com todos os seus recursos.

---

## 2. Telemetria, Rastreamento e Publicidade

- **Sem Telemetria ou Analytics:** Não utilizamos bibliotecas ou SDKs de rastreamento de comportamento (como Google Analytics, Firebase Analytics, Mixpanel, etc.).
- **Sem Anúncios:** O aplicativo não exibe anúncios de redes publicitárias e não utiliza identificadores de publicidade (como IDFA no iOS ou GAID no Android).
- **Sem Cookies:** Por se tratar de um aplicativo local nativo, não há utilização de cookies.

---

## 3. Backups e Exportação de Dados (CSV e PDF)

O Guardô oferece ferramentas para que você tenha controle absoluto e soberania sobre seus próprios dados financeiros:

1. **Arquivos de Backup JSON:** O aplicativo permite exportar uma cópia integral do seu banco de dados em formato de arquivo JSON.
2. **Exportação de Planilhas CSV e Relatórios PDF:** Você pode gerar relatórios executivos em formato PDF ou planilhas CSV compatíveis com o Microsoft Excel e Google Planilhas.
3. **Responsabilidade pelo Armazenamento e Compartilhamento:**
   - **AVISO DE SEGURANÇA:** Os arquivos gerados por exportação ou backup **NÃO são criptografados pelo aplicativo** e contêm dados financeiros inseridos por você.
   - O compartilhamento ou salvamento desses arquivos é feito estritamente por iniciativa do usuário, utilizando as folhas de compartilhamento padrão do sistema operacional (AirDrop, e-mail, Google Drive, iCloud Files, WhatsApp, etc.).
   - Recomendamos guardar seus backups em locais seguros e com autenticação.

---

## 4. Permissões do Sistema Operacional

O Guardô não se conecta à internet para enviar nem receber os dados do usuário. Algumas permissões padrão do Android (como acesso à internet e vibração) são declaradas por componentes técnicos do aplicativo, mas o Guardô não as utiliza para transmitir informações.

Além disso, os únicos acessos que o Guardô solicita a você são os descritos abaixo, estritamente necessários para o seu funcionamento autônomo:
- **Armazenamento / Acesso a Arquivos:** Solicitado temporariamente pelo seletor de arquivos do sistema operacional apenas no momento em que você escolhe importar um arquivo de backup (`.json`) ou salvar um relatório exportado.
- **Face ID (iOS) e biometria (Android):** Usados apenas se você ligar o recurso opcional "Bloqueio do app". No iOS, o aplicativo declara o uso do Face ID. No Android, a biblioteca de autenticação adiciona as permissões `USE_BIOMETRIC` e `USE_FINGERPRINT`.
- **Notificações (iOS e Android):** Usadas apenas se você ligar o recurso opcional "Lembretes de contas". No iOS, o sistema pede sua autorização para exibir alertas e tocar sons, e o aplicativo não declara o recurso de notificações remotas (push). No Android, a biblioteca de notificações adiciona `POST_NOTIFICATIONS` (autorização pedida a você no Android 13 ou superior) e `RECEIVE_BOOT_COMPLETED` (para manter os avisos agendados depois que o aparelho reinicia). Componentes técnicos incluídos por essa biblioteca também declaram `WAKE_LOCK`, `ACCESS_NETWORK_STATE`, `com.google.android.c2dm.permission.RECEIVE` e permissões de fabricantes de aparelhos ligadas ao contador no ícone do app; o Guardô não usa notificações push nem as utiliza para transmitir informações.

### Lembretes de contas (opcional)

Os lembretes, desligados por padrão, são **notificações locais criadas no próprio aparelho, sem servidor e sem envio de dados**. O aviso mostra o nome da conta ou do cartão e pode aparecer na tela bloqueada; o valor só aparece se você ligar "Mostrar valores no aviso". As preferências dos lembretes ficam salvas apenas no aparelho e não entram nos arquivos de backup.

### Bloqueio do app (opcional)

O Guardô oferece, de forma opcional e desligada por padrão, um bloqueio que usa o Face ID, a biometria ou a senha do aparelho. A verificação é feita inteiramente pelo sistema operacional: o Guardô apenas recebe a resposta "autenticado" ou "não autenticado". **O Guardô nunca recebe nem guarda dados biométricos** (como imagem do rosto ou digital) nem a senha do aparelho. A escolha de ligar o bloqueio e o tempo de espera ficam salvos apenas no aparelho e não entram nos arquivos de backup.

---

## 5. O que Mudaria se Houvesse Sincronização na Nuvem?

Atualmente, o Guardô é **100% local e offline**. 

Caso uma funcionalidade opcional de sincronização remota ou backup em nuvem venha a ser desenvolvida em versões futuras:
1. Essa funcionalidade será estritamente **opcional** — o modo offline continuará plenamente funcional.
2. Nenhum dado será enviado a servidores sem a **autorização explícita e prévia** do usuário.
3. Esta Política de Privacidade será devidamente revisada e publicada, detalhando os protocolos de criptografia em trânsito e em repouso e os prestadores de infraestrutura utilizados.

---

## 6. Alterações nesta Política de Privacidade

Podemos atualizar esta política periodicamente para refletir eventuais melhorias no aplicativo ou conformidades legais. Qualquer alteração será acompanhada pela atualização da data no topo deste documento.

---

## 7. Contato e Dúvidas

Para qualquer dúvida, sugestão ou esclarecimento sobre a privacidade do aplicativo Guardô, entre em contato:

- **E-mail:** contato.guardo@proton.me
- **Website:** https://guardo.page/
