import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Layout from './components/layout'
import PropertyPage from './pages/propertyPage'
import CalendarPage from './pages/CalendarPage'
import BookingPage from './pages/BookingPage'
import BookingFormPage from './pages/BookingFormPage'
import OverviewPage from './pages/OverviewPage'

function App() {
    return (
        <BrowserRouter>
            <Layout>
                <Routes>
                    <Route path="/" element={<OverviewPage />} />
                    <Route path="/properties" element={<PropertyPage/>} />
                    <Route path="/properties/:id" element={<CalendarPage />} />
                    <Route path="/booking" element={<BookingPage />} />
                    <Route path="/bookings" element={<BookingPage />} />
                    <Route path="/bookings/new" element={<BookingFormPage />} />


                </Routes>
            </Layout>
        </BrowserRouter>
    )
}

export default App