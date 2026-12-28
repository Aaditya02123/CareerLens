FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package*.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY public public
COPY src src
ARG VITE_INTERVIEW_ASR
ENV VITE_API_BASE_URL=/api VITE_BACKGROUND_TASKS=true
RUN npm run build

FROM caddy:2.11.9-alpine
COPY --from=build /src/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile
