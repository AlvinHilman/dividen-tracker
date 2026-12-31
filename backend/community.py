from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import Session

import models
from auth import get_current_user
from database import Base, get_db

router = APIRouter(prefix="/community")


class Post(Base):
    __tablename__ = "community_posts"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    ticker = Column(String, nullable=False, index=True)
    parent_id = Column(Integer, ForeignKey("community_posts.id"), nullable=True)
    text = Column(String(500), nullable=False)
    created_at = Column(DateTime, server_default=func.now())


class PostCreate(BaseModel):
    ticker: str = Field(min_length=1, max_length=20)
    text: str = Field(min_length=1, max_length=500)
    parent_id: int | None = None

    @field_validator("text")
    @classmethod
    def not_blank(cls, v):
        if not v.strip():
            raise ValueError("tidak boleh kosong")
        return v.strip()


@router.get("/posts")
def list_posts(ticker: str, db: Session = Depends(get_db), user=Depends(get_current_user)):
    q = db.query(Post, models.User.username).join(models.User, models.User.id == Post.user_id)
    q = q.filter(Post.ticker == ticker.upper())
    top = q.filter(Post.parent_id.is_(None)).order_by(Post.id.desc()).limit(30).all()
    replies = q.filter(Post.parent_id.in_([p.id for p, _ in top])).order_by(Post.id).all()

    def view(p, name):
        return {"id": p.id, "username": name, "text": p.text, "mine": p.user_id == user.id}

    return [{**view(p, n), "replies": [view(r, rn) for r, rn in replies if r.parent_id == p.id]} for p, n in top]


@router.post("/posts")
def create_post(body: PostCreate, db: Session = Depends(get_db), user=Depends(get_current_user)):
    ticker = body.ticker.strip().upper()
    if body.parent_id is not None:
        parent = db.get(Post, body.parent_id)
        if not parent or parent.parent_id is not None or parent.ticker != ticker:
            raise HTTPException(400, "Postingan yang dibalas tidak ditemukan")
    db.add(Post(user_id=user.id, ticker=ticker, text=body.text, parent_id=body.parent_id))
    db.commit()
    return {"message": "Terkirim"}


@router.delete("/posts/{post_id}")
def delete_post(post_id: int, db: Session = Depends(get_db), user=Depends(get_current_user)):
    post = db.get(Post, post_id)
    if not post or post.user_id != user.id:
        raise HTTPException(404, "Postingan tidak ditemukan")
    db.query(Post).filter(Post.parent_id == post.id).delete()
    db.delete(post)
    db.commit()
    return {"message": "Dihapus"}
