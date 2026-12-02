# 07 — Banco de dados

[← Voltar ao índice](README.md)

Prisma 6, com um schema só ([backend/prisma/schema.prisma](../../backend/prisma/schema.prisma)) e dois bancos:
**dev** em SQLite (`DATABASE_URL=file:./dev.db`, schema aplicado com `db push`, cópia SQLite do
schema gerada pelo `prisma.config.ts`) e **prod** em Postgres 16, com migrações em
[backend/prisma/migrations](../../backend/prisma/migrations).
Acesso **sempre** via `getPrisma()` ([lib/prisma.ts](../../backend/src/lib/prisma.ts)).
Após mexer no schema: `npm run db:migrate` (gera e aplica uma migração nova). Nunca edite uma
migração já aplicada. O banco local sobe com `npm run db:up` (docker compose) e o seed com
dados fictícios com `npm run db:seed`.

> Arrays/objetos clínicos continuam gravados como **string JSON** (`valueJson`, `evidenceJson`,
> `payloadJson`, `contentJson`, `snapshot`…), herança do SQLite; trocar por `jsonb` é uma
> migração futura. O conteúdo do documento **restrito** é criptografado em repouso
> (`protectSensitiveText`). A fila do pg-boss mora no schema `pgboss` do mesmo banco.

## Mapa de relacionamentos (essencial)

```text
User ─┬─ Patient ─── Consultation
      ├─ Schedule ── Consultation
      ├─ ClinicalFormTemplate ── ClinicalFormTemplateVersion ── Consultation (pin)
      ├─ ClinicalFormDefault
      └─ AudioRetentionPolicy

Consultation ─┬─ ConsultationDocument ── ConsultationFieldValue ── ConsultationFieldEvent
              ├─ ConsultationParticipant ── ConsultationConsent
              ├─ ConsultationParticipantEvent
              ├─ ConsultationQuarantineItem
              ├─ GeneratedClinicalDocument (SOAP/DAP/BIRP; adendos via parentDocumentId)
              ├─ ConsultationTranscriptSegment
              ├─ ConsultationAiState (1:1 — cursor da IA)
              ├─ ConsultationVersion (snapshots)
              ├─ ConsultationAppointmentEvent
              ├─ MedicationReferenceRecord
              └─ RetentionDeletionEvent
```

## Models por área

### Identidade e configuração

| Model | Linha | Para que serve |
|-------|-------|----------------|
| `User` | [:10](../../backend/prisma/schema.prisma#L10) | Profissional, dono de todos os dados. `suppressFormChangeWarning`, relações |
| `SpecialtyProfile` | [:56](../../backend/prisma/schema.prisma#L56) | Especialidade canônica (`code` único), habilita o motor dinâmico |
| `Schedule` | [:29](../../backend/prisma/schema.prisma#L29) | Agenda: turnos (`shiftsJson`), dias, duração, template vinculado |
| `AudioRetentionPolicy` | [:454](../../backend/prisma/schema.prisma#L454) | Prazos de retenção por classe + `legalHold` |
| `ArchivedScheduleSettings` | [:131](../../backend/prisma/schema.prisma#L131) | Config antiga — **não lida pelo runtime**, só preserva dados |

### Formulários

| Model | Linha | Para que serve |
|-------|-------|----------------|
| `ClinicalFormTemplate` | [:72](../../backend/prisma/schema.prisma#L72) | Rascunho editável (`draftDefinitionJson`, `status`, `origin`) |
| `ClinicalFormTemplateVersion` | [:96](../../backend/prisma/schema.prisma#L96) | **Snapshot imutável**: `definitionJson` + `runtimeManifestJson` + `checksum` |
| `ClinicalFormDefault` | [:113](../../backend/prisma/schema.prisma#L113) | Formulário padrão por especialidade/usuário |

### Paciente e consulta

| Model | Linha | Para que serve |
|-------|-------|----------------|
| `Patient` | [:144](../../backend/prisma/schema.prisma#L144) | Cadastro do paciente |
| `Consultation` | [:179](../../backend/prisma/schema.prisma#L179) | Núcleo: status, pin de formulário (`formTemplateVersionId`), áudio, transcrição. **As colunas fixas de prontuário (`chiefComplaint`, `subjective`…) são herança e não são usadas pelo runtime dinâmico** — ver comentário em [:199](../../backend/prisma/schema.prisma#L199) |

### Formulário dinâmico em runtime

| Model | Linha | Para que serve |
|-------|-------|----------------|
| `ConsultationDocument` | [:292](../../backend/prisma/schema.prisma#L292) | Instância do documento (`compartilhavel`/`restrito`) na consulta, com prazo de retenção |
| `ConsultationFieldValue` | [:313](../../backend/prisma/schema.prisma#L313) | **Onde os valores clínicos vivem.** `source` (`manual`/`ia`), `reviewStatus`, `evidenceJson`, `revision` (otimista) |
| `ConsultationFieldEvent` | [:335](../../backend/prisma/schema.prisma#L335) | **Histórico imutável** de toda alteração de campo (quem, o quê, antes/depois) |
| `ConsultationAiState` | [:552](../../backend/prisma/schema.prisma#L552) | Cursor da IA (1:1): `lastProcessedSequence`, lease, `finalReviewAt` |
| `ConsultationTranscriptSegment` | [:572](../../backend/prisma/schema.prisma#L572) | Cada trecho confirmado da transcrição, com `sequence` e `source` |

### Participantes e consentimento

| Model | Linha | Para que serve |
|-------|-------|----------------|
| `ConsultationParticipant` | [:356](../../backend/prisma/schema.prisma#L356) | Pessoa presente: `role`, `speakerLabel` (voz), `authorized` |
| `ConsultationParticipantEvent` | [:378](../../backend/prisma/schema.prisma#L378) | Histórico imutável de cadastro/associação de voz/autorização |
| `ConsultationConsent` | [:394](../../backend/prisma/schema.prisma#L394) | Consentimento (imutável): `type`, `granted`, `termsVersion`, `revokedAt` |

### Saídas, revisão e apoio

| Model | Linha | Para que serve |
|-------|-------|----------------|
| `ConsultationQuarantineItem` | [:412](../../backend/prisma/schema.prisma#L412) | Fila de revisão humana (sugestões, conflitos, alertas de risco) |
| `GeneratedClinicalDocument` | [:429](../../backend/prisma/schema.prisma#L429) | Evolução SOAP/DAP/BIRP; adendos por `parentDocumentId`; `status`, `source` |
| `MedicationReferenceRecord` | [:467](../../backend/prisma/schema.prisma#L467) | Consulta farmacológica registrada por consulta |
| `ConsultationVersion` | [:592](../../backend/prisma/schema.prisma#L592) | Snapshot versionado (correção de transcrição, troca de formulário) |
| `ConsultationAppointmentEvent` | [:534](../../backend/prisma/schema.prisma#L534) | Histórico de operações de agenda |

### Retenção e auditoria

| Model | Linha | Para que serve |
|-------|-------|----------------|
| `RetentionDeletionEvent` | [:487](../../backend/prisma/schema.prisma#L487) | Trilha imutável das exclusões do motor de retenção |
| `AccessAuditEvent` | [:505](../../backend/prisma/schema.prisma#L505) | Auditoria de leitura sensível (sem conteúdo clínico) |
| `AudioBlock` | [:641](../../backend/prisma/schema.prisma#L641) | Bloco da captura: sessão, sequência, hash, arquivo, estado (`armazenado`, `transcrito`, `sem_fala`, `falhou`, `atrasado`), texto protegido até virar segmento, prazo de retenção |
| `OutboxEvent` | [:678](../../backend/prisma/schema.prisma#L678) | Tarefas registradas na mesma transação da mudança e publicadas depois no pg-boss. Payload só com ids |
| `PendingAudioDeletion` | [:519](../../backend/prisma/schema.prisma#L519) | Fila durável para apagar o arquivo de áudio fora da transação do banco |

## Invariantes importantes

- **Nunca apague dados ao salvar.** IA só grava campo preenchido; não zera valor existente.
- **IA não sobrescreve `manual`/`confirmado`** — vira quarentena `conflito`.
- **Toda alteração de campo gera `ConsultationFieldEvent`** (rastreabilidade/anti-adulteração).
- **Correção de transcrição cria `ConsultationVersion`** e invalida valores exclusivamente de IA.
- **Revisão otimista** via `revision` em `ConsultationFieldValue`/`ConsultationDocument`.

## Comandos

```bash
npm run db:push       # dev: aplica o schema ao SQLite
npm run db:reset:dev  # dev: apaga o dev.db e recria com a seed
npm run db:up         # prod: sobe o Postgres 16 (docker compose)
npm run db:deploy     # aplica as migrações pendentes
npm run db:migrate    # cria uma migração nova a partir do schema (desenvolvimento)
npm run db:seed       # usuário de demonstração e dados fictícios
npm run db:reset      # apaga tudo, reaplica as migrações e roda o seed
npm run db:generate   # regenera o Prisma Client
npm run db:studio     # abre o Prisma Studio
```

## Próximo

→ [08 — Frontend](08-frontend.md)

## Execuções de IA

| Model | Para que serve |
|-------|----------------|
| `AiRun` | Uma linha por chamada estruturada à IA: operação (`extracao_incremental`, `extracao_revisao_final`, `topicos_conversa`, `evolucao_clinica`, `resumo_longitudinal`), versão do prompt, modelo, esforço, tokens, latência, status, aceitos e rejeitados por tipo de quarentena. **Somente metadados**, sem texto clínico. Gravado por `createStructuredResponse` quando recebe `telemetry` ([ai-run.service.ts](../../backend/src/services/ai-run.service.ts)). |

