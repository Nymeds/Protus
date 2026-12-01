# 02 — Fluxo de uma consulta (ponta a ponta)

[← Voltar ao índice](README.md)

Esta página segue **a execução real**, do agendamento à evolução confirmada, dizendo em
cada passo qual arquivo/função entra. Use-a como roteiro de leitura.

## Mapa resumido

```text
Agenda (quick-book)
  → cria Consultation pinada a uma versão de formulário
Página da consulta  frontend/src/app/consultations/[id]/page.tsx
  → DynamicConsultationView  (coordena tudo)
     ├── GET /:id/runtime         → getDynamicRuntime         (monta o estado)
     ├── consentimentos/participantes  → recordDynamicConsent / upsertDynamicParticipant
     ├── POST /:id/start          → startConsultation         (em_espera → em_consulta)
     ├── gravação em blocos (VAD) → useConsultationCapture    → POST /:id/audio-blocks
     ├── worker: transcreve bloco → segmento → tarefa de interpretação  ← IA preenche o formulário
     ├── GET /:id/events (SSE)    → useConsultationEvents     (avisa a tela; ela busca o runtime)
     ├── POST /:id/dynamic-reinterpret → reinterpretDynamicConsultation  (botão "Reinterpretar")
     ├── PATCH /:id/dynamic-fields → updateDynamicFields       (edição manual)
     ├── POST /:id/generated-documents → generateDynamicDocument (rascunho SOAP/DAP/BIRP)
     └── PATCH /:id/generated-documents/:docId/confirm → confirmDynamicDocument (assina/finaliza)
```

## 1. Agendar e pinar o formulário

- UI: [AgendaCalendarView.tsx](../../frontend/src/components/agendas/AgendaCalendarView.tsx) /
  [AgendaQuickScheduleModal.tsx](../../frontend/src/components/agendas/AgendaQuickScheduleModal.tsx).
- Backend: `quickBookAppointment` ([schedule.controller.ts:703](../../backend/src/modules/schedule/schedule.controller.ts#L703)).
- A consulta nasce com `formTemplateVersionId` **pinado** à versão publicada da agenda —
  resolvido por `resolvePublishedVersionForSchedule` ([form-templates.service.ts:601](../../backend/src/services/form-templates.service.ts#L601)).
- Trocar de versão antes de iniciar: `changeDynamicFormVersion` ([dynamic-consultations.controller.ts:673](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L673)) — só em `em_espera`.

## 2. Abrir a consulta e montar o runtime

- Página fina: [app/consultations/[id]/page.tsx](../../frontend/src/app/consultations/[id]/page.tsx) → renderiza
  [DynamicConsultationView.tsx](../../frontend/src/components/consultation/dynamic/DynamicConsultationView.tsx).
- Estado local, autosave e merge: hook [useDynamicConsultation.ts](../../frontend/src/hooks/useDynamicConsultation.ts).
- `GET /:id/runtime` → `getDynamicRuntime` ([:469](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L469)) monta o payload:
  garante os dois documentos (`ensureDynamicDocuments` [:240](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L240)),
  garante participantes núcleo (`ensureCoreParticipants` [:184](../../backend/src/modules/consultations/consultation-context.ts#L184)),
  descriptografa o conteúdo restrito e serializa tudo em `runtimePayload` ([:322](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L322)).

## 3. Consentimentos e participantes (pré-requisito para gravar)

- Consentimentos: `recordDynamicConsent` ([:1097](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1097)) —
  tipos `gravacao_audio`, `transcricao_ia`, `participacao`.
- Participantes: `upsertDynamicParticipant` ([:953](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L953)).
- Antes de gravar, o backend exige consentimento válido:
  `assertDynamicRecordingConsent` ([:156](../../backend/src/modules/consultations/consultation-context.ts#L156)).
- **Revogar** consentimento ou mudar participação **invalida** resultados anteriores da IA:
  `invalidateAiDerivedContent` ([:881](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L881)).

## 4. Iniciar

- `POST /:id/start` → `startConsultation` ([consultations.controller.ts:59](../../backend/src/modules/consultations/consultations.controller.ts#L59)):
  `em_espera` → `em_consulta`, grava `startedAt`, congela a versão do formulário.

## 5. Gravar e transcrever

- Hook: [useConsultationCapture.ts](../../frontend/src/hooks/useConsultationCapture.ts).
  1. Grava o áudio completo (enviado ao parar em `POST /:id/audio`, para ouvir depois e para a
     diarização acústica) e, em paralelo, **blocos** cortados nas pausas pelo VAD
     ([lib/vad.ts](../../frontend/src/lib/vad.ts)): mínimo 4 s, máximo 20 s, corte após 0,7 s de
     silêncio. Blocos só de silêncio não são enviados.
  2. Cada bloco vai com SHA-256, sessão de gravação e sequência para `POST /:id/audio-blocks`
     pela fila de envio ([lib/audio-block-queue.ts](../../frontend/src/lib/audio-block-queue.ts)),
     que repete com espera crescente em falha de rede. O servidor (`receiveAudioBlock`,
     [audio-block.service.ts](../../backend/src/modules/capture/audio-block.service.ts)) confere o
     hash, grava com fsync e registra o `AudioBlock` e a tarefa de transcrição na mesma transação.
     Reenvio do mesmo bloco é idempotente.
  3. O worker transcreve o bloco (`handleTranscribeAudioBlockJob` → `transcribeAudioBuffer`, com
     **filtro de alucinações**) e `appendReadyAudioBlocks` anexa os segmentos **na ordem da
     gravação** (bloco que falta segura os seguintes por até 45 s). Cada segmento registra a
     tarefa de interpretação na outbox.
  4. Prévia ao vivo (opcional): OpenAI **Realtime** via WebRTC com `gpt-live-transcribe`; token
     efêmero em `POST /:id/realtime-token` → `createRealtimeClientSecret`
     ([realtime.service.ts](../../backend/src/services/realtime.service.ts)). Mostra texto parcial
     e **nunca vira prontuário**. A chave permanente da OpenAI nunca vai ao browser.
- A tela acompanha por SSE ([useConsultationEvents.ts](../../frontend/src/hooks/useConsultationEvents.ts))
  e, sem SSE, busca o estado a cada 5 s enquanto houver trecho pendente. Evolução e finalização
  esperam todos os blocos serem anexados (`CAPTURE_PENDING`).

## 6. IA preenche o formulário (o coração)

> Detalhe completo em [04 — Pipeline de IA](04-pipeline-ia.md).

- `POST /:id/dynamic-reinterpret` → `reinterpretDynamicConsultation` ([:1209](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1209)).
- Orquestra: `runDynamicInterpretation` ([:409](../../backend/src/modules/consultations/interpretation.ts#L409)) —
  controla o **cursor** (`ConsultationAiState`), a **posse (lease)** e a janela de contexto.
- Extrai: `extractDynamicFormDelta` ([dynamic-clinical-ai.service.ts:1302](../../backend/src/services/dynamic-clinical-ai.service.ts#L1302)) —
  monta o prompt, aplica o schema, valida evidência, autoriza falante, monta quarentena.
- Persiste: `applyAiOutput` ([:251](../../backend/src/modules/consultations/interpretation.ts#L251)) —
  grava `ConsultationFieldValue` + histórico imutável `ConsultationFieldEvent`, ou envia para quarentena.
  **Nunca sobrescreve valor manual/confirmado.**

## 7. Edição manual (sempre vence a IA)

- `PATCH /:id/dynamic-fields` → `updateDynamicFields` ([:618](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L618))
  → `applyManualChanges` ([:509](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L509)).
- Usa **revisão otimista** (`expectedRevision`) para detectar edição concorrente.
- Autosave com debounce e fila serial: `useDynamicConsultation` no frontend.

## 8. Tópicos e ferramentas de apoio

- Tópicos da conversa: `GET /:id/topics` → `getDynamicConversationTopics` ([:1244](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1244))
  → `suggestDynamicConversationTopics` ([dynamic-clinical-ai.service.ts:1629](../../backend/src/services/dynamic-clinical-ai.service.ts#L1629)).
- Referência de medicamento (Anvisa): `POST /:id/medication-reference` → `getMedicationReference` ([:1759](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1759))
  → `findMedicationReference` ([medication-reference.service.ts:98](../../backend/src/services/medication-reference.service.ts#L98)).

## 9. Gerar a evolução (SOAP/DAP/BIRP)

- `POST /:id/generated-documents` → `generateDynamicDocument` ([:1287](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1287)):
  1. Diariza o áudio/transcrição → `diarizeAudio`/`diarizeTranscript` ([review.service.ts:359](../../backend/src/services/review.service.ts#L359)) — separa Médico/Paciente/Terceiro.
  2. Faz uma **revisão final** com voz identificada e autorizada (`runDynamicInterpretation` com `finalReview: true`).
  3. Gera o rascunho → `generateDynamicClinicalDocument` ([dynamic-clinical-ai.service.ts:1903](../../backend/src/services/dynamic-clinical-ai.service.ts#L1903)) —
     cada seção precisa de **citação literal**.
  4. Salva um `GeneratedClinicalDocument` (`status: rascunho`, `source: ia`).

## 10. Confirmar / finalizar / adendar

- `PATCH /:id/generated-documents/:docId/confirm` → `confirmDynamicDocument` ([:1529](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1529)):
  - bloqueia se houver quarentena crítica pendente (`assertDynamicFinalizationReady` [:94](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L94));
  - confirmar o documento **compartilhável** finaliza a consulta (`em_consulta` → `finalizado`);
  - após finalizado, nova confirmação exige **motivo** e gera **adendo imutável** (novo documento com `parentDocumentId`).
- A proveniência validada pela IA não pode ser alterada na confirmação — só o texto clínico (`generatedEvidenceFingerprint` [:205](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L205)).

## 11. Corrigir transcrição depois

- `POST /:id/versions` → `createDynamicTranscriptVersion` ([:1825](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1825)):
  cria `ConsultationVersion` (snapshot), **invalida valores exclusivamente da IA** (segmentId/tempos mudaram),
  preserva valores manuais e zera o cursor da IA.

## 12. Exportar

- `GET /:id/export/:kind` → `exportDynamicDocument` ([:1993](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1993)):
  exporta **um** documento por vez; o `compartilhavel` **nunca** inclui o `restrito`. Registra auditoria de acesso.

## Ordem de leitura sugerida

1. [page.tsx](../../frontend/src/app/consultations/[id]/page.tsx) →
   [DynamicConsultationView.tsx](../../frontend/src/components/consultation/dynamic/DynamicConsultationView.tsx) →
   [useDynamicConsultation.ts](../../frontend/src/hooks/useDynamicConsultation.ts)
2. [dynamic-consultation-api.ts](../../frontend/src/services/dynamic-consultation-api.ts) (quais endpoints cada ação chama)
3. [consultations.routes.ts](../../backend/src/modules/consultations/consultations.routes.ts) → `dynamic-consultations.controller.ts`
4. [dynamic-clinical-ai.service.ts](../../backend/src/services/dynamic-clinical-ai.service.ts) (o pipeline)
5. [schema.prisma](../../backend/prisma/schema.prisma) (onde tudo é persistido)

## Próximo

→ [03 — Backend: rotas e controllers](03-backend-rotas-controllers.md)
