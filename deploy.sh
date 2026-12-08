#!/usr/bin/env bash
# Publica dist/ na Vercel (projeto "descarte") via API. Requer VERCEL_TOKEN.
set -euo pipefail
cd "$(dirname "$0")"
npm run build >/dev/null
cp vercel.json dist/vercel.json
python3 - <<'PY'
import hashlib, json, os, subprocess
tok = os.environ['VERCEL_TOKEN']; files = []
for root, _, fs in os.walk('dist'):
    for f in fs:
        p = os.path.join(root, f); b = open(p, 'rb').read(); sha = hashlib.sha1(b).hexdigest()
        subprocess.run(['curl', '-s', '-X', 'POST', 'https://api.vercel.com/v2/files', '-H', f'Authorization: Bearer {tok}',
                        '-H', 'Content-Type: application/octet-stream', '-H', f'x-vercel-digest: {sha}', '--data-binary', f'@{p}'], check=True, capture_output=True)
        files.append({'file': os.path.relpath(p, 'dist'), 'sha': sha, 'size': len(b)})
body = {'name': 'descarte', 'project': 'descarte', 'target': 'production', 'files': files,
        'projectSettings': {'framework': None, 'buildCommand': None, 'outputDirectory': None, 'installCommand': None}}
r = subprocess.run(['curl', '-s', '-X', 'POST', 'https://api.vercel.com/v13/deployments', '-H', f'Authorization: Bearer {tok}',
                    '-H', 'Content-Type: application/json', '-d', json.dumps(body)], capture_output=True, text=True)
d = json.loads(r.stdout); print(json.dumps({k: d.get(k) for k in ('id', 'url', 'readyState', 'alias', 'error')}))
PY
