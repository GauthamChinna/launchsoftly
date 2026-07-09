# Publishing the LaunchSoftly SDKs

Four SDKs ship to four registries. Each is released **independently** by pushing
a prefixed git tag; a matching GitHub Actions workflow does the publish using
repository secrets (no credentials ever live on a laptop).

| SDK | Package | Registry | Tag prefix | Workflow |
| --- | --- | --- | --- | --- |
| JS | `@launchsoftly/js` | npm | `js-v*` | `release-js.yml` |
| Dart | `launchsoftly` | pub.dev | `dart-v*` | `release-dart.yml` |
| Kotlin | `io.github.gauthamchinna:launchsoftly` | Maven Central | `kotlin-v*` | `release-kotlin.yml` |
| Swift | `LaunchSoftly` | SwiftPM (git tag) | `swift-v*` | `release-swift.yml` |

All four are at **v0.1.0**, MIT-licensed. The metadata assumes the canonical
repo is `github.com/GauthamChinna/launchsoftly` — update that everywhere if it
differs (package manifests + this file).

---

## One-time setup

### 0. Push this repo to GitHub
Nothing here has a git remote yet. Create the repo and push, then add the
secrets/variables below under **Settings ▸ Secrets and variables ▸ Actions**.

### 1. npm (`@launchsoftly/js`)
1. Create an npm account and (optionally) the `@launchsoftly` org/scope.
2. Create a **Granular Access Token** with publish rights for the scope.
3. Add repo secret **`NPM_TOKEN`**.
4. First publish can also be done locally to claim the name:
   `pnpm --filter @launchsoftly/js build && pnpm --filter @launchsoftly/js publish --access public`

### 2. pub.dev (`launchsoftly`)
1. Sign in to pub.dev with the Google account that will own the package.
2. **Recommended:** the very first publish must be done manually to create the
   package (OIDC automated publishing can only be enabled on an existing
   package):
   `cd sdks/dart && dart pub publish`
3. On the package's **Admin** tab, enable *Automated publishing from GitHub
   Actions*: repository `GauthamChinna/launchsoftly`, tag pattern
   `dart-v{{version}}`. After that, tag pushes publish with no token.

### 3. Maven Central (`io.github.gauthamchinna:launchsoftly`)
The `io.github.<user>` namespace is verified via GitHub (no domain needed).
1. Register at <https://central.sonatype.com> and add the namespace
   **`io.github.gauthamchinna`**; verify it by creating the throwaway public
   repo it names (proves you own the GitHub account).
2. Generate a **user token** (Central Portal ▸ Account ▸ Generate User Token).
   Add secrets **`MAVEN_CENTRAL_USERNAME`** / **`MAVEN_CENTRAL_PASSWORD`**.
3. Generate a GPG signing key and publish it to a keyserver:
   ```sh
   gpg --gen-key
   gpg --keyserver keyserver.ubuntu.com --send-keys <KEY_ID>
   gpg --armor --export-secret-keys <KEY_ID>   # copy the whole block
   ```
   Add secrets **`SIGNING_KEY`** (the armored block) and **`SIGNING_PASSWORD`**.
4. Add a Gradle wrapper so CI is reproducible (run once locally with a system
   Gradle 8.x): `cd sdks/kotlin && gradle wrapper --gradle-version 8.10`, then
   commit `gradlew`, `gradlew.bat`, and `gradle/wrapper/`.

### 4. SwiftPM (dedicated repo)
SwiftPM installs a package from a repo **root**, but this SDK lives in
`sdks/swift`. It is mirrored to a dedicated repo on release.
1. Create a public repo, e.g. `GauthamChinna/launchsoftly-swift` (empty).
2. Add repo **variable** **`SWIFT_REPO_SLUG`** = `GauthamChinna/launchsoftly-swift`.
3. Add repo **secret** **`SWIFT_REPO_PAT`** = a token with push access to it.

---

## Cutting a release

Bump the version in the relevant manifest, commit, then push the matching tag:

```sh
# JS         (sdks/js/package.json)
git tag js-v0.1.0      && git push origin js-v0.1.0

# Dart       (sdks/dart/pubspec.yaml + CHANGELOG.md)
git tag dart-v0.1.0    && git push origin dart-v0.1.0

# Kotlin     (sdks/kotlin/build.gradle.kts: version + coordinates)
git tag kotlin-v0.1.0  && git push origin kotlin-v0.1.0

# Swift      (no version in-repo; the tag is the version)
git tag swift-v0.1.0   && git push origin swift-v0.1.0
```

Notes:
- **Maven** stages a deployment on the Central Portal; click **Publish** there
  to finalize (it's permanent). Flip `automaticRelease = true` +
  `publishAndReleaseToMavenCentral` once you trust the pipeline.
- **Swift** can also be released locally:
  `SWIFT_REPO=git@github.com:GauthamChinna/launchsoftly-swift.git scripts/release-swift.sh 0.1.0`

## Local dry-runs (no publishing)

```sh
# JS  — builds + shows the exact tarball
pnpm --filter @launchsoftly/js build && ( cd sdks/js && npm pack --dry-run )

# Dart — full pub.dev validation
cd sdks/dart && dart pub publish --dry-run

# Swift — build + tests
cd sdks/swift && swift build && swift test

# Kotlin — stage to the local Maven repo (needs Gradle)
cd sdks/kotlin && gradle publishToMavenLocal
```
