from getpass import getpass

from sqlalchemy import select

from app.db import SessionLocal
from app.models import User
from app.security import hash_password


def main() -> None:
    email = input("Account email: ").strip().lower()
    password = getpass("New password (minimum 12 characters): ")
    confirmation = getpass("Confirm new password: ")
    if len(password) < 12:
        raise SystemExit("Password must contain at least 12 characters.")
    if password != confirmation:
        raise SystemExit("Passwords do not match.")

    with SessionLocal.begin() as db:
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            raise SystemExit("No account exists for that email.")
        user.password_hash = hash_password(password)
        user.is_active = True
    print(f"Password updated for {email}.")


if __name__ == "__main__":
    main()
