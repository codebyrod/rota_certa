FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 5173

# VITE_API_BASE_URL é lido pelo Vite em tempo de execução do servidor de desenvolvimento.
CMD ["npm", "run", "dev"]
