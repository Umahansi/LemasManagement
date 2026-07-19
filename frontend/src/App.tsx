import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Layout from './components/layout'
import PropertyPage from './pages/propertyPage'
import PropertyDetailLayout from './components/PropertyDetailLayout'
import PropertyOverviewPage from './pages/PropertyOverviewPage'
import CalendarPage from './pages/CalendarPage'
import BookingPage from './pages/BookingPage'
import BookingFormPage from './pages/BookingFormPage'
import OverviewPage from './pages/OverviewPage'
import GuestDetailsPage from './pages/GuestDetailsPage'
import BookingLayout from './components/BookingLayout'
import BookingListPage from './pages/BookingListPage'
import InvoicePreviewPage from './pages/InvoicePreviewPage'
import WhatsAppPage from './pages/WhatsAppPage.tsx'
import InvoiceTemplateMapperPage from './pages/InvoiceTemplateMapperPage'
import NewPropertyPage from './pages/NewPropertyPage'
import LoginPage from './pages/LoginPage'
import ProtectedRoute from './components/ProtectedRoute'

function App() {
    return (
        <BrowserRouter>
            <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route
                    path="/*"
                    element={
                        <ProtectedRoute>
                            <Layout>
                                <Routes>
                                    <Route path="/" element={<OverviewPage />} />
                                    <Route path="/properties" element={<PropertyPage />} />
                                    <Route
                                        path="/properties/new"
                                        element={
                                            <ProtectedRoute adminOnly>
                                                <NewPropertyPage />
                                            </ProtectedRoute>
                                        }
                                    />
                                    <Route
                                        path="/properties/:id/invoice-templates/:templateId/map"
                                        element={
                                            <ProtectedRoute adminOnly>
                                                <InvoiceTemplateMapperPage />
                                            </ProtectedRoute>
                                        }
                                    />
                                    <Route path="/properties/:id" element={<PropertyDetailLayout />}>
                                        <Route index element={<PropertyOverviewPage />} />
                                        <Route path="bookings" element={<BookingLayout />}>
                                            <Route index element={<BookingListPage />} />
                                        </Route>
                                        <Route path="bookings/new" element={<BookingFormPage />} />
                                        <Route path="bookings/:bookingId/invoice" element={<InvoicePreviewPage />} />
                                        <Route path="whatsapp" element={<WhatsAppPage />} />
                                        <Route path="calendar" element={<CalendarPage />} />
                                        <Route path="guests" element={<GuestDetailsPage />} />
                                    </Route>
                                    <Route path="/booking" element={<BookingPage />} />
                                    <Route path="/bookings/new" element={<BookingFormPage />} />
                                    <Route path="/bookings/:bookingId/invoice" element={<InvoicePreviewPage />} />
                                    <Route path="/whatsapp" element={<WhatsAppPage />} />
                                    <Route path="/bookings" element={<BookingPage />} />
                                </Routes>
                            </Layout>
                        </ProtectedRoute>
                    }
                />
            </Routes>
        </BrowserRouter>
    )
}

export default App