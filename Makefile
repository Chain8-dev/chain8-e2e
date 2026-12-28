# SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
# SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
# SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
# SPDX-License-Identifier: Apache-2.0

# Makefile - chain8-e2e (Playwright suite). UI only through the browser and the
# BFF proxy; never direct SQL or direct backend calls.

SHELL := /bin/bash

.PHONY: help install lint test operator report clean

help: ## Show this help
	@echo "chain8-e2e (Playwright e2e)"
	@grep -E '^[a-z-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies and Chromium
	@npm install
	@npx playwright install chromium

lint: ## Type check
	@npm run lint

test: ## Run the operator journeys
	@npm test

operator: ## Run the operator journeys
	@npm run test:operator

report: ## Open the last HTML report
	@npx playwright show-report

clean: ## Remove generated output
	@rm -rf playwright-report test-results distribution .tmp
