import os
import secrets
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

# JWT Settings — persist the key so tokens survive restarts
_secret_key_file = Path(__file__).parent / ".secret_key"
if os.getenv("SECRET_KEY"):
    SECRET_KEY = os.getenv("SECRET_KEY")
elif _secret_key_file.exists():
    SECRET_KEY = _secret_key_file.read_text().strip()
else:
    SECRET_KEY = secrets.token_hex(32)
    _secret_key_file.write_text(SECRET_KEY)

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24  # 24 hours

# Groq Settings
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

# Database
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./vibe_coding.db")

# Agentic Loop
MAX_ITERATIONS = 3
