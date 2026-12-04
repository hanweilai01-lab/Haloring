#!/usr/bin/env python3
"""Password-protected static gateway for the HALORING preview."""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import mimetypes
import os
import secrets
import time
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit


PROJECT_DIR = Path(__file__).resolve().parent
STATIC_DIR = (PROJECT_DIR / "dist").resolve()
ENV_FILE = PROJECT_DIR / ".access.env"
PREFIX = "/ring-showcase/dist/"
AUTH_PAGE = "/_haloring/access"
LOGIN_API = "/_haloring/login"
SESSION_COOKIE = "haloring_access"
SESSION_TTL = 365 * 24 * 60 * 60
MAX_LOGIN_ATTEMPTS = 8
LOCKOUT_SECONDS = 10 * 60
FAILED_LOGINS: dict[str, list[float]] = {}


def load_settings() -> tuple[str, bytes]:
    values: dict[str, str] = {}
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip().strip('"').strip("'")
    password = os.environ.get("HALORING_ACCESS_PASSWORD") or values.get("HALORING_ACCESS_PASSWORD")
    session_secret = os.environ.get("HALORING_SESSION_SECRET") or values.get("HALORING_SESSION_SECRET")
    if not password:
        raise SystemExit(
            f"Missing HALORING_ACCESS_PASSWORD. Set it in {ENV_FILE} or the environment."
        )
    if len(password) < 4:
        raise SystemExit("HALORING_ACCESS_PASSWORD must be at least 4 characters.")
    if not session_secret:
        raise SystemExit(
            f"Missing HALORING_SESSION_SECRET. Set it in {ENV_FILE} or the environment."
        )
    return password, session_secret.encode("utf-8")


LOGIN_PAGE = r"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="theme-color" content="#f8f2e8">
  <title>HALORING · 访问验证</title>
  <style>
    *{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#f8f2e8;color:#392619;font-family:'Segoe UI','Microsoft YaHei',sans-serif}body{min-height:100svh;display:grid;place-items:center;padding:24px}.gate{width:min(100%,430px);padding:62px 36px 56px;text-align:center}.wordmark{display:block;width:min(100%,420px);height:auto;margin:0 auto 26px}.eyebrow{margin:0 0 14px;color:#87522d;font-size:12px;letter-spacing:.22em}.gate h1{margin:0;font-size:clamp(26px,8vw,34px);font-weight:400;letter-spacing:.04em}.hint{margin:14px 0 34px;color:#74645a;font-size:15px;line-height:1.8}.form{display:flex;flex-direction:column;gap:14px}.form input{width:100%;height:56px;padding:0 20px;border:1px solid #d8cbbc;border-radius:999px;background:#fcfaf6;color:#392619;font:inherit;font-size:16px;outline:none}.form input:focus{border-color:#87522d;box-shadow:0 0 0 3px #87522d18}.form input::placeholder{color:#a19386}.form button{height:56px;border:0;border-radius:999px;background:#74451f;color:#fff8ef;font:inherit;font-size:16px;letter-spacing:.08em;cursor:pointer}.form button:disabled{opacity:.65;cursor:wait}.error{min-height:24px;margin:0;color:#a13e2d;font-size:14px}.fine{margin:24px 0 0;color:#9b8a7c;font-size:11px;letter-spacing:.16em}@media(max-width:480px){.gate{padding:52px 12px 44px}}
  </style>
</head>
<body>
  <main class="gate">
    <img class="wordmark" src="{{WORDMARK_DATA_URI}}" alt="HALORING">
    <p class="eyebrow">IN TUNE WITH YOU</p>
    <h1>欢迎回来</h1>
    <p class="hint">请输入访问密码，继续浏览 HALORING。</p>
    <form class="form" id="login-form">
      <input id="password" name="password" type="password" placeholder="访问密码" autocomplete="current-password" required autofocus>
      <button id="submit" type="submit">进入网站 <span aria-hidden="true">↗</span></button>
      <p class="error" id="error" role="status" aria-live="polite"></p>
    </form>
    <p class="fine">PRIVATE PREVIEW</p>
  </main>
  <script>
    const params=new URLSearchParams(location.search);let next=params.get('next')||'/ring-showcase/dist/home.html#page-top';
    if(!next.startsWith('/ring-showcase/dist/')||next.startsWith('//'))next='/ring-showcase/dist/home.html#page-top';
    if(next.split(/[?#]/,1)[0].endsWith('/home.html')&&!next.includes('#'))next+='#page-top';
    const form=document.getElementById('login-form'),button=document.getElementById('submit'),error=document.getElementById('error');
    const preloadUrls=[...Array.from({length:11},(_,index)=>`/ring-showcase/dist/assets/home-sequence/1_${String(index).padStart(5,'0')}.jpg`),'/ring-showcase/dist/assets/brand-video.mp4','/ring-showcase/dist/assets/home-sensing-video.mp4'];
    async function warmHomepage(){let complete=0;button.textContent='正在准备首页…';document.getElementById('password').disabled=true;error.style.color='#74645a';error.textContent=`首页视频与首屏画面准备中（0/${preloadUrls.length}）`;let failures=0;let cursor=0;const workers=Array.from({length:4},async()=>{while(cursor<preloadUrls.length){const url=preloadUrls[cursor++];try{const response=await fetch(url,{credentials:'same-origin',cache:'force-cache'});if(!response.ok)throw new Error('asset unavailable');await response.arrayBuffer()}catch{failures++}complete++;error.textContent=`首页视频与首屏画面准备中（${complete}/${preloadUrls.length}）`}});await Promise.all(workers);if(failures)error.textContent='部分画面预载失败，正在进入首页…';else error.textContent='首页画面已准备好，正在进入…';location.replace(next)}
    form.addEventListener('submit',async event=>{event.preventDefault();error.style.color='';error.textContent='';button.disabled=true;try{const response=await fetch('/_haloring/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:document.getElementById('password').value})});const result=await response.json();if(!response.ok){error.textContent=result.message||'密码不正确，请重试。';return}await warmHomepage()}catch{error.textContent='暂时无法验证，请稍后重试。'}finally{button.disabled=false;document.getElementById('password').disabled=false}});
  </script>
</body>
</html>"""


class Gateway(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address: tuple[str, int], password: str, secret: bytes, secure_cookie: bool):
        super().__init__(address, Handler)
        self.password = password
        self.secret = secret
        self.secure_cookie = secure_cookie


class Handler(BaseHTTPRequestHandler):
    server: Gateway
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args: object) -> None:
        # Keep credentials and query strings out of logs.
        path = urlsplit(self.path).path
        print(f"{self.client_address[0]} {self.command} {path} - {fmt % args}")

    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "DENY")
        super().end_headers()

    def do_GET(self) -> None:
        parsed = urlsplit(self.path)
        path = parsed.path
        if path == AUTH_PAGE:
            logo = base64.b64encode((STATIC_DIR / "assets" / "access-wordmark.png").read_bytes()).decode("ascii")
            body = LOGIN_PAGE.replace("{{WORDMARK_DATA_URI}}", f"data:image/png;base64,{logo}").encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/" or path == "/ring-showcase/":
            self.redirect(PREFIX + "home.html")
            return
        if not path.startswith(PREFIX):
            self.send_error(404)
            return
        if not self.is_authenticated():
            if "text/html" in self.headers.get("Accept", ""):
                target = quote(path + (("?" + parsed.query) if parsed.query else ""), safe="/:?=&%#")
                self.redirect(AUTH_PAGE + "?next=" + target)
            else:
                self.send_error(401, "Password required")
            return
        self.serve_file(path, head=False)

    def do_HEAD(self) -> None:
        parsed = urlsplit(self.path)
        if parsed.path.startswith(PREFIX) and not self.is_authenticated():
            self.send_error(401, "Password required")
            return
        self.serve_file(parsed.path, head=True)

    def do_POST(self) -> None:
        if urlsplit(self.path).path != LOGIN_API:
            self.send_error(404)
            return
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > 4096:
            self.json_response(400, {"message": "请求无效，请重试。"})
            return
        ip = self.client_address[0]
        now = time.time()
        attempts = [stamp for stamp in FAILED_LOGINS.get(ip, []) if now - stamp < LOCKOUT_SECONDS]
        FAILED_LOGINS[ip] = attempts
        if len(attempts) >= MAX_LOGIN_ATTEMPTS:
            self.json_response(429, {"message": "尝试次数过多，请稍后再试。"})
            return
        try:
            data = json.loads(self.rfile.read(length))
            supplied = data.get("password", "")
            if not isinstance(supplied, str):
                raise ValueError
        except (json.JSONDecodeError, UnicodeDecodeError, ValueError, AttributeError):
            self.json_response(400, {"message": "请求无效，请重试。"})
            return
        if not hmac.compare_digest(supplied.encode("utf-8"), self.server.password.encode("utf-8")):
            attempts.append(now)
            FAILED_LOGINS[ip] = attempts
            self.json_response(401, {"message": "密码不正确，请重试。"})
            return
        FAILED_LOGINS.pop(ip, None)
        expires = int(now) + SESSION_TTL
        signature = hmac.new(self.server.secret, f"{expires}".encode(), hashlib.sha256).hexdigest()
        value = f"{expires}.{signature}"
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Set-Cookie", self.cookie_header(value, SESSION_TTL))
        body = b'{"ok":true}'
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def cookie_header(self, value: str, max_age: int) -> str:
        secure = "; Secure" if self.server.secure_cookie else ""
        return f"{SESSION_COOKIE}={value}; Path=/; Max-Age={max_age}; HttpOnly; SameSite=Strict{secure}"

    def is_authenticated(self) -> bool:
        cookie = self.headers.get("Cookie", "")
        token = ""
        for part in cookie.split(";"):
            key, sep, value = part.strip().partition("=")
            if sep and key == SESSION_COOKIE:
                token = value
                break
        expiry_text, sep, signature = token.partition(".")
        if not sep or not expiry_text.isdigit() or int(expiry_text) < int(time.time()):
            return False
        expected = hmac.new(self.server.secret, expiry_text.encode(), hashlib.sha256).hexdigest()
        return hmac.compare_digest(signature, expected)

    def serve_file(self, url_path: str, head: bool) -> None:
        if not url_path.startswith(PREFIX):
            self.send_error(404)
            return
        relative = unquote(url_path[len(PREFIX):])
        candidate = (STATIC_DIR / relative).resolve()
        if not candidate.is_relative_to(STATIC_DIR):
            self.send_error(404)
            return
        if candidate.is_dir():
            candidate = candidate / "index.html"
        if not candidate.is_file():
            self.send_error(404)
            return
        size = candidate.stat().st_size
        start, end, status = 0, size - 1, 200
        range_header = self.headers.get("Range")
        if range_header:
            try:
                unit, value = range_header.split("=", 1)
                first, last = value.split("-", 1)
                if unit != "bytes":
                    raise ValueError
                if first:
                    start = int(first)
                    end = int(last) if last else size - 1
                else:
                    suffix = int(last)
                    start = max(0, size - suffix)
                if start < 0 or end < start or start >= size:
                    raise ValueError
                end = min(end, size - 1)
                status = 206
            except ValueError:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
        length = max(0, end - start + 1)
        content_type = mimetypes.guess_type(candidate.name)[0] or "application/octet-stream"
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Last-Modified", formatdate(candidate.stat().st_mtime, usegmt=True))
        cache_policy = "no-store" if candidate.suffix.lower() in {".html", ".htm"} else f"private, max-age={SESSION_TTL}"
        self.send_header("Cache-Control", cache_policy)
        self.send_header("Accept-Ranges", "bytes")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        if not head:
            with candidate.open("rb") as stream:
                stream.seek(start)
                remaining = length
                while remaining:
                    chunk = stream.read(min(1024 * 1024, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)

    def redirect(self, location: str) -> None:
        self.send_response(303)
        self.send_header("Location", location)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def json_response(self, status: int, payload: dict[str, object]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve HALORING behind a shared password.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8081)
    parser.add_argument("--secure-cookie", action="store_true", help="Set when served over HTTPS.")
    args = parser.parse_args()
    password, secret = load_settings()
    server = Gateway((args.host, args.port), password, secret, args.secure_cookie)
    print(f"HALORING protected preview: http://{args.host}:{args.port}{PREFIX}")
    print("Access password loaded; use Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
