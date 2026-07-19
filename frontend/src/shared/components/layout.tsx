import { useState } from 'react'
import Sidebar from './Sidebar'
import AiChatDrawer from '../../features/ai/components/AiChatDrawer'
import Topbar from './Tobar'

type LayoutProps = {
    children: React.ReactNode
}

function Layout({ children }: LayoutProps) {
    const [isAiChatOpen, setIsAiChatOpen] = useState(false)
    const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)

    return (
        <div className="flex h-screen w-full">
            <Sidebar
                onAskAi={() => setIsAiChatOpen(true)}
                isMobileOpen={isMobileNavOpen}
                onCloseMobile={() => setIsMobileNavOpen(false)}
            />
            <div className="flex min-w-0 flex-1 flex-col">
                <Topbar onOpenMobileNav={() => setIsMobileNavOpen(true)} />
                <main className="flex-1 overflow-y-auto">
                    {children}
                </main>
            </div>
            <AiChatDrawer isOpen={isAiChatOpen} onClose={() => setIsAiChatOpen(false)} />
        </div>
    )
}

export default Layout