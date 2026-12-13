"""Local coordinator authentication for the study dashboard."""

from getpass import getpass
from hashlib import scrypt
from secrets import compare_digest, token_bytes, token_urlsafe
from time import monotonic

from fastapi import HTTPException, Request

from app.core.config import settings

COOKIE = "signora_study_admin"
SESSION_SECONDS = 8 * 60 * 60
LOGIN_WINDOW = 60
sessions: dict[str, tuple[str, float]] = {}
login_attempts: dict[str, tuple[int, float]] = {}


def password_digest(password: str, salt: bytes) -> bytes:
    return scrypt(password.encode(), salt=salt, n=32768, r=8, p=3, maxmem=64 * 1024 * 1024)


def accepts_password(username: str, password: str) -> bool:
    stored = settings.STUDY_ADMIN_ACCOUNTS.get(username)
    try:
        salt, expected = (bytes.fromhex(part) for part in stored.split(":")) if stored else (bytes(16), bytes(64))
        return compare_digest(password_digest(password, salt), expected) and stored is not None
    except ValueError:
        return False


def reserve_login(request: Request):
    now = monotonic()
    for address, (_, expires) in list(login_attempts.items()):
        if expires <= now:
            del login_attempts[address]
    address = request.client.host if request.client else "unknown"
    count, expires = login_attempts.get(address, (0, now + LOGIN_WINDOW))
    if count >= 6:
        raise HTTPException(429, "Thử đăng nhập quá nhiều lần. Hãy đợi một phút.")
    login_attempts[address] = (count + 1, expires)


def new_session(username: str) -> str:
    now = monotonic()
    for key, (_, expires) in list(sessions.items()):
        if expires <= now:
            del sessions[key]
    token = token_urlsafe(32)
    sessions[token] = (username, now + SESSION_SECONDS)
    return token


def require_admin(request: Request) -> str:
    token = request.cookies.get(COOKIE, "")
    session = sessions.get(token)
    if not session or session[1] <= monotonic() or session[0] not in settings.STUDY_ADMIN_ACCOUNTS:
        raise HTTPException(401, "Hãy đăng nhập để tiếp tục.")
    return session[0]


def require_admin_header(request: Request):
    # A cross-origin form cannot send this header. Cross-origin credentialed
    # requests are disabled, and the session cookie is SameSite=Strict.
    if request.headers.get("X-Study-Admin") != "1":
        raise HTTPException(403, "Yêu cầu quản trị không hợp lệ.")


if __name__ == "__main__":
    password = getpass("Mật khẩu điều phối (ít nhất 12 ký tự): ")
    if not 12 <= len(password) <= 256 or password != getpass("Nhập lại mật khẩu: "):
        raise SystemExit("Mật khẩu không hợp lệ hoặc không khớp.")
    salt = token_bytes(16)
    print(f"{salt.hex()}:{password_digest(password, salt).hex()}")
