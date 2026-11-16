#!/usr/bin/env bash
# Gate del diff dell'esecutore cloud (spec §7.2): dopo la notte, le modifiche del working tree
# (tracciate, in staging e file nuovi non ignorati) devono stare tutte sotto rami/ e lineage/.
# Una rinomina conta con entrambi i percorsi.
#
# Uso: scripts/ciclo-gate-diff.sh [cartella della repo, default .]
# Esce con 0 se il diff è ammesso (anche vuoto); con 1 elencando su stderr i percorsi fuori posto;
# con 2 se git status non riesce.
set -euo pipefail

repo="${1:-.}"
stato="$(mktemp)"
trap 'rm -f "$stato"' EXIT

if ! git -C "$repo" status --porcelain=v1 -z --untracked-files=all > "$stato"; then
  echo "gate del diff: git status non riuscito in $repo." >&2
  exit 2
fi

ammessi=0
fuori=0
elenco=""
# Voci «XY percorso» separate da NUL; per rinomine e copie segue un campo con il percorso d'origine.
while IFS= read -r -d '' voce; do
  xy="${voce:0:2}"
  percorsi=("${voce:3}")
  if [[ "$xy" == *R* || "$xy" == *C* ]]; then
    IFS= read -r -d '' origine
    percorsi+=("$origine")
  fi
  for p in "${percorsi[@]}"; do
    case "$p" in
      rami/?* | lineage/?*) ammessi=$((ammessi + 1)) ;;
      *) fuori=$((fuori + 1)); elenco+="  $xy $p"$'\n' ;;
    esac
  done
done < "$stato"

if [ "$fuori" -gt 0 ]; then
  {
    echo "gate del diff: la notte ha toccato $fuori percorsi fuori da rami/ e lineage/; niente commit."
    printf '%s' "$elenco"
  } >&2
  exit 1
fi

if [ "$ammessi" -eq 0 ]; then
  echo "gate del diff: nessuna modifica."
else
  echo "gate del diff: $ammessi percorsi modificati, tutti sotto rami/ e lineage/."
fi
