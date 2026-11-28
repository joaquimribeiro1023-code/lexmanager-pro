# Fontes locais e licenças

Os seis arquivos WOFF2 desta pasta pertencem às famílias DM Sans, Manrope e Cormorant Garamond. São carregados por [fonts.css](../css/fonts.css), sem consultar servidores de fontes no navegador.

As famílias foram conferidas nas tabelas `name` dos próprios binários. A tabela `fvar` confirma que todos os arquivos são fontes variáveis: os sufixos `400` e `600` dos nomes de arquivo não descrevem todos os pesos disponíveis. Nenhum binário foi substituído ou modificado nesta preparação.

| Família | Arquivos locais | Eixo de peso disponível | Licença integral |
|---|---|---|---|
| DM Sans | `dmsans-latin-400.woff2`, `dmsans-latin-ext-400.woff2` | `wght`: 100–1000 | [DM-Sans-OFL.txt](licenses/DM-Sans-OFL.txt) |
| Manrope | `manrope-latin-400.woff2`, `manrope-latin-ext-400.woff2` | `wght`: 200–800 | [Manrope-OFL.txt](licenses/Manrope-OFL.txt) |
| Cormorant Garamond | `cormorantgaramond-latin-600.woff2`, `cormorantgaramond-latin-ext-600.woff2` | `wght`: 300–700 | [Cormorant-Garamond-OFL.txt](licenses/Cormorant-Garamond-OFL.txt) |

## Avisos dos arquivos distribuídos

Os seguintes avisos foram extraídos dos próprios WOFF2 e são preservados aqui, além de permanecerem nos binários:

```text
Copyright 2014 The DM Sans Project Authors (https://github.com/googlefonts/dm-fonts)
Copyright 2019 The Manrope Project Authors (https://github.com/googlefonts/manrope)
Copyright 2015 The Cormorant Project Authors (github.com/CatharsisFonts/Cormorant)
```

Todos indicam a SIL Open Font License. Os textos completos da versão 1.1 foram obtidos do repositório oficial [google/fonts](https://github.com/google/fonts), no commit `2fe1e8c6b137fb13041a7cfca6fdcd8a910ea4dc`, em 02/11/2026. Esses textos foram conservados sem edição. O aviso do OFL de Manrope nesse upstream usa o ano **2018**, enquanto os binários locais usam **2019**; ambos são preservados com sua origem identificada.

Os links imutáveis e os hashes SHA-256 dos textos estão em [licenses/SOURCES.json](licenses/SOURCES.json). O [FONT-MANIFEST.json](FONT-MANIFEST.json) registra hashes SHA-256 dos seis binários, nomes internos, avisos, URLs de licença e eixos variáveis. A data e a URL do download original dos binários não foram recuperadas; o manifesto documenta os arquivos efetivamente presentes.

## Distribuição

Mantenha os arquivos de licença e os avisos junto às fontes quando redistribuí-las. A licença OFL se aplica às fontes, sem conceder uma licença para o código próprio ou a identidade visual da aplicação. Para condições sobre modificações, nomes reservados e distribuição, consulte os textos integrais e a [FAQ oficial da OFL](https://openfontlicense.org/ofl-faq/).

Ao substituir ou acrescentar fontes, atualize as respectivas licenças, os avisos, a procedência e o manifesto.
