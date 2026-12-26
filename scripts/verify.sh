#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== [1/5] Mock Server Contract v1 Tests (pytest) ==="
"$ROOT_DIR/.venv/bin/pytest" -v "$ROOT_DIR/mock-server/tests"

echo "=== [2/5] Export OpenAPI 3.1 Contract Spec ==="
PYTHONPATH="$ROOT_DIR/mock-server" "$ROOT_DIR/.venv/bin/python" - <<'PY'
import json
from app.main import app
spec = app.openapi()
with open('docs/openapi-contract-v1.json', 'w', encoding='utf-8') as f:
    json.dump(spec, f, ensure_ascii=False, indent=2)
print(f"Exported {len(spec['paths'])} Contract v1 OpenAPI paths -> docs/openapi-contract-v1.json")
PY

echo "=== [3/5] H5 Unit & Component Tests (Vitest) ==="
(cd "$ROOT_DIR/h5" && npm run test:unit)

echo "=== [4/5] H5 Production Build & Gzip Bundle Size ==="
(cd "$ROOT_DIR/h5" && npm run build)
node - <<'JS'
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const distDir = path.resolve('h5/dist/assets');
let totalRaw = 0;
let totalGzip = 0;
for (const file of fs.readdirSync(distDir)) {
  const buf = fs.readFileSync(path.join(distDir, file));
  const gz = zlib.gzipSync(buf, { level: 9 });
  totalRaw += buf.length;
  totalGzip += gz.length;
  console.log(`  ${file}: ${(buf.length / 1024).toFixed(2)} KB raw | ${(gz.length / 1024).toFixed(2)} KB gzip`);
}
console.log(`TOTAL ASSETS: ${(totalRaw / 1024).toFixed(2)} KB raw | ${(totalGzip / 1024).toFixed(2)} KB gzip`);
JS

echo "=== [5/5] Full-Stack Playwright E2E Suite (Mock API + Vite Preview) ==="
PYTHONPATH="$ROOT_DIR/mock-server" "$ROOT_DIR/.venv/bin/uvicorn" app.main:app --host 127.0.0.1 --port 8000 >/tmp/rider-h5-mock.log 2>&1 &
MOCK_PID=$!
(cd "$ROOT_DIR/h5" && npx vite preview --host 127.0.0.1 --port 4173 >/tmp/rider-h5-web.log 2>&1) &
WEB_PID=$!

cleanup() {
  kill "$MOCK_PID" "$WEB_PID" 2>/dev/null || true
}
trap cleanup EXIT

for _ in $(seq 1 30); do
  if curl -sf http://127.0.0.1:8000/healthz >/dev/null && curl -sf http://127.0.0.1:4173 >/dev/null; then
    break
  fi
  sleep 0.5
done

(cd "$ROOT_DIR/h5" && E2E_BASE_URL=http://127.0.0.1:4173 npm run test:e2e)
echo "=== ALL VERIFICATION CHECKS PASSED ==="
