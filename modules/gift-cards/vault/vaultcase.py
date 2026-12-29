"""A vault served on a real Unix socket with made-up members, for the tests beside it."""
import http.client
import json
import os
import socket
import tempfile
import threading
import unittest

import server as vault_server
import store as stores

ORIGIN = 'https://wallet.example.ts.net'
ALEX = 'alex@example.com'
SAM = 'sam@example.com'


class UnixConnection(http.client.HTTPConnection):
    def __init__(self, path):
        super().__init__('localhost', timeout=10)
        self.path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.path)


class VaultCase(unittest.TestCase):
    def setUp(self):
        # A Unix socket's path is short on macOS, so not under the long default temp folder.
        folder = tempfile.TemporaryDirectory(dir='/tmp')
        self.addCleanup(folder.cleanup)
        self.folder = folder.name
        self.config = os.path.join(self.folder, 'config')
        with open(self.config, 'w') as config:
            config.write(f'MEMBERS="{ALEX}=Alex {SAM}=Sam"\n')
        web = os.path.join(self.folder, 'web')
        os.makedirs(os.path.join(web, 'assets'))
        for name, text in (('index.html', '<title>Gift cards</title>'), (os.path.join('assets', 'app.js'), 'app()')):
            with open(os.path.join(web, name), 'w') as file:
                file.write(text)
        self.vault = stores.Store(os.path.join(self.folder, 'store'))
        self.socket = os.path.join(self.folder, 'vault.sock')
        server = vault_server.serve(self.socket, self.vault, origin=ORIGIN, config=self.config, web=web,
                                    merchants=os.path.join(os.path.dirname(__file__), 'merchants.json'))
        threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

    def send(self, method, path, body=None, login=ALEX, origin=ORIGIN, headers=None):
        """One request as `tailscale serve` passes it on. Gives the status, the headers and the body."""
        sent = dict(headers or {})
        if login:
            sent['Tailscale-User-Login'] = login
        if origin and method not in ('GET', 'HEAD'):
            sent['Origin'] = origin
        if isinstance(body, dict):
            body = json.dumps(body).encode()
            sent.setdefault('Content-Type', 'application/json')
        connection = UnixConnection(self.socket)
        try:
            connection.request(method, path, body=body, headers=sent)
            reply = connection.getresponse()
            data = reply.read()
            if reply.headers.get_content_type() == 'application/json':
                data = json.loads(data)
            return reply.status, reply.headers, data
        finally:
            connection.close()

    def ok(self, method, path, body=None, **how):
        status, _, data = self.send(method, path, body, **how)
        self.assertEqual(status, 200, data)
        return data

    def add(self, client_id='card-0001', **fields):
        fields = {'merchant': 'Harbour Grocers', 'balance_cents': 10000, 'card_number': '6006 4912 3456 4821',
                  'pin': '7319', **fields}
        return self.ok('POST', '/api/cards', {'client_id': client_id, **fields})['card']
