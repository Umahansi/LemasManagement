import { useState } from 'react'
import Sidebar from './Sidebar'
import AiChatDrawer from '../../features/ai/components/AiChatDrawer'
import Topbar from './Tobar'
import MobileTabBar from './MobileTabBar'
import { SelectedPropertyProvider } from '../SelectedPropertyContext'

type LayoutProps = {
    children: React.ReactNode
}

function Layout({ children }: LayoutProps) {
    const [isAiChatOpen, setIsAiChatOpen] = useState(false)
    const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => localStorage.getItem('sidebarCollapsed') === '1')

    const toggleSidebar = () => {
        const next = !isSidebarCollapsed
        setIsSidebarCollapsed(next)
        localStorage.setItem('sidebarCollapsed', next ? '1' : '0')
    }

    return (
        <SelectedPropertyProvider>
            <div className="flex h-dvh w-full bg-background">
                <Sidebar
                    collapsed={isSidebarCollapsed}
                    onToggleCollapse={toggleSidebar}
                    onAskAi={() => setIsAiChatOpen(true)}
                    isMobileOpen={isMobileNavOpen}
                    onCloseMobile={() => setIsMobileNavOpen(false)}
                />
                <div className="flex min-w-0 flex-1 flex-col">
                    <Topbar onOpenMobileNav={() => setIsMobileNavOpen(true)} />
                    <main className="min-h-0 flex-1 overflow-y-auto bg-background pt-2 sm:pt-3">
                        {children}
                    </main>
                    <MobileTabBar onOpenMenu={() => setIsMobileNavOpen(true)} />
                </div>
                <AiChatDrawer isOpen={isAiChatOpen} onClose={() => setIsAiChatOpen(false)} />
            </div>
        </SelectedPropertyProvider>
    )
}

export default Layout
