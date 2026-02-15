from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from database import init_db, connect_db, disconnect_db
from auth import router as auth_router
from generate import router as generate_router
from chat import router as chat_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan: startup and shutdown."""
    # Startup
    await init_db()
    await connect_db()
    print("✅ Database initialized and connected")
    yield
    # Shutdown
    await disconnect_db()
    print("🔌 Database disconnected")


app = FastAPI(
    title="Vibe Coding API",
    description="AI-powered code generation with Ollama",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS — allow Next.js frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(generate_router)
app.include_router(chat_router)


@app.get("/")
async def root():
    return {"message": "Vibe Coding API is running 🚀"}
