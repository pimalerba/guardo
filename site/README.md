# Site do Guardô

Site de apresentação do app, em HTML e CSS puros (sem framework, sem npm, sem build, sem requisições externas, sem cookies). Fica separado do código do app: o lint, o Jest, o `tsc` e o CI do app ignoram esta pasta.

## Testar localmente

Os links usam endereços de pasta (`en/`, `privacidade/`, `../`), sem `index.html`. Por isso o site **precisa de um servidor local**: abrir `site/index.html` direto no navegador (`file://`) não resolve esses links.

Sem instalar nada (só o Node que o projeto já usa), a partir da raiz do repositório:

```powershell
node scripts/servir-site.js
```

Abra `http://localhost:8080/`. O script (`scripts/servir-site.js`) imita o GitHub Pages: redireciona pasta sem barra para a barra final e devolve o `404.html` com status 404 em caminhos inexistentes. O site fica na raiz do domínio, então o teste normal é servir `site/` na raiz, como acima.

## Estrutura

- `index.html` (pt-BR) e `en/index.html` (inglês): página principal.
- `privacidade/index.html` e `en/privacy/index.html`: Política de Privacidade (copiada de `docs/loja/`).
- `404.html`: página de erro; um pequeno script inline ajusta a base dos links: `/<repo>/` em hosts que terminam em `.github.io` e `/` em qualquer outro host (como `guardo.page`).
- Links entre páginas usam endereços de pasta com barra final (`en/`, `privacidade/`, `../`); o `index.html` fica implícito.
- `assets/css/site.css`, `assets/img/` (ícone, mascote, imagens de compartilhamento), `favicon.ico`, `robots.txt`, `sitemap.xml`, `.nojekyll`.

## Deploy

O workflow `.github/workflows/site.yml` publica a pasta `site/` no GitHub Pages a cada push no `main` que altere `site/**` (ou o próprio workflow), e também pode ser executado manualmente (workflow_dispatch). Antes do primeiro deploy, em **Settings → Pages**, escolha **Source: GitHub Actions**.

## Domínio

O endereço do site é **https://guardo.page/**; o endereço antigo do github.io redireciona para ele. O domínio foi registrado no name.com, com os registros A e CNAME do GitHub Pages. A renovação é em **novembro de 2027**, com a renovação automática desligada de propósito. O registro TXT de verificação do GitHub **não deve ser apagado**. Como o site é publicado por Actions, não é necessário (nem deve existir) um arquivo `CNAME` em `site/`.

## Onde trocar as coisas

- **E-mail de contato**: procure por `contato.guardo@proton.me` em `index.html`, `en/index.html`, `privacidade/index.html` e `en/privacy/index.html` (e nas cópias em `docs/loja/`). O nome do desenvolvedor (Pietro Malerba) aparece nas políticas de privacidade.
- **Textos**: edite direto os HTML. Mantenha pt e en com o mesmo conteúdo.
- **Endereço do site**: as URLs absolutas (`canonical`, `hreflang`, `og:url`, `og:image`, `twitter:image`, `sitemap.xml`, `robots.txt`) usam `https://guardo.page/`. Ao mudar de domínio, faça uma busca e troca desse prefixo em toda a pasta `site/` (e na linha "Website" das políticas em `docs/loja/`).
- **Imagens**: o site usa só o ícone e o mascote do app. As imagens de compartilhamento são `assets/img/og-pt.png` e `og-en.png` (1200x630).

> A Política de Privacidade existe em dois lugares (`docs/loja/` e `site/`). Veja `docs/politica-privacidade-sincronia.md`.
