import Sidebar from './Sidebar'

type LayoutProps = {
    children: React.ReactNode
}

function Layout({ children }: LayoutProps) {
    return (
        <div className="flex h-screen w-full">
            <Sidebar />
            <main className="flex-1">
                {children}
            </main>
        </div>
    )
}

export default Layout