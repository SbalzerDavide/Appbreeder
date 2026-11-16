#!/usr/bin/env bash
# Pubblicazione di una notte dell'esecutore cloud (job `pubblica`, dopo scripts/ciclo-patch.sh
# applica e scripts/ciclo-gate-diff.sh): se rami/ o lineage/ sono cambiati li committa (solo loro)
# come github-actions[bot] con il messaggio «ciclo notturno <data UTC>» e li spinge su
# refs/heads/<branch> di <url>. Se il push è rifiutato fa un solo `git pull --rebase` e un solo
# nuovo tentativo; un rebase in conflitto viene annullato.
#
# Uso: [CICLO_PUSH_TOKEN=<token>] scripts/ciclo-pubblica.sh <url del remoto> <branch>
# Il token (in CI il GITHUB_TOKEN) non va mai in argv, nell'URL, nella configurazione git o nel
# reflog: arriva a git come intestazione HTTP via GIT_CONFIG_COUNT/KEY/VALUE nell'ambiente, ed è
# mascherato nel log di GitHub Actions con ::add-mask::.
set -euo pipefail

if [ "$#" -ne 2 ] || [ -z "$1" ] || [ -z "$2" ]; then
  echo "Uso: [CICLO_PUSH_TOKEN=<token>] scripts/ciclo-pubblica.sh <url del remoto> <branch>" >&2
  exit 2
fi
url="$1"
ref="refs/heads/$2"

if [ -n "${CICLO_PUSH_TOKEN:-}" ]; then
  basic="$(printf 'x-access-token:%s' "$CICLO_PUSH_TOKEN" | base64 | tr -d '\n')"
  echo "::add-mask::$basic"
  export GIT_CONFIG_COUNT=1
  export GIT_CONFIG_KEY_0='http.https://github.com/.extraheader'
  export GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $basic"
  unset CICLO_PUSH_TOKEN basic
fi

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

# Ultima difesa prima del commit: in staging solo file regolari sotto rami/ e lineage/.
fuori="$(git -c core.quotePath=false diff --cached --raw --no-renames | awk -F '\t' '{
  split($1, campi, " ")
  modo = campi[2]
  if ((modo != "100644" && modo != "100755" && modo != "000000") || $2 !~ /^(rami|lineage)\//) print "  " modo " " $2
}')"
if [ -n "$fuori" ]; then
  printf 'In staging ci sono voci fuori da rami/ e lineage/ o non regolari: niente commit.\n%s\n' "$fuori" >&2
  exit 1
fi

git commit -q --no-verify -m "ciclo notturno $(date -u +%Y-%m-%d)"
git log -1 --stat --format='Commit %h: %s'

if git push "$url" "HEAD:$ref"; then
  exit 0
fi

echo "Push rifiutato: un git pull --rebase e un solo nuovo tentativo." >&2
if ! git pull --rebase --no-autostash "$url" "$ref"; then
  git rebase --abort 2>/dev/null || true
  echo "git pull --rebase non riuscito (conflitto o remoto irraggiungibile): niente push." >&2
  exit 1
fi
if ! git push "$url" "HEAD:$ref"; then
  echo "Push rifiutato anche dopo il rebase: la notte resta registrata nel DB ma non pubblicata." >&2
  exit 1
fi
