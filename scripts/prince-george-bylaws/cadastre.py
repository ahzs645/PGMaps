"""Identity rules for unformatted City cadastre exports."""


def cadastral_pid(value):
    """Preserve leading zeros, but never turn a plan or other identifier into a PID."""
    token = value.strip() if isinstance(value, str) else ""
    return token if len(token) == 9 and token.isascii() and token.isdecimal() else None
