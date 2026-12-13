import argparse
from getpass import getpass

from sqlalchemy import select

from app.db import Base, SessionLocal, engine
from app.models import Membership, Organization, OrgRole, User
from app.security import hash_password


def main() -> None:
    parser = argparse.ArgumentParser(description="Create the first organization administrator.")
    parser.add_argument("--platform-admin", action="store_true", help="also grant platform-wide administration")
    args = parser.parse_args()
    Base.metadata.create_all(bind=engine)
    org_name = input("Initial organization name: ").strip()
    email = input("Initial organization admin email: ").strip().lower()
    password = getpass("Password (minimum 12 characters): ")
    if not org_name or "@" not in email or len(password) < 12:
        raise SystemExit("Organization, valid email, and a 12-character password are required.")
    with SessionLocal.begin() as db:
        if db.scalar(select(User.id).where(User.email == email)):
            raise SystemExit("That email is already registered.")
        org = Organization(name=org_name)
        user = User(email=email, password_hash=hash_password(password), is_platform_admin=args.platform_admin)
        db.add_all([org, user])
        db.flush()
        db.add(Membership(org_id=org.id, user_id=user.id, role=OrgRole.ORG_ADMIN))
    print(f"Created organization {org_name!r} and admin {email!r}.")


if __name__ == "__main__":
    main()
