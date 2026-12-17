# Release checklist

- [ ] Version matches in `package.json` and `package-lock.json`; README and docs updated.
- [ ] Pull request builds pass on all four runners, including the install and launch checks.
- [ ] Try the PR's installers against a real gateway: sign in, reconnect, Wi-Fi settings read, notifications.
- [ ] Check tray, startup at login and settings on each operating system you can reach.
- [ ] Upgrade from the previous release and confirm settings survive.
- [ ] `npm audit --omit=dev` is clean.
- [ ] Merge, then tag the merge commit `vX.Y.Z` and push the tag with git (**publishes immediately**). Do not create the release on the GitHub website first; the workflow creates it.
- [ ] Confirm six installers and `SHA256SUMS.txt` are attached; verify one checksum.
- [ ] Do not describe builds as signed or notarized (see [SIGNING.md](SIGNING.md)).
