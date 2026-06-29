FROM node:20-alpine

RUN apk add --no-cache python3 make g++

WORKDIR /app

COPY backend/package*.json ./backend/
RUN cd backend && npm install --omit=dev

COPY backend/ ./backend/
COPY frontend/ ./frontend/
COPY start.sh ./start.sh
RUN chmod +x ./start.sh

RUN mkdir -p /data

EXPOSE 3000

ENV NODE_ENV=production
ENV DATA_DIR=/data

CMD ["./start.sh"]
