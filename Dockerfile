FROM node:20-alpine

WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080

COPY package.json ./
COPY src ./src
COPY public ./public

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "const p=process.env.PORT||8080; fetch('http://127.0.0.1:'+p+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
