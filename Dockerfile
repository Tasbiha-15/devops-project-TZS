FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY tools ./tools
COPY src ./src
RUN mkdir out && for f in src/*.md; do \
 node tools/build.js "$f" "out/$(basename "$f" .md).html"; \
 done
ENV PORT=3000
EXPOSE 3000
USER node
CMD ["node", "tools/server.js"]
