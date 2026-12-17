"""Smoke-test the executable on a loopback health endpoint; no real gateway needed."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
from urllib.request import urlopen

root=Path(__file__).resolve().parents[1]
executable=root/"backend-dist"/"mint-backend"/("mint-backend.exe" if sys.platform=="win32" else "mint-backend")
with tempfile.TemporaryDirectory() as directory:
    proc=subprocess.Popen([str(executable),"http://192.168.12.1",directory],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    timer=threading.Timer(20,proc.kill);timer.start()
    try:
        line=proc.stdout.readline().strip()
        if not line.startswith("MINT_DESKTOP_READY="): raise RuntimeError("Bundled backend failed to become ready")
        origin=f"http://127.0.0.1:{int(line.split('=')[1])}"
        with urlopen(origin+"/healthz",timeout=5) as result:
            assert json.load(result)=={"status":"ok"}
        with urlopen(origin+"/login",timeout=5) as result:
            assert b"gateway admin password" in result.read()
        proc.stdin.close()
        proc.wait(timeout=5)
        assert proc.returncode==0
        print("Bundled backend startup, assets, and parent-pipe shutdown verified")
    finally:
        timer.cancel()
        if proc.poll() is None:proc.kill();proc.wait()
