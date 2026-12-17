# Mint Internet Desktop

A native Electron companion to [Mint Internet](https://github.com/techkodeninja/mint-internet) for Windows, macOS, and Linux. It launches the existing Python monitor privately on your own computer and reuses its dashboard, with no second password and no Docker requirement.

## Getting started

Installers are produced by the **Desktop builds** GitHub Actions workflow:
- Windows x64: NSIS installer (.exe)
- macOS: Apple silicon and Intel (.dmg)
- Linux x64: AppImage, DEB and RPM

Guides: [install, upgrade and uninstall](docs/INSTALL.md) · [troubleshooting](docs/TROUBLESHOOTING.md) · [signing status](docs/SIGNING.md) · [distribution](docs/DISTRIBUTION.md) · [security review](docs/SECURITY-REVIEW.md) · [release checklist](docs/RELEASE-CHECKLIST.md)

Download the matching workflow artifact after the build succeeds, or use the installers attached to a tagged GitHub Release. Builds have no publisher signature and are not notarized; operating systems may show publisher or security warnings. Verify that the installer came from this repository. A packaged installer bundles the Python runtime. You do not need to install Node.js, Docker, or Python to use it. Linux AppImage may need the distribution's FUSE support.

1. Open Mint Internet Desktop.
2. Enter the configured private gateway IPv4 address (default `192.168.12.1`). **Check** probes only that address for the TMI signal API.
3. Enter your **gateway admin password**, not your Wi-Fi password. No separate dashboard password or environment variables.
4. Optionally choose **Remember password on this device**, then connect. The application will try to reconnect at the next launch if it can decrypt the saved password.

**Desktop Wi-Fi / UniFi mode (v0.0.6):** From the tray or app menu, choose **Gateway Wi-Fi / UniFi mode…** after signing in. It reads current 2.4 GHz and 5 GHz radio states, offers **Enable both**, **Disable both (UniFi)**, or a per-band toggle, requires confirmation, and verifies the gateway readback. Nothing is changed automatically: on first use, Wi-Fi remains in the gateway's existing (normally enabled) state. Unsupported firmware reports an error instead of forcing a change. Keep an Ethernet route to the gateway before disabling radios; this does not enable bridge mode or bypass double NAT.

**Gateway Wi-Fi:** In the dashboard's management controls, load the current Wi-Fi configuration to view and optionally change the 2.4 GHz and 5 GHz radio states. Wi-Fi is not automatically disabled or enabled by Mint Internet Desktop; the gateway's existing state is preserved unless you explicitly change it and confirm. This lets you disable the gateway radios when using UniFi access points while retaining Ethernet connectivity, subject to gateway firmware support.

The existing dashboard opens inside the desktop window. It includes signal and connection history, diagnostics, Wi-Fi/SSID and radio power controls, gateway management, and manual/scheduled Ookla speed tests (subject to the gateway firmware, platform and Ookla consent). By default, when the platform supports a system tray icon, closing the window keeps the monitor running. The tray or app menu can reopen the dashboard, change gateways, forget saved passwords, or quit completely. Native notifications report changes in computer internet probe status, with optional gateway signal alerts.

## Monitoring & notifications (v0.0.7)

Open **Settings** (Ctrl/Cmd+,) from the tray or application menu; the **Monitoring** and **Notifications** sections hold these options. The two status lines distinguish internet probes over the computer's outbound route from Mint gateway telemetry, including on UniFi WAN failover. A gateway can be unavailable while the computer remains online. Unknown or stale samples are not treated as outages.

- Desktop status monitoring is enabled by default, with a 30-second refresh. Choose 15, 30, 60 or 120 seconds, or turn it off to pause desktop status checks and alerts. The existing Python backend continues collecting history and serving the dashboard; this setting does not alter its probe schedule.
- Internet outage and recovery notifications are enabled by default. Weak-signal notifications are opt-in, based on available 5G and 4G RSRP and SINR readings. Choose RSRP and SINR thresholds (defaults: -110 dBm and 0 dB); readings strictly below either threshold are considered weak. Missing measurements do not themselves trigger alerts.
- Set a cooldown from off to 60 minutes (default: 5 minutes). Each alert type/band has its own cooldown, and alerts fire on transitions rather than every refresh. The first fresh internet sample establishes a baseline. Cooldowns are in memory for the active desktop session.
- **View outage history…** displays 24-hour sample uptime and the latest 20 outage/recovery events found among the most recent 1,000 stored events. The dashboard provides its own event list and signal history charts. History is collected by the backend, persisted locally per gateway, and unchanged by desktop notification preferences.
- Preferences are saved locally and restored on relaunch. Native notifications depend on OS support and notification permissions.

## Desktop experience (v0.0.8)

**Settings** has four sections:

- **General:** appearance (dark by default, light, or system), close to tray (on by default), minimize to tray, start minimized, launch at system startup, and reconnect. The appearance choice also applies to the dashboard and takes precedence over the dashboard's own theme button after a reload.
- **Monitoring:** turn desktop status checks on or off, set the refresh interval, and view outage history.
- **Notifications:** outage and weak-signal alerts, thresholds and cooldown.
- **Updates:** installed version, automatic checks and a manual check.

The tray icon carries a status dot: green (online), amber (weak or unavailable gateway telemetry), red (computer internet offline) or grey (paused, waiting or not connected). The menu repeats this in words. The window's size and position are restored if still on a connected screen (some Wayland desktops ignore position).

| Shortcut (Ctrl on Windows/Linux, Cmd on macOS) | Action |
| --- | --- |
| Ctrl/Cmd+, | Settings |
| Ctrl/Cmd+D | Open the main window |
| Ctrl/Cmd+Shift+R | Reconnect |
| Ctrl/Cmd+U | Check for updates |
| Ctrl/Cmd+W | Close window |
| Ctrl/Cmd+Q | Quit |

Shortcuts work while an app window is focused; they are not global hotkeys.

**Platform notes:** Launch at startup is offered in installed builds only. On Linux it writes `~/.config/autostart/mint-internet-desktop.desktop`, pointing at the AppImage; if you move or update the AppImage, open it once to repoint the entry. Turn the option off before removing the app. Unsigned macOS builds may be refused a login item, in which case the app says so. Some Linux desktops (for example GNOME without an AppIndicator extension) do not display tray icons; if the window seems to disappear, launch the app again, or turn off the tray options.

## Local data and security

- The backend listens on a randomly allocated loopback port only; it is not remotely accessible. The desktop creates an in-memory browser session and never disables Electron's sandbox or context isolation.
- Credentials are verified directly using the gateway login API. The backend keeps the current management password in process memory while running. It does not write the new password to its gateway credential file.
- Optional remembered passwords are encrypted via Electron safeStorage. On Linux, saving is disabled when an actual supported keyring is unavailable; insecure fallback is rejected. Windows uses OS user-account protection and macOS uses Keychain. This is not protection against another malicious app running as your user.
- The password isn't embedded in config or passed as a process argument. Local history is stored in an application-data directory, separately per gateway. Switching gateway does not merge histories. Explicit sign-out/forget removes the saved password; the backend stops when you quit.
- A new session requires a reachable, compatible gateway. If your gateway fails or the session expires, a new sign-in may be necessary; a remembered password is used to renew an expired local session when possible. Quit the app rather than only closing its window to end background monitoring.
- A gateway often speaks plain HTTP on its LAN. Only connect on a trusted network. The project is independent; it is not affiliated with Mint Mobile or T-Mobile.
- The desktop manages one active gateway at a time. For continuous remote or multiple-WAN monitoring, use the separate server project. Internet-probe IP and speed results reflect the computer's actual outbound route (including UniFi policy routing and failover), not necessarily its selected gateway.
- No network-range scanning, remote-host mode, publisher-signed installers, or unattended automatic application updates are included. The desktop checks GitHub Releases for newer versions and offers a user-confirmed download and installer launch; Linux AppImages are opened manually. Ping availability and parsing depend on the installed platform ping utility; unrecognized output remains unavailable. Ookla is downloaded only after the user's explicit consent by the existing monitor.

## Development

Requires Git, Node.js 22.12+ (24 recommended), and Python 3.12. From the repository:

```bash
npm ci
npm run setup
npm start
```

`npm run setup` fetches the exact upstream commit in `backend-source.json` into `vendor/mint-internet`. The pinned backend must include gateway-password authentication (introduced in upstream PR #9). The upstream server remains the source of truth for the dashboard and gateway API. The desktop includes a small launch adapter and portable probe adapters rather than duplicating the web app. Update the pinned commit deliberately and rerun tests when upgrading.

For local tests:

```bash
npm test
python3 -m unittest discover -s tests -p 'test_*.py' -v
```

On Windows use `py -3` (or `python`) instead of `python3`. Tests simulate a gateway; no real Mint credentials are needed.

Build a standalone installer on the corresponding OS:

```bash
python3 -m pip install pyinstaller==6.22.3
python3 scripts/package-backend.py
python3 scripts/smoke-bundle.py
npm run dist
```

The workflow builds the backend and installers on platform-native runners, then uploads the output as artifacts. Push a matching version tag (for example `v0.0.4` with package version `0.0.4`) to publish the successful matrix's installers to GitHub Releases. Update the package version and lockfile before tagging.

## Support

Report desktop-specific issues in this repository. For firmware-specific API questions or web dashboard functionality, see the upstream Mint Internet project.
