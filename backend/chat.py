from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from auth import get_current_user
from database import conversations, database, messages

router = APIRouter(prefix="/api/chat", tags=["chat"])


class Conversation(BaseModel):
    id: int
    title: Optional[str]
    created_at: datetime
    updated_at: datetime


class Message(BaseModel):
    id: int
    role: str
    content: str
    created_at: datetime


@router.get("/history", response_model=List[Conversation])
async def get_history(user: dict = Depends(get_current_user)):
    """Get all conversations for the current user."""
    query = (
        conversations.select()
        .where(conversations.c.user_id == user["id"])
        .order_by(conversations.c.updated_at.desc())
    )
    return await database.fetch_all(query)


@router.get("/{conversation_id}", response_model=List[Message])
async def get_chat(conversation_id: int, user: dict = Depends(get_current_user)):
    """Get messages for a specific conversation."""
    # Verify ownership
    query = conversations.select().where(conversations.c.id == conversation_id)
    chat = await database.fetch_one(query)
    if not chat or chat["user_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="Conversation not found")

    query = (
        messages.select()
        .where(messages.c.conversation_id == conversation_id)
        .order_by(messages.c.created_at.asc())
    )
    return await database.fetch_all(query)


@router.delete("/{conversation_id}")
async def delete_chat(conversation_id: int, user: dict = Depends(get_current_user)):
    """Delete a conversation and its messages."""
    # Verify ownership
    query = conversations.select().where(conversations.c.id == conversation_id)
    chat = await database.fetch_one(query)
    if not chat or chat["user_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="Conversation not found")

    # Delete messages and conversation
    await database.execute(
        messages.delete().where(messages.c.conversation_id == conversation_id)
    )
    await database.execute(
        conversations.delete().where(conversations.c.id == conversation_id)
    )
    return {"status": "deleted"}
