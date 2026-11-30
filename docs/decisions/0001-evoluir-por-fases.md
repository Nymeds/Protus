# 0001 — Evoluir o repositório por fases até o núcleo novo

- **Status:** aceita
- **Data:** 29/11/2026
- **Referências:** [proposta do núcleo novo](../propostas/2026-11-13-nucleo-prontuario-configuravel.md)

## Contexto

A proposta de 13/11/2026 descreve o destino: monólito modular (API e worker no mesmo código),
outbox e tarefas idempotentes, propostas e decisões como registros, cobertura por intervalos,
conceitos clínicos e histórico longitudinal, cofre local e acesso técnico auditado.

O beta atual já tem as partes mais caras de refazer: governança da IA (evidência literal,
falante autorizado, quarentena, risco), motor de formulários versionados, consentimento,
retenção e criptografia. Também tem pontos fracos: dois controllers e um service com milhares
de linhas, interpretação disparada pelo navegador, SQLite com `db push`, nenhum placar de
assertividade da IA e modelos de transcrição que a OpenAI desliga em 26/02/2027
(`whisper-1`, `gpt-4o-transcribe-diarize`).

## Decisão

Adotar a proposta como destino e chegar lá **evoluindo este repositório por entregas
verticais**, sem reescrita paralela. Cada entrega deixa o app funcionando e é medida pelo
conjunto de avaliação.

Ordem:

1. **Fundação e medição** — documentação atual, limpeza, conjunto de avaliação
   (`npm run eval`), registro de execução da IA, camada de fornecedores.
2. **Precisão da IA** — citações tolerantes, verificador semântico com reparo, asserção por
   valor, contexto enxuto, evolução com citação por frase, transcrição com vocabulário.
3. **Interface** — design system, consulta em três painéis, proveniência por campo, revisão
   rápida por teclado.
4. **Captura e infraestrutura** — Postgres e migrações, áudio em blocos com VAD, worker com
   outbox e SSE, nova diarização (antes de 26/02/2027), backend em módulos.
5. Depois: conceitos clínicos e histórico longitudinal; por último, cofre offline e acesso
   técnico, que dependem de decisões de produto ainda abertas.

Escolhas técnicas propostas para quando cada bloco chegar: Postgres 16 + `prisma migrate`,
pg-boss com tabela de outbox, Server-Sent Events, armazenamento S3-compatível (MinIO em dev),
criptografia em envelope com KMS, adaptadores `LlmProvider` / `SpeechProvider` /
`DiarizationProvider`, OpenTelemetry sem conteúdo clínico nos logs.

## Consequências

- Os invariantes atuais de governança da IA continuam valendo em todas as fases.
- A estrutura `apps/`, `packages/`, `modules/` aparece aos poucos; até lá vale a estrutura
  atual descrita no `CONTRIBUTING.md`.
- Os dados de `dev.db` são tratados como fictícios e não serão migrados para Postgres
  (seed recria o necessário), salvo decisão contrária.
