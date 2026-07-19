import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Loader2, Send, X } from 'lucide-react'
import { askAI } from '../services/aiService'

import aiChatbot from '../../../shared/assets/aiChatbot.png'

type Message = {
    id: string
    role: 'user' | 'assistant'
    content: string
}

type AiChatDrawerProps = {
    isOpen: boolean
    onClose: () => void
}

function AiChatDrawer({ isOpen, onClose }: AiChatDrawerProps) {
    const [messages, setMessages] = useState<Message[]>([
        {
            id: 'welcome',
            role: 'assistant',
            content: 'Ask me about properties, bookings, or anything in the management system.'
        }
    ])
    const [input, setInput] = useState('')
    const [loading, setLoading] = useState(false)
    const bottomRef = useRef<HTMLDivElement | null>(null)

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }, [messages, isOpen])

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()

        const question = input.trim()
        if (!question || loading) return

        setInput('')
        setLoading(true)

        const userMessage: Message = {
            id: crypto.randomUUID(),
            role: 'user',
            content: question
        }

        setMessages((current) => [...current, userMessage])

        try {
            const response = await askAI(question)
            const answer = typeof response?.answer === 'string' && response.answer.trim().length > 0
                ? response.answer
                : 'I could not generate a response right now.'

            setMessages((current) => [
                ...current,
                {
                    id: crypto.randomUUID(),
                    role: 'assistant',
                    content: answer
                }
            ])
        } catch {
            setMessages((current) => [
                ...current,
                {
                    id: crypto.randomUUID(),
                    role: 'assistant',
                    content: 'The AI service is unavailable right now. Please try again.'
                }
            ])
        } finally {
            setLoading(false)
        }
    }

    return (
        <>
            <div
                className={`fixed inset-0 z-40 bg-slate-950/40 transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
                onClick={onClose}
            />

            <aside
                className={`fixed right-0 top-0 z-50 flex h-screen w-full max-w-md flex-col border-l border-border bg-gradient-to-b from-card to-muted shadow-2xl transition-transform duration-300 ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}
                aria-hidden={!isOpen}
            >
                <header className="flex items-center justify-between border-b border-border px-5 py-4">
                    <div className="flex items-center gap-3">
                    <img
                        src={aiChatbot}
                        className="h-15 w-15 rounded-2xl object-cover"
                        alt="AI Assistant"
                    />
                        <div >
                            <p className="text-l font-semibold text-foreground">AI Assistant</p>
                            <p className="text-s text-muted-foreground">Your smart assistant</p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border text-muted-foreground transition hover:bg-muted hover:text-foreground"
                        aria-label="Close AI chat"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </header>

                <div className="flex-1 overflow-y-auto px-4 py-4">
                    <div className="space-y-3">
                        {messages.map((message) => (
                            <div
                                key={message.id}
                                className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                            >
                                <div
                                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6 shadow-sm ${message.role === 'user'
                                        ? 'bg-primary text-primary-foreground'
                                        : 'border border-border bg-card text-foreground'
                                        }`}
                                >
                                    {message.content}
                                </div>
                            </div>
                        ))}

                        {loading && (
                            <div className="flex justify-start">
                                <div className="flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm">
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    Thinking...
                                </div>
                            </div>
                        )}

                        <div ref={bottomRef} />
                    </div>
                </div>

                <div className="border-t border-border bg-card/90 p-4 backdrop-blur">
                    <form onSubmit={handleSubmit} className="flex items-end gap-2">
                        <textarea
                            value={input}
                            onChange={(event) => setInput(event.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault()
                                    handleSubmit(e as any)
                                }
                            }}
                            placeholder="Ask about properties, bookings, revenue, or tasks..."
                            rows={3}
                            className="min-h-14 flex-1 resize-none rounded-2xl border border-input bg-muted px-4 py-3 text-sm text-foreground outline-none transition focus:border-ring focus:bg-card"
                        />
                        <button
                            type="submit"
                            disabled={loading}
                            className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                            aria-label="Send message"
                        >
                            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        </button>
                    </form>

                </div>
            </aside>
        </>
    )
}

export default AiChatDrawer