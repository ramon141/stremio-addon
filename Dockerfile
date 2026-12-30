FROM node:24-alpine AS web

WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web .
RUN npm run build

FROM node:24-alpine

WORKDIR /app

COPY package*.json ./

RUN npm ci --omit=dev

COPY . .
COPY --from=web /web/out ./web/out

EXPOSE 7000

CMD ["node", "src/server.ts"]
