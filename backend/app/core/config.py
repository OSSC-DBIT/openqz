from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: str = "development"
    # Release tag set by deploy/server/deploy.sh (e.g. "production-1a2b3c4d5e6f"); the
    # health check reports it so a deploy can confirm the new release is the one serving.
    app_version: str = "dev"
    debug: bool = False
    public_url: str = "http://localhost"

    jwt_secret: str = Field(min_length=16)
    jwt_algorithm: str = "HS256"
    access_token_ttl_minutes: int = 15
    refresh_token_ttl_days: int = 7
    cookie_secure: bool = True
    refresh_cookie_name: str = "openqz_refresh"

    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost"]
    allowed_hosts: Annotated[list[str], NoDecode] = ["localhost"]

    login_max_failures: int = 5
    login_lock_minutes: int = 15
    # Per client address. A classroom often shares one Wi-Fi address, so keep this generous;
    # account lockout (login_max_failures) is what stops password guessing.
    login_rate_per_minute: int = 300

    # Google sign-in. Blank client id = button hidden and endpoint disabled.
    google_client_id: str = ""
    # Optional allow-list of email domains for Google sign-in (blank = any Google account
    # whose email matches an imported user).
    google_allowed_domains: Annotated[list[str], NoDecode] = []

    # Email (optional). Blank SMTP_HOST = no emails; "forgot password" is then hidden.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "OpenQZ <no-reply@openqz.local>"
    smtp_starttls: bool = True
    smtp_ssl: bool = False
    password_reset_ttl_minutes: int = 30

    database_url: str = "postgresql+asyncpg://openqz:openqz@db:5432/openqz"
    # Connections per process. Keep (pool + overflow) x (api workers + worker) below
    # Postgres max_connections (200 in compose.prod.yaml): 8 workers x 10 = 80 is safe.
    db_pool_size: int = 5
    db_max_overflow: int = 5
    redis_url: str = "redis://redis:6379/0"

    # Protected questions (services/protect.py): "widevine-test" = Google's free public Widevine
    # test servers, so Android phones with hardware DRM show black screenshots (no uptime promise;
    # any failure falls back to the split-frame canvas); "clearkey" = encrypted but decrypted in
    # software (development and tests).
    protect_drm: Literal["widevine-test", "clearkey"] = "widevine-test"

    # Contributors on the landing page come from this GitHub repository (blank = none).
    # A token is optional: it only raises GitHub's hourly limit.
    github_repo: str = "OSSC-DBIT/openqz"
    github_token: str = ""

    media_dir: Path = Path("/data/media")
    # Hand image files to nginx (X-Accel-Redirect to its internal /_media/ location) instead of
    # streaming them from Python. Needs the media folder mounted in the web container.
    media_accel: bool = False
    # 32 random bytes, base64: encrypts emails, phone numbers and import sheets in the database
    # (app/core/crypto.py). Required on staging and production; never change it once data exists.
    data_key: str = ""
    # Swagger at /api/docs and /api/openapi.json, development only and off unless asked for.
    api_docs: bool = False
    max_upload_mb: int = 10

    @field_validator("cors_origins", "allowed_hosts", "google_allowed_domains", mode="before")
    @classmethod
    def _split_csv(cls, v: object) -> object:
        if isinstance(v, str) and not v.strip().startswith("["):
            return [item.strip() for item in v.split(",") if item.strip()]
        return v

    @model_validator(mode="after")
    def _strict_origins(self) -> "Settings":
        """On staging and production the browser may call the API only from named https sites.

        The API sends cookies (allow_credentials), so "any origin" must never be configured."""
        if self.is_production:
            for origin in self.cors_origins:
                local = origin.startswith(("http://localhost", "http://127.0.0.1"))  # smoke test
                if (
                    origin == "*"
                    or origin.endswith("/")
                    or not (origin.startswith("https://") or local)
                ):
                    raise ValueError(
                        f"CORS_ORIGINS has {origin!r}: on staging and production list exact "
                        "https origins without a trailing slash, e.g. https://openqz.example.org"
                    )
            if "*" in self.allowed_hosts:
                raise ValueError("ALLOWED_HOSTS must list the real hostnames, not *")
            if not self.data_key:
                raise ValueError(
                    "DATA_KEY is required on staging and production (it encrypts personal "
                    "details): openssl rand -base64 32"
                )
        return self

    @property
    def email_enabled(self) -> bool:
        return bool(self.smtp_host)

    @property
    def is_production(self) -> bool:
        return self.environment.lower() in {"production", "staging"}


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
