FROM node:24-bookworm-slim
WORKDIR /app
ENV FIK_HOSTED=1 NEXT_TELEMETRY_DISABLED=1

RUN apt-get update && apt-get install -y --no-install-recommends python3-venv ca-certificates && rm -rf /var/lib/apt/lists/*
COPY api/requirements.txt api/requirements.txt
RUN python3 -m venv /opt/health && /opt/health/bin/pip install --no-cache-dir -r api/requirements.txt
COPY package.json package-lock.json ./
RUN npm ci
COPY api/main.py api/main.py
COPY app app
COPY contracts contracts
COPY lib lib
COPY next.config.mjs ./
COPY public/rehearsal public/rehearsal
COPY scripts scripts
COPY studio/lib studio/lib
COPY studio/scripts studio/scripts
RUN npm run build && rm -rf studio/public/solidcraft
ENV NODE_ENV=production
USER node
# Railway routes its public port to Next. The existing DB health service
# stays on loopback, reachable through the authenticated /health endpoint.
CMD ["bash", "-c", "/opt/health/bin/uvicorn api.main:app --host 127.0.0.1 --port 8119 & node node_modules/next/dist/bin/next start -H 0.0.0.0 -p \"${PORT:-3000}\" & wait -n"]
