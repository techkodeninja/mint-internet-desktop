# Code signing status and readiness

**No release is signed with a publisher certificate or notarized.** macOS builds carry an ad-hoc signature only, which keeps the bundle internally consistent (required on Apple Silicon) but identifies nobody. None of the steps below has been exercised.

**Before adding any certificate**, remove `CSC_FOR_PULL_REQUEST` from the workflow so pull request builds can never sign with it.

## Windows
1. Obtain a code-signing certificate, or a cloud signing service that electron-builder supports.
2. Add repository secrets and expose them to the build step as `CSC_LINK` (base64 certificate) and `CSC_KEY_PASSWORD`, only for tag builds.
3. Verify with `Get-AuthenticodeSignature` on the installer and the installed executable.

## macOS
1. Join the Apple Developer Program and create a **Developer ID Application** certificate.
2. In `package.json` under `build.mac`, remove `"identity": "-"`, set `hardenedRuntime` to `true`, add entitlements (Electron needs JIT; the bundled Python backend must be tested under library validation) and enable `notarize`.
3. Provide `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`; remove `CSC_IDENTITY_AUTO_DISCOVERY: 'false'`.
4. Verify with `codesign --verify --deep --strict`, `spctl --assess --type execute` and `xcrun stapler validate`.

Do not describe a release as signed or notarized until these checks pass on the published files.
