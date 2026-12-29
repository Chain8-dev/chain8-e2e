# SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
# SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
# SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
# SPDX-License-Identifier: Apache-2.0

# Makefile - chain8-e2e (Playwright suite). UI only through the browser and the
# BFF proxy; never direct SQL or direct backend calls.

SHELL := /bin/bash

.PHONY: help install lint guards test operator pages contract node issuer reserve regulatory refusals tenancy report clean

help: ## Show this help
        @echo "chain8-e2e (Playwright e2e)"
        @grep -E '^[a-z-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies, the Chromium browser and build sentin8-cli
        @npm install
        @npx playwright install chromium

lint: ## Type check (tsc --noEmit)
        @npm run lint

guards: ## Integrity guards: no backdoor, every scenario explains itself
        @npm run guards

test: guards ## Run the whole operator suite
        @npm test

operator: ## Run the operator console journeys
        @npm run test:operator

pages: ## Run the SDUI page coverage walk
        @npm run test:pages

contract: ## Assert the page manifest matches the service-published definitions
        @npm run test:contract

node: ## Run the node operator journeys
        @npm run test:node

issuer: ## Run the issuer operator journeys
        @npm run test:issuer

reserve: ## Run the reserve operator journeys
        @npm run test:reserve

regulatory: ## Run the regulatory operator journeys
        @npm run test:regulatory

refusals: ## Run the refusal boundary journeys
        @npm run test:refusals

tenancy: ## Run the tenant boundary and asset genericity journeys
        @npm run test:tenancy

report: ## Open the last HTML report
        @npx playwright show-report

clean: ## Remove generated output
        @rm -rf playwright-report test-results distribution .tmp node_modules
