FROM node:22-slim

# Install Python 3 for Code Studio isolated execution
RUN apt-get update && \
    apt-get install -y --no-install-recommends python3 && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies (uses npm install because repo tracks bun.lock instead of package-lock.json)
COPY package.json ./
RUN npm install --no-audit --no-fund

# Copy application source
COPY . .

# Build Vite production frontend bundle
ENV NODE_ENV=production
ENV PORT=3000
RUN npm run build

# Ensure default persistent directories exist
RUN mkdir -p /app/data /app/uploads/user_files /app/uploads/generated

EXPOSE 3000

CMD ["npm", "start"]
