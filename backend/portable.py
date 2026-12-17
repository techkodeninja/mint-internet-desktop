"""Desktop-only cross-platform probe adapters, using no curl dependency."""
import http.client
import ipaddress
import platform
import re
import shutil
import statistics
import socket
import time
import subprocess
from urllib.parse import urlsplit

def http_read(url, source=None, timeout=8, max_bytes=65536):
    conn=None
    try:
        target=urlsplit(url)
        if target.scheme not in ("http","https") or not target.hostname or target.username or target.password:
            return None
        cls=http.client.HTTPSConnection if target.scheme=="https" else http.client.HTTPConnection
        conn=cls(target.hostname,target.port,timeout=timeout,source_address=(source,0) if source else None)
        path=target.path or "/"
        if target.query: path+="?"+target.query
        conn.request("GET",path,headers={"Accept":"application/json, text/plain","Connection":"close"})
        res=conn.getresponse()
        if res.status != 200: return None
        data=res.read(max_bytes+1)
        return data.decode("utf-8") if len(data)<=max_bytes else None
    except (OSError,ValueError,UnicodeError,http.client.HTTPException):
        return None
    finally:
        if conn: conn.close()

def ping_details(connection):
    empty={"latency_ms":None,"packet_loss_percent":None,"rtt_variation_ms":None}
    try:
        # The desktop uses a fixed literal IPv4 ping target, avoiding ambiguous flags.
        address=str(ipaddress.IPv4Address(connection.ping_target))
        system=platform.system()
        ping=shutil.which("ping")
        if not ping: return empty
        if system=="Windows":
            args=[ping,"-4","-n","3","-w","2000"]
            if connection.interface: args+=["-S",connection.interface]
        elif system=="Darwin":
            args=[ping,"-n","-c","3","-W","2000"]
            if connection.interface: args+=["-S",connection.interface]
        else:
            args=[ping,"-4","-n","-c","3","-W","2","-w","7"]
            if connection.interface: args+=["-I",connection.interface]
        result=subprocess.run(args+[address],capture_output=True,text=True,errors="replace",timeout=10,
            creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0) if system=="Windows" else 0)
        # Windows replies contain time=...ms or a localized equivalent and TTL=.
        # Unix uses time=... ms. Do not report a fabricated RTT for other formats.
        values=[]
        for line in result.stdout.splitlines():
            if system=="Windows" and not re.search(r"\bTTL\s*=",line,re.I): continue
            m=re.search(r"(?:time|temps|zeit|tiempo|tempo|時間|时间)\s*([=<])\s*([\d.,]+)\s*ms",line,re.I)
            if m:
                value=float(m[2].replace(",","."))
                values.append(value/2 if m[1]=="<" else value)
        if values:
            return {"latency_ms":round(statistics.mean(values),2),"packet_loss_percent":round((3-min(3,len(values)))*100/3,2),
                    "rtt_variation_ms":round(statistics.pstdev(values),2)}
        if result.returncode in (0,1):
            loss=re.search(r"([\d.]+)%\s*packet loss",result.stdout)
            if loss: empty["packet_loss_percent"]=float(loss[1])
        return empty
    except (OSError,ValueError,subprocess.TimeoutExpired):
        return empty

def diagnostics(connection):
    start=time.monotonic()
    host=urlsplit(connection.ip_url).hostname
    try: addresses=sorted({addr[4][0] for addr in socket.getaddrinfo(host,None,socket.AF_INET,socket.SOCK_STREAM)})
    except OSError: addresses=[]
    from mintmonitor.probes import public_ip
    return {"target":connection.ping_target,"dns_host":host,"resolved_ipv4":addresses[:10],
            **ping_details(connection),"public_ip":public_ip(connection),"duration_seconds":round(time.monotonic()-start,2)}

def install():
    from mintmonitor import probes, integrations, server
    probes.curl=http_read
    probes.ping_details=ping_details
    integrations.ping_details=ping_details
    integrations.diagnostics=diagnostics
    server.diagnostics=diagnostics
