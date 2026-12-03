# Hamsi in a container. PostgreSQL runs elsewhere; DATABASE_URL says where.
#
#   docker build -t hamsi .
#   docker run -d --name hamsi -p 4747:4747 -v hamsi-data:/data \
#     -e DATABASE_URL=postgres://hamsi:secret@db.example.com:5432/hamsi \
#     -e HAMSI_BASE_URL=https://hamsi.example.com -e TZ=Europe/Istanbul hamsi
#   docker logs hamsi        # the first-run setup code
FROM node:22-alpine

# Time zone data, so TZ=Europe/Istanbul (and friends) work for reports.
RUN apk add --no-cache tzdata

WORKDIR /app
COPY package.json package-lock.json README.md ./
RUN npm ci --omit=dev && npm cache clean --force
COPY bin ./bin
COPY src ./src
COPY web ./web
COPY kit ./kit

ENV NODE_ENV=production \
    HAMSI_DATA_DIR=/data \
    HAMSI_HOST=0.0.0.0 \
    HAMSI_PORT=4747
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 4747

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:4747/api/session > /dev/null || exit 1

CMD ["node", "bin/hamsi.js", "serve"]
