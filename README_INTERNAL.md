# Setting up your dev environment

Start by installing the (dev) dependencies—

```
% yarn install
```

Initialize [Husky](https://www.npmjs.com/package/husky) to get the pre-commit hook binary installed on your local development workstation— 

```
% yarn prepare
```

When testing your builds with Strapi, it is best to compile the Typescript and use the JavaScript output in the `./dist` directory as your candidate (this is ultimately what is published to NPM).  Generating a build can be done by running the following command—

```
% yarn build
```

# Releasing

1. Bump `version` in `package.json` inside the PR (`npm version <x.y.z> --no-git-tag-version`).
2. Merge the PR into `master`.
3. Wait for the "Build and Commit Dist" GitHub Action (`.github/workflows/build-and-commit-dist.yml`). It runs the tests, builds and commits the built `dist` as `chore(ci): update dist [skip ci]`.
4. Tag that commit, not the merge commit: `git fetch origin && git tag v<x.y.z> origin/master && git push origin v<x.y.z>` (check first that `origin/master` is the `chore(ci): update dist` commit).
5. Bump the tag in the host app's `package.json`.

Never commit `dist` by hand and never tag before the dist commit exists.

**Do NOT create a GitHub Release in the GitHub UI.** A release is the git tag only. Publishing a GitHub Release triggers `.github/workflows/release.yml`, which runs `yarn publish` to the public npm registry.
