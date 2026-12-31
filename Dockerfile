FROM node:24-bookworm-slim
ENV NODE_ENV=production
ENV DATA_DIR=/data
WORKDIR /app
# De bellijst heeft serverlogica naast de bestaande dashboardmodules.
COPY package.json server.mjs role-management.mjs call-list.mjs customer-store.mjs dv-products.mjs bug-reports.mjs maintenance.mjs user-dossiers.mjs company-onboarding.mjs ./
RUN npm install --no-save --ignore-scripts --omit=dev html2canvas@1.4.1
COPY uren/package*.json ./uren/
RUN npm ci --prefix uren --omit=dev --ignore-scripts
COPY uren ./uren
COPY public ./public
RUN test -s public/projecten.css && test -s public/project-list.mjs && test -s public/company-choice.mjs && test -s public/project-display.mjs
RUN cp node_modules/html2canvas/dist/html2canvas.min.js public/html2canvas.mjs
COPY steel ./steel
COPY scraper/broker.mjs ./scraper/broker.mjs
EXPOSE 3000
CMD ["node", "server.mjs"]
