#!/usr/bin/env bash
# uso: ./q.sh "select 1"   ou   ./q.sh -f arquivo.sql
if [ "$1" = "-f" ]; then SQL=$(cat "$2"); else SQL="$1"; fi
python3 -c 'import json,sys;print(json.dumps({"query":sys.argv[1]}))' "$SQL" | curl -s -X POST https://api.supabase.com/v1/projects/ckesufzetlnrzqyjwpbm/database/query -H "Content-Type: application/json" -d @-
echo
