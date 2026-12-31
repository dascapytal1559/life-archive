# The site host's image, for both its sets (docs/site-host.md): a logged-out visit's container, thrown away when its
# session ends (gate.sh); and the signed-in set's browser (browserd.ts, long-running) and each of its sessions' bridge
# (signed-in-gate.sh). It holds Node (for session.ts and browserd.ts), curl, Chromium with a display of its own (Xvfb),
# the view's x11vnc and noVNC, and fonts for every script a page may use, and yt-dlp's Linux build, pinned by version and by the SHA-256 its release publishes
# (the same version modules/inspirations/server/visits/ytdlp.ts pins). No secret is in it or ever given to it.
# npm run site-host -- deploy <ssh host> builds it on the host (server/siteHost/deploy.ts).
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

# What deploy.ts removes, and nothing else, once a new build leaves an old one with no name.
LABEL life-archive.site-visits=1

ARG YT_DLP_VERSION=2026.10.26
ARG YT_DLP_SHA256=767ba9dce7052aa196f8b12652f433d76de128ba168966fa84b6394d5e6c6795

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl chromium xvfb xauth x11vnc novnc websockify fonts-liberation fonts-noto-core fonts-noto-cjk fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL -o /usr/local/bin/yt-dlp "https://github.com/yt-dlp/yt-dlp/releases/download/${YT_DLP_VERSION}/yt-dlp_linux" \
 && echo "${YT_DLP_SHA256}  /usr/local/bin/yt-dlp" | sha256sum -c - \
 && chmod 755 /usr/local/bin/yt-dlp

# A user of its own, and the work folder each session's empty volume is made from (its owner carried over).
RUN groupadd -g 1480 visits && useradd -u 1480 -g 1480 -d /work -M -s /usr/sbin/nologin visits \
 && mkdir -p /work && chown 1480:1480 /work && chmod 700 /work

# Chromium's policy, for every browser of the image (chromium-policy.json): the last session restored on a start, so a
# site's sign-in outlives a restart of the signed-in set's browser; no saved passwords or card details, no sync, no
# Google sign-in. The password a job needs is the bridge's to type (login.ts), and nothing else of its owner's is here.
COPY chromium-policy.json /etc/chromium/policies/managed/life-archive.json
COPY asks.ts bridgeCore.ts browser.ts browserd.ts cardFill.ts cdp.ts frame.ts handover.ts lock.ts login.ts makeKey.ts outline.ts ownerAsks.ts roundBridge.ts seal.ts session.ts signIn.ts /app/

USER 1480:1480
WORKDIR /work
ENV HOME=/work LANG=C.UTF-8
CMD ["node", "--disable-warning=ExperimentalWarning", "/app/session.ts"]
