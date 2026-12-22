#!/bin/bash
# Roda os testes do banco no banco "scratch" (veja montar.sh) e mostra só as falhas.
# Uso: bash scripts/banco-sem-docker/testar.sh [arquivos de teste]   (sem arquivos, roda todos)
HERE="$(cd "$(dirname "$0")" && pwd)"
[ $# -eq 0 ] && set -- "$HERE"/../../supabase/tests/database/*.sql
fail=0
for f in "$@"; do
  out=$(sudo -u postgres psql -X -q -A -t -d scratch -f "$f" 2>&1)
  bad=$(echo "$out" | grep -E "^not ok|ERROR|Looks like|^#" | head -20)
  n=$(echo "$out" | grep -cE "^ok ")
  if [ -n "$bad" ]; then fail=1; echo "== $(basename "$f"): $n ok, COM FALHA"; echo "$bad"; else echo "== $(basename "$f"): $n ok"; fi
done
exit $fail
