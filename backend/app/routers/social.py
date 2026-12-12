"""Participant social feed and moderation endpoints."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_admin, require_user
from app.models import ParticipantProfile, SocialPost, SocialPostLike, SocialPostReport, User, UserRole
from app.models.user import utc_now_naive
from app.schemas.features import SocialPostCreate, SocialReportCreate, SocialReportPatch

router = APIRouter(tags=["social feed"])


def _envelope(data):
    return {"success": True, "data": data, "meta": {}}


def _post_data(db: Session, post: SocialPost, current_user: User | None = None):
    author = db.get(User, post.author_id)
    profile = db.get(ParticipantProfile, post.author_id)
    return {
        **(post.extra_data or {}),
        "id": str(post.id),
        "author_id": str(post.author_id),
        "author": {
            "id": str(post.author_id),
            "username": profile.username if profile else None,
            "full_name": profile.full_name if profile else None,
        },
        "content": post.content,
        "status": post.status,
        "likes_count": db.scalar(select(func.count()).select_from(SocialPostLike).where(SocialPostLike.post_id == post.id)) or 0,
        "liked_by_me": bool(current_user and db.scalar(select(SocialPostLike.id).where(SocialPostLike.post_id == post.id, SocialPostLike.user_id == current_user.id))),
        "created_at": post.created_at.isoformat(),
        "updated_at": post.updated_at.isoformat(),
    }


def _paged(db: Session, query, page: int, limit: int, current_user: User | None = None):
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows = db.scalars(query.offset((page - 1) * limit).limit(limit)).all()
    return _envelope({
        "items": [_post_data(db, row, current_user) for row in rows],
        "total": total,
        "page": page,
        "limit": limit,
        "total_pages": (total + limit - 1) // limit,
    })


@router.get("/social/feed")
def public_feed(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                db: Session = Depends(get_db)):
    query = select(SocialPost).where(SocialPost.status == "PUBLISHED").order_by(SocialPost.created_at.desc())
    return _paged(db, query, page, limit)


@router.post("/social/posts", status_code=status.HTTP_201_CREATED)
def create_post(payload: SocialPostCreate, user: User = Depends(require_user), db: Session = Depends(get_db)):
    extra = dict(payload.extra_data or {})
    if payload.image_url:
        extra["image_url"] = str(payload.image_url)
    row = SocialPost(author_id=user.id, content=payload.content, status="PENDING", extra_data=extra or None)
    db.add(row)
    db.commit()
    db.refresh(row)
    return _envelope(_post_data(db, row, user))


@router.get("/social/posts/{post_id}")
def get_post(post_id: UUID, db: Session = Depends(get_db)):
    row = db.get(SocialPost, post_id)
    if row is None or row.status != "PUBLISHED":
        raise HTTPException(404, "Post not found")
    return _envelope(_post_data(db, row))


@router.delete("/social/posts/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_post(post_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.get(SocialPost, post_id)
    if row is None:
        raise HTTPException(404, "Post not found")
    if row.author_id != user.id and user.role is not UserRole.ADMIN:
        raise HTTPException(403, "You cannot delete this post")
    row.status = "REMOVED"
    db.commit()
    return Response(status_code=204)


@router.post("/social/posts/{post_id}/like", status_code=status.HTTP_204_NO_CONTENT)
def like_post(post_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    post = db.get(SocialPost, post_id)
    if post is None or post.status != "PUBLISHED":
        raise HTTPException(404, "Post not found")
    exists = db.scalar(select(SocialPostLike.id).where(SocialPostLike.post_id == post_id, SocialPostLike.user_id == user.id))
    if exists is None:
        db.add(SocialPostLike(post_id=post_id, user_id=user.id))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
    return Response(status_code=204)


@router.delete("/social/posts/{post_id}/like", status_code=status.HTTP_204_NO_CONTENT)
def unlike_post(post_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    like = db.scalar(select(SocialPostLike).where(SocialPostLike.post_id == post_id, SocialPostLike.user_id == user.id))
    if like:
        db.delete(like)
        db.commit()
    return Response(status_code=204)


@router.post("/social/reports", status_code=status.HTTP_201_CREATED)
def report_post(payload: SocialReportCreate, user: User = Depends(require_user), db: Session = Depends(get_db)):
    post = db.get(SocialPost, payload.post_id)
    if post is None or post.status != "PUBLISHED":
        raise HTTPException(404, "Post not found")
    row = SocialPostReport(post_id=post.id, reporter_id=user.id, reason=payload.reason)
    db.add(row)
    db.commit()
    db.refresh(row)
    return _envelope({"id": str(row.id), "status": row.status, "created_at": row.created_at.isoformat()})


@router.get("/admin/social/reports")
def list_reports(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                 _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    query = select(SocialPostReport).order_by(SocialPostReport.created_at.desc())
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows = db.scalars(query.offset((page - 1) * limit).limit(limit)).all()
    items = [{"id": str(row.id), "post_id": str(row.post_id), "reporter_id": str(row.reporter_id), "reason": row.reason, "status": row.status, "created_at": row.created_at.isoformat()} for row in rows]
    return _envelope({"items": items, "total": total, "page": page, "limit": limit, "total_pages": (total + limit - 1) // limit})


@router.patch("/admin/social/reports/{report_id}")
def resolve_report(report_id: UUID, payload: SocialReportPatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.get(SocialPostReport, report_id)
    if row is None:
        raise HTTPException(404, "Report not found")
    row.status = payload.status
    row.resolved_by = admin.id
    row.updated_at = utc_now_naive()
    db.commit()
    return _envelope({"id": str(row.id), "status": row.status})


@router.post("/admin/social/posts/{post_id}/moderate")
def moderate_post(post_id: UUID, status_value: str = Query(..., alias="status"),
                  _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if status_value not in {"PENDING", "PUBLISHED", "HIDDEN", "REMOVED"}:
        raise HTTPException(422, "status must be PENDING, PUBLISHED, HIDDEN or REMOVED")
    row = db.get(SocialPost, post_id)
    if row is None:
        raise HTTPException(404, "Post not found")
    row.status = status_value
    db.commit()
    return _envelope(_post_data(db, row))


@router.get("/admin/social/posts")
def admin_posts(page: int = Query(1, ge=1), limit: int = Query(100, ge=1, le=100),
                _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    query = select(SocialPost).where(SocialPost.status != "REMOVED").order_by(SocialPost.created_at.desc())
    return _paged(db, query, page, limit)
