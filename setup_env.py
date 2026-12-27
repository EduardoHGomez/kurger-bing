"""Create local credentials or rotate them without changing service settings."""

import os
import re
import sys
from getpass import getpass
from hashlib import scrypt
from pathlib import Path
from secrets import token_hex, token_urlsafe

path = Path(".env")
rotate = sys.argv[1:] == ["--rotate"]
if path.exists() != rotate:
    sys.exit("Use --rotate for an existing .env, omit it for initial setup.")
interactive = sys.stdin.isatty()
username = (input("Admin username [admin]: ").strip() if interactive else "") or "admin"
if not re.fullmatch(r"[a-zA-Z0-9_.-]{1,80}", username):
    sys.exit("Use letters, digits, dots, underscores or hyphens.")
password = getpass("Admin password (blank to generate): ") if interactive else ""
if not password:
    password = token_urlsafe(16)
    print("Generated admin password:", password)
if len(password) > 512:
    sys.exit("Use at most 512 characters.")
salt = token_hex(16)
digest = scrypt(password.encode(), salt=salt.encode(), n=2**14, r=8, p=1).hex()
template = (path if rotate else Path(".env.example")).read_text()
settings = dict(
    ADMIN_USERNAME=username,
    ADMIN_PASSWORD_HASH=salt + ":" + digest,
    SESSION_SECRET=token_urlsafe(32),
)
if not rotate:
    settings["INTERNAL_API_KEY"] = token_urlsafe(32)
for key, value in settings.items():
    template, count = re.subn(rf"(?m)^{key}=.*$", key + "=" + value, template)
    if count != 1:
        sys.exit(f"Expected one {key} setting.")
os.umask(0o077)
temp = Path(".env.new")
with temp.open("x") as f:
    f.write(template)
temp.replace(path)
