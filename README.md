# My Checklist

Aplicação local-first, mobile-first e instalável como PWA. Os dados ficam no dispositivo via `localStorage` nesta primeira versão, com exportação/importação JSON.

## Arquitetura
A implementação usa HTML/CSS/JavaScript sem framework para reduzir dependências e facilitar hospedagem estática. A árvore recursiva usa nós com `children`, cada checkbox é independente e a persistência é versionada pela chave `my-checklist-v1`. O service worker aplica cache offline.

## Pesquisa de referências
Foram considerados Matryoshka, TodoTree, Punchlist App e Daily Tracking Todo. A decisão foi reaproveitar os conceitos de árvore recursiva e armazenamento local, sem copiar código, pois a primeira entrega prioriza uma base pequena e auditável. Antes de publicar, confirme as licenças dos componentes adicionais escolhidos.

## Uso local
`npm install && npm run dev` ou `npm run build`. A instalação PWA requer servir por HTTPS ou localhost.
