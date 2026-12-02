#!/usr/bin/env bash
# -----------------------------------------------------------------------------
# Preparação completa do ambiente do Protus (PEP com IA), idempotente.
#
# Cada etapa verifica antes de agir: o que já existe é mantido, só o que falta é
# instalado ou criado. Pode rodar quantas vezes quiser.
#
#   1. sistema e permissões        6. contêiner do Postgres 16 (ou Postgres nativo)
#   2. Node.js 20+                 7. bancos pep e pep_test
#   3. Docker e Docker Compose     8. migrações pendentes (prisma migrate deploy)
#   4. arquivos .env               9. seed de demonstração (dados fictícios)
#   5. dependências npm e Prisma  10. opcional: testes e servidores de desenvolvimento
#
# Feito para Linux (GitHub Codespaces, runners do GitHub Actions, Ubuntu/Debian).
#
# Uso:
#   bash scripts/bootstrap.sh                 prepara tudo
#   bash scripts/bootstrap.sh --rapido        só garante banco, migrações e seed (ao religar)
#   bash scripts/bootstrap.sh --com-testes    também roda os testes (unidade, integração, front)
#   bash scripts/bootstrap.sh --sem-docker    usa Postgres instalado no sistema em vez do Docker
#   bash scripts/bootstrap.sh --subir         ao final, sobe backend e frontend (npm run dev)
# -----------------------------------------------------------------------------
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

RAPIDO=0
COM_TESTES=0
SEM_DOCKER=0
SUBIR=0
for arg in "$@"; do
  case "$arg" in
    --rapido) RAPIDO=1 ;;
    --com-testes) COM_TESTES=1 ;;
    --sem-docker) SEM_DOCKER=1 ;;
    --subir) SUBIR=1 ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    *) echo "Opção desconhecida: $arg (use --help)"; exit 2 ;;
  esac
done

NODE_MIN_MAJOR=20
NODE_INSTALL_MAJOR=22
PG_CONTAINER=protus-postgres
DEFAULT_DB_URL="postgresql://pep:pep_dev@localhost:5432/pep"
DEFAULT_TEST_DB_URL="postgresql://pep:pep_dev@localhost:5432/pep_test"

# --- saída -------------------------------------------------------------------
if [ -t 1 ]; then C_OK=$'\e[32m'; C_NEW=$'\e[36m'; C_WARN=$'\e[33m'; C_ERR=$'\e[31m'; C_B=$'\e[1m'; C_0=$'\e[0m'
else C_OK=''; C_NEW=''; C_WARN=''; C_ERR=''; C_B=''; C_0=''; fi
RESUMO=()
etapa() { echo; echo "${C_B}== $* ==${C_0}"; }
ok()    { echo "  ${C_OK}✓${C_0} $*"; RESUMO+=("✓ $*"); }
novo()  { echo "  ${C_NEW}+${C_0} $*"; RESUMO+=("+ $*"); }
aviso() { echo "  ${C_WARN}!${C_0} $*"; RESUMO+=("! $*"); }
falha() { echo "  ${C_ERR}✗${C_0} $*" >&2; RESUMO+=("✗ $*"); }
morrer() { falha "$*"; imprimir_resumo; exit 1; }
imprimir_resumo() {
  echo; echo "${C_B}== Resumo ==${C_0}"
  for linha in "${RESUMO[@]}"; do echo "  $linha"; done
}
trap 'falha "Erro inesperado na linha $LINENO (comando: $BASH_COMMAND)"; imprimir_resumo' ERR

tem() { command -v "$1" >/dev/null 2>&1; }
# Roda um comando em silêncio; se falhar, mostra o fim da saída e segue para o resumo.
rodar() {
  local nome="$1"; shift
  local log; log="$(mktemp)"
  if "$@" >"$log" 2>&1; then ok "$nome"; else falha "$nome"; tail -n 60 "$log" | sed 's/^/    /'; fi
  rm -f "$log"
}

# --- 1. sistema e permissões -----------------------------------------------
etapa "1. Sistema"
if [ "$(uname -s)" != "Linux" ]; then
  aviso "Sistema $(uname -s): o script foi feito para Linux; etapas de instalação podem não funcionar"
else
  ok "Linux $(. /etc/os-release 2>/dev/null && echo "${PRETTY_NAME:-}")"
fi
SUDO=""
if [ "$(id -u)" -ne 0 ]; then
  if tem sudo && sudo -n true 2>/dev/null; then SUDO="sudo"; ok "sudo sem senha disponível"
  else aviso "sem sudo sem senha: o que exigir instalação no sistema será pulado"; fi
else
  ok "executando como root"
fi
PODE_INSTALAR=0
if tem apt-get && { [ -n "$SUDO" ] || [ "$(id -u)" -eq 0 ]; }; then PODE_INSTALAR=1; fi
APT_ATUALIZADO=0
apt_instalar() {
  [ "$PODE_INSTALAR" -eq 1 ] || return 1
  if [ "$APT_ATUALIZADO" -eq 0 ]; then
    $SUDO env DEBIAN_FRONTEND=noninteractive apt-get update -qq
    APT_ATUALIZADO=1
  fi
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@" >/dev/null
}

# --- 2. Node.js ----------------------------------------------------------------
etapa "2. Node.js ${NODE_MIN_MAJOR}+"
node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
if tem node && [ "$(node_major)" -ge "$NODE_MIN_MAJOR" ]; then
  ok "Node $(node -v) e npm $(npm -v)"
else
  aviso "Node ${NODE_MIN_MAJOR}+ não encontrado ($(node -v 2>/dev/null || echo ausente))"
  if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
    # shellcheck disable=SC1091
    . "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
    nvm install "$NODE_INSTALL_MAJOR" >/dev/null && nvm use "$NODE_INSTALL_MAJOR" >/dev/null
  elif [ "$PODE_INSTALAR" -eq 1 ]; then
    apt_instalar ca-certificates curl gnupg
    curl -fsSL "https://deb.nodesource.com/setup_${NODE_INSTALL_MAJOR}.x" | $SUDO -E bash - >/dev/null
    apt_instalar nodejs
  fi
  if tem node && [ "$(node_major)" -ge "$NODE_MIN_MAJOR" ]; then novo "Node $(node -v) instalado"
  else morrer "não foi possível instalar o Node ${NODE_MIN_MAJOR}+; instale manualmente e rode de novo"; fi
fi

# --- 3. Docker -------------------------------------------------------------------
etapa "3. Docker e Docker Compose"
DOCKER=""
COMPOSE=""
docker_funciona() { $1 info >/dev/null 2>&1; }
if [ "$SEM_DOCKER" -eq 1 ]; then
  aviso "--sem-docker: o banco será o Postgres do sistema"
else
  if ! tem docker; then
    aviso "Docker não encontrado"
    if [ "$PODE_INSTALAR" -eq 1 ]; then
      apt_instalar ca-certificates curl
      curl -fsSL https://get.docker.com | $SUDO sh >/dev/null 2>&1 || apt_instalar docker.io || true
      tem docker && novo "Docker instalado ($(docker --version))"
    fi
  else
    ok "$(docker --version)"
  fi
  if tem docker; then
    if docker_funciona docker; then DOCKER="docker"
    elif [ -n "$SUDO" ] && docker_funciona "$SUDO docker"; then DOCKER="$SUDO docker"
    else
      aviso "serviço do Docker parado; tentando iniciar"
      { $SUDO service docker start || $SUDO systemctl start docker || ($SUDO dockerd >/tmp/dockerd.log 2>&1 &); } >/dev/null 2>&1 || true
      for _ in $(seq 1 20); do
        if docker_funciona docker; then DOCKER="docker"; break; fi
        if [ -n "$SUDO" ] && docker_funciona "$SUDO docker"; then DOCKER="$SUDO docker"; break; fi
        sleep 1
      done
      [ -n "$DOCKER" ] && novo "serviço do Docker iniciado"
    fi
  fi
  if [ -n "$DOCKER" ]; then
    ok "serviço do Docker respondendo"
    if $DOCKER compose version >/dev/null 2>&1; then COMPOSE="$DOCKER compose"
    elif tem docker-compose; then COMPOSE="${SUDO:+$SUDO }docker-compose"
    elif apt_instalar docker-compose-plugin || apt_instalar docker-compose-v2 || apt_instalar docker-compose; then
      if $DOCKER compose version >/dev/null 2>&1; then COMPOSE="$DOCKER compose"; else COMPOSE="${SUDO:+$SUDO }docker-compose"; fi
      novo "Docker Compose instalado"
    fi
    if [ -n "$COMPOSE" ]; then ok "Compose: $($COMPOSE version 2>/dev/null | head -1)"
    else aviso "Docker Compose indisponível; o contêiner será criado com docker run"; fi
  else
    aviso "Docker indisponível neste ambiente; vou usar o Postgres do sistema"
  fi
fi

# --- 4. arquivos .env ------------------------------------------------------------
etapa "4. Arquivos de ambiente"
env_valor() { grep -E "^$1=" "$2" 2>/dev/null | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
env_definir() {
  local chave="$1" valor="$2" arquivo="$3"
  if grep -qE "^${chave}=" "$arquivo"; then
    local tmp; tmp="$(mktemp)"
    awk -v k="$chave" -v v="$valor" 'BEGIN{FS=OFS="="} $1==k {print k "=" v; next} {print}' "$arquivo" > "$tmp"
    cat "$tmp" > "$arquivo"; rm -f "$tmp"
  else
    printf '%s=%s\n' "$chave" "$valor" >> "$arquivo"
  fi
}
if [ -f .env ]; then ok ".env já existe (mantido)"
else cp .env.EXAMPLE .env; novo ".env criado a partir do .env.EXAMPLE"; fi

# Chaves novas do exemplo que ainda não estão no .env (sem mexer nas existentes).
faltando=0
while IFS= read -r linha; do
  chave="${linha%%=*}"
  if ! grep -qE "^${chave}=" .env; then printf '%s\n' "$linha" >> .env; faltando=$((faltando + 1)); fi
done < <(grep -E '^[A-Z][A-Z0-9_]*=' .env.EXAMPLE)
if [ "$faltando" -gt 0 ]; then novo "$faltando variável(is) nova(s) acrescentada(s) ao .env"; else ok "todas as variáveis do exemplo presentes"; fi

case "$(env_valor DATABASE_URL .env)" in
  postgres*) ok "DATABASE_URL aponta para Postgres" ;;
  *) env_definir DATABASE_URL "\"$DEFAULT_DB_URL\"" .env; novo "DATABASE_URL trocada para o Postgres (este é o ambiente de prod; o dev usa SQLite)" ;;
esac
[ -n "$(env_valor TEST_DATABASE_URL .env)" ] || { env_definir TEST_DATABASE_URL "\"$DEFAULT_TEST_DB_URL\"" .env; novo "TEST_DATABASE_URL definida"; }
JWT="$(env_valor JWT_SECRET .env)"
if [ -z "$JWT" ] || [[ "$JWT" == troque-por* ]]; then
  env_definir JWT_SECRET "$(node -e 'console.log(require("crypto").randomBytes(48).toString("hex"))')" .env
  novo "JWT_SECRET gerado (aleatório, só deste ambiente)"
else
  ok "JWT_SECRET já definido"
fi
[ -n "$(env_valor SEED_DEMO_PASSWORD .env)" ] || { env_definir SEED_DEMO_PASSWORD "$(env_valor SEED_DEMO_PASSWORD .env.EXAMPLE)" .env; novo "SEED_DEMO_PASSWORD definida"; }
if [ -z "$(env_valor OPENAI_API_KEY .env)" ] && [ -z "${OPENAI_API_KEY:-}" ]; then
  aviso "OPENAI_API_KEY vazia: o app sobe, mas transcrição e IA não funcionam (configure como secret)"
fi

if [ -f frontend/.env.local ]; then ok "frontend/.env.local já existe (mantido)"
else cp frontend/.env.example frontend/.env.local; novo "frontend/.env.local criado"; fi

# GitHub Codespaces: frontend e backend em endereços públicos diferentes. O Next repassa
# /api para o backend (API_PROXY_TARGET) e o navegador fala só com a origem do frontend.
if [ -n "${CODESPACE_NAME:-}" ] && [ -n "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]; then
  FRONT_URL="https://${CODESPACE_NAME}-3001.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
  env_definir NEXT_PUBLIC_API_URL "$FRONT_URL" frontend/.env.local
  env_definir API_PROXY_TARGET "http://localhost:3000" frontend/.env.local
  FRONTEND_ATUAL="$(env_valor FRONTEND_URL .env)"
  case ",$FRONTEND_ATUAL," in
    *",$FRONT_URL,"*) ;;
    *) env_definir FRONTEND_URL "${FRONTEND_ATUAL:+$FRONTEND_ATUAL,}$FRONT_URL" .env ;;
  esac
  ok "Codespaces: frontend em $FRONT_URL com /api repassado ao backend"
fi

# Só o que as próximas etapas usam; o resto o backend e o Prisma leem do próprio .env.
# Variáveis já definidas no ambiente (secrets do GitHub, por exemplo) têm prioridade.
for chave in DATABASE_URL TEST_DATABASE_URL SEED_DEMO_EMAIL; do
  if [ -z "${!chave:-}" ]; then export "$chave=$(env_valor "$chave" .env)"; fi
done

# --- 5. dependências -------------------------------------------------------------
etapa "5. Dependências npm e Prisma Client"
if [ "$RAPIDO" -eq 1 ] && [ -d node_modules ]; then
  ok "node_modules presente (modo rápido)"
elif [ -d node_modules ] && [ -f node_modules/.package-lock.json ] && [ node_modules/.package-lock.json -nt package-lock.json ]; then
  ok "node_modules em dia com o package-lock.json"
else
  npm ci --no-audit --no-fund --loglevel=error
  novo "dependências instaladas (npm ci)"
fi
npm run db:generate --silent >/dev/null
ok "Prisma Client gerado"

# --- 6. Postgres -----------------------------------------------------------------
etapa "6. Postgres 16"
DB_URL="${DATABASE_URL:-$DEFAULT_DB_URL}"
url_parte() { node -e 'const u=new URL(process.argv[1]); const p={user:decodeURIComponent(u.username),pass:decodeURIComponent(u.password),host:u.hostname,port:u.port||"5432",db:u.pathname.slice(1)}; console.log(p[process.argv[2]])' "$DB_URL" "$1"; }
DB_USER="$(url_parte user)"; DB_PASS="$(url_parte pass)"; DB_HOST="$(url_parte host)"; DB_PORT="$(url_parte port)"
banco_responde() {
  node -e '
    const { Client } = require(require.resolve("pg", { paths: [process.cwd() + "/backend", process.cwd()] }))
    const c = new Client({ connectionString: process.argv[1], connectionTimeoutMillis: 2000 })
    c.connect().then(() => c.end()).then(() => process.exit(0), () => process.exit(1))
  ' "$(node -e 'const u=new URL(process.argv[1]); u.pathname="/postgres"; console.log(u.toString())' "$DB_URL")" >/dev/null 2>&1
}
pg_admin() {
  if [ "$(id -u)" -eq 0 ]; then runuser -u postgres -- "$@"; else sudo -u postgres "$@"; fi
}
esperar_banco() {
  for _ in $(seq 1 60); do banco_responde && return 0; sleep 1; done
  return 1
}

if banco_responde; then
  ok "Postgres já responde em ${DB_HOST}:${DB_PORT}"
elif [ -n "$DOCKER" ]; then
  estado="$($DOCKER inspect -f '{{.State.Status}}' "$PG_CONTAINER" 2>/dev/null || echo ausente)"
  case "$estado" in
    running) ok "contêiner $PG_CONTAINER em execução" ;;
    ausente)
      if [ -n "$COMPOSE" ]; then $COMPOSE up -d postgres >/dev/null
      else
        $DOCKER volume create protus-pgdata >/dev/null
        $DOCKER run -d --name "$PG_CONTAINER" --restart unless-stopped \
          -e POSTGRES_USER=pep -e POSTGRES_PASSWORD=pep_dev -e POSTGRES_DB=pep \
          -p "${PEP_DB_PORT:-5432}:5432" -v protus-pgdata:/var/lib/postgresql/data \
          -v "$ROOT/backend/prisma/docker-init:/docker-entrypoint-initdb.d:ro" postgres:16-alpine >/dev/null
      fi
      novo "contêiner $PG_CONTAINER criado (postgres:16-alpine)" ;;
    *) $DOCKER start "$PG_CONTAINER" >/dev/null; novo "contêiner $PG_CONTAINER religado (estava $estado)" ;;
  esac
  esperar_banco && ok "Postgres pronto" || morrer "o Postgres do contêiner não respondeu em 60 s (veja: $DOCKER logs $PG_CONTAINER)"
else
  # Sem Docker: Postgres do sistema.
  if ! tem pg_ctlcluster && ! tem psql; then
    aviso "Postgres não instalado no sistema"
    apt_instalar postgresql postgresql-contrib || morrer "não foi possível instalar o Postgres (sem apt/sudo)"
    novo "Postgres instalado via apt ($(psql --version))"
  else
    ok "Postgres do sistema: $(psql --version 2>/dev/null || echo instalado)"
  fi
  { $SUDO service postgresql start || $SUDO systemctl start postgresql; } >/dev/null 2>&1 || true
  # Papel da aplicação, criado só se faltar.
  if ! pg_admin psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='${DB_USER}'" | grep -q 1; then
    pg_admin psql -qc "CREATE ROLE \"${DB_USER}\" LOGIN PASSWORD '${DB_PASS//\'/\'\'}' CREATEDB"
    novo "papel ${DB_USER} criado no Postgres"
  else
    ok "papel ${DB_USER} já existe"
  fi
  esperar_banco && ok "Postgres pronto" || morrer "o Postgres do sistema não respondeu em ${DB_HOST}:${DB_PORT}"
  PG_MAJOR="$(psql --version 2>/dev/null | grep -oE '[0-9]+' | head -1 || true)"
  [ "${PG_MAJOR:-16}" -ge 16 ] || aviso "Postgres ${PG_MAJOR} instalado; o projeto mira o 16, mas as migrações funcionam"
fi

# --- 7. bancos ---------------------------------------------------------------------
etapa "7. Bancos da aplicação e de testes"
(cd backend && npx tsx src/scripts/ensure-databases.ts)

# --- 8. migrações -------------------------------------------------------------------
etapa "8. Migrações"
STATUS="$(cd backend && npx prisma migrate status 2>&1 || true)"
if echo "$STATUS" | grep -q "Database schema is up to date"; then
  ok "nenhuma migração pendente"
else
  (cd backend && npx prisma migrate deploy) | grep -E "Applying|applied|No pending" | sed 's/^/  /' || true
  novo "migrações aplicadas"
fi
if [ -n "${TEST_DATABASE_URL:-}" ]; then
  (cd backend && DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy >/dev/null)
  ok "banco de testes com as migrações em dia"
fi

# --- 9. seed --------------------------------------------------------------------------
etapa "9. Seed de demonstração"
# O seed é idempotente: cria o que falta e não duplica.
npm run db:seed --silent | sed 's/^/  /'
ok "usuário de demonstração: ${SEED_DEMO_EMAIL:-demo@protus.local} (senha em SEED_DEMO_PASSWORD do .env)"

# --- 10. testes e servidores ---------------------------------------------------------
if [ "$COM_TESTES" -eq 1 ]; then
  etapa "10. Testes"
  rodar "backend: testes de unidade" npm test --workspace=backend
  rodar "backend: integração com Postgres" npm run test:integracao --workspace=backend
  rodar "backend: build (tipos)" npm run build --workspace=backend
  rodar "frontend: lint" npm run lint --workspace=frontend
  rodar "frontend: testes" npm test --workspace=frontend
fi

imprimir_resumo
trap - ERR
if printf '%s\n' "${RESUMO[@]}" | grep -q '^✗'; then exit 1; fi

if [ "$SUBIR" -eq 1 ]; then
  echo; echo "Subindo backend (3000) e frontend (3001). Ctrl+C para parar."
  exec npm run dev
else
  echo; echo "Pronto. Para usar: npm run dev  (backend 3000, frontend 3001)"
fi
