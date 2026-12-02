# 0004 — Captura em blocos, Postgres, worker com outbox e nova diarização

- **Status:** aceita
- **Data:** 01/12/2026
- **Referências:** [ADR 0001](0001-evoluir-por-fases.md), [proposta do núcleo novo](../propostas/2026-11-13-nucleo-prontuario-configuravel.md) (seções 4, 6 e 7), [fluxo de uma consulta](../wiki/02-fluxo-de-uma-consulta.md)

## Contexto

Depois das etapas 1 a 3, a captura ainda dependia do navegador: a transcrição ao vivo era
persistida pelo próprio cliente, a interpretação era disparada pela tela a cada fala e, se o
Realtime caísse, o áudio inteiro só era transcrito ao fim. O banco era SQLite com `db push`, sem
migrações versionadas, e dois controllers concentravam quase tudo.

Em 26/08/2026 a OpenAI anunciou o desligamento, em **26/02/2027**, de `whisper-1`,
`gpt-4o-transcribe`, `gpt-4o-mini-transcribe` e `gpt-4o-transcribe-diarize`. Os substitutos
indicados são `gpt-transcribe` (arquivo) e `gpt-live-transcribe` (ao vivo). Nenhum dos dois
devolve rótulos de falante e não há sucessor documentado para a diarização.

## Decisão

1. **Postgres 16 com `prisma migrate`.** Migração inicial gerada do schema atual e uma segunda
   para a captura. `docker-compose.yml` sobe o banco local (e o banco `pep_test` para os testes
   de integração). Os dados do `dev.db` não são migrados: `npm run db:seed` cria um usuário de
   demonstração com pacientes e consultas fictícios. `DATABASE_URL` com `file:` falha com
   mensagem explicando a troca.
2. **Backend em módulos.** Rotas e controllers foram para `src/modules/<assunto>`
   (auth, patients, schedule, forms, consultations, capture, retention). A interpretação saiu do
   controller da consulta (`interpretation.ts`, `consultation-context.ts`) para ser usada pela
   rota e pelo worker. `src/platform/` guarda outbox, fila e avisos. `services/` e `lib/` ficam
   como estão por enquanto.
3. **Outbox e worker (pg-boss).** Toda tarefa nasce como `OutboxEvent` na mesma transação da
   mudança que a motiva e é publicada depois no pg-boss com id derivado do evento (republicar não
   duplica). Filas: `captura-transcrever-bloco` (uma tarefa por bloco, com novas tentativas) e
   `consulta-interpretar` (política `stately`: no máximo uma em execução e uma na fila por
   consulta, então rajadas de falas viram uma rodada). O worker roda embutido na API por padrão
   (`JOBS_WORKER=embutido`) ou em processo próprio (`npm run worker`). Payload de tarefa leva só
   ids.
4. **Áudio em blocos com VAD.** O navegador corta a gravação nas pausas (detecção de fala por
   energia com piso de ruído adaptativo; blocos de 4 a 20 s; blocos só de silêncio não saem) e
   envia cada bloco com SHA-256, sessão de gravação e sequência. O servidor confere o hash, grava
   com fsync e só então confirma; reenvio idêntico é idempotente e conteúdo diferente na mesma
   posição é recusado. O worker transcreve e anexa os segmentos **na ordem da gravação**; um bloco
   que falta segura os seguintes por até 45 s. O instante da fala usado na linha do tempo de
   consentimento vem do navegador, limitado entre o início da consulta e o recebimento do bloco.
   Texto que chega depois de a consulta sair do andamento fica marcado como `atrasado` e não entra
   no prontuário. Evolução e finalização esperam todos os blocos.
5. **Prévia ao vivo só visual.** O Realtime (`gpt-live-transcribe`, sem detecção de turno no
   servidor, buffer confirmado a cada pausa do VAD) mostra texto parcial e nunca vira prontuário.
   `OPENAI_REALTIME_PREVIEW=desligado` desliga a prévia.
6. **Avisos ao vivo por SSE.** `GET /api/consultations/:id/events` entrega avisos (`bloco.*`,
   `segmentos.novos`, `interpretacao.*`) ao dono da consulta. Entre processos, os avisos passam
   por `NOTIFY/LISTEN` do Postgres. O aviso só diz o que mudou; a tela busca o estado pelas rotas
   que conferem o dono. Sem SSE, a tela busca o estado a cada 5 s enquanto há trecho pendente.
7. **Novos modelos e diarização atrás de adaptadores.** Padrões: `gpt-transcribe` para os blocos
   e `gpt-live-transcribe` para a prévia. `DiarizationProvider` ganhou `usesAudio`: `openai`
   (acústica, `gpt-4o-transcribe-diarize`, recusa a partir de 26/02/2027) e `contextual`
   (separa os turnos pelo texto já transcrito, sem enviar áudio). Sem configuração, o padrão é
   `openai` até o desligamento e `contextual` depois, sem precisar de deploy na data.

8. **Ambiente reproduzível no GitHub.** `scripts/bootstrap.sh` prepara tudo de forma idempotente
   (verifica Node, Docker, `.env`, dependências, Postgres, bancos, migrações e seed, e cria só o
   que falta). O Codespaces usa o mesmo script pelo `.devcontainer`, e o workflow
   `ambiente.yml` do Actions roda o script do zero, os testes e uma segunda execução que não
   pode criar nada. Motivo: o Docker não funciona no computador de desenvolvimento atual.

9. **Dois ambientes com o mesmo schema** (revisão de 02/12/2026). O Docker não funciona no
   computador de desenvolvimento, então o **dev** volta ao SQLite em arquivo: o `prisma.config.ts`
   gera uma cópia do schema com o provider trocado, `npm run dev` gera o Prisma Client, aplica o
   schema com `db push` e roda a seed, e a outbox é executada por um executor local dentro do
   processo (mesmas políticas de tentativas e de coalescência por consulta). Os avisos ao vivo
   andam pelo próprio processo. O **prod** segue com Postgres 16, migrações, pg-boss e
   `LISTEN/NOTIFY`. O tipo do banco sai da `DATABASE_URL`. O GitHub Actions testa os dois.

## Consequências

- Os invariantes de governança da IA não mudaram: falante autorizado, citação literal,
  quarentena, risco, manual vence IA, consentimento. O worker aplica as mesmas travas da rota
  (dono, consulta em andamento, consentimento vigente, documento disponível); consentimento
  retirado depois da gravação impede que o bloco vá para a IA.
- O dev roda sem Docker; o prod exige Postgres (`npm run ambiente:prod`). Mudança de schema
  precisa de migração gerada num ambiente com Postgres (Codespaces ou Actions) além do `db push` do dev. Sem worker (`JOBS_WORKER=desligado`) os blocos
  ficam guardados, mas ninguém os transcreve.
- Custo: com a prévia ligada há duas transcrições em paralelo (prévia e blocos). A latência do
  texto confirmado passa a ser o tamanho do bloco mais a transcrição (alguns segundos).
- `gpt-transcribe` não documenta logprobs: o filtro de alucinação por confiança só vale para
  `whisper-1` e `gpt-4o-transcribe`; com o modelo novo fica a lista de frases típicas. A eval de
  transcrição mede a diferença.
- A diarização contextual depende do conteúdo da conversa e erra mais em falas curtas e trocas
  rápidas. Os papéis continuam passando pelas regras de confiança e confirmação da revisão final.
- Blocos de áudio seguem o prazo de retenção do áudio da consulta (com retenção legal, ficam). A
  exclusão de paciente agora enfileira também os arquivos de áudio, que antes ficavam órfãos.
- Rotas removidas: `POST /:id/transcribe` e `POST /:id/realtime-transcript`.

## Em aberto

- **Fornecedor acústico de diarização depois de 26/02/2027.** A interface está pronta; falta
  escolher entre um serviço externo (exige avaliar contrato de tratamento de dados de saúde) e um
  modelo próprio (por exemplo pyannote hospedado junto do backend, sem áudio saindo da
  infraestrutura). É decisão de produto e privacidade.
- Fila de envio persistente no navegador (IndexedDB) para sobreviver a uma aba fechada; hoje a
  fila vive na memória e o áudio completo continua sendo a cópia de segurança.
- Armazenamento S3-compatível (MinIO em dev), `jsonb` no lugar de strings JSON e
  OpenTelemetry, previstos no ADR 0001, ficam para as próximas etapas.
