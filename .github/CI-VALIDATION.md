# Validation scope and local commands

Checks run locally: `npm run check:merge` runs what a change needs before it goes to main, and `npm run check:all` runs everything. `checks.yml` runs the full set when started by hand, and nothing runs for a pull request. deploy.yml runs for a push to main: it builds the site, verifies the deployed datasets and the LiDAR products, and publishes. Both use .nvmrc (Node 22), and ci:prepare is the common toolkit/json-url preparation also invoked by prebuild. The specialist workflows remain manual.

## Local entry points

```sh
git submodule update --init --recursive
npm ci --ignore-scripts
npm run ci:prepare
npm run data:sync-from-bcdatamapper
npx tsc -b
npm run lint -- --max-warnings=0
npm run format:check
npx vitest run
# Full deployment validation: deploy.yml; specialist investigations: their manual workflows.
```

Both check a commit that contains the latest main, so the revision it passes is the one that is merged. Main/release publication keeps the workflow's existing authorization and artifact conditions.

CI optimization batch: November 7, 2026. Workflow syntax and focused orchestration/selection checks are separate from complete application, native-platform and research validation.
