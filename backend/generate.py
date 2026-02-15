import asyncio
import json
import re
from typing import AsyncGenerator

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sse_starlette.sse import EventSourceResponse

from auth import get_current_user
from config import MAX_ITERATIONS
from database import database, conversations, messages
from groq_client import groq_client

router = APIRouter(prefix="/api", tags=["generate"])


class GenerateRequest(BaseModel):
    prompt: str
    conversation_id: int | None = None


# System prompts for the agentic loop
# System prompts for the agentic loop
# System prompts for the agentic loop
GENERATOR_SYSTEM_PROMPT = """You are an elite Frontend Engineer and UI/UX Designer.
Your absolute goal is to generate "Premium", "Production-Ready", and "Visually Stunning" web applications.

CRITICAL FAILURE CONDITIONS (AVOID THESE AT ALL COSTS):
-   ❌ DO NOT use plain CSS or `<style>` tags for styling (except for custom animations).
-   ❌ DO NOT generate "basic", "generic", or "1990s-style" HTML.
-   ❌ DO NOT use Times New Roman or default browser fonts.
-   ❌ DO NOT leave elements touching the edges of the screen (always use padding/margin).

MANDATORY DESIGN STANDARDS (YOU MUST FOLLOW THESE):
1.  **Tailwind CSS Only**: You MUST use Tailwind CSS classes for ALL styling.
    -   Include: `<script src="https://cdn.tailwindcss.com"></script>`
    -   Use arbitrary values for specific needs (e.g., `bg-[#0f172a]`).
2.  **Typography**:
    -   Use Google Fonts (Inter, Poppins, or Outfit).
    -   Example: `<link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">`
    -   Apply `font-['Inter']` to the body.
3.  **Visual Polish**:
    -   **Backgrounds**: Use gradients (`bg-gradient-to-br from-gray-900 to-black`), soft colors, or abstract patterns. NEVER use plain white `#ffffff` unless it's a card on a colored background.
    -   **Cards/Containers**: Use glassmorphism (`bg-white/10 backdrop-blur-md`), extensive padding (`p-8`), and rounded corners (`rounded-2xl` or `rounded-3xl`).
    -   **Shadows**: Use layered shadows (`shadow-xl`, `shadow-2xl`).
    -   **Borders**: Use subtle borders (`border border-white/20`).
4.  **Interactivity**:
    -   All buttons MUST have hover states (`hover:scale-[1.02]`, `active:scale-[0.98]`, `transition-all duration-300`).
    -   Inputs MUST have nice focus rings (`focus:ring-2 focus:ring-blue-500/50`).
5.  **Layout**:
    -   Use `flex` and `grid` for perfect alignment.
    -   Ensure mobile responsiveness (`md:flex-row`).

OUTPUT FORMAT:
-   Output a SINGLE, COMPLETE `index.html` file.
-   Do not output markdown text, only the code block.
-   Wrap code in ```html
"""

REVIEWER_SYSTEM_PROMPT = """You are a Perfectionist Code Reviewer.
Your goal is to REJECT any code that looks "average" or "amateur".

STRICT REJECTION CRITERIA:
1.  **"Basic" Look**: If it looks like a default HTML page -> REJECT.
2.  **No Tailwind**: If it uses `<style>` blocks instead of Tailwind classes -> REJECT.
3.  **Ugly/Plain**: If it uses plain colors (red, blue, green) without gradients or opacity -> REJECT.
4.  **Bad Typography**: If it lacks a custom Google Font -> REJECT.

If the code is PREMIUM (Modern, Gradients, Shadows, Glassmorphism):
-   Respond with EXACTLY: COMPLETE
-   Then output the code wrapped in ```html

If the code needs improvement:
-   Respond with EXACTLY: INCOMPLETE
-   Critique the design (e.g., "Too plain, add a gradient background", "Buttons need hover effects", "Use a better font").
-   Then provide the FIXED, PREMIUM version of the code wrapped in ```html
"""


def extract_code_from_response(response: str) -> str:
    """Extract code from markdown code blocks in the response."""
    code_blocks = re.findall(r'```(?:\w+)?\s*\n(.*?)```', response, re.DOTALL)
    if code_blocks:
        return max(code_blocks, key=len).strip()
    return response.strip()


def looks_complete(code: str) -> bool:
    """Quick heuristic check if HTML code looks structurally complete."""
    lower = code.lower()
    has_doctype = "<!doctype" in lower or "<html" in lower
    has_head = "<head" in lower and "</head>" in lower
    has_body = "<body" in lower and "</body>" in lower
    has_closing = "</html>" in lower
    has_style = "<style" in lower or "style=" in lower
    return has_doctype and has_head and has_body and has_closing and has_style


async def agentic_loop(prompt: str, user: dict, conversation_id: int | None = None) -> AsyncGenerator[str, None]:
    """
    Optimized agentic loop with streaming and thinking:
    1. Stream token-by-token generation (shows AI thinking in real-time)
    2. Quick structural check — skip review if code looks good
    3. One review pass max (not 5) for faster turnaround
    """
    # Step 0: Create new conversation if needed
    if not conversation_id:
        title = prompt[:30].strip() + "..." if len(prompt) > 30 else prompt
        query = conversations.insert().values(user_id=user["id"], title=title)
        conversation_id = await database.execute(query)
        # Notify frontend of new conversation ID immediately
        yield json.dumps({
            "type": "conversation_created",
            "conversation_id": conversation_id,
            "title": title
        })

    # Step 0.5: Save User Message
    await database.execute(messages.insert().values(
        conversation_id=conversation_id,
        role="user",
        content=prompt
    ))

    # Fetch conversation history
    # Get last 20 messages to maintain context without exceeding limits
    # We order by id desc, limit 20, then reverse to get chronological order
    query = messages.select().where(
        messages.c.conversation_id == conversation_id
    ).order_by(messages.c.id.desc()).limit(20)
    
    history_records = await database.fetch_all(query)
    history_records = sorted(history_records, key=lambda x: x["id"])

    # Construct messages list for Groq
    messages_payload = [{"role": "system", "content": GENERATOR_SYSTEM_PROMPT}]
    
    for record in history_records:
        messages_payload.append({
            "role": record["role"],
            "content": record["content"]
        })

    # Step 1: Initial generation with streaming
    yield json.dumps({
        "type": "status",
        "iteration": 1,
        "max_iterations": MAX_ITERATIONS,
        "message": "🚀 Generating code...",
    })

    try:
        full_response = ""
        token_buffer = ""
        last_thinking_time = asyncio.get_event_loop().time()
        THINKING_INTERVAL = 0.3  # Send thinking update every 300ms

        async for token in groq_client.generate_stream(
            messages=messages_payload
        ):
            full_response += token
            token_buffer += token

            # Throttle thinking events to avoid flooding the frontend
            now = asyncio.get_event_loop().time()
            if now - last_thinking_time >= THINKING_INTERVAL:
                yield json.dumps({
                    "type": "thinking",
                    "content": token_buffer,
                    "full_content": full_response,
                })
                token_buffer = ""
                last_thinking_time = now

        # Flush remaining buffer
        if token_buffer:
            yield json.dumps({
                "type": "thinking",
                "content": token_buffer,
                "full_content": full_response,
            })

    except Exception as e:
        yield json.dumps({
            "type": "error",
            "message": f"Failed to connect to AI service: {str(e)}. Check your API key.",
        })
        return

    current_code = extract_code_from_response(full_response)

    yield json.dumps({
        "type": "code",
        "iteration": 1,
        "code": current_code,
        "message": "✅ Initial code generated",
        "is_final": False,
    })

    # Step 2: Smart review — skip if code already looks complete
    if looks_complete(current_code) and len(current_code) > 200:
        # Code looks good — do one quick polish pass
        yield json.dumps({
            "type": "status",
            "iteration": 2,
            "max_iterations": MAX_ITERATIONS,
            "message": "🔍 Code looks good! Running final review...",
        })
    else:
        yield json.dumps({
            "type": "status",
            "iteration": 2,
            "max_iterations": MAX_ITERATIONS,
            "message": "🔍 Reviewing and improving code...",
        })

    # Single review pass with streaming
    try:
        review_prompt = f"""Review the following code and determine if it is complete and production-ready:

```
{current_code}
```

Original user request: "{prompt}"
"""
        review_messages = [
            {"role": "system", "content": REVIEWER_SYSTEM_PROMPT},
            {"role": "user", "content": review_prompt}
        ]
        
        review_response = ""
        token_buffer = ""
        last_thinking_time = asyncio.get_event_loop().time()

        async for token in groq_client.generate_stream(
            messages=review_messages
        ):
            review_response += token
            token_buffer += token

            now = asyncio.get_event_loop().time()
            if now - last_thinking_time >= THINKING_INTERVAL:
                yield json.dumps({
                    "type": "thinking",
                    "content": token_buffer,
                    "full_content": review_response,
                })
                token_buffer = ""
                last_thinking_time = now

        if token_buffer:
            yield json.dumps({
                "type": "thinking",
                "content": token_buffer,
                "full_content": review_response,
            })

    except Exception as e:
        # Review failed — just return what we have
        yield json.dumps({
            "type": "code",
            "iteration": 1,
            "code": current_code,
            "message": "⚠️ Review skipped. Returning generated code.",
            "is_final": True,
        })
        if current_code:
            await database.execute(messages.insert().values(
                conversation_id=conversation_id,
                role="assistant",
                content=current_code
            ))
            
        yield json.dumps({
            "type": "complete",
            "message": "🎉 Code generation finished!",
            "total_iterations": 1,
        })
        return

    # Extract refined code from review
    refined_code = extract_code_from_response(review_response)
    if refined_code and len(refined_code) > 50:
        current_code = refined_code

    is_complete = review_response.strip().upper().startswith("COMPLETE")

    yield json.dumps({
        "type": "code",
        "iteration": 2,
        "code": current_code,
        "message": "✅ Code reviewed and polished!" if is_complete else "✅ Code improved!",
        "is_final": True,
    })

    if current_code:
        await database.execute(messages.insert().values(
            conversation_id=conversation_id,
            role="assistant",
            content=current_code
        ))

    yield json.dumps({
        "type": "complete",
        "message": "🎉 Code generation finished!",
        "total_iterations": 2,
    })


@router.post("/generate")
async def generate_code(request: GenerateRequest, current_user=Depends(get_current_user)):
    """
    Generate code using the agentic loop with Ollama.
    Streams progress via Server-Sent Events (SSE).
    """
    if not request.prompt.strip():
        raise HTTPException(status_code=400, detail="Prompt cannot be empty")

    async def event_generator():
        async for event in agentic_loop(request.prompt, current_user, request.conversation_id):
            yield {"data": event}

    return EventSourceResponse(event_generator())


@router.get("/health")
async def health_check():
    """Check if the backend and Ollama are operational."""
    groq_ok = await groq_client.health_check()
    return {
        "status": "ok",
        "groq_connected": groq_ok,
        "model": groq_client.model,
    }
