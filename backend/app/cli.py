"""Controlled command-line account administration."""

import argparse
from getpass import getpass

from pydantic import EmailStr, TypeAdapter, ValidationError

from app.core.database import SessionLocal
from app.services.auth_service import AccountAlreadyExists, create_admin_account


def _create_admin() -> int:
    try:
        email = str(TypeAdapter(EmailStr).validate_python(input("Admin email: "))).strip().casefold()
    except ValidationError:
        print("Enter a valid email address.")
        return 2

    password = getpass("Admin password (12–128 characters): ")
    confirmation = getpass("Confirm password: ")
    if password != confirmation:
        print("The passwords do not match.")
        return 2
    if not 12 <= len(password) <= 128:
        print("Password must contain between 12 and 128 characters.")
        return 2

    try:
        with SessionLocal() as db:
            admin = create_admin_account(db, email=email, password=password)
    except AccountAlreadyExists:
        print("An account with that email already exists; no account was created.")
        return 1
    except Exception:
        print("Administrator creation failed. Check the database configuration and try again.")
        return 1

    print(f"Administrator account created: {admin.email}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    subparsers = parser.add_subparsers(dest="command", required=True)
    subparsers.add_parser("create-admin", help="Create an administrator account")
    args = parser.parse_args()
    if args.command == "create-admin":
        return _create_admin()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
