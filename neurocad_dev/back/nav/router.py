# neurocad_dev/back/nav/router.py

"""``/nav`` — the catalogue of cards, and ``/core`` — module catalogue for superadmins.

Reading works for guests too (role-granted cards only); writing needs a session,
and editing a card needs ownership. Opening a card goes through
``GET /nav/{id}``: it returns the card and its children, and the module itself
decides what a visitor may do inside.

    GET    /nav/tree                (дерево: у суперадмина — всё, у пользователя — своя папка)
    GET    /nav/folders?exclude={id}   folders for the "move to…" select
    POST   /nav
    GET    /nav/{id}
    PATCH  /nav/{id}
    PUT    /nav/{id}/move          change the parent (root when ``null``)
    DELETE /nav/{id}
    POST   /nav/{id}/restore
    GET    /core/modules          (superadmin)
    GET    /core/roles            (superadmin)
    POST   /core/roles            create a role
    PATCH  /core/roles/{id}       rename a role
    DELETE /core/roles/{id}       delete a role that nobody uses
    PUT    /core/roles/{id}/rights
    DELETE /core/roles/{id}/rights/{module}
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import User
from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.nav.models import NavModule, NavNode
from neurocad_dev.back.nav import domains as domain_svc
from neurocad_dev.back.nav.roles import RoleService
from neurocad_dev.back.nav.service import SPACE_PERSONAL, SPACE_SHARED, NavService, Viewer, _module_meta
from neurocad_dev.back.schemas import (
    ModuleOut,
    NavCreateIn,
    NavFolderOut,
    NavMoveIn,
    NavReorderIn,
    NavCardRoleIn,
    NavTreeOut,
    NavUpdateIn,
    RoleCreateIn,
    RoleOut,
    RoleRightIn,
    RoleUpdateIn,
    SimpleOk,
    TrashOut,
)

__all__ = ["build_router"]


def build_router(manager: AuthManager) -> APIRouter:
    router = APIRouter(tags=["nav"])

    def nav(session: AsyncSession = Depends(manager.get_session)) -> NavService:  # noqa: B008
        return manager.nav_service(session)

    async def roles(
        request: Request,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> RoleService:
        nav_id = await manager.request_nav_id(session, request)
        return manager.role_service(session, nav_id)

    # ---- tree ---------------------------------------------------------

    @router.get("/api/nav/tree", response_model=NavTreeOut)
    async def tree(
        request: Request,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        space: str = Query("personal"),
        svc: NavService = Depends(nav),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Каталог; если запрос пришёл на домен ветки — корнем становится она."""

        async def _landing_ok(nav_id: int | None, module: str | None) -> tuple[int | None, str | None]:
            """Стартовая карточка — только если зрителю она доступна (иначе без редиректа)."""
            if not nav_id:
                return None, None
            node = await session.get(NavNode, int(nav_id))
            if node is None or getattr(node, "is_delete", False):
                return None, None
            try:
                acc = await svc.access(node, who)
            except Exception:  # noqa: BLE001
                return None, None
            if not acc.can_read:
                return None, None
            return int(nav_id), module
        # Гостю навигатор доступен всегда: он видит только карточки, открытые
        # его роли (nc_nav_roles, роль guest). Пункт меню «Навигатор» у гостя
        # стоит первым перед списком посадочных страниц.
        branch = await domain_svc.resolve_branch(session, domain_svc.host_of(request))
        if branch is None:
            # контекст «вход в дочернее приложение» (cookie nc_webapp_id): Host
            # не домен, но запрос принадлежит экземпляру webapp (enter) — корень
            # его навигатора = дети этой карточки (как на домене экземпляра)
            ctx_id = await manager.request_nav_id(session, request)
            if ctx_id > 0:
                from neurocad_dev.back.nav.models import NavNode as _NavNode

                branch = await session.get(_NavNode, ctx_id)
        if branch is not None:
            # Домен экземпляра webapp — «сайт»: его навигатор = дети этой карточки
            # (сама карточка webapp — корень сайта, а не пункт списка).
            if getattr(branch, "module", None) == "webapp":
                node = await svc.node(branch.id, who)
                items = list(node.get("children") or [])
                from neurocad_dev.webapp.module import landing_nav_id as _webapp_landing

                landing_id, landing_module = await _landing_ok(*await _webapp_landing(session, branch.id))
                return {
                    "space": "personal",
                    "spaces": list(who.spaces),
                    "is_guest": not who.is_authenticated,
                    "items": items,
                    "domain": branch.domain,
                    "root_id": branch.id,
                    "root_name": branch.name,
                    "landing_nav_id": landing_id,
                    "landing_module": landing_module,
                }
            items = [await svc.node(branch.id, who)]
            return {
                "space": "personal",
                "spaces": list(who.spaces),
                "is_guest": not who.is_authenticated,
                "items": items,
                "domain": branch.domain,
                "root_id": branch.id,
            }
        # Два пространства: «личное» (своя папка) и «общее» (карточки роли,
        # дерево суперадмина без папки «Пользователи»). Гость видит только общее.
        # space="all" — оба разом: сначала общие карточки, потом личные
        # (каждому элементу проставляется space: shared|personal).
        spaces = list(who.spaces)
        if space == "all" and who.is_authenticated:
            shared_items = await svc.tree(who, SPACE_SHARED)
            personal_items = await svc.tree(who, SPACE_PERSONAL)

            def _mark(items: list[dict[str, Any]], sp: str) -> list[dict[str, Any]]:
                for it in items:
                    it["space"] = sp
                    if it.get("children"):
                        _mark(it["children"], sp)
                return items

            # дедуп: если карточка есть и в общем, и в личном (напр. у суперадмина
            # его корни — это и есть общее дерево) — показываем её ТОЛЬКО как ЛИЧНУЮ
            # (личное важнее общего), из общего списка убираем.
            _personal_ids: set[int] = set()

            def _collect_ids(items: list[dict[str, Any]]) -> None:
                for it in items:
                    _personal_ids.add(int(it.get("id") or 0))
                    if it.get("children"):
                        _collect_ids(it["children"])

            _collect_ids(personal_items)
            _shared_only = [it for it in shared_items if int(it.get("id") or 0) not in _personal_ids]
            _mark(_shared_only, SPACE_SHARED)
            _mark(personal_items, SPACE_PERSONAL)
            items = _shared_only + personal_items
            space = "all"
        else:
            if space not in spaces:
                space = spaces[0] if spaces else SPACE_SHARED
            items = await svc.tree(who, space)
        # корневой webapp (домен сайта): стартовая карточка из его настроек
        from neurocad_dev.webapp.module import landing_nav_id as _webapp_landing

        landing_id, landing_module = await _landing_ok(*await _webapp_landing(session, 0))
        return {
            "space": space,
            "spaces": spaces,
            "is_guest": not who.is_authenticated,
            "items": items,
            "landing_nav_id": landing_id,
            "landing_module": landing_module,
        }

    @router.post("/api/nav", status_code=201)
    async def create(
        payload: NavCreateIn,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        return await svc.create(
            who,
            name=payload.name,
            module=payload.module,
            parent_id=payload.parent_id,
            card_type=payload.card_type,
            description=payload.description,
            icon=payload.icon,
            config=payload.config,
            sort_order=payload.sort_order,
            slug=payload.slug,
        )

    @router.get("/api/nav/trash", response_model=TrashOut)
    async def trash(
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        limit: int = Query(50, ge=1, le=200),
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        """Deleted cards of the viewer's own tree — restore or ignore them."""
        return {"items": await svc.trashed(who, limit)}

    @router.get("/api/nav/folders", response_model=list[NavFolderOut])
    async def folders(
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        exclude: int | None = Query(None, description="карточку исключить вместе с потомками"),
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> list[dict[str, Any]]:
        """Folders of the viewer's tree for the "move to…" select."""
        return await svc.folders(who, exclude)

    # ---- домены веток (п.13): домен 2/3 уровня → ветка-сайт -----------

    @router.get("/api/nav/domains")
    async def domains_list(
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> list[dict[str, Any]]:
        """Все ветки с доменом (суперадмин): статус, что ждём от DNS."""
        rows = (
            await session.execute(select(domain_svc.NavNode).where(domain_svc.NavNode.domain.is_not(None)))
        ).scalars().all()
        out: list[dict[str, Any]] = []
        for node in rows:
            info = domain_svc.domain_info(node)
            info["nav_id"] = node.id
            info["name"] = node.name
            out.append(info)
        return out

    @router.get("/api/nav/domains/status")
    async def domains_status(
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Доступность Caddy и текущие настройки доменов (суперадмин)."""
        return await domain_svc.caddy_status(session, manager)

    @router.get("/api/nav/{nav_id}/domain")
    async def domain_get(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        node = await session.get(domain_svc.NavNode, nav_id)
        if node is None or node.is_delete:
            raise domain_svc.NotFound("Ветка не найдена")
        return domain_svc.domain_info(node)

    @router.put("/api/nav/{nav_id}/domain")
    async def domain_set(
        nav_id: int,
        payload: dict[str, Any],
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Привязать домен к ветке; в ответе — TXT-запись для подтверждения."""
        node = await session.get(domain_svc.NavNode, nav_id)
        if node is None or node.is_delete:
            raise domain_svc.NotFound("Ветка не найдена")
        if not who.is_superadmin and node.user_id != who.user_id:
            raise domain_svc.ForbiddenAction("Домен привязывает владелец ветки", code="not_owner")
        await domain_svc.set_domain(session, node, str(payload.get("domain") or ""))
        result = domain_svc.domain_info(node)
        result["nav_id"] = node.id
        return result

    @router.delete("/api/nav/{nav_id}/domain")
    async def domain_clear(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        node = await session.get(domain_svc.NavNode, nav_id)
        if node is None or node.is_delete:
            raise domain_svc.NotFound("Ветка не найдена")
        if not who.is_superadmin and node.user_id != who.user_id:
            raise domain_svc.ForbiddenAction("Домен отвязывает владелец ветки", code="not_owner")
        removed = await domain_svc.caddy_remove(session, manager, node) if node.domain else None
        await domain_svc.clear_domain(session, node)
        return {"ok": True, "caddy": removed}

    @router.post("/api/nav/{nav_id}/domain/free")
    async def domain_free(
        nav_id: int,
        request: Request,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Бесплатный домен 3-го уровня для экземпляра webapp: <username>.<апекс>.

        Апекс — домен сайта (Host запроса без www/порта) или ``caddy.apex``.
        Домен сразу подтверждён (wildcard Caddy) и применяется в Caddy.
        """
        node = await session.get(domain_svc.NavNode, nav_id)
        if node is None or node.is_delete:
            raise domain_svc.NotFound("Ветка не найдена")
        if getattr(node, "module", None) != "webapp":
            raise domain_svc.ValidationFailed(
                "Домен привязывается только к приложению (экземпляру webapp)", code="domain_not_webapp"
            )
        if not manager.settings.app_provider:
            raise domain_svc.NotFound("Ветка не найдена")
        if not who.is_superadmin and node.user_id != who.user_id:
            raise domain_svc.ForbiddenAction("Домен привязывает владелец", code="not_owner")
        host = (request.headers.get("host") or "").split(":")[0].strip().lower()
        if host.startswith("www."):
            host = host[4:]
        apex = host
        if apex in ("", "127.0.0.1", "localhost") or apex.count(".") < 1:
            from neurocad_dev.back.settings_store import SettingsStore

            apex = str(await SettingsStore(session, manager.settings).get("caddy.apex") or "").strip().lower()
        if not apex:
            raise domain_svc.ValidationFailed("Не удалось определить домен сайта (апекс)", code="apex_missing")
        owner = await session.get(User, node.user_id)
        label = ((owner.username if owner else "") or "app").lower()
        label = "".join(ch if ch.isalnum() or ch == "-" else "-" for ch in label).strip("-") or "app"
        candidate = f"{label}.{apex}"
        n = 2
        while True:
            taken = (
                await session.execute(
                    select(domain_svc.NavNode.id).where(
                        domain_svc.NavNode.domain == candidate, domain_svc.NavNode.id != node.id
                    )
                )
            ).scalar_one_or_none()
            if taken is None:
                break
            candidate = f"{label}-{n}.{apex}"
            n += 1
        node.domain = candidate
        node.domain_status = "verified"
        node.domain_token = node.domain_token or ""
        node.domain_checked_at = datetime.now(UTC)
        await session.commit()
        caddy = None
        try:
            caddy = await domain_svc.caddy_apply(session, manager, node)
        except Exception as exc:  # noqa: BLE001 - домен уже привязан, Caddy — best effort
            caddy = {"error": str(exc)}
        result = domain_svc.domain_info(node)
        result["nav_id"] = node.id
        result["caddy"] = caddy
        return result

    @router.post("/api/nav/{nav_id}/domain/check")
    async def domain_check(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Проверить TXT-запись; при совпадении — verified и маршрут Caddy."""
        node = await session.get(domain_svc.NavNode, nav_id)
        if node is None or node.is_delete:
            raise domain_svc.NotFound("Ветка не найдена")
        if getattr(node, "module", None) != "webapp":
            raise domain_svc.ValidationFailed(
                "Домен привязывается только к приложению (экземпляру webapp)", code="domain_not_webapp"
            )
        if not who.is_superadmin and node.user_id != who.user_id:
            raise domain_svc.ForbiddenAction("Проверка домена — владельцем ветки или суперадмином", code="not_owner")
        result = await domain_svc.check_domain(session, node)
        result["nav_id"] = node.id
        if result["status"] == "verified":
            result["caddy"] = await domain_svc.caddy_apply(session, manager, node)
        return result

    @router.post("/api/nav/{nav_id}/domain/caddy")
    async def domain_caddy(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Повторно применить маршрут Caddy для подтверждённого домена."""
        node = await session.get(domain_svc.NavNode, nav_id)
        if node is None or node.is_delete:
            raise domain_svc.NotFound("Ветка не найдена")
        if getattr(node, "module", None) != "webapp":
            raise domain_svc.ValidationFailed(
                "Домен привязывается только к приложению (экземпляру webapp)", code="domain_not_webapp"
            )
        if not who.is_superadmin and node.user_id != who.user_id:
            raise domain_svc.ForbiddenAction("Только владелец ветки или суперадмин", code="not_owner")
        if node.domain_status != "verified":
            raise domain_svc.ValidationFailed("Сначала подтвердите домен TXT-записью", code="domain_not_verified")
        return await domain_svc.caddy_apply(session, manager, node)

    @router.get("/api/nav/{nav_id}")
    async def get_node(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        return await svc.node(nav_id, who)

    @router.patch("/api/nav/{nav_id}")
    async def update(
        nav_id: int,
        payload: NavUpdateIn,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        return await svc.update(who, nav_id, **payload.model_dump(exclude_unset=True))

    @router.post("/api/nav/{nav_id}/reorder")
    async def reorder(
        nav_id: int,
        payload: NavReorderIn,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        """Переставить карточку выше/ниже среди соседей (``direction``: up/down)."""
        return await svc.reorder(who, nav_id, payload.direction)

    @router.put("/api/nav/{nav_id}/move")
    async def move(
        nav_id: int,
        payload: NavMoveIn,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        """Move a card or a folder to another folder (or to the top level)."""
        return await svc.update(who, nav_id, parent_id=payload.parent_id)

    @router.delete("/api/nav/{nav_id}", response_model=SimpleOk)
    async def delete(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> SimpleOk:
        await svc.delete(who, nav_id)
        return SimpleOk()

    @router.post("/api/nav/{nav_id}/restore")
    async def restore(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        return await svc.restore(who, nav_id)

    @router.get("/api/nav/{nav_id}/roles")
    async def card_roles(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> list[dict[str, Any]]:
        """Роли, которым открыта карточка (владелец или суперадмин)."""
        return await svc.card_roles(nav_id, who)

    @router.put("/api/nav/{nav_id}/roles")
    async def card_role_set(
        nav_id: int,
        payload: NavCardRoleIn,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        """Разрешить роль на карточке: usuario этой роли видит экземпляр."""
        return await svc.set_card_role(
            who, nav_id, payload.role, can_read=payload.can_read, can_write=payload.can_write
        )

    @router.delete("/api/nav/{nav_id}/roles/{role_code}")
    async def card_role_remove(
        nav_id: int,
        role_code: str,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        await svc.remove_card_role(who, nav_id, role_code)
        return {"status": "ok"}

    # ---- module catalogue (superadmin) ---------------------------------

    @router.get("/api/core/modules", response_model=list[ModuleOut])
    async def modules(
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> list[ModuleOut]:
        from neurocad_dev.back.nav.service import library_module_names
        from neurocad_dev.webapp.module import MODULE_NAME as WEBAPP

        builtin_names = library_module_names()
        rows = (await session.execute(select(NavModule).order_by(NavModule.name))).scalars().all()
        out: list[ModuleOut] = []
        for row in rows:
            if row.name == WEBAPP and not manager.settings.app_provider:
                continue  # не показываем модуль webapp, пока провайдер выключен
            meta = _module_meta(row.name)
            out.append(
                ModuleOut(
                    name=row.name,
                    title=row.title,
                    version=row.version,
                    description=row.description,
                    is_present=row.is_present,
                    is_system=row.name == WEBAPP,
                    is_builtin=row.name in builtin_names,
                    menu=meta.get("menu") if isinstance(meta.get("menu"), list) else None,
                )
            )
        return out

    @router.get("/api/core/extensions")
    async def extensions(
        slot: str | None = None,
        nav_id: int | None = None,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Точки расширения (slots): что модули вписывают в экраны других модулей.

        * ``nav_id`` — экземпляр-хост (карточка модуля-хоста): отдаём пункты,
          привязанные к ЭТОМУ экземпляру (карточки-гости с ``config.slot`` и
          ``config.host_nav_id == nav_id``).
        * без ``nav_id`` — как было: пункты по модулю (EXTENDS).

        Пункты ``admin=true`` — только администратору; ``auth=true`` — вошедшим.
        """
        from neurocad_dev.core import slots as _slots

        is_admin = bool(getattr(who, "is_superadmin", False)) or bool(getattr(who, "is_admin", False))
        is_auth = bool(getattr(who, "is_authenticated", False))

        def _allowed(i: dict[str, Any]) -> bool:
            return (not i.get("admin") or is_admin) and (not i.get("auth", True) or is_auth)

        if nav_id is not None:
            # экземплярная привязка: читаем карточки навигатора с config.slot
            from sqlalchemy import select as _sel

            from neurocad_dev.back.nav.models import NavNode

            rows = (
                await session.execute(
                    _sel(NavNode).where(NavNode.is_delete.is_(False))
                )
            ).scalars().all()
            items_out: list[dict[str, Any]] = []
            for row in rows:
                try:
                    cfg = json.loads(row.config) if row.config else {}
                except (TypeError, ValueError):
                    continue
                if not isinstance(cfg, dict):
                    continue
                s_name = str(cfg.get("slot") or "")
                host = cfg.get("host_nav_id")
                if not s_name or int(host or 0) != int(nav_id):
                    continue
                if slot and s_name != slot:
                    continue
                ext = _slots.extensions_for(s_name, int(nav_id))
                # пункты из реестра (title/screen/icon/order) + сам экземпляр-гость
                base = ext[0].as_dict() if ext else {}
                item = {
                    **base,
                    "key": f"{row.module or 'm'}:{row.id}",
                    "title": row.name or base.get("title") or "",
                    "module": row.module or base.get("module") or "",
                    "nav_id": int(row.id),
                    "screen": base.get("screen") or (row.module or ""),
                    "order": int(cfg.get("order") or base.get("order") or 100),
                    "admin": bool(base.get("admin")),
                    "auth": bool(base.get("auth", True)),
                }
                if _allowed(item):
                    items_out.append(item)
            items_out.sort(key=lambda i: (i.get("order", 100), i.get("title", "")))
            return {"slots": [{"key": slot or "", "items": items_out}]}

        data = _slots.describe()
        out_slots = []
        for s in data["slots"]:
            if slot and s["key"] != slot:
                continue
            items = [i for i in s["items"] if _allowed(i)]
            if not items and not s.get("owner"):
                continue
            out_slots.append({**s, "items": items})
        return {"slots": out_slots}

    @router.post("/api/core/roles", response_model=RoleOut, status_code=201)
    async def create_role(
        payload: RoleCreateIn,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> dict[str, Any]:
        return await svc.create(code=payload.code, title=payload.title, description=payload.description)

    @router.patch("/api/core/roles/{role_id}", response_model=list[RoleOut])
    async def update_role(
        role_id: int,
        payload: RoleUpdateIn,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> list[dict[str, Any]]:
        return await svc.update(role_id, title=payload.title, description=payload.description)

    @router.delete("/api/core/roles/{role_id}", response_model=list[RoleOut])
    async def delete_role(
        role_id: int,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> list[dict[str, Any]]:
        return await svc.delete(role_id)

    @router.get("/api/core/roles", response_model=list[RoleOut])
    async def list_roles(
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> list[dict[str, Any]]:
        return await svc.list_roles()

    @router.put("/api/core/roles/{role_id}/rights", response_model=list[RoleOut])
    async def set_right(
        role_id: int,
        payload: RoleRightIn,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> list[dict[str, Any]]:
        await svc.set_right(role_id, payload.module, can_read=payload.can_read, can_write=payload.can_write)
        return await svc.list_roles()

    @router.delete("/api/core/roles/{role_id}/rights/{module}", response_model=list[RoleOut])
    async def remove_right(
        role_id: int,
        module: str,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> list[dict[str, Any]]:
        await svc.remove_right(role_id, module)
        return await svc.list_roles()

    return router
