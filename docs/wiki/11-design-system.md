# 11 — Design system

[← Voltar ao índice](README.md)

Um só vocabulário visual para todas as telas: azul-bebê como cor de marca, menu lateral
azul-marinho, superfícies claras levemente quentes e estados com significado fixo. Sem gradientes, brilhos ou ícones de
"mágica": a ajuda da IA aparece como **origem e estado** do dado, não como decoração.

## Onde está

| Arquivo | O que define |
|---------|--------------|
| [globals.css](../../frontend/src/app/globals.css) | Variáveis CSS (tokens) e classes base (`form-input`, `btn-*`, `card`, `eyebrow`) |
| [tailwind.config.ts](../../frontend/tailwind.config.ts) | Nomes Tailwind dos tokens (`bg-canvas`, `text-ink-muted`, `border-line`, `bg-state-warn-soft`…) |
| [layout.tsx](../../frontend/src/app/layout.tsx) | Fontes IBM Plex Sans (`--font-sans`) e IBM Plex Mono (`--font-mono`) |
| [components/ui/](../../frontend/src/components/ui/) | Componentes base: `Button`, `Badge`/`CountBadge`, `Kbd`, `Panel`/`PanelHeader`/`PanelBody`/`PanelEmpty`, `AsyncState`, `FeedbackProvider` |

## Tokens

Os tokens são variáveis CSS em canais RGB, então aceitam opacidade (`bg-ink/40`).

A escala `slate` do Tailwind foi redefinida como cinza levemente quente, e `white` como
`#fffefb`, para que telas antigas acompanhem a paleta sem trocar classe por classe.
Contraste conferido em WCAG AA: `ink-muted` tem pelo menos 4.8:1 em todas as superfícies e
o texto branco sobre `primary-600` tem 5.3:1.

Componentes de acabamento em `frontend/src/components/ui`:

- **StatCard** — número em destaque com faixa de cor no topo e ícone em círculo (`IconChip`).
- **SectionCard** — cartão de seção com cabeçalho tingido, ícone colorido e ação à direita.
- **Panel `variant="card"`** — painéis da consulta como cartões flutuantes sobre o fundo
  quente; só os campos ficam brancos.

O prontuário da consulta e a prévia do editor de formulários usam o mesmo componente,
`DynamicRecordForm`; mudanças visuais no prontuário valem para os dois.

| Grupo | Classes | Uso |
|-------|---------|-----|
| Superfícies | `canvas`, `surface`, `surface-subtle`, `surface-sunken` | Fundo da área de trabalho, painéis, linhas alternadas, controles segmentados |
| Linhas | `line`, `line-strong` | Divisórias e bordas de controles |
| Texto | `ink`, `ink-secondary`, `ink-muted`, `ink-inverse` | Conteúdo, rótulos, metadados |
| Menu | `sidebar`, `sidebar-raised`, `sidebar-ink`, `sidebar-muted` | Navegação lateral escura |
| Marca | `primary-50…950` | Tons claros (50–300) em fundos, seleção e destaques; 600+ em botões, links e foco, onde o texto pede contraste AA |
| Estados | `state-{info,warn,danger,ok,restricted}` + `-soft` + `-line` | Ver tabela abaixo |

### Significado dos estados

| Estado | Quando |
|--------|--------|
| `info` | Sugestão vinda da conversa aguardando revisão |
| `warn` | Revisão obrigatória, hipótese, pendência que bloqueia |
| `danger` | Quarentena (não sustentado pela fala, negação perdida), alerta de risco, erro |
| `ok` | Confirmado pelo profissional, salvo |
| `restricted` | Registro clínico restrito e adendos |

A cor sempre acompanha um texto (`Badge` com rótulo); nunca é o único sinal.

## Tipografia e medidas

- IBM Plex Sans para interface; IBM Plex Mono só para horários, contadores e teclas.
- Escala: `text-2xs` (11 px) metadados, `text-xs` (12 px) rótulos de painel, `text-[13px]` itens de lista
  e rótulos de campo, `text-sm` (14 px) valores e campos, `text-[15px]` títulos de página.
- Raios: `rounded-control` (6 px) em controles, `rounded-panel` (8 px) em painéis e cartões.
- Sombras: `shadow-panel` (quase imperceptível) e `shadow-overlay` (diálogos e menus).
- Controles com 32–36 px de altura (`Button` `sm`/`md`, `form-input min-h-9`). Densidade de ferramenta
  de trabalho, sem margens decorativas.

## Componentes base

- **Button** — `variant`: `primary`, `secondary`, `danger`, `ghost`; `size`: `xs`, `sm`, `md`, `icon`, `icon-sm`.
- **Badge** — `tone`: `neutral`, `accent`, `info`, `warn`, `danger`, `ok`, `restricted`. `CountBadge` para números em abas.
- **Kbd** — tecla de atalho.
- **Panel** — coluna com `PanelHeader` (título em `eyebrow`, metadados e ações) e `PanelBody` rolável.

## Regras práticas

1. Em código novo use os tokens semânticos, não `slate-*`/`blue-*` soltos.
2. Um botão `primary` por área. Ações secundárias em `secondary` ou `ghost`.
3. Origem da IA = estado + trecho da fala. Não use ícones de brilho/varinha nem gradiente para indicar IA.
4. Respeite `prefers-reduced-motion` (já tratado em `globals.css`).

## Próximo

→ [Índice](README.md)
