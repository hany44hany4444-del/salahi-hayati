#!/bin/sh
set -e
T=$(gcloud auth print-access-token)
R=https://raw.githubusercontent.com/hany44hany4444-del/salahi-hayati/main
curl -s -o /tmp/r.txt $R/firestore.rules
wc -c /tmp/r.txt
jq -Rs '{source:{files:[{name:"firestore.rules",content:.}]}}' /tmp/r.txt > /tmp/b.json
N=$(curl -s -X POST "https://firebaserules.googleapis.com/v1/projects/salahi-hayati-321e7/rulesets" -H "Authorization: Bearer $T" -H "Content-Type: application/json" -d @/tmp/b.json | jq -r '.name // .error.message')
echo "RULESET=$N"
case "$N" in projects/*) ;; *) echo "CREATE_FAILED"; exit 1;; esac
curl -s -X PATCH "https://firebaserules.googleapis.com/v1/projects/salahi-hayati-321e7/releases/cloud.firestore" -H "Authorization: Bearer $T" -H "Content-Type: application/json" -d "{\"release\":{\"name\":\"projects/salahi-hayati-321e7/releases/cloud.firestore\",\"rulesetName\":\"$N\"}}" -w "\nHTTP:%{http_code}\n"
echo DR_DONE
