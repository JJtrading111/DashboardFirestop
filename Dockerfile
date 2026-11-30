FROM node:24-bookworm-slim AS pdfbuild
WORKDIR /pdf
RUN npm pack pdfjs-dist@5.5.207 --silent && tar -xzf pdfjs-dist-5.5.207.tgz package/build/pdf.min.mjs package/build/pdf.worker.min.mjs
FROM node:24-bookworm-slim
ENV NODE_ENV=production
ENV DATA_DIR=/data
WORKDIR /app
COPY calculator-design-data.mjs calculator-ontwerp.html package.json server.mjs calculator-admin.mjs calculator-projects.mjs calculator-catalog.mjs ./
COPY public ./public
COPY --from=pdfbuild /pdf/package/build/ ./public/pdf-render/
COPY scraper/broker.mjs ./scraper/broker.mjs
EXPOSE 3000
CMD ["node", "server.mjs"]
