from sqlalchemy.orm import Session

from app.models.user import User
from app.repositories.user_repository import UserRepository


class UserService:
    """Business logic for users."""

    def __init__(self, session: Session) -> None:
        self.repository = UserRepository(session)

    def get_user_by_id(self, user_id: int) -> User | None:
        """Return a user by ID, if one exists."""
        return self.repository.get_by_id(user_id)
