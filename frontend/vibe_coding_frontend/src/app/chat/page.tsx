"use client";

import { useState, useRef, useEffect, FormEvent, Suspense } from "react";
import { useAuth, API_URL } from "../context/auth-context";
import { useRouter, useSearchParams } from "next/navigation";

interface Message {
  id: string;
  type: "user" | "assistant" | "status" | "error" | "thinking";
  content: string;
  code?: string;
  iteration?: number;
  maxIterations?: number;
  isFinal?: boolean;
}

interface Chat {
  id: number;
  title: string;
  created_at: string;
}

function ChatContent() {
  const { user, token, logout, isLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  // State
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<number | null>(null);
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentCode, setCurrentCode] = useState<string | null>(null);
  const [copySuccess, setCopySuccess] = useState(false);
  const [previewMode, setPreviewMode] = useState<"preview" | "code">("preview");
  const [thinkingText, setThinkingText] = useState("");
  const [isThinking, setIsThinking] = useState(false);

  // Refs
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const thinkingRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Auth check
  useEffect(() => {
    if (!isLoading && !user) {
      router.push("/login");
    }
  }, [user, isLoading, router]);

  // Initial Data Fetch
  useEffect(() => {
    if (user && token) {
      fetchHistory();
    }
  }, [user, token]);

  // Handle URL param changes
  useEffect(() => {
    const idParam = searchParams.get("id");
    if (idParam) {
      const id = parseInt(idParam);
      if (!isNaN(id) && id !== activeChatId) {
        setActiveChatId(id);
        fetchMessages(id);
      }
    } else {
      setActiveChatId(null);
      setMessages([]);
      setCurrentCode(null);
    }
  }, [searchParams, token]);

  const fetchHistory = async () => {
    try {
      const res = await fetch(`${API_URL}/api/chat/history`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setChats(data);
      }
    } catch (err) {
      console.error("Failed to fetch history:", err);
    }
  };

  const fetchMessages = async (chatId: number) => {
    try {
      const res = await fetch(`${API_URL}/api/chat/${chatId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        const formattedMessages: Message[] = data.map((msg: any) => ({
          id: msg.id.toString(),
          type: msg.role === "user" ? "user" : "assistant",
          content: msg.content,
          code:
            msg.role === "assistant" && msg.content.includes("```")
              ? extractCode(msg.content)
              : undefined,
          isFinal: true,
        }));

        // If the last message has code, set it as current code
        const lastMsg = formattedMessages[formattedMessages.length - 1];
        if (lastMsg?.type === "assistant" && lastMsg.code) {
          setCurrentCode(lastMsg.code);
        } else {
          setCurrentCode(null);
        }

        setMessages(formattedMessages);
      }
    } catch (err) {
      console.error("Failed to fetch messages:", err);
    }
  };

  const extractCode = (content: string) => {
    // Basic extraction if stored in content
    return content;
  };

  const createNewChat = () => {
    router.push("/chat");
    setActiveChatId(null);
    setMessages([]);
    setCurrentCode(null);
  };

  const deleteChat = async (e: React.MouseEvent, chatId: number) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this chat?")) return;

    // Optimistic update
    const previousChats = [...chats];
    setChats(chats.filter((c) => c.id !== chatId));

    try {
      const res = await fetch(`${API_URL}/api/chat/${chatId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        throw new Error("Failed to delete chat");
      }

      if (activeChatId === chatId) {
        createNewChat();
      }
    } catch (err) {
      console.error("Failed to delete chat:", err);
      // Revert on error
      setChats(previousChats);
      alert("Failed to delete chat. Please try again.");
    }
  };

  // Scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, thinkingText]);

  // Auto-scroll thinking text
  useEffect(() => {
    if (thinkingRef.current) {
      thinkingRef.current.scrollTop = thinkingRef.current.scrollHeight;
    }
  }, [thinkingText]);

  // Update iframe
  useEffect(() => {
    if (currentCode && previewMode === "preview" && iframeRef.current) {
      const doc = iframeRef.current.contentDocument;
      if (doc) {
        doc.open();
        doc.write(currentCode);
        doc.close();
      }
    }
  }, [currentCode, previewMode]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      type: "user",
      content: prompt,
    };
    setMessages((prev) => [...prev, userMessage]);
    setPrompt("");
    setIsGenerating(true);
    setThinkingText("");
    setIsThinking(false);

    try {
      const response = await fetch(`${API_URL}/api/generate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          prompt: userMessage.content,
          conversation_id: activeChatId,
        }),
      });

      if (!response.ok) {
        if (response.status === 401) {
          logout();
          router.push("/login");
          throw new Error("Session expired. Please log in again.");
        }
        throw new Error("Failed to start generation");
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) throw new Error("No response stream");

      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const data = JSON.parse(line.slice(6));

              if (data.type === "conversation_created") {
                const newProps = {
                  id: data.conversation_id,
                  title: data.title,
                  created_at: new Date().toISOString(),
                };
                setChats((prev) => [newProps, ...prev]);
                setActiveChatId(newProps.id);
                window.history.pushState({}, "", `/chat?id=${newProps.id}`);
              } else if (data.type === "status") {
                setIsThinking(false);
                setThinkingText("");
                setMessages((prev) => [
                  ...prev,
                  {
                    id: `status-${Date.now()}-${Math.random()}`,
                    type: "status",
                    content: data.message,
                    iteration: data.iteration,
                    maxIterations: data.max_iterations,
                  },
                ]);
                setIsThinking(true);
              } else if (data.type === "thinking") {
                setThinkingText(data.full_content || "");
              } else if (data.type === "code") {
                setIsThinking(false);
                setThinkingText("");
                setCurrentCode(data.code);
                setMessages((prev) => [
                  ...prev,
                  {
                    id: `code-${Date.now()}`,
                    type: "assistant",
                    content: data.message,
                    code: data.code,
                    iteration: data.iteration,
                    isFinal: data.is_final,
                  },
                ]);
              } else if (data.type === "error") {
                setIsThinking(false);
                setThinkingText("");
                setMessages((prev) => [
                  ...prev,
                  {
                    id: `error-${Date.now()}`,
                    type: "error",
                    content: data.message,
                  },
                ]);
              } else if (data.type === "complete") {
                setIsThinking(false);
                setThinkingText("");
                setMessages((prev) => [
                  ...prev,
                  {
                    id: `complete-${Date.now()}`,
                    type: "status",
                    content: data.message,
                  },
                ]);
              }
            } catch {
              // Skip malformed
            }
          }
        }
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          type: "error",
          content: err instanceof Error ? err.message : "Something went wrong",
        },
      ]);
    } finally {
      setIsGenerating(false);
      setIsThinking(false);
      setThinkingText("");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e as unknown as FormEvent);
    }
  };

  const copyCode = async () => {
    if (currentCode) {
      await navigator.clipboard.writeText(currentCode);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    }
  };

  if (isLoading) {
    return (
      <div className="dashboard-loading">
        <div className="spinner-large" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="dashboard-page">
      {/* Header */}
      <header className="dashboard-header">
        <div className="header-left">
          <div className="header-logo">
            <svg width="16" height="16" viewBox="0 0 22 22" fill="none">
              <path d="M4 11L9 6L14 11L9 16L4 11Z" fill="#000" opacity="0.9" />
              <path
                d="M8 11L13 6L18 11L13 16L8 11Z"
                fill="#000"
                opacity="0.5"
              />
            </svg>
          </div>
          <h1 className="header-title">Vibe Coding</h1>
        </div>
        <div className="header-right">
          <span className="header-email">{user.email}</span>
          <button onClick={logout} className="logout-btn">
            Sign Out
          </button>
        </div>
      </header>

      <div className="split-layout">
        {/* Sidebar */}
        <div className="chat-sidebar">
          <div className="sidebar-header">
            <button onClick={createNewChat} className="new-chat-btn">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
              New Chat
            </button>
          </div>
          <div className="sidebar-list">
            {chats.map((chat) => (
              <div
                key={chat.id}
                className={`chat-item ${activeChatId === chat.id ? "active" : ""}`}
                onClick={() => {
                  setActiveChatId(chat.id);
                  router.push(`/chat?id=${chat.id}`);
                }}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                </svg>
                <span className="chat-item-title">{chat.title}</span>
                <button
                  className="chat-item-delete"
                  onClick={(e) => deleteChat(e, chat.id)}
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                  </svg>
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Chat Panel */}
        <div className="chat-panel">
          <div className="chat-messages">
            {messages.length === 0 && !isThinking && (
              <div className="empty-state">
                <div className="empty-icon">
                  <svg width="24" height="24" viewBox="0 0 22 22" fill="none">
                    <path
                      d="M4 11L9 6L14 11L9 16L4 11Z"
                      fill="#fff"
                      opacity="0.6"
                    />
                    <path
                      d="M8 11L13 6L18 11L13 16L8 11Z"
                      fill="#fff"
                      opacity="0.3"
                    />
                  </svg>
                </div>
                <h2>What do you want to build?</h2>
                <p>
                  Describe the code you need and AI will generate it for you
                </p>
                <div className="example-prompts">
                  {[
                    "Create an HTML landing page for a hotel",
                    "Build a responsive navbar with dropdown menus",
                    "Create a dashboard with charts using Chart.js",
                  ].map((example, i) => (
                    <button
                      key={i}
                      className="example-btn"
                      onClick={() => setPrompt(example)}
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div key={msg.id} className={`message message-${msg.type}`}>
                {msg.type === "user" && (
                  <div className="user-bubble">
                    <p>{msg.content}</p>
                  </div>
                )}
                {msg.type === "status" && (
                  <div className="message-status">
                    {/* Only show loader if it's the latest status AND we are generating */}
                    {isGenerating &&
                      messages[messages.length - 1].id === msg.id &&
                      !msg.content.includes("🎉") && (
                        <span className="status-dot" />
                      )}
                    <span>{msg.content}</span>
                    {msg.iteration && msg.maxIterations && (
                      <span className="iteration-badge">
                        {msg.iteration}/{msg.maxIterations}
                      </span>
                    )}
                  </div>
                )}
                {msg.type === "assistant" && (
                  <div className="assistant-status">
                    <span className="assistant-label">
                      {msg.isFinal
                        ? "✅ Final code generated"
                        : `Iteration ${msg.iteration} — ${msg.content}`}
                    </span>
                  </div>
                )}
                {msg.type === "error" && (
                  <div className="message-error">{msg.content}</div>
                )}
              </div>
            ))}

            {isThinking && (
              <div className="thinking-container">
                <div className="thinking-header">
                  <span className="thinking-dot" />
                  <span className="thinking-label">AI is thinking...</span>
                </div>
                {thinkingText && (
                  <div className="thinking-content" ref={thinkingRef}>
                    <pre>{thinkingText}</pre>
                  </div>
                )}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          <div className="chat-input-area">
            <form onSubmit={handleSubmit} className="input-form">
              <textarea
                ref={(el) => {
                  // combine refs
                  // @ts-ignore
                  thinkingRef.current = el; // We don't really use thinkingRef for textarea, but we need a ref for auto-resize
                  // Actually, let's just use a local ref or callback
                }}
                value={prompt}
                onChange={(e) => {
                  setPrompt(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height =
                    Math.min(e.target.scrollHeight, 5 * 24) + "px"; // approx 24px per line
                }}
                onKeyDown={handleKeyDown}
                placeholder="Describe the code you want to generate..."
                rows={1}
                style={{
                  resize: "none",
                  overflow: "hidden",
                  minHeight: "44px",
                  maxHeight: "120px",
                }}
                disabled={isGenerating}
              />
              <button
                type="submit"
                disabled={isGenerating || !prompt.trim()}
                className="send-btn"
              >
                {isGenerating ? (
                  <svg
                    className="spinner"
                    width="18"
                    height="18"
                    viewBox="0 0 20 20"
                  >
                    <circle
                      cx="10"
                      cy="10"
                      r="8"
                      stroke="currentColor"
                      strokeWidth="2"
                      fill="none"
                      strokeDasharray="50"
                      strokeLinecap="round"
                    />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 20 20" fill="none">
                    <path d="M4 10L16 4L10 16L9 11L4 10Z" fill="currentColor" />
                  </svg>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Preview Panel */}
        <div className="preview-panel">
          <div className="preview-header">
            <div className="preview-tabs">
              <button
                className={`preview-tab ${previewMode === "preview" ? "active" : ""}`}
                onClick={() => setPreviewMode("preview")}
              >
                Preview
              </button>
              <button
                className={`preview-tab ${previewMode === "code" ? "active" : ""}`}
                onClick={() => setPreviewMode("code")}
              >
                Code
              </button>
            </div>
            {currentCode && (
              <button onClick={copyCode} className="copy-btn">
                {copySuccess ? "Copied ✓" : "Copy"}
              </button>
            )}
          </div>

          <div className="preview-content">
            {!currentCode ? (
              <div className="preview-empty">
                <div className="preview-empty-icon">
                  <svg
                    width="32"
                    height="32"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <rect
                      x="3"
                      y="3"
                      width="18"
                      height="18"
                      rx="2"
                      strokeLinecap="round"
                    />
                    <path d="M3 9h18" strokeLinecap="round" />
                    <circle cx="7" cy="6" r="0.5" fill="currentColor" />
                    <circle cx="10" cy="6" r="0.5" fill="currentColor" />
                  </svg>
                </div>
                <p>Your preview will appear here</p>
              </div>
            ) : previewMode === "preview" ? (
              <iframe
                ref={iframeRef}
                className="preview-iframe"
                sandbox="allow-scripts allow-same-origin"
                title="Code Preview"
              />
            ) : (
              <pre className="code-view">
                <code>{currentCode}</code>
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="dashboard-loading">
          <div className="spinner-large" />
        </div>
      }
    >
      <ChatContent />
    </Suspense>
  );
}
