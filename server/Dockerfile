# The game's API: plain Node with its built-in SQLite; nodemailer for password-reset emails.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY api.mjs db.mjs leaderboard.mjs accounts.mjs billing.mjs classes.mjs homework.mjs mailer.mjs backup.mjs query.mjs ums.mjs oidc.mjs map-ums-users.mjs ./
RUN mkdir /data && chown node /data
USER node
ENV PORT=3000 DATA_DIR=/data NODE_NO_WARNINGS=1
VOLUME /data
EXPOSE 3000
HEALTHCHECK CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "api.mjs"]
