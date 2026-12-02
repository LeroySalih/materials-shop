# The flags service: plain Node, no dependencies.
FROM node:22-alpine
WORKDIR /app
COPY flags.mjs .
RUN mkdir /data && chown node /data
USER node
ENV PORT=3000 DATA_DIR=/data
EXPOSE 3000
HEALTHCHECK CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "flags.mjs"]
