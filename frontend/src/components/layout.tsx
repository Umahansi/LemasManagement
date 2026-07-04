import { useState } from 'react'
import Sidebar from './Sidebar'
import AiChatDrawer from './AiChatDrawer'
import Topbar from './Tobar'
import TopSection from './TopSection'

type LayoutProps = {
    children: React.ReactNode
}

function Layout({ children }: LayoutProps) {
    const [isAiChatOpen, setIsAiChatOpen] = useState(false)

    return (
        <div className="flex h-screen w-full">
            <Sidebar onAskAi={() => setIsAiChatOpen(true)} />
            <div className="flex flex-col flex-1">
                <Topbar />
                <TopSection/>
                <main className="flex-1 overflow-y-auto">
                    {children}
                </main>
            </div>
            <AiChatDrawer isOpen={isAiChatOpen} onClose={() => setIsAiChatOpen(false)} />
        </div>
    )
}

export default Layout