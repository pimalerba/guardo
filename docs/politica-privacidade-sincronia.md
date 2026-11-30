# Política de Privacidade: dois lugares para manter juntos

A Política de Privacidade do Guardô existe em duas cópias:

| Idioma | Texto-fonte (lojas) | Página do site |
|---|---|---|
| pt-BR | `docs/loja/politica-privacidade.md` | `site/privacidade/index.html` |
| en | `docs/loja/privacy-policy.md` | `site/en/privacy/index.html` |

**Sempre que uma delas mudar, atualize a outra no mesmo commit**, e mantenha pt-BR e inglês com o mesmo sentido. Isso inclui a data de "Última Atualização", o status e os campos de contato (hoje ainda como placeholders entre colchetes).

Mudanças que só tocam `site/` não disparam o CI do app; o deploy do site é feito por `.github/workflows/site.yml`. Detalhes em `site/README.md`.
