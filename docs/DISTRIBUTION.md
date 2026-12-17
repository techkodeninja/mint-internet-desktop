# Distribution channels (investigated December 2026)

**Blocker for most channels: the repository has no license file.** Without one, others have no permission to redistribute the app. Choosing a license is the owner's decision.

| Channel | What it needs | Notes |
| --- | --- | --- |
| GitHub Releases | Nothing more | Current channel: AppImage, DEB, RPM, EXE, DMG. |
| [Flathub](https://docs.flathub.org/docs/for-app-authors/requirements) | Redistributable license, MetaInfo, `io.github.…` app ID, build from source with no network | Its generative AI policy requires disclosure of AI-generated code and docs, forbids AI-generated manifests and AI-opened submissions. This project has AI-assisted work, so the owner must write the manifest and submit it personally, with disclosure. Acceptance is not guaranteed. |
| [AppImageHub](https://docs.appimage.org/packaging-guide/distribution.html) | A pull request adding a file with the repository link; automated review of the AppImage | Lowest effort once licensed. |
| APT / DNF repository | Hosting and a GPG signing key to protect | Gives automatic updates; more maintenance. |

Recommendation: pick a license, then try AppImageHub. Defer Flathub and package repositories until after v0.1.0.
