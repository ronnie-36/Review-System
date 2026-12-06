# The Starstone API for Cloud Run. Build context: backend/.
FROM node:24-slim

# ffmpeg/ffprobe pick random video frames for the content check (MODERATION_VIDEOS=google).
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .

# Settings and secrets come from a file mounted from Secret Manager (ENV_FILE); Cloud Run sets PORT.
ENV NODE_ENV=production PORT=8080
USER node
EXPOSE 8080
CMD ["node", "bin/www.js"]
