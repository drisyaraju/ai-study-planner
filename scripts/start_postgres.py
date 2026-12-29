"""Start the local PostgreSQL server when it is not already running.

Usage:
    .venv/Scripts/python.exe scripts/start_postgres.py

Paths can be changed with PG_BIN, PG_DATA and PG_LOG.
"""

import os
import subprocess
import sys
import time
from pathlib import Path

HOME = Path.home()
PG_BIN = Path(os.environ.get("PG_BIN", HOME / ".local" / "pgsql" / "pgsql" / "bin"))
PG_DATA = Path(os.environ.get("PG_DATA", HOME / ".local" / "pgdata"))
PG_LOG = Path(os.environ.get("PG_LOG", HOME / ".local" / "pg.log"))
HOST = "127.0.0.1"
PORT = "5432"


def _run(args, timeout=90):
    return subprocess.run(
        args,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        timeout=timeout,
    )


def _ready(pg_isready):
    args = [str(pg_isready), "-h", HOST, "-p", PORT, "-U", "postgres", "-q"]
    return _run(args, timeout=10).returncode == 0


def main():
    pg_ctl = PG_BIN / "pg_ctl.exe"
    pg_isready = PG_BIN / "pg_isready.exe"
    if not pg_ctl.exists() or not pg_isready.exists():
        print(f"Cannot find PostgreSQL in {PG_BIN}")
        return 1
    if _ready(pg_isready):
        print(f"PostgreSQL is already running on {HOST}:{PORT}.")
        return 0
    try:
        _run([str(pg_ctl), "-D", str(PG_DATA), "-l", str(PG_LOG), "-w", "start"], timeout=90)
    except subprocess.TimeoutExpired:
        pass
    for _ in range(30):
        if _ready(pg_isready):
            print(f"PostgreSQL is running on {HOST}:{PORT}.")
            return 0
        time.sleep(1)
    print(f"PostgreSQL did not start. See {PG_LOG}.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
