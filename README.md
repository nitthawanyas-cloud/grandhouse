# Grand House Central

Source snapshot of the Grand House requisition, stock, leftovers, reporting and Cash Control system, including verified relational-storage migration and versioned delta saves.

## Run and validate

- Node.js 22.13+; install with `npm run install:ci`.
- Tests: `node --test worker/*.test.mjs`.
- Production build: `npm run build`.
- Database schema: `db/schema.ts`; append-only migrations: `drizzle/`.
- Storage design and recovery: [docs/structured-storage.md](docs/structured-storage.md).
- Framework and hosting guidance: [docs/sites-starter.md](docs/sites-starter.md).

## Data separation

This repository contains code, UI assets, schema and tests. It is not a database backup. Production requisitions, financial history, browser sessions, passwords, LINE credentials and backup files are not included. Historical import JSON files are empty templates; catalog costs and opening stock are zeroed. Identity examples use `example.com`. Import the intended data and configure real identities privately before deploying a new instance. The live Grand House Site and its existing database were not reset by this source export.

The two historical-import test files use synthetic data in this portable copy; the live source's production-history tests remain unchanged.

Based on verified Site source commit `ee31c81a49d58e885527cc09612489d842fd5c6d` (published version 311). The production data migration separately verified 154 requisitions and 834 products, with all 59 marked-deleted orders retained. A Git commit does not back up that live data.
