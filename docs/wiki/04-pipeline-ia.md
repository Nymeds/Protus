# 04 — Pipeline de IA

[← Voltar ao índice](README.md)

Esta é a página mais importante para quem vai mexer na inteligência do sistema.
Arquivo central: [dynamic-clinical-ai.service.ts](../../backend/src/services/dynamic-clinical-ai.service.ts)
(o que costuma estar aberto no editor). Orquestração no controller
[dynamic-consultations.controller.ts](../../backend/src/modules/consultations/dynamic-consultations.controller.ts).

## 🎯 "Onde está a função que interpreta a fala e preenche o formulário?"

Três camadas, nesta ordem:

```text
POST /api/consultations/:id/dynamic-reinterpret
  → reinterpretDynamicConsultation   controller:1958   (valida estado + consentimento)
     → runDynamicInterpretation      controller:1771   (cursor, lease, contexto, persistência)
        → extractDynamicFormDelta    service:1276       ★ A IA lê os segmentos e devolve os updates
        → applyAiOutput              controller:1614   (grava no formulário ou manda p/ quarentena)
```

- **`extractDynamicFormDelta`** ([service:1302](../../backend/src/services/dynamic-clinical-ai.service.ts#L1302)) é
  **onde a IA "pensa"**: monta o prompt, envia os segmentos autorizados + o manifesto do
  formulário, aplica o schema estruturado e valida cada candidato antes de devolvê-lo.
- **`applyAiOutput`** ([controller:251](../../backend/src/modules/consultations/interpretation.ts#L251)) é
  **onde o valor efetivamente chega ao campo** (`ConsultationFieldValue`) — ou vira item de
  quarentena / alerta de risco. Nunca sobrescreve valor `manual` ou `confirmado`.

## Dois momentos de execução

| Momento | Gatilho | `finalReview` | Modelo (env) | Fontes aceitas |
|---------|---------|:---:|--------------|----------------|
| **Incremental** (durante a fala) | tarefa `consulta-interpretar` do worker (`handleInterpretConsultationJob`) após cada segmento; `reinterpretDynamicConsultation` sem `force` pelo botão | não | `OPENAI_DYNAMIC_INCREMENTAL_MODEL` (`gpt-5.6-terra`), reasoning `low` | também voz de sessão *provisória* (antes da diarização) |
| **Revisão final** (ao gerar evolução) | `generateDynamicDocument` → `runDynamicInterpretation({ finalReview: true })` | sim | `OPENAI_DYNAMIC_FINAL_MODEL` (`gpt-5.6-sol`), reasoning `medium` | **só** voz identificada e autorizada |

Config de modelo/esforço lida em [service:1302](../../backend/src/services/dynamic-clinical-ai.service.ts#L1302).
A chamada à OpenAI é encapsulada em `createStructuredResponse` ([openai-responses.service.ts:29](../../backend/src/services/openai-responses.service.ts#L29)).

## O orquestrador `runDynamicInterpretation` ([controller:409](../../backend/src/modules/consultations/interpretation.ts#L409))

Responsabilidades, na ordem em que acontecem:

1. **Cursor** — lê/cria `ConsultationAiState`; `lastProcessedSequence` marca até onde já processou.
2. **Lease (posse)** — grava `processingThroughSequence`/`processingStartedAt` para evitar duas
   interpretações concorrentes; concessões expiradas (>60 s, `DYNAMIC_AI_PROCESSING_LEASE_MS`) são retomadas.
3. **Janela de contexto** — na passada incremental, além dos segmentos novos, anexa até
   `DYNAMIC_INCREMENTAL_CONTEXT_SEGMENTS` (12) anteriores marcados `contextOnly: true` — servem
   só para interpretar respostas curtas ("sim", "há dois dias"), **não** geram update sozinhos.
4. **Chamada** — `extractDynamicFormDelta(...)`.
5. **Renova a posse** antes de persistir; se outra requisição assumiu, o resultado é **descartado**
   sem tocar no prontuário.
6. **Persiste** — `applyAiOutput`, e avança o cursor (na revisão final o cursor **não** avança).

## Dentro de `extractDynamicFormDelta` ([service:1302](../../backend/src/services/dynamic-clinical-ai.service.ts#L1302))

1. **Seleciona campos graváveis** — ignora os de modo `sem_acesso`.
2. **Seleciona segmentos** por autorização (`canUseSegmentForDynamicExtraction` [:816](../../backend/src/services/dynamic-clinical-ai.service.ts#L816)):
   fala de participante não autorizado já vai para quarentena `falante_nao_autorizado`.
3. **Monta o prompt** com `DYNAMIC_AI_INSTRUCTIONS` ([:265](../../backend/src/services/dynamic-clinical-ai.service.ts#L265)) —
   as regras anti-alucinação e anti-injeção. **O manifesto e a transcrição são declarados dados não confiáveis.**
   O contexto é **enxuto** ([`ai/lean-context.ts`](../../backend/src/services/ai/lean-context.ts)):
   regras repetidas em todos os campos sobem para `regrasComuns`, só vão valores atuais preenchidos
   e os segmentos têm referências curtas (`S1`, `S2`…) no lugar dos ids internos. O manifesto da
   psicologia caiu de ~19 mil para ~3 mil tokens.
4. **Schema estruturado** — `dynamicExtractionSchema` ([:373](../../backend/src/services/dynamic-clinical-ai.service.ts#L373))
   restringe `fieldId` aos campos graváveis e força a forma de cada `update`.
5. **Valida cada candidato** (loop [:1302](../../backend/src/services/dynamic-clinical-ai.service.ts#L1302)) — ver barreiras abaixo.
6. **Verificador semântico** (`applySemanticVerification`, [`ai/semantic-verifier.ts`](../../backend/src/services/ai/semantic-verifier.ts)) —
   na revisão final, uma segunda leitura curta recebe só os valores aceitos e as falas citadas e
   responde item a item: `sustentado` (fica), `parcial` (valor **reparado** só com o que a fala
   sustenta, sempre com revisão obrigatória) ou `nao_sustentado` (quarentena `possivel_alucinacao`).
   Se o verificador falhar, nenhum valor entra direto: todos vão para revisão obrigatória.
   `AI_SEMANTIC_VERIFIER=revisao_final|sempre|desligado`.
7. Devolve `{ updates, quarantine, riskAlerts }`. Cada update traz `assertion`
   (`afirmado`/`negado`/`hipotetico`), `verification` e `reviewReason` (motivo legível que aparece
   no item da central de revisão).

## 🛡️ As barreiras (por que um valor entra ou é barrado)

Cada `update` só sobrevive se passar por **todas** estas checagens:

| Barreira | Função | O que garante |
|----------|--------|---------------|
| Campo/documento/permissão válidos | `dynamicOperationMatchesPolicy` ([:1118](../../backend/src/services/dynamic-clinical-ai.service.ts#L1118)) + `validateDynamicFieldValue` ([:562](../../backend/src/services/dynamic-clinical-ai.service.ts#L562)) | O `fieldId` existe, pertence ao documento certo, o modo permite a operação e o **tipo do valor** é válido |
| Evidência literal (busca tolerante) | `validateDynamicEvidence` ([:620](../../backend/src/services/dynamic-clinical-ai.service.ts#L620)) + [`ai/evidence-matching.ts`](../../backend/src/services/ai/evidence-matching.ts) | A citação é localizada no segmento mesmo com diferença de acento, pontuação, reticências ou uma palavra trocada (similaridade ≥ 0,82, só para citações de 4+ palavras), e é **substituída pelo trecho real** do segmento. Nunca casa se mudar negação ou número. Se o modelo errou a referência, procura em um único outro segmento. `match: 'aproximada'` fica registrado |
| Evidência no lote atual | `hasCurrentBatchEvidence` ([:735](../../backend/src/services/dynamic-clinical-ai.service.ts#L735)) | Pelo menos uma citação vem de segmento novo (não só da janela `contextOnly`) |
| Suporte lexical | `evidenceSupportsValue` ([:698](../../backend/src/services/dynamic-clinical-ai.service.ts#L698)) | O valor tem sobreposição de tokens com a citação → barra alucinação |
| Asserção (negação/hipótese) | `assertionForValue` + [`ai/clinical-assertion.ts`](../../backend/src/services/ai/clinical-assertion.ts) | Detector estilo NegEx em pt-BR lê a frase de onde veio a citação. "Nega febre" registrado como "febre" → quarentena `possivel_alucinacao` (negação perdida). "Suspeita de…", "será que…" ou pergunta do profissional registrada como fato → revisão obrigatória. Pergunta respondida com "não" conta como negação |
| Falante autorizado | `hasUnauthorizedSpeaker` ([:727](../../backend/src/services/dynamic-clinical-ai.service.ts#L727)) | A evidência não pertence a voz não autorizada |
| Fonte não nuclear atribuída | `valueExplicitlyAttributesReviewEvidence` ([:916](../../backend/src/services/dynamic-clinical-ai.service.ts#L916)) | Se veio de acompanhante/voz ambígua, o texto **cita a fonte** ("Segundo a mãe…") |
| Revisão obrigatória | lógica `requiresReview` ([:1302](../../backend/src/services/dynamic-clinical-ai.service.ts#L1302)) | Papel semântico crítico, checkbox, baixa confiança, incerteza, hipótese ou asserção divergente → `revisao_obrigatoria`, com o motivo em `reviewReason` |
| Verificação semântica | `applySemanticVerification` | Valor que diz mais do que a fala (sintoma, dose, tempo, intensidade a mais) é reparado ou barrado |

O que falha vira `DynamicQuarantineCandidate` com um `kind`: `falante_nao_autorizado`,
`sem_evidencia`, `campo_invalido`, `irrelevante`, `conflito`, `possivel_alucinacao`.

## Quem pode sustentar o quê — as funções de elegibilidade de voz

Três "portões" definem o que cada segmento pode alimentar (todos em `dynamic-clinical-ai.service.ts`):

| Função | Linha | Autoriza… |
|--------|-------|-----------|
| `canUseSegmentForAutomaticFormFill` | [:767](../../backend/src/services/dynamic-clinical-ai.service.ts#L767) | **Preenchimento automático** — só `profissional` e `paciente` identificados |
| `canUseSegmentForMandatoryReviewSuggestion` | [:782](../../backend/src/services/dynamic-clinical-ai.service.ts#L782) | **Sugestão com revisão obrigatória** — acompanhante, relação contextual, voz ambígua consentida |
| `canUseSegmentForFinalDocumentDraft` | [:799](../../backend/src/services/dynamic-clinical-ai.service.ts#L799) | Entrar na **evolução** (como material atribuído de revisão) |

> Consentir em **processar** uma voz não muda seu **papel semântico**: só núcleo (profissional/paciente)
> preenche automaticamente. Isso é a espinha dorsal da governança.

### Classificação "review-only" (falas não nucleares)

Antes que uma fala de acompanhante/voz não identificada possa gerar sugestão, alerta ou entrar
no rascunho, ela é classificada em `reviewOnlyAssessments`
(`validateDynamicReviewOnlyAssessments` [:974](../../backend/src/services/dynamic-clinical-ai.service.ts#L974)):
`clinicalRelevance` (`sobre_paciente` / `fala_propria_ou_sobre_terceiro` / `conversa_alheia` / `indeterminado`)
e `riskRelevance`. Só `sobre_paciente` habilita uma sugestão; o resto fica no histórico e não alimenta nada.

## Risco

Alertas de risco (`suicidio`, `autolesao`, `violencia`, `vulnerabilidade`, `outro`) são validados em
`validateDynamicRiskAlertCandidate` ([:1079](../../backend/src/services/dynamic-clinical-ai.service.ts#L1079)) e
**sempre** viram item de quarentena `alerta_risco` para avaliação humana — nunca conduta automática,
nunca risco de terceiro atribuído ao paciente. Um `alerta_risco` pendente **bloqueia** a confirmação da evolução.

## Persistência — `applyAiOutput` ([controller:251](../../backend/src/modules/consultations/interpretation.ts#L251))

Para cada `update`:
- modo `sugerir_revisao` **ou** `reviewStatus: revisao_obrigatoria` → vira quarentena `sugestao_ia` (não grava no campo);
- campo já `manual`/`confirmado` → vira quarentena `conflito` (**IA não sobrescreve**);
- caso contrário → grava/atualiza `ConsultationFieldValue` (`source: ia`) + evento imutável `ConsultationFieldEvent`.

Na revisão final (`fullReconciliation`), valores de IA que perderam suporte são removidos via
`staleAiValuesAfterFullReconciliation` ([dynamic-ai-reconciliation.service.ts:19](../../backend/src/services/dynamic-ai-reconciliation.service.ts#L19)).

## Geração da evolução — `generateDynamicClinicalDocument` ([service:1903](../../backend/src/services/dynamic-clinical-ai.service.ts#L1903))

- Formatos e seções em `FORMAT_SECTIONS` ([:1782](../../backend/src/services/dynamic-clinical-ai.service.ts#L1782)) (SOAP/DAP/BIRP).
- **Citação por frase**: o modelo devolve cada seção como lista de frases, cada uma com a própria
  citação (`sections[].sentences[]`). `validateGeneratedSentences` confere frase a frase: frase de
  fato sem citação válida, que afirma o que a fala nega ou que não atribui fala de acompanhante/voz
  não identificada é **retirada** e vira aviso. Frases que só declaram falta de dados
  (`kind: insuficiencia`) dispensam citação. `content` é a junção das frases mantidas.
- Cada seção ainda precisa de **≥ 1 frase citada válida**; caso contrário a geração falha.
- Só usa segmentos de `canUseSegmentForFinalDocumentDraft`; falas não nucleares entram **atribuídas** e geram `warnings`.
- Separa valores por documento com `selectValuesForDocument` ([:1769](../../backend/src/services/dynamic-clinical-ai.service.ts#L1769)) —
  a evolução `compartilhavel` nunca vê campos do `restrito`.

## Tópicos da conversa — `suggestDynamicConversationTopics` ([service:1629](../../backend/src/services/dynamic-clinical-ai.service.ts#L1629))

Organiza assuntos clínicos com evidência literal; apoia a tela, não substitui os campos.

## Variáveis de ambiente da IA

| Variável | Uso | Default |
|----------|-----|---------|
| `OPENAI_API_KEY` | Obrigatória para toda a IA | — |
| `OPENAI_DYNAMIC_INCREMENTAL_MODEL` | Extração incremental / tópicos | `gpt-5.6-terra` |
| `OPENAI_DYNAMIC_FINAL_MODEL` | Revisão final / evolução | `gpt-5.6-sol` |
| `OPENAI_DYNAMIC_INCREMENTAL_REASONING` | Esforço incremental | `low` |
| `OPENAI_DYNAMIC_FINAL_REASONING` | Esforço final | `medium` |
| `AI_SEMANTIC_VERIFIER` | Quando roda o verificador semântico | `revisao_final` |
| `OPENAI_SEMANTIC_VERIFIER_MODEL` | Modelo do verificador | `OPENAI_DYNAMIC_INCREMENTAL_MODEL` |
| `OPENAI_TRANSCRIPTION_MODEL` | Transcrição dos blocos de áudio (texto que vale para o prontuário) | `gpt-transcribe` |
| `OPENAI_REALTIME_TRANSCRIPTION_MODEL` | Prévia ao vivo (só texto parcial) | `gpt-live-transcribe` |
| `OPENAI_REALTIME_PREVIEW` | `desligado` não abre a prévia ao vivo | `ligado` |
| `AI_DIARIZATION_PROVIDER` | `openai` (acústica) ou `contextual` (pelo texto) | `openai` até 26/02/2027, depois `contextual` |
| `AI_TRANSCRIPTION_VOCABULARY` | Termos extras no vocabulário da transcrição | — |

## Transcrição

- Blocos de áudio ([speech.service.ts](../../backend/src/services/speech.service.ts), chamado pelo
  worker): o prompt e o campo `keywords` levam um vocabulário clínico (medicamentos e termos
  comuns em pt-BR, mais `AI_TRANSCRIPTION_VOCABULARY`), em
  [`ai/transcription-vocabulary.ts`](../../backend/src/services/ai/transcription-vocabulary.ts).
  `gpt-transcribe` usa `languages: ['pt']`; os parâmetros por modelo estão em
  `buildTranscriptionRequest` ([openai.provider.ts](../../backend/src/services/ai/providers/openai.provider.ts)).
  Só `whisper-1` e `gpt-4o-transcribe` devolvem métricas para o filtro de confiança; com
  `gpt-transcribe` vale a lista de frases típicas de alucinação. Laços de repetição
  ("obrigado obrigado obrigado…") são removidos.
- Prévia ao vivo (Realtime, `gpt-live-transcribe`): sem detecção de turno no servidor; o navegador
  confirma o buffer a cada pausa detectada pelo VAD. O texto é só visual
  ([realtime.service.ts](../../backend/src/services/realtime.service.ts)).
- Diarização: `DiarizationProvider` com `usesAudio`. `openai` (`gpt-4o-transcribe-diarize`) separa
  vozes pelo som e recusa depois de 26/02/2027; `contextual` separa turnos pelo texto com o
  modelo de linguagem, sem enviar áudio. Os papéis passam pelas mesmas regras de confiança.
- WER medido com `npm run eval:transcricao` (ver [`evals/README.md`](../../evals/README.md)).

## Ao mexer no pipeline

- Preserve **schema estruturado + validação de evidência + fallback seguro**.
- Não afrouxe as funções de elegibilidade de voz sem entender a governança de consentimento
  ([09 — Segurança](09-seguranca-consentimento-retencao.md)).
- Rode as evals: `npm run eval -- --execute` (ver [`evals/README.md`](../../evals/README.md))
  e os testes `dynamic-clinical-ai.service.test.ts`, `dynamic-clinical-ai.precision.test.ts`,
  `ai/precision.test.ts` e `dynamic-ai-reconciliation.service.test.ts`.
- Mudou prompt, schema ou validação? Suba a versão (`DYNAMIC_EXTRACTION_PROMPT_VERSION`, hoje
  `extracao-dinamica-v3`; evolução `evolucao-clinica-v2`; verificador `verificador-semantico-v1`).

## Próximo

→ [05 — Motor de formulários dinâmicos](05-motor-formularios.md)
