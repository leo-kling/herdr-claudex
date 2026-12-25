"""HTTPS for Director's commands, with whichever python3 runs them (see CONTRACT.md, "HTTPS certificates")."""
from __future__ import annotations

import http.client
import os
import re
import ssl
import subprocess
import sys
import urllib.error
import urllib.request
from contextlib import suppress
from functools import lru_cache

# Where systems keep the root certificates: the system's own file first, then Homebrew's.
BUNDLES = (
    "/etc/ssl/cert.pem",  # macOS, Alpine, BSD
    "/etc/ssl/certs/ca-certificates.crt",  # Debian, Ubuntu, Arch
    "/etc/pki/tls/certs/ca-bundle.crt",  # Fedora, Red Hat
    "/etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem",
    "/etc/ssl/ca-bundle.pem",  # openSUSE
    "/opt/homebrew/etc/ca-certificates/cert.pem",
    "/usr/local/etc/ca-certificates/cert.pem",
    "/home/linuxbrew/.linuxbrew/etc/ca-certificates/cert.pem",
    "/opt/homebrew/etc/openssl@3/cert.pem",
    "/usr/local/etc/openssl@3/cert.pem",
)


APPLE_ROOTS = "/System/Library/Keychains/SystemRootCertificates.keychain"


@lru_cache(maxsize=1)
def apple_roots() -> str:
    """The public roots macOS itself trusts. Its /etc/ssl/cert.pem lacks recent ones, so some sites would fail."""
    if sys.platform != "darwin":
        return ""
    with suppress(OSError, subprocess.SubprocessError):
        return subprocess.run(["/usr/bin/security", "find-certificate", "-a", "-p", APPLE_ROOTS], stdin=subprocess.DEVNULL,
                              capture_output=True, text=True, timeout=10, check=True).stdout
    return ""


def own_store() -> ssl.SSLContext:
    """What this Python trusts by itself, or what SSL_CERT_FILE and SSL_CERT_DIR name."""
    chosen = {key: os.environ[name] for key, name in (("cafile", "SSL_CERT_FILE"), ("capath", "SSL_CERT_DIR")) if os.environ.get(name)}
    if not chosen or not ssl.OPENSSL_VERSION.startswith("LibreSSL"):
        return ssl.create_default_context()
    store = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)  # LibreSSL, in Apple's Python, ignores both variables
    for key, path in chosen.items():
        with suppress(OSError):
            store.load_verify_locations(**{key: path})
    return store


def holds_certificates(store: ssl.SSLContext) -> bool:
    """Certificates in a folder are read during a connection, so the store does not count them."""
    if store.cert_store_stats()["x509"]:
        return True
    for folder in (os.environ.get("SSL_CERT_DIR") or ssl.get_default_verify_paths().openssl_capath).split(os.pathsep):
        try:
            if any(re.fullmatch(r"[0-9a-f]{8}\.\d+", name) for name in os.listdir(folder or ".")):
                return True
        except OSError:
            pass
    return False


def context() -> ssl.SSLContext:
    """A context that always verifies: Python's own certificates, or the system's when it has none."""
    verified = own_store()
    chosen = [name for name in ("SSL_CERT_FILE", "SSL_CERT_DIR") if os.environ.get(name)]
    if not chosen and apple_roots():
        with suppress(ssl.SSLError):
            verified.load_verify_locations(cadata=apple_roots())
    if holds_certificates(verified):
        return verified
    if chosen:
        raise urllib.error.URLError(f"no certificate can be read from {' or '.join(chosen)}, so correct or unset "
                                    f"{'it' if len(chosen) == 1 else 'them'}")
    for bundle in BUNDLES:
        try:
            verified.load_verify_locations(bundle)
        except OSError:  # absent, unreadable or not certificates
            continue
        return verified
    raise urllib.error.URLError("this machine has no root certificates Python can use, so install the ca-certificates package "
                                "or set SSL_CERT_FILE to a certificate file")


class HTTPS(urllib.request.HTTPSHandler):
    """For build_opener. Certificates are read only when a request, or a redirect, is HTTPS."""

    def https_open(self, req):
        return self.do_open(http.client.HTTPSConnection, req, context=context())
