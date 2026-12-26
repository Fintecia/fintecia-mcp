.PHONY: help install install-webapp version-check gitleaks dep-scan lint typecheck test test-smoke smoke-binary build audit webapp ci pre-push commit-hygiene test-commit-hygiene check-emision-single-source check-recurring-single-source

# Local gate that replicates .github/workflows/ci.yml (node 22 + bun 1.4.5,
# native — no CI runner container like the MVP). Run `make pre-push` before
# pushing a PR to catch every job locally instead of burning CI minutes.

# Container runtime for the two scanner images. CI runs `docker run`; on this
# machine docker is aliased to podman, so we call podman directly (same engine,
# no emulation warning). Override if needed: `make gitleaks CONTAINER=docker`.
CONTAINER ?= podman

# Scanner images — pinned to match CI (gitleaks:latest, osv-scanner v2.7.0).
GITLEAKS_IMAGE ?= ghcr.io/gitleaks/gitleaks:latest
OSV_SCANNER_IMAGE ?= ghcr.io/google/osv-scanner:v2.7.0

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-18s\033[0m %s\n", $$1, $$2}'

install: ## Install root deps (npm ci --ignore-scripts, as CI does)
	npm ci --ignore-scripts

install-webapp: ## Install webapp deps (npm ci, as the CI webapp job does)
	cd webapp && npm ci

version-check: ## Validate package + webapp version parity (CI version_check)
	node scripts/check-version.mjs
	node scripts/check-webapp-version.mjs

gitleaks: ## Scan for secrets (CI gitleaks)
	$(CONTAINER) run --rm -v "$(CURDIR):/src:Z" $(GITLEAKS_IMAGE) detect --source=/src --config=/src/.gitleaks.toml --exit-code=1

dep-scan: ## Dependency scan with osv-scanner (CI dependency-scan)
	$(CONTAINER) run --rm -v "$(CURDIR):/src:Z" $(OSV_SCANNER_IMAGE) scan --format=vertical -L /src/package-lock.json --config=/src/osv-scanner.toml

lint: ## ESLint on src (CI lint)
	npm run lint

typecheck: ## tsc --noEmit (CI ci)
	npm run typecheck

test: ## Unit tests via bun (CI ci)
	npm test

test-smoke: ## Smoke tests (CI ci)
	npm run test:smoke

smoke-binary: ## Compile + smoke the standalone binary (CI ci)
	npm run smoke:binary

build: ## tsc build (CI ci)
	npm run build

audit: ## npm audit high+ on production deps (CI ci)
	npm audit --audit-level=high --omit=dev

webapp: ## Webapp lint + typecheck + test (CI webapp)
	cd webapp && npm run typecheck && npm run lint && npm test -- --ci

ci: ## CI-equivalent for the main `ci` job (no scanners, no webapp)
	$(MAKE) --no-print-directory lint
	$(MAKE) --no-print-directory typecheck
	$(MAKE) --no-print-directory test
	$(MAKE) --no-print-directory test-smoke
	$(MAKE) --no-print-directory smoke-binary
	$(MAKE) --no-print-directory build
	$(MAKE) --no-print-directory audit

pre-push: ## Full CI-equivalent gate before push (every PR job)
	@echo "⏳ [pre-push] version_check..."
	@$(MAKE) --no-print-directory version-check
	@echo "⏳ [pre-push] gitleaks..."
	@$(MAKE) --no-print-directory gitleaks
	@echo "⏳ [pre-push] dependency-scan (osv-scanner)..."
	@$(MAKE) --no-print-directory dep-scan
	@echo "⏳ [pre-push] lint..."
	@$(MAKE) --no-print-directory lint
	@echo "⏳ [pre-push] typecheck..."
	@$(MAKE) --no-print-directory typecheck
	@echo "⏳ [pre-push] unit tests..."
	@$(MAKE) --no-print-directory test
	@echo "⏳ [pre-push] smoke tests..."
	@$(MAKE) --no-print-directory test-smoke
	@echo "⏳ [pre-push] binary smoke..."
	@$(MAKE) --no-print-directory smoke-binary
	@echo "⏳ [pre-push] build..."
	@$(MAKE) --no-print-directory build
	@echo "⏳ [pre-push] audit (high+, prod deps)..."
	@$(MAKE) --no-print-directory audit
	@echo "⏳ [pre-push] webapp (lint + typecheck + test)..."
	@$(MAKE) --no-print-directory webapp
	@echo "⏳ [pre-push] commit-hygiene (sin implementación interna en mensajes)..."
	@$(MAKE) --no-print-directory test-commit-hygiene
	@$(MAKE) --no-print-directory commit-hygiene
	@echo "⏳ [pre-push] emision single-source..."
	@$(MAKE) --no-print-directory check-emision-single-source
	@echo "⏳ [pre-push] recurring single-source..."
	@$(MAKE) --no-print-directory check-recurring-single-source
	@echo "✅ pre-push: all MCP CI gates passed locally"

commit-hygiene: ## Guard de higiene de commits públicos (sin implementación interna del backend)
	@bash scripts/check-commit-hygiene.sh

check-emision-single-source: ## Guard: la emisión manual reusa emitirFactura() (single source, sin re-implementar facturar())
	@bash scripts/check-emision-single-source.sh

check-recurring-single-source: ## Guard: las acciones recurrentes reusan recurringAction() (single source)
	@bash scripts/check-recurring-single-source.sh

test-commit-hygiene: ## Test del guard check-commit-hygiene (exit 0/1)
	@bash scripts/test-commit-hygiene.sh
