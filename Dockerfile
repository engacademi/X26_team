FROM node:24-bookworm-slim
WORKDIR /app
ENV FIK_HOSTED=1 NEXT_TELEMETRY_DISABLED=1

RUN apt-get update && apt-get install -y --no-install-recommends python3-venv ca-certificates && rm -rf /var/lib/apt/lists/*
COPY api/requirements.txt api/requirements.txt
RUN python3 -m venv /opt/health && /opt/health/bin/pip install --no-cache-dir -r api/requirements.txt
COPY studio/package.json studio/package-lock.json studio/
RUN npm ci --prefix studio
COPY api/main.py api/main.py
COPY studio studio
RUN node studio/scripts/setup-solidcraft.mjs && npm run build --prefix studio
ENV NODE_ENV=production
USER node
# Railway routes its public port to the Studio app. FIK_DEV_TOKEN must be set as a Railway variable
# for VoiceOS commands. The DB health service stays on loopback.
CMD ["bash", "-c", "/opt/health/bin/uvicorn api.main:app --host 127.0.0.1 --port 8119 & npm start --prefix studio -- -H 0.0.0.0 -p \"${PORT:-3000}\" & wait -n"]
