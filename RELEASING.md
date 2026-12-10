# Releasing pw-dashboard

## Once

1. Create the GitHub repository `faizulcse/pw-dashboard` (empty: no README,
   license or .gitignore), then push:

   ```bash
   git remote add origin https://github.com/faizulcse/pw-dashboard.git
   git push -u origin main
   ```

   If the repository lives elsewhere, change `homepage`, `repository` and
   `bugs` in `package.json` and the clone URL in the README first.

2. An npm account with two-factor authentication turned on
   (npmjs.com → Account → Two-Factor Authentication).

3. The first publish is done by hand, because npm's trusted publishing can
   only be set up for a package that exists:

   ```bash
   npm login
   npm publish --access public      # runs typecheck and build first (prepublishOnly)
   ```

   If npm refuses the name as too similar to an existing package, publish
   it scoped instead: set `"name": "@<npm-user>/pw-dashboard"` (the command
   stays `pw-dashboard`) and update the README's `npx` lines.

4. On npmjs.com, open the package → Settings → Trusted publisher → GitHub
   Actions: owner `faizulcse`, repository `pw-dashboard`, workflow
   `publish.yml`. Later releases then publish from GitHub with provenance,
   without a token.

## Every release

1. Update `CHANGELOG.md` (move the entries under the new version and date).
2. `npm version <patch|minor|major>`: updates `package.json` and
   `package-lock.json`, commits and tags `v<version>`.
3. `git push --follow-tags`
4. On GitHub, create a release from the tag. Publishing the release runs
   `.github/workflows/publish.yml`: typecheck, build, the smoke test of the
   packed package, then `npm publish --provenance`.

## Before any release

```bash
npm run typecheck && npm run build
npm pack --dry-run                    # only dist/, scripts/, README, LICENSE, CHANGELOG
npm pack && node tools/smoke.mjs pw-dashboard-<version>.tgz
```
