# neurocad_dev/back/nav/models.py

"""Navigation tables: module catalogue, nav tree, roles and their module rights.

Model in one line: a *module* is code (a folder under ``/core/``), a *nav node*
is an instance of it, and **all data of an instance lives under its
``nav_id``** — modules never own data of their own.

Visibility rules (enforced in :mod:`neurocad_dev.back.nav.service`):

* a user sees their own tree (``user_id`` = they are the owner);
* plus shared subtrees — ``is_shared`` set on the root by a superadmin and
  inherited through ``shared_root_id`` — if their role may read the module;
* shared nodes are read-only for everyone but the owner.

Deletion is always soft (``is_delete``), so nothing is ever lost.
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from neurocad_dev.db.base import Base, TimestampMixin
from neurocad_dev.db.types import BIGINT_COMPAT

__all__ = [
    "CARD_TYPE_CARD",
    "CARD_TYPE_FOLDER",
    "CARD_TYPES",
    "NavModule",
    "NavNode",
    "Role",
    "RoleModule",
    "NavRoleAccess",
    "ROLE_ADMIN",
    "ROLE_USER",
    "ROLE_GUEST",
]


def utcnow() -> datetime:
    return datetime.now(UTC)


def nav_place_key(parent_id: int | None, is_delete: bool = False) -> str:
    """Key for the "same name among siblings" rule.

    ``"\\x00"`` — a root (no parent), ``"\\x00123"`` — a child of node 123,
    ``""`` — a deleted node, which therefore drops out of the constraint.
    A NUL byte is used because it cannot appear in user input and, unlike
    ``NULL``, keeps working in an ordinary UNIQUE constraint (MySQL has no
    partial indexes).
    """
    if is_delete:
        return ""
    return "\x00" if parent_id is None else f"\x00{parent_id}"


#: System roles. ``admin`` is the superadmin role and may do anything.
ROLE_ADMIN = "admin"
ROLE_USER = "user"
ROLE_GUEST = "guest"

#: Card types. ``card`` is a leaf that opens its module; ``folder`` only groups
#: other cards (a directory you step into, not a page you open).
CARD_TYPE_CARD = "card"
CARD_TYPE_FOLDER = "folder"
CARD_TYPES: tuple[str, str] = (CARD_TYPE_CARD, CARD_TYPE_FOLDER)

SYSTEM_ROLES: tuple[tuple[str, str], ...] = (
    (ROLE_ADMIN, "Суперадминистратор"),
    (ROLE_USER, "Пользователь"),
    (ROLE_GUEST, "Гость"),
)


class NavModule(TimestampMixin, Base):
    """Catalogue of what exists in code. Visible to superadmins only.

    Synced from ``/core/`` at startup. Rows are never deleted when a folder
    disappears (instances would lose their module) — ``is_present`` drops.
    """

    __tablename__ = "nc_modules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    #: folder name under /core/ — the stable key that code knows about
    name: Mapped[str] = mapped_column(String(128), unique=True, index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    version: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    #: False when the folder is gone: instances stay, new ones cannot be made
    is_present: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class NavNode(TimestampMixin, Base):
    """A navigation card — one instance of a module for one owner."""

    __tablename__ = "nc_nav"
    __table_args__ = (
        # No two live nodes with the same name under the same parent of the same
        # owner. Roots have parent_id = NULL and NULL never collides in SQL, so
        # roots are guarded by the partial index below instead.
        #
        # A single NUL byte stands in for the missing parent: it is unique per
        # owner and works in an ordinary UNIQUE constraint (MySQL has no partial
        # indexes). Soft-deleted rows set it to '' and drop out of the way.
        Index(
            "uq_nc_nav_owner_place_name",
            "user_id",
            "place_key",
            "name",
            unique=True,
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    #: the responsible user (also the one who may edit it)
    user_id: Mapped[int] = mapped_column(
        BIGINT_COMPAT, ForeignKey("nc_users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    parent_id: Mapped[int | None] = mapped_column(
        BIGINT_COMPAT, ForeignKey("nc_nav.id", ondelete="CASCADE"), index=True, nullable=True
    )
    #: module folder name; a folder has none, a card always has one
    module: Mapped[str | None] = mapped_column(
        String(128), ForeignKey("nc_modules.name", ondelete="SET NULL"), index=True, nullable=True
    )
    #: ``card`` — a leaf that opens a module; ``folder`` — a node that holds other
    #: cards and is opened *in place*, like a directory in a file manager
    card_type: Mapped[str] = mapped_column(String(16), default=CARD_TYPE_CARD, nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    icon: Mapped[str | None] = mapped_column(String(64), nullable=True)
    #: instance configuration — everything a module needs lives here, never on the module
    config: Mapped[str | None] = mapped_column(Text, nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    #: root of the shared subtree this node belongs to (self when it is a shared root)
    shared_root_id: Mapped[int | None] = mapped_column(
        BIGINT_COMPAT, ForeignKey("nc_nav.id", ondelete="SET NULL"), index=True, nullable=True
    )
    is_shared: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_delete: Mapped[bool] = mapped_column(Boolean, default=False, index=True, nullable=False)
    #: when it was deleted — a whole branch deleted in one go shares the stamp,
    #: which is how "restore this card" knows what to bring back with it
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    #: part of the uniqueness of sibling names, see :func:`nav_place_key`
    place_key: Mapped[str] = mapped_column(String(32), default=nav_place_key(None), nullable=False)
    #: системный узел: предопределённая папка «Пользователи» и папка самого
    #: пользователя — их нельзя удалять и переносить (``system_key``: ``users``
    #: или ``user:<id>``)
    is_system: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    system_key: Mapped[str | None] = mapped_column(String(64), unique=True, index=True, nullable=True)
    #: необязательный адрес карточки-статьи: /page/<slug> (напр. 20261207/024053).
    #: Нужен, чтобы старые URL статей остались доступными после переноса сайта.
    slug: Mapped[str | None] = mapped_column(String(64), unique=True, index=True, nullable=True)
    #: domain that opens this branch as the root of a site (see module "generator");
    #: ``domain_status``: pending (ждём TXT) / verified (подтверждён)
    domain: Mapped[str | None] = mapped_column(String(255), unique=True, index=True, nullable=True)
    domain_status: Mapped[str | None] = mapped_column(String(16), nullable=True)
    domain_token: Mapped[str | None] = mapped_column(String(64), nullable=True)
    domain_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    def refresh_place(self) -> None:
        """Keep ``place_key`` in sync after ``parent_id``/``is_delete`` changes."""
        self.place_key = nav_place_key(self.parent_id, self.is_delete)

    # Two self-references (parent_id, shared_root_id) — SQLAlchemy needs to be told
    # which one is the tree edge. No delete-orphan: deletion is soft.
    children: Mapped[list["NavNode"]] = relationship(
        "NavNode",
        back_populates="parent",
        foreign_keys="NavNode.parent_id",
        lazy="selectin",
    )
    parent: Mapped["NavNode | None"] = relationship(
        "NavNode",
        back_populates="children",
        foreign_keys="NavNode.parent_id",
        remote_side="NavNode.id",
    )
    shared_root: Mapped["NavNode | None"] = relationship(
        "NavNode", foreign_keys="NavNode.shared_root_id", remote_side="NavNode.id", lazy="raise_on_sql"
    )


class Role(TimestampMixin, Base):
    """A role; rights are assigned per module (no row = no access).

    ``nav_id`` — экземпляр webapp (0 — корневой): у каждого webapp свои роли
    и коды ролей уникальны в его рамках."""

    __tablename__ = "nc_roles"
    __table_args__ = (Index("uq_nc_roles_nav_code", "nav_id", "code", unique=True),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    #: экземпляр webapp, которому принадлежит роль (0 — корневой)
    nav_id: Mapped[int] = mapped_column(Integer, default=0, index=True, nullable=False)
    code: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_system: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_delete: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    rights: Mapped[list["RoleModule"]] = relationship(
        back_populates="role", cascade="all, delete-orphan", lazy="selectin"
    )


class NavRoleAccess(Base):
    """Права роли на конкретную карточку-экземпляр (узел дерева).

    «Любой карточке можно разрешить роль»: строка (``node_id``, ``role_code``)
    открывает этот экземпляр роли — пользователи роли видят карточку и могут
    её открыть (``can_read``) / изменить данные (``can_write``). Права
    наследуются вниз по ветке.

    ``role_code`` — код роли (``admin``/``user``/``guest`` или своя роль):
    хранится кодом, а не id, чтобы пережить пересоздание роли и совпадать
    с ``nc_users.role``.
    """

    __tablename__ = "nc_nav_roles"
    __table_args__ = (
        UniqueConstraint("node_id", "role_code", name="uq_nc_nav_roles_node_role"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    node_id: Mapped[int] = mapped_column(
        BIGINT_COMPAT, ForeignKey("nc_nav.id", ondelete="CASCADE"), index=True, nullable=False
    )
    role_code: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    can_read: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    can_write: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class RoleModule(Base):
    """One right: a role may (not) read/write a module."""

    __tablename__ = "nc_role_modules"
    __table_args__ = (UniqueConstraint("role_id", "module", name="uq_nc_role_modules_role_module"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    role_id: Mapped[int] = mapped_column(
        BIGINT_COMPAT, ForeignKey("nc_roles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    module: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    can_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    can_write: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    role: Mapped[Role] = relationship(back_populates="rights")
