"""Own the monitor process for one Electron instance; stdin EOF shuts it down."""
import json
import logging
import os
from pathlib import Path
import socketserver
import sys
import threading
from http.server import ThreadingHTTPServer
from dataclasses import replace

# Only used during local development. PyInstaller resolves the same modules.
if not getattr(sys,"frozen",False):
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"vendor"/"mint-internet"))
from mintmonitor.config import Settings
from mintmonitor.g4ar import local_gateway
from mintmonitor.monitor import Monitor
from mintmonitor.server import handler_factory
from mintmonitor.storage import Storage
from portable import install

class LoopbackServer(ThreadingHTTPServer):
    # HTTPServer.server_bind does a reverse DNS lookup for its own name, which can
    # block for over 30 seconds on macOS. A loopback-only server never needs it.
    def server_bind(self):
        socketserver.TCPServer.server_bind(self)
        self.server_name,self.server_port=self.server_address[:2]

def main():
    if len(sys.argv)!=3:
        raise SystemExit("usage: launch.py GATEWAY_ORIGIN DATA_DIRECTORY")
    if "auth_gateway" not in Settings.__dataclass_fields__:
        raise SystemExit("Incompatible Mint Internet backend: gateway authentication is required. Run npm run setup to fetch the pinned backend.")
    gateway=sys.argv[1]
    if not local_gateway(gateway):
        raise SystemExit("A local IPv4 gateway is required")
    data=Path(sys.argv[2]).resolve()
    data.mkdir(mode=0o700,parents=True,exist_ok=True)
    # Desktop settings are intentionally isolated from any ambient MINT_* settings.
    for name in list(os.environ):
        if name.startswith("MINT_"): del os.environ[name]
    os.chdir(data)
    config=data/"desktop-config.json"
    config.write_text(json.dumps({"auth_mode":"gateway","connections":[{"id":"mint","name":"Mint Home Internet",
        "gateway":gateway,"adapter":"tmi","ping_target":"1.1.1.1"}]}),encoding="utf-8")
    os.environ.update(MINT_CONFIG=str(config),MINT_DB=str(data/"monitor.sqlite3"),MINT_BIND="127.0.0.1")
    # The generated directory never contains a dotenv file; reject rather than load one.
    if (data/".env").exists(): raise SystemExit("Remove the unexpected .env file from the desktop data directory.")
    settings=Settings.load()
    if settings.auth_gateway != "mint":
        raise SystemExit("The desktop backend must use gateway authentication.")
    settings=replace(settings,bind="127.0.0.1",secure_cookie=False)
    # The config, database and credential paths are absolute. Do not allow
    # short-lived ping/CLI subprocesses to inherit the per-gateway data
    # directory as their working directory: on Windows an orphaned probe can
    # otherwise keep that directory locked even after the monitor exits.
    os.chdir(data.parent)
    install()
    storage=Storage(settings.db)
    monitor=Monitor(settings,storage)
    with LoopbackServer(("127.0.0.1",0),handler_factory(settings,storage,monitor)) as server:
        def watch_parent():
            try:
                sys.stdin.buffer.read()
            finally:
                server.shutdown()
        monitor.start()
        threading.Thread(target=watch_parent,daemon=True).start()
        print(f"MINT_DESKTOP_READY={server.server_port}",flush=True)
        try: server.serve_forever()
        finally: monitor.stop.set()

if __name__=="__main__":
    logging.basicConfig(level=logging.WARNING)
    main()
