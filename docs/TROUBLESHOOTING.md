# Troubleshooting

| Problem | What to try |
| --- | --- |
| Gateway rejected the password | Use the gateway **admin** password, not the Wi-Fi password. After repeated attempts, wait a minute. |
| Gateway unreachable | Join the gateway's network, confirm the address (default `192.168.12.1`) and press **Check**. A VPN or a second router can block the route. |
| Local monitor did not start | Choose **Reconnect**. If it persists, reinstall; security software may be blocking `mint-backend`. |
| Window disappeared | Launch the app again. On GNOME without an AppIndicator extension there may be no tray icon; turn off the tray options in Settings. |
| AppImage does not start | `chmod +x` it, install `libfuse2`, or run with `APPIMAGE_EXTRACT_AND_RUN=1`. |
| Password is not remembered on Linux | Install and unlock GNOME Keyring or KWallet. The app will not store it without one. |
| macOS says the app cannot be opened | Allow it under **System Settings → Privacy & Security**. Only do this for a download from this repository whose checksum matches. |
| No notifications | Enable desktop status monitoring in Settings and allow notifications in the operating system. |
| Update download fails its checksum | Try again. If it repeats, do not install it; open an issue. |

When reporting a problem, include the app version (Settings → Updates), operating system, how you installed it and the message shown. Do not include your gateway password.
