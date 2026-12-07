FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install --omit=dev
COPY . .
ENV PORT=8787
ENV NODE_ENV=production
EXPOSE 8787
CMD ["node", "server/index.js"]
