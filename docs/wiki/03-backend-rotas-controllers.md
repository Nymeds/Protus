# 03 — Backend: rotas e controllers

[← Voltar ao índice](README.md)

Tudo em `/api/*` é autenticado no `onRequest` de [app.ts:27](../../backend/src/app.ts#L27),
exceto `GET /health`, `POST /api/auth/login` e `POST /api/auth/register`
([app.ts:19](../../backend/src/app.ts)). O hook valida o JWT do cookie `pep_token`,
consulta o usuário e injeta `request.authUser`. Prefixos registrados em [app.ts:27](../../backend/src/app.ts#L27).

## Bootstrap

| Arquivo | Papel |
|---------|-------|
| [server.ts](../../backend/src/server.ts) | `buildServer()`, lê `PORT`, `listen` em `0.0.0.0`; liga a escuta de avisos (SSE) e, com `JOBS_WORKER=embutido` (padrão), o worker. |
| [worker.ts](../../backend/src/worker.ts) | Worker separado (`npm run worker`): fila pg-boss, despachante da outbox, varredura de blocos. |
| [platform/runtime.ts](../../backend/src/platform/runtime.ts) | `startApiBackground` / `startWorkerBackground`: o que cada processo liga. |
| [app.ts](../../backend/src/app.ts) | Monta o Fastify: CORS, multipart (100 MB), parser JSON tolerante a corpo vazio, auth global, error handler, registro de rotas. |
| [types/fastify.d.ts](../../backend/src/types/fastify.d.ts) | Estende `FastifyRequest` com `authUser`. |

> **Corpo vazio em POST:** o parser em [app.ts:27](../../backend/src/app.ts#L27) aceita `{}` quando
> não há body — não quebre esse contrato (`/finalize`, `/reinterpret` etc.).

---

## Auth — `/api/auth` · [auth.routes.ts](../../backend/src/modules/auth/auth.routes.ts)

| Método | Rota | Controller |
|--------|------|-----------|
| POST | `/register` | `registerUser` ([auth.controller.ts:42](../../backend/src/modules/auth/auth.controller.ts#L42)) — cria usuário, semeia especialidades e formulários-base |
| POST | `/login` | `loginUser` ([:107](../../backend/src/modules/auth/auth.controller.ts#L107)) |
| GET | `/me` | `getCurrentUser` ([:143](../../backend/src/modules/auth/auth.controller.ts#L143)) |
| POST | `/logout` | `logoutUser` ([:151](../../backend/src/modules/auth/auth.controller.ts#L151)) |

Hash/JWT/cookie em [lib/auth.ts](../../backend/src/lib/auth.ts) — ver [09 — Segurança](09-seguranca-consentimento-retencao.md).

---

## Consultations — `/api/consultations` · [consultations.routes.ts](../../backend/src/modules/consultations/consultations.routes.ts)

As rotas misturam **dois controllers**: o legado `consultations.controller.ts` (ciclo de vida
de gravação/áudio) e o atual `dynamic-consultations.controller.ts` (formulário, IA, documentos).

### Ciclo de gravação · [consultations.controller.ts](../../backend/src/modules/consultations/consultations.controller.ts)

| Método | Rota | Controller | Função |
|--------|------|-----------|--------|
| GET | `/:id` | `getConsultation` ([:159](../../backend/src/modules/consultations/consultations.controller.ts#L159)) | Dados básicos da consulta |
| POST | `/:id/start` | `startConsultation` ([:59](../../backend/src/modules/consultations/consultations.controller.ts#L59)) | `em_espera` → `em_consulta` |
| POST | `/:id/realtime-token` | `createRealtimeToken` ([:173](../../backend/src/modules/consultations/consultations.controller.ts#L173)) | Segredo efêmero da prévia ao vivo (409 `REALTIME_PREVIEW_DISABLED` se desligada) |
| POST | `/:id/audio` | `saveAudio` ([:198](../../backend/src/modules/consultations/consultations.controller.ts#L198)) | Salva o áudio (cripto em repouso) |
| GET | `/:id/audio-file` | `streamAudio` ([:283](../../backend/src/modules/consultations/consultations.controller.ts#L283)) | Reprodução para auditoria |

### Captura em blocos e avisos ao vivo · [capture.routes.ts](../../backend/src/modules/capture/capture.routes.ts)

Registradas com o mesmo prefixo `/api/consultations`.

| Método | Rota | Controller | Função |
|--------|------|-----------|--------|
| POST | `/:id/audio-blocks` | `uploadAudioBlock` ([capture.controller.ts:32](../../backend/src/modules/capture/capture.controller.ts#L32)) | Bloco da gravação (multipart: `captureSessionId`, `sessionStartedAt`, `sequence`, `startOffsetMs`, `durationMs`, `sha256`, arquivo). 201 após fsync; 200 se reenvio idêntico; 409 se a posição já tem outro áudio; 422 se o hash não confere |
| GET | `/:id/capture` | `getCaptureStatus` ([:74](../../backend/src/modules/capture/capture.controller.ts#L74)) | Contagem de blocos, pendentes, falhas e atrasados (sem conteúdo) |
| GET | `/:id/events` | `streamConsultationEvents` ([:87](../../backend/src/modules/capture/capture.controller.ts#L87)) | Server-Sent Events: `bloco.*`, `segmentos.novos`, `interpretacao.*`. Só ids e números |

### Formulário dinâmico, IA e documentos · [dynamic-consultations.controller.ts](../../backend/src/modules/consultations/dynamic-consultations.controller.ts)

| Método | Rota | Controller | Função |
|--------|------|-----------|--------|
| GET | `/:id/runtime` | `getDynamicRuntime` ([:469](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L469)) | Monta todo o estado do runtime |
| PATCH | `/:id/dynamic-fields` | `updateDynamicFields` ([:618](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L618)) | Edição manual (revisão otimista) |
| POST | `/:id/form-version` | `changeDynamicFormVersion` ([:673](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L673)) | Troca/preview de versão antes de iniciar |
| POST/PATCH | `/:id/participants[/:participantId]` | `upsertDynamicParticipant` ([:953](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L953)) | Cadastra/edita participante e voz |
| POST | `/:id/consents` | `recordDynamicConsent` ([:1097](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1097)) | Registra consentimento (imutável) |
| POST | `/:id/dynamic-reinterpret` | `reinterpretDynamicConsultation` ([:1209](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1209)) | **IA preenche o formulário** |
| GET | `/:id/topics` | `getDynamicConversationTopics` ([:1244](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1244)) | Tópicos com evidência |
| POST | `/:id/generated-documents` | `generateDynamicDocument` ([:1287](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1287)) | Gera rascunho SOAP/DAP/BIRP |
| PATCH | `/:id/generated-documents/:docId/confirm` | `confirmDynamicDocument` ([:1529](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1529)) | Confirma/finaliza/adenda |
| PATCH | `/:id/quarantine/:itemId` | `resolveDynamicQuarantine` ([:1709](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1709)) | Descarta ou restaura item |
| POST | `/:id/versions` | `createDynamicTranscriptVersion` ([:1825](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1825)) | Corrige transcrição (nova versão) |
| GET | `/:id/versions` | `listDynamicTranscriptVersions` ([:1970](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1970)) | Histórico de versões |
| POST | `/:id/medication-reference` | `getMedicationReference` ([:1759](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1759)) | Consulta bula/Anvisa |
| PATCH | `/:id/medication-reference/:refId` | `reviewMedicationReference` ([:1793](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1793)) | Aceita/descarta referência |
| GET | `/:id/export/:kind` | `exportDynamicDocument` ([:1993](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1993)) | Exporta 1 documento |

**Funções internas-chave** deste controller (não são rotas, mas fazem o trabalho pesado):

| Função | Linha | Papel |
|--------|-------|-------|
| `findOwnedConsultation` | [:80](../../backend/src/modules/consultations/consultation-context.ts#L80) | Carrega a consulta do dono com todos os `include` |
| `runtimePayload` | [:322](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L322) | Serializa o estado (descriptografa restrito, monta histórico de campo) |
| `runDynamicInterpretation` | [:409](../../backend/src/modules/consultations/interpretation.ts#L409) | Orquestra a IA: cursor, lease, contexto, persistência |
| `applyAiOutput` | [:251](../../backend/src/modules/consultations/interpretation.ts#L251) | Grava updates da IA ou manda para quarentena |
| `applyManualChanges` | [:509](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L509) | Grava edição manual + evento imutável |
| `invalidateAiDerivedContent` | [:881](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L881) | Invalida IA após revogar consentimento / remapear voz |
| `transcriptSegmentsFromStored` | [:31](../../backend/src/modules/consultations/interpretation.ts#L31) | Segmentos ao vivo (antes da diarização) |
| `transcriptSegmentsFromTurns` | [:148](../../backend/src/modules/consultations/interpretation.ts#L148) | Segmentos após diarização (com autorização por voz) |
| `ensureDynamicDocuments` | [:240](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L240) | Cria os dois documentos com prazo de retenção |
| `ensureCoreParticipants` | [:184](../../backend/src/modules/consultations/consultation-context.ts#L184) | Garante profissional + paciente |
| `assertDynamicRecordingConsent` | [:156](../../backend/src/modules/consultations/consultation-context.ts#L156) | Bloqueia gravação sem consentimento |
| `assertDynamicFinalizationReady` | [:94](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L94) | Bloqueia confirmação com quarentena crítica |

---

## Form templates — `/api/form-templates` · [form-templates.routes.ts](../../backend/src/modules/forms/form-templates.routes.ts)

| Método | Rota | Controller |
|--------|------|-----------|
| GET | `/` | `listFormTemplates` ([form-templates.controller.ts:59](../../backend/src/modules/forms/form-templates.controller.ts#L59)) |
| POST | `/` | `createFormTemplate` ([:78](../../backend/src/modules/forms/form-templates.controller.ts#L78)) |
| GET | `/:id` | `getFormTemplate` ([:107](../../backend/src/modules/forms/form-templates.controller.ts#L107)) |
| PATCH | `/:id` | `updateFormTemplate` ([:116](../../backend/src/modules/forms/form-templates.controller.ts#L116)) |
| POST | `/:id/publish` | `publishFormTemplate` ([:164](../../backend/src/modules/forms/form-templates.controller.ts#L164)) |
| POST | `/:id/copy` | `copyFormTemplate` ([:183](../../backend/src/modules/forms/form-templates.controller.ts#L183)) |
| POST | `/:id/default` | `setDefaultFormTemplate` ([:203](../../backend/src/modules/forms/form-templates.controller.ts#L203)) |
| POST / DELETE | `/:id/archive` · `/:id` | `archiveFormTemplate` ([:218](../../backend/src/modules/forms/form-templates.controller.ts#L218)) |
| GET | `/:id/versions` | `listFormTemplateVersions` ([:233](../../backend/src/modules/forms/form-templates.controller.ts#L233)) |

Regra de negócio no service `form-templates.service.ts` — ver [05 — Motor de formulários](05-motor-formularios.md).

---

## Schedule — `/api/schedule` · [schedule.routes.ts](../../backend/src/modules/schedule/schedule.routes.ts)

| Método | Rota | Controller |
|--------|------|-----------|
| GET | `/dashboard` | `getDashboard` ([schedule.controller.ts:473](../../backend/src/modules/schedule/schedule.controller.ts#L473)) |
| GET/POST | `/agendas` | `listSchedules` ([:386](../../backend/src/modules/schedule/schedule.controller.ts#L386)) · `createSchedule` ([:397](../../backend/src/modules/schedule/schedule.controller.ts#L397)) |
| GET/PUT | `/agendas/:agendaId` | `getSchedule` ([:429](../../backend/src/modules/schedule/schedule.controller.ts#L429)) · `updateSchedule` ([:438](../../backend/src/modules/schedule/schedule.controller.ts#L438)) |
| GET | `/agendas/:agendaId/calendar` | `getCalendar` ([:589](../../backend/src/modules/schedule/schedule.controller.ts#L589)) |
| GET | `/agendas/:agendaId/slots` | `getAvailableSlots` ([:641](../../backend/src/modules/schedule/schedule.controller.ts#L641)) |
| POST | `/agendas/:agendaId/quick-book` | `quickBookAppointment` ([:703](../../backend/src/modules/schedule/schedule.controller.ts#L703)) |
| PATCH | `/appointments/:consultationId` | `updateAppointment` ([:879](../../backend/src/modules/schedule/schedule.controller.ts#L879)) — remarcar/cancelar/faltou |

Regras de horário, disponibilidade e slots centralizadas em [lib/schedule.ts](../../backend/src/lib/schedule.ts);
feriados em [lib/holidays.ts](../../backend/src/lib/holidays.ts).

---

## Patients — `/api/patients` · [patients.routes.ts](../../backend/src/modules/patients/patients.routes.ts)

| Método | Rota | Controller |
|--------|------|-----------|
| GET | `/` | `listPatients` ([patients.controller.ts:85](../../backend/src/modules/patients/patients.controller.ts#L85)) — cursor |
| GET | `/duplicates` | `findPatientDuplicates` ([:154](../../backend/src/modules/patients/patients.controller.ts#L154)) |
| GET | `/:id` | `getPatient` ([:250](../../backend/src/modules/patients/patients.controller.ts#L250)) |
| POST | `/` | `createPatient` ([:259](../../backend/src/modules/patients/patients.controller.ts#L259)) |
| PUT | `/:id` | `updatePatient` ([:295](../../backend/src/modules/patients/patients.controller.ts#L295)) |
| DELETE | `/:id` | `deletePatient` ([:335](../../backend/src/modules/patients/patients.controller.ts#L335)) |
| GET | `/:id/summary` | `getPatientSummary` ([:382](../../backend/src/modules/patients/patients.controller.ts#L382)) — resumo longitudinal por IA |

---

## Retention — `/api/settings/retention` · [retention.routes.ts](../../backend/src/modules/retention/retention.routes.ts)

| Método | Rota | Controller |
|--------|------|-----------|
| GET | `/` | `getRetentionPolicy` ([retention.controller.ts:25](../../backend/src/modules/retention/retention.controller.ts#L25)) |
| PATCH | `/` | `updateRetentionPolicy` ([:37](../../backend/src/modules/retention/retention.controller.ts#L37)) |

O motor de retenção em si roda em background — ver [09 — Segurança e retenção](09-seguranca-consentimento-retencao.md).

## Próximo

→ [04 — Pipeline de IA](04-pipeline-ia.md)
