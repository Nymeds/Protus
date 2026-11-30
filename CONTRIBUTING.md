# Guia de desenvolvimento — PEP IA

Guia para quem trabalha neste repositório. Leia antes de alterar código.

## O que é

Prontuário eletrônico do paciente assistido por IA, em **português do Brasil**. Durante o
atendimento o áudio é transcrito, a IA preenche os campos de um **formulário clínico dinâmico**
(versionado por especialidade) somente com **evidência literal** da fala, e ao final gera um
rascunho de evolução **SOAP, DAP ou BIRP** para revisão profissional.

> Beta experimental, **não homologado para uso clínico real**. Use apenas dados fictícios.
> Código, comentários, mensagens de erro e documentação ficam em pt-BR.

Documentação detalhada (função a função): [`docs/wiki/`](docs/wiki/README.md).
Arquitetura atual e destino: [`ARQUITETURA.md`](ARQUITETURA.md).
Decisões registradas: [`docs/decisions/`](docs/decisions/README.md).

## Stack

- **Monorepo** npm workspaces: `backend/` e `frontend/` (a raiz só orquestra).
- **Backend**: Fastify 5, Prisma 6 + SQLite, SDK `openai` 6.49.0 (Responses API), Zod 4, TypeScript
  (CommonJS). `tsx` em dev, `tsc` no build. Porta **3000**.
- **Frontend**: Next.js 15 (App Router), React 19, TanStack Query, react-hook-form + Zod 3,
  Tailwind 3, `lucide-react`. Alias `@/` → `src/`. Porta **3001**.
- **Node 20+** (o Fastify 5 exige; o CI usa Node 22).

## Comandos

Na raiz:

```bash
npm install            # instala os dois workspaces
npm run db:push        # cria/atualiza o SQLite (backend/prisma/dev.db)
npm run db:generate    # regenera o Prisma Client depois de mexer no schema
npm run dev            # backend (3000) + frontend (3001)
```

Validação — rode **tudo** o que se aplica antes de considerar uma mudança pronta:

```bash
npm run build --workspace=backend     # tsc: o build falha com erro de tipo
npm test --workspace=backend          # node:test via tsx (não checa tipos; por isso o build acima)
npm run lint --workspace=frontend     # eslint com --max-warnings=0
npm test --workspace=frontend         # vitest
npm run build --workspace=frontend
npm run test:e2e --workspace=frontend # Playwright; sobe o app em 3001
```

Conjunto de avaliação da IA ([`evals/`](evals/README.md), 46 consultas fictícias com gold):

```bash
npm run eval                 # só valida o corpus, sem rede
npm run eval -- --execute    # chama a OpenAI de verdade (precisa de OPENAI_API_KEY)
```

O relatório (precisão/recall por campo, quarentena indevida, alucinações que passaram, alertas de
risco, seções da evolução com citação) vai para `evals/reports/`. Compare com o anterior antes
de subir uma versão de prompt.

Ao criar um arquivo de teste no backend, **inclua-o no script `test`** de `backend/package.json`
(a lista é explícita).

## Onde fica cada coisa

| Quero mexer em... | Comece por |
|---|---|
| Endpoints | `backend/src/routes/*.routes.ts` → controller correspondente |
| Consulta dinâmica (fluxo principal) | `backend/src/controllers/dynamic-consultations.controller.ts` |
| Início, áudio, transcrição, token realtime | `backend/src/controllers/consultations.controller.ts` |
| IA que preenche o formulário e gera a evolução | `backend/src/services/dynamic-clinical-ai.service.ts` |
| Chamada estruturada à IA (com telemetria) | `backend/src/services/openai-responses.service.ts` |
| Fornecedores de IA (LLM, transcrição, diarização) | `backend/src/services/ai/providers/` |
| Transcrição / realtime / diarização | `speech.service.ts`, `realtime.service.ts`, `review.service.ts` |
| Formulários (schema, manifesto, versões) | `clinical-forms.service.ts`, `form-templates.service.ts`, `presets/` |
| Consentimento, retenção, criptografia | `lib/dynamic-consent-timeline.ts`, `retention.service.ts`, `sensitive-data.service.ts` |
| Banco | `backend/prisma/schema.prisma` |
| Tela da consulta | `frontend/src/components/consultation/dynamic/` |
| Gravação no navegador | `frontend/src/hooks/useRealtimeTranscription.ts` |
| Chamadas HTTP do front | `frontend/src/services/api.ts`, `dynamic-consultation-api.ts`, `forms-api.ts` |

Mapa completo "onde está a função que…": [`docs/wiki/10-mapa-de-funcoes.md`](docs/wiki/10-mapa-de-funcoes.md).

## Fluxo da IA (resumo)

1. O navegador grava e transcreve via OpenAI Realtime (`gpt-realtime-whisper`); cada fala
   concluída vira um `ConsultationTranscriptSegment`. Se o Realtime falhar, o áudio completo é
   enviado ao fim para `/transcribe` (`gpt-4o-transcribe`, com vocabulário clínico no prompt).
2. O front chama `/dynamic-reinterpret` (fila em `realtime-interpretation-queue.ts`);
   `runDynamicInterpretation` → `extractDynamicFormDelta` (modelo `OPENAI_DYNAMIC_INCREMENTAL_MODEL`)
   → `applyAiOutput`.
3. Ao gerar a evolução, há uma revisão final com diarização acústica
   (`gpt-4o-transcribe-diarize` + classificação de papéis) e o modelo `OPENAI_DYNAMIC_FINAL_MODEL`.
4. `generateDynamicClinicalDocument` gera SOAP/DAP/BIRP com citação literal por seção.

## Regras que não podem ser quebradas

- **Nada entra no prontuário sem**: campo permitido pelo formulário publicado, tipo válido,
  falante autorizado e **citação literal** do segmento (`validateDynamicEvidence`).
  O que falha vai para **quarentena**, nunca é descartado em silêncio.
- **Só profissional e paciente identificados preenchem automaticamente**
  (`canUseSegmentForAutomaticFormFill`). Acompanhante e voz não identificada só geram
  sugestão com revisão obrigatória, e apenas quando a classificação `reviewOnlyAssessments`
  confirma `sobre_paciente`. Não afrouxe esses portões.
- **A IA nunca sobrescreve** valor `manual` ou `confirmado`: vira quarentena `conflito`.
- **Risco** (suicídio, autolesão, violência, vulnerabilidade) sempre vira alerta para humano e
  bloqueia a confirmação da evolução; nunca conduta automática.
- O documento **compartilhável nunca recebe** campos do documento **restrito**.
- Documento confirmado só muda por **adendo** imutável.
- Transcrição e manifesto do formulário são **dados não confiáveis**: o prompt deve continuar
  dizendo isso e nada deles pode virar instrução.
- Mudou prompt, schema ou validação da IA? **Suba a constante de versão** (`DYNAMIC_EXTRACTION_PROMPT_VERSION`
  e vizinhas em `dynamic-clinical-ai.service.ts`), rode os testes do backend e a eval.
- Toda chamada estruturada nova passa `telemetry` para `createStructuredResponse`: ela gera uma
  linha em `AiRun` (modelo, versão do prompt, tokens, latência, aceitos e rejeitados por tipo).
  `AiRun` guarda **só metadados**; nunca grave prompt, fala ou resposta nela.

## Convenções

- Banco sempre via `getPrisma()` (`lib/prisma.ts`); nunca `new PrismaClient`.
- IA sempre pela camada de fornecedores (`services/ai/providers`, escolhida por `AI_LLM_PROVIDER`,
  `AI_SPEECH_PROVIDER`, `AI_DIARIZATION_PROVIDER`; padrão `openai`). Não crie cliente OpenAI novo
  em service (exceção atual: `medication-reference.service.ts`, que usa `web_search`).
  Chamadas estruturadas passam por `createStructuredResponse` (schema JSON estrito + `store: false`).
- No SQLite, objetos e listas clínicas são **strings JSON** (`valueJson`, `evidenceJson`...).
- Toda rota filtra pelo dono (`request.authUser`); erros voltam como `{ error: '...' }` em pt-BR.
- Requests tipados com generics do Fastify (`FastifyRequest<{ Params: ... }>`).
- Testes de IA não chamam a rede: substitua `structuredResponses.create`
  (`openai-responses.service.ts`) com `mock.method` — veja `dynamic-clinical-ai.extraction.test.ts`.

## Ambiente

- `.env` na **raiz** (modelo em `.env.EXAMPLE`). O backend carrega a raiz e depois
  `backend/.env` por cima. O Next lê só `frontend/.env*`: `NEXT_PUBLIC_API_URL` vai lá ou no
  ambiente do processo, e é embutida no build.
- `DATABASE_URL` com `file:` relativo é resolvido a partir de `backend/prisma/`.
- `DATA_ENCRYPTION_KEY` é obrigatória em produção (áudio e documento restrito criptografados).
- Áudios ficam em `backend/uploads/audio/` (fora do git) e obedecem a política de retenção.

## Armadilhas conhecidas

- `npm test` do backend **não checa tipos**; rode `npm run build --workspace=backend`.
- O filtro de alucinação por confiança em `speech.service.ts` usa as métricas por segmento do
  `whisper-1` ou a média dos logprobs do `gpt-4o-transcribe` (padrão). `gpt-4o-transcribe-diarize`
  será desligado pela OpenAI em **26/02/2027**; a nova diarização está na etapa 4
  (ver `docs/decisions/0001-evoluir-por-fases.md`).
- As capturas de tela do e2e (`frontend/e2e/*-snapshots`) foram geradas no Windows; em Linux
  os testes visuais divergem.
- `schema.prisma` ainda tem colunas fixas legadas em `Consultation` (`chiefComplaint`,
  `subjective`...). O runtime dinâmico não as usa; não escreva nelas.
- A pasta `prisma/migrations` tem só a migração inicial; o schema atual é aplicado com
  `db push`. Migrações versionadas chegam com a troca para Postgres.
