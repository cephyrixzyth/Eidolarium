"""HTTPS for a threading HTTP server, shared by the studio's own server and the
phone remote. A server without a certificate answers plain HTTP as before."""
import http.server
import socket
import ssl


class TlsServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    tls = None
    # A client that never finishes its TLS hello must not hold a thread forever.
    handshake_timeout = 10

    def finish_request(self, request, client_address):
        if self.tls is None:
            return super().finish_request(request, client_address)
        # Runs on the request's own thread, so a slow handshake never stalls accept().
        try:
            request.settimeout(self.handshake_timeout)
            first = request.recv(1, socket.MSG_PEEK)
        except OSError:
            return
        if not first:
            return
        if first != b"\x16":
            # Plain HTTP on the HTTPS port: send the browser to the https:// address.
            return RedirectToHttps(request, client_address, self)
        try:
            conn = self.tls.wrap_socket(request, server_side=True)
        except (ssl.SSLError, OSError):
            return
        try:
            conn.settimeout(None)
            self.RequestHandlerClass(conn, client_address, self)
        finally:
            try:
                conn.close()
            except OSError:
                pass


class RedirectToHttps(http.server.BaseHTTPRequestHandler):
    server_version = "Eidolarium/1"

    def redirect(self):
        host = self.headers.get("Host", "")
        if not host or any(c in host for c in "/\\@ \r\n"):
            host = "%s:%d" % (self.server.server_address[0] if self.server.server_address[0] not in ("0.0.0.0", "::") else "localhost", self.server.server_address[1])
        self.send_response(308 if self.command not in ("GET", "HEAD") else 301)
        self.send_header("Location", "https://%s%s" % (host, self.path if self.path.startswith("/") else "/"))
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        self.end_headers()

    do_GET = do_HEAD = do_POST = redirect

    def log_message(self, fmt, *args):
        pass
