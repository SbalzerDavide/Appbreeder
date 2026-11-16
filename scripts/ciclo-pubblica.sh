#!/usr/bin/env bash
# Pubblicazione di una notte dell'esecutore cloud: se rami/ o lineage/ sono cambiati, li committa
# (solo loro) come github-actions[bot] con il messaggio «ciclo notturno <data UTC>» e li spinge su
# <branch> di <url>. Se il push è rifiutato fa un solo `git pull --rebase` e un solo nuovo
# tentativo; un rebase in conflitto viene annullato. Da lanciare dopo scripts/ciclo-gate-diff.sh.
#
# Uso: scripts/ciclo-pubblica.sh <url del remoto> <branch>
# L'URL porta le credenziali (in CI: https://x-access-token:<token>@github.com/<repo>.git): non
# viene mai salvato nella configurazione git.
set -euo pipefail

if [ "$#" -ne 2 ] || [ -z "$1" ] || [ -z "$2" ]; then
  echo "Uso: scripts/ciclo-pubblica.sh <url del remoto> <branch>" >&2
  exit 2
fi
url="$1"
branch="$2"

if [ -z "$(git status --porcelain -- rami lineage)" ]; then
  echo "Nessuna modifica in rami/ e lineage/: niente da pubblicare."
  exit 0
fi

git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
# Solo le cartelle con modifiche: `git add` su un percorso inesistente fallirebbe.
for cartella in rami lineage; do
  if [ -n "$(git status --porcelain -- "$cartella")" ]; then git add -A -- "$cartella"; fi
done
git commit -q --no-verify -m "ciclo notturno $(date -u +%Y-%m-%d)"
git log -1 --stat --format='Commit %h: %s'

if git push "$url" "HEAD:$branch"; then
  exit 0
fi

echo "Push rifiutato: un git pull --rebase e un solo nuovo tentativo." >&2
if ! git pull --rebase --no-autostash "$url" "$branch"; then
  git rebase --abort 2>/dev/null || true
  echo "git pull --rebase non riuscito (conflitto o remoto irraggiungibile): niente push." >&2
  exit 1
fi
if ! git push "$url" "HEAD:$branch"; then
  echo "Push rifiutato anche dopo il rebase: la notte resta registrata nel DB ma non pubblicata." >&2
  exit 1
fi
