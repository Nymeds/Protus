-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "suggestedName" TEXT NOT NULL,
    "suppressFormChangeWarning" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Schedule" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "specialty" TEXT NOT NULL,
    "specialtyCode" TEXT,
    "formTemplateId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ativa',
    "activeWeekDaysJson" TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
    "workOnHolidays" BOOLEAN NOT NULL DEFAULT false,
    "appointmentDurationMinutes" INTEGER NOT NULL DEFAULT 30,
    "shiftsJson" TEXT NOT NULL DEFAULT '[{"id":"manha","label":"Manha","enabled":true,"start":"08:00","end":"12:00","slots":8},{"id":"tarde","label":"Tarde","enabled":true,"start":"13:00","end":"17:00","slots":8},{"id":"noite","label":"Noite","enabled":false,"start":"18:00","end":"21:00","slots":6}]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Schedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpecialtyProfile" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "dynamicFormsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpecialtyProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicalFormTemplate" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "specialtyCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'rascunho',
    "origin" TEXT NOT NULL DEFAULT 'usuario',
    "sourceTemplateKey" TEXT,
    "draftDefinitionJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "ClinicalFormTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicalFormTemplateVersion" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "definitionJson" TEXT NOT NULL,
    "runtimeManifestJson" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClinicalFormTemplateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicalFormDefault" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "specialtyCode" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicalFormDefault_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleSettings" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "activeWeekDaysJson" TEXT NOT NULL,
    "workOnHolidays" BOOLEAN NOT NULL,
    "appointmentDurationMinutes" INTEGER NOT NULL,
    "shiftsJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduleSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Patient" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "quickCreated" BOOLEAN NOT NULL DEFAULT false,
    "socialName" TEXT,
    "cpf" TEXT,
    "rg" TEXT,
    "birthDate" TEXT,
    "sex" TEXT,
    "maritalStatus" TEXT,
    "phone" TEXT,
    "whatsapp" TEXT,
    "email" TEXT,
    "cep" TEXT,
    "address" TEXT,
    "addressNumber" TEXT,
    "neighborhood" TEXT,
    "city" TEXT,
    "state" TEXT,
    "emergencyContact" TEXT,
    "emergencyPhone" TEXT,
    "bloodType" TEXT,
    "allergies" TEXT,
    "chronicDiseases" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Patient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Consultation" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "patientId" TEXT NOT NULL,
    "scheduleId" TEXT,
    "specialtyCode" TEXT,
    "formMode" TEXT NOT NULL DEFAULT 'dynamic',
    "formTemplateVersionId" TEXT,
    "formDefinitionSnapshot" TEXT,
    "formPinnedAt" TIMESTAMP(3),
    "audioPath" TEXT,
    "audioSavedAt" TIMESTAMP(3),
    "audioDeleteAt" TIMESTAMP(3),
    "audioEncrypted" BOOLEAN NOT NULL DEFAULT false,
    "transcript" TEXT,
    "transcriptStructured" TEXT,
    "specialtyData" TEXT,
    "chiefComplaint" TEXT,
    "hda" TEXT,
    "symptomStart" TEXT,
    "symptomIntensity" TEXT,
    "symptoms" TEXT,
    "improvingFactors" TEXT,
    "worseningFactors" TEXT,
    "previousDiseases" TEXT,
    "surgeries" TEXT,
    "hospitalizations" TEXT,
    "allergiesDetails" TEXT,
    "currentMedications" TEXT,
    "familyHistory" TEXT,
    "smoking" TEXT,
    "alcohol" TEXT,
    "physicalActivity" TEXT,
    "sleep" TEXT,
    "diet" TEXT,
    "drugs" TEXT,
    "occupation" TEXT,
    "systemsReview" TEXT,
    "vitalSigns" TEXT,
    "weight" DOUBLE PRECISION,
    "height" DOUBLE PRECISION,
    "bmi" DOUBLE PRECISION,
    "generalState" TEXT,
    "physicalExam" TEXT,
    "mainHypothesis" TEXT,
    "differentials" TEXT,
    "confirmedDiagnosis" TEXT,
    "cid" TEXT,
    "therapeuticPlan" TEXT,
    "orientations" TEXT,
    "referrals" TEXT,
    "followUpDate" TEXT,
    "subjective" TEXT,
    "objective" TEXT,
    "assessment" TEXT,
    "plan" TEXT,
    "status" TEXT NOT NULL DEFAULT 'em_espera',
    "scheduledAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Consultation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationDocument" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'rascunho',
    "contentJson" TEXT NOT NULL DEFAULT '{}',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "deleteAt" TIMESTAMP(3),
    "legalHold" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsultationDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationFieldValue" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "valueJson" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "reviewStatus" TEXT NOT NULL DEFAULT 'confirmado',
    "evidenceJson" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsultationFieldValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationFieldEvent" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "fieldValueId" TEXT,
    "documentKind" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "previousValueJson" TEXT,
    "nextValueJson" TEXT,
    "actorType" TEXT NOT NULL,
    "actorUserId" TEXT,
    "metadataJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsultationFieldEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationParticipant" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "coreKey" TEXT,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "speakerLabel" TEXT,
    "authorized" BOOLEAN NOT NULL DEFAULT false,
    "authorizedAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsultationParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationParticipantEvent" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "participantId" TEXT,
    "operation" TEXT NOT NULL,
    "previousJson" TEXT,
    "nextJson" TEXT,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsultationParticipantEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationConsent" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "participantId" TEXT,
    "type" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "termsVersion" TEXT NOT NULL,
    "evidenceJson" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "ConsultationConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationQuarantineItem" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pendente',
    "sourceText" TEXT,
    "payloadJson" TEXT,
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsultationQuarantineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GeneratedClinicalDocument" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "documentKind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'rascunho',
    "source" TEXT NOT NULL DEFAULT 'ia',
    "createdBy" TEXT,
    "contentJson" TEXT NOT NULL,
    "sourceSnapshot" TEXT,
    "parentDocumentId" TEXT,
    "amendmentReason" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "deleteAt" TIMESTAMP(3),
    "legalHold" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GeneratedClinicalDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AudioRetentionPolicy" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "audioRetentionDays" INTEGER NOT NULL DEFAULT 1825,
    "sharedRecordRetentionYears" INTEGER NOT NULL DEFAULT 20,
    "restrictedRecordRetentionYears" INTEGER NOT NULL DEFAULT 5,
    "legalHold" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AudioRetentionPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicationReferenceRecord" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "searchedName" TEXT NOT NULL,
    "normalizedName" TEXT,
    "sourceTitle" TEXT,
    "sourceUrl" TEXT,
    "contentJson" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pendente',
    "consultedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MedicationReferenceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetentionDeletionEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "consultationId" TEXT,
    "dataClass" TEXT NOT NULL,
    "targetHash" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "metadataJson" TEXT,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetentionDeletionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessAuditEvent" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "consultationId" TEXT,
    "dataClass" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "requestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PendingAudioDeletion" (
    "id" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "userId" TEXT,
    "consultationId" TEXT,
    "dataClass" TEXT NOT NULL DEFAULT 'audio_consulta',
    "reason" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PendingAudioDeletion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationAppointmentEvent" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "previousScheduledAt" TIMESTAMP(3),
    "scheduledAt" TIMESTAMP(3),
    "previousStatus" TEXT,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsultationAppointmentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationAiState" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL DEFAULT 'clinica_geral',
    "lastProcessedSequence" INTEGER NOT NULL DEFAULT 0,
    "processingThroughSequence" INTEGER,
    "processingStartedAt" TIMESTAMP(3),
    "fieldMetaJson" TEXT NOT NULL DEFAULT '{}',
    "suggestionsJson" TEXT NOT NULL DEFAULT '[]',
    "promptVersion" TEXT NOT NULL DEFAULT 'clinical-delta-v1',
    "schemaVersion" TEXT NOT NULL DEFAULT 'clinical-schema-v1',
    "finalReviewAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsultationAiState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationTranscriptSegment" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsultationTranscriptSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationVersion" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" TEXT NOT NULL,
    "transcript" TEXT,
    "reason" TEXT,
    "editDiff" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsultationVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "consultationId" TEXT,
    "operation" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "reasoningEffort" TEXT,
    "status" TEXT NOT NULL,
    "responseId" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cachedTokens" INTEGER NOT NULL DEFAULT 0,
    "latencyMs" INTEGER NOT NULL DEFAULT 0,
    "acceptedCount" INTEGER,
    "riskAlertCount" INTEGER,
    "rejectedByKindJson" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Schedule_userId_status_idx" ON "Schedule"("userId", "status");

-- CreateIndex
CREATE INDEX "Schedule_userId_specialty_idx" ON "Schedule"("userId", "specialty");

-- CreateIndex
CREATE INDEX "Schedule_specialtyCode_idx" ON "Schedule"("specialtyCode");

-- CreateIndex
CREATE INDEX "Schedule_formTemplateId_idx" ON "Schedule"("formTemplateId");

-- CreateIndex
CREATE UNIQUE INDEX "SpecialtyProfile_code_key" ON "SpecialtyProfile"("code");

-- CreateIndex
CREATE INDEX "ClinicalFormTemplate_userId_specialtyCode_status_idx" ON "ClinicalFormTemplate"("userId", "specialtyCode", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicalFormTemplate_userId_sourceTemplateKey_key" ON "ClinicalFormTemplate"("userId", "sourceTemplateKey");

-- CreateIndex
CREATE INDEX "ClinicalFormTemplateVersion_templateId_publishedAt_idx" ON "ClinicalFormTemplateVersion"("templateId", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicalFormTemplateVersion_templateId_version_key" ON "ClinicalFormTemplateVersion"("templateId", "version");

-- CreateIndex
CREATE INDEX "ClinicalFormDefault_templateId_idx" ON "ClinicalFormDefault"("templateId");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicalFormDefault_userId_specialtyCode_key" ON "ClinicalFormDefault"("userId", "specialtyCode");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleSettings_userId_key" ON "ScheduleSettings"("userId");

-- CreateIndex
CREATE INDEX "Patient_userId_name_idx" ON "Patient"("userId", "name");

-- CreateIndex
CREATE INDEX "Consultation_userId_scheduledAt_idx" ON "Consultation"("userId", "scheduledAt");

-- CreateIndex
CREATE INDEX "Consultation_userId_status_idx" ON "Consultation"("userId", "status");

-- CreateIndex
CREATE INDEX "Consultation_scheduleId_scheduledAt_idx" ON "Consultation"("scheduleId", "scheduledAt");

-- CreateIndex
CREATE INDEX "Consultation_patientId_idx" ON "Consultation"("patientId");

-- CreateIndex
CREATE INDEX "Consultation_specialtyCode_idx" ON "Consultation"("specialtyCode");

-- CreateIndex
CREATE INDEX "Consultation_formTemplateVersionId_idx" ON "Consultation"("formTemplateVersionId");

-- CreateIndex
CREATE INDEX "ConsultationDocument_consultationId_status_idx" ON "ConsultationDocument"("consultationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ConsultationDocument_consultationId_kind_key" ON "ConsultationDocument"("consultationId", "kind");

-- CreateIndex
CREATE INDEX "ConsultationFieldValue_consultationId_fieldId_idx" ON "ConsultationFieldValue"("consultationId", "fieldId");

-- CreateIndex
CREATE UNIQUE INDEX "ConsultationFieldValue_documentId_fieldId_key" ON "ConsultationFieldValue"("documentId", "fieldId");

-- CreateIndex
CREATE INDEX "ConsultationFieldEvent_consultationId_createdAt_idx" ON "ConsultationFieldEvent"("consultationId", "createdAt");

-- CreateIndex
CREATE INDEX "ConsultationFieldEvent_fieldValueId_idx" ON "ConsultationFieldEvent"("fieldValueId");

-- CreateIndex
CREATE INDEX "ConsultationParticipant_consultationId_active_idx" ON "ConsultationParticipant"("consultationId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "ConsultationParticipant_consultationId_coreKey_key" ON "ConsultationParticipant"("consultationId", "coreKey");

-- CreateIndex
CREATE UNIQUE INDEX "ConsultationParticipant_consultationId_speakerLabel_key" ON "ConsultationParticipant"("consultationId", "speakerLabel");

-- CreateIndex
CREATE INDEX "ConsultationParticipantEvent_consultationId_createdAt_idx" ON "ConsultationParticipantEvent"("consultationId", "createdAt");

-- CreateIndex
CREATE INDEX "ConsultationParticipantEvent_participantId_idx" ON "ConsultationParticipantEvent"("participantId");

-- CreateIndex
CREATE INDEX "ConsultationConsent_consultationId_type_recordedAt_idx" ON "ConsultationConsent"("consultationId", "type", "recordedAt");

-- CreateIndex
CREATE INDEX "ConsultationConsent_participantId_idx" ON "ConsultationConsent"("participantId");

-- CreateIndex
CREATE INDEX "ConsultationQuarantineItem_consultationId_status_createdAt_idx" ON "ConsultationQuarantineItem"("consultationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "GeneratedClinicalDocument_consultationId_format_documentKin_idx" ON "GeneratedClinicalDocument"("consultationId", "format", "documentKind");

-- CreateIndex
CREATE UNIQUE INDEX "AudioRetentionPolicy_userId_key" ON "AudioRetentionPolicy"("userId");

-- CreateIndex
CREATE INDEX "MedicationReferenceRecord_consultationId_status_consultedAt_idx" ON "MedicationReferenceRecord"("consultationId", "status", "consultedAt");

-- CreateIndex
CREATE INDEX "RetentionDeletionEvent_userId_deletedAt_idx" ON "RetentionDeletionEvent"("userId", "deletedAt");

-- CreateIndex
CREATE INDEX "RetentionDeletionEvent_consultationId_dataClass_idx" ON "RetentionDeletionEvent"("consultationId", "dataClass");

-- CreateIndex
CREATE INDEX "AccessAuditEvent_actorUserId_createdAt_idx" ON "AccessAuditEvent"("actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "AccessAuditEvent_consultationId_dataClass_createdAt_idx" ON "AccessAuditEvent"("consultationId", "dataClass", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PendingAudioDeletion_filePath_key" ON "PendingAudioDeletion"("filePath");

-- CreateIndex
CREATE INDEX "PendingAudioDeletion_nextAttemptAt_attempts_idx" ON "PendingAudioDeletion"("nextAttemptAt", "attempts");

-- CreateIndex
CREATE INDEX "ConsultationAppointmentEvent_consultationId_createdAt_idx" ON "ConsultationAppointmentEvent"("consultationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ConsultationAiState_consultationId_key" ON "ConsultationAiState"("consultationId");

-- CreateIndex
CREATE INDEX "ConsultationAiState_templateId_idx" ON "ConsultationAiState"("templateId");

-- CreateIndex
CREATE INDEX "ConsultationTranscriptSegment_consultationId_sequence_idx" ON "ConsultationTranscriptSegment"("consultationId", "sequence");

-- CreateIndex
CREATE INDEX "ConsultationTranscriptSegment_consultationId_createdAt_idx" ON "ConsultationTranscriptSegment"("consultationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ConsultationTranscriptSegment_consultationId_itemId_key" ON "ConsultationTranscriptSegment"("consultationId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "ConsultationTranscriptSegment_consultationId_sequence_key" ON "ConsultationTranscriptSegment"("consultationId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "ConsultationVersion_consultationId_version_key" ON "ConsultationVersion"("consultationId", "version");

-- CreateIndex
CREATE INDEX "AiRun_userId_createdAt_idx" ON "AiRun"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AiRun_consultationId_idx" ON "AiRun"("consultationId");

-- CreateIndex
CREATE INDEX "AiRun_operation_promptVersion_idx" ON "AiRun"("operation", "promptVersion");

-- AddForeignKey
ALTER TABLE "Schedule" ADD CONSTRAINT "Schedule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Schedule" ADD CONSTRAINT "Schedule_specialtyCode_fkey" FOREIGN KEY ("specialtyCode") REFERENCES "SpecialtyProfile"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Schedule" ADD CONSTRAINT "Schedule_formTemplateId_fkey" FOREIGN KEY ("formTemplateId") REFERENCES "ClinicalFormTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalFormTemplate" ADD CONSTRAINT "ClinicalFormTemplate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalFormTemplate" ADD CONSTRAINT "ClinicalFormTemplate_specialtyCode_fkey" FOREIGN KEY ("specialtyCode") REFERENCES "SpecialtyProfile"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalFormTemplateVersion" ADD CONSTRAINT "ClinicalFormTemplateVersion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ClinicalFormTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalFormDefault" ADD CONSTRAINT "ClinicalFormDefault_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalFormDefault" ADD CONSTRAINT "ClinicalFormDefault_specialtyCode_fkey" FOREIGN KEY ("specialtyCode") REFERENCES "SpecialtyProfile"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalFormDefault" ADD CONSTRAINT "ClinicalFormDefault_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ClinicalFormTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Patient" ADD CONSTRAINT "Patient_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consultation" ADD CONSTRAINT "Consultation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consultation" ADD CONSTRAINT "Consultation_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consultation" ADD CONSTRAINT "Consultation_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "Schedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consultation" ADD CONSTRAINT "Consultation_specialtyCode_fkey" FOREIGN KEY ("specialtyCode") REFERENCES "SpecialtyProfile"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consultation" ADD CONSTRAINT "Consultation_formTemplateVersionId_fkey" FOREIGN KEY ("formTemplateVersionId") REFERENCES "ClinicalFormTemplateVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationDocument" ADD CONSTRAINT "ConsultationDocument_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationFieldValue" ADD CONSTRAINT "ConsultationFieldValue_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationFieldValue" ADD CONSTRAINT "ConsultationFieldValue_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ConsultationDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationFieldEvent" ADD CONSTRAINT "ConsultationFieldEvent_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationFieldEvent" ADD CONSTRAINT "ConsultationFieldEvent_fieldValueId_fkey" FOREIGN KEY ("fieldValueId") REFERENCES "ConsultationFieldValue"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationParticipant" ADD CONSTRAINT "ConsultationParticipant_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationParticipantEvent" ADD CONSTRAINT "ConsultationParticipantEvent_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationConsent" ADD CONSTRAINT "ConsultationConsent_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationConsent" ADD CONSTRAINT "ConsultationConsent_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "ConsultationParticipant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationQuarantineItem" ADD CONSTRAINT "ConsultationQuarantineItem_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeneratedClinicalDocument" ADD CONSTRAINT "GeneratedClinicalDocument_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AudioRetentionPolicy" ADD CONSTRAINT "AudioRetentionPolicy_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationReferenceRecord" ADD CONSTRAINT "MedicationReferenceRecord_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetentionDeletionEvent" ADD CONSTRAINT "RetentionDeletionEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetentionDeletionEvent" ADD CONSTRAINT "RetentionDeletionEvent_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationAppointmentEvent" ADD CONSTRAINT "ConsultationAppointmentEvent_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationAiState" ADD CONSTRAINT "ConsultationAiState_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationTranscriptSegment" ADD CONSTRAINT "ConsultationTranscriptSegment_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationVersion" ADD CONSTRAINT "ConsultationVersion_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiRun" ADD CONSTRAINT "AiRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

