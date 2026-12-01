# 10 — Mapa de funções ("onde está a função que…?")

[← Voltar ao índice](README.md)

Índice **por tarefa**. Ache a função certa em segundos. Abreviações:
`DCC` = [dynamic-consultations.controller.ts](../../backend/src/modules/consultations/dynamic-consultations.controller.ts),
`INT` = [interpretation.ts](../../backend/src/modules/consultations/interpretation.ts),
`CTX` = [consultation-context.ts](../../backend/src/modules/consultations/consultation-context.ts),
`DAI` = [dynamic-clinical-ai.service.ts](../../backend/src/services/dynamic-clinical-ai.service.ts),
`CF` = [clinical-forms.service.ts](../../backend/src/services/clinical-forms.service.ts),
`FTS` = [form-templates.service.ts](../../backend/src/services/form-templates.service.ts).

## IA / interpretação

| Quero… | Função | Onde |
|--------|--------|------|
| **A IA interpreta a fala e preenche o formulário** | `reinterpretDynamicConsultation` → `runDynamicInterpretation` → `extractDynamicFormDelta` → `applyAiOutput` | DCC [:1209](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1209) · INT [:409](../../backend/src/modules/consultations/interpretation.ts#L409) · DAI [:1302](../../backend/src/services/dynamic-clinical-ai.service.ts#L1302) · INT [:251](../../backend/src/modules/consultations/interpretation.ts#L251) |
| Onde a IA "pensa" (prompt + schema) | `extractDynamicFormDelta` / `DYNAMIC_AI_INSTRUCTIONS` | DAI [:1302](../../backend/src/services/dynamic-clinical-ai.service.ts#L1302) · [:265](../../backend/src/services/dynamic-clinical-ai.service.ts#L265) |
| Onde o valor é gravado no campo | `applyAiOutput` | INT [:251](../../backend/src/modules/consultations/interpretation.ts#L251) |
| Chamar a OpenAI (baixo nível) | `createStructuredResponse` | [openai-responses.service.ts:29](../../backend/src/services/openai-responses.service.ts#L29) |
| Gerar a evolução SOAP/DAP/BIRP | `generateDynamicDocument` → `generateDynamicClinicalDocument` | DCC [:1287](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1287) · DAI [:1903](../../backend/src/services/dynamic-clinical-ai.service.ts#L1903) |
| Reconciliar/remover valores de IA obsoletos | `staleAiValuesAfterFullReconciliation` | [dynamic-ai-reconciliation.service.ts:19](../../backend/src/services/dynamic-ai-reconciliation.service.ts#L19) |
| Tópicos da conversa | `suggestDynamicConversationTopics` | DAI [:1629](../../backend/src/services/dynamic-clinical-ai.service.ts#L1629) |
| Resumo longitudinal do paciente | `summarizeDynamicLongitudinalRecord` | [dynamic-longitudinal-summary.service.ts:40](../../backend/src/services/dynamic-longitudinal-summary.service.ts#L40) |
| Ajustar o cursor/lease da IA | `runDynamicInterpretation` (usa `ConsultationAiState`) | INT [:409](../../backend/src/modules/consultations/interpretation.ts#L409) |

## Validação e barreiras (por que algo entra ou é barrado)

| Quero… | Função | Onde |
|--------|--------|------|
| Validar o valor contra o tipo do campo | `validateDynamicFieldValue` | DAI [:562](../../backend/src/services/dynamic-clinical-ai.service.ts#L562) |
| Validar citação literal | `validateDynamicEvidence` | DAI [:620](../../backend/src/services/dynamic-clinical-ai.service.ts#L620) |
| Checar suporte lexical (anti-alucinação) | `evidenceSupportsValue` | DAI [:698](../../backend/src/services/dynamic-clinical-ai.service.ts#L698) |
| Ver se a operação bate com a política do campo | `dynamicOperationMatchesPolicy` | DAI [:1118](../../backend/src/services/dynamic-clinical-ai.service.ts#L1118) |
| Classificar fala não nuclear (review-only) | `validateDynamicReviewOnlyAssessments` | DAI [:974](../../backend/src/services/dynamic-clinical-ai.service.ts#L974) |
| Validar alerta de risco | `validateDynamicRiskAlertCandidate` | DAI [:1079](../../backend/src/services/dynamic-clinical-ai.service.ts#L1079) |

## Autorização de voz / participantes / consentimento

| Quero… | Função | Onde |
|--------|--------|------|
| Saber se a voz pode **preencher** o campo | `canUseSegmentForAutomaticFormFill` | DAI [:767](../../backend/src/services/dynamic-clinical-ai.service.ts#L767) |
| Saber se a voz pode **sugerir com revisão** | `canUseSegmentForMandatoryReviewSuggestion` | DAI [:782](../../backend/src/services/dynamic-clinical-ai.service.ts#L782) |
| Saber se a voz pode entrar na **evolução** | `canUseSegmentForFinalDocumentDraft` | DAI [:799](../../backend/src/services/dynamic-clinical-ai.service.ts#L799) |
| Cadastrar/editar participante e voz | `upsertDynamicParticipant` | DCC [:953](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L953) |
| Registrar consentimento | `recordDynamicConsent` | DCC [:1097](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1097) |
| Bloquear gravação sem consentimento | `assertDynamicRecordingConsent` | CTX [:156](../../backend/src/modules/consultations/consultation-context.ts#L156) |
| Consentimento vigente no tempo da fala | `consentWasGrantedAt` | [dynamic-consent-timeline.ts:43](../../backend/src/lib/dynamic-consent-timeline.ts#L43) |
| Invalidar IA após revogação/remapeamento | `invalidateAiDerivedContent` | DCC [:881](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L881) |
| Converter diálogo diarizado em segmentos autorizados | `transcriptSegmentsFromTurns` | INT [:148](../../backend/src/modules/consultations/interpretation.ts#L148) |

## Formulário / edição manual / documentos

| Quero… | Função | Onde |
|--------|--------|------|
| Montar o estado do runtime | `getDynamicRuntime` / `runtimePayload` | DCC [:469](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L469) · [:322](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L322) |
| Salvar edição manual | `updateDynamicFields` / `applyManualChanges` | DCC [:618](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L618) · [:509](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L509) |
| Trocar a versão do formulário | `changeDynamicFormVersion` | DCC [:673](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L673) |
| Confirmar/finalizar/adendar evolução | `confirmDynamicDocument` | DCC [:1529](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1529) |
| Resolver item de quarentena | `resolveDynamicQuarantine` | DCC [:1709](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1709) |
| Corrigir a transcrição (nova versão) | `createDynamicTranscriptVersion` | DCC [:1825](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1825) |
| Exportar um documento | `exportDynamicDocument` | DCC [:1993](../../backend/src/modules/consultations/dynamic-consultations.controller.ts#L1993) |
| Validar/derivar a definição do formulário | `parseFormDefinition` / `buildRuntimeManifest` | CF [:667](../../backend/src/services/clinical-forms.service.ts#L667) · [:712](../../backend/src/services/clinical-forms.service.ts#L712) |
| Publicar um template (versão imutável) | `publishOwnedFormTemplate` | FTS [:438](../../backend/src/services/form-templates.service.ts#L438) |
| Pinar versão ao agendar | `resolvePublishedVersionForSchedule` | FTS [:601](../../backend/src/services/form-templates.service.ts#L601) |

## Transcrição / áudio / diarização

| Quero… | Função | Onde |
|--------|--------|------|
| Iniciar a consulta | `startConsultation` | [consultations.controller.ts:59](../../backend/src/modules/consultations/consultations.controller.ts#L59) |
| Token efêmero do Realtime | `createRealtimeToken` → `createRealtimeClientSecret` | [consultations.controller.ts:173](../../backend/src/modules/consultations/consultations.controller.ts#L173) · [realtime.service.ts:69](../../backend/src/services/realtime.service.ts#L69) |
| Receber bloco de áudio (hash, fsync, outbox) | `uploadAudioBlock` → `receiveAudioBlock` | [capture.controller.ts:32](../../backend/src/modules/capture/capture.controller.ts#L32) · [audio-block.service.ts:82](../../backend/src/modules/capture/audio-block.service.ts#L82) |
| Transcrever bloco no worker | `handleTranscribeAudioBlockJob` → `transcribeAudioBuffer` | [audio-block.service.ts:184](../../backend/src/modules/capture/audio-block.service.ts#L184) · [speech.service.ts:80](../../backend/src/services/speech.service.ts#L80) |
| Ordem dos blocos na transcrição | `appendReadyAudioBlocks` → `selectAppendableBlocks` | [audio-block.service.ts:263](../../backend/src/modules/capture/audio-block.service.ts#L263) · [audio-blocks.ts:118](../../backend/src/modules/capture/audio-blocks.ts#L118) |
| Gravar segmento + tarefa de interpretação | `insertTranscriptSegment` | [transcript.ts:28](../../backend/src/modules/consultations/transcript.ts#L28) |
| Interpretação no worker | `handleInterpretConsultationJob` | [interpretation.job.ts:27](../../backend/src/modules/consultations/interpretation.job.ts#L27) |
| Outbox → pg-boss | `addOutboxEvent` / `publishPendingOutbox` | [outbox.ts:12](../../backend/src/platform/outbox/outbox.ts#L12) · [:70](../../backend/src/platform/outbox/outbox.ts#L70) |
| Avisos ao vivo (SSE) | `streamConsultationEvents` / `publishConsultationEvent` | [capture.controller.ts:87](../../backend/src/modules/capture/capture.controller.ts#L87) · [consultation-events.ts](../../backend/src/platform/events/consultation-events.ts) |
| Diarizar (acústica ou contextual, conforme o fornecedor) | `diarizeAudio` / `diarizeTranscript` | [review.service.ts:359](../../backend/src/services/review.service.ts#L359) · [:396](../../backend/src/services/review.service.ts#L396) |

## Segurança / retenção / auditoria

| Quero… | Função | Onde |
|--------|--------|------|
| Criptografar/ler texto restrito | `protectSensitiveText` / `revealSensitiveText` | [sensitive-data.service.ts:28](../../backend/src/services/sensitive-data.service.ts#L28) · [:44](../../backend/src/services/sensitive-data.service.ts#L44) |
| Rodar o ciclo de retenção | `runRetentionCycle` / `startRetentionWorker` | [retention.service.ts:593](../../backend/src/services/retention.service.ts#L593) · [:679](../../backend/src/services/retention.service.ts#L679) |
| Registrar acesso sensível | `recordSensitiveAccess` | [access-audit.service.ts:3](../../backend/src/services/access-audit.service.ts#L3) |
| Assinar/verificar sessão | `signJwt` / `verifyJwt` | [lib/auth.ts:74](../../backend/src/lib/auth.ts#L74) · [:95](../../backend/src/lib/auth.ts#L95) |
| Acessar o banco | `getPrisma` | [lib/prisma.ts:26](../../backend/src/lib/prisma.ts#L26) |

## Agenda / pacientes

| Quero… | Função | Onde |
|--------|--------|------|
| Marcar consulta rápida | `quickBookAppointment` | [schedule.controller.ts:703](../../backend/src/modules/schedule/schedule.controller.ts#L703) |
| Remarcar/cancelar/faltou | `updateAppointment` | [schedule.controller.ts:879](../../backend/src/modules/schedule/schedule.controller.ts#L879) |
| Gerar slots de um dia | `generateSlotsForDate` / `getDateAvailability` | [lib/schedule.ts:327](../../backend/src/lib/schedule.ts#L327) · [:289](../../backend/src/lib/schedule.ts#L289) |
| Detectar paciente duplicado | `findPatientDuplicates` | [patients.controller.ts:154](../../backend/src/modules/patients/patients.controller.ts#L154) |
| Resumo do paciente | `getPatientSummary` | [patients.controller.ts:382](../../backend/src/modules/patients/patients.controller.ts#L382) |

## Frontend (pontos de entrada)

| Quero… | Onde |
|--------|------|
| Estado da consulta + autosave | `useDynamicConsultation` [hooks/useDynamicConsultation.ts:36](../../frontend/src/hooks/useDynamicConsultation.ts#L36) |
| Gravação em blocos com VAD e prévia ao vivo | `useConsultationCapture` [hooks/useConsultationCapture.ts](../../frontend/src/hooks/useConsultationCapture.ts) · VAD [lib/vad.ts](../../frontend/src/lib/vad.ts) · fila [lib/audio-block-queue.ts](../../frontend/src/lib/audio-block-queue.ts) |
| Avisos ao vivo no cliente | `useConsultationEvents` [hooks/useConsultationEvents.ts](../../frontend/src/hooks/useConsultationEvents.ts) |
| Chamadas HTTP da consulta | `dynamicConsultationApi` [services/dynamic-consultation-api.ts:70](../../frontend/src/services/dynamic-consultation-api.ts#L70) |
| Coordenação da tela | `DynamicConsultationView` [components/consultation/dynamic/DynamicConsultationView.tsx](../../frontend/src/components/consultation/dynamic/DynamicConsultationView.tsx) |
| Renderizar um campo | `DynamicFieldRenderer` [components/consultation/dynamic/DynamicFieldRenderer.tsx](../../frontend/src/components/consultation/dynamic/DynamicFieldRenderer.tsx) |
| Editor de formulários | `FormTemplateEditor` [components/forms/FormTemplateEditor.tsx](../../frontend/src/components/forms/FormTemplateEditor.tsx) |

---

← [09 — Segurança](09-seguranca-consentimento-retencao.md) · [Voltar ao índice](README.md)
