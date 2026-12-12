"""Transactional friend relationship workflows."""

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from app.models import Friendship, User, UserRole
from app.models.user import utc_now_naive


def canonical_pair(left: UUID, right: UUID) -> tuple[UUID, UUID]:
    return (left, right) if left.bytes < right.bytes else (right, left)


def request_friendship(db: Session, sender: User, recipient_id: UUID) -> Friendship:
    if sender.id == recipient_id:
        raise HTTPException(422, "You cannot send a friend request to yourself")
    recipient = db.get(User, recipient_id)
    if recipient is None or not recipient.is_active or recipient.role is not UserRole.USER:
        raise HTTPException(404, "Participant not found")
    low, high = canonical_pair(sender.id, recipient_id)
    try:
        row = db.scalar(select(Friendship).where(
            Friendship.user_low_id == low, Friendship.user_high_id == high
        ).with_for_update())
        if row is not None:
            if row.status == "ACCEPTED":
                raise HTTPException(409, "You are already friends")
            if row.status == "PENDING":
                message = "A friend request already exists" if row.requester_id == sender.id else "This participant has already requested your friendship"
                raise HTTPException(409, message)
            row.requester_id = sender.id
            row.recipient_id = recipient_id
            row.status = "PENDING"
            row.updated_at = utc_now_naive()
        else:
            row = Friendship(user_low_id=low, user_high_id=high,
                             requester_id=sender.id, recipient_id=recipient_id,
                             status="PENDING")
            db.add(row)
        db.commit()
        db.refresh(row)
        return row
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A relationship already exists for this participant pair") from None
    except OperationalError as exc:
        db.rollback()
        # Competing inserts for the same canonical unique pair may deadlock
        # under InnoDB next-key locking. Surface that race as a conflict.
        code = exc.orig.args[0] if getattr(exc, "orig", None) and exc.orig.args else None
        if code in {1205, 1213}:
            raise HTTPException(409, "A relationship request for this participant pair is being processed") from None
        raise
    except Exception:
        db.rollback()
        raise


def transition_request(db: Session, actor_id: UUID, request_id: UUID, action: str) -> Friendship:
    row = db.scalar(select(Friendship).where(Friendship.id == request_id).with_for_update())
    if row is None:
        raise HTTPException(404, "Friend request not found")
    if row.status != "PENDING":
        raise HTTPException(409, "Friend request is no longer pending")
    if action in {"ACCEPTED", "REJECTED"}:
        if actor_id != row.recipient_id:
            raise HTTPException(403, "Only the recipient can accept or reject this request")
    elif action == "CANCELLED":
        if actor_id not in {row.requester_id, row.recipient_id}:
            raise HTTPException(403, "Only participants in this request can cancel it")
    row.status = action
    row.updated_at = utc_now_naive()
    try:
        db.commit()
        db.refresh(row)
    except Exception:
        db.rollback()
        raise
    return row


def remove_friendship(db: Session, actor_id: UUID, other_id: UUID) -> Friendship:
    low, high = canonical_pair(actor_id, other_id)
    row = db.scalar(select(Friendship).where(
        Friendship.user_low_id == low,
        Friendship.user_high_id == high,
        Friendship.status == "ACCEPTED",
    ).with_for_update())
    if row is None:
        raise HTTPException(404, "Friendship not found")
    row.status = "CANCELLED"
    row.updated_at = utc_now_naive()
    db.commit()
    return row


def friendship_user_ids(row: Friendship) -> tuple[UUID, UUID]:
    return row.requester_id, row.recipient_id
