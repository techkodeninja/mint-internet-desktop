"""Build a platform-native Python backend with its bundled static dashboard."""
from pathlib import Path
import subprocess
import sys
root=Path(__file__).resolve().parents[1]
vendor=root/"vendor"/"mint-internet"
if not (vendor/"mintmonitor"/"static").is_dir():
    raise SystemExit("Fetch the pinned backend first with npm run setup")
subprocess.run([sys.executable,"-m","PyInstaller","--noconfirm","--clean","--onedir","--name","mint-backend",
                "--paths",str(vendor),"--add-data",f"{vendor/'mintmonitor'/'static'}:mintmonitor/static",
                "--distpath",str(root/"backend-dist"),"--workpath",str(root/"backend-build"),
                "--specpath",str(root/"backend-build"),str(root/"backend"/"launch.py")],check=True,cwd=root)
