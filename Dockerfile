FROM node:24-bookworm-slim
ENV NODE_ENV=production
ENV DATA_DIR=/data
WORKDIR /app
COPY calculator-design-data.mjs calculator-ontwerp.html package.json server.mjs calculator-admin.mjs calculator-projects.mjs calculator-catalog.mjs ./
COPY public ./public
COPY scraper/broker.mjs ./scraper/broker.mjs
EXPOSE 3000
CMD ["node", "server.mjs"]
