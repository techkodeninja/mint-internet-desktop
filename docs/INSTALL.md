# Install, upgrade and uninstall

Download from [GitHub Releases](https://github.com/techkodeninja/mint-internet-desktop/releases). The installers carry **no publisher signature** (see [SIGNING.md](SIGNING.md)).

## Verify the download
Releases from v0.1.0 include `SHA256SUMS.txt`.

- Linux: `sha256sum -c SHA256SUMS.txt --ignore-missing`
- macOS: `shasum -a 256 -c SHA256SUMS.txt --ignore-missing`
- Windows (PowerShell): `Get-FileHash .\<file>.exe` and compare with the file's line.

A checksum detects a damaged or altered download. It does not prove who built the file.

## Install
| System | File | Steps |
| --- | --- | --- |
| Windows x64 | `…win-x64.exe` | Run it. SmartScreen may warn; choose **More info**, then **Run anyway**. |
| macOS | `…mac-arm64.dmg` (Apple Silicon) or `…mac-x64.dmg` (Intel) | Drag to Applications. The first launch is blocked; allow it in **System Settings → Privacy & Security**. |
| Debian, Ubuntu | `…linux-amd64.deb` | `sudo apt install ./<file>.deb` |
| Fedora, openSUSE and other RPM systems | `…linux-x86_64.rpm` | `sudo dnf install ./<file>.rpm` or `sudo zypper install ./<file>.rpm` |
| Any Linux x64 | `…linux-x64.AppImage` | `chmod +x <file>` and run it. Needs FUSE 2 (`libfuse2`), or run with `APPIMAGE_EXTRACT_AND_RUN=1`. |

For an AppImage, **Settings → General → Show in the applications menu** adds a launcher.

## Upgrade
Quit the app from the tray menu, then install the new version over the old one. For an AppImage, replace the file and open the new one once so the startup and menu entries point to it. Settings and history are kept.

Linux AppImage users on v0.0.5–v0.0.8: those versions cannot find the old download name. They can find v0.1.0 and later.

## Uninstall
1. In **Settings → General**, turn off **Launch at system startup** and, for an AppImage, **Show in the applications menu**.
2. Quit the app.
3. Remove it: Windows **Settings → Apps**; macOS drag it to the Trash; `sudo apt remove mint-internet-desktop`; `sudo dnf remove mint-internet-desktop`; or delete the AppImage.
4. Optional, deletes settings, history and the saved password: remove `%APPDATA%\mint-internet-desktop` (Windows), `~/Library/Application Support/mint-internet-desktop` (macOS) or `~/.config/mint-internet-desktop` (Linux).
