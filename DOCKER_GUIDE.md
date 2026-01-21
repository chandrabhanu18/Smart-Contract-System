# TokenVault UUPS - Docker Commands Guide

## 🐳 Build Docker Images

### Build Production Image
```bash
docker build -t token-vault:latest .
```

### Build Development Image
```bash
docker build -f Dockerfile.dev -t token-vault:dev .
```

### Build with Docker Compose
```bash
docker-compose build
```

## 🚀 Run with Docker

### Run Tests in Container
```bash
docker run --rm token-vault:latest npm test
```

### Run Hardhat Node in Container
```bash
docker run -p 8545:8545 token-vault:dev
```

### Run Interactive Container
```bash
docker run -it --rm token-vault:dev /bin/sh
```

## 🐳 Docker Compose Operations

### Start All Services
```bash
docker-compose up
```

### Start in Background
```bash
docker-compose up -d
```

### View Logs
```bash
docker-compose logs -f
```

### View Specific Service Logs
```bash
docker-compose logs -f test-runner
docker-compose logs -f hardhat-node
```

### Stop Services
```bash
docker-compose down
```

### Stop and Remove Volumes
```bash
docker-compose down -v
```

### Run Tests Only
```bash
docker-compose run --rm test-runner npm test
```

### Compile Contracts
```bash
docker-compose run --rm test-runner npx hardhat compile
```

## 🔍 Docker Image Inspection

### List Built Images
```bash
docker images | grep token-vault
```

### Inspect Image Details
```bash
docker inspect token-vault:latest
```

### Check Image Size
```bash
docker images token-vault:latest --format "{{.Size}}"
```

## 🧹 Clean Up Docker

### Remove Stopped Containers
```bash
docker container prune
```

### Remove Dangling Images
```bash
docker image prune
```

### Remove All Related Images and Containers
```bash
docker-compose down -v
docker system prune -a
```

## 📊 Verify Docker Setup

### Check Docker Installation
```bash
docker --version
docker-compose --version
```

### Verify Image Built Successfully
```bash
docker run --rm token-vault:latest npx hardhat compile
```

### Run All Tests in Docker
```bash
docker run --rm token-vault:latest npm test
```

## 🚢 Production Deployment

### Push to Registry
```bash
docker tag token-vault:latest your-registry/token-vault:latest
docker push your-registry/token-vault:latest
```

### Run Production Container
```bash
docker run -d \
  --name token-vault-prod \
  -p 8545:8545 \
  --restart always \
  token-vault:latest
```

## 💡 Tips

- Use `docker-compose logs -f` to monitor live output
- Add `--no-cache` to `docker build` to rebuild from scratch
- Mount volumes for development: `-v $(pwd):/app`
- Use environment files: `docker-compose --env-file .env.prod up`
