FROM node:26-bookworm-slim AS dependencies
WORKDIR /app
# Native bcrypt fallback if a suitable prebuilt binary is not available.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit

FROM node:26-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=dependencies --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json app.js config.js server.js store.js ./
COPY --chown=node:node db ./db
COPY --chown=node:node features ./features
COPY --chown=node:node infrastructure ./infrastructure
COPY --chown=node:node middleware ./middleware
COPY --chown=node:node security ./security
COPY --chown=node:node services ./services
COPY --chown=node:node shared ./shared
COPY --chown=node:node views ./views
COPY --chown=node:node public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.APP_PORT||process.env.PORT||3000)+'/health/ready',{signal:AbortSignal.timeout(4000)}).then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
