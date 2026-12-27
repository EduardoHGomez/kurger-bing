FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# Next.js fixes the proxy addresses at build time.
ARG BACKEND_URL AGENT_URL
ENV NEXT_TELEMETRY_DISABLED=1 BACKEND_URL=$BACKEND_URL AGENT_URL=$AGENT_URL
RUN npm run build
FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
ENV HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
USER node
CMD ["node","server.js"]
