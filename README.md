# PEP IA — prontuário eletrônico assistido por IA

Beta experimental em português do Brasil. Todo atendimento usa o motor de
formulários clínicos dinâmicos, com definições versionadas por especialidade.

> Não homologado para uso clínico real. Use somente dados fictícios ou um piloto
> controlado até concluir revisão jurídica, RIPD, validação profissional e política
> de fornecedores.

## O que está disponível

- autenticação e isolamento dos dados por profissional;
- agenda mensal, semanal e linha do tempo diária;
- **Formulários** (`/formularios`) com rascunho, cópia, publicação imutável,
  formulário padrão, arquivamento e histórico;
- editor visual com canvas livre, prevenção de sobreposição, redimensionamento,
  desfazer/refazer e reflow mobile;
- presets iniciais de **Clínica Geral** e **Psicologia**, cada um com documento
  compartilhável e registro restrito;
- arquitetura preparada para cadastrar novas especialidades e novos formulários;
- pinagem da versão publicada ao agendar e troca auditada somente antes do início;
- campos e abas renderizados pelo schema publicado, com autosave otimista;
- consentimentos de áudio, transcrição/IA e participantes;
- evidência literal por campo, identificação de vozes, quarentena e revisão humana;
- evolução em SOAP, DAP ou BIRP, inclusive fluxo manual;
- exportações separadas e retenção por classe documental;
- criptografia de áudio e conteúdo restrito em repouso em produção.

A IA é sempre assistente. Conteúdo crítico, risco, hipóteses, condutas,
diagnósticos, avaliações e referências farmacológicas exigem revisão profissional.

## Requisitos

- Node.js 20 ou superior (exigência do Fastify 5);
- npm;
- Docker (para o Postgres 16 local) ou um Postgres 16 já instalado;
- chave da OpenAI para transcrição e IA.

## Instalação e execução

Na raiz do monorepo:

```bash
npm install
npm run setup   # sobe o Postgres (docker compose), aplica as migrações e cria os dados fictícios
npm run dev
```

- frontend: <http://localhost:3001>
- backend: <http://localhost:3000>
- usuário de demonstração: `SEED_DEMO_EMAIL` / `SEED_DEMO_PASSWORD` do `.env` (dados fictícios)

O backend já sobe com o worker embutido (fila de tarefas, transcrição dos blocos de áudio e
interpretação). Para rodar o worker em outro processo, use `JOBS_WORKER=separado` na API e
`npm run worker --workspace=backend`.

Comandos do banco: `npm run db:up` / `db:down` (contêiner), `db:migrate` (cria uma migração
nova a partir do schema), `db:deploy` (aplica as pendentes), `db:seed` e `db:reset` (apaga
tudo e recria com o seed).

Também é possível iniciar separadamente com `npm run dev:backend` e
`npm run dev:frontend`.

## No GitHub (Codespaces e Actions)

Sem Docker na máquina, o projeto roda inteiro no GitHub. A peça central é
[`scripts/bootstrap.sh`](./scripts/bootstrap.sh) (`npm run ambiente`): ela confere cada parte e
instala ou cria só o que falta. Pode rodar quantas vezes quiser.

| Etapa | Se já existe | Se falta |
|---|---|---|
| Node.js 20+ | mantém | instala o Node 22 (nvm ou NodeSource) |
| Docker e Compose | usa; liga o serviço se estiver parado | instala; sem Docker, usa o Postgres do sistema |
| `.env` e `frontend/.env.local` | mantém os valores e só acrescenta variáveis novas | cria a partir dos exemplos; gera `JWT_SECRET` |
| Dependências npm | mantém se estão em dia com o `package-lock.json` | `npm ci` |
| Postgres 16 | usa o que responder em `DATABASE_URL` | cria ou religa o contêiner `protus-postgres` |
| Bancos `pep` e `pep_test` | mantém | cria |
| Migrações | nada a fazer | `prisma migrate deploy` |
| Seed de demonstração | não duplica | cria usuário, pacientes e consultas fictícios |

Opções: `--rapido` (só banco, migrações e seed), `--com-testes`, `--sem-docker`, `--subir`.

- **Codespaces**: "Code" → "Codespaces" → "Create codespace on main". O
  [`.devcontainer`](./.devcontainer/devcontainer.json) traz Node 22 e Docker, roda a preparação na
  criação e a versão rápida a cada religada. Depois, `npm run dev`; a porta 3001 abre o frontend,
  que repassa `/api` ao backend. Cadastre `OPENAI_API_KEY` em Settings → Codespaces → Secrets.
- **Actions**: [`.github/workflows/ambiente.yml`](./.github/workflows/ambiente.yml) roda a
  preparação do zero num runner Ubuntu, os testes (inclusive a integração com Postgres), confere
  que a segunda execução não cria nada novo e faz o build do frontend. Roda em push na `main`,
  em pull request e manualmente ("Run workflow").

## Variáveis de ambiente

Copie `.env.EXAMPLE` para `.env` e revise, no mínimo:

| Variável | Uso |
|---|---|
| `OPENAI_API_KEY` | Transcrição e assistência clínica |
| `DATA_ENCRYPTION_KEY` | Chave de 32 bytes para dados sensíveis; obrigatória em produção |
| `DATABASE_URL` | Postgres 16; o padrão bate com o `docker-compose.yml` |
| `JOBS_WORKER` | `embutido` (padrão), `separado` ou `desligado` |
| `NEXT_PUBLIC_API_URL` | URL pública do backend, padrão `http://localhost:3000`; vai em `frontend/.env.local` (modelo em `frontend/.env.example`) |

Consulte [`.env.EXAMPLE`](./.env.EXAMPLE) para os modelos de IA e demais opções. A retenção é configurada na tela de Configurações.

## Arquitetura

> 📖 Documentação completa por camadas, função a função, no **[wiki de desenvolvedor](./docs/wiki/README.md)**.

O repositório é um monorepo npm com:

- `backend/`: Fastify 5, Prisma 6, Postgres 16, pg-boss e SDK OpenAI, organizado em
  `src/modules/*` (auth, pacientes, agenda, formulários, consultas, captura, retenção) e
  `src/platform/*` (outbox, fila, avisos ao vivo);
- `frontend/`: Next.js 15, React 19, TanStack Query e Tailwind;
- `backend/src/services/clinical-forms.service.ts`: contrato, validação e manifesto;
- `backend/src/presets/psychology-form.preset.ts`: formulário base de Psicologia;
- `backend/src/presets/general-clinic-form.preset.ts`: formulário base de Clínica Geral;
- `frontend/src/components/forms/`: gerenciador e editor de formulários;
- `frontend/src/components/consultation/dynamic/`: consulta, evidências e revisão.

Cada versão publicada armazena uma definição canônica e um manifesto de runtime.
Consultas ficam pinadas nessa versão; uma publicação futura não altera consultas
já agendadas.

## Validação

```bash
npm run db:generate
npm run db:deploy
npm run build --workspace=backend
npm test --workspace=backend
npm run test:integracao --workspace=backend   # precisa do Postgres (npm run db:up)
npm run lint --workspace=frontend
npm test --workspace=frontend
npm run build --workspace=frontend
npm run test:e2e --workspace=frontend
```

## Segurança operacional

- nenhum valor de IA é aceito sem campo permitido, tipo válido, falante autorizado
  e citação literal no segmento normalizado;
- falas desconhecidas não alimentam o prontuário nem documentos finais;
- conteúdo manual prevalece e nunca é apagado silenciosamente;
- correções de documentos confirmados geram adendo imutável;
- exportações compartilháveis nunca incluem o registro restrito;
- áudio não é permanente: o prazo é configurável e executado pelo motor de retenção.
