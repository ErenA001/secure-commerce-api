FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY scripts ./scripts
COPY public ./public
ENV NODE_ENV=production
ENV PORT=3100
ENV DB_PATH=/app/data/commerce.db
VOLUME ["/app/data"]
EXPOSE 3100
CMD ["npm", "start"]
