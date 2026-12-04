FROM node:24-bookworm-slim
ENV NODE_ENV=production
ENV DATA_DIR=/data
WORKDIR /app
COPY package.json server.mjs customer-store.mjs dv-products.mjs ./
COPY uren/package*.json ./uren/
RUN npm ci --prefix uren --omit=dev --ignore-scripts
COPY uren ./uren
COPY public ./public
COPY steel ./steel
COPY scraper/broker.mjs ./scraper/broker.mjs
EXPOSE 3000
CMD ["node", "server.mjs"]
