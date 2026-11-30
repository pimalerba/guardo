# Site do Guardô

Site de apresentação do app, em HTML e CSS puros (sem framework, sem npm, sem build, sem requisições externas, sem cookies). Fica separado do código do app: o lint, o Jest, o `tsc` e o CI do app ignoram esta pasta.

## Abrir localmente

Abra `site/index.html` direto no navegador (ou `site/en/index.html` para a versão em inglês). Os links usam caminhos relativos com `index.html` explícito, então funcionam também fora de um servidor.

## Estrutura

- `index.html` (pt-BR) e `en/index.html` (inglês): página principal.
- `privacidade/index.html` e `en/privacy/index.html`: Política de Privacidade (copiada de `docs/loja/`).
- `404.html`: página de erro; um pequeno script inline ajusta a base dos links para `github.io/<repo>/` ou domínio próprio.
- `assets/css/site.css`, `assets/img/` (ícone, mascote, imagens de compartilhamento), `favicon.ico`, `robots.txt`, `sitemap.xml`, `.nojekyll`.

## Deploy

O workflow `.github/workflows/site.yml` publica a pasta `site/` no GitHub Pages a cada push no `main` que altere `site/**` (ou o próprio workflow), e também pode ser executado manualmente (workflow_dispatch). Antes do primeiro deploy, em **Settings → Pages**, escolha **Source: GitHub Actions**.

## Onde trocar as coisas

- **E-mail de contato**: procure por `contato.guardo@proton.me` em `index.html`, `en/index.html`, `privacidade/index.html` e `en/privacy/index.html` (e nas cópias em `docs/loja/`). O nome do desenvolvedor (Pietro Malerba) aparece nas políticas de privacidade.
- **Textos**: edite direto os HTML. Mantenha pt e en com o mesmo conteúdo.
- **Endereço do site**: as URLs absolutas (`canonical`, `hreflang`, `og:url`, `og:image`, `twitter:image`, `sitemap.xml`, `robots.txt`) usam `https://pimalerba.github.io/guardo/`. Ao mudar para um domínio próprio, faça uma busca e troca desse prefixo em toda a pasta `site/`.
- **Imagens**: o site usa só o ícone e o mascote do app. As imagens de compartilhamento são `assets/img/og-pt.png` e `og-en.png` (1200x630).

> A Política de Privacidade existe em dois lugares (`docs/loja/` e `site/`). Veja `docs/politica-privacidade-sincronia.md`.
