from app.core.database import Base
from app.models.organization_schema_v1 import tables

organizations, departments, cohorts, members, invitations, reviews, drives, audit = tables(Base.metadata)
