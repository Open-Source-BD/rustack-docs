# Rustack Docs: common tasks.  Run `make` to list them.
.DEFAULT_GOAL := help
SHELL := /usr/bin/env bash

help: ## List tasks
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies (Node 22+)
	npm ci --no-audit --no-fund

dev: install ## Dev server with hot reload -> http://localhost:3000
	npm run dev

build: install ## Build the static site into out/
	npm run build

preview: ## Serve the built out/ -> http://localhost:4000
	npx serve out -l 4000

check: install ## Lint, typecheck and verify playground + schema designer code
	npm run lint
	npm run typecheck
	npm run verify:playground
	npm run verify:schema-designer
	npm test

verify-seo: build ## Build, then check canonical/hreflang/OG/noindex in out/
	npm run verify:seo

env: ## Create .env from .env.example with a random JWT_SECRET (if missing)
	@if [ ! -f .env ]; then \
	  cp .env.example .env; \
	  secret=$$(openssl rand -base64 48 2>/dev/null || head -c 48 /dev/urandom | base64); \
	  sed -i.bak "s|^JWT_SECRET=.*|JWT_SECRET=$$(printf '%s' "$$secret" | tr -d '\n' | sed 's/[|&]/\\&/g')|" .env && rm -f .env.bak; \
	  echo ".env created"; \
	else echo ".env exists"; fi

docker-up: env ## Docs in Docker -> http://localhost:8080
	docker compose up -d --build

docker-api: env ## Docs + Blog API + PostgreSQL in Docker
	docker compose --profile api up -d --build

docker-down: ## Stop all containers
	docker compose --profile api down

deploy: ## Build and upload to DEPLOY_HOST (see deploy/deploy.sh)
	./deploy/deploy.sh

rollback: ## Switch the server back to the previous release
	./deploy/deploy.sh rollback

zip: build ## Create rustack-docs-static.zip from out/ (for Netlify drop, S3, cPanel, ...)
	cd out && zip -qr ../rustack-docs-static.zip . && echo "rustack-docs-static.zip"

clean: ## Remove build outputs
	rm -rf .next out public/pglite app/scheme.css rustack-docs-static.zip

.PHONY: help install dev build preview check verify-seo env docker-up docker-api docker-down deploy rollback zip clean
