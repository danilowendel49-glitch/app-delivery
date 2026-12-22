#!/bin/bash
# Monta um banco de teste num Postgres comum, sem Docker, quando o `pnpm db:start` não consegue baixar as imagens.
# Precisa de: Postgres 16 ou mais novo ligado, com PostGIS e pgTAP instalados
#   (Ubuntu: sudo apt-get install postgresql-16-postgis-3 postgresql-16-pgtap && sudo pg_ctlcluster 16 main start).
# Uso: bash scripts/banco-sem-docker/montar.sh      (recria o banco "scratch" com todas as migrações e a semente)
# Não substitui o teste oficial (`pnpm db:test`, que roda na Verificação do GitHub): aqui o login do Supabase é imitado.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
R="$HERE/../../supabase"
P="sudo -u postgres psql -X -q -v ON_ERROR_STOP=1"
TMP="$(mktemp -d)"; chmod a+rx "$TMP"
$P -d postgres -c "drop database if exists scratch" -c "create database scratch"
$P -d scratch -f "$HERE/supabase-de-mentira.sql" > /dev/null 2>&1
for f in "$R"/migrations/*.sql; do
  # pg_net e pg_cron não existem fora do Supabase: a imitação cria funções vazias no lugar
  sed -E 's/^create extension if not exists (pg_net|pg_cron)[^;]*;//' "$f" > "$TMP/cur.sql"; chmod a+r "$TMP/cur.sql"
  $P -d scratch -f "$TMP/cur.sql" > "$TMP/log" 2>&1 || { echo "FALHOU $f"; tail -5 "$TMP/log"; exit 1; }
done
for f in "$R"/seed/*.sql; do
  $P -d scratch -f "$f" > "$TMP/log" 2>&1 || { echo "FALHOU $f"; tail -5 "$TMP/log"; exit 1; }
done
echo "Banco scratch pronto. Rode: bash scripts/banco-sem-docker/testar.sh"
