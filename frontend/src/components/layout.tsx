import { useState } from 'react'
import Sidebar from './Sidebar'
import AiChatDrawer from './AiChatDrawer'

type LayoutProps = {
    children: React.ReactNode
}

function Layout({ children }: LayoutProps) {
    const [isAiChatOpen, setIsAiChatOpen] = useState(false)

    return (
        <div className="flex h-screen w-full">
            <Sidebar onAskAi={() => setIsAiChatOpen(true)} />
            <main className="flex-1">
                {children}
            </main>
            <AiChatDrawer isOpen={isAiChatOpen} onClose={() => setIsAiChatOpen(false)} />
        </div>
    )
}

export default Layout