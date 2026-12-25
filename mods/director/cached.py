"""Run a command of bin/ and keep its compiled code: `python3 cached.py bin/director-status ARGS`.

Python compiles a script again at each start, and Director starts some every few seconds. The code is kept in
Director's cache folder, never in the installed one. Python itself compiles again when the file has changed.
"""
import os
import sys
from importlib.machinery import SourceFileLoader

prefix = sys.pycache_prefix
sys.pycache_prefix = os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "director/compiled")
del sys.argv[0]
__file__ = sys.argv[0]
sys.path[0] = os.path.dirname(__file__)
code = SourceFileLoader(__name__, __file__).get_code(__name__)
sys.pycache_prefix = prefix  # what the command imports stays where it is
exec(code)
