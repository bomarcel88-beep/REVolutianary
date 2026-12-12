"""Request schemas for notification preferences."""

from pydantic import BaseModel, ConfigDict, Field, model_validator


class NotificationPreferencesPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    announcements: bool | None = None
    artist_performance: bool | None = None
    main_stage: bool | None = None
    artist_reminder_minutes: int | None = Field(default=None, ge=5, le=120)

    @model_validator(mode="after")
    def require_a_setting(self):
        if not self.model_fields_set:
            raise ValueError("At least one notification preference must be provided")
        return self
