# Multi-stage build for TokenVault UUPS Smart Contract Project
FROM node:18-alpine AS builder

WORKDIR /app

# Copy package files
COPY package.json ./

# Install dependencies with legacy peer deps
RUN npm install --legacy-peer-deps

# Copy contracts, scripts, and test files
COPY contracts/ ./contracts/
COPY scripts/ ./scripts/
COPY test/ ./test/
COPY hardhat.config.js .
COPY README.md .

# Compile contracts
RUN npx hardhat compile

# Final production image
FROM node:18-alpine

WORKDIR /app

# Install dumb-init to handle signals properly
RUN apk add --no-cache dumb-init

# Copy node_modules from builder
COPY --from=builder /app/node_modules ./node_modules

# Copy project files
COPY --from=builder /app/package.json ./
COPY --from=builder /app/hardhat.config.js ./
COPY --from=builder /app/README.md ./
COPY --from=builder /app/contracts ./contracts/
COPY --from=builder /app/scripts ./scripts/
COPY --from=builder /app/test ./test/
COPY --from=builder /app/artifacts ./artifacts/

# Expose default Hardhat network port
EXPOSE 8545

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "console.log('OK')" || exit 1

# Use dumb-init to handle signals (installed at /usr/bin on Alpine)
ENTRYPOINT ["/usr/bin/dumb-init", "--"]

# Default command: run tests
CMD ["npm", "test"]
