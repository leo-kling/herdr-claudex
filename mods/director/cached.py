"""Run a command of bin/ and keep its compiled code: `python3 cached.py bin/director-status ARGS`.

Python compiles a script again at each start, and Director starts some every few seconds. The code is kept in
Director's cache folder, never in the installed one. Python itself compiles again when the file has changed.
"""
import os
import sys
from importlib.machinery import SourceFileLoader


def compiled(path, name):
    prefix = sys.pycache_prefix
    sys.pycache_prefix = os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "director/compiled")
    try:
        return SourceFileLoader(name, path).get_code(name)
    finally:
        sys.pycache_prefix = prefix  # what the command imports stays where it is


def load(path):
    """Another command's code as a module, for a command that uses its functions."""
    module = type(sys)(os.path.basename(path))
    module.__file__ = path
    sys.modules[module.__name__] = module  # dataclasses look their module up
    exec(compiled(path, module.__name__), vars(module))
    return module


if __name__ == "__main__":
    del sys.argv[0]
    __file__ = sys.argv[0]
    sys.path[0] = os.path.dirname(__file__)
    exec(compiled(__file__, __name__))
