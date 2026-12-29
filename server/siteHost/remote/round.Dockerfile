# A round's container on the site host (docs/site-host.md's "Rounds"): the Codex CLI, pinned, and nothing else of the
# owner's. It runs one round (signed-in-gate.sh's `round start`) with its playbook as the prompt, and reaches the
# signed-in browser only through the round's bridge (roundBridge.ts), over a network of the round's own that it shares
# with its bridge alone (never the browser's); its other network reaches the public internet alone, for the model. Its one folder is Codex's own sign-in (CODEX_HOME), made by a
# device-code sign-in. npm run site-host -- deploy builds it (server/siteHost/deploy.ts).
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

LABEL life-archive.site-visits=1

ARG CODEX_VERSION=0.172.0
# The model's addresses are https: the system's certificate authorities, which the slim image leaves out.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install -g --no-audit --no-fund "@openai/codex@${CODEX_VERSION}" && npm cache clean --force

RUN groupadd -g 1484 round && useradd -u 1484 -g 1484 -d /codex -M -s /usr/sbin/nologin round && mkdir -p /codex /work && chown 1484:1484 /codex /work

USER 1484:1484
WORKDIR /work
ENV HOME=/codex CODEX_HOME=/codex LANG=C.UTF-8
ENTRYPOINT ["codex"]
