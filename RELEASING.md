# Releasing

Versions are chosen by hand. Publishing is automatic: pushing a tag `vX.Y.Z` runs [`.github/workflows/release.yml`](.github/workflows/release.yml), which checks everything again, publishes to npm with provenance, and creates the GitHub Release from the CHANGELOG section. No npm token is stored anywhere (npm trusted publishing).

## Every release

1. On `main`, with a clean working tree and CI green.
2. Move the `Unreleased` entries in `CHANGELOG.md` to a dated section, e.g. `## [0.7.0] - 2027-02-15`. The release workflow fails if this section is missing or empty: it becomes the GitHub release notes.
3. Commit the CHANGELOG.
4. Bump the version. This commits `package.json` and creates the tag `v0.7.0`:

   ```sh
   npm version minor   # or: patch, major, prerelease --preid rc
   ```

   Before 1.0: `minor` for new features or anything that breaks existing code, `patch` for fixes.
5. Push the commit and the tag:

   ```sh
   git push --follow-tags
   ```

6. Approve the run in the `npm` environment if it has required reviewers. Check the package on npmjs.com when it finishes.

The workflow refuses to publish if:
- the tag does not match `package.json` (`v0.7.0` vs `0.7.0`);
- `CHANGELOG.md` has no dated section for the version;
- the tagged commit is not on `main`;
- any CI check fails: lint, type-checks, the adapter matrix, the examples, tests with coverage thresholds, the docs build, the packed-tarball check or the quickstart.

Versions with a pre-release part (`0.7.0-rc.1`) are published under the `next` dist-tag and marked as pre-releases on GitHub, so `npm install orvaxis` keeps installing the latest stable version.

If a run fails before publishing, fix the problem, delete the tag (`git tag -d v0.7.0 && git push origin :refs/tags/v0.7.0`), and tag again. Once a version is on npm it cannot be published again: release a new patch instead. If publishing succeeded but the GitHub Release job failed, re-run that job from the Actions page.

## One-time setup

The package already exists on npm (published by hand up to 0.6.0), so only these steps are needed before the first automated release.

### 1. Trusted publisher on npmjs.com

Package → Settings → Trusted publishing → GitHub Actions:

| Field | Value |
| --- | --- |
| Organization or user | `maku85` |
| Repository | `orvaxis` |
| Workflow filename | `release.yml` |
| Environment name | `npm` |

The values are case-sensitive and are not checked when saved: a mistake only shows up at the next publish.

Then, under Settings → Publishing access, choose **Require two-factor authentication and disallow tokens**. Trusted publishing keeps working; a leaked token can no longer publish.

### 2. GitHub

- **Environment**: Settings → Environments → New environment `npm`. Optionally add yourself as a required reviewer, so each release waits for a click.
- **Tag ruleset**: Settings → Rules → Rulesets → New tag ruleset, target `v*`, restrict creation, update and deletion to you (bypass list). Without it, anyone with write access can push a tag and publish to npm.

`package.json` → `repository.url` must match this GitHub repository exactly, or npm rejects the provenance.
