FROM node:24-bookworm-slim
WORKDIR /app
COPY apps/vue/server /app/apps/vue/server
COPY build/pilot /app/build/pilot
RUN mkdir -p local/pilot/ops && chown -R node:node local
USER node
CMD ["node","apps/vue/server/pilot.mjs"]
