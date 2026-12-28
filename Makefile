.PHONY: help install install-webapp bump version-check gitleaks dep-scan lint typecheck test test-smoke smoke-binary build audit webapp ci pre-push commit-hygiene test-commit-hygiene check-single-source test-single-source check-tool-handlers test-tool-handlers check-upload-contract test-upload-contract check-telemetry-pii test-telemetry-pii check-telemetry-events test-telemetry-events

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

bump: ## Bump package version (uso: make bump V=1.7.0)
	bash scripts/bump-version.sh $(V)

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
	@echo "⏳ [pre-push] single-source (emisión + recurrentes + auto-descarga + candidatos)..."
	@$(MAKE) --no-print-directory test-single-source
	@$(MAKE) --no-print-directory check-single-source
	@echo "⏳ [pre-push] tool↔handler..."
	@$(MAKE) --no-print-directory test-tool-handlers
	@$(MAKE) --no-print-directory check-tool-handlers
	@echo "⏳ [pre-push] upload contract (extracto batch)..."
	@$(MAKE) --no-print-directory test-upload-contract
	@$(MAKE) --no-print-directory check-upload-contract
	@echo "⏳ [pre-push] telemetry PII..."
	@$(MAKE) --no-print-directory test-telemetry-pii
	@$(MAKE) --no-print-directory check-telemetry-pii
	@echo "⏳ [pre-push] telemetry events (catálogo noun_verb)..."
	@$(MAKE) --no-print-directory test-telemetry-events
	@$(MAKE) --no-print-directory check-telemetry-events
	@echo "✅ pre-push: all MCP CI gates passed locally"

commit-hygiene: ## Guard de higiene de commits públicos (sin implementación interna del backend)
	@bash scripts/check-commit-hygiene.sh

check-single-source: ## Guard: la orquestación de cada dominio reusa su función única (sin re-implementar el primitivo)
	@bash scripts/check-single-source.sh

test-single-source: ## Test del guard check-single-source (exit 0/1)
	@bash scripts/test-single-source.sh

check-tool-handlers: ## Guard: tool↔handler 1:1 (sin tool omitido en silencio ni handler muerto)
	@bash scripts/check-tool-handlers.sh

test-tool-handlers: ## Test del guard check-tool-handlers (exit 0/1)
	@bash scripts/test-tool-handlers.sh

check-upload-contract: ## Guard: el MCP sube el lote de extractos (cfdis), nunca el ZIP crudo (zipBase64)
	@bash scripts/check-upload-contract.sh

test-upload-contract: ## Test del guard check-upload-contract (exit 0/1)
	@bash scripts/test-upload-contract.sh

check-telemetry-pii: ## Guard: la telemetría no emite material CSD/FIEL ni campos de firma del CFDI
	@bash scripts/check-telemetry-pii.sh

test-telemetry-pii: ## Test del guard check-telemetry-pii (exit 0/1)
	@bash scripts/test-telemetry-pii.sh

check-telemetry-events: ## Guard: la telemetría usa solo eventos noun_verb del catálogo cerrado
	@bash scripts/check-telemetry-events.sh

test-telemetry-events: ## Test del guard check-telemetry-events (exit 0/1)
	@bash scripts/test-telemetry-events.sh

test-commit-hygiene: ## Test del guard check-commit-hygiene (exit 0/1)
	@bash scripts/test-commit-hygiene.sh
