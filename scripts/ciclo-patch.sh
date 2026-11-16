#!/usr/bin/env bash
# Passaggio della notte tra i due job del workflow cloud: il job `notte` (senza permessi di scrittura)
# esporta le modifiche di rami/ e lineage/ in una patch binaria; il job `pubblica` la applica a una
# checkout pulita dello stesso commit. Solo file regolari: link simbolici e submodule fanno fallire.
#
# Uso: scripts/ciclo-patch.sh esporta <file patch>
#        Scrive la patch (file nuovi, modificati, cancellati; binari compresi) solo se ci sono
#        modifiche; senza modifiche non crea il file ed esce con 0. Non tocca l'indice della repo.
#      scripts/ciclo-patch.sh applica <file patch>
#        `git apply --index`: i file finiscono nel working tree e in staging.
# Esce con 1 se qualcosa non va (percorso fuori posto, modo non ammesso, patch non applicabile),
# con 2 per errori d'uso.
set -euo pipefail

uso() { echo "Uso: scripts/ciclo-patch.sh esporta|applica <file patch>" >&2; exit 2; }
[ "$#" -eq 2 ] && [ -n "$2" ] || uso
patch="$2"

# Righe `--raw` (":vecchio nuovo sha sha stato\tpercorso") con un modo diverso da file normale,
# eseguibile o assente (cancellazione), oppure con un percorso fuori da rami/ e lineage/.
voci_non_ammesse() {
  awk -F '\t' '{
    split($1, campi, " ")
    modo = campi[2]
    if ((modo != "100644" && modo != "100755" && modo != "000000") || $2 !~ /^(rami|lineage)\//) print "  " modo " " $2
  }'
}

case "$1" in
  esporta)
    indice="$(mktemp)"
    trap 'rm -f "$indice"' EXIT
    cp "$(git rev-parse --git-path index)" "$indice"
    export GIT_INDEX_FILE="$indice"
    # Solo le cartelle con modifiche: `git add` su un percorso inesistente fallirebbe.
    for cartella in rami lineage; do
      if [ -n "$(git status --porcelain -- "$cartella")" ]; then git add -A -- "$cartella"; fi
    done
    raw="$(git -c core.quotePath=false diff --cached --raw --no-renames HEAD -- rami lineage)"
    if [ -z "$raw" ]; then
      echo "Nessuna modifica in rami/ e lineage/: nessuna patch."
      exit 0
    fi
    fuori="$(printf '%s\n' "$raw" | voci_non_ammesse)"
    if [ -n "$fuori" ]; then
      printf 'Patch rifiutata: voci non ammesse (solo file regolari sotto rami/ e lineage/):\n%s\n' "$fuori" >&2
      exit 1
    fi
    mkdir -p "$(dirname "$patch")"
    git diff --cached --binary --no-renames HEAD -- rami lineage > "$patch"
    echo "Patch: $(printf '%s\n' "$raw" | wc -l | tr -d ' ') file in $patch."
    ;;
  applica)
    [ -s "$patch" ] || { echo "Patch assente o vuota: $patch." >&2; exit 1; }
    git apply --index --whitespace=nowarn "$patch"
    fuori="$(git -c core.quotePath=false diff --cached --raw --no-renames HEAD | voci_non_ammesse)"
    if [ -n "$fuori" ]; then
      printf 'Patch applicata con voci non ammesse:\n%s\n' "$fuori" >&2
      exit 1
    fi
    echo "Patch applicata: $(git diff --cached --name-only HEAD | wc -l | tr -d ' ') file in staging."
    ;;
  *) uso ;;
esac
