#!/usr/bin/env bash
set -e
cd -- "$(dirname -- "$0")"
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo "Install Node.js 22.13+ (Node 24 LTS recommended), then run again."
  exit 1
fi
node -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<13)){console.error("Node.js 22.13+ required");process.exit(1)}'
if [ ! -d node_modules ]; then npm ci --no-audit --no-fund; fi
npm run build
echo "Open the host URL printed below. Keep this terminal open."
npm start
