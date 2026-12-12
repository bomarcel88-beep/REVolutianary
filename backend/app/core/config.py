"""Typed application settings loaded from environment variables and .env."""

from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict
from sqlalchemy.engine import make_url

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Runtime configuration for the HACKSTAGE API."""

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "HACKSTAGE API"
    app_env: str = "development"
    debug: bool = True
    database_url: str = (
        "mysql+pymysql://root:password@localhost:3306/hackstage?charset=utf8mb4"
    )
    api_v1_prefix: str = "/api/v1"
    cors_origins: Annotated[list[str], NoDecode] = [
        "http://localhost:5500",
        "http://127.0.0.1:5500",
    ]
    jwt_secret_key: str | None = None
    jwt_algorithm: Literal["HS256", "HS384", "HS512"] = "HS256"
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7
    login_rate_limit_per_minute: int = 5
    upload_dir: Path = BACKEND_DIR / "uploads"
    notification_scheduler_enabled: bool = True
    notification_scheduler_interval_seconds: int = 10

    @model_validator(mode="after")
    def require_production_jwt_secret(self) -> "Settings":
        if self.app_env.lower() in {"production", "prod"} and self.jwt_secret_key is None:
            raise ValueError("JWT_SECRET_KEY is required in production")
        return self

    @field_validator("database_url")
    @classmethod
    def require_mysql_with_utf8mb4(cls, value: str) -> str:
        """Reject non-MySQL URLs and require UTF8MB4 for the PyMySQL connection."""
        url = make_url(value)
        if url.drivername != "mysql+pymysql":
            raise ValueError("DATABASE_URL must use the mysql+pymysql driver")
        charset = url.query.get("charset")
        if not isinstance(charset, str) or charset.lower() != "utf8mb4":
            raise ValueError("DATABASE_URL must include charset=utf8mb4")
        return value

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: Any) -> list[str]:
        """Allow a comma-separated environment variable for CORS origins."""
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        if isinstance(value, (list, tuple)):
            return [str(origin).strip() for origin in value if str(origin).strip()]
        raise ValueError("CORS_ORIGINS must be a comma-separated string or list")

    @field_validator("jwt_secret_key")
    @classmethod
    def validate_jwt_secret(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            return None
        if value is not None and len(value) < 32:
            raise ValueError("JWT_SECRET_KEY must contain at least 32 characters")
        return value

    @field_validator(
        "access_token_expire_minutes", "refresh_token_expire_days", "login_rate_limit_per_minute",
        "notification_scheduler_interval_seconds",
    )
    @classmethod
    def validate_positive_security_settings(cls, value: int) -> int:
        if value <= 0:
            raise ValueError("Security expiration and rate-limit settings must be positive")
        return value


settings = Settings()
