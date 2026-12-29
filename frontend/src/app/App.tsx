import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import Layout from '../shared/components/layout'
import PropertyPage from '../features/properties/pages/propertyPage'
import PropertyDetailLayout from '../features/properties/components/PropertyDetailLayout'
import PropertyIncomePage from '../features/properties/pages/PropertyIncomePage'
import SyncCalendarsPage from '../features/properties/pages/SyncCalendarsPage'
import PropertySettingsPage from '../features/properties/pages/PropertySettingsPage'
import ChannelManagerPage from '../features/properties/pages/ChannelManagerPage'
import RatesPage from '../features/properties/pages/RatesPage'
import ActivityPage from '../features/properties/pages/ActivityPage'
import CalendarPage from '../features/properties/pages/CalendarPage'
import BookingPage from '../features/bookings/pages/BookingPage'
import BookingFormPage from '../features/bookings/pages/BookingFormPage'
import OverviewPage from '../features/dashboard/pages/OverviewPage'
import GuestDetailsPage from '../features/guests/pages/GuestDetailsPage'
import BookingLayout from '../features/bookings/components/BookingLayout'
import BookingListPage from '../features/bookings/pages/BookingListPage'
import InvoicePreviewPage from '../features/invoices/pages/InvoicePreviewPage'
import WhatsAppPage from '../features/bookings/pages/WhatsAppPage.tsx'
import InvoiceTemplateMapperPage from '../features/invoices/pages/InvoiceTemplateMapperPage'
import NewPropertyPage from '../features/properties/pages/NewPropertyPage'
import LoginPage from '../features/auth/LoginPage'
import ProtectedRoute from '../features/auth/ProtectedRoute'
import AdminUsersPage from '../features/admin/pages/AdminUsersPage'

function App() {
    return (
        <BrowserRouter>
            <Routes>
                <Route path="/login" element={<LoginPage />} />
                {/* The old client portal - clients now use the main app. */}
                <Route path="/portal" element={<Navigate to="/" replace />} />
                <Route
                    path="/*"
                    element={
                        <ProtectedRoute>
                            <Layout>
                                <Routes>
                                    <Route path="/" element={<OverviewPage />} />
                                    <Route path="/settings" element={<Navigate to="/" replace />} />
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
                                        path="/admin"
                                        element={
                                            <ProtectedRoute adminOnly>
                                                <AdminUsersPage />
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
                                        {/* No separate property page any more - its details are on Overview. */}
                                        <Route index element={<Navigate to="/" replace />} />
                                        <Route path="bookings" element={<BookingLayout />}>
                                            <Route index element={<BookingListPage />} />
                                        </Route>
                                        <Route path="bookings/new" element={<BookingFormPage />} />
                                        <Route path="bookings/:bookingId/edit" element={<BookingFormPage />} />
                                        <Route path="bookings/:bookingId/invoice" element={<InvoicePreviewPage />} />
                                        <Route path="whatsapp" element={<WhatsAppPage />} />
                                        <Route path="calendar" element={<CalendarPage />} />
                                        <Route path="guests" element={<GuestDetailsPage />} />
                                        <Route path="finance" element={<PropertyIncomePage />} />
                                        <Route path="income" element={<Navigate to="../finance" relative="path" replace />} />
                                        <Route path="sync" element={<SyncCalendarsPage />} />
                                        <Route path="rates" element={<RatesPage />} />
                                        <Route path="channel-manager" element={<ChannelManagerPage />} />
                                        <Route path="settings" element={<PropertySettingsPage />} />
                                        <Route
                                            path="activity"
                                            element={<ProtectedRoute adminOnly><ActivityPage /></ProtectedRoute>}
                                        />
                                    </Route>
                                    <Route path="/booking" element={<BookingPage />} />
                                    <Route path="/bookings/new" element={<BookingFormPage />} />
                                    <Route path="/bookings/:bookingId/edit" element={<BookingFormPage />} />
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