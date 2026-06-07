import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Layout from './components/layout'
import PropertyPage from './pages/propertyPage'
import CalendarPage from './pages/CalendarPage'

function App() {
    return (
        <BrowserRouter>
            <Layout>
                <Routes>
                    <Route path="/properties" element={<PropertyPage/>} />
                    <Route path="/properties/:id" element={<CalendarPage />} />

                </Routes>
            </Layout>
        </BrowserRouter>
    )
}

export default App