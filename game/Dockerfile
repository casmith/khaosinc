# Khaos, Inc. game server. No npm dependencies: node:sqlite needs Node 22.13+.
FROM node:24-alpine
WORKDIR /app
COPY package.json index.html ./
COPY src ./src
COPY server ./server
ENV PORT=8731 HOST=0.0.0.0 DATA_DIR=/data MUSIC_DIR=/music NODE_ENV=production
RUN mkdir -p /data /music && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8731
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8731/healthz || exit 1
CMD ["node", "server/index.mjs"]
