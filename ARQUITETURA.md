# Arquitetura — PEP IA

Visão de uma página: como o sistema está hoje e para onde ele vai. O detalhe função a função
está no [wiki](docs/wiki/README.md); as decisões, em [`docs/decisions/`](docs/decisions/README.md).

## Hoje

```text
Navegador (Next.js :3001)
  │  HTTP/JSON + cookie de sessão (pep_token)
  │  blocos de áudio (multipart, SHA-256)      avisos ao vivo (SSE /:id/events)
  │  WebRTC com a OpenAI Realtime só para a prévia ao vivo (opcional, token efêmero)
  ▼
API Fastify (:3000)                         Worker (embutido na API ou `npm run worker`)
  ├── app.ts       autenticação, CORS, rotas    ├── pg-boss: transcrever bloco, interpretar
  ├── modules/     auth, patients, schedule,    ├── despachante da outbox
  │                forms, consultations,        └── varredura de blocos parados
  │                capture, retention
  ├── platform/    outbox, fila, avisos (LISTEN/NOTIFY)
  ├── services/    IA, transcrição, diarização, formulários, retenção, criptografia
  └── lib/         prisma, auth, agenda, consentimento, feriados
  ▼
Prisma → Postgres 16 (migrações em backend/prisma/migrations; fila no schema pgboss)
Áudio → backend/uploads/audio (blocos em uploads/audio/blocos; criptografado em produção)
```

### Consulta, de ponta a ponta

1. **Agenda** fixa a consulta numa versão publicada do formulário (`ClinicalFormTemplateVersion`).
2. **Início**: participantes e consentimentos (áudio, transcrição/IA, participantes).
3. **Captura**: `useConsultationCapture.ts` corta a gravação em blocos nas pausas (VAD) e
   envia cada um com hash. O servidor confirma só depois do fsync e registra bloco + tarefa na
   mesma transação (outbox). O worker transcreve (`gpt-transcribe`) e anexa os segmentos na
   ordem da gravação. A prévia ao vivo (`gpt-live-transcribe`) só mostra texto parcial. O áudio
   completo segue sendo enviado ao parar, para ouvir depois e para a diarização acústica.
4. **Interpretação incremental**: cada segmento anexado registra a tarefa `consulta-interpretar`
   (no máximo uma em execução e uma na fila por consulta); o botão "Reinterpretar" chama
   `/dynamic-reinterpret`. `runDynamicInterpretation` controla cursor e posse, `extractDynamicFormDelta` chama a IA com
   schema estrito e valida cada candidato (campo, tipo, falante, citação literal, suporte
   lexical, asserção negado/hipotético, classificação de falas não nucleares). `applyAiOutput` grava em
   `ConsultationFieldValue` ou envia para `ConsultationQuarantineItem`.
5. **Revisão final**: diarização (acústica até 26/02/2027, contextual depois), papéis de voz, nova extração só com falas
   identificadas, verificador semântico (mantém, repara ou barra cada valor) e reconciliação
   dos valores de IA que perderam suporte.
6. **Evolução**: `generateDynamicClinicalDocument` gera SOAP, DAP ou BIRP com citação por frase;
   confirmação bloqueada por alerta de risco pendente; correções só por adendo.
7. **Retenção**: prazos por classe documental executados por `retention.service.ts`.

### Princípios

- A IA é assistente: nada entra sem campo permitido, falante autorizado e citação literal.
- Manual vence IA; confirmado não muda sem adendo.
- Dados exclusivos de cada profissional; toda rota filtra pelo dono.
- Compartilhável e restrito são documentos separados em geração, exportação e retenção.

## Para onde vamos

A [proposta do núcleo novo](docs/propostas/2026-11-13-nucleo-prontuario-configuravel.md)
é o destino. Decidimos chegar lá **evoluindo este repositório por fases**
([ADR 0001](docs/decisions/0001-evoluir-por-fases.md)):

| Bloco | Conteúdo |
|---|---|
| 1. Fundação e medição | Documentação atual, conjunto de avaliação (`npm run eval`), registro de execução da IA, camada de fornecedores |
| 2. Precisão da IA | Citações tolerantes, verificador semântico com reparo, asserção (negado/hipotético), contexto enxuto, evolução com citação por frase, nova transcrição com vocabulário |
| 3. Interface | Design system, consulta em três painéis, proveniência por campo, revisão rápida |
| 4. Captura e infraestrutura (feito, [ADR 0004](docs/decisions/0004-captura-e-infraestrutura.md)) | Postgres e migrações, áudio em blocos com VAD, worker com outbox e SSE, nova diarização, backend em módulos |

Estrutura alvo, alcançada aos poucos:

```text
apps/api/src/{bootstrap,modules/*,platform/*}   apps/web/src/{app,features/*,platform/*}
packages/{form-schema,api-contracts}            evals/   docs/{wiki,decisions}
```
