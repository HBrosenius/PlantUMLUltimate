# Releasing the CLI (`plantuml-studio` on npm)

Owner steps for publishing the CLI. Background and decisions: [K6 plan](k6-cli-mcp-plan.md), sections 3.4 and 3.5. The workflow is
[`.github/workflows/publish-cli.yml`](../.github/workflows/publish-cli.yml). It runs only when a tag `cli-v*` is pushed, and its job
waits for approval in the `npm-publish` environment. Nothing in the pull request sequence publishes, and no agent or local machine
runs `npm publish`.

0.2.0 contains `check`, `review`, `mcp` and SARIF output. **`report` is not in it** (owner decision, 22 December 2026): the package
leaves out the 12 MB renderer, and `report` from the installed package exits 2 and names the repository build.

## One-time setup

1. **npm account.** Create (or use) an npm account for publishing and turn on two-factor authentication.
2. **Name check.** Just before the first publish, `npm view plantuml-studio` must answer 404. If someone took the name, stop and choose another.
3. **Token.** On npmjs.com create a **granular access token** that can publish packages. The package does not exist yet, so for 0.2.0 it
   must cover all packages; give it the shortest expiry you can (a few days). Never paste it into chat, a file or an issue.
4. **Secret.** In the GitHub repository: Settings, Secrets and variables, Actions, new secret `NPM_TOKEN` (an environment secret on
   `npm-publish` is better, since only that job can read it).
5. **Environment.** Settings, Environments, new environment `npm-publish`, with yourself as **required reviewer**. Optionally restrict
   it to tags matching `cli-v*`. Do this before any `cli-v*` tag is pushed: if the environment does not exist when the
   workflow runs, GitHub creates it with no protection rules, and the job publishes without waiting for approval.

## Before tagging

- Everything for 0.2.0 is merged to `main` and CI is green. `packages/cli/package.json` has `"version": "0.2.0"` and `"private": false`.
- **Lowest Node 22.** The CLI uses `fs.glob`, which was only checked on 22.23.2. Run `npm run build -w plantuml-studio` and
  `node scripts/smoke-cli-tarball.mjs` on the lowest 22.x you can get (22.0 to 22.16, for example with `npx node@22.0 ...` or `nvm`). If
  globs fail there, raise `engines.node` in `packages/cli/package.json` to the first version that works and say so in the README.
- **Cursor and Windsurf MCP setup.** The README leaves these editors out because their documentation could not be verified (plan
  section 6.4). Try `npx plantuml-studio mcp` as an MCP server in each. If it works, add the setup to the README; if not, leave them out.
  This does not block the release.
- Local dry run (does not publish): `npm run build -w plantuml-studio && node scripts/check-cli-pack.mjs && npm run smoke:cli-tarball`.

## Release

```text
git checkout main && git pull
git tag cli-v0.2.0
git push origin cli-v0.2.0
```

Open the run under Actions, "Publish CLI to npm", and approve the `npm-publish` environment prompt. The job fails before publishing if
the tag differs from the package version, if the CLI tests fail, or if the pack check or the tarball smoke test fails.

After it succeeds, in an empty directory: `npx plantuml-studio@0.2.0 --help`. On the npm page, check the provenance badge, the MIT licence
and the repository link.

## Right after 0.2.0: switch to trusted publishing and revoke the token

Trusted publishing (OIDC) can only be set up on a package that exists, which is why the first publish used a token.

1. On npmjs.com, package `plantuml-studio`, Settings, Trusted publisher: GitHub Actions, repository `HBrosenius/PlantUMLUltimate`,
   workflow `publish-cli.yml`, environment `npm-publish`.
2. Open a pull request that deletes the `env: NODE_AUTH_TOKEN` block from the publish step of `publish-cli.yml` and adds a step
   `npm install -g npm@^11.5.1` before it (trusted publishing needs npm 11.5.1 or newer). The workflow already has `id-token: write`.
3. **Revoke the npm token** on npmjs.com and delete the `NPM_TOKEN` secret. Do this straight after 0.2.0, not after the next release.
4. Verify with the next release (0.2.1 or 0.3.0) that it publishes without a token. In the package's npm settings, consider "Require
   two-factor authentication and disallow tokens" once that works.

## Later releases

Bump `packages/cli/package.json`, merge, then tag `cli-v<version>` the same way. App releases use `v*` tags and do not publish the CLI.
