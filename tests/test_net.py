"""Tests of mods/director/net.py with a Python that has no root certificates, against an HTTPS server with a throwaway CA."""
import os
import runpy
import shutil
import ssl
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent / "acp"))
from registry import Registry, certificate  # noqa: E402  pylint: disable=wrong-import-position

MOD = Path(__file__).resolve().parents[1] / "mods/director"
AGENTS = SimpleNamespace(**runpy.run_path(str(MOD / "bin/director-agents")))
NET = AGENTS.net()


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    made = Registry(tmp_path_factory.mktemp("web"))
    made.files["/file"] = b"hello"
    made.moved["/moved"] = f"{made.https}/file"
    yield made
    made.close()


@pytest.fixture
def bare(monkeypatch, tmp_path):
    """A Python without certificates, like python.org's on macOS, on a system with the bundles the test names."""
    for name in ("SSL_CERT_FILE", "SSL_CERT_DIR"):
        monkeypatch.delenv(name, raising=False)
    load = ssl.SSLContext.load_default_certs
    monkeypatch.setattr(ssl.SSLContext, "load_default_certs", lambda self, *args: load(self, *args)
                        if os.environ.get("SSL_CERT_FILE") or os.environ.get("SSL_CERT_DIR") else None)
    paths = ssl.get_default_verify_paths()._replace(openssl_capath=str(tmp_path / "certs"))
    monkeypatch.setattr(ssl, "get_default_verify_paths", lambda: paths)

    def bundles(*files):
        monkeypatch.setitem(NET.context.__globals__, "BUNDLES", tuple(map(str, files)))
    bundles()
    monkeypatch.setitem(NET.context.__globals__, "apple_roots", lambda: "")
    return bundles


@pytest.fixture(scope="module")
def stranger():
    """The certificate of a CA the server does not use."""
    return certificate.__wrapped__()[0]


def get(url):
    with urllib.request.build_opener(NET.HTTPS(), urllib.request.ProxyHandler({})).open(url, timeout=10) as answer:
        return answer.read()


def hashed(folder, cert):
    """A folder of certificates, in the layout OpenSSL reads."""
    name = subprocess.run(["openssl", "x509", "-hash", "-noout", "-in", cert], check=True, capture_output=True, text=True).stdout.strip()
    folder.mkdir()
    shutil.copy(cert, folder / f"{name}.0")
    return folder


def test_an_empty_store_uses_the_first_bundle_that_can_be_read(bare, server, tmp_path):
    broken = tmp_path / "broken.pem"
    broken.write_text("not a certificate")
    bare(tmp_path / "absent.pem", broken, tmp_path, server.cert)
    assert get(f"{server.https}/file") == b"hello"


def test_every_download_and_redirect_uses_it(bare, server):
    bare(server.cert)
    for url in (f"{server.https}/file", f"{server.https}/moved", server.url.replace("registry.json", "moved")):  # the last starts on HTTP
        body = bytearray()
        AGENTS.read_url(url, body.extend, 100)
        assert body == b"hello"


def test_verification_is_never_dropped(bare, server, stranger):
    bare(stranger, server.cert)  # only the first one counts
    assert NET.context().verify_mode == ssl.CERT_REQUIRED and NET.context().check_hostname
    with pytest.raises(urllib.error.URLError, match="CERTIFICATE_VERIFY_FAILED"):
        get(f"{server.https}/file")


@pytest.mark.parametrize("library", [ssl.OPENSSL_VERSION, "LibreSSL 2.8.3"])  # Apple's Python has the second
def test_the_variables_win_over_the_system_bundle(bare, server, stranger, tmp_path, monkeypatch, library):
    monkeypatch.setattr(ssl, "OPENSSL_VERSION", library)
    bare(stranger)
    monkeypatch.setenv("SSL_CERT_FILE", str(server.cert))
    assert get(f"{server.https}/file") == b"hello"
    monkeypatch.delenv("SSL_CERT_FILE")
    monkeypatch.setenv("SSL_CERT_DIR", str(hashed(tmp_path / "mine", server.cert)))
    assert get(f"{server.https}/file") == b"hello"
    bare(server.cert)
    monkeypatch.delenv("SSL_CERT_DIR")
    monkeypatch.setenv("SSL_CERT_FILE", str(stranger))
    with pytest.raises(urllib.error.URLError, match="CERTIFICATE_VERIFY_FAILED"):
        get(f"{server.https}/file")
    monkeypatch.setenv("SSL_CERT_FILE", str(tmp_path / "gone.pem"))
    with pytest.raises(urllib.error.URLError, match="no certificate can be read from SSL_CERT_FILE, so correct or unset it"):
        get(f"{server.https}/file")


def test_the_roots_of_macos_complete_its_own_store(bare, server, stranger, monkeypatch):
    monkeypatch.setitem(NET.context.__globals__, "apple_roots", server.cert.read_text)
    assert get(f"{server.https}/file") == b"hello"
    monkeypatch.setenv("SSL_CERT_FILE", str(stranger))  # what the user chose is not completed
    with pytest.raises(urllib.error.URLError, match="CERTIFICATE_VERIFY_FAILED"):
        get(f"{server.https}/file")


@pytest.mark.skipif(sys.platform != "darwin", reason="macOS only")
def test_macos_gives_its_roots():
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.load_verify_locations(cadata=NET.apple_roots())
    assert context.cert_store_stats()["x509_ca"] > 50


def test_a_store_that_is_a_folder_counts_as_python_s_own(bare, server, tmp_path):
    hashed(tmp_path / "certs", server.cert)
    assert NET.context().verify_mode == ssl.CERT_REQUIRED  # no bundle to fall back on, and no error


def test_without_any_bundle_the_error_names_the_fix(bare, server):
    with pytest.raises(ValueError, match="^this machine has no root certificates Python can use, so install the ca-certificates "
                                         "package or set SSL_CERT_FILE to a certificate file$"):
        AGENTS.read_url(f"{server.https}/file", lambda chunk: None, 100)
    body = bytearray()
    AGENTS.read_url(server.url.replace("registry.json", "file"), body.extend, 100)  # HTTP on this machine needs none
    assert body == b"hello"
