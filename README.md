# Vibe Coding 🚀

**Vibe Coding** is an AI-powered full-stack web application generator. It allows users to prompt for any web app idea (e.g., "A login page for a hotel", "A dashboard with charts"), and the system instantly generates, renders, and iterates on the code in real-time.

## 💡 The Idea

The goal is to bridge the gap between **Idea** and **Implementation**.
Instead of writing boilerplate code, you just describe the **vibe** and functionality you want. The AI acts as an elite frontend engineer, scaffolding production-ready code using modern tools like **Tailwind CSS** and **React**.

## 🏗️ Architecture

The project is a monorepo with two main parts:

### 1. Frontend (`/frontend`)

- **Framework**: Next.js (App Router)
- **Styling**: Tailwind CSS
- **Features**:
  - Real-time chat interface
  - Live code preview (iframe sandbox)
  - Streaming responses (Server-Sent Events)
  - Interactive history sidebar

### 2. Backend (`/backend`)

- **Framework**: FastAPI (Python)
- **AI Engine**: Groq API (`llama-3.3-70b-versatile`)
- **Database**: SQLite (`vibe_coding.db`) for chat history
- **Key Modules**:
  - `generate.py`: The core "Agentic Loop" that generates and reviews code.
  - `groq_client.py`: Handles high-speed streaming from Groq.
  - `chat.py`: Manages conversation history.

## 🚀 Getting Started

### Prerequisites

- Node.js & npm
- Python 3.10+
- Groq API Key

### Backend Setup

```bash
cd backend
python -m venv venv
source venv/bin/activate  # or venv\Scripts\activate on Windows
pip install -r requirements.txt
# Create a .env file with GROQ_API_KEY=your_key
python -m uvicorn main:app --reload --port 8000
```

### Frontend Setup

```bash
cd frontend/vibe_coding_frontend
npm install
npm run dev
```

Visit `http://localhost:3000` to start vibe coding!
