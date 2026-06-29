#!/bin/sh
set -e

ENV_JS="/app/frontend/public/env.js"

cat > "$ENV_JS" << EOF
window._ENV_CLIENT_ID = '${AZURE_CLIENT_ID}';
window._ENV_TENANT_ID = '${AZURE_TENANT_ID}';
EOF

echo "Runtime env.js written."
exec node /app/backend/server.js
