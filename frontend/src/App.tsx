import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Layout from './components/layout'
import PropertyPage from './pages/property'

function App() {
    return (
        <BrowserRouter>
            <Layout>
                <Routes>
                    <Route path="/properties" element={<PropertyPage />} />
                </Routes>
            </Layout>
        </BrowserRouter>
    )
}

export default App