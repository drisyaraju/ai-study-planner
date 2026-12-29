"""Generate a VAPID key pair for Web Push.

Run:

    .venv/Scripts/python.exe scripts/generate_vapid_keys.py

Copy the three printed lines into the backend .env file, then restart the
backend. Keep VAPID_PRIVATE_KEY secret. Changing the keys later makes every
existing browser subscription invalid; users must turn browser reminders
off and on again.
"""

import base64

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid02


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def main():
    vapid = Vapid02()
    vapid.generate_keys()
    private_der = vapid.private_key.private_bytes(
        serialization.Encoding.DER,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
    public_raw = vapid.public_key.public_bytes(
        serialization.Encoding.X962,
        serialization.PublicFormat.UncompressedPoint,
    )
    print("VAPID_PUBLIC_KEY=" + b64(public_raw))
    print("VAPID_PRIVATE_KEY=" + b64(private_der))
    print("VAPID_SUBJECT=mailto:you@example.com")


if __name__ == "__main__":
    main()
