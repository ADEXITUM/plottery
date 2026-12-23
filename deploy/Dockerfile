FROM node:24-bookworm-slim
WORKDIR /app
COPY deploy/web.mjs /app/deploy/web.mjs
COPY build/pilot /app/build/pilot

USER node
CMD ["node","deploy/web.mjs"]
