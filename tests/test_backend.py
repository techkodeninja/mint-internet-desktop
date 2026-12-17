from contextlib import closing
import http.client
import http.server
import json
import os
from pathlib import Path
import socketserver
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest

ROOT=Path(__file__).resolve().parents[1]

class Gateway(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,code,value):
        content=json.dumps(value).encode()
        self.send_response(code);self.send_header("Content-Length",str(len(content)));self.end_headers();self.wfile.write(content)
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path=="/TMI/v1/auth/login" and body=={"username":"admin","password":"desktop-test-only"}:
            self.reply(200,{"auth":{"token":"test-token"}})
        else:self.reply(401,{})
    def do_GET(self):
        if self.path.startswith("/TMI/v1/gateway?"):
            self.reply(200,{"signal":{"5g":{"rsrp":-90}}})
        elif self.path=="/TMI/v1/network/configuration/v2?get=ap" and self.headers.get("Authorization")=="Bearer test-token":
            self.reply(200,{"ssids":[{"ssidName":"Test gateway"}]})
        else:self.reply(404,{})

class TestServer(http.server.ThreadingHTTPServer):
    def server_bind(self):  # no reverse DNS lookup (slow on macOS)
        socketserver.TCPServer.server_bind(self)
        self.server_name,self.server_port=self.server_address[:2]

class DesktopBackendTests(unittest.TestCase):
    def test_full_login_and_management(self):
        gateway=TestServer(("127.0.0.1",0),Gateway)
        thread=threading.Thread(target=gateway.serve_forever,daemon=True);thread.start()
        try:
            with tempfile.TemporaryDirectory() as temp:
                proc=subprocess.Popen([sys.executable,str(ROOT/"backend"/"launch.py"),
                    f"http://127.0.0.1:{gateway.server_port}",temp],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
                timer=threading.Timer(60,proc.kill);timer.start()
                try:
                    line=proc.stdout.readline().strip()
                    if not line.startswith("MINT_DESKTOP_READY="):
                        if proc.poll() is None: proc.kill()
                        proc.wait(timeout=10)
                        self.fail(f"Monitor did not start (exit {proc.returncode}). stdout: {line!r}\nstderr: {proc.stderr.read()}")
                    port=int(line.split("=")[1])
                    def request(route,body=None,cookie=None):
                        conn=http.client.HTTPConnection("127.0.0.1",port,timeout=10)
                        headers={"Content-Type":"application/json","X-Mint-Action":"confirmed"}
                        if cookie:headers["Cookie"]=cookie
                        try:
                            conn.request("GET" if body is None else "POST",route,None if body is None else json.dumps(body),headers)
                            r=conn.getresponse();return r.status,r.read(),r.getheader("Set-Cookie")
                        finally:conn.close()
                    self.assertEqual(request("/healthz")[0],200)
                    self.assertEqual(request("/api/v1/settings")[0],401)
                    self.assertEqual(request("/api/v1/auth/login",{"username":"admin","password":"wrong"})[0],401)
                    status,_,cookie=request("/api/v1/auth/login",{"username":"admin","password":"desktop-test-only"})
                    self.assertEqual(status,200)
                    cookie=cookie.split(";")[0]
                    self.assertEqual(json.loads(request("/api/v1/settings",cookie=cookie)[1])["auth_mode"],"gateway")
                    monitor_status=json.loads(request("/api/v1/connections/mint/status",cookie=cookie)[1])
                    self.assertTrue(monitor_status["management_enabled"])
                    self.assertIn("stale",monitor_status)
                    self.assertIn("latest",monitor_status)
                    self.assertIn("percent",monitor_status["uptime_24h"])
                    self.assertIn("samples",monitor_status["uptime_24h"])
                    # Seed persisted events to exercise the exact desktop history endpoint.
                    # sqlite3's own context manager only commits; close explicitly so
                    # Windows can delete the temporary directory afterwards.
                    with closing(sqlite3.connect(Path(temp)/"monitor.sqlite3")) as db, db:
                        db.execute("INSERT INTO events(connection,ts,kind,message) VALUES(?,?,?,?)",
                                   ("mint",1,"outage","Test outage"))
                        db.execute("INSERT INTO events(connection,ts,kind,message) VALUES(?,?,?,?)",
                                   ("mint",2,"recovered","Test recovery"))
                    event_route="/api/v1/connections/mint/events?limit=1000"
                    self.assertEqual(request(event_route)[0],401)
                    events=json.loads(request(event_route,cookie=cookie)[1])["items"]
                    self.assertIn({"ts":1,"kind":"outage","message":"Test outage"},events)
                    self.assertIn({"ts":2,"kind":"recovered","message":"Test recovery"},events)
                    self.assertEqual(request("/api/v1/connections/mint/wifi",cookie=cookie)[0],200)
                    self.assertFalse((Path(temp)/"credentials.json").exists())
                    self.assertEqual(request("/api/v1/auth/logout",{},cookie)[0],200)
                    self.assertEqual(request("/api/v1/settings",cookie=cookie)[0],401)
                    proc.stdin.close()
                    self.assertEqual(proc.wait(timeout=5),0)
                finally:
                    timer.cancel()
                    if proc.poll() is None:proc.kill();proc.wait()
                    for stream in (proc.stdin,proc.stdout,proc.stderr):stream.close()
        finally:
            gateway.shutdown();gateway.server_close();thread.join()

class LaunchTests(unittest.TestCase):
    def test_server_binds_without_a_name_lookup(self):
        sys.path[:0]=[str(ROOT/"backend"),str(ROOT/"vendor"/"mint-internet")]
        from launch import LoopbackServer
        from unittest.mock import patch
        with patch("socket.getfqdn",side_effect=AssertionError("name lookup")):
            with LoopbackServer(("127.0.0.1",0),http.server.BaseHTTPRequestHandler) as server:
                self.assertEqual(server.server_name,"127.0.0.1")
                self.assertGreater(server.server_port,0)

class PortableTests(unittest.TestCase):
    def test_windows_and_mac_ping_parsing(self):
        sys.path.insert(0,str(ROOT/"backend"))
        from portable import ping_details
        from types import SimpleNamespace
        from unittest.mock import patch
        connection=SimpleNamespace(ping_target="1.1.1.1",interface=None)
        for system,output in (("Windows","Reply from 1.1.1.1: bytes=32 time=5ms TTL=55\nReply from 1.1.1.1: bytes=32 time=7ms TTL=55"),("Darwin","64 bytes from 1.1.1.1: icmp_seq=0 ttl=56 time=5.0 ms\n64 bytes from 1.1.1.1: icmp_seq=1 ttl=56 time=7.0 ms")):
            with patch("portable.platform.system",return_value=system),patch("portable.shutil.which",return_value="ping"),patch("portable.subprocess.run",return_value=SimpleNamespace(stdout=output,returncode=0)) as runner:
                result=ping_details(connection)
                self.assertEqual(result["latency_ms"],6)
                self.assertEqual(result["packet_loss_percent"],33.33)
                self.assertEqual(result["rtt_variation_ms"],1)
                self.assertEqual(runner.call_args.args[0][-1],"1.1.1.1")
