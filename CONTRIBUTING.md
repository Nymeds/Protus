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
- **Backend**: Fastify 5, Prisma 6 (SQLite no dev, Postgres 16 com `prisma migrate` no prod), pg-boss no prod (fila com outbox),
  SDK `openai` 6.49.0 (Responses API), Zod 4, TypeScript (CommonJS). `tsx` em dev, `tsc` no build.
  Porta **3000**. Código em `src/modules/<módulo>` (rotas e controllers por assunto) e
  `src/platform/` (outbox, fila, avisos ao vivo); `services/` e `lib/` seguem compartilhados.
- **Frontend**: Next.js 15 (App Router), React 19, TanStack Query, react-hook-form + Zod 3,
  Tailwind 3, `lucide-react`. Alias `@/` → `src/`. Porta **3001**.
- **Node 20+** (o Fastify 5 exige; o CI usa Node 22).

## Comandos

Na raiz:

```bash
npm install            # instala os dois workspaces
npm run dev            # dev: prepara o SQLite (Prisma Client, db push, seed) e sobe tudo
npm run ambiente:prod  # prod: Docker + Postgres + migrações + seed (scripts/bootstrap.sh, Linux)
npm run db:migrate     # mudou o schema? gera a migração do prod (precisa de Postgres; nunca edite uma já aplicada)
npm run db:generate    # regenera o Prisma Client depois de mexer no schema
npm run dev            # backend (3000, com worker embutido) + frontend (3001)
```

Validação — rode **tudo** o que se aplica antes de considerar uma mudança pronta:

```bash
npm run build --workspace=backend     # tsc: o build falha com erro de tipo
npm test --workspace=backend          # node:test via tsx (não checa tipos; por isso o build acima)
npm run test:integracao:dev --workspace=backend  # integração no SQLite (dev), sem Docker
npm run test:integracao --workspace=backend      # integração no Postgres (banco pep_test); precisa de Docker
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
| Endpoints | `backend/src/modules/<módulo>/*.routes.ts` → controller do mesmo módulo |
| Consulta dinâmica (fluxo principal) | `backend/src/modules/consultations/dynamic-consultations.controller.ts` |
| Início, áudio completo, token da prévia ao vivo | `backend/src/modules/consultations/consultations.controller.ts` |
| Interpretação incremental (rota e worker) | `modules/consultations/interpretation.ts`, `interpretation.job.ts` |
| Blocos de áudio, ordem da transcrição, SSE | `backend/src/modules/capture/` |
| Outbox, fila (pg-boss), avisos ao vivo | `backend/src/platform/` |
| IA que preenche o formulário e gera a evolução | `backend/src/services/dynamic-clinical-ai.service.ts` |
| Chamada estruturada à IA (com telemetria) | `backend/src/services/openai-responses.service.ts` |
| Fornecedores de IA (LLM, transcrição, diarização) | `backend/src/services/ai/providers/` |
| Transcrição / realtime / diarização | `speech.service.ts`, `realtime.service.ts`, `review.service.ts` |
| Formulários (schema, manifesto, versões) | `clinical-forms.service.ts`, `form-templates.service.ts`, `presets/` |
| Consentimento, retenção, criptografia | `lib/dynamic-consent-timeline.ts`, `retention.service.ts`, `sensitive-data.service.ts` |
| Banco | `backend/prisma/schema.prisma` |
| Tela da consulta | `frontend/src/components/consultation/dynamic/` |
| Gravação no navegador (blocos + VAD) | `frontend/src/hooks/useConsultationCapture.ts`, `src/lib/vad.ts`, `src/lib/audio-block-queue.ts` |
| Avisos ao vivo no navegador | `frontend/src/hooks/useConsultationEvents.ts` |
| Chamadas HTTP do front | `frontend/src/services/api.ts`, `dynamic-consultation-api.ts`, `forms-api.ts` |

Mapa completo "onde está a função que…": [`docs/wiki/10-mapa-de-funcoes.md`](docs/wiki/10-mapa-de-funcoes.md).

## Fluxo da IA (resumo)

1. O navegador corta a gravação em blocos nas pausas (VAD) e envia cada bloco com SHA-256 para
   `POST /:id/audio-blocks`. O servidor grava com fsync e registra o bloco e a tarefa de
   transcrição na mesma transação (outbox). A prévia ao vivo (`gpt-live-transcribe`) é opcional
   e só mostra texto parcial; nunca vira prontuário.
2. O worker transcreve cada bloco (`gpt-transcribe`, vocabulário clínico) e anexa os segmentos
   **na ordem da gravação**; cada segmento registra a tarefa de interpretação
   (`runDynamicInterpretation` → `extractDynamicFormDelta` → `applyAiOutput`). A tela recebe
   avisos por SSE (`/:id/events`) e busca o estado atualizado.
3. Ao gerar a evolução, há uma revisão final com diarização (acústica `gpt-4o-transcribe-diarize`
   até 26/02/2027; depois, contextual pelo texto) e o modelo `OPENAI_DYNAMIC_FINAL_MODEL`.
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
- Objetos e listas clínicas seguem como **strings JSON** (`valueJson`, `evidenceJson`...),
  herança do SQLite; migrar para `jsonb` é uma mudança futura, por migração.
- Efeito colateral que precisa acontecer depois de uma gravação (transcrever, interpretar,
  notificar) entra como `addOutboxEvent` **na mesma transação** e vira tarefa idempotente do
  worker. Payload de tarefa e de aviso SSE leva só ids e números, nunca conteúdo clínico.
- Toda rota filtra pelo dono (`request.authUser`); erros voltam como `{ error: '...' }` em pt-BR.
- Requests tipados com generics do Fastify (`FastifyRequest<{ Params: ... }>`).
- Testes de IA não chamam a rede: substitua `structuredResponses.create`
  (`openai-responses.service.ts`) com `mock.method` — veja `dynamic-clinical-ai.extraction.test.ts`.

## Ambiente

- `.env` na **raiz** (modelo em `.env.EXAMPLE`). O backend carrega a raiz e depois
  `backend/.env` por cima. O Next lê só `frontend/.env*`: `NEXT_PUBLIC_API_URL` vai lá ou no
  ambiente do processo, e é embutida no build.
- `DATABASE_URL` escolhe o ambiente: `file:./dev.db` (dev, SQLite, padrão) ou `postgresql://...`
  (prod). Código que usa SQL específico do Postgres (`FOR UPDATE`, `pg_notify`) precisa de um
  caminho para o SQLite (`isSqliteDatabase()`); o resto do acesso passa pelo Prisma e vale nos dois.
- No dev, o Prisma usa `backend/prisma/sqlite/schema.prisma`, cópia gerada pelo `prisma.config.ts`
  (fora do git). Edite sempre `backend/prisma/schema.prisma`.
- Trocou de ambiente? O Prisma Client precisa ser gerado de novo; `npm run dev` faz isso, mas
  no Windows feche o backend antes (o arquivo do motor do Prisma fica travado em uso).
- `DATA_ENCRYPTION_KEY` é obrigatória em produção (áudio e documento restrito criptografados).
- Áudios ficam em `backend/uploads/audio/` (blocos em `uploads/audio/blocos/`, fora do git) e
  obedecem a política de retenção.

## Armadilhas conhecidas

- `npm test` do backend **não checa tipos**; rode `npm run build --workspace=backend`.
- A OpenAI desliga `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` e
  `gpt-4o-transcribe-diarize` em **26/02/2027**. Os padrões já são `gpt-transcribe` (arquivo) e
  `gpt-live-transcribe` (prévia ao vivo). Nenhum dos dois separa falantes: a diarização padrão
  passa sozinha para a contextual nessa data (ver `docs/decisions/0004-captura-e-infraestrutura.md`).
- O filtro de alucinação por confiança em `speech.service.ts` só tem métricas com `whisper-1` e
  `gpt-4o-transcribe` (logprobs). Com `gpt-transcribe` sobra a lista de frases típicas de
  alucinação; a eval de transcrição (`npm run eval:transcricao`) mede o efeito.
- As capturas de tela do e2e (`frontend/e2e/*-snapshots`) foram geradas no Windows; em Linux
  os testes visuais divergem.
- `schema.prisma` ainda tem colunas fixas legadas em `Consultation` (`chiefComplaint`,
  `subjective`...). O runtime dinâmico não as usa; não escreva nelas.
- Migrações ficam em `backend/prisma/migrations` (Postgres). Mudou o schema: `npm run db:migrate`
  com um nome descritivo; nunca edite uma migração já aplicada.
- O worker roda embutido na API por padrão. Com `JOBS_WORKER=desligado`, blocos de áudio são
  guardados, mas ninguém os transcreve: a tela avisa que há trechos pendentes.
