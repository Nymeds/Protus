# 0003 — Interface da consulta: três painéis, origem por campo e revisão pelo teclado

- **Status:** aceita
- **Data:** 30/11/2026
- **Referências:** [ADR 0001](0001-evoluir-por-fases.md), [ADR 0002](0002-precisao-da-ia.md), [design system](../wiki/11-design-system.md), [frontend](../wiki/08-frontend.md)

## Contexto

A etapa 2 passou a produzir, para cada valor sugerido, a citação literal, a asserção
(afirmado/negado/hipotético), o resultado do verificador e o motivo de revisão. A tela antiga
escondia isso atrás de um selo "IA" por campo, a transcrição ficava numa barra inferior de três
linhas e a revisão era uma lista separada do formulário, sem atalhos. Cada tela usava cores
soltas (`slate`, `blue`, `violet`), sem significado fixo.

## Decisão

1. **Design system único** com tokens semânticos (superfície, linha, texto, menu escuro e
   estados `info`/`warn`/`danger`/`ok`/`restricted`), IBM Plex Sans e Mono, e componentes base
   (`Button`, `Badge`, `Kbd`, `Panel`). Sem gradientes nem ícones de "mágica": a IA aparece como
   origem e estado do dado.
2. **Consulta em três painéis**: transcrição (com gravação), formulário e painel clínico com a
   fila de revisão. Abaixo de 1280 px a transcrição vira aba do painel; abaixo de 768 px os
   painéis se alternam.
3. **Origem visível em cada campo**: estado de revisão, asserção, verificação, primeiro trecho
   citado com falante e horário, e itens de quarentena ligados ao campo. Selecionar um item
   leva o formulário ao campo e destaca a fala na transcrição.
4. **Revisão rápida pelo teclado**: `J`/`K`, `A`, `E`, `R`, `Esc`, `?`. A fila ordena risco,
   quarentena, revisão obrigatória e demais sugestões.
5. O runtime passa a expor `assertion`, `verification` e `reviewReason` por valor sugerido.

## Consequências

- Rejeitar uma sugestão limpa o campo como ação do profissional (fica no histórico com motivo);
  campos obrigatórios não podem ser limpos, então `R` leva à edição.
- Valores aceitos sem alteração continuam mostrando a fala de origem (lida do histórico).
- Snapshots visuais do e2e (`responsive-shell`) precisam ser regenerados com
  `npm run test:e2e:update` por causa das novas cores.
- Telas fora da consulta herdam os tokens pelas classes base e pelo menu; a troca das cores
  soltas restantes por tokens pode ser feita aos poucos.
