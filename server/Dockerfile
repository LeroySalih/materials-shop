# The game's API: plain Node with its built-in SQLite; nodemailer for password-reset emails.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
# Every server module, so a new one can never be left out of the image.
COPY *.mjs ./
RUN mkdir /data && chown node /data
USER node
ENV PORT=3000 DATA_DIR=/data NODE_NO_WARNINGS=1
VOLUME /data
EXPOSE 3000
HEALTHCHECK CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "api.mjs"]
