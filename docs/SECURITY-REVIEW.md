# Security and dependency review (v0.1.0)

A code review by the development assistant, not an independent audit.

## In place
- Backend bound to loopback on a random port; gateway addresses restricted to private IPv4.
- Sandbox, context isolation, no Node integration; navigation, popups, webviews and permissions denied.
- IPC checks the sending window, frame and URL; the dashboard gets no bridge.
- Passwords only stored through the operating system's protected storage.
- Added before v0.1.0: Electron fuses disable run-as-Node, `NODE_OPTIONS` and inspect arguments, and load only from the app archive; updates are compared with published checksums.

## Open risks
- No publisher signatures. Checksums come from the same release as the installers, so they do not protect against a compromised repository or account.
- The release check for checksums is skipped if a release has no `SHA256SUMS.txt` (needed for older releases).
- Traffic to the gateway is usually plain HTTP on the LAN.
- GitHub Actions are pinned to major version tags, not commit hashes.
- The bundled Python runtime and Ookla download were not audited.

## Dependencies
- The app has no runtime npm dependencies; `npm audit --omit=dev` reports none.
- Electron updated 45.8.0 → 45.8.1.
- `npm audit` still reports findings in build tooling under `electron-builder` 26.18.0 (notably `tar`). The offered fixes need a major downgrade or forced major overrides. They affect the build machine, which handles only this project's inputs. Recheck when electron-builder updates.
