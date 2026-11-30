# 0002 — Precisão da IA: citação tolerante, asserção e verificador

- **Status:** aceita
- **Data:** 30/11/2026
- **Referências:** [ADR 0001](0001-evoluir-por-fases.md), [pipeline da IA](../wiki/04-pipeline-ia.md)

## Contexto

A etapa 1 deixou a IA medida (`npm run eval`). Os erros mais caros que sobraram eram de três
tipos: evidência boa descartada porque o modelo citou com uma vírgula ou um acento diferente;
fato com o sentido trocado ("nega febre" virando "febre", "suspeita de" virando diagnóstico); e
valor que diz um pouco mais do que a fala (intensidade, dose, tempo). Além disso, cada chamada
mandava o manifesto inteiro, com as mesmas regras repetidas em todos os campos.

## Decisão

1. **Citação tolerante, evidência literal.** O servidor procura a citação do modelo no segmento
   com casamento aproximado (acento, pontuação, reticências, pequenas trocas) e grava sempre o
   trecho real do segmento. Negação e números nunca podem mudar no casamento.
2. **Asserção por valor.** Cada valor declara `afirmado`, `negado` ou `hipotetico`, e um detector
   determinístico (estilo NegEx, pt-BR) confere contra a frase de origem. Negação perdida vai para
   quarentena; hipótese registrada como fato vai para revisão obrigatória.
3. **Verificador semântico com reparo** na revisão final (configurável). Falha do verificador
   nunca libera valor: tudo vai para revisão obrigatória.
4. **Contexto enxuto**: regras comuns uma vez só, valores vazios fora, referências curtas de
   segmento.
5. **Evolução com citação por frase**: frase sem sustentação é retirada com aviso, em vez de
   derrubar a evolução inteira.
6. **Transcrição**: padrão `gpt-4o-transcribe` (o `whisper-1` sai em 26/02/2027), vocabulário
   clínico no prompt (arquivo e Realtime), filtro de confiança por logprobs e WER no conjunto de
   avaliação.

## Consequências

- Versões de prompt sobem: `extracao-dinamica-v3`, `topicos-conversa-v2`, `evolucao-clinica-v2`,
  `verificador-semantico-v1`. Compare relatórios de eval antes e depois.
- A revisão final faz uma chamada a mais quando há valores aceitos (custo e latência extras,
  medidos no relatório da eval). `AI_SEMANTIC_VERIFIER=desligado` volta ao comportamento anterior.
- Mais itens podem chegar à central de revisão com motivo explícito (hipótese, valor reparado).
  O detector de asserção é conservador: na dúvida, não acusa.
- Evoluções geradas guardam `sections[].sentences[]`; a interface pode mostrar a origem de cada
  frase (etapa 3).
